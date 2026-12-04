"use client";

import { daysBetween } from "@lifepilot/core/habits";
import { BILL_REPEATS, EXPENSE_CATEGORIES, fromMinor, type ExpenseCategory } from "@lifepilot/core/money";
import { format, parseISO } from "date-fns";
import { Plus, Repeat, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { AreaOptions } from "@/components/household/area-options";
import { useAddedBy, useAreas, useDeleteBill, usePayBill, useSaveBill, useSetBudget } from "@/lib/queries";
import type { BillDTO, MoneySummaryDTO } from "@/lib/types";
import { CategoryIcon, categoryLabel, money } from "./money-ui";
import { todayString } from "./transactions";

// ── Bills ───────────────────────────────────────────────────────────────
export function dueLabel(dueOn: string, today: string) {
  const d = daysBetween(today, dueOn);
  if (d < 0) return { text: `${-d} ${d === -1 ? "day" : "days"} overdue`, tone: "danger" as const };
  if (d === 0) return { text: "Due today", tone: "warn" as const };
  if (d === 1) return { text: "Due tomorrow", tone: "warn" as const };
  if (d < 7) return { text: `Due ${format(parseISO(dueOn), "EEEE")}`, tone: "neutral" as const };
  return { text: `Due ${format(parseISO(dueOn), "d MMM")}`, tone: "neutral" as const };
}

const repeatLabel = (rule: string | null) => BILL_REPEATS.find((r) => r.value === (rule ?? ""))?.label ?? "Repeats";

export function BillList({ bills, loading }: { bills: BillDTO[] | undefined; loading: boolean }) {
  const [editing, setEditing] = useState<BillDTO | null>(null);
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<BillDTO | null>(null);
  const { data: areas } = useAreas();
  const addedBy = useAddedBy();
  const today = todayString();
  return (
    <>
      <div className="flex items-center justify-between px-3 pt-1 pb-2">
        <h2 className="text-[15px] font-semibold">Bills</h2>
        <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
          <Plus className="size-3.5" />
          Add bill
        </button>
      </div>
      {loading ? (
        <div className="mx-3 h-24 animate-pulse rounded-[12px] bg-well" />
      ) : bills?.length ? (
        <ul>
          {bills.map((b) => {
            const due = dueLabel(b.dueOn, today);
            return (
              <li key={b.id} className="flex items-center gap-3 rounded-[12px] px-3 py-2 hover:bg-well/60">
                <button type="button" onClick={() => setEditing(b)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <CategoryIcon category={b.category} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[15px]">{b.title}</span>
                      {b.recurrence ? <Repeat className="size-3 shrink-0 text-fg-faint" aria-label={repeatLabel(b.recurrence)} /> : null}
                      {areas?.find((a) => a.id === b.areaId)?.householdId ? <Users className="size-3 shrink-0 text-fg-faint" aria-label="Shared with your household" /> : null}
                    </span>
                    <span className={cn("block truncate text-[12.5px]", due.tone === "danger" ? "font-medium text-danger" : due.tone === "warn" ? "text-[color-mix(in_oklab,var(--color-warn)_75%,var(--fg))]" : "text-fg-faint")}>
                      {due.text}
                      {", "}
                      {b.amountMinor != null ? money(b.amountMinor, b.currency) : "amount varies"}
                      {addedBy(b.userId) ? `, from ${addedBy(b.userId)}` : ""}
                    </span>
                  </span>
                </button>
                <Button size="sm" variant={due.tone === "neutral" ? "secondary" : "primary"} onClick={() => setPaying(b)}>
                  Pay
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-3 pb-3 text-sm text-fg-muted">Rent, school fees, electricity, subscriptions. Add them once and get a reminder before each is due.</p>
      )}
      <BillDialog open={creating || Boolean(editing)} bill={editing} onClose={() => { setCreating(false); setEditing(null); }} />
      <PayDialog bill={paying} onClose={() => setPaying(null)} />
    </>
  );
}

function BillDialog({ open, bill, onClose }: { open: boolean; bill: BillDTO | null; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={bill ? "Edit bill" : "New bill"} description={bill ? undefined : "Something you pay on a schedule, or once by a date."}>
        {open ? <BillForm key={bill?.id ?? "new"} bill={bill} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function BillForm({ bill, onDone }: { bill: BillDTO | null; onDone: () => void }) {
  const save = useSaveBill();
  const del = useDeleteBill();
  const [title, setTitle] = useState(bill?.title ?? "");
  const [amount, setAmount] = useState(bill?.amountMinor != null ? String(fromMinor(bill.amountMinor, bill.currency)) : "");
  const [dueOn, setDueOn] = useState(bill?.dueOn ?? "");
  const [recurrence, setRecurrence] = useState(bill?.recurrence ?? "FREQ=MONTHLY");
  const [remind, setRemind] = useState(bill ? (bill.remindDaysBefore == null ? "" : String(bill.remindDaysBefore)) : "3");
  const [category, setCategory] = useState<ExpenseCategory>((bill?.category as ExpenseCategory) ?? "utilities");
  const [notes, setNotes] = useState(bill?.notes ?? "");
  const [areaId, setAreaId] = useState(bill?.areaId ?? "");
  const [error, setError] = useState<string | null>(null);
  const { data: areas } = useAreas();
  const owner = useAddedBy()(bill?.userId);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = amount.trim() ? Number(amount.replace(",", ".")) : null;
    if (value !== null && (!Number.isFinite(value) || value <= 0)) return setError("Enter an amount above zero, or leave it empty if it varies.");
    save.mutate(
      {
        id: bill?.id,
        body: { title, amount: value, dueOn, recurrence: recurrence || null, remindDaysBefore: remind === "" ? null : Number(remind), category, notes: notes || null, areaId: areaId || null },
      },
      {
        onSuccess: () => {
          toast.success(bill ? "Bill saved" : "Bill added");
          onDone();
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : "Couldn't save the bill."),
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Bill">{(p) => <Input {...p} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Rent" autoFocus required maxLength={160} />}</Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount" hint="Leave empty if it varies.">
          {(p) => <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1500" />}
        </Field>
        <Field label={bill ? "Next due" : "Due"}>{(p) => <Input {...p} type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} required />}</Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Repeats">
          {(p) => (
            <Select {...p} value={recurrence} onChange={(e) => setRecurrence(e.target.value)}>
              {BILL_REPEATS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={areas?.find((a) => a.id === areaId)?.householdId ? "Remind everyone" : owner ? `Remind ${owner}` : "Remind me"}>
          {(p) => (
            <Select {...p} value={remind} onChange={(e) => setRemind(e.target.value)}>
              <option value="">No reminder</option>
              <option value="0">On the day</option>
              <option value="1">A day before</option>
              <option value="3">3 days before</option>
              <option value="7">A week before</option>
              <option value="14">Two weeks before</option>
            </Select>
          )}
        </Field>
      </div>
      <div className={cn("grid gap-3", areas?.length && "grid-cols-2")}>
        <Field label="Category">
          {(p) => (
            <Select {...p} value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {areas?.length ? (
          <Field label="Area" hint={areas.some((a) => a.householdId) ? "In a shared area, everyone sees the bill and gets its reminder. Paying clears it for all." : undefined}>
            {(p) => (
              <Select {...p} value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                <AreaOptions areas={areas} sharedOnly={Boolean(owner)} />
              </Select>
            )}
          </Field>
        ) : null}
      </div>
      <Field label="Notes">{(p) => <Textarea {...p} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Account number, how to pay" className="!min-h-16" />}</Field>
      {error ? <p className="text-[13px] text-danger" role="alert">{error}</p> : null}
      <div className="flex items-center justify-between gap-2">
        {bill ? (
          <Button
            type="button"
            variant="ghost"
            className="!text-danger"
            onClick={() => {
              if (window.confirm(`Delete “${bill.title}”? Payments already recorded stay in your spending.`)) del.mutate(bill.id, { onSuccess: onDone });
            }}
          >
            <Trash2 className="size-4" />
            Delete
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={save.isPending}>
            {bill ? "Save bill" : "Add bill"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function PayDialog({ bill, onClose }: { bill: BillDTO | null; onClose: () => void }) {
  return (
    <Dialog open={Boolean(bill)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={bill ? `Pay ${bill.title}` : "Pay"} description="It's added to your spending, and a repeating bill moves to its next due date.">
        {bill ? <PayForm key={bill.id} bill={bill} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PayForm({ bill, onDone }: { bill: BillDTO; onDone: () => void }) {
  const pay = usePayBill();
  const [amount, setAmount] = useState(bill.amountMinor != null ? String(fromMinor(bill.amountMinor, bill.currency)) : "");
  const [day, setDay] = useState(todayString());
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(amount.replace(",", "."));
    if (!Number.isFinite(value) || value <= 0) return toast.error("Enter how much you paid.");
    pay.mutate(
      { id: bill.id, amount: value, paidOn: day },
      {
        onSuccess: ({ bill: b }) => {
          toast.success(`${bill.title} paid`, { description: b.closedAt ? "That bill is settled." : `Next due ${format(parseISO(b.dueOn), "d MMMM")}.` });
          onDone();
        },
      },
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Amount paid (${bill.currency})`}>{(p) => <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />}</Field>
        <Field label="Paid on">{(p) => <Input {...p} type="date" value={day} onChange={(e) => setDay(e.target.value)} max={todayString()} required />}</Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={pay.isPending}>
          Record payment
        </Button>
      </div>
    </form>
  );
}

// ── Budgets ─────────────────────────────────────────────────────────────
/**
 * Spending per category this month. A category with a limit shows a bar
 * that turns red past it; any category can be given a limit in place.
 */
export function BudgetList({ summary }: { summary: MoneySummaryDTO }) {
  const [adding, setAdding] = useState(false);
  const { currency } = summary;
  const rows = summary.categories;
  const unused = EXPENSE_CATEGORIES.filter((c) => !rows.some((r) => r.category === c.key && r.budget != null));
  return (
    <>
      <div className="flex items-center justify-between px-3 pt-1 pb-2">
        <h2 className="text-[15px] font-semibold">Where it went</h2>
        {unused.length ? (
          <button type="button" onClick={() => setAdding((a) => !a)} className="inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
            <Plus className="size-3.5" />
            Set a budget
          </button>
        ) : null}
      </div>
      {adding ? <NewBudget currency={currency} categories={unused.map((c) => c.key)} onDone={() => setAdding(false)} /> : null}
      {rows.length ? (
        <ul className="flex flex-col gap-1">
          {rows.map((r) => (
            <BudgetRow key={r.category} row={r} currency={currency} />
          ))}
        </ul>
      ) : !adding ? (
        <p className="px-3 pb-3 text-sm text-fg-muted">Spending this month shows here by category. Set a monthly budget for any of them to see how close you are.</p>
      ) : null}
    </>
  );
}

function BudgetRow({ row, currency }: { row: MoneySummaryDTO["categories"][number]; currency: string }) {
  const setBudget = useSetBudget();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(row.budget != null ? String(fromMinor(row.budget, currency)) : "");
  const over = row.budget != null && row.spent > row.budget;
  const share = row.budget ? Math.min(1, row.spent / row.budget) : 0;

  function commit(e?: React.FormEvent) {
    e?.preventDefault();
    const v = value.trim() ? Number(value.replace(",", ".")) : null;
    if (v !== null && (!Number.isFinite(v) || v <= 0)) return toast.error("Enter an amount above zero, or clear it to remove the budget.");
    setBudget.mutate({ category: row.category, amount: v }, { onSuccess: () => setEditing(false) });
  }

  return (
    <li className="rounded-[12px] px-3 py-2">
      <div className="flex items-center gap-3">
        <CategoryIcon category={row.category} className="size-8" />
        <span className="min-w-0 flex-1 truncate text-[14.5px]">{categoryLabel(row.category)}</span>
        {editing ? (
          <form onSubmit={commit} className="flex items-center gap-1.5">
            <Input aria-label={`Monthly budget for ${categoryLabel(row.category)}`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus className="!h-8 !w-24 !px-2 text-right text-[14px]" placeholder="None" />
            <Button size="sm" type="submit" variant="primary" loading={setBudget.isPending}>
              Save
            </Button>
          </form>
        ) : (
          <button type="button" onClick={() => setEditing(true)} className="text-right text-[13.5px] tabular hover:underline" aria-label={`${categoryLabel(row.category)}: change budget`}>
            <span className={cn(over ? "font-medium text-danger" : "text-fg")}>{money(row.spent, currency)}</span>
            {row.budget != null ? <span className="text-fg-faint"> of {money(row.budget, currency)}</span> : <span className="text-fg-faint"> spent</span>}
          </button>
        )}
      </div>
      {row.budget != null ? (
        <div className="mt-2 ml-11 flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-well">
            <div className={cn("h-full rounded-full transition-[width] duration-500", over ? "bg-danger" : "bg-flight")} style={{ width: `${share * 100}%` }} />
          </div>
          <span className={cn("w-24 text-right text-[12px] tabular", over ? "font-medium text-danger" : "text-fg-faint")}>
            {over ? `${money(row.spent - row.budget, currency)} over` : `${money(row.budget - row.spent, currency)} left`}
          </span>
        </div>
      ) : null}
    </li>
  );
}

function NewBudget({ currency, categories, onDone }: { currency: string; categories: ExpenseCategory[]; onDone: () => void }) {
  const setBudget = useSetBudget();
  const [category, setCategory] = useState<ExpenseCategory>(categories[0]!);
  const [value, setValue] = useState("");
  return (
    <form
      className="mx-3 mb-2 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const v = Number(value.replace(",", "."));
        if (!Number.isFinite(v) || v <= 0) return toast.error("Enter a monthly amount above zero.");
        setBudget.mutate({ category, amount: v }, { onSuccess: onDone });
      }}
    >
      <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} className="!h-10 min-w-0 flex-1">
        {categories.map((c) => (
          <option key={c} value={c}>
            {categoryLabel(c)}
          </option>
        ))}
      </Select>
      <Input aria-label={`Monthly amount in ${currency}`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Per month" autoFocus className="!h-10 !w-28" />
      <Button type="submit" variant="primary" loading={setBudget.isPending}>
        Set
      </Button>
    </form>
  );
}
