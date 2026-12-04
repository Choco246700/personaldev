import { emailOutbox, reminders, user } from "@lifepilot/db";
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
