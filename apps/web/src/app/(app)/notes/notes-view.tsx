"use client";

import { parseCapture } from "@lifepilot/core/capture";
import { formatDistanceToNowStrict } from "date-fns";
import { Archive, ArchiveRestore, ArrowLeft, CheckSquare, NotebookPen, Pin, PinOff, Plus, Search, Trash2, Users } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useUI } from "@/components/shell/ui-context";
import { Button, IconButton } from "@/components/ui/button";
import { Empty } from "@/components/ui/misc";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useMounted } from "@/lib/use-mounted";
import { AreaOptions } from "@/components/household/area-options";
import { useAddedBy, useAreas, useDeleteNote, useNotes, usePreferences, useSaveNote } from "@/lib/queries";
import type { AreaDTO, NoteDTO } from "@/lib/types";

/** The list shows a note by its title alone; what's written in it stays in the note. */
const UNTITLED = "Untitled note";

export function NotesView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const mounted = useMounted();
  const [q, setQ] = useState("");
  const [archived, setArchived] = useState(false);
  const { data: notes, isLoading } = useNotes(q, archived);
  const { data: areas } = useAreas();
  const addedBy = useAddedBy();
  const save = useSaveNote();
  const selectedId = params.get("id");
  const selected = notes?.find((n) => n.id === selectedId) ?? null;

  const select = (id: string | null) => router.replace((id ? `${pathname}?id=${id}` : pathname) as "/notes");

  // One note per tap: further taps while it's being made do nothing (and show nothing). A ref, because two
  // quick taps both arrive before React re-renders with the request pending.
  const creating = useRef(false);
  const create = () => {
    if (creating.current) return;
    creating.current = true;
    save.mutate({ body: { title: "", body: "" } }, { onSuccess: (n) => select(n.id), onSettled: () => (creating.current = false) });
  };

  return (
    <div className="veil flex h-[calc(100dvh-110px)] min-h-130 overflow-hidden">
      <aside className={cn("flex w-full flex-col border-line md:w-[320px] md:border-r", selectedId && "max-md:hidden")}>
        <div className="flex items-center justify-between px-5 pt-6 pb-3">
          <h1 className="font-display text-[2rem] leading-none tracking-[-0.02em]">{archived ? "Archive" : "Notes"}</h1>
          <IconButton label="New note" variant="primary" size="sm" className="rounded-full!" onClick={create}>
            <Plus className="size-4" />
          </IconButton>
        </div>
        <div className="px-4">
          <label className="well flex h-10 items-center gap-2 px-3">
            <Search className="size-4 text-fg-faint" />
            <span className="sr-only">Search notes</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" className="flex-1 bg-transparent text-sm outline-none placeholder:text-fg-faint" />
          </label>
        </div>
        <ul className="scrollbar-quiet mt-3 flex-1 overflow-y-auto px-2 pb-3">
          {isLoading ? (
            [0, 1, 2].map((i) => <li key={i} className="mx-2 mb-2 h-16 animate-pulse rounded-[12px] bg-well" />)
          ) : notes?.length ? (
            notes.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => select(n.id)}
                  aria-current={n.id === selectedId ? "true" : undefined}
                  className={cn("w-full rounded-[14px] px-3 py-3 text-left transition-colors", n.id === selectedId ? "bg-pane shadow-[inset_0_0_0_1px_var(--line)]" : "hover:bg-well")}
                >
                  <span className="flex items-center gap-1.5">
                    {n.pinned ? <Pin className="size-3 shrink-0 text-sun-deep" fill="currentColor" /> : null}
                    <span className={cn("truncate text-[15px]", n.title.trim() ? "font-medium" : "text-fg-muted")}>{n.title.trim() || UNTITLED}</span>
                  </span>
                  <NoteMeta note={n} area={areas?.find((a) => a.id === n.areaId)} addedBy={addedBy(n.userId)} when={mounted ? formatDistanceToNowStrict(new Date(n.updatedAt), { addSuffix: true }) : " "} />
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-8 text-center text-sm text-fg-muted">
              {q ? `No notes match “${q}”.` : archived ? "Nothing archived." : "Capture a thought with “idea: …”, or start a note here."}
            </li>
          )}
        </ul>
        <button type="button" onClick={() => { setArchived((a) => !a); select(null); }} className="flex items-center gap-2 border-t border-line px-5 py-3 text-[13px] text-fg-muted hover:text-fg">
          {archived ? <ArrowLeft className="size-4" /> : <Archive className="size-4" />}
          {archived ? "Back to notes" : "Archive"}
        </button>
      </aside>

      <section className={cn("min-w-0 flex-1", !selectedId && "max-md:hidden")}>
        {selected ? (
          <NoteEditor key={selected.id} note={selected} onBack={() => select(null)} onGone={() => select(null)} />
        ) : (
          <div className="grid h-full place-items-center">
            <Empty title="Pick a note, or start a new one" icon={<NotebookPen />}>
              Notes are searchable from anywhere with <kbd className="font-sans">⌘K</kbd>.
              <div className="mt-4">
                <Button variant="primary" size="sm" onClick={create}>
                  <Plus className="size-3.5" />
                  New note
                </Button>
              </div>
            </Empty>
          </div>
        )}
      </section>
    </div>
  );
}

function NoteMeta({ note, area, addedBy, when }: { note: NoteDTO; area?: AreaDTO; addedBy: string | null; when: string }) {
  return (
    <span className="mt-1 flex items-center gap-2 text-xs text-fg-faint">
      <span>{when}</span>
      {area ? (
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full" style={{ background: area.color }} />
          {area.name}
          {area.householdId ? <Users className="size-3" aria-label="shared" /> : null}
        </span>
      ) : null}
      {addedBy && note.areaId ? <span>{addedBy}</span> : null}
    </span>
  );
}

function NoteEditor({ note, onBack, onGone }: { note: NoteDTO; onBack: () => void; onGone: () => void }) {
  const save = useSaveNote();
  const { data: areas } = useAreas();
  const addedBy = useAddedBy()(note.userId);
  const del = useDeleteNote();
  const { openTask } = useUI();
  const { data: prefs } = usePreferences();
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [status, setStatus] = useState<"saved" | "saving" | "idle">("idle");
  const qc = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ title, body });
  latest.current = { title, body };
  // The server's version this editor last agreed with, and a save on its way there.
  const synced = useRef({ title: note.title, body: note.body, updatedAt: note.updatedAt });
  const inFlight = useRef<{ title: string; body: string } | null>(null);
  // Someone else changed the note while this one had unsaved edits: the person picks which to keep.
  const [conflict, setConflict] = useState(false);
  const conflictRef = useRef(false);
  conflictRef.current = conflict;

  const flush = (force = false) => {
    clearTimeout(timer.current);
    if (conflictRef.current && !force) return;
    const { title: t, body: b } = latest.current;
    if (!force && t === synced.current.title && b === synced.current.body) return;
    setStatus("saving");
    inFlight.current = { title: t, body: b };
    save.mutate(
      { id: note.id, body: { title: t, body: b, ...(force ? {} : { baseUpdatedAt: synced.current.updatedAt }) } },
      {
        onSuccess: (n) => {
          synced.current = { title: n.title, body: n.body, updatedAt: n.updatedAt };
          inFlight.current = null;
          setConflict(false);
          setStatus("saved");
        },
        onError: (e) => {
          inFlight.current = null;
          setStatus("idle");
          if (e instanceof ApiError && e.code === "note_changed") {
            setConflict(true);
            qc.invalidateQueries({ queryKey: ["notes"] });
          }
        },
      },
    );
  };
  const schedule = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), 700);
  };
  // Save on leave.
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // A newer version arrived (the list refreshes every few seconds). Take it in if nothing here is unsaved.
  useEffect(() => {
    if (note.updatedAt === synced.current.updatedAt) return;
    const incoming = { title: note.title, body: note.body, updatedAt: note.updatedAt };
    const same = (x: { title: string; body: string } | null) => x !== null && x.title === note.title && x.body === note.body;
    if (same(synced.current) || same(latest.current) || same(inFlight.current)) {
      // Only other fields changed (pinned, area), or it's the save from here coming back.
      synced.current = incoming;
      return;
    }
    const unsaved = latest.current.title !== synced.current.title || latest.current.body !== synced.current.body;
    if (unsaved) return setConflict(true);
    synced.current = incoming;
    setTitle(note.title);
    setBody(note.body);
  }, [note.updatedAt, note.title, note.body]);

  const useTheirs = () => {
    synced.current = { title: note.title, body: note.body, updatedAt: note.updatedAt };
    setTitle(note.title);
    setBody(note.body);
    setConflict(false);
  };

  async function makeTask() {
    const source = (title || body.split("\n").find((l) => l.trim()) || "").trim();
    if (!source) return toast.error("Write something first.");
    const r = parseCapture(source, { dateOrder: prefs?.dateOrder, weekStartsOn: prefs?.weekStartsOn });
    const when = r.ambiguities.length ? null : r.when;
    const { task } = await api<{ task: { id: string } }>("/tasks", {
      body: {
        title: r.title || source,
        notes: body || null,
        dueAt: when?.start.toISOString() ?? null,
        dueHasTime: when?.hasTime ?? false,
        tags: [...new Set([...r.tags, ...note.tags])],
        priority: r.priority,
        // A task from a shared note is shared the same way.
        areaId: note.areaId,
      },
    });
    save.mutate({ id: note.id, body: { taskId: task.id } });
    toast.success("Task created from this note", {
      description: r.ambiguities.length ? "The date was unclear, so it has none. Set it in the task." : r.title,
      action: { label: "Open", onClick: () => openTask(task.id) },
    });
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-line px-3 py-2.5 sm:px-5">
        <IconButton label="Back to notes" size="sm" className="md:hidden" onClick={onBack}>
          <ArrowLeft className="size-4" />
        </IconButton>
        <span className="text-xs text-fg-faint" aria-live="polite">
          {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : ""}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {areas?.length ? (
            <select
              aria-label="Area"
              value={note.areaId ?? ""}
              onChange={(e) => save.mutate({ id: note.id, body: { areaId: e.target.value || null } })}
              title={addedBy ? `${addedBy} added this note, so it stays in a shared area` : undefined}
              className="h-8 max-w-40 truncate rounded-[10px] bg-transparent px-2 text-[13px] text-fg-muted outline-none hover:bg-well focus-visible:bg-well"
            >
              <AreaOptions areas={areas} sharedOnly={Boolean(addedBy)} />
            </select>
          ) : null}
          {note.taskId ? (
            <Button size="sm" variant="ghost" onClick={() => openTask(note.taskId!)}>
              <CheckSquare className="size-3.5" />
              Linked task
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={makeTask}>
              <CheckSquare className="size-3.5" />
              Make it a task
            </Button>
          )}
          <IconButton size="sm" label={note.pinned ? "Unpin" : "Pin to top"} onClick={() => save.mutate({ id: note.id, body: { pinned: !note.pinned } })}>
            {note.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
          </IconButton>
          <IconButton
            size="sm"
            label={note.archived ? "Restore" : "Archive"}
            onClick={() => save.mutate({ id: note.id, body: { archived: !note.archived } }, { onSuccess: () => { toast.success(note.archived ? "Note restored" : "Note archived"); onGone(); } })}
          >
            {note.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
          </IconButton>
          <IconButton
            size="sm"
            label="Delete note"
            onClick={() => {
              if (window.confirm("Delete this note? This can't be undone.")) del.mutate(note.id, { onSuccess: onGone });
            }}
          >
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      </div>
      {conflict ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-line bg-warn/12 px-5 py-3 text-[14px]">
          <span className="min-w-0 flex-1">
            This note was changed {note.areaId ? "by someone in your household, or " : ""}on another device while you were writing.
            <span className="block text-[12.5px] text-fg-muted">Your edits are still here. Keep yours to replace the other version, or switch to theirs.</span>
          </span>
          <Button size="sm" variant="ghost" onClick={useTheirs}>Use theirs</Button>
          <Button size="sm" variant="primary" onClick={() => flush(true)}>Keep mine</Button>
        </div>
      ) : null}
      <div className="scrollbar-quiet flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[68ch] px-6 pt-8 pb-24 sm:px-10">
          <input
            aria-label="Title"
            value={title}
            onChange={(e) => { setTitle(e.target.value); schedule(); }}
            onBlur={() => flush()}
            placeholder="Title"
            className="w-full bg-transparent font-display text-[2.1rem] leading-tight tracking-[-0.02em] outline-none placeholder:text-fg-faint"
          />
          <textarea
            aria-label="Note"
            value={body}
            autoFocus={!note.body && !note.title}
            onChange={(e) => { setBody(e.target.value); schedule(); }}
            onBlur={() => flush()}
            placeholder="Start writing…"
            className="field-sizing-content mt-4 min-h-[50vh] w-full resize-none bg-transparent font-display text-[19px] leading-[1.65] outline-none placeholder:text-fg-faint"
          />
        </div>
      </div>
    </div>
  );
}
