"use client";

import { monthString, shiftMonth } from "@lifepilot/core/money";
import { format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { BillList, BudgetList } from "@/components/money/bills-budgets";
import { money } from "@/components/money/money-ui";
import { SpendChart } from "@/components/money/spend-chart";
import { QuickAdd, TransactionList } from "@/components/money/transactions";
import { IconButton } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useBills, useMoneySummary, usePreferences, useTransactions } from "@/lib/queries";
import { useMounted } from "@/lib/use-mounted";

export function MoneyView() {
  // Months and "today" come from this device's clock.
  if (!useMounted()) return <div className="veil mx-auto h-[70vh] max-w-[1180px]" aria-busy />;
  return <MoneyLive />;
}

function MoneyLive() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const thisMonth = format(new Date(), "yyyy-MM");
  const fromUrl = params.get("month");
  const month = fromUrl && monthString.safeParse(fromUrl).success ? fromUrl : thisMonth;
  const go = (m: string) => router.replace((m === thisMonth ? pathname : `${pathname}?month=${m}`) as "/money", { scroll: false });

  const [q, setQ] = useState("");
  const deferredQ = useDeferredValue(q);
  const { data: prefs } = usePreferences();
  const { data: summary } = useMoneySummary(month);
  const { data: transactions, isLoading } = useTransactions(month, deferredQ);
  const { data: bills, isLoading: loadingBills } = useBills();
  const currency = summary?.currency ?? prefs?.currency ?? null;

  const left = summary ? summary.income - summary.spent : 0;
  const budget = summary?.budget ?? 0;
  const inBudgets = summary?.budgetedSpent ?? 0;
  const label = format(parseISO(`${month}-01`), month.slice(0, 4) === thisMonth.slice(0, 4) ? "MMMM" : "MMMM yyyy");

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-3">
      <section className="veil px-5 pt-6 pb-4 sm:px-8 sm:pt-8" aria-labelledby="money-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="money-h" className="font-display text-[2rem] leading-none tracking-[-0.02em]">
            Money
          </h1>
          <div className="flex items-center gap-1">
            <IconButton label="Previous month" size="sm" onClick={() => go(shiftMonth(month, -1))}>
              <ChevronLeft className="size-4" />
            </IconButton>
            <span className="min-w-28 text-center text-[15px] font-medium" aria-live="polite">
              {label}
            </span>
            <IconButton label="Next month" size="sm" onClick={() => go(shiftMonth(month, 1))} disabled={month >= thisMonth}>
              <ChevronRight className="size-4" />
            </IconButton>
            {month !== thisMonth ? (
              <button type="button" onClick={() => go(thisMonth)} className="ml-1 h-8 rounded-[10px] px-2.5 text-[13px] text-fg-muted hover:bg-well hover:text-fg">
                This month
              </button>
            ) : null}
          </div>
        </div>

        {summary && currency ? (
          <>
            <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-4 sm:flex sm:flex-wrap sm:items-end">
              <div className="col-span-2 sm:mr-6">
                <dt className="text-[13px] text-fg-muted">Spent in {label}</dt>
                <dd className="mt-1 font-display text-display-lg leading-none tabular">{money(summary.spent, currency)}</dd>
                {budget ? (
                  <dd className={cn("mt-2 text-[13.5px]", inBudgets > budget ? "font-medium text-danger" : "text-fg-muted")}>
                    {inBudgets > budget
                      ? `${money(inBudgets - budget, currency)} over your budgets`
                      : `${money(budget - inBudgets, currency)} left in your budgets`}
                    <span className="text-fg-faint">
                      {" "}
                      ({money(inBudgets, currency)} of {money(budget, currency)})
                    </span>
                  </dd>
                ) : null}
              </div>
              <div>
                <dt className="text-[13px] text-fg-muted">Money in</dt>
                <dd className="mt-1 text-[1.35rem] font-medium tabular">{money(summary.income, currency)}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-fg-muted">{left >= 0 ? "Left over" : "Short by"}</dt>
                <dd className={cn("mt-1 text-[1.35rem] font-medium tabular", left < 0 && "text-danger")}>{money(Math.abs(left), currency)}</dd>
              </div>
              {summary.previousSpent ? (
                <div className="col-span-2 sm:col-span-1">
                  <dt className="text-[13px] text-fg-muted">Last month</dt>
                  <dd className="mt-1 text-[1.35rem] font-medium text-fg-muted tabular">{money(summary.previousSpent, currency)}</dd>
                </div>
              ) : null}
            </dl>
            {summary.others.length ? (
              <p className="mt-3 text-[13px] text-fg-faint">
                Also in {label}: {summary.others.map((o) => `${money(o.spent, o.currency)} spent${o.income ? `, ${money(o.income, o.currency)} in` : ""}`).join("; ")}.
              </p>
            ) : null}
            <div className="mt-6">
              <QuickAdd currency={currency} month={month} />
            </div>
            <div className="mt-4">
              <SpendChart summary={summary} />
            </div>
          </>
        ) : currency === null && prefs ? (
          <p className="mt-6 text-sm text-fg-muted">
            Choose your currency in{" "}
            <Link href="/settings#money" className="underline">
              Settings
            </Link>{" "}
            to start.
          </p>
        ) : (
          <div className="mt-6 h-72 animate-pulse rounded-[16px] bg-well" />
        )}
      </section>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <section className="veil flex flex-col py-3 sm:py-4 lg:col-span-7" aria-labelledby="entries-h">
          <h2 id="entries-h" className="px-6 pt-1 pb-3 text-[15px] font-semibold">
            Spending and income
          </h2>
          <div className="px-3">
            <TransactionList transactions={transactions} loading={isLoading} q={q} onQ={setQ} currency={currency} />
          </div>
        </section>
        <div className="flex flex-col gap-3 lg:col-span-5">
          <section className="veil p-3 sm:p-4" aria-label="Bills">
            <BillList bills={bills} loading={loadingBills} />
          </section>
          {summary ? (
            <section className="veil p-3 sm:p-4" aria-label="Spending by category">
              <BudgetList summary={summary} />
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
