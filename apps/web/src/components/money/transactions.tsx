"use client";

import { addDay } from "@lifepilot/core/habits";
import {
  currencyDigits,
  currencySymbol,
  EXPENSE_CATEGORIES,
  fromMinor,
  guessCategory,
  INCOME_CATEGORIES,
  isIncomeCategory,
  monthRange,
  parseMoneyEntry,
  type MoneyCategory,
} from "@lifepilot/core/money";
import { format, parseISO } from "date-fns";
import { Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Segmented } from "@/components/ui/misc";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useDeleteTransaction, useSaveTransaction } from "@/lib/queries";
import type { TransactionDTO } from "@/lib/types";
import { CategoryIcon, categoryLabel, money } from "./money-ui";

export const todayString = () => format(new Date(), "yyyy-MM-dd");

function CategoryOptions({ kind }: { kind: "expense" | "income" }) {
  return (
    <>
      {(kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => (
        <option key={c.key} value={c.key}>
          {c.label}
        </option>
      ))}
    </>
  );
}

/**
 * One line to write down spending: "45 lunch", "GH₵30 trotro", "+2000 salary".
 * The category is guessed as you type and can be changed before adding.
 */
export function QuickAdd({ currency, month }: { currency: string; month: string }) {
  const save = useSaveTransaction();
  const [text, setText] = useState("");
  const [category, setCategory] = useState<MoneyCategory | null>(null);
  const today = todayString();
  // Looking at another month: date entries on its last day (a past month) or its first (a future one).
  const defaultDay = today.startsWith(month) ? today : month < today.slice(0, 7) ? monthRange(month)[1] : `${month}-01`;
  const parsed = parseMoneyEntry(text);
  const shownCategory = parsed ? (category && isIncomeCategory(category) === (parsed.kind === "income") ? category : parsed.category) : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed) return toast.error("Start with an amount, like “45 lunch”.");
    save.mutate(
      { body: { kind: parsed.kind, amount: parsed.amount, title: parsed.title, category: shownCategory, occurredOn: defaultDay } },
      {
        onSuccess: (t) => {
          setText("");
          setCategory(null);
          toast.success(`${t.kind === "income" ? "Income" : "Spending"} added`, { description: `${t.title}, ${money(t.amountMinor, t.currency)}` });
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="well flex h-12 w-full items-center gap-2 px-4 sm:w-auto sm:flex-1 focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_14%,transparent)]">
          <span className="text-[15px] text-fg-faint" aria-hidden>
            {currencySymbol(currency)}
          </span>
          <span className="sr-only">Amount and what it was for</span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="45 lunch, or +2000 salary"
            className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-fg-faint"
            autoComplete="off"
            enterKeyHint="done"
          />
        </label>
        <div className="flex gap-2">
          <Select
            aria-label="Category"
            value={shownCategory ?? ""}
            disabled={!parsed}
            onChange={(e) => setCategory(e.target.value as MoneyCategory)}
            className="h-12! min-w-0 flex-1 sm:w-48!"
          >
            {parsed ? <CategoryOptions kind={parsed.kind} /> : <option value="">Category</option>}
          </Select>
          <Button type="submit" variant="primary" size="lg" loading={save.isPending} disabled={!parsed}>
            Add
          </Button>
        </div>
      </div>
      <p className="min-h-5 px-1 text-[13px] text-fg-muted" aria-live="polite">
        {parsed ? (
          <>
            {parsed.kind === "income" ? "Money in" : "Spent"}: <span className="font-medium text-fg tabular">{money(Math.round(parsed.amount * 10 ** currencyDigits(currency)), currency)}</span> on {parsed.title.toLowerCase() === "spending" ? "something" : `“${parsed.title}”`}
            {defaultDay !== today ? `, dated ${format(parseISO(defaultDay), "d MMM")}` : ""}
          </>
        ) : text ? (
          "Start with an amount, like “45 lunch”."
        ) : (
          "Start with + for money coming in."
        )}
      </p>
    </form>
  );
}

function dayHeading(day: string, today: string) {
  if (day === today) return "Today";
  if (day === addDay(today, -1)) return "Yesterday";
  return format(parseISO(day), day.slice(0, 4) === today.slice(0, 4) ? "EEEE d MMMM" : "EEEE d MMMM yyyy");
}

export function TransactionList({
  transactions,
  loading,
  q,
  onQ,
  currency,
}: {
  transactions: TransactionDTO[] | undefined;
  loading: boolean;
  q: string;
  onQ: (q: string) => void;
  /** Day totals are in the account's currency; entries in others are listed but not added in. */
  currency: string | null;
}) {
  const [editing, setEditing] = useState<TransactionDTO | null>(null);
  const today = todayString();
  const groups: { day: string; items: TransactionDTO[] }[] = [];
  for (const t of transactions ?? []) {
    const g = groups.at(-1);
    if (g?.day === t.occurredOn) g.items.push(t);
    else groups.push({ day: t.occurredOn, items: [t] });
  }

  return (
    <>
      <div className="px-3">
        <label className="well flex h-10 items-center gap-2 px-3">
          <Search className="size-4 text-fg-faint" />
          <span className="sr-only">Search this month</span>
          <input value={q} onChange={(e) => onQ(e.target.value)} placeholder="Search this month" className="flex-1 bg-transparent text-sm outline-none placeholder:text-fg-faint" />
        </label>
      </div>
      {loading ? (
        <ul aria-busy className="mt-3 flex flex-col gap-2 px-3">
          {[0, 1, 2, 3].map((i) => <li key={i} className="h-12 animate-pulse rounded-[12px] bg-well" />)}
        </ul>
      ) : groups.length ? (
        <div className="mt-2">
          {groups.map((g) => {
            const out = g.items.filter((t) => t.kind === "expense" && t.currency === currency);
            const cur = out.length ? currency : null;
            const dayTotal = out.reduce((s, t) => s + t.amountMinor, 0);
            return (
              <section key={g.day} aria-label={dayHeading(g.day, today)}>
                <h3 className="flex items-baseline justify-between px-3 pt-4 pb-1 text-[13px] font-medium text-fg-faint">
                  {dayHeading(g.day, today)}
                  {cur ? <span className="tabular">{money(dayTotal, cur)} spent</span> : null}
                </h3>
                <ul>
                  {g.items.map((t) => (
                    <li key={t.id}>
                      <button type="button" onClick={() => setEditing(t)} className="flex w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left transition-colors hover:bg-well/60">
                        <CategoryIcon category={t.category} income={t.kind === "income"} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px]">{t.title}</span>
                          <span className="block truncate text-[12.5px] text-fg-faint">
                            {categoryLabel(t.category)}
                            {t.billId ? ", bill" : ""}
                            {t.note ? `, ${t.note}` : ""}
                          </span>
                        </span>
                        <span className={cn("shrink-0 text-[15px] tabular", t.kind === "income" ? "font-medium text-ok" : "text-fg")}>
                          {money(t.amountMinor, t.currency, { signed: t.kind === "income" })}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <p className="px-3 py-8 text-center text-sm text-fg-muted">{q ? `Nothing this month matches “${q}”.` : "Nothing written down this month yet. Type an amount above to start."}</p>
      )}
      <TransactionDialog transaction={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function TransactionDialog({ transaction, onClose }: { transaction: TransactionDTO | null; onClose: () => void }) {
  return (
    <Dialog open={Boolean(transaction)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={transaction?.kind === "income" ? "Money in" : "Spending"}>
        {transaction ? <TransactionForm key={transaction.id} t={transaction} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function TransactionForm({ t, onDone }: { t: TransactionDTO; onDone: () => void }) {
  const save = useSaveTransaction();
  const del = useDeleteTransaction();
  const [kind, setKind] = useState<"expense" | "income">(t.kind);
  const [amount, setAmount] = useState(String(fromMinor(t.amountMinor, t.currency)));
  const [title, setTitle] = useState(t.title);
  const [category, setCategory] = useState(t.category);
  const [day, setDay] = useState(t.occurredOn);
  const [note, setNote] = useState(t.note ?? "");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = Number(amount.replace(",", "."));
    if (!Number.isFinite(value) || value <= 0) return setError("Enter an amount above zero.");
    // Switching between money in and out moves the category to the matching list.
    const cat = isIncomeCategory(category) === (kind === "income") ? category : guessCategory(title, kind);
    save.mutate(
      { id: t.id, body: { kind, amount: value, title, category: cat, occurredOn: day, note: note || null } },
      { onSuccess: () => { toast.success("Saved"); onDone(); }, onError: (err) => setError(err instanceof ApiError ? err.message : "Couldn't save.") },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Segmented<"expense" | "income">
        label="Kind"
        value={kind}
        onChange={(k) => {
          setKind(k);
          if (isIncomeCategory(category) !== (k === "income")) setCategory(guessCategory(title, k));
        }}
        options={[
          { value: "expense", label: "Spent" },
          { value: "income", label: "Money in" },
        ]}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Amount (${t.currency})`}>{(p) => <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />}</Field>
        <Field label="Date">{(p) => <Input {...p} type="date" value={day} onChange={(e) => setDay(e.target.value)} max={todayString()} required />}</Field>
      </div>
      <Field label="What for">{(p) => <Input {...p} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={160} />}</Field>
      <Field label="Category">
        {(p) => (
          <Select {...p} value={category} onChange={(e) => setCategory(e.target.value as MoneyCategory)}>
            <CategoryOptions kind={kind} />
          </Select>
        )}
      </Field>
      <Field label="Note">{(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-16!" maxLength={1000} />}</Field>
      {error ? <p className="text-[13px] text-danger" role="alert">{error}</p> : null}
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          className="text-danger!"
          onClick={() => {
            if (window.confirm(`Delete “${t.title}”?`)) del.mutate(t.id, { onSuccess: () => { toast.success("Deleted"); onDone(); } });
          }}
        >
          <Trash2 className="size-4" />
          Delete
        </Button>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={save.isPending}>
            Save
          </Button>
        </div>
      </div>
    </form>
  );
}
