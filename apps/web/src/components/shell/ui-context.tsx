"use client";

import { createContext, useContext, useMemo, useState } from "react";

export interface EventDraft {
  id?: string;
  startsAt?: Date;
  endsAt?: Date;
  title?: string;
  taskId?: string;
}

interface UIState {
  taskId: string | null;
  openTask: (id: string | null) => void;
  eventDraft: EventDraft | null;
  openEvent: (d: EventDraft | null) => void;
  capture: { open: boolean; text: string };
  openCapture: (text?: string) => void;
  closeCapture: () => void;
  searchOpen: boolean;
  setSearchOpen: (v: boolean) => void;
  /** The welcome tour. */
  tourOpen: boolean;
  setTourOpen: (v: boolean) => void;
  /** Shortcuts and capture tips. */
  helpOpen: boolean;
  setHelpOpen: (v: boolean) => void;
}

const Ctx = createContext<UIState | null>(null);

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [taskId, openTask] = useState<string | null>(null);
  const [eventDraft, openEvent] = useState<EventDraft | null>(null);
  const [capture, setCapture] = useState({ open: false, text: "" });
  const [searchOpen, setSearchOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const value = useMemo<UIState>(
    () => ({
      taskId,
      openTask,
      eventDraft,
      openEvent,
      capture,
      openCapture: (text = "") => setCapture({ open: true, text }),
      closeCapture: () => setCapture((c) => ({ ...c, open: false })),
      searchOpen,
      setSearchOpen,
      tourOpen,
      setTourOpen,
      helpOpen,
      setHelpOpen,
    }),
    [taskId, eventDraft, capture, searchOpen, tourOpen, helpOpen],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useUI() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useUI must be used inside <UIProvider>");
  return v;
}
