import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import nodemailer, { type Transporter } from "nodemailer";
import { db } from "../db";
import { sql } from "drizzle-orm";

/**
 * Sends queued emails from the web app itself, so email works where no
 * background worker runs (such as Vercel). It follows the Python worker's
 * rules exactly (workers/background/src/lifepilot_mail/outbox.py), and both
 * claim emails the same way, so when both run an email still goes out once.
 */

type Row = { id: string; to_address: string; subject: string; text_body: string | null; html_body: string | null; kind: string; attempts: number };

// Domains reserved for examples and testing (RFC 2606, RFC 6761): mail to them can't be delivered.
const RESERVED_TLDS = [".test", ".example", ".invalid", ".localhost"];
const RESERVED_DOMAINS = ["example.com", "example.net", "example.org"];
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

const BATCH = 20;
// Pause before each retry, in seconds: 1 min, 5 min, 30 min, 2 h, 6 h. Then give up.
const BACKOFF = [60, 300, 1800, 7200, 21600];
const MAX_ATTEMPTS = BACKOFF.length + 1;
// Some servers answer a sending limit with a 5xx code ("550 5.4.5 Daily sending quota exceeded").
const LIMIT = /quota|limit|rate|too many|try again/i;

type Smtp = { host: string; port: number; security: "starttls" | "ssl" | "none"; user?: string; password?: string; from: string };

export function smtpFromEnv(env = process.env): Smtp | null {
  const host = env.SMTP_HOST?.trim();
  if (!host) return null;
  const security = (env.SMTP_SECURITY?.trim().toLowerCase() || "starttls") as Smtp["security"];
  const user = env.SMTP_USER || undefined;
  return {
    host,
    port: Number(env.SMTP_PORT) || (security === "ssl" ? 465 : security === "starttls" ? 587 : 25),
    security,
    user,
    password: env.SMTP_PASSWORD || undefined,
    from: env.SMTP_FROM || (user ? `LifePilot <${user}>` : "LifePilot <lifepilot@localhost>"),
  };
}

/** Addresses on domains reserved for testing: through a real mail server they'd only bounce back to the sending inbox. */
export function undeliverable(address: string, cfg: Smtp) {
  if (LOCAL_HOSTS.includes(cfg.host.toLowerCase())) return false;
  const domain = address.split("@").pop()!.trim().toLowerCase().replace(/\.$/, "");
  if (RESERVED_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return true;
  return RESERVED_TLDS.some((t) => domain === t.slice(1) || domain.endsWith(t));
}

/** Whether the server refused this email for good (unknown address, rejected content) rather than for now. */
export function permanent(err: unknown) {
  const e = err as { responseCode?: number; response?: string; message?: string; code?: string };
  if (e.code === "EAUTH") return false; // our login, not the address: fixable, so retry
  const code = e.responseCode ?? 0;
  return code >= 500 && code < 600 && !LIMIT.test(e.response ?? e.message ?? "");
}

function describe(err: unknown) {
  const e = err as { code?: string; response?: string; message?: string };
  if (e.code === "EAUTH") return "The mail server refused the login. Check SMTP_USER and SMTP_PASSWORD (for Gmail, use an app password).";
  return (e.response ?? e.message ?? String(err)).slice(0, 500);
}

const mask = (address: string) => {
  const [name = "", domain = ""] = address.split("@");
  return `${name.slice(0, 2)}***@${domain}`;
};

/**
 * Sends what's queued and due, a batch at a time, until nothing is left or
 * `limit` emails were handled. Returns how many were sent.
 */
export async function deliverQueued({ limit = 100 } = {}) {
  const cfg = smtpFromEnv();
  if (!cfg) return 0;
  let sent = 0;
  let handled = 0;
  let transport: Transporter | null = null;
  try {
    while (handled < limit) {
      const rows = (await db.execute(sql`
        update email_outbox set status = 'sending', locked_at = now(), attempts = attempts + 1
        where id in (
          select id from email_outbox
          where (status = 'queued' and not_before <= now())
             or (status = 'sending' and locked_at < now() - interval '10 minutes')
          order by not_before
          for update skip locked
          limit ${BATCH}
        )
        returning id, to_address, subject, text_body, html_body, kind, attempts
      `)) as unknown as Row[];
      if (!rows.length) break;
      handled += rows.length;
      for (const row of rows) {
        if (undeliverable(row.to_address, cfg)) {
          await finish(row.id, "failed", "Not sent: the address is on a domain reserved for testing, which can't receive email.");
          continue;
        }
        transport ??= nodemailer.createTransport({
          host: cfg.host,
          port: cfg.port,
          secure: cfg.security === "ssl",
          requireTLS: cfg.security === "starttls",
          ignoreTLS: cfg.security === "none",
          auth: cfg.user && cfg.password ? { user: cfg.user, pass: cfg.password } : undefined,
          connectionTimeout: 15_000,
          greetingTimeout: 15_000,
          socketTimeout: 20_000,
        });
        try {
          const domain = cfg.from.match(/@([^>\s]+)/)?.[1] ?? "localhost";
          await transport.sendMail({
            from: cfg.from,
            to: row.to_address,
            subject: row.subject,
            text: row.text_body ?? "",
            html: row.html_body ?? undefined,
            messageId: `<${randomUUID()}@${domain}>`,
            headers: {
              // Tells mail servers and auto-responders this was sent by software, so they don't reply.
              "Auto-Submitted": "auto-generated",
              "List-Unsubscribe": `<${(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "")}/settings#notifications>`,
            },
          });
          await finish(row.id, "sent");
          sent++;
        } catch (err) {
          if (permanent(err)) {
            console.warn(`mail: ${row.kind} to ${mask(row.to_address)} refused: ${describe(err)}`);
            await finish(row.id, "failed", describe(err));
          } else {
            await retryLater(row, describe(err));
          }
        }
      }
    }
  } finally {
    transport?.close();
  }
  return sent;
}

/** Sent or given up on: either way the body goes, so links and codes don't stay in the database. */
async function finish(id: string, status: "sent" | "failed", error: string | null = null) {
  await db.execute(sql`
    update email_outbox
    set status = ${status}, error = ${error}, locked_at = null, text_body = null, html_body = null,
        sent_at = case when ${status} = 'sent' then now() else sent_at end
    where id = ${id}
  `);
}

async function retryLater(row: Row, error: string) {
  if (row.attempts >= MAX_ATTEMPTS) {
    console.error(`mail: giving up on ${row.id} after ${row.attempts} attempts: ${error}`);
    return finish(row.id, "failed", error);
  }
  const pause = BACKOFF[row.attempts - 1]!;
  console.warn(`mail: ${row.kind} to ${mask(row.to_address)} will retry in ${pause}s: ${error}`);
  await db.execute(sql`
    update email_outbox set status = 'queued', error = ${error}, locked_at = null, not_before = now() + make_interval(secs => ${pause})
    where id = ${row.id}
  `);
}

/**
 * Sends what was just queued once the response has gone out, so the person
 * isn't kept waiting on the mail server. Best effort: anything it misses is
 * picked up by the next tick (or the worker, where one runs). Outside a
 * request, as in tests and scripts, it does nothing.
 */
export function sendSoon() {
  if (!process.env.SMTP_HOST || process.env.VITEST) return;
  try {
    after(() => deliverQueued({ limit: 40 }).catch((e) => console.error("mail: sending failed", e)));
  } catch {
    // Not inside a request.
  }
}
