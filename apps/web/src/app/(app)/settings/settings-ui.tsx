/** Building blocks shared by the settings sections. */

export function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-6 border-b border-line py-9 first:pt-2 last:border-0 last:pb-2 lg:first:pt-0">
      <h2 id={`${id}-h`} className="font-display text-[26px] leading-tight tracking-[-0.015em]">{title}</h2>
      {description ? <p className="mt-1 max-w-[60ch] text-sm text-fg-muted">{description}</p> : null}
      <div className="mt-6">{children}</div>
    </section>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-0">
        <p className="text-[15px]">{label}</p>
        {hint ? <p className="text-[13px] text-fg-faint">{hint}</p> : null}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}
