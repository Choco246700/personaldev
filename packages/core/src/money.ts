/**
 * Money: currencies, amounts, categories and quick entry. Platform-free.
 *
 * Amounts are stored as integers in the currency's smallest unit (pesewas,
 * cents; yen have none, dinars have three), so sums never drift. Each row
 * keeps its own currency: changing the account's currency later doesn't
 * reinterpret what was already written down.
 */
import { z } from "zod";
import { patchOf } from "./patch";
import { ZONE_COUNTRY } from "./zone-country";

// ── Currencies ──────────────────────────────────────────────────────────
const EURO = "AD AT AX BE BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT";
const USD = "AS BQ EC FM GU IO MH MP PR PW SV TC TL UM US VG VI";
const XOF = "BF BJ CI GW ML NE SN TG";
const XAF = "CF CG CM GA GQ TD";
const AUD = "AU CC CX HM KI NF NR TV";
const NZD = "CK NU NZ PN TK";
const XCD = "AG AI DM GD KN LC MS VC";
const GBP = "GB GG IM JE";
const DKK = "DK FO GL";
const NOK = "BV NO SJ";
const CHF = "CH LI";
const XPF = "NC PF WF";
const MAD = "EH MA";
const ANG = "CW SX";
const ILS = "IL PS";
const INR = "BT IN";
const ZAR = "LS NA ZA";

const SINGLE: Record<string, string> = {
  AE: "AED", AF: "AFN", AL: "ALL", AM: "AMD", AO: "AOA", AR: "ARS", AW: "AWG", AZ: "AZN", BA: "BAM", BB: "BBD",
  BD: "BDT", BG: "BGN", BH: "BHD", BI: "BIF", BM: "BMD", BN: "BND", BO: "BOB", BR: "BRL", BS: "BSD", BW: "BWP",
  BY: "BYN", BZ: "BZD", CA: "CAD", CD: "CDF", CL: "CLP", CN: "CNY", CO: "COP", CR: "CRC", CU: "CUP", CV: "CVE",
  CZ: "CZK", DJ: "DJF", DO: "DOP", DZ: "DZD", EG: "EGP", ER: "ERN", ET: "ETB", FJ: "FJD", FK: "FKP", GE: "GEL",
  GH: "GHS", GI: "GIP", GM: "GMD", GN: "GNF", GT: "GTQ", GY: "GYD", HK: "HKD", HN: "HNL", HT: "HTG", HU: "HUF",
  ID: "IDR", IQ: "IQD", IR: "IRR", IS: "ISK", JM: "JMD", JO: "JOD", JP: "JPY", KE: "KES", KG: "KGS", KH: "KHR",
  KM: "KMF", KP: "KPW", KR: "KRW", KW: "KWD", KY: "KYD", KZ: "KZT", LA: "LAK", LB: "LBP", LK: "LKR", LR: "LRD",
  LY: "LYD", MD: "MDL", MG: "MGA", MK: "MKD", MM: "MMK", MN: "MNT", MO: "MOP", MR: "MRU", MU: "MUR", MV: "MVR",
  MW: "MWK", MX: "MXN", MY: "MYR", MZ: "MZN", NG: "NGN", NI: "NIO", NP: "NPR", OM: "OMR", PA: "PAB", PE: "PEN",
  PG: "PGK", PH: "PHP", PK: "PKR", PL: "PLN", PY: "PYG", QA: "QAR", RO: "RON", RS: "RSD", RU: "RUB", RW: "RWF",
  SA: "SAR", SB: "SBD", SC: "SCR", SD: "SDG", SE: "SEK", SG: "SGD", SH: "SHP", SL: "SLE", SO: "SOS", SR: "SRD",
  SS: "SSP", ST: "STN", SY: "SYP", SZ: "SZL", TH: "THB", TJ: "TJS", TM: "TMT", TN: "TND", TO: "TOP", TR: "TRY",
  TT: "TTD", TW: "TWD", TZ: "TZS", UA: "UAH", UG: "UGX", UY: "UYU", UZ: "UZS", VE: "VES", VN: "VND", VU: "VUV",
  WS: "WST", YE: "YER", ZM: "ZMW", ZW: "ZWG",
};

/** ISO 3166 region → ISO 4217 currency. */
export const CURRENCY_BY_REGION: Record<string, string> = (() => {
  const m: Record<string, string> = { ...SINGLE };
  const groups: [string, string][] = [
    [EURO, "EUR"], [USD, "USD"], [XOF, "XOF"], [XAF, "XAF"], [AUD, "AUD"], [NZD, "NZD"], [XCD, "XCD"], [GBP, "GBP"],
    [DKK, "DKK"], [NOK, "NOK"], [CHF, "CHF"], [XPF, "XPF"], [MAD, "MAD"], [ANG, "ANG"], [ILS, "ILS"], [INR, "INR"], [ZAR, "ZAR"],
  ];
  for (const [regions, code] of groups) for (const r of regions.split(" ")) m[r] = code;
  return m;
})();

/** Currencies offered first in pickers; any valid ISO code is accepted. */
export const COMMON_CURRENCIES = ["GHS", "NGN", "KES", "ZAR", "XOF", "XAF", "USD", "EUR", "GBP", "CAD", "AUD", "INR", "JPY", "CNY", "BRL", "MXN", "AED", "SAR", "EGP", "MAD"] as const;

/**
 * The currency to start a new account with: the region in the browser's
 * language ("en-GH"), else the country of its time zone, else US dollars.
 */
export function guessCurrency(opts: { languages?: readonly string[]; timeZone?: string }): string {
  for (const tag of opts.languages ?? []) {
    let region: string | undefined;
    try {
      region = new Intl.Locale(tag).maximize().region ?? undefined;
      // maximize() invents a region for a bare language ("en" → US); only trust one that was written.
      if (!new Intl.Locale(tag).region) region = undefined;
    } catch {
      region = undefined;
    }
    const found = region ? CURRENCY_BY_REGION[region] : undefined;
    if (found) return found;
  }
  const cc = opts.timeZone ? ZONE_COUNTRY[opts.timeZone] : undefined;
  return (cc && CURRENCY_BY_REGION[cc]) || "USD";
}

const supported = (() => {
  try {
    return new Set((Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("currency") ?? []);
  } catch {
    return new Set<string>();
  }
})();

export function isCurrency(code: string): boolean {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  if (supported.size) return supported.has(code);
  try {
    new Intl.NumberFormat("en", { style: "currency", currency: code });
    return true;
  } catch {
    return false;
  }
}

export const currencyCode = z.string().trim().toUpperCase().refine(isCurrency, "That isn't a currency code");

/** Digits after the decimal point: 2 for most, 0 for yen or CFA francs, 3 for dinars. */
export function currencyDigits(code: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

export const toMinor = (amount: number, code: string) => Math.round(amount * 10 ** currencyDigits(code));
export const fromMinor = (minor: number, code: string) => minor / 10 ** currencyDigits(code);

/** "GH₵ 1,250.00", in the reader's locale. `signed` adds + for income. */
export function formatMoney(minor: number, code: string, opts: { locale?: string; signed?: boolean; compact?: boolean } = {}): string {
  const f = new Intl.NumberFormat(opts.locale, {
    style: "currency",
    currency: code,
    currencyDisplay: "narrowSymbol",
    signDisplay: opts.signed ? "exceptZero" : "auto",
    notation: opts.compact ? "compact" : "standard",
    // Compact: "GH₵1.8K", and whole numbers below a thousand ("GH₵604").
    maximumFractionDigits: opts.compact ? (Math.abs(fromMinor(minor, code)) >= 1000 ? 1 : 0) : undefined,
  });
  return f.format(fromMinor(minor, code));
}

/** The symbol alone, such as "GH₵" or "€". */
export function currencySymbol(code: string, locale?: string): string {
  const part = new Intl.NumberFormat(locale, { style: "currency", currency: code, currencyDisplay: "narrowSymbol" })
    .formatToParts(0)
    .find((p) => p.type === "currency");
  return part?.value ?? code;
}

// ── Categories ──────────────────────────────────────────────────────────
export const EXPENSE_CATEGORIES = [
  { key: "food", label: "Food and drink", words: ["lunch", "dinner", "breakfast", "food", "chop", "restaurant", "cafe", "coffee", "kfc", "pizza", "snack", "waakye", "jollof", "kenkey", "drinks", "groceries", "grocery", "market", "supermarket", "shoprite"] },
  { key: "transport", label: "Transport", words: ["trotro", "taxi", "uber", "bolt", "yango", "bus", "fuel", "petrol", "diesel", "gas station", "fare", "train", "flight", "parking", "okada"] },
  { key: "housing", label: "Rent and home", words: ["rent", "landlord", "mortgage", "repairs", "furniture", "cleaning"] },
  { key: "utilities", label: "Bills and utilities", words: ["electricity", "ecg", "prepaid", "water", "gwcl", "internet", "wifi", "data", "airtime", "credit", "phone", "dstv", "gotv", "netflix", "spotify", "subscription"] },
  { key: "health", label: "Health", words: ["pharmacy", "drugs", "medicine", "hospital", "clinic", "doctor", "nhis", "insurance", "gym"] },
  { key: "education", label: "Education", words: ["school fees", "fees", "tuition", "books", "textbook", "course", "printing", "stationery"] },
  { key: "shopping", label: "Shopping", words: ["clothes", "shoes", "jumia", "amazon", "shopping", "electronics"] },
  { key: "family", label: "Family and gifts", words: ["gift", "family", "mum", "mom", "dad", "church", "offering", "tithe", "donation", "funeral", "wedding", "kids"] },
  { key: "fun", label: "Going out", words: ["cinema", "movie", "party", "club", "concert", "game", "outing"] },
  { key: "fees", label: "Fees and charges", words: ["charges", "fee", "momo fee", "bank charge", "tax", "e-levy", "levy"] },
  { key: "savings", label: "Savings", words: ["savings", "susu", "investment", "t-bill", "deposit"] },
  { key: "other", label: "Other", words: [] },
] as const;

export const INCOME_CATEGORIES = [
  { key: "salary", label: "Salary", words: ["salary", "pay", "wages", "payday", "allowance", "stipend"] },
  { key: "business", label: "Business", words: ["sales", "client", "invoice", "business", "customer", "shop"] },
  { key: "gift_in", label: "Gifts received", words: ["gift", "from mum", "from mom", "from dad", "from"] },
  { key: "refund", label: "Refunds", words: ["refund", "reversal", "cashback"] },
  { key: "income_other", label: "Other income", words: [] },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["key"];
export type IncomeCategory = (typeof INCOME_CATEGORIES)[number]["key"];
export type MoneyCategory = ExpenseCategory | IncomeCategory;
export const ALL_CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
export const CATEGORY_KEYS = ALL_CATEGORIES.map((c) => c.key) as [MoneyCategory, ...MoneyCategory[]];
export const categoryLabel = (key: string) => ALL_CATEGORIES.find((c) => c.key === key)?.label ?? key;
export const isIncomeCategory = (key: string) => INCOME_CATEGORIES.some((c) => c.key === key);

/** A best guess from the words; "other" (or "income_other") when nothing fits. */
export function guessCategory(text: string, kind: "expense" | "income"): MoneyCategory {
  const t = ` ${text.toLowerCase()} `;
  const list = kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  let best: { key: MoneyCategory; len: number } | null = null;
  for (const c of list) {
    for (const w of c.words) {
      if (new RegExp(`[^a-z]${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^a-z]`).test(t) && (!best || w.length > best.len)) best = { key: c.key, len: w.length };
    }
  }
  return best?.key ?? (kind === "income" ? "income_other" : "other");
}

// ── Quick entry ─────────────────────────────────────────────────────────
export interface MoneyEntry {
  kind: "expense" | "income";
  amount: number;
  title: string;
  category: MoneyCategory;
}

const INCOME_WORDS = /^(?:received|got|earned|income|salary|paid me)\b/i;
const EXPENSE_WORDS = /^(?:spent|paid|bought|spend)\s+/i;

/**
 * Reads "45 lunch", "lunch 45.50", "GH₵30 trotro", "spent 20 on airtime",
 * "+2000 salary" or "received 500 from mum". A leading + or an income word
 * makes it income. Null when there's no amount.
 */
export function parseMoneyEntry(raw: string): MoneyEntry | null {
  let text = raw.trim();
  if (!text) return null;
  let kind: "expense" | "income" = "expense";
  if (text.startsWith("+")) {
    kind = "income";
    text = text.slice(1).trim();
  } else if (INCOME_WORDS.test(text)) {
    kind = "income";
  }
  text = text.replace(EXPENSE_WORDS, "");
  // An amount, optionally with a symbol or code: 45, 45.50, 1,200, GH₵30, $12, 30 cedis.
  const amountRe = /(?:^|\s)(?:(?:[A-Z]{1,3})?[^\s\w,.]{1,2}\s?|[A-Z]{3}\s)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d{1,3})?)(?:\s?(?:[Cc]edis?|GHS|GHC|ghs|ghc|[Nn]aira|[Dd]ollars?|[Ee]uros?|[Pp]ounds?|bob))?(?=\s|$)/;
  const m = amountRe.exec(text);
  if (!m) return null;
  let digits = m[1]!;
  if (/^\d{1,3}(,\d{3})+/.test(digits)) digits = digits.replace(/,/g, "");
  else digits = digits.replace(",", ".");
  const amount = Number(digits);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  let title = (text.slice(0, m.index) + " " + text.slice(m.index + m[0].length))
    .replace(/\s+/g, " ")
    .replace(/^(?:on|for)\s+/i, "")
    .replace(INCOME_WORDS, "")
    .trim();
  title = title.replace(/^(?:on|for)\s+/i, "").trim();
  if (!title) title = kind === "income" ? "Income" : "Spending";
  title = title[0]!.toUpperCase() + title.slice(1);
  return { kind, amount, title, category: guessCategory(raw, kind) };
}

// ── Months ──────────────────────────────────────────────────────────────
export const monthString = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM");

/** First and last day of a "YYYY-MM" month. */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${String(last).padStart(2, "0")}`];
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

// ── Inputs ──────────────────────────────────────────────────────────────
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const positive = z.number().finite().positive("Enter an amount above zero").max(1e12);

export const transactionInput = z.object({
  kind: z.enum(["expense", "income"]),
  /** In the currency's main unit (12.50), converted to minor units on the server. */
  amount: positive,
  currency: currencyCode.optional(),
  category: z.enum(CATEGORY_KEYS),
  title: z.string().trim().min(1, "Say what it was for").max(160),
  note: z.string().max(1000).nullish(),
  occurredOn: day,
  areaId: z.uuid().nullish(),
});
export const transactionPatch = patchOf(transactionInput);

export const budgetInput = z.object({
  category: z.enum(EXPENSE_CATEGORIES.map((c) => c.key) as [ExpenseCategory, ...ExpenseCategory[]]),
  /** A monthly limit; null removes it. */
  amount: positive.nullable(),
  currency: currencyCode.optional(),
});

export const BILL_REPEATS = [
  { value: "", label: "Once" },
  { value: "FREQ=WEEKLY", label: "Every week" },
  { value: "FREQ=MONTHLY", label: "Every month" },
  { value: "FREQ=MONTHLY;INTERVAL=3", label: "Every 3 months" },
  { value: "FREQ=MONTHLY;INTERVAL=6", label: "Every 6 months" },
  { value: "FREQ=YEARLY", label: "Every year" },
] as const;

export const billInput = z.object({
  title: z.string().trim().min(1, "Name the bill").max(160),
  /** Null for bills that vary, like electricity; the amount is asked for when it's paid. */
  amount: positive.nullish(),
  currency: currencyCode.optional(),
  category: z.enum(EXPENSE_CATEGORIES.map((c) => c.key) as [ExpenseCategory, ...ExpenseCategory[]]).default("utilities"),
  dueOn: day,
  recurrence: z
    .string()
    .regex(/^FREQ=(WEEKLY|MONTHLY|YEARLY)(;INTERVAL=\d{1,2})?$/, "Pick how often it repeats")
    .nullish()
    .transform((v) => v || null),
  /** Days before the due date to be reminded; null for no reminder. */
  remindDaysBefore: z.number().int().min(0).max(30).nullish(),
  areaId: z.uuid().nullish(),
  notes: z.string().max(1000).nullish(),
});
export const billPatch = patchOf(billInput);

/**
 * The first due date after `after` for a bill first due on `anchor`. Months
 * are counted from the anchor and clamped to the month's end, so a bill due
 * on the 31st falls on 28 February and is back on the 31st in March.
 */
export function nextBillDue(rule: string, anchor: string, after: string): string | null {
  const m = /^FREQ=(WEEKLY|MONTHLY|YEARLY)(?:;INTERVAL=(\d+))?$/.exec(rule);
  if (!m) return null;
  const interval = Math.max(1, Number(m[2] ?? 1));
  const [y, mo, d] = anchor.split("-").map(Number) as [number, number, number];
  const at = (k: number): string => {
    if (m[1] === "WEEKLY") {
      const t = new Date(Date.UTC(y, mo - 1, d + 7 * interval * k));
      return t.toISOString().slice(0, 10);
    }
    const months = (m[1] === "YEARLY" ? 12 : 1) * interval * k;
    const first = new Date(Date.UTC(y, mo - 1 + months, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
  };
  for (let k = 1; k < 5000; k++) {
    const next = at(k);
    if (next > after) return next;
  }
  return null;
}
export const billPay = z.object({ amount: positive.optional(), paidOn: day.optional() });
