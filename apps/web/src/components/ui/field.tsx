import { forwardRef, useId } from "react";
import { cn } from "@/lib/cn";

const control =
  "w-full bg-well text-fg placeholder:text-fg-faint rounded-ctl border border-transparent px-3.5 text-[15px] transition-[border,background,box-shadow] outline-none focus:border-[color-mix(in_oklab,var(--accent)_55%,transparent)] focus:bg-pane focus:shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_14%,transparent)] aria-[invalid=true]:border-danger/60";

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn(control, "h-11", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...rest }, ref) {
    return <textarea ref={ref} className={cn(control, "min-h-24 py-3 leading-relaxed", className)} {...rest} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <div className="relative">
      <select ref={ref} className={cn(control, "h-11 appearance-none pr-10", className)} {...rest}>
        {children}
      </select>
      {/* Inset to line up with the calendar and clock icons of date and time fields beside it. */}
      <svg className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-fg-faint" viewBox="0 0 16 16" aria-hidden>
        <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      </svg>
    </div>
  );
});

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string;
  className?: string;
  children: (props: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = useId();
  const descId = hint || error ? `${id}-desc` : undefined;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[13px] font-medium text-fg-muted">
        {label}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": descId })}
      {(error || hint) && (
        <p id={descId} className={cn("text-[13px]", error ? "text-danger" : "text-fg-faint")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
