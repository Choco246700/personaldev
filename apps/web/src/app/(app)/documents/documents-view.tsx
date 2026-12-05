"use client";

import { daysUntil } from "@lifepilot/core/documents";
import { DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABEL, DOCUMENT_TYPES, type DocumentCategory } from "@lifepilot/core/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO, startOfDay } from "date-fns";
import { FileUp, Search, Upload, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { DocumentSheet } from "@/components/documents/document-sheet";
import { Paper, isReading } from "@/components/documents/paper";
import { FlightPath, type Waypoint } from "@/components/sky/flight-path";
import { Button, IconButton } from "@/components/ui/button";
import { ApiError, uploadFile } from "@/lib/api";
import { cn } from "@/lib/cn";
import { maxDocumentBytes, maxDocumentLabel } from "@/lib/limits";
import { keys, useDocuments } from "@/lib/queries";
import { useMounted } from "@/lib/use-mounted";
import type { DocumentDTO } from "@/lib/types";

const ACCEPT = [...Object.keys(DOCUMENT_TYPES), ".txt"].join(",");
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

interface Upload {
  key: string;
  name: string;
  progress: number;
  error?: string;
  abort?: () => void;
}

export function expiryTone(daysLeft: number) {
  if (daysLeft < 0) return { text: daysLeft === -1 ? "Expired yesterday" : `Expired ${-daysLeft} days ago`, cls: "text-danger", color: "var(--color-danger)" };
  if (daysLeft === 0) return { text: "Expires today", cls: "text-danger", color: "var(--color-danger)" };
  const when = daysLeft === 1 ? "tomorrow" : daysLeft < 60 ? `in ${daysLeft} days` : daysLeft < 730 ? `in ${Math.round(daysLeft / 30.4)} months` : `in ${Math.round(daysLeft / 365)} years`;
  if (daysLeft <= 30) return { text: `Expires ${when}`, cls: "text-danger", color: "var(--color-danger)" };
  if (daysLeft <= 90) return { text: `Expires ${when}`, cls: "text-[color-mix(in_oklab,var(--color-sun-deep)_85%,var(--fg))]", color: "var(--color-sun-deep)" };
  return { text: `Expires ${when}`, cls: "text-fg-muted", color: undefined };
}

export function DocumentsView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const mounted = useMounted();

  const [category, setCategory] = useState<DocumentCategory | "">("");
  const [q, setQ] = useState("");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const { data: all } = useDocuments("", "");
  const { data: shown, isLoading } = useDocuments(category, q);
  const selectedId = params.get("id");
  const select = (id: string | null) => router.replace((id ? `${pathname}?id=${id}` : pathname) as "/documents", { scroll: false });

  const counts = useMemo(() => {
    const c: Partial<Record<DocumentCategory, number>> = {};
    for (const d of all ?? []) c[d.category] = (c[d.category] ?? 0) + 1;
    return c;
  }, [all]);

  const upload = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const key = `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`;
        if (file.size > maxDocumentBytes) {
          setUploads((u) => [...u, { key, name: file.name, progress: 0, error: `Over ${maxDocumentLabel}. Try a smaller scan or photo.` }]);
          continue;
        }
        const form = new FormData();
        form.set("file", file);
        if (category) form.set("category", category);
        const job = uploadFile<{ document: DocumentDTO; duplicate: boolean }>("/documents", form, (p) =>
          setUploads((u) => u.map((x) => (x.key === key ? { ...x, progress: p } : x))),
        );
        setUploads((u) => [...u, { key, name: file.name, progress: 0, abort: job.abort }]);
        job.promise
          .then((res) => {
            setUploads((u) => u.filter((x) => x.key !== key));
            qc.invalidateQueries({ queryKey: keys.documents });
            if (res.duplicate) {
              toast(`Already in your documents as “${res.document.title}”`, { action: { label: "Open", onClick: () => select(res.document.id) } });
            }
          })
          .catch((e: unknown) => {
            if (e instanceof ApiError && e.code === "aborted") return setUploads((u) => u.filter((x) => x.key !== key));
            setUploads((u) => u.map((x) => (x.key === key ? { ...x, error: e instanceof ApiError ? e.message : "The upload didn't go through." } : x)));
          });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [category, qc],
  );

  // Drop files anywhere on the page.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      upload([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [upload]);

  const total = all?.length ?? 0;
  const soonest = useMemo(() => {
    if (!mounted) return null;
    return (all ?? [])
      .filter((d) => d.expiresOn)
      .map((d) => ({ d, left: daysUntil(d.expiresOn!, new Date(), tz()) }))
      .filter((x) => x.left >= -30)
      .sort((a, b) => a.left - b.left)[0];
  }, [all, mounted]);

  const summary = !all
    ? " "
    : total === 0
      ? "Keep IDs, bills, leases and certificates here. LifePilot reads each one, finds the dates that matter, and offers to remind you before they arrive."
      : `${total} ${total === 1 ? "document" : "documents"}, encrypted and searchable. ${
          soonest ? `${soonest.d.title}: ${expiryTone(soonest.left).text.toLowerCase()}.` : "None has an expiry date yet."
        }`;

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-3">
      <section className="veil relative overflow-hidden px-5 pt-6 pb-3 sm:px-8 sm:pt-8" aria-labelledby="documents-title">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="max-w-[620px]">
            <h1 id="documents-title" className="font-display text-display-lg">Documents</h1>
            <p className="mt-3 text-[16px] text-pretty text-fg-muted">{summary}</p>
          </div>
          <Button variant="primary" onClick={() => input.current?.click()}>
            <Upload className="size-4" />
            Add documents
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              upload([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </div>
        {mounted ? <YearArc docs={all ?? []} onSelect={select} /> : <div className="h-[200px]" />}
      </section>

      {uploads.length ? (
        <section className="veil p-3 sm:p-4" aria-label="Uploads">
          <ul className="flex flex-col gap-1">
            {uploads.map((u) => (
              <li key={u.key} className="flex items-center gap-3 rounded-[12px] px-3 py-2">
                <FileUp className={cn("size-4 shrink-0", u.error ? "text-danger" : "text-accent")} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px]">{u.name}</p>
                  {u.error ? (
                    <p className="text-[13px] text-danger">{u.error}</p>
                  ) : (
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-well" role="progressbar" aria-label={`Uploading ${u.name}`} aria-valuenow={Math.round(u.progress * 100)}>
                      <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${Math.max(4, u.progress * 100)}%` }} />
                    </div>
                  )}
                </div>
                <IconButton
                  label={u.error ? "Dismiss" : "Cancel upload"}
                  variant="ghost"
                  size="sm"
                  onClick={() => (u.error ? setUploads((x) => x.filter((y) => y.key !== u.key)) : u.abort?.())}
                >
                  <X className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="veil flex flex-col gap-4 p-3 sm:p-5" aria-label="Your documents">
        <div className="flex flex-wrap items-center gap-2">
          <div className="scrollbar-quiet -mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1" role="radiogroup" aria-label="Category">
            <CategoryChip active={category === ""} onClick={() => setCategory("")} label="All" count={total} />
            {DOCUMENT_CATEGORIES.filter((c) => counts[c] || category === c).map((c) => (
              <CategoryChip key={c} active={category === c} onClick={() => setCategory(c)} label={DOCUMENT_CATEGORY_LABEL[c]} count={counts[c] ?? 0} />
            ))}
          </div>
          <label className="well flex h-10 w-full items-center gap-2 px-3 sm:w-[280px]">
            <Search className="size-4 text-fg-faint" />
            <span className="sr-only">Search documents</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search inside documents"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-faint"
            />
          </label>
        </div>

        {isLoading ? (
          <Grid>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i}>
                <div className="aspect-[3/4] animate-pulse rounded-[10px] bg-well" />
                <div className="mt-3 h-4 w-3/4 animate-pulse rounded bg-well" />
              </div>
            ))}
          </Grid>
        ) : shown?.length ? (
          <Grid>
            {shown.map((d) => (
              <DocumentCard key={d.id} doc={d} onOpen={() => select(d.id)} mounted={mounted} />
            ))}
          </Grid>
        ) : (
          <EmptyState searching={Boolean(q.trim())} q={q} category={category} onAdd={() => input.current?.click()} />
        )}
      </section>

      <DocumentSheet id={selectedId} onClose={() => select(null)} />

      {dragging ? (
        <div className="pointer-events-none fixed inset-0 z-[60] grid place-items-center bg-[rgb(8_12_32/0.35)] backdrop-blur-[3px]">
          <div className="veil flex flex-col items-center gap-3 px-12 py-10 text-center">
            <FileUp className="size-8 text-accent" />
            <p className="font-display text-2xl">Drop to add to your documents</p>
            <p className="text-sm text-fg-muted">PDFs, photos and scans up to {maxDocumentLabel} each</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{children}</div>;
}

function CategoryChip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors",
        active ? "bg-fg text-[var(--fg-inverse)]" : "bg-well text-fg-muted hover:text-fg",
      )}
    >
      {label}
      <span className={cn("tabular", active ? "opacity-70" : "text-fg-faint")}>{count}</span>
    </button>
  );
}

function DocumentCard({ doc, onOpen, mounted }: { doc: DocumentDTO; onOpen: () => void; mounted: boolean }) {
  const left = mounted && doc.expiresOn ? daysUntil(doc.expiresOn, new Date(), tz()) : null;
  const tone = left !== null ? expiryTone(left) : null;
  const meta = isReading(doc)
    ? "Reading…"
    : doc.status === "failed"
      ? "Couldn’t read this one"
      : tone
        ? tone.text
        : `${DOCUMENT_CATEGORY_LABEL[doc.category]}, added ${mounted ? format(new Date(doc.createdAt), "d MMM") : ""}`;
  return (
    <button type="button" onClick={onOpen} className="group flex flex-col text-left outline-none">
      <Paper doc={doc} className="transition-[transform,box-shadow] duration-300 ease-[var(--ease-glide)] group-hover:-translate-y-1 group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)]" />
      <span className="mt-3 line-clamp-2 text-[14.5px] leading-snug font-medium">{doc.title}</span>
      <span className={cn("mt-0.5 text-[13px]", tone && !isReading(doc) && doc.status !== "failed" ? tone.cls : "text-fg-faint")}>{meta}</span>
    </button>
  );
}

function EmptyState({ searching, q, category, onAdd }: { searching: boolean; q: string; category: string; onAdd: () => void }) {
  if (searching) {
    return <p className="px-2 py-14 text-center text-sm text-fg-muted">Nothing mentions “{q.trim()}”. Search looks inside the text of every document, so try another word from it.</p>;
  }
  return (
    <button
      type="button"
      onClick={onAdd}
      className="flex flex-col items-center gap-3 rounded-[18px] border border-dashed border-line-strong px-6 py-14 text-center transition-colors hover:bg-well"
    >
      <FileUp className="size-7 text-fg-faint" />
      <span className="font-display text-xl">{category ? `No ${DOCUMENT_CATEGORY_LABEL[category as DocumentCategory].toLowerCase()} documents yet` : "Add your first document"}</span>
      <span className="max-w-[46ch] text-sm text-pretty text-fg-muted">
        Drop a file anywhere on this page, or choose one. A photo of a card or a letter works: LifePilot reads the text and looks for expiry, renewal and due dates.
      </span>
    </button>
  );
}

/** The next twelve months as an arc, with each confirmed expiry as a stop along it. */
function YearArc({ docs, onSelect }: { docs: DocumentDTO[]; onSelect: (id: string) => void }) {
  const today = useMemo(() => startOfDay(new Date()), []);
  const from = addDays(today, -45);
  const to = addDays(today, 365);
  const waypoints = useMemo<Waypoint[]>(
    () =>
      docs
        .filter((d) => d.expiresOn)
        .map((d) => {
          const at = parseISO(d.expiresOn!);
          return { id: d.id, title: d.title, start: at, kind: "event" as const, color: expiryTone(daysUntil(d.expiresOn!, new Date(), tz())).color };
        })
        .filter((w) => w.start >= from && w.start <= to),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [docs],
  );
  const later = docs.filter((d) => d.expiresOn && parseISO(d.expiresOn) > to).length;
  return (
    <div className="mt-6 sm:mt-2">
      <div className="-mx-2 sm:-mx-4">
        <FlightPath
          dayStart={from}
          dayEnd={to}
          now={today}
          waypoints={waypoints}
          compact
          onSelect={(w) => onSelect(w.id)}
          formatTime={(d) => format(d, d.getFullYear() === today.getFullYear() ? "d MMM" : "d MMM yyyy")}
          label="Expiry dates over the next twelve months"
        />
      </div>
      <p className="px-1 pb-2 text-[13px] text-fg-faint">
        {waypoints.length
          ? `Expiry dates over the next twelve months${later ? `, and ${later} further out` : ""}.`
          : later
            ? `Nothing expires in the next twelve months. ${later} ${later === 1 ? "document expires" : "documents expire"} later.`
            : "When a document has an expiry date, it appears on this arc."}
      </p>
    </div>
  );
}
