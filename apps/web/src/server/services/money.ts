import "server-only";
import { addDay, localDay } from "@lifepilot/core/habits";
import {
  billInput,
  billPatch,
  billPay,
  budgetInput,
  monthRange,
  nextBillDue,
  shiftMonth,
  toMinor,
  transactionInput,
  transactionPatch,
  formatMoney,
} from "@lifepilot/core/money";
import { fromWallClock } from "@lifepilot/core/time";
import { areas, bills, budgets, householdMembers, reminders, transactions } from "@lifepilot/db";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { checkArea, visibleTo } from "../access";
import { db } from "../db";
import { HttpError, notFound } from "../http";
import { getPreferences } from "./preferences";

export type TransactionRow = typeof transactions.$inferSelect;
export type BillRow = typeof bills.$inferSelect;

/** Spending is private, so it's filed only under the user's own areas. */
async function assertArea(userId: string, areaId?: string | null) {
  if (!areaId) return;
  const [a] = await db.select({ id: areas.id }).from(areas).where(and(eq(areas.id, areaId), eq(areas.userId, userId)));
  if (!a) throw new HttpError(422, "invalid", "That area doesn't exist.");
}

/** The currency to write a new row in: the one sent, else the account's. */
async function currencyFor(userId: string, explicit?: string) {
  if (explicit) return explicit;
  const { currency } = await getPreferences(userId);
  if (!currency) throw new HttpError(422, "invalid", "Choose your currency in Settings first.");
  return currency;
}

const sum = (col: SQL | typeof transactions.amountMinor) => sql<number>`coalesce(sum(${col}), 0)`.mapWith(Number);

// ── Transactions ────────────────────────────────────────────────────────
export async function listTransactions(userId: string, opts: { month: string; q?: string; category?: string }) {
  const [from, to] = monthRange(opts.month);
  const where: SQL[] = [eq(transactions.userId, userId), gte(transactions.occurredOn, from), lte(transactions.occurredOn, to)];
  if (opts.category) where.push(eq(transactions.category, opts.category));
  const term = opts.q?.trim();
  if (term) where.push(or(ilike(transactions.title, `%${term}%`), ilike(transactions.note, `%${term}%`))!);
  return db
    .select()
    .from(transactions)
    .where(and(...where))
    .orderBy(desc(transactions.occurredOn), desc(transactions.createdAt))
    .limit(2000);
}

export async function createTransaction(userId: string, raw: unknown) {
  const { amount, currency: c, ...input } = transactionInput.parse(raw);
  await assertArea(userId, input.areaId);
  const currency = await currencyFor(userId, c);
  const [t] = await db
    .insert(transactions)
    .values({ ...input, userId, currency, amountMinor: toMinor(amount, currency) })
    .returning();
  return t!;
}

export async function updateTransaction(userId: string, id: string, raw: unknown) {
  const { amount, currency, ...patch } = transactionPatch.parse(raw);
  await assertArea(userId, patch.areaId);
  const [current] = await db.select().from(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
  if (!current) throw notFound("That entry");
  const values: Partial<typeof transactions.$inferInsert> = { ...patch };
  if (currency) values.currency = currency;
  if (amount !== undefined) values.amountMinor = toMinor(amount, currency ?? current.currency);
  else if (currency && currency !== current.currency) {
    throw new HttpError(422, "invalid", "Give the amount again when changing the currency.");
  }
  const [t] = await db.update(transactions).set(values).where(eq(transactions.id, id)).returning();
  return t!;
}

export async function deleteTransaction(userId: string, id: string) {
  const res = await db.delete(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId))).returning({ id: transactions.id });
  if (!res.length) throw notFound("That entry");
}

// ── Budgets ─────────────────────────────────────────────────────────────
export async function listBudgets(userId: string, currency?: string) {
  const where = [eq(budgets.userId, userId)];
  if (currency) where.push(eq(budgets.currency, currency));
  return db.select().from(budgets).where(and(...where)).orderBy(asc(budgets.category));
}

/** Sets or (with a null amount) removes a monthly limit for a category. */
export async function setBudget(userId: string, raw: unknown) {
  const { category, amount, currency: c } = budgetInput.parse(raw);
  const currency = await currencyFor(userId, c);
  if (amount === null) {
    await db.delete(budgets).where(and(eq(budgets.userId, userId), eq(budgets.category, category), eq(budgets.currency, currency)));
    return null;
  }
  const amountMinor = toMinor(amount, currency);
  const [b] = await db
    .insert(budgets)
    .values({ userId, category, currency, amountMinor })
    .onConflictDoUpdate({ target: [budgets.userId, budgets.category, budgets.currency], set: { amountMinor, updatedAt: new Date() } })
    .returning();
  return b!;
}

// ── Summary ─────────────────────────────────────────────────────────────
/**
 * A month at a glance in one currency: money in and out, spending by
 * category against its budget, spending by day, last month's spending for
 * comparison, and totals for any other currencies used that month.
 */
export async function moneySummary(userId: string, month: string, tz: string, currencyOverride?: string) {
  const prefs = await getPreferences(userId);
  const [from, to] = monthRange(month);
  const inMonth = and(eq(transactions.userId, userId), gte(transactions.occurredOn, from), lte(transactions.occurredOn, to));

  const totals = await db
    .select({ currency: transactions.currency, kind: transactions.kind, total: sum(transactions.amountMinor) })
    .from(transactions)
    .where(inMonth)
    .groupBy(transactions.currency, transactions.kind);
  const currency =
    currencyOverride ??
    prefs.currency ??
    [...totals].sort((a, b) => b.total - a.total)[0]?.currency ??
    "USD";
  const pick = (cur: string, kind: "income" | "expense") => totals.find((t) => t.currency === cur && t.kind === kind)?.total ?? 0;

  const mine = and(inMonth, eq(transactions.currency, currency), eq(transactions.kind, "expense"));
  const [cats, days, prev, budgetRows] = await Promise.all([
    db.select({ category: transactions.category, spent: sum(transactions.amountMinor) }).from(transactions).where(mine).groupBy(transactions.category),
    db
      .select({ day: transactions.occurredOn, category: transactions.category, spent: sum(transactions.amountMinor) })
      .from(transactions)
      .where(mine)
      .groupBy(transactions.occurredOn, transactions.category),
    (() => {
      const [pf, pt] = monthRange(shiftMonth(month, -1));
      return db
        .select({ spent: sum(transactions.amountMinor) })
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.currency, currency), eq(transactions.kind, "expense"), gte(transactions.occurredOn, pf), lte(transactions.occurredOn, pt)));
    })(),
    listBudgets(userId, currency),
  ]);

  const categories = new Map<string, { category: string; spent: number; budget: number | null }>();
  for (const c of cats) categories.set(c.category, { category: c.category, spent: c.spent, budget: null });
  for (const b of budgetRows) categories.set(b.category, { category: b.category, spent: categories.get(b.category)?.spent ?? 0, budget: b.amountMinor });

  // Per day: everything spent, and the part in categories that have a budget (what the budget is compared with).
  const budgeted = new Set(budgetRows.map((b) => b.category));
  const byDay = new Map<string, { day: string; spent: number; budgeted: number }>();
  for (const d of days) {
    const row = byDay.get(d.day) ?? { day: d.day, spent: 0, budgeted: 0 };
    row.spent += d.spent;
    if (budgeted.has(d.category)) row.budgeted += d.spent;
    byDay.set(d.day, row);
  }

  const others = [...new Set(totals.map((t) => t.currency))]
    .filter((c) => c !== currency)
    .map((c) => ({ currency: c, income: pick(c, "income"), spent: pick(c, "expense") }));

  return {
    month,
    currency,
    today: localDay(new Date(), tz),
    income: pick(currency, "income"),
    spent: pick(currency, "expense"),
    previousSpent: prev[0]?.spent ?? 0,
    categories: [...categories.values()].sort((a, b) => b.spent - a.spent || (b.budget ?? 0) - (a.budget ?? 0)),
    budget: budgetRows.reduce((t, b) => t + b.amountMinor, 0),
    budgetedSpent: [...byDay.values()].reduce((t, d) => t + d.budgeted, 0),
    days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
    others,
  };
}

// ── Bills ───────────────────────────────────────────────────────────────
/** A bill the user can see: their own, or one in an area shared with their household. */
async function getBill(userId: string, id: string) {
  const [b] = await db.select().from(bills).where(and(eq(bills.id, id), visibleTo(bills, userId)));
  if (!b) throw notFound("That bill");
  return b;
}

/** Who a bill reminds: its owner, and everyone in the household when it's in a shared area. */
async function billRecipients(b: BillRow) {
  if (!b.areaId) return [b.userId];
  const members = await db
    .select({ userId: householdMembers.userId })
    .from(areas)
    .innerJoin(householdMembers, eq(householdMembers.householdId, areas.householdId))
    .where(eq(areas.id, b.areaId));
  return [...new Set([b.userId, ...members.map((m) => m.userId)])];
}

/**
 * Replaces the bill's reminders: `remindDaysBefore` days before it's due, at
 * 09:00 in each recipient's time zone (the browser's for whoever is making
 * the change, the one in Settings for everyone else). If that moment has
 * passed but the bill isn't due yet, it reminds now; an overdue bill shows
 * on Today instead. `paid`: reminders already showing are closed too, for
 * everyone, since the bill is settled.
 */
async function syncBillReminder(b: BillRow, actor?: { userId: string; tz: string }, opts: { paid?: boolean } = {}) {
  await db.delete(reminders).where(and(eq(reminders.billId, b.id), eq(reminders.status, "pending")));
  if (opts.paid) await db.update(reminders).set({ status: "done" }).where(and(eq(reminders.billId, b.id), eq(reminders.status, "fired")));
  if (b.closedAt || b.remindDaysBefore == null) return;
  const day = addDay(b.dueOn, -b.remindDaysBefore);
  const [year, month, d] = day.split("-").map(Number) as [number, number, number];
  const now = new Date();
  const amount = b.amountMinor != null ? `${formatMoney(b.amountMinor, b.currency, { locale: "en" })}, ` : "";
  const notes = `${amount}due ${new Date(`${b.dueOn}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}`;

  const rows = [];
  for (const userId of await billRecipients(b)) {
    const tz = actor?.userId === userId ? actor.tz : (await getPreferences(userId)).timezone;
    let at = fromWallClock({ year, month, day: d, hour: 9, minute: 0 }, tz);
    if (at < now) {
      if (b.dueOn < localDay(now, tz)) continue;
      at = new Date(now.getTime() + 60_000);
    }
    rows.push({ userId, title: `Pay ${b.title}`, notes, remindAt: at, category: "bill" as const, billId: b.id });
  }
  if (rows.length) await db.insert(reminders).values(rows);
}

/** Brings open bills' reminders in line with who can see them now, after sharing changed. */
export async function resyncBillReminders(billIds: string[]) {
  if (!billIds.length) return;
  const rows = await db.select().from(bills).where(and(inArray(bills.id, billIds), isNull(bills.closedAt)));
  for (const b of rows) await syncBillReminder(b);
}

export async function listBills(userId: string, opts: { closed?: boolean } = {}) {
  return db
    .select()
    .from(bills)
    .where(and(visibleTo(bills, userId), opts.closed ? isNotNull(bills.closedAt) : isNull(bills.closedAt)))
    .orderBy(opts.closed ? desc(bills.closedAt) : asc(bills.dueOn), asc(bills.title))
    .limit(500);
}

export async function createBill(userId: string, raw: unknown, tz: string) {
  const { amount, currency: c, ...input } = billInput.parse(raw);
  await checkArea(userId, input.areaId);
  const currency = await currencyFor(userId, c);
  const [b] = await db
    .insert(bills)
    .values({ ...input, userId, currency, anchorOn: input.dueOn, amountMinor: amount == null ? null : toMinor(amount, currency) })
    .returning();
  await syncBillReminder(b!, { userId, tz });
  return b!;
}

export async function updateBill(userId: string, id: string, raw: unknown, tz: string) {
  const { amount, currency, ...patch } = billPatch.parse(raw);
  const current = await getBill(userId, id);
  await checkArea(userId, patch.areaId, current.userId);
  const values: Partial<typeof bills.$inferInsert> = { ...patch };
  if (currency) values.currency = currency;
  if (amount !== undefined) values.amountMinor = amount == null ? null : toMinor(amount, currency ?? current.currency);
  // A new due date starts a new count for repeats.
  if (patch.dueOn) values.anchorOn = patch.dueOn;
  const [b] = await db.update(bills).set(values).where(eq(bills.id, id)).returning();
  await syncBillReminder(b!, { userId, tz });
  return b!;
}

export async function deleteBill(userId: string, id: string) {
  const res = await db.delete(bills).where(and(eq(bills.id, id), visibleTo(bills, userId))).returning({ id: bills.id });
  if (!res.length) throw notFound("That bill");
}

/**
 * Records a payment as spending, then moves a repeating bill to its next
 * due date (a one-off bill is closed). The amount defaults to the bill's.
 * On a shared bill, the spending is recorded for whoever paid it.
 */
export async function payBill(userId: string, id: string, raw: unknown, tz: string) {
  const { amount, paidOn } = billPay.parse(raw ?? {});
  const b = await getBill(userId, id);
  if (b.closedAt) throw new HttpError(409, "closed", "This bill is already settled.");
  const amountMinor = amount !== undefined ? toMinor(amount, b.currency) : b.amountMinor;
  if (amountMinor == null) throw new HttpError(422, "invalid", "How much was it? This bill's amount varies.");
  const day = paidOn ?? localDay(new Date(), tz);
  // Spending is private: it keeps the bill's area only if that area is the payer's own.
  const [area] = b.areaId ? await db.select({ userId: areas.userId }).from(areas).where(eq(areas.id, b.areaId)) : [];
  const next = b.recurrence ? nextBillDue(b.recurrence, b.anchorOn, b.dueOn) : null;

  const [updated, transaction] = await db.transaction(async (tx) => {
    const [t] = await tx
      .insert(transactions)
      .values({ userId, kind: "expense", amountMinor, currency: b.currency, category: b.category, title: b.title, occurredOn: day, areaId: area?.userId === userId ? b.areaId : null, billId: b.id })
      .returning();
    const [u] = await tx
      .update(bills)
      .set({ lastPaidOn: day, dueOn: next ?? b.dueOn, closedAt: next ? null : new Date() })
      .where(eq(bills.id, id))
      .returning();
    return [u!, t!] as const;
  });
  await syncBillReminder(updated, { userId, tz }, { paid: true });
  return { bill: updated, transaction };
}

/** Bills due within `days` (or already overdue), for Today, shared ones included. */
export async function billsDueSoon(userId: string, tz: string, days = 7) {
  const until = addDay(localDay(new Date(), tz), days);
  return db
    .select()
    .from(bills)
    .where(and(visibleTo(bills, userId), isNull(bills.closedAt), lte(bills.dueOn, until)))
    .orderBy(asc(bills.dueOn));
}

export async function moneyForExport(userId: string) {
  const [t, b, bu] = await Promise.all([
    db.select().from(transactions).where(eq(transactions.userId, userId)).orderBy(asc(transactions.occurredOn)),
    db.select().from(bills).where(eq(bills.userId, userId)),
    db.select().from(budgets).where(eq(budgets.userId, userId)),
  ]);
  return { transactions: t, bills: b, budgets: bu };
}
