import { describe, expect, it } from "vitest";
import {
  currencyDigits,
  formatMoney,
  fromMinor,
  guessCategory,
  guessCurrency,
  isCurrency,
  monthRange,
  parseMoneyEntry,
  shiftMonth,
  toMinor,
  transactionInput,
} from "../src/money";

describe("currencies", () => {
  it("guesses from the language's region, then the time zone", () => {
    expect(guessCurrency({ languages: ["en-GH"] })).toBe("GHS");
    expect(guessCurrency({ languages: ["fr-SN", "fr"] })).toBe("XOF");
    expect(guessCurrency({ languages: ["de-AT"] })).toBe("EUR");
    // A bare language says nothing about where you are: use the time zone.
    expect(guessCurrency({ languages: ["en"], timeZone: "Africa/Lagos" })).toBe("NGN");
    expect(guessCurrency({ languages: ["en"], timeZone: "Europe/Kyiv" })).toBe("UAH");
    expect(guessCurrency({ languages: [], timeZone: "Nowhere/Special" })).toBe("USD");
  });

  it("knows each currency's minor unit", () => {
    expect(currencyDigits("GHS")).toBe(2);
    expect(currencyDigits("JPY")).toBe(0);
    expect(currencyDigits("XOF")).toBe(0);
    expect(currencyDigits("KWD")).toBe(3);
    expect(toMinor(12.5, "GHS")).toBe(1250);
    expect(toMinor(0.1 + 0.2, "GHS")).toBe(30);
    expect(toMinor(1500, "JPY")).toBe(1500);
    expect(fromMinor(1234, "KWD")).toBe(1.234);
  });

  it("validates codes and formats amounts", () => {
    expect(isCurrency("GHS")).toBe(true);
    expect(isCurrency("XYZ")).toBe(false);
    expect(isCurrency("ghs")).toBe(false);
    expect(formatMoney(125000, "GHS", { locale: "en-GH" })).toMatch(/GH₵\s?1,250\.00/);
    expect(formatMoney(5000, "USD", { locale: "en-US", signed: true })).toBe("+$50.00");
  });
});

describe("quick entry", () => {
  it.each([
    ["45 lunch", { kind: "expense", amount: 45, title: "Lunch", category: "food" }],
    ["lunch 45.50", { kind: "expense", amount: 45.5, title: "Lunch", category: "food" }],
    ["GH₵30 trotro", { kind: "expense", amount: 30, title: "Trotro", category: "transport" }],
    ["spent 20 on airtime", { kind: "expense", amount: 20, title: "Airtime", category: "utilities" }],
    ["1,200 rent for December", { kind: "expense", amount: 1200, title: "Rent for December", category: "housing" }],
    ["+2000 salary", { kind: "income", amount: 2000, title: "Salary", category: "salary" }],
    ["received 500 from mum", { kind: "income", amount: 500, title: "From mum", category: "gift_in" }],
    ["30 cedis printing", { kind: "expense", amount: 30, title: "Printing", category: "education" }],
    ["$12 Netflix", { kind: "expense", amount: 12, title: "Netflix", category: "utilities" }],
  ])("reads %j", (text, want) => {
    expect(parseMoneyEntry(text)).toEqual(want);
  });

  it("needs an amount", () => {
    expect(parseMoneyEntry("lunch")).toBeNull();
    expect(parseMoneyEntry("0 lunch")).toBeNull();
  });

  it("prefers the longer matching word", () => {
    expect(guessCategory("momo fee", "expense")).toBe("fees");
    expect(guessCategory("something odd", "expense")).toBe("other");
    expect(guessCategory("something odd", "income")).toBe("income_other");
  });
});

describe("months and inputs", () => {
  it("spans months, leap years included", () => {
    expect(monthRange("2028-02")).toEqual(["2028-02-01", "2028-02-29"]);
    expect(monthRange("2026-12")).toEqual(["2026-12-01", "2026-12-31"]);
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });

  it("refuses zero and unknown currencies", () => {
    const base = { kind: "expense", category: "food", title: "Lunch", occurredOn: "2026-12-04" };
    expect(transactionInput.safeParse({ ...base, amount: 0 }).success).toBe(false);
    expect(transactionInput.safeParse({ ...base, amount: 5, currency: "XYZ" }).success).toBe(false);
    expect(transactionInput.parse({ ...base, amount: 5, currency: "ghs" }).currency).toBe("GHS");
  });
});

describe("bill due dates", () => {
  it("keeps a month-end bill on the month's end and back on the 31st", async () => {
    const { nextBillDue } = await import("../src/money");
    expect(nextBillDue("FREQ=MONTHLY", "2027-01-31", "2027-01-31")).toBe("2027-02-28");
    expect(nextBillDue("FREQ=MONTHLY", "2027-01-31", "2027-02-28")).toBe("2027-03-31");
    expect(nextBillDue("FREQ=MONTHLY", "2027-01-31", "2027-03-31")).toBe("2027-04-30");
    expect(nextBillDue("FREQ=MONTHLY;INTERVAL=3", "2026-12-15", "2026-12-15")).toBe("2027-03-15");
    expect(nextBillDue("FREQ=YEARLY", "2028-02-29", "2028-02-29")).toBe("2029-02-28");
    expect(nextBillDue("FREQ=WEEKLY", "2026-12-04", "2026-12-20")).toBe("2026-12-25");
    expect(nextBillDue("FREQ=DAILY", "2026-12-04", "2026-12-04")).toBeNull();
  });
});
