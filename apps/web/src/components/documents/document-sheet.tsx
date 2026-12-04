"use client";

import { LEAD_TIMES, daysUntil } from "@lifepilot/core/documents";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABEL,
  DOCUMENT_TYPES,
  FINDING_LABEL,
  type DocumentCategory,
  type DocumentFinding,
  type FindingKind,
} from "@lifepilot/core/schemas";
import { format, parseISO } from "date-fns";
import { Bell, Check, Download, ExternalLink, Languages, MoreHorizontal, RotateCcw, Sparkles, Trash2, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, IconButton, Spinner } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Sheet } from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import { Switch } from "@/components/ui/misc";
import { useAddedBy, useDeleteDocument, useDocument, useDocumentReminders, useHousehold, usePreferences, useRetryDocument, useUpdateDocument } from "@/lib/queries";
import type { DocumentDetailDTO } from "@/lib/types";
import { LanguagePicker, languageNames } from "./language-picker";
import { fileUrl, isReading } from "./paper";

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const longDate = (d: string) => format(parseISO(d), "d MMMM yyyy");

function relative(days: number) {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const abs = Math.abs(days);
  const span = abs < 60 ? `${abs} days` : abs < 730 ? `${Math.round(abs / 30.4)} months` : `${Math.round(abs / 365)} years`;
  return days > 0 ? `in ${span}` : `${span} ago`;
}

const leadLabel = (d: number) => (d === 0 ? "On the day" : d % 7 === 0 && d <= 28 ? `${d / 7} week${d === 7 ? "" : "s"} before` : `${d} days before`);

export function DocumentSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data: doc, isLoading, isError } = useDocument(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(o) => !o && onClose()} title={doc?.title ?? "Document"}>
      {isLoading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-fg-faint">Loading…</div>
      ) : isError || !doc ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="font-display text-xl">This document is gone</p>
          <p className="text-sm text-fg-muted">It was deleted, maybe on another device.</p>
          <Button onClick={onClose}>Close</Button>
        </div>
      ) : (
        <DocumentDetail key={doc.id} doc={doc} onClose={onClose} />
      )}
    </Sheet>
  );
}

function DocumentDetail({ doc, onClose }: { doc: DocumentDetailDTO; onClose: () => void }) {
  const update = useUpdateDocument();
  const retry = useRetryDocument();
  const [title, setTitle] = useState(doc.title);
  const [notes, setNotes] = useState(doc.notes ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [rereading, setRereading] = useState(false);
  useEffect(() => setTitle(doc.title), [doc.title]);
  const { data: home } = useHousehold();
  // Shared with the user by another member: they can read it, not change it.
  const sharedBy = useAddedBy()(doc.userId);
  const readOnly = Boolean(sharedBy);
  const household = home?.household;

  const save = (body: Record<string, unknown>, done?: string) =>
    update.mutate({ id: doc.id, body }, { onSuccess: () => done && toast.success(done) });

  const reading = isReading(doc);
  const suggestion = doc.suggestedCategory && doc.category === "other" && doc.suggestedCategory !== "other" ? doc.suggestedCategory : null;
  const actionable = doc.findings.filter((f) => f.kind !== "issue");
  const other = doc.findings.filter((f) => f.kind === "issue");

  return (
    <>
      <header className="flex items-center gap-2 border-b border-line px-5 py-3">
        <span className="flex items-center gap-2 text-[13px] text-fg-muted">
          {DOCUMENT_CATEGORY_LABEL[doc.category]}
          {sharedBy ? (
            <span className="inline-flex items-center gap-1 text-fg-faint">
              <Users className="size-3.5" />
              Shared by {sharedBy}, read-only
            </span>
          ) : null}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Menu>
            <MenuTrigger asChild>
              <IconButton label="More actions" size="sm">
                <MoreHorizontal className="size-4" />
              </IconButton>
            </MenuTrigger>
            <MenuContent>
              <MenuItem icon={<ExternalLink />} onSelect={() => window.open(fileUrl(doc), "_blank", "noopener")}>
                Open full size
              </MenuItem>
              <MenuItem icon={<Download />} onSelect={() => window.location.assign(fileUrl(doc, { download: true }))}>
                Download original
              </MenuItem>
              {!reading && !readOnly ? (
                <MenuItem icon={<Languages />} onSelect={() => setRereading(true)}>
                  Read again…
                </MenuItem>
              ) : null}
              {!readOnly ? (
                <>
                  <MenuSeparator />
                  <MenuItem danger icon={<Trash2 />} onSelect={() => setConfirmDelete(true)}>
                    Delete document
                  </MenuItem>
                </>
              ) : null}
            </MenuContent>
          </Menu>
          <IconButton label="Close" size="sm" onClick={onClose}>
            <X className="size-4" />
          </IconButton>
        </div>
      </header>

      <div className="scrollbar-quiet flex-1 overflow-y-auto px-5 pt-5 pb-10">
        <textarea
          aria-label="Document name"
          value={title}
          rows={1}
          onChange={(e) => setTitle(e.target.value.replace(/\n/g, ""))}
          onBlur={() => title.trim() && title !== doc.title && save({ title: title.trim() })}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), e.currentTarget.blur())}
          readOnly={readOnly}
          className="field-sizing-content w-full resize-none bg-transparent font-display text-[28px] leading-tight tracking-[-0.015em] outline-none"
        />

        <Preview doc={doc} />

        {household && !readOnly ? (
          <label className="mt-4 flex items-center gap-3 rounded-[14px] bg-well px-4 py-3 text-[14px]">
            <Users className={cn("size-4 shrink-0", doc.householdId ? "text-accent" : "text-fg-faint")} />
            <span className="flex-1">
              {doc.householdId ? `Shared with ${household.name}` : `Share with ${household.name}`}
              <span className="block text-[12.5px] text-fg-faint">{doc.householdId ? "Members can open and download it, but not change it." : "Members will be able to open and download it, but not change it."}</span>
            </span>
            <Switch
              label={`Share with ${household.name}`}
              checked={Boolean(doc.householdId)}
              onCheckedChange={(v) => save({ shared: v }, v ? `Shared with ${household.name}` : "Only you can open it now")}
            />
          </label>
        ) : null}

        {reading ? (
          <Banner icon={<Spinner className="size-4" />}>
            Reading this document. You can close this panel; it carries on without you.
          </Banner>
        ) : doc.status === "failed" ? (
          <Banner tone="danger" icon={<RotateCcw className="size-4" />}>
            <span className="flex-1">{doc.error ?? "LifePilot couldn’t read this document."}</span>
            {!readOnly ? (
              <Button size="sm" onClick={() => retry.mutate(doc.id)} loading={retry.isPending}>
                Try again
              </Button>
            ) : null}
          </Banner>
        ) : null}

        {suggestion && !readOnly ? (
          <Banner icon={<Sparkles className="size-4 text-accent" />}>
            <span className="flex-1">
              This looks like {/^[aeiou]/i.test(DOCUMENT_CATEGORY_LABEL[suggestion]) ? "an" : "a"} {DOCUMENT_CATEGORY_LABEL[suggestion].toLowerCase()} document.
            </span>
            <Button size="sm" onClick={() => save({ category: suggestion }, `Moved to ${DOCUMENT_CATEGORY_LABEL[suggestion]}`)}>
              Move it there
            </Button>
          </Banner>
        ) : null}

        {!reading && doc.status === "ready" && !readOnly ? (
          <section className="mt-7" aria-labelledby="found-dates">
            <h2 id="found-dates" className="text-[15px] font-semibold">Dates in this document</h2>
            {actionable.length ? (
              <ul className="mt-2 flex flex-col gap-2">
                {actionable.map((f) => (
                  <FindingRow key={`${f.kind}-${f.date}`} doc={doc} finding={f} />
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-sm text-pretty text-fg-muted">
                {other.length ? "Only an issue date. " : "LifePilot didn’t find an expiry, renewal or due date. "}
                If this document has one, set it below and LifePilot will show it on your year.
              </p>
            )}
            {other.length ? (
              <p className="mt-2 text-[13px] text-fg-faint">
                {other.map((f) => `Issued ${longDate(f.date)}`).join(", ")}.
              </p>
            ) : null}
          </section>
        ) : null}

        {doc.reminders.length ? (
          <section className="mt-7" aria-labelledby="doc-reminders">
            <h2 id="doc-reminders" className="text-[15px] font-semibold">Reminders</h2>
            <ul className="mt-2 flex flex-col">
              {doc.reminders.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-1.5 text-[14px]">
                  <Bell className={cn("size-4 shrink-0", r.status === "pending" ? "text-sun-deep" : "text-fg-faint")} />
                  <span className={cn("flex-1", r.status !== "pending" && "text-fg-muted line-through")}>{r.title}</span>
                  <span className="text-[13px] text-fg-faint tabular">{format(new Date(r.remindAt), "d MMM yyyy")}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="mt-7 grid grid-cols-2 gap-3" aria-label="Details">
          <Field label="Category">
            {(p) => (
              <Select {...p} value={doc.category} disabled={readOnly} onChange={(e) => save({ category: e.target.value as DocumentCategory })}>
                {DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {DOCUMENT_CATEGORY_LABEL[c]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Expires on">
            {(p) => <Input {...p} type="date" value={doc.expiresOn ?? ""} readOnly={readOnly} onChange={(e) => save({ expiresOn: e.target.value || null })} />}
          </Field>
          <Field label="Notes" className="col-span-2">
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                value={notes}
                readOnly={readOnly}
                placeholder="Where the original is kept, policy numbers, who to call…"
                onChange={(e) => setNotes(e.target.value)}
                onBlur={() => notes !== (doc.notes ?? "") && save({ notes: notes || null })}
              />
            )}
          </Field>
        </section>

        {doc.text ? (
          <details className="group mt-7">
            <summary className="cursor-pointer list-none text-[15px] font-semibold marker:hidden">
              <span className="underline decoration-line-strong decoration-dotted underline-offset-4 group-open:no-underline">Text LifePilot read</span>
            </summary>
            {doc.textSource === "ocr" || doc.textSource === "mixed" ? (
              <p className="mt-2 text-[13px] text-pretty text-fg-faint">
                Read from the image, so it can contain mistakes. Check important details against the original.
              </p>
            ) : null}
            <pre className="well mt-2 max-h-80 overflow-auto p-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-fg-muted">{doc.text}</pre>
          </details>
        ) : null}

        <dl className="mt-7 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
          <dt className="text-fg-faint">File</dt>
          <dd className="truncate text-fg-muted">{doc.fileName}</dd>
          <dt className="text-fg-faint">Type</dt>
          <dd className="text-fg-muted">
            {DOCUMENT_TYPES[doc.mimeType as keyof typeof DOCUMENT_TYPES] ?? doc.mimeType}
            {doc.pageCount && doc.pageCount > 1 ? `, ${doc.pageCount} pages` : ""}, {(doc.sizeBytes / 1024 / 1024).toFixed(doc.sizeBytes > 1024 * 1024 ? 1 : 2)} MB
          </dd>
          {doc.ocrLanguages ? (
            <>
              <dt className="text-fg-faint">Read in</dt>
              <dd className="text-fg-muted">{languageNames(doc.ocrLanguages)}</dd>
            </>
          ) : null}
          <dt className="text-fg-faint">Added</dt>
          <dd className="text-fg-muted">{format(new Date(doc.createdAt), "d MMMM yyyy, H:mm")}</dd>
          <dt className="text-fg-faint">Stored</dt>
          <dd className="text-fg-muted">
            {readOnly
              ? `Encrypted. ${sharedBy} shared it with your household.`
              : doc.householdId && household
                ? `Encrypted. You and the people in ${household.name} can open it.`
                : "Encrypted. Only you can open it."}
          </dd>
        </dl>
      </div>

      <DeleteDialog doc={doc} open={confirmDelete} onOpenChange={setConfirmDelete} onDeleted={onClose} />
      <RereadDialog doc={doc} open={rereading} onOpenChange={setRereading} />
    </>
  );
}

function Preview({ doc }: { doc: DocumentDetailDTO }) {
  const src = fileUrl(doc);
  if (doc.mimeType === "application/pdf") {
    return (
      <div className="mt-4 overflow-hidden rounded-[12px] bg-white ring-1 ring-line">
        <iframe src={`${src}#toolbar=0&navpanes=0&view=FitH`} title={`Preview of ${doc.title}`} className="block h-[380px] w-full" />
      </div>
    );
  }
  if (doc.mimeType.startsWith("image/")) {
    return (
      <a href={src} target="_blank" rel="noopener" className="mt-4 block overflow-hidden rounded-[12px] bg-well ring-1 ring-line">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={`Preview of ${doc.title}`} className="mx-auto max-h-[380px] w-auto object-contain" />
      </a>
    );
  }
  return null;
}

function Banner({ children, icon, tone }: { children: React.ReactNode; icon: React.ReactNode; tone?: "danger" }) {
  return (
    <div className={cn("mt-4 flex items-center gap-3 rounded-[14px] px-4 py-3 text-[14px]", tone === "danger" ? "bg-danger/10 text-danger" : "bg-well")}>
      <span className="shrink-0">{icon}</span>
      {children}
    </div>
  );
}

/**
 * One date from the document. Reminders are offered, never created on their
 * own: the person picks the lead times and confirms.
 */
function FindingRow({ doc, finding }: { doc: DocumentDetailDTO; finding: DocumentFinding & { kind: FindingKind } }) {
  const days = daysUntil(finding.date, new Date(), tz());
  const leads = (LEAD_TIMES[finding.kind] ?? []).filter((d) => days - d >= 0);
  const options = leads.length ? leads : days >= 0 ? [0] : [];
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number[]>(options);
  const remind = useDocumentReminders();
  const update = useUpdateDocument();
  const canSetExpiry = (finding.kind === "expiry" || finding.kind === "renewal") && doc.expiresOn !== finding.date;
  const hasReminder = doc.reminders.some((r) => r.status === "pending");

  const confirm = () =>
    remind.mutate(
      { id: doc.id, body: { date: finding.date, kind: finding.kind, daysBefore: picked } },
      {
        onSuccess: (r) => {
          setOpen(false);
          toast.success(`${r.reminders.length} ${r.reminders.length === 1 ? "reminder" : "reminders"} added`, {
            description: r.skipped ? `${r.skipped} would have been in the past, so ${r.skipped === 1 ? "it was" : "they were"} skipped.` : undefined,
          });
        },
      },
    );

  return (
    <li className="well p-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[15px]">
          <span className="font-medium">{FINDING_LABEL[finding.kind]}</span> {longDate(finding.date)}
        </p>
        <span className={cn("shrink-0 text-[13px] tabular", days < 0 ? "text-fg-faint" : days <= 30 ? "text-danger" : "text-fg-muted")}>{relative(days)}</span>
      </div>
      <p className="mt-1 line-clamp-2 text-[13px] text-fg-faint">“{finding.context}”</p>

      {days >= 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {!open ? (
            <Button size="sm" variant={hasReminder ? "secondary" : "primary"} onClick={() => setOpen(true)}>
              <Bell className="size-3.5" />
              Remind me
            </Button>
          ) : null}
          {canSetExpiry ? (
            <Button size="sm" variant="secondary" onClick={() => update.mutate({ id: doc.id, body: { expiresOn: finding.date } })} loading={update.isPending}>
              Set as expiry date
            </Button>
          ) : (finding.kind === "expiry" || finding.kind === "renewal") ? (
            <span className="inline-flex h-8 items-center gap-1.5 text-[13px] text-fg-muted">
              <Check className="size-3.5 text-ok" />
              On your year
            </span>
          ) : null}
        </div>
      ) : null}

      {open ? (
        <fieldset className="mt-3 border-t border-line pt-3">
          <legend className="sr-only">When to remind you</legend>
          <p className="mb-2 text-[13px] text-fg-muted">At 9:00 on each day you pick:</p>
          <div className="flex flex-wrap gap-1.5">
            {options.map((d) => {
              const on = picked.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => setPicked((p) => (on ? p.filter((x) => x !== d) : [...p, d]))}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors",
                    on ? "bg-accent text-accent-fg" : "bg-pane text-fg-muted shadow-[inset_0_0_0_1px_var(--line)] hover:text-fg",
                  )}
                >
                  {on ? <Check className="size-3.5" /> : null}
                  {leadLabel(d)}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="primary" disabled={!picked.length} loading={remind.isPending} onClick={confirm}>
              {picked.length <= 1 ? "Add reminder" : `Add ${picked.length} reminders`}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </fieldset>
      ) : null}
    </li>
  );
}

function DeleteDialog({ doc, open, onOpenChange, onDeleted }: { doc: DocumentDetailDTO; open: boolean; onOpenChange: (o: boolean) => void; onDeleted: () => void }) {
  const del = useDeleteDocument();
  const pending = doc.reminders.filter((r) => r.status === "pending").length;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={`Delete “${doc.title}”?`}
        description={`The file and the text LifePilot read from it are deleted for good${pending ? `, along with ${pending} ${pending === 1 ? "reminder" : "reminders"} about it` : ""}.`}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Keep it
          </Button>
          <Button
            variant="danger"
            loading={del.isPending}
            onClick={() =>
              del.mutate(doc.id, {
                onSuccess: () => {
                  onOpenChange(false);
                  onDeleted();
                  toast.success("Document deleted");
                },
              })
            }
          >
            Delete document
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Read a document again, in the languages it's actually in. */
function RereadDialog({ doc, open, onOpenChange }: { doc: DocumentDetailDTO; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { data: prefs } = usePreferences();
  const retry = useRetryDocument();
  const initial = doc.languages?.length ? doc.languages : doc.ocrLanguages ? doc.ocrLanguages.split("+") : (prefs?.documentLanguages ?? ["eng"]);
  const [languages, setLanguages] = useState<string[]>(initial);
  useEffect(() => {
    if (open) setLanguages(initial);
    // Reset each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Read again" description="Pick the languages this document is written in. LifePilot reads it again and looks for dates afresh; dates you’ve already set stay as they are.">
        <LanguagePicker label="Languages this document is in" value={languages} onChange={setLanguages} />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={retry.isPending}
            onClick={() =>
              retry.mutate(
                { id: doc.id, languages },
                {
                  onSuccess: () => {
                    onOpenChange(false);
                    toast.success(`Reading it again in ${languageNames(languages)}.`);
                  },
                },
              )
            }
          >
            Read again
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
