import { createServer, type Server } from "node:net";
import { documents, emailOutbox, user, workerStatus } from "@lifepilot/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { POST as tick } from "@/app/api/internal/tick/route";
import { deliverQueued, permanent, undeliverable } from "@/server/email/deliver";

/**
 * A tiny SMTP server: enough of the protocol for nodemailer to hand over a
 * message. Addresses starting "refuse" are turned away with 550, like an
 * unknown mailbox.
 */
const received: { to: string; data: string }[] = [];
let server: Server;
let port = 0;

beforeAll(async () => {
  server = createServer((sock) => {
    let buf = "";
    let inData = false;
    let to = "";
    let data = "";
    sock.write("220 fake ESMTP\r\n");
    sock.on("data", (chunk) => {
      buf += chunk.toString();
      let i: number;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            received.push({ to, data });
            data = "";
            sock.write("250 queued\r\n");
          } else data += `${line}\n`;
          continue;
        }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") sock.write("250 fake\r\n");
        else if (cmd === "MAIL") sock.write("250 ok\r\n");
        else if (cmd === "RCPT") {
          to = line.match(/<([^>]+)>/)?.[1] ?? "";
          sock.write(to.startsWith("refuse") ? "550 5.1.1 No such user\r\n" : "250 ok\r\n");
        } else if (cmd === "DATA") {
          inData = true;
          sock.write("354 go ahead\r\n");
        } else if (cmd === "RSET" || cmd === "NOOP") sock.write("250 ok\r\n");
        else if (cmd === "QUIT") {
          sock.write("221 bye\r\n");
          sock.end();
        } else sock.write("502 not implemented\r\n");
      }
    });
    sock.on("error", () => {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as { port: number }).port;
});
afterAll(() => {
  server.close();
  for (const k of ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURITY", "SMTP_FROM", "WORKER_SECRET"]) delete process.env[k];
});

const useServer = (host = "127.0.0.1", p = port) => Object.assign(process.env, { SMTP_HOST: host, SMTP_PORT: String(p), SMTP_SECURITY: "none", SMTP_FROM: "LifePilot <app@lifepilot.app>" });
const queue = (to: string, subject = "Hello") =>
  db
    .insert(emailOutbox)
    .values({ toAddress: to, kind: "test", subject, textBody: `Body for ${to}`, htmlBody: `<p>Body for ${to}</p>` })
    .returning()
    .then((r) => r[0]!);
const row = async (id: string) => (await db.select().from(emailOutbox).where(eq(emailOutbox.id, id)))[0]!;

beforeEach(async () => {
  received.length = 0;
  await db.delete(emailOutbox);
  useServer();
});

describe("sending email from the app", () => {
  it("sends what's queued and clears its body", async () => {
    const mail = await queue("ama@lifepilot.app", "Your code");
    expect(await deliverQueued()).toBe(1);
    expect(received).toHaveLength(1);
    expect(received[0]!.to).toBe("ama@lifepilot.app");
    expect(received[0]!.data).toContain("Subject: Your code");
    expect(received[0]!.data).toContain("Auto-Submitted: auto-generated");
    expect(await row(mail.id)).toMatchObject({ status: "sent", textBody: null, htmlBody: null, error: null, attempts: 1 });
    // Nothing left to send.
    expect(await deliverQueued()).toBe(0);
  });

  it("skips addresses on test domains, which would only bounce", async () => {
    // Through a real mail server (on this machine, the local test mailbox gets them instead).
    useServer("smtp.lifepilot.invalid");
    const mail = await queue("someone@example.test");
    await deliverQueued();
    expect(received).toHaveLength(0);
    expect(await row(mail.id)).toMatchObject({ status: "failed", textBody: null });
    expect(undeliverable("a@sub.example.org", { host: "smtp.gmail.com", port: 587, security: "starttls", from: "x" })).toBe(true);
    expect(undeliverable("a@example.test", { host: "localhost", port: 1025, security: "none", from: "x" })).toBe(false);
  });

  it("gives up straight away on an address the server refuses", async () => {
    const mail = await queue("refuse@lifepilot.app");
    const ok = await queue("kofi@lifepilot.app");
    expect(await deliverQueued()).toBe(1);
    expect(await row(mail.id)).toMatchObject({ status: "failed", textBody: null });
    expect((await row(mail.id)).error).toContain("550");
    expect((await row(ok.id)).status).toBe("sent");
  });

  it("tries again later when the mail server can't be reached", async () => {
    useServer("127.0.0.1", 1); // nothing listens there
    const mail = await queue("ama@lifepilot.app");
    expect(await deliverQueued()).toBe(0);
    const r = await row(mail.id);
    expect(r).toMatchObject({ status: "queued", attempts: 1 });
    expect(r.textBody).toBe("Body for ama@lifepilot.app");
    expect(r.notBefore.getTime() - Date.now()).toBeGreaterThan(50_000);
  });

  it("sends each email once when two senders run together", async () => {
    for (let i = 0; i < 6; i++) await queue(`person${i}@lifepilot.app`);
    const [a, b] = await Promise.all([deliverQueued(), deliverQueued()]);
    expect(a + b).toBe(6);
    expect(received).toHaveLength(6);
    expect(new Set(received.map((m) => m.to)).size).toBe(6);
  });

  it("does nothing without mail settings", async () => {
    delete process.env.SMTP_HOST;
    const mail = await queue("ama@lifepilot.app");
    expect(await deliverQueued()).toBe(0);
    expect((await row(mail.id)).status).toBe("queued");
  });

  it("treats limits and login problems as temporary", () => {
    expect(permanent({ responseCode: 550, response: "550 5.1.1 No such user" })).toBe(true);
    expect(permanent({ responseCode: 550, response: "550 5.4.5 Daily sending quota exceeded" })).toBe(false);
    expect(permanent({ responseCode: 421, response: "421 Try again later" })).toBe(false);
    expect(permanent({ code: "EAUTH", responseCode: 535 })).toBe(false);
  });
});

describe("the tick", () => {
  const call = (secret: string) => tick(new Request("http://localhost:3000/api/internal/tick", { method: "POST", headers: { authorization: `Bearer ${secret}` } }));

  it("sends waiting email and records that it ran", async () => {
    process.env.WORKER_SECRET = "tick-secret-for-tests";
    await db.delete(workerStatus).where(eq(workerStatus.key, "tick"));
    await queue("ama@lifepilot.app");
    const res = await call("tick-secret-for-tests");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sent: 1 });
    expect(received).toHaveLength(1);
    const [ran] = await db.select().from(workerStatus).where(eq(workerStatus.key, "tick"));
    expect(Date.now() - ran!.updatedAt.getTime()).toBeLessThan(10_000);
  });

  it("says how many documents are waiting to be read", async () => {
    process.env.WORKER_SECRET = "tick-secret-for-tests";
    const who = "tick-doc-user";
    await db.delete(user).where(eq(user.id, who));
    await db.insert(user).values({ id: who, name: "Tick", email: "tick-doc@lifepilot.app" });
    const waiting = async () => ((await (await call("tick-secret-for-tests")).json()) as { documentsWaiting: number }).documentsWaiting;
    try {
      const before = await waiting();
      const doc = { userId: who, title: "Lease", fileName: "lease.pdf", mimeType: "application/pdf", sizeBytes: 1, sha256: "x", storageKey: `${who}/a` };
      await db.insert(documents).values([doc, { ...doc, sha256: "y", storageKey: `${who}/b`, status: "ready" as const }]);
      // The queued one counts; the one already read doesn't.
      expect(await waiting()).toBe(before + 1);
    } finally {
      await db.delete(user).where(eq(user.id, who));
    }
  });

  it("refuses a wrong secret", async () => {
    process.env.WORKER_SECRET = "tick-secret-for-tests";
    expect((await call("wrong-secret-of-same-len")).status).toBe(401);
  });
});
