import { emailOutbox, reminders, user, verification } from "@lifepilot/db";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { reminderEmail } from "@/server/email/templates";
import { updatePreferences } from "@/server/services/preferences";
import { fireAndEmailDueReminders } from "@/server/services/reminder-mail";
import { createReminder } from "@/server/services/reminders";

const V = "mail-verified";
const U = "mail-unverified";
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const outbox = (userId: string) => db.select().from(emailOutbox).where(eq(emailOutbox.userId, userId));

beforeEach(async () => {
  await db.delete(user).where(inArray(user.id, [V, U]));
  await db.insert(user).values([
    { id: V, name: "Ama Mensah", email: "ama@mail.test", emailVerified: true },
    { id: U, name: "Kofi", email: "kofi@mail.test", emailVerified: false },
  ]);
  for (const id of [V, U]) await updatePreferences(id, { timezone: "Africa/Accra", quietStart: null, quietEnd: null });
});
afterAll(async () => {
  await db.delete(user).where(inArray(user.id, [V, U]));
  await db.delete(emailOutbox).where(eq(emailOutbox.toAddress, "nobody@mail.test"));
});

describe("reminder emails", () => {
  it("fires reminders nobody saw and emails confirmed addresses", async () => {
    const r = await createReminder(V, { title: "Call mum", remindAt: ago(5) });
    const res = await fireAndEmailDueReminders();
    expect(res.fired).toBeGreaterThanOrEqual(1);
    const [fired] = await db.select().from(reminders).where(eq(reminders.id, r.id));
    expect(fired!.status).toBe("fired");
    const [mail] = await outbox(V);
    expect(mail).toMatchObject({ toAddress: "ama@mail.test", kind: "reminder", subject: "Reminder: Call mum", status: "queued" });
    expect(mail!.htmlBody).toContain("/reminders");
  });

  it("leaves reminders an open tab may still show", async () => {
    await createReminder(V, { title: "Just due", remindAt: ago(0.5) });
    await fireAndEmailDueReminders();
    expect(await outbox(V)).toHaveLength(0);
  });

  it("puts several due reminders in one email", async () => {
    await createReminder(V, { title: "Water plants", remindAt: ago(10) });
    await createReminder(V, { title: "Pay ECG bill", remindAt: ago(6) });
    await fireAndEmailDueReminders();
    const mails = await outbox(V);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toBe("2 reminders: Water plants and 1 more");
  });

  it("doesn't email unconfirmed addresses or people who turned it off", async () => {
    await createReminder(U, { title: "Unverified", remindAt: ago(5) });
    await updatePreferences(V, { emailReminders: false });
    await createReminder(V, { title: "Opted out", remindAt: ago(5) });
    const res = await fireAndEmailDueReminders();
    expect(res.fired).toBeGreaterThanOrEqual(2);
    expect(await outbox(U)).toHaveLength(0);
    expect(await outbox(V)).toHaveLength(0);
  });

  it("holds the email until quiet hours end", async () => {
    // Quiet from an hour ago until an hour from now, in Accra (UTC+0).
    const hhmm = (d: Date) => d.toISOString().slice(11, 16);
    const end = new Date(Date.now() + 60 * 60_000);
    await updatePreferences(V, { quietStart: hhmm(new Date(Date.now() - 60 * 60_000)), quietEnd: hhmm(end) });
    await createReminder(V, { title: "Late thought", remindAt: ago(5) });
    await fireAndEmailDueReminders();
    const [mail] = await outbox(V);
    expect(Math.abs(mail!.notBefore.getTime() - end.getTime())).toBeLessThan(60_000);
  });

  it("escapes what people type", () => {
    const { html, subject } = reminderEmail({ items: [{ title: `<img src=x onerror="alert(1)">`, detail: null, late: null }], appUrl: "https://a.test", settingsUrl: "https://a.test/settings" });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(subject).toBe(`Reminder: <img src=x onerror="alert(1)">`); // plain-text header, not HTML
  });
});

describe("account emails", () => {
  it("queues a password reset link that works for an hour", async () => {
    await auth.api.requestPasswordReset({ body: { email: "ama@mail.test", redirectTo: "/reset-password" } });
    const [mail] = await db.select().from(emailOutbox).where(and(eq(emailOutbox.userId, V), eq(emailOutbox.kind, "password_reset")));
    expect(mail!.subject).toBe("Reset your LifePilot password");
    expect(mail!.textBody).toMatch(/http:\/\/localhost:3000\/api\/auth\/reset-password\/[\w-]+\?callbackURL=%2Freset-password/);
  });

  it("answers the same way for an unknown address, and sends nothing", async () => {
    const before = await db.select().from(emailOutbox);
    const res = await auth.api.requestPasswordReset({ body: { email: "nobody@mail.test", redirectTo: "/reset-password" } });
    expect(res).toMatchObject({ status: true });
    expect(await db.select().from(emailOutbox)).toHaveLength(before.length);
  });
});

describe("confirming an email with a code", () => {
  const KOFI = "kofi@mail.test";
  const confirmation = async () => {
    const rows = await db.select().from(emailOutbox).where(and(eq(emailOutbox.userId, U), eq(emailOutbox.kind, "verify_email")));
    const newest = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]!;
    return { ...newest, textBody: newest.textBody ?? "", htmlBody: newest.htmlBody ?? "" };
  };
  const codeIn = (text: string) => text.match(/Or enter this code[^\n]*\n(\d{3}) (\d{3})/)?.slice(1).join("") ?? null;
  const send = () => auth.api.sendVerificationEmail({ body: { email: KOFI } });
  const verified = async () => (await db.select({ v: user.emailVerified }).from(user).where(eq(user.id, U)))[0]!.v;

  beforeEach(async () => {
    await db.delete(emailOutbox).where(eq(emailOutbox.userId, U));
    await db.delete(verification).where(eq(verification.identifier, `email-verification-otp-${KOFI}`));
  });

  it("sends a code with the link, and the code confirms and signs in once", async () => {
    await send();
    const mail = await confirmation();
    const code = codeIn(mail.textBody);
    expect(code).toMatch(/^\d{6}$/);
    expect(mail.subject).toBe(`${code!.slice(0, 3)} ${code!.slice(3)} is your LifePilot code`);
    expect(mail.textBody).toContain("/api/auth/verify-email?token=");
    expect(mail.htmlBody).toContain(`${code!.slice(0, 3)} ${code!.slice(3)}`);
    // Stored as a hash, not the code itself.
    const [stored] = await db.select().from(verification).where(eq(verification.identifier, `email-verification-otp-${KOFI}`));
    expect(stored!.value).not.toContain(code!);

    const res = await auth.api.verifyEmailOTP({ body: { email: KOFI, otp: code! } });
    expect(res.token).toBeTruthy();
    expect(await verified()).toBe(true);
    await expect(auth.api.verifyEmailOTP({ body: { email: KOFI, otp: code! } })).rejects.toMatchObject({ body: { code: "INVALID_OTP" } });
  });

  it("stops accepting a code after five wrong tries", async () => {
    await send();
    const code = codeIn((await confirmation()).textBody)!;
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await expect(auth.api.verifyEmailOTP({ body: { email: KOFI, otp: wrong } })).rejects.toMatchObject({ body: { code: "INVALID_OTP" } });
    await expect(auth.api.verifyEmailOTP({ body: { email: KOFI, otp: code } })).rejects.toMatchObject({ body: { code: "TOO_MANY_ATTEMPTS" } });
    expect(await verified()).toBe(false);
  });

  it("cancels the code once the link is used", async () => {
    await send();
    const mail = await confirmation();
    const code = codeIn(mail.textBody)!;
    const token = mail.textBody.match(/verify-email\?token=([^&\s]+)/)![1]!;
    await auth.api.verifyEmail({ query: { token } });
    expect(await verified()).toBe(true);
    await expect(auth.api.verifyEmailOTP({ body: { email: KOFI, otp: code } })).rejects.toMatchObject({ body: { code: "INVALID_OTP" } });
  });

  it("leaves the code out after five a day, so guessing stays out of reach", async () => {
    await db.insert(emailOutbox).values(
      Array.from({ length: 5 }, (_, i) => ({ userId: U, toAddress: KOFI, kind: "verify_email", subject: "x", textBody: "x", htmlBody: "x", status: "sent" as const, createdAt: new Date(Date.now() - (i + 2) * 60 * 60_000) })),
    );
    await send();
    const mail = await confirmation();
    expect(codeIn(mail.textBody)).toBeNull();
    expect(mail.subject).toBe("Confirm your email for LifePilot");
    expect(mail.textBody).toContain("/api/auth/verify-email?token=");
  });

  it("keeps signing in and resetting passwords by code switched off", async () => {
    const post = (path: string) =>
      auth.handler(
        new Request(`http://localhost:3000/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ email: KOFI, otp: "123456", type: "sign-in" }) }),
      );
    for (const path of ["/sign-in/email-otp", "/email-otp/send-verification-otp", "/forget-password/email-otp", "/email-otp/reset-password", "/email-otp/request-password-reset"]) {
      expect((await post(path)).status, path).toBe(404);
    }
    // Confirming by code is the one that stays on (no code was sent, so this one is refused).
    expect((await post("/email-otp/verify-email")).status).toBe(400);
  });
});
