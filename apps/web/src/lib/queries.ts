"use client";

import type { Preferences, TaskInput, TaskPatch, TaskView } from "@lifepilot/core/schemas";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "./api";
import type {
  AreaDTO,
  HouseholdDTO,
  DocumentDTO,
  DocumentDetailDTO,
  ExpiringDocumentDTO,
  EventDTO,
  BillDTO,
  GoalDetailDTO,
  MoneySummaryDTO,
  TransactionDTO,
  GoalDTO,
  HabitDTO,
  NoteDTO,
  OccurrenceDTO,
  PlanDTO,
  ReminderDTO,
  SearchResultDTO,
  SubtaskDTO,
  TaskDTO,
  GettingStartedDTO,
} from "./types";

export const keys = {
  tasks: ["tasks"] as const,
  taskList: (view: TaskView, filters: Record<string, string | number | undefined>) => ["tasks", "list", view, filters] as const,
  task: (id: string) => ["tasks", "one", id] as const,
  events: ["events"] as const,
  eventRange: (from: string, to: string) => ["events", from, to] as const,
  reminders: ["reminders"] as const,
  notes: ["notes"] as const,
  areas: ["areas"] as const,
  household: ["household"] as const,
  status: ["status"] as const,
  preferences: ["preferences"] as const,
  gettingStarted: ["getting-started"] as const,
  push: ["push"] as const,
  plan: ["plan"] as const,
  search: (q: string) => ["search", q] as const,
  documents: ["documents"] as const,
  documentList: (category: string, q: string) => ["documents", "list", category, q] as const,
  document: (id: string) => ["documents", "one", id] as const,
  expiring: ["documents", "expiring"] as const,
  habits: ["habits"] as const,
  habitList: (archived: boolean) => ["habits", archived] as const,
  goals: ["goals"] as const,
  goalList: (status: string) => ["goals", "list", status] as const,
  goal: (id: string) => ["goals", "one", id] as const,
  money: ["money"] as const,
  summary: (month: string) => ["money", "summary", month] as const,
  transactions: (month: string, q: string) => ["money", "transactions", month, q] as const,
  bills: (closed: boolean) => ["money", "bills", closed] as const,
};

const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : "Something went wrong.");

/** Everything time-based can shift when a task changes. */
function invalidateTime(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: keys.tasks });
  qc.invalidateQueries({ queryKey: keys.events });
  qc.invalidateQueries({ queryKey: keys.reminders });
  qc.invalidateQueries({ queryKey: keys.plan });
  qc.invalidateQueries({ queryKey: keys.goals });
  qc.invalidateQueries({ queryKey: keys.gettingStarted });
}

// ── Tasks ────────────────────────────────────────────────────────────────
export function useTasks(view: TaskView, filters: { areaId?: string; tag?: string; q?: string; priority?: number } = {}) {
  const params = new URLSearchParams({ view });
  for (const [k, v] of Object.entries(filters)) if (v !== undefined && v !== "") params.set(k, String(v));
  return useQuery<TaskDTO[]>({
    queryKey: keys.taskList(view, filters),
    queryFn: ({ signal }) => api<{ tasks: TaskDTO[] }>(`/tasks?${params}`, { signal }).then((r) => r.tasks),
    placeholderData: keepPreviousData,
  });
}

export function useTask(id: string | null) {
  return useQuery({
    queryKey: keys.task(id ?? ""),
    queryFn: () => api<{ task: TaskDTO }>(`/tasks/${id}`).then((r) => r.task),
    enabled: Boolean(id),
  });
}

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TaskInput) => api<{ task: TaskDTO }>("/tasks", { body: input }).then((r) => r.task),
    onSuccess: () => invalidateTime(qc),
    onError,
  });
}

type TaskList = TaskDTO[] | undefined;

export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TaskPatch }) =>
      api<{ task: TaskDTO; next: SubtaskDTO | null }>(`/tasks/${id}`, { method: "PATCH", body: patch }),
    // Optimistic: reflect status and title edits immediately in every list.
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: keys.tasks });
      const snapshot = qc.getQueriesData<TaskList>({ queryKey: ["tasks", "list"] });
      const apply = <T extends SubtaskDTO>(t: T): T =>
        t.id === id ? ({ ...t, ...patch, completedAt: patch.status === "completed" ? new Date().toISOString() : t.completedAt } as T) : t;
      for (const [key, list] of snapshot) {
        if (!list) continue;
        qc.setQueryData<TaskList>(
          key,
          list.map((t) => ({ ...apply(t), subtasks: t.subtasks.map(apply) })),
        );
      }
      return { snapshot };
    },
    onError: (e, _v, ctx) => {
      for (const [key, list] of ctx?.snapshot ?? []) qc.setQueryData(key, list);
      onError(e);
    },
    onSuccess: (res) => {
      if (res.next) toast.success(`Next one scheduled`, { description: res.next.title });
    },
    onSettled: () => invalidateTime(qc),
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/tasks/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateTime(qc),
    onError,
  });
}

// ── Events ───────────────────────────────────────────────────────────────
export function useEvents(from: Date, to: Date) {
  const f = from.toISOString();
  const t = to.toISOString();
  return useQuery<OccurrenceDTO[]>({
    queryKey: keys.eventRange(f, t),
    queryFn: ({ signal }) =>
      api<{ events: OccurrenceDTO[] }>(`/events?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`, { signal }).then(
        (r) => r.events,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useEvent(id: string | null) {
  return useQuery({
    queryKey: ["events", "one", id],
    queryFn: () => api<{ event: EventDTO }>(`/events/${id}`).then((r) => r.event),
    enabled: Boolean(id),
  });
}

export function useSaveEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: Record<string, unknown> }) =>
      id
        ? api<{ event: EventDTO }>(`/events/${id}`, { method: "PATCH", body }).then((r) => r.event)
        : api<{ event: EventDTO }>("/events", { body }).then((r) => r.event),
    onSuccess: () => invalidateTime(qc),
    onError,
  });
}

export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/events/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateTime(qc),
    onError,
  });
}

// ── Reminders ────────────────────────────────────────────────────────────
export function useReminders() {
  return useQuery({
    queryKey: keys.reminders,
    queryFn: () => api<{ active: ReminderDTO[]; history: ReminderDTO[] }>("/reminders"),
  });
}

export function useCreateReminder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api<{ reminder: ReminderDTO }>("/reminders", { body }).then((r) => r.reminder),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.reminders }),
    onError,
  });
}

export type ReminderActionInput =
  | { action: "snooze"; minutes: number }
  | { action: "reschedule"; remindAt: string }
  | { action: "dismiss" }
  | { action: "done" };

export function useReminderAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & ReminderActionInput) =>
      api<{ reminder: ReminderDTO }>(`/reminders/${id}`, { body }).then((r) => r.reminder),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.reminders }),
    onError,
  });
}

export function useDeleteReminder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/reminders/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.reminders }),
    onError,
  });
}

// ── Notes ────────────────────────────────────────────────────────────────
export function useNotes(q: string, archived = false) {
  return useQuery<NoteDTO[]>({
    queryKey: [...keys.notes, q, archived],
    queryFn: ({ signal }) =>
      api<{ notes: NoteDTO[] }>(`/notes?q=${encodeURIComponent(q)}${archived ? "&archived=1" : ""}`, { signal }).then((r) => r.notes),
    placeholderData: keepPreviousData,
    // Notes can change elsewhere (a shared note, another device); the open one picks that up.
    refetchInterval: 20_000,
  });
}

export function useSaveNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: Record<string, unknown> }) =>
      id
        ? api<{ note: NoteDTO }>(`/notes/${id}`, { method: "PATCH", body }).then((r) => r.note)
        : api<{ note: NoteDTO }>("/notes", { body }).then((r) => r.note),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.notes });
    },
    // A note changed elsewhere is handled by the editor, which asks which version to keep.
    onError: (e) => (e instanceof ApiError && e.code === "note_changed" ? undefined : onError(e)),
  });
}

export function useDeleteNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/notes/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.notes }),
    onError,
  });
}

// ── Areas, preferences ───────────────────────────────────────────────────
export function useAreas() {
  return useQuery({
    queryKey: keys.areas,
    queryFn: () => api<{ areas: AreaDTO[] }>("/areas").then((r) => r.areas),
    staleTime: 5 * 60_000,
  });
}

export function useSaveArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: { name?: string; color?: string; shared?: boolean } }) =>
      id ? api(`/areas/${id}`, { method: "PATCH", body }) : api("/areas", { body }),
    onSuccess: (_d, { body }) => (body.shared === undefined ? qc.invalidateQueries({ queryKey: keys.areas }) : invalidateShared(qc)),
    onError,
  });
}

// ── Background worker ────────────────────────────────────────────────────
export interface WorkerStatusDTO {
  /** Email can go out (the app sends it itself, or the worker runs). */
  running: boolean;
  /** The Python worker itself is running (document reading needs it). */
  worker: boolean;
  lastSeen: string | null;
  mail: boolean;
  reminders: boolean;
  emailsWaiting: number;
}

export function useWorkerStatus() {
  return useQuery({
    queryKey: keys.status,
    queryFn: () => api<{ worker: WorkerStatusDTO }>("/status").then((r) => r.worker),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

// ── Household ────────────────────────────────────────────────────────────
/** Sharing changes what's visible almost everywhere. */
function invalidateShared(qc: QueryClient) {
  for (const key of [keys.household, keys.areas, keys.tasks, keys.events, keys.notes, keys.money, keys.documents, keys.reminders, keys.plan]) {
    qc.invalidateQueries({ queryKey: key });
  }
}

export function useHousehold() {
  return useQuery({
    queryKey: keys.household,
    queryFn: () => api<HouseholdDTO>("/household"),
    staleTime: 5 * 60_000,
  });
}

/** Any change to the household: `path` is under /household. Every one answers with the household as it now is. */
export function useHouseholdAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path = "", method = "POST", body }: { path?: string; method?: string; body?: unknown }) =>
      api<HouseholdDTO>(`/household${path}`, { method, body }),
    onSuccess: (h) => {
      qc.setQueryData(keys.household, h);
      invalidateShared(qc);
    },
    onError,
  });
}

/**
 * Who added something, by first name, when it wasn't the user. Null for the
 * user's own things (and while the household is loading).
 */
export function useAddedBy() {
  const { data } = useHousehold();
  return (userId: string | undefined) => {
    if (!data || !userId || userId === data.you) return null;
    const m = data.household?.members.find((x) => x.userId === userId);
    return m ? m.name.split(" ")[0] || m.name : "Someone who left";
  };
}

export function useDeleteArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/areas/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.areas });
      qc.invalidateQueries({ queryKey: keys.tasks });
    },
    onError,
  });
}

export function usePreferences() {
  return useQuery({
    queryKey: keys.preferences,
    queryFn: () => api<{ preferences: Preferences }>("/preferences").then((r) => r.preferences),
    staleTime: 10 * 60_000,
  });
}

export function useUpdatePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Preferences>) =>
      api<{ preferences: Preferences }>("/preferences", { method: "PATCH", body: patch }).then((r) => r.preferences),
    onSuccess: (p) => {
      qc.setQueryData(keys.preferences, p);
      qc.invalidateQueries({ queryKey: keys.plan });
    },
    onError,
  });
}

/** First steps taken, for the getting-started list. Read fresh each time Today shows it. */
export type PushSetupDTO = { publicKey: string | null; devices: { id: string; device: string | null; endpoint: string; createdAt: string }[] };

/** Whether this server can send push notifications, and the account's devices that get them. */
export function usePushSetup() {
  return useQuery({ queryKey: keys.push, queryFn: () => api<PushSetupDTO>("/push"), staleTime: 5 * 60_000 });
}

export function useGettingStarted(enabled = true) {
  return useQuery({
    queryKey: keys.gettingStarted,
    queryFn: () => api<{ steps: GettingStartedDTO }>("/getting-started").then((r) => r.steps),
    staleTime: 0,
    enabled,
  });
}

// ── Plan, search ─────────────────────────────────────────────────────────
export function usePlan(enabled: boolean) {
  return useQuery({
    queryKey: keys.plan,
    queryFn: () => api<{ plan: PlanDTO }>("/plan").then((r) => r.plan),
    enabled,
    staleTime: 0,
  });
}

export function useAcceptPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (blocks: { taskId: string; title: string; startsAt: string; endsAt: string }[]) =>
      api<{ created: number }>("/plan", { body: { blocks } }),
    onSuccess: () => invalidateTime(qc),
    onError,
  });
}

export function useSearch(q: string) {
  const term = q.trim();
  return useQuery<SearchResultDTO[]>({
    queryKey: keys.search(term),
    queryFn: ({ signal }) => api<{ results: SearchResultDTO[] }>(`/search?q=${encodeURIComponent(term)}`, { signal }).then((r) => r.results),
    enabled: term.length >= 2,
    placeholderData: keepPreviousData,
  });
}

// ── Documents ────────────────────────────────────────────────────────────
const reading = (d: { status: string }) => d.status === "queued" || d.status === "processing";

export function useDocuments(category: string, q: string) {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (q.trim()) params.set("q", q.trim());
  return useQuery<DocumentDTO[]>({
    queryKey: keys.documentList(category, q.trim()),
    queryFn: ({ signal }) => api<{ documents: DocumentDTO[] }>(`/documents?${params}`, { signal }).then((r) => r.documents),
    placeholderData: keepPreviousData,
    // Check back while the worker is reading something.
    refetchInterval: (query) => (query.state.data?.some(reading) ? 2500 : false),
  });
}

export function useDocument(id: string | null) {
  return useQuery<DocumentDetailDTO>({
    queryKey: keys.document(id ?? ""),
    queryFn: () => api<{ document: DocumentDetailDTO }>(`/documents/${id}`).then((r) => r.document),
    enabled: Boolean(id),
    refetchInterval: (query) => (query.state.data && reading(query.state.data) ? 2500 : false),
  });
}

export function useExpiringDocuments() {
  return useQuery<ExpiringDocumentDTO[]>({
    queryKey: keys.expiring,
    queryFn: () => api<{ documents: ExpiringDocumentDTO[] }>("/documents/expiring").then((r) => r.documents),
  });
}

export function useUpdateDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api<{ document: DocumentDTO }>(`/documents/${id}`, { method: "PATCH", body }).then((r) => r.document),
    onSuccess: (_d, { body }) => {
      qc.invalidateQueries({ queryKey: keys.documents });
      if ("shared" in body) qc.invalidateQueries({ queryKey: keys.household });
    },
    onError,
  });
}

export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/documents/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.documents });
      qc.invalidateQueries({ queryKey: keys.reminders });
    },
    onError,
  });
}

/** Read a document again; `languages` reads it in those instead of the account's. */
export function useRetryDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (arg: string | { id: string; languages?: string[] }) => {
      const { id, languages } = typeof arg === "string" ? { id: arg, languages: undefined } : arg;
      return api(`/documents/${id}/retry`, { method: "POST", body: languages ? { languages } : {} });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.documents }),
    onError,
  });
}

export function useDocumentReminders() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: { date: string; kind: string; daysBefore: number[] } }) =>
      api<{ reminders: unknown[]; skipped: number }>(`/documents/${id}/reminders`, { body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.documents });
      qc.invalidateQueries({ queryKey: keys.reminders });
    },
    onError,
  });
}

export interface OcrLanguageOption {
  code: string;
  name: string;
  /** The date finder knows this language's words. */
  dates: boolean;
  /** Installed where the worker runs; null when no worker has reported yet. */
  installed: boolean | null;
}

export function useOcrLanguages() {
  return useQuery({
    queryKey: ["ocr-languages"],
    queryFn: () => api<{ languages: OcrLanguageOption[]; reportedAt: string | null }>("/documents/languages"),
    staleTime: 5 * 60_000,
  });
}

// ── Habits ───────────────────────────────────────────────────────────────
export function useHabits(archived = false) {
  return useQuery<HabitDTO[]>({
    queryKey: keys.habitList(archived),
    queryFn: ({ signal }) => api<{ habits: HabitDTO[] }>(`/habits${archived ? "?archived=1" : ""}`, { signal }).then((r) => r.habits),
  });
}

/** Habits feed goals and reminders, so both refresh when one changes. */
function invalidateHabits(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: keys.habits });
  qc.invalidateQueries({ queryKey: keys.gettingStarted });
  qc.invalidateQueries({ queryKey: keys.goals });
  qc.invalidateQueries({ queryKey: keys.reminders });
}

export function useSaveHabit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: Record<string, unknown> }) =>
      api<{ habit: HabitDTO }>(id ? `/habits/${id}` : "/habits", { method: id ? "PATCH" : "POST", body }).then((r) => r.habit),
    onSuccess: () => invalidateHabits(qc),
    onError,
  });
}

export function useDeleteHabit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/habits/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateHabits(qc),
    onError,
  });
}

/** Ticks a day on or off. The tick shows at once; the server's numbers follow. */
export function useCheckIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, day, done }: { id: string; day: string; done: boolean }) =>
      api<{ habit: HabitDTO }>(`/habits/${id}/checkins`, { method: done ? "POST" : "DELETE", body: { day } }).then((r) => r.habit),
    onMutate: async ({ id, day, done }) => {
      await qc.cancelQueries({ queryKey: keys.habitList(false) });
      const prev = qc.getQueryData<HabitDTO[]>(keys.habitList(false));
      qc.setQueryData<HabitDTO[]>(keys.habitList(false), (list) =>
        list?.map((h) =>
          h.id !== id
            ? h
            : { ...h, recent: done ? [...new Set([...h.recent, day])].sort() : h.recent.filter((d) => d !== day) },
        ),
      );
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.habitList(false), ctx.prev);
      onError(e);
    },
    onSettled: () => invalidateHabits(qc),
  });
}

// ── Goals ────────────────────────────────────────────────────────────────
export function useGoals(status: "active" | "done" | "dropped" | "all" = "active") {
  return useQuery<GoalDTO[]>({
    queryKey: keys.goalList(status),
    queryFn: ({ signal }) => api<{ goals: GoalDTO[] }>(`/goals?status=${status}`, { signal }).then((r) => r.goals),
  });
}

export function useGoal(id: string | null) {
  return useQuery<GoalDetailDTO>({
    queryKey: keys.goal(id ?? ""),
    queryFn: ({ signal }) => api<{ goal: GoalDetailDTO }>(`/goals/${id}`, { signal }).then((r) => r.goal),
    enabled: Boolean(id),
  });
}

function invalidateGoals(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: keys.goals });
  qc.invalidateQueries({ queryKey: keys.habits });
  qc.invalidateQueries({ queryKey: keys.tasks });
}

export function useSaveGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: Record<string, unknown> }) =>
      api<{ goal: GoalDetailDTO }>(id ? `/goals/${id}` : "/goals", { method: id ? "PATCH" : "POST", body }).then((r) => r.goal),
    onSuccess: (g) => {
      qc.setQueryData(keys.goal(g.id), g);
      invalidateGoals(qc);
    },
    onError,
  });
}

export function useDeleteGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/goals/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateGoals(qc),
    onError,
  });
}

/** Milestones and measurements: any call under /goals/:id that answers with the goal. */
export function useGoalPart(goalId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: "POST" | "PATCH" | "DELETE"; body?: unknown }) =>
      api<{ goal: GoalDetailDTO }>(`/goals/${goalId}/${path}`, { method, body }).then((r) => r.goal),
    onSuccess: (g) => {
      qc.setQueryData(keys.goal(g.id), g);
      qc.invalidateQueries({ queryKey: ["goals", "list"] });
    },
    onError,
  });
}

// ── Money ────────────────────────────────────────────────────────────────
/** Any money change can move the totals, the lists and the bill reminders. */
function invalidateMoney(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: keys.money });
  qc.invalidateQueries({ queryKey: keys.reminders });
}

export function useMoneySummary(month: string) {
  return useQuery<MoneySummaryDTO>({
    queryKey: keys.summary(month),
    queryFn: ({ signal }) => api<{ summary: MoneySummaryDTO }>(`/money/summary?month=${month}`, { signal }).then((r) => r.summary),
    placeholderData: keepPreviousData,
  });
}

export function useTransactions(month: string, q = "") {
  const params = new URLSearchParams({ month });
  if (q.trim()) params.set("q", q.trim());
  return useQuery<TransactionDTO[]>({
    queryKey: keys.transactions(month, q.trim()),
    queryFn: ({ signal }) => api<{ transactions: TransactionDTO[] }>(`/money/transactions?${params}`, { signal }).then((r) => r.transactions),
    placeholderData: keepPreviousData,
  });
}

export function useSaveTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: Record<string, unknown> }) =>
      api<{ transaction: TransactionDTO }>(id ? `/money/transactions/${id}` : "/money/transactions", { method: id ? "PATCH" : "POST", body }).then((r) => r.transaction),
    onSuccess: () => invalidateMoney(qc),
    onError,
  });
}

export function useDeleteTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/money/transactions/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateMoney(qc),
    onError,
  });
}

export function useSetBudget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { category: string; amount: number | null }) => api("/money/budgets", { method: "PUT", body }),
    onSuccess: () => invalidateMoney(qc),
    onError,
  });
}

export function useBills(closed = false) {
  return useQuery<BillDTO[]>({
    queryKey: keys.bills(closed),
    queryFn: ({ signal }) => api<{ bills: BillDTO[] }>(`/money/bills${closed ? "?closed=1" : ""}`, { signal }).then((r) => r.bills),
  });
}

export function useSaveBill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: Record<string, unknown> }) =>
      api<{ bill: BillDTO }>(id ? `/money/bills/${id}` : "/money/bills", { method: id ? "PATCH" : "POST", body }).then((r) => r.bill),
    onSuccess: () => invalidateMoney(qc),
    onError,
  });
}

export function useDeleteBill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/money/bills/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateMoney(qc),
    onError,
  });
}

export function usePayBill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, amount, paidOn }: { id: string; amount?: number; paidOn?: string }) =>
      api<{ bill: BillDTO; transaction: TransactionDTO }>(`/money/bills/${id}/pay`, { body: { amount, paidOn } }),
    onSuccess: () => invalidateMoney(qc),
    onError,
  });
}
