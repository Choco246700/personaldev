/**
 * Email content. Each template returns a subject, a plain-text body and an
 * HTML body built from tables and inline styles, which is what email apps
 * render reliably. Anything a user typed is escaped before it reaches HTML.
 */

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const INK = "#141B3A";
const MUTED = "#5B6483";
const FAINT = "#8A92AD";
const ACCENT = "#3D6BFF";

function layout({
  preheader,
  heading,
  body,
  button,
  after = "",
  footer,
}: {
  preheader: string;
  heading: string;
  body: string;
  button?: { label: string; url: string };
  /** Shown under the button, inside the card. */
  after?: string;
  footer: string;
}) {
  const btn = button
    ? `<tr><td style="padding:8px 0 4px">
        <table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="border-radius:12px;background:${ACCENT}">
          <a href="${esc(button.url)}" style="display:inline-block;padding:13px 22px;font:600 15px/1 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:12px">${esc(button.label)}</a>
        </td></tr></table>
      </td></tr>`
    : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#EEF3FF">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#EEF3FF"><tr><td align="center" style="padding:32px 14px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px">
    <tr><td style="padding:0 6px 14px;font:600 17px/1 Georgia,'Times New Roman',serif;color:${INK}">
      <span style="display:inline-block;width:9px;height:9px;border-radius:9px;background:#FFB547;margin-right:7px;vertical-align:1px"></span>LifePilot
    </td></tr>
    <tr><td style="background:#ffffff;border-radius:22px;padding:30px 28px;border:1px solid #DDE5FA">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr><td style="font:400 26px/1.2 Georgia,'Times New Roman',serif;color:${INK};padding-bottom:12px">${esc(heading)}</td></tr>
        <tr><td style="font:400 15px/1.6 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:${MUTED};padding-bottom:16px">${body}</td></tr>
        ${btn}
        ${after}
      </table>
    </td></tr>
    <tr><td style="padding:16px 8px 0;font:400 12.5px/1.55 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:${FAINT}">${footer}</td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

const p = (s: string) => `<p style="margin:0 0 10px">${s}</p>`;

export function passwordResetEmail({ name, url }: { name: string; url: string }): RenderedEmail {
  const first = name.split(" ")[0] || "there";
  return {
    subject: "Reset your LifePilot password",
    text: `Hi ${first},

Someone asked to reset the password for your LifePilot account. If it was you, open this link to choose a new one. It works for one hour.

${url}

If you didn't ask, ignore this email. Your password stays the same.

LifePilot`,
    html: layout({
      preheader: "Choose a new password. The link works for one hour.",
      heading: "Reset your password",
      body:
        p(`Hi ${esc(first)}, someone asked to reset the password for your LifePilot account. If it was you, choose a new one below. The link works for one hour.`) +
        p(`If you didn’t ask, ignore this email. Your password stays the same.`),
      button: { label: "Choose a new password", url },
      footer: `If the button doesn’t work, paste this link into your browser:<br><a href="${esc(url)}" style="color:${FAINT};word-break:break-all">${esc(url)}</a>`,
    }),
  };
}

/** "482913" → "482 913": easier to read and to copy by eye. */
const spaced = (code: string) => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);

/**
 * Confirms a new account's address. It carries a link, and usually a code
 * too, for when the email is read on a different device from the one that's
 * signing up. The code is left out once a day's worth have been sent (see
 * server/auth.ts).
 */
export function verifyEmail({ name, url, code }: { name: string; url: string; code?: string | null }): RenderedEmail {
  const first = name.split(" ")[0] || "there";
  return {
    subject: code ? `${spaced(code)} is your LifePilot code` : "Confirm your email for LifePilot",
    text: `Hi ${first},

Confirm this is your email address so LifePilot can send you reminders and, if you ever need it, a password reset link.

Open this link (it works for 24 hours):
${url}
${
  code
    ? `
Or enter this code where you signed up (it works for one hour):
${spaced(code)}
`
    : ""
}
If you didn't create a LifePilot account, ignore this email and nothing will be sent to you again.

LifePilot`,
    html: layout({
      preheader: code ? `Your code is ${spaced(code)}, or confirm with one click.` : "One click, so reminders and password resets reach you.",
      heading: "Confirm your email",
      body:
        p(`Hi ${esc(first)}, confirm this is your address so LifePilot can email you reminders and, if you ever need it, a password reset link.`) +
        p(`If you didn’t create a LifePilot account, ignore this email and nothing more will be sent.`),
      button: { label: "Confirm my email", url },
      after: code
        ? `<tr><td style="padding:22px 0 0;font:400 14px/1.5 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:${MUTED}">
            Or enter this code where you signed up. It works for one hour.
            <div style="margin-top:10px;padding:14px 0;border-radius:14px;background:#EEF3FF;text-align:center;font:600 30px/1 ui-monospace,'SF Mono',Menlo,Consolas,monospace;letter-spacing:6px;color:${INK}">${esc(spaced(code))}</div>
          </td></tr>`
        : "",
      footer: `If the button doesn’t work, paste this link into your browser:<br><a href="${esc(url)}" style="color:${FAINT};word-break:break-all">${esc(url)}</a>`,
    }),
  };
}

/** Sent when someone tries to sign up with an address that already has an account. */
export function accountExistsEmail({ name, signInUrl, resetUrl }: { name: string; signInUrl: string; resetUrl: string }): RenderedEmail {
  const first = name.split(" ")[0] || "there";
  return {
    subject: "You already have a LifePilot account",
    text: `Hi ${first},

Someone just tried to create a LifePilot account with this email address. There's already an account for it, so nothing was changed.

If it was you, sign in here: ${signInUrl}
Forgotten your password? Choose a new one: ${resetUrl}

If it wasn't you, ignore this email. Your account is safe.

LifePilot`,
    html: layout({
      preheader: "Nothing was changed. Sign in, or reset your password if you've forgotten it.",
      heading: "You already have an account",
      body:
        p(`Hi ${esc(first)}, someone just tried to create a LifePilot account with this email address. There’s already an account for it, so nothing was changed.`) +
        p(`Forgotten your password? <a href="${esc(resetUrl)}" style="color:${ACCENT}">Choose a new one</a>.`) +
        p(`If it wasn’t you, ignore this email. Your account is safe.`),
      button: { label: "Sign in", url: signInUrl },
      footer: `If the button doesn’t work, paste this link into your browser:<br><a href="${esc(signInUrl)}" style="color:${FAINT};word-break:break-all">${esc(signInUrl)}</a>`,
    }),
  };
}

export interface ReminderLine {
  title: string;
  /** "Due at 16:00", "Supervisor meeting at 16:00", or "From your document “Passport”." */
  detail: string | null;
  /** Shown when the email goes out well after the reminder's time. */
  late: string | null;
}

export function reminderEmail({ items, appUrl, settingsUrl }: { items: ReminderLine[]; appUrl: string; settingsUrl: string }): RenderedEmail {
  const [first] = items;
  if (!first) throw new Error("reminderEmail needs at least one reminder");
  const subject =
    items.length === 1
      ? `Reminder: ${first.title}`
      : `${items.length} reminders: ${first.title} and ${items.length - 1 === 1 ? "1 more" : `${items.length - 1} more`}`;

  const textLines = items.map((i) => `- ${i.title}${i.detail ? `\n  ${i.detail}` : ""}${i.late ? `\n  (${i.late})` : ""}`).join("\n");
  const htmlItems = items
    .map(
      (i) => `<tr><td style="padding:12px 0;border-top:1px solid #EDF0F8">
        <div style="font:600 16px/1.35 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:${INK}">${esc(i.title)}</div>
        ${i.detail ? `<div style="font:400 14px/1.5 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:${MUTED};padding-top:2px">${esc(i.detail)}</div>` : ""}
        ${i.late ? `<div style="font:400 13px/1.5 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:${FAINT};padding-top:2px">${esc(i.late)}</div>` : ""}
      </td></tr>`,
    )
    .join("");

  return {
    subject,
    text: `${items.length === 1 ? "A reminder you set in LifePilot:" : "Reminders you set in LifePilot:"}

${textLines}

Snooze or mark them done: ${appUrl}/reminders

You're getting this because email reminders are on and LifePilot wasn't open. Turn them off in Settings: ${settingsUrl}`,
    html: layout({
      preheader: items.length === 1 ? (first.detail ?? "A reminder you set in LifePilot") : items.map((i) => i.title).join(", "),
      heading: items.length === 1 ? first.title : `${items.length} reminders`,
      body:
        items.length === 1
          ? (first.detail ? p(esc(first.detail)) : p("A reminder you set in LifePilot.")) + (first.late ? p(`<span style="color:${FAINT}">${esc(first.late)}</span>`) : "")
          : `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${htmlItems}</table>`,
      button: { label: "Open reminders", url: `${appUrl}/reminders` },
      footer: `You’re getting this because email reminders are on and LifePilot wasn’t open when ${items.length === 1 ? "it" : "they"} came due. <a href="${esc(settingsUrl)}" style="color:${FAINT}">Turn email reminders off</a>.`,
    }),
  };
}

/**
 * An invitation to a household. It goes to an address that may not have an
 * account yet, so it covers both: sign in and accept, or sign up with this
 * address first. The invitation is accepted inside the app, not by the link.
 */
export function householdInviteEmail({ inviter, household, email, appUrl }: { inviter: string; household: string; email: string; appUrl: string }): RenderedEmail {
  const open = `${appUrl}/settings#household`;
  const signUp = `${appUrl}/sign-up`;
  return {
    subject: `${inviter} invited you to “${household}” on LifePilot`,
    text: `${inviter} invited you to join their household, “${household}”, on LifePilot.

Members share the areas they choose (with their tasks, events, notes and bills) and any documents they pick. Everything else stays private.

Already use LifePilot? Sign in and accept under Settings, Household: ${open}
New to it? Create an account with this address (${email}) and the invitation will be waiting: ${signUp}

The invitation lasts 14 days. If you weren't expecting it, ignore this email.

LifePilot`,
    html: layout({
      preheader: `Join ${household} to share tasks, events, notes, bills and documents.`,
      heading: `Join “${household}”`,
      body:
        p(`${esc(inviter)} invited you to join their household on LifePilot. Members share the areas they choose, with their tasks, events, notes and bills, and any documents they pick. Everything else stays private.`) +
        p(`New to LifePilot? <a href="${esc(signUp)}" style="color:${ACCENT}">Create an account</a> with this address (${esc(email)}) and the invitation will be waiting.`),
      button: { label: "Open the invitation", url: open },
      footer: `The invitation lasts 14 days. If you weren’t expecting it, ignore this email.`,
    }),
  };
}
