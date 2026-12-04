import { localDay } from "@lifepilot/core/habits";
import { bills, emailOutbox, householdInvites, householdMembers, households, notes, reminders, tasks, transactions, user } from "@lifepilot/db";
import { and, eq, inArray, notExists, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { deleteAccount, exportAccount } from "@/server/services/account";
import { createArea, deleteArea, listAreas, updateArea } from "@/server/services/areas";
import { deleteDocument, expiringDocuments, getDocument, listDocuments, readDocumentFile, rereadDocument, updateDocument, uploadDocument } from "@/server/services/documents";
import { createEvent, getEvent, listOccurrences, updateEvent } from "@/server/services/events";
import {
  acceptInvite,
  cancelInvite,
  createHousehold,
  declineInvite,
  getHousehold,
  inviteMember,
  leaveHousehold,
  MAX_HOUSEHOLD,
  removeMember,
  renameHousehold,
} from "@/server/services/household";
import { billsDueSoon, createBill, listBills, payBill, updateBill } from "@/server/services/money";
import { createNote, listNotes, updateNote } from "@/server/services/notes";
import { createReminder } from "@/server/services/reminders";
import { searchAll } from "@/server/services/search";
import { createTask, deleteTask, getTask, listTasks, updateTask } from "@/server/services/tasks";
import { updatePreferences } from "@/server/services/preferences";

const A = "house-user-a"; // Ama: starts the household
const B = "house-user-b"; // Kofi: joins it
const C = "house-user-c"; // Esi: outside it
const IDS = [A, B, C];
const TZ = "Africa/Accra";
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

async function cleanup() {
  await db.delete(user).where(inArray(user.id, IDS));
  await db.delete(emailOutbox).where(sql`${emailOutbox.toAddress} like '%@house.test'`);
  await db.delete(householdInvites).where(sql`${householdInvites.email} like '%@house.test'`);
  // Households left with nobody in them (users deleted directly, not through deleteAccount).
  await db.delete(households).where(notExists(db.select().from(householdMembers).where(eq(householdMembers.householdId, households.id))));
}

beforeEach(async () => {
  await cleanup();
  await db.insert(user).values([
    { id: A, name: "Ama Mensah", email: "ama@house.test", emailVerified: true },
    { id: B, name: "Kofi Boateng", email: "Kofi@House.test", emailVerified: true },
    { id: C, name: "Esi Owusu", email: "esi@house.test", emailVerified: true },
  ]);
});
afterAll(cleanup);

/** Ama's household with Kofi in it. */
async function family() {
  await createHousehold(A, { name: "Mensah home" });
  const sent = await inviteMember(A, { email: "kofi@house.test" });
  await acceptInvite(B, sent.household!.invites[0]!.id);
}

/** A shared area of Ama's, with Kofi in the household. */
async function sharedArea(name = "Home") {
  await family();
  const area = await createArea(A, { name });
  await updateArea(A, area.id, { shared: true });
  return area;
}

describe("joining", () => {
  it("invites by email and is accepted by the account with that address", async () => {
    const h = await createHousehold(A, { name: "Mensah home" });
    expect(h.household).toMatchObject({ name: "Mensah home", role: "owner" });
    await expect(createHousehold(A, { name: "Another" })).rejects.toMatchObject({ status: 409 });

    const sent = await inviteMember(A, { email: " KOFI@house.test " });
    const invite = sent.household!.invites[0]!;
    expect(invite.email).toBe("kofi@house.test");
    const [mail] = await db.select().from(emailOutbox).where(eq(emailOutbox.toAddress, "kofi@house.test"));
    expect(mail).toMatchObject({ kind: "household_invite", subject: "Ama Mensah invited you to “Mensah home” on LifePilot" });
    expect(mail!.textBody).toContain("/settings#household");

    // Kofi sees it; Esi can't act on it.
    const kofi = await getHousehold(B);
    expect(kofi.household).toBeNull();
    expect(kofi.invitations).toMatchObject([{ id: invite.id, household: "Mensah home", invitedBy: "Ama Mensah" }]);
    expect((await getHousehold(C)).invitations).toHaveLength(0);
    await expect(acceptInvite(C, invite.id)).rejects.toMatchObject({ status: 404 });
    await expect(declineInvite(C, invite.id)).rejects.toMatchObject({ status: 404 });

    const joined = await acceptInvite(B, invite.id);
    expect(joined.household).toMatchObject({ name: "Mensah home", role: "member", invites: [] });
    expect(joined.household!.members.map((m) => m.name)).toEqual(["Ama Mensah", "Kofi Boateng"]);
    expect(joined.invitations).toHaveLength(0);
  });

  it("answers the same for addresses with and without an account, and doesn't email twice in a row", async () => {
    await createHousehold(A, { name: "Mensah home" });
    await inviteMember(A, { email: "nobody@house.test" });
    await expect(inviteMember(A, { email: "nobody@house.test" })).rejects.toMatchObject({ status: 409, code: "invited" });
    await expect(inviteMember(A, { email: "ama@house.test" })).rejects.toMatchObject({ status: 422 });
    await expect(inviteMember(A, { email: "not an email" })).rejects.toMatchObject({ name: "ZodError" });
    // Only the owner invites, and not someone already in.
    const toKofi = (await inviteMember(A, { email: "kofi@house.test" })).household!.invites.find((i) => i.email === "kofi@house.test")!;
    await acceptInvite(B, toKofi.id);
    await expect(inviteMember(B, { email: "esi@house.test" })).rejects.toMatchObject({ status: 403 });
    await expect(inviteMember(A, { email: "kofi@house.test" })).rejects.toMatchObject({ status: 409, code: "already_member" });
  });

  it("can be declined or cancelled, and expires", async () => {
    await createHousehold(A, { name: "Mensah home" });
    const one = (await inviteMember(A, { email: "kofi@house.test" })).household!.invites[0]!;
    await declineInvite(B, one.id);
    expect((await getHousehold(A)).household!.invites).toHaveLength(0);

    const two = (await inviteMember(A, { email: "esi@house.test" })).household!.invites[0]!;
    await cancelInvite(A, two.id);
    await expect(acceptInvite(C, two.id)).rejects.toMatchObject({ status: 404 });

    await db.delete(emailOutbox).where(eq(emailOutbox.toAddress, "esi@house.test"));
    const three = (await inviteMember(A, { email: "esi@house.test" })).household!.invites[0]!;
    await db.update(householdInvites).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(householdInvites.id, three.id));
    expect((await getHousehold(C)).invitations).toHaveLength(0);
    await expect(acceptInvite(C, three.id)).rejects.toMatchObject({ status: 404 });
  });

  it("keeps one household per person, and a limit on its size", async () => {
    await family();
    await createHousehold(C, { name: "Owusu flat" });
    const toKofi = (await inviteMember(C, { email: "kofi@house.test" })).household!.invites[0]!;
    await expect(acceptInvite(B, toKofi.id)).rejects.toMatchObject({ status: 409, code: "already_member" });

    // Fill Ama's household with invitations up to the limit (2 members already).
    for (let i = 0; i < MAX_HOUSEHOLD - 2; i++) {
      await db.insert(householdInvites).values({ householdId: (await getHousehold(A)).household!.id, email: `filler${i}@house.test`, expiresAt: new Date(Date.now() + 86_400_000) });
    }
    await expect(inviteMember(A, { email: "esi@house.test" })).rejects.toMatchObject({ status: 409, code: "full" });
  });

  it("needs a confirmed email to accept", async () => {
    await createHousehold(A, { name: "Mensah home" });
    const inv = (await inviteMember(A, { email: "kofi@house.test" })).household!.invites[0]!;
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, B));
    await expect(acceptInvite(B, inv.id)).rejects.toMatchObject({ status: 403 });
  });

  it("lets only the owner rename it or remove people", async () => {
    await family();
    await expect(renameHousehold(B, { name: "Ours" })).rejects.toMatchObject({ status: 403 });
    expect((await renameHousehold(A, { name: "Ours" })).household!.name).toBe("Ours");
    await expect(removeMember(B, A)).rejects.toMatchObject({ status: 403 });
    await removeMember(A, B);
    expect((await getHousehold(B)).household).toBeNull();
  });
});

describe("shared areas", () => {
  it("shows a shared area and everything in it to every member, and nothing else", async () => {
    const home = await sharedArea();
    const mine = await createArea(A, { name: "Work" });
    const chore = await createTask(A, { title: "Fix the gate", areaId: home.id });
    const privateTask = await createTask(A, { title: "Quarterly report", areaId: mine.id });
    const loose = await createTask(A, { title: "No area" });
    await createNote(A, { title: "Wi-Fi password", body: "mango-42", areaId: home.id });
    await createNote(A, { title: "Diary", body: "private" });
    await createEvent(A, { title: "Family dinner", startsAt: inHours(2), endsAt: inHours(3), areaId: home.id });
    await createEvent(A, { title: "Dentist", startsAt: inHours(4), endsAt: inHours(5) });
    await updatePreferences(A, { currency: "GHS" });
    const today = localDay(new Date(), TZ);
    const ecg = await createBill(A, { title: "ECG prepaid", amount: 200, category: "utilities", dueOn: today, areaId: home.id }, TZ);
    await createBill(A, { title: "Gym", amount: 150, category: "health", dueOn: today }, TZ);

    const areas = await listAreas(B);
    expect(areas).toMatchObject([{ id: home.id, name: "Home", mine: false, ownerName: "Ama Mensah" }]);
    expect((await listTasks(B, { view: "all" }, TZ)).map((t) => t.title)).toEqual(["Fix the gate"]);
    expect((await listNotes(B, {})).map((n) => n.title)).toEqual(["Wi-Fi password"]);
    expect((await listOccurrences(B, new Date(), new Date(inHours(24)), TZ)).map((e) => e.title)).toEqual(["Family dinner"]);
    expect((await listBills(B)).map((b) => b.title)).toEqual(["ECG prepaid"]);
    expect((await billsDueSoon(B, TZ)).map((b) => b.title)).toEqual(["ECG prepaid"]);
    expect((await searchAll(B, "mango")).map((r) => r.title)).toEqual(["Wi-Fi password"]);
    expect(await searchAll(B, "diary")).toHaveLength(0);
    await expect(getTask(B, privateTask.id)).rejects.toMatchObject({ status: 404 });
    await expect(getTask(B, loose.id)).rejects.toMatchObject({ status: 404 });

    // Esi, outside the household, sees none of it.
    expect(await listAreas(C)).toHaveLength(0);
    expect(await listTasks(C, { view: "all" }, TZ)).toHaveLength(0);
    await expect(getTask(C, chore.id)).rejects.toMatchObject({ status: 404 });
    await expect(payBill(C, ecg.id, {}, TZ)).rejects.toMatchObject({ status: 404 });
  });

  it("lets members edit, add to and complete what's shared", async () => {
    const home = await sharedArea();
    const chore = await createTask(A, { title: "Fix the gate", areaId: home.id, dueAt: inHours(1), recurrence: "FREQ=WEEKLY" });
    const { task, next } = await updateTask(B, chore.id, { status: "completed" }, TZ);
    expect(task.status).toBe("completed");
    // The next week's one is still Ama's, in the shared area.
    expect(next).toMatchObject({ userId: A, areaId: home.id });

    const kofis = await createTask(B, { title: "Buy gas", areaId: home.id });
    expect((await listTasks(A, { view: "all" }, TZ)).map((t) => t.title)).toContain("Buy gas");
    await deleteTask(A, kofis.id);

    const note = await createNote(A, { title: "Shopping", areaId: home.id });
    expect((await updateNote(B, note.id, { body: "rice, oil" })).body).toBe("rice, oil");
  });

  it("refuses a note save made on a version someone else has changed since", async () => {
    const home = await sharedArea();
    const note = await createNote(A, { title: "Shopping", body: "rice", areaId: home.id });
    const base = note.updatedAt.toISOString();
    const kofis = await updateNote(B, note.id, { body: "rice, oil", baseUpdatedAt: base });
    await expect(updateNote(A, note.id, { body: "rice, eggs", baseUpdatedAt: base })).rejects.toMatchObject({ status: 409, code: "note_changed" });
    expect((await db.select().from(notes).where(eq(notes.id, note.id)))[0]!.body).toBe("rice, oil");
    // On the latest version, or saving regardless, it goes through.
    expect((await updateNote(A, note.id, { body: "rice, oil, eggs", baseUpdatedAt: kofis.updatedAt.toISOString() })).body).toBe("rice, oil, eggs");
    expect((await updateNote(B, note.id, { pinned: true })).body).toBe("rice, oil, eggs");
  });

  it("keeps someone else's item in the shared areas", async () => {
    const home = await sharedArea();
    const garden = await createArea(A, { name: "Garden" });
    await updateArea(A, garden.id, { shared: true });
    const kofiPrivate = await createArea(B, { name: "Kofi's work" });
    const chore = await createTask(A, { title: "Fix the gate", areaId: home.id });

    await expect(updateTask(B, chore.id, { areaId: null }, TZ)).rejects.toMatchObject({ status: 403, code: "not_yours" });
    await expect(updateTask(B, chore.id, { areaId: kofiPrivate.id }, TZ)).rejects.toMatchObject({ status: 403 });
    expect((await updateTask(B, chore.id, { areaId: garden.id }, TZ)).task.areaId).toBe(garden.id);
    // Ama can take her own task out.
    expect((await updateTask(A, chore.id, { areaId: null }, TZ)).task.areaId).toBeNull();
    // An area Kofi can't see isn't one he can file under.
    const amaPrivate = await createArea(A, { name: "Ama's work" });
    await expect(createTask(B, { title: "x", areaId: amaPrivate.id })).rejects.toMatchObject({ status: 422 });
  });

  it("puts subtasks in their parent's area", async () => {
    const home = await sharedArea();
    const parent = await createTask(A, { title: "Move house", areaId: home.id });
    const sub = await createTask(B, { title: "Pack books", parentId: parent.id });
    expect(sub.areaId).toBe(home.id);
    expect((await getTask(A, parent.id)).subtasks.map((s) => s.title)).toEqual(["Pack books"]);

    // Ama takes the parent private: the subtask goes with it, to her.
    await updateTask(A, parent.id, { areaId: null }, TZ);
    const [moved] = await db.select().from(tasks).where(eq(tasks.id, sub.id));
    expect(moved).toMatchObject({ areaId: null, userId: A });
    await expect(getTask(B, sub.id)).rejects.toMatchObject({ status: 404 });
  });

  it("lets only the owner change or delete the area itself", async () => {
    const home = await sharedArea();
    await expect(updateArea(B, home.id, { name: "Mine now" })).rejects.toMatchObject({ status: 403 });
    await expect(deleteArea(B, home.id)).rejects.toMatchObject({ status: 403 });
    await expect(updateArea(C, home.id, { name: "x" })).rejects.toMatchObject({ status: 404 });
  });

  it("needs a household to share", async () => {
    const a = await createArea(C, { name: "Flat" });
    await expect(updateArea(C, a.id, { shared: true })).rejects.toMatchObject({ status: 409, code: "no_household" });
  });

  it("gives each member their own event reminder, all moving with the event", async () => {
    const home = await sharedArea();
    const e = await createEvent(A, { title: "Family dinner", startsAt: inHours(5), endsAt: inHours(6), areaId: home.id, remindMinutesBefore: 30 });
    expect((await getEvent(B, e.id)).remindMinutesBefore).toBeNull();
    await updateEvent(B, e.id, { remindMinutesBefore: 60 });
    expect((await getEvent(A, e.id)).remindMinutesBefore).toBe(30);
    expect((await getEvent(B, e.id)).remindMinutesBefore).toBe(60);

    const start = new Date(Date.now() + 8 * 3600_000);
    await updateEvent(A, e.id, { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3600_000).toISOString() });
    const rs = await db.select().from(reminders).where(eq(reminders.eventId, e.id));
    const at = (u: string) => rs.find((r) => r.userId === u)!.remindAt.getTime();
    expect(start.getTime() - at(A)).toBe(30 * 60_000);
    expect(start.getTime() - at(B)).toBe(60 * 60_000);

    await updateEvent(B, e.id, { remindMinutesBefore: null });
    expect((await db.select().from(reminders).where(eq(reminders.eventId, e.id))).map((r) => r.userId)).toEqual([A]);
  });

  it("records a shared bill's payment for whoever paid", async () => {
    const home = await sharedArea();
    await updatePreferences(A, { currency: "GHS" });
    const today = localDay(new Date(), TZ);
    const rent = await createBill(A, { title: "Rent", amount: 1500, category: "housing", dueOn: today, recurrence: "FREQ=MONTHLY", areaId: home.id }, TZ);
    expect((await updateBill(B, rent.id, { amount: 1600 }, TZ)).amountMinor).toBe(160_000);
    const { transaction, bill } = await payBill(B, rent.id, {}, TZ);
    expect(transaction).toMatchObject({ userId: B, amountMinor: 160_000, areaId: null });
    expect(bill.userId).toBe(A);
    expect(await db.select().from(transactions).where(eq(transactions.userId, A))).toHaveLength(0);
  });
});

describe("shared bills", () => {
  const soon = () => localDay(new Date(Date.now() + 20 * 86_400_000), TZ);
  const billReminders = async (id: string) =>
    (await db.select().from(reminders).where(eq(reminders.billId, id))).map((r) => `${r.userId}:${r.status}`).sort();

  it("remind everyone in the household, and paying clears it for all", async () => {
    const home = await sharedArea();
    await updatePreferences(A, { currency: "GHS" });
    const rent = await createBill(A, { title: "Rent", amount: 1500, category: "housing", dueOn: soon(), recurrence: "FREQ=MONTHLY", remindDaysBefore: 3, areaId: home.id }, TZ);
    expect(await billReminders(rent.id)).toEqual([`${A}:pending`, `${B}:pending`].sort());

    // Both reminders have gone off; Kofi pays.
    await db.update(reminders).set({ status: "fired", firedAt: new Date() }).where(eq(reminders.billId, rent.id));
    await payBill(B, rent.id, {}, TZ);
    expect(await billReminders(rent.id)).toEqual([`${A}:done`, `${A}:pending`, `${B}:done`, `${B}:pending`].sort());
  });

  it("start reminding a member who joins, and an area once it's shared", async () => {
    await createHousehold(A, { name: "Mensah home" });
    const home = await createArea(A, { name: "Home" });
    await updatePreferences(A, { currency: "GHS" });
    const rent = await createBill(A, { title: "Rent", amount: 1500, category: "housing", dueOn: soon(), remindDaysBefore: 3, areaId: home.id }, TZ);
    expect(await billReminders(rent.id)).toEqual([`${A}:pending`]);
    await updateArea(A, home.id, { shared: true });
    expect(await billReminders(rent.id)).toEqual([`${A}:pending`]);

    const inv = (await inviteMember(A, { email: "kofi@house.test" })).household!.invites[0]!;
    await acceptInvite(B, inv.id);
    expect(await billReminders(rent.id)).toEqual([`${A}:pending`, `${B}:pending`].sort());

    await updateArea(A, home.id, { shared: false });
    expect(await billReminders(rent.id)).toEqual([`${A}:pending`]);
  });
});

describe("stopping sharing", () => {
  it("gives everyone back what they added when the owner stops sharing an area", async () => {
    const home = await sharedArea();
    const kofis = await createTask(B, { title: "Buy gas", areaId: home.id });
    const amas = await createTask(A, { title: "Fix the gate", areaId: home.id });
    await createReminder(B, { title: "Gas!", remindAt: inHours(1), taskId: kofis.id });
    await createReminder(B, { title: "Gate!", remindAt: inHours(1), taskId: amas.id });
    await updateArea(A, home.id, { shared: false });

    expect((await db.select().from(tasks).where(eq(tasks.id, kofis.id)))[0]).toMatchObject({ userId: B, areaId: null });
    expect((await listTasks(B, { view: "all" }, TZ)).map((t) => t.title)).toEqual(["Buy gas"]);
    // His reminder on his own task stays; the one on Ama's task, which he can't open now, goes.
    expect((await db.select().from(reminders).where(eq(reminders.userId, B))).map((r) => r.title)).toEqual(["Gas!"]);
  });

  it("lets a member who leaves take what they added (the default)", async () => {
    const home = await sharedArea();
    const kofiArea = await createArea(B, { name: "Car" });
    await updateArea(B, kofiArea.id, { shared: true });
    const gas = await createTask(B, { title: "Buy gas", areaId: home.id });
    const parent = await createTask(A, { title: "Move house", areaId: home.id });
    const sub = await createTask(B, { title: "Pack books", parentId: parent.id });
    const oil = await createTask(A, { title: "Check the oil", areaId: kofiArea.id });
    const note = await createNote(B, { title: "Meter number", areaId: home.id });
    await updatePreferences(B, { currency: "GHS" });
    const bill = await createBill(B, { title: "Water", amount: 80, category: "utilities", dueOn: localDay(new Date(Date.now() + 20 * 86_400_000), TZ), remindDaysBefore: 3, areaId: home.id }, TZ);
    const { document: doc } = await uploadDocument(B, new File(["%PDF-1.4 kofi's licence"], "licence.pdf"));
    await updateDocument(B, doc.id, { shared: true });

    await leaveHousehold(B);

    // Kofi keeps what he added, out of Ama's area; a subtask stays with its parent.
    const row = async (id: string) => (await db.select().from(tasks).where(eq(tasks.id, id)))[0]!;
    expect(await row(gas.id)).toMatchObject({ userId: B, areaId: null });
    expect(await row(sub.id)).toMatchObject({ userId: A, areaId: home.id });
    expect((await db.select().from(notes).where(eq(notes.id, note.id)))[0]).toMatchObject({ userId: B, areaId: null });
    expect((await db.select().from(bills).where(eq(bills.id, bill.id)))[0]).toMatchObject({ userId: B, areaId: null });
    expect((await db.select().from(reminders).where(eq(reminders.billId, bill.id))).map((r) => r.userId)).toEqual([B]);
    // Ama takes back what she put in Kofi's area, which is now just his.
    expect(await row(oil.id)).toMatchObject({ userId: A, areaId: null });
    const [car] = await listAreas(B);
    expect(car).toMatchObject({ id: kofiArea.id, householdId: null });
    expect(await listAreas(A)).toMatchObject([{ id: home.id }]);
    expect(await listDocuments(A, {})).toHaveLength(0);
    expect((await getHousehold(A)).household!.members).toHaveLength(1);
  });

  it("lets a member who leaves leave what they added for the household", async () => {
    const home = await sharedArea();
    const gas = await createTask(B, { title: "Buy gas", areaId: home.id });
    await updatePreferences(B, { currency: "GHS" });
    const bill = await createBill(B, { title: "Water", amount: 80, category: "utilities", dueOn: localDay(new Date(Date.now() + 20 * 86_400_000), TZ), remindDaysBefore: 3, areaId: home.id }, TZ);

    await leaveHousehold(B, { items: "leave" });

    expect((await db.select().from(tasks).where(eq(tasks.id, gas.id)))[0]).toMatchObject({ userId: A, areaId: home.id });
    expect((await db.select().from(bills).where(eq(bills.id, bill.id)))[0]!.userId).toBe(A);
    expect((await db.select().from(reminders).where(eq(reminders.billId, bill.id))).map((r) => r.userId)).toEqual([A]);
    expect(await listTasks(B, { view: "all" }, TZ)).toHaveLength(0);
  });

  it("takes what a removed member added with them", async () => {
    const home = await sharedArea();
    const gas = await createTask(B, { title: "Buy gas", areaId: home.id });
    await removeMember(A, B);
    expect((await db.select().from(tasks).where(eq(tasks.id, gas.id)))[0]).toMatchObject({ userId: B, areaId: null });
  });

  it("hands the household on when the owner leaves, and deletes it when it's empty", async () => {
    await family();
    await leaveHousehold(A);
    expect((await getHousehold(B)).household).toMatchObject({ role: "owner", members: [{ name: "Kofi Boateng" }] });
    const id = (await getHousehold(B)).household!.id;
    await leaveHousehold(B);
    expect(await db.select().from(households).where(eq(households.id, id))).toHaveLength(0);
  });

  it("deletes what a member added with their account, unless they leave it for the household", async () => {
    const home = await sharedArea();
    const gas = await createTask(B, { title: "Buy gas", areaId: home.id });
    const mine = await createTask(B, { title: "Kofi's private task" });
    await deleteAccount(B);
    expect(await db.select().from(tasks).where(inArray(tasks.id, [gas.id, mine.id]))).toHaveLength(0);
  });

  it("can leave a deleted member's additions with the household", async () => {
    const home = await sharedArea();
    const gas = await createTask(B, { title: "Buy gas", areaId: home.id });
    await deleteAccount(B, "leave");
    expect((await db.select().from(tasks).where(eq(tasks.id, gas.id)))[0]!.userId).toBe(A);
  });

  it("includes the household in the export", async () => {
    await family();
    const data = await exportAccount(B);
    expect(data.household.household).toMatchObject({ name: "Mensah home", role: "member" });
    expect(data.household.household!.members.map((m) => m.name)).toEqual(["Ama Mensah", "Kofi Boateng"]);
  });
});

describe("shared documents", () => {
  it("can be read by members, and changed only by the owner", async () => {
    await family();
    const { document: doc } = await uploadDocument(A, new File(["%PDF-1.4 tenancy agreement for the flat"], "Tenancy.pdf"));
    expect(await listDocuments(B, {})).toHaveLength(0);
    await expect(getDocument(B, doc.id)).rejects.toMatchObject({ status: 404 });

    await updateDocument(A, doc.id, { shared: true, expiresOn: localDay(new Date(Date.now() + 10 * 86_400_000), TZ) });
    expect((await listDocuments(B, {})).map((d) => d.title)).toEqual(["Tenancy"]);
    expect((await getDocument(B, doc.id)).title).toBe("Tenancy");
    expect((await readDocumentFile(B, doc.id, "original")).mimeType).toBe("application/pdf");
    expect((await expiringDocuments(B, TZ)).map((d) => d.title)).toEqual(["Tenancy"]);

    await expect(updateDocument(B, doc.id, { title: "Mine" })).rejects.toMatchObject({ status: 403, code: "read_only" });
    await expect(deleteDocument(B, doc.id)).rejects.toMatchObject({ status: 403 });
    await expect(rereadDocument(B, doc.id)).rejects.toMatchObject({ status: 403 });
    // Outside the household: not there at all.
    await expect(getDocument(C, doc.id)).rejects.toMatchObject({ status: 404 });
    await expect(readDocumentFile(C, doc.id, "original")).rejects.toMatchObject({ status: 404 });

    await updateDocument(A, doc.id, { shared: false });
    expect(await listDocuments(B, {})).toHaveLength(0);
  });

  it("needs a household to share", async () => {
    const { document: doc } = await uploadDocument(C, new File(["%PDF-1.4 esi"], "esi.pdf"));
    await expect(updateDocument(C, doc.id, { shared: true })).rejects.toMatchObject({ status: 409 });
    expect(await db.select().from(householdMembers).where(and(eq(householdMembers.userId, C)))).toHaveLength(0);
  });
});
