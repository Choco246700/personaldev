import { localDay } from "@lifepilot/core/habits";
import { addDay } from "@lifepilot/core/habits";
import { reminders, user } from "@lifepilot/db";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { exportAccount } from "@/server/services/account";
import {
  billsDueSoon,
  createBill,
  createTransaction,
  deleteTransaction,
  listBills,
  listTransactions,
  moneySummary,
  payBill,
  setBudget,
  updateBill,
  updateTransaction,
} from "@/server/services/money";
import { updatePreferences } from "@/server/services/preferences";

const A = "money-user-a";
const B = "money-user-b";
const TZ = "Africa/Accra";
const today = () => localDay(new Date(), TZ);
const month = () => today().slice(0, 7);

beforeEach(async () => {
  await db.delete(user).where(inArray(user.id, [A, B]));
  await db.insert(user).values([
    { id: A, name: "Ama", email: "money-a@test.local" },
    { id: B, name: "Kofi", email: "money-b@test.local" },
  ]);
  await updatePreferences(A, { currency: "GHS" });
});
afterAll(async () => {
  await db.delete(user).where(inArray(user.id, [A, B]));
});

describe("transactions", () => {
  it("stores minor units in the account's currency, and needs one", async () => {
    const t = await createTransaction(A, { kind: "expense", amount: 12.5, category: "food", title: "Lunch", occurredOn: today() });
    expect(t).toMatchObject({ amountMinor: 1250, currency: "GHS" });
    await expect(createTransaction(B, { kind: "expense", amount: 5, category: "food", title: "x", occurredOn: today() })).rejects.toMatchObject({ status: 422 });
    const yen = await createTransaction(B, { kind: "expense", amount: 1500, currency: "JPY", category: "food", title: "Ramen", occurredOn: today() });
    expect(yen.amountMinor).toBe(1500);
  });

  it("edits, searches and deletes only your own", async () => {
    const t = await createTransaction(A, { kind: "expense", amount: 30, category: "transport", title: "Trotro to campus", occurredOn: today() });
    expect((await updateTransaction(A, t.id, { amount: 32.4 })).amountMinor).toBe(3240);
    await expect(updateTransaction(A, t.id, { currency: "USD" })).rejects.toMatchObject({ status: 422 });
    await expect(updateTransaction(B, t.id, { amount: 1 })).rejects.toMatchObject({ status: 404 });
    expect(await listTransactions(A, { month: month(), q: "campus" })).toHaveLength(1);
    expect(await listTransactions(B, { month: month() })).toHaveLength(0);
    await expect(deleteTransaction(B, t.id)).rejects.toMatchObject({ status: 404 });
    await deleteTransaction(A, t.id);
    expect(await listTransactions(A, { month: month() })).toHaveLength(0);
  });
});

describe("summary and budgets", () => {
  it("totals the month by category against budgets, keeping other currencies apart", async () => {
    const add = (kind: "expense" | "income", amount: number, category: string, extra: object = {}) =>
      createTransaction(A, { kind, amount, category, title: category, occurredOn: today(), ...extra });
    await add("income", 3000, "salary");
    await add("expense", 120, "food");
    await add("expense", 80.5, "food");
    await add("expense", 45, "transport");
    await add("expense", 20, "food", { currency: "USD" });
    await setBudget(A, { category: "food", amount: 300 });
    await setBudget(A, { category: "health", amount: 100 });

    const s = await moneySummary(A, month(), TZ);
    expect(s).toMatchObject({ currency: "GHS", income: 300000, spent: 24550 });
    expect(s.categories.find((c) => c.category === "food")).toEqual({ category: "food", spent: 20050, budget: 30000 });
    expect(s.categories.find((c) => c.category === "health")).toEqual({ category: "health", spent: 0, budget: 10000 });
    // Budgets are compared with spending in their own categories only (food, not transport).
    expect(s).toMatchObject({ budget: 40000, budgetedSpent: 20050 });
    expect(s.days).toEqual([{ day: today(), spent: 24550, budgeted: 20050 }]);
    expect(s.others).toEqual([{ currency: "USD", income: 0, spent: 2000 }]);

    await setBudget(A, { category: "food", amount: 350 });
    await setBudget(A, { category: "health", amount: null });
    const s2 = await moneySummary(A, month(), TZ);
    expect(s2.categories.find((c) => c.category === "food")!.budget).toBe(35000);
    expect(s2.categories.find((c) => c.category === "health")).toBeUndefined();
  });
});

describe("bills", () => {
  const pendingFor = (billId: string) => db.select().from(reminders).where(and(eq(reminders.billId, billId), eq(reminders.status, "pending")));

  it("reminds before it's due, and paying records spending and moves to the next due date", async () => {
    const due = addDay(today(), 10);
    const b = await createBill(A, { title: "Rent", amount: 1500, dueOn: due, recurrence: "FREQ=MONTHLY", remindDaysBefore: 3, category: "housing" }, TZ);
    expect(b).toMatchObject({ amountMinor: 150000, currency: "GHS", anchorOn: due });
    const [r] = await pendingFor(b.id);
    expect(r).toMatchObject({ title: "Pay Rent", category: "bill" });
    expect(r!.remindAt.toISOString()).toBe(`${addDay(due, -3)}T09:00:00.000Z`);

    const { bill, transaction } = await payBill(A, b.id, {}, TZ);
    expect(transaction).toMatchObject({ kind: "expense", amountMinor: 150000, category: "housing", billId: b.id, occurredOn: today() });
    expect(bill.dueOn > due).toBe(true);
    expect(bill.lastPaidOn).toBe(today());
    expect(bill.closedAt).toBeNull();
    const after = await pendingFor(b.id);
    expect(after).toHaveLength(1);
    expect(after[0]!.remindAt.toISOString().slice(0, 10)).toBe(addDay(bill.dueOn, -3));
  });

  it("asks for the amount of a varying bill, and closes a one-off when paid", async () => {
    const b = await createBill(A, { title: "Electricity", dueOn: addDay(today(), 1), remindDaysBefore: 3 }, TZ);
    // Three days before has passed: remind straight away rather than never.
    const [r] = await pendingFor(b.id);
    expect(r!.remindAt.getTime()).toBeLessThan(Date.now() + 5 * 60_000);
    await expect(payBill(A, b.id, {}, TZ)).rejects.toMatchObject({ status: 422 });
    const { bill } = await payBill(A, b.id, { amount: 210.4 }, TZ);
    expect(bill.closedAt).not.toBeNull();
    expect(await pendingFor(b.id)).toHaveLength(0);
    await expect(payBill(A, b.id, { amount: 1 }, TZ)).rejects.toMatchObject({ status: 409 });
    expect(await listBills(A)).toHaveLength(0);
    expect(await listBills(A, { closed: true })).toHaveLength(1);
  });

  it("lists what's due soon or overdue, moves with edits, and stays private", async () => {
    const late = await createBill(A, { title: "Water", amount: 60, dueOn: addDay(today(), -2), remindDaysBefore: 1 }, TZ);
    expect(await pendingFor(late.id)).toHaveLength(0); // overdue bills show on Today instead
    await createBill(A, { title: "Insurance", amount: 900, dueOn: addDay(today(), 40) }, TZ);
    expect((await billsDueSoon(A, TZ)).map((b) => b.title)).toEqual(["Water"]);

    const moved = await updateBill(A, late.id, { dueOn: addDay(today(), 5) }, TZ);
    expect(moved.anchorOn).toBe(addDay(today(), 5));
    expect(await pendingFor(late.id)).toHaveLength(1);

    await expect(payBill(B, late.id, {}, TZ)).rejects.toMatchObject({ status: 404 });
    expect(await listBills(B)).toHaveLength(0);

    const out = await exportAccount(A);
    expect(out.money.bills.map((b) => b.title).sort()).toEqual(["Insurance", "Water"]);
  });
});
