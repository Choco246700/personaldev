"use client";

import { MAX_DOCUMENT_LANGUAGES, OCR_LANGUAGES } from "@lifepilot/core/schemas";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { useOcrLanguages } from "@/lib/queries";

const NAMES: Record<string, string> = Object.fromEntries(OCR_LANGUAGES.map((l) => [l.code, l.name]));

/** "eng+fra" → "English and French". */
export function languageNames(codes: string | string[] | null | undefined): string {
  const list = (Array.isArray(codes) ? codes : (codes ?? "").split("+")).filter(Boolean).map((c) => NAMES[c] ?? c);
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

/**
 * Toggle chips for the languages a document is in, up to three. Languages
 * the server hasn't installed are shown but can't be picked.
 */
export function LanguagePicker({ value, onChange, label }: { value: string[]; onChange: (next: string[]) => void; label: string }) {
  const { data } = useOcrLanguages();
  const options = data?.languages ?? OCR_LANGUAGES.map((l) => ({ ...l, installed: null }));
  const full = value.length >= MAX_DOCUMENT_LANGUAGES;
  const missing = options.filter((o) => o.installed === false);

  function toggle(code: string) {
    if (value.includes(code)) {
      if (value.length > 1) onChange(value.filter((c) => c !== code));
    } else if (!full) {
      onChange([...value, code]);
    }
  }

  return (
    <div>
      <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o.code);
          const unavailable = o.installed === false;
          const blocked = unavailable || (!on && full) || (on && value.length === 1);
          return (
            <button
              key={o.code}
              type="button"
              aria-pressed={on}
              disabled={unavailable || (!on && full)}
              onClick={() => toggle(o.code)}
              title={unavailable ? "Not installed where LifePilot reads documents" : on && value.length === 1 ? "Keep at least one language" : undefined}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] transition-colors",
                on ? "bg-accent text-accent-fg" : "bg-well text-fg-muted hover:text-fg",
                blocked && !on && "opacity-45",
                unavailable && "cursor-not-allowed line-through decoration-fg-faint/60",
              )}
            >
              {on ? <Check className="size-3.5" /> : null}
              {o.name}
            </button>
          );
        })}
      </div>
      <p className="mt-2.5 text-[13px] text-pretty text-fg-faint">
        Up to {MAX_DOCUMENT_LANGUAGES}: each extra language makes reading slower. Dates are recognised by their labels in English, French, Spanish, Portuguese and
        German; in other languages LifePilot still reads the text and finds dates written in numbers.
        {missing.length ? ` Crossed-out languages aren’t installed where LifePilot reads documents (on a Mac: brew install tesseract-lang).` : ""}
      </p>
    </div>
  );
}
