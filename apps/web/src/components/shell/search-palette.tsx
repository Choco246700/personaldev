"use client";

import { Command } from "cmdk";
import { format } from "date-fns";
import { Bell, CalendarDays, CheckCircle2, Circle, FileText, NotebookPen, Plus, Search, Settings, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import { useEffect, useState } from "react";
import { Kbd } from "@/components/ui/misc";
import { useSearch } from "@/lib/queries";
import type { SearchResultDTO } from "@/lib/types";
import { useUI } from "./ui-context";

const NAV = [
  { label: "Today", href: "/today", icon: Sun },
  { label: "Tasks", href: "/tasks", icon: CheckCircle2 },
  { label: "Calendar", href: "/calendar", icon: CalendarDays },
  { label: "Reminders", href: "/reminders", icon: Bell },
  { label: "Notes", href: "/notes", icon: NotebookPen },
  { label: "Documents", href: "/documents", icon: FileText },
  { label: "Settings", href: "/settings", icon: Settings },
] as const;

const TYPE_LABEL: Record<SearchResultDTO["type"], string> = {
  task: "Tasks",
  note: "Notes",
  event: "Events",
  reminder: "Reminders",
  document: "Documents",
};

/** Renders a snippet where only <mark> is allowed through. */
function Snippet({ html }: { html: string }) {
  const parts = html.split(/(<mark>.*?<\/mark>)/g);
  return (
    <span className="line-clamp-1 text-[13px] text-fg-faint">
      {parts.map((p, i) =>
        p.startsWith("<mark>") ? (
          <mark key={i} className="rounded bg-[color-mix(in_oklab,var(--accent)_22%,transparent)] px-0.5 text-fg">
            {p.slice(6, -7)}
          </mark>
        ) : (
          <span key={i}>{p.replace(/<[^>]*>/g, "")}</span>
        ),
      )}
    </span>
  );
}

export function SearchPalette() {
  const { searchOpen, setSearchOpen, openTask, openCapture } = useUI();
  const router = useRouter();
  const [q, setQ] = useState("");
  const { data: results, isFetching } = useSearch(q);

  useEffect(() => {
    if (!searchOpen) setQ("");
  }, [searchOpen]);

  const go = (fn: () => void) => {
    setSearchOpen(false);
    fn();
  };

  const open = (r: SearchResultDTO) =>
    go(() => {
      if (r.type === "task") openTask(r.id);
      else if (r.type === "note") router.push(`/notes?id=${r.id}`);
      else if (r.type === "document") router.push(`/documents?id=${r.id}`);
      else if (r.type === "event") router.push(`/calendar?date=${r.date?.slice(0, 10) ?? ""}&view=day`);
      else router.push("/reminders");
    });

  const grouped = (results ?? []).reduce<Record<string, SearchResultDTO[]>>((acc, r) => {
    (acc[r.type] ??= []).push(r);
    return acc;
  }, {});

  return (
    <D.Root open={searchOpen} onOpenChange={setSearchOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[rgb(8_12_32/0.28)] backdrop-blur-[3px]" />
        <D.Content
          aria-describedby={undefined}
          className="veil fixed top-[12vh] left-1/2 z-50 w-[min(640px,calc(100vw-20px))] -translate-x-1/2 overflow-hidden outline-none data-[state=open]:animate-[rise_.24s_var(--ease-glide)]"
        >
          <D.Title className="sr-only">Search</D.Title>
          <Command shouldFilter={false} loop className="flex max-h-[min(560px,70vh)] flex-col">
            <div className="flex items-center gap-3 border-b border-line px-5">
              <Search className="size-4.5 shrink-0 text-fg-faint" />
              <Command.Input
                value={q}
                onValueChange={setQ}
                placeholder="Search tasks, notes, events, reminders and documents"
                className="h-14 flex-1 bg-transparent text-[17px] outline-none placeholder:text-fg-faint"
              />
              {isFetching ? <span className="size-1.5 animate-pulse rounded-full bg-accent" aria-label="Searching" /> : <Kbd>esc</Kbd>}
            </div>
            <Command.List className="scrollbar-quiet overflow-y-auto p-2 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-3 **:[[cmdk-group-heading]]:pb-1.5 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:text-fg-faint">
              {q.trim().length >= 2 && results && results.length === 0 && !isFetching ? (
                <Command.Empty className="px-3 py-8 text-center text-sm text-fg-muted">
                  Nothing matches “{q.trim()}”. Try fewer words, or capture it as something new.
                </Command.Empty>
              ) : null}

              {q.trim() ? (
                <Command.Group heading="Create">
                  <Item onSelect={() => go(() => openCapture(q))} icon={<Plus />}>
                    Capture “{q.trim()}”
                  </Item>
                </Command.Group>
              ) : null}

              {Object.entries(grouped).map(([type, items]) => (
                <Command.Group key={type} heading={TYPE_LABEL[type as SearchResultDTO["type"]]}>
                  {items.map((r) => (
                    <Item
                      key={r.id}
                      value={`${r.type}-${r.id}`}
                      onSelect={() => open(r)}
                      icon={
                        r.type === "task" ? (
                          r.status === "completed" ? <CheckCircle2 /> : <Circle />
                        ) : r.type === "note" ? (
                          <NotebookPen />
                        ) : r.type === "event" ? (
                          <CalendarDays />
                        ) : r.type === "document" ? (
                          <FileText />
                        ) : (
                          <Bell />
                        )
                      }
                      meta={r.date ? format(new Date(r.date), "d MMM") : undefined}
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className={r.status === "completed" ? "truncate text-fg-muted line-through" : "truncate"}>{r.title}</span>
                        {r.snippet ? <Snippet html={r.snippet} /> : null}
                      </span>
                    </Item>
                  ))}
                </Command.Group>
              ))}

              {!q.trim() ? (
                <Command.Group heading="Go to">
                  {NAV.map((n) => (
                    <Item key={n.href} onSelect={() => go(() => router.push(n.href))} icon={<n.icon />}>
                      {n.label}
                    </Item>
                  ))}
                </Command.Group>
              ) : null}
            </Command.List>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function Item({
  children,
  onSelect,
  icon,
  meta,
  value,
}: {
  children: React.ReactNode;
  onSelect: () => void;
  icon: React.ReactNode;
  meta?: string;
  value?: string;
}) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex min-h-11 cursor-default items-center gap-3 rounded-[12px] px-3 py-2 text-[15px] data-[selected=true]:bg-well"
    >
      <span className="text-fg-faint [&>svg]:size-4">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {meta ? <span className="text-xs text-fg-faint tabular">{meta}</span> : null}
    </Command.Item>
  );
}
