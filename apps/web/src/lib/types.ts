import type { HabitSchedule, HabitStats } from "@lifepilot/core/habits";
import type { DocumentFinding, FindingKind } from "@lifepilot/core/schemas";
import type { Area, Bill, Document as DocumentRow, Goal, GoalEntry, GoalMilestone, Habit, Note, Reminder, Task, Transaction, Event as EventRow } from "@lifepilot/db/schema";
import type { Wire } from "./api";

export type TaskDTO = Wire<Omit<Task, "search">> & { subtasks: Wire<Omit<Task, "search">>[] };
export type SubtaskDTO = Wire<Omit<Task, "search">>;
export type NoteDTO = Wire<Omit<Note, "search">>;
export type ReminderDTO = Wire<Reminder>;
/** `mine` is false for an area another member shares with the user. */
export type AreaDTO = Wire<Area> & { mine: boolean; ownerName: string | null };

export interface HouseholdMemberDTO {
  userId: string;
  name: string;
  email: string;
  role: "owner" | "member";
  joinedAt: string;
}
export interface HouseholdDTO {
  you: string;
  household: {
    id: string;
    name: string;
    role: "owner" | "member";
    members: HouseholdMemberDTO[];
    /** Invitations sent, shown to the owner only. */
    invites: { id: string; email: string; createdAt: string; expiresAt: string }[];
    sharedAreas: number;
    sharedDocuments: number;
  } | null;
  /** Invitations addressed to the user. */
  invitations: { id: string; householdId: string; household: string; invitedBy: string | null; expiresAt: string }[];
}
export type EventDTO = Wire<EventRow> & { remindMinutesBefore?: number | null };
export type OccurrenceDTO = Wire<EventRow> & {
  occurrenceId: string;
  occurrenceStart: string;
  occurrenceEnd: string;
  recurring: boolean;
};

export interface PlanBlockDTO {
  taskId: string;
  title: string;
  start: string;
  end: string;
  part: number;
  parts: number;
  reason: string;
  estimated: boolean;
}
export interface PlanDTO {
  blocks: PlanBlockDTO[];
  unplanned: { taskId: string; title: string; reason: string }[];
  freeMinutes: number;
  plannedMinutes: number;
  openMinutes: number;
  summary: string;
  fixed: number;
}

export interface SearchResultDTO {
  type: "task" | "note" | "event" | "reminder" | "document";
  id: string;
  title: string;
  snippet: string | null;
  date: string | null;
  status?: string;
  rank: number;
}

export type DocumentDTO = Wire<Omit<DocumentRow, "text" | "search" | "findings">> & { findings: (DocumentFinding & { kind: FindingKind })[] };
export type DocumentDetailDTO = DocumentDTO & {
  text: string | null;
  reminders: { id: string; title: string; remindAt: string; status: string }[];
};
export interface ExpiringDocumentDTO {
  id: string;
  title: string;
  category: DocumentRow["category"];
  expiresOn: string;
  daysLeft: number;
}

export type HabitDTO = Wire<Omit<Habit, "schedule">> & {
  schedule: HabitSchedule;
  stats: HabitStats;
  /** Days with a check-in over the last five weeks, oldest first. */
  recent: string[];
};

export type GoalPace = "ahead" | "on_track" | "behind" | "overdue";
export type GoalDTO = Wire<Goal> & {
  measure: { unit: string; start: number; target: number } | null;
  progress: number | null;
  pace: GoalPace | null;
  startedOn: string;
  counts: { milestones: number; milestonesDone: number; tasks: number; tasksDone: number };
};
export type GoalDetailDTO = GoalDTO & {
  milestones: Wire<GoalMilestone>[];
  tasks: { id: string; title: string; status: Task["status"]; dueAt: string | null; completedAt: string | null }[];
  entries: Wire<GoalEntry>[];
  habits: HabitDTO[];
};

export type TransactionDTO = Wire<Transaction>;
export type BillDTO = Wire<Bill>;
export interface MoneySummaryDTO {
  month: string;
  currency: string;
  today: string;
  income: number;
  spent: number;
  previousSpent: number;
  categories: { category: string; spent: number; budget: number | null }[];
  /** The month's budgets added up, and what's been spent in those categories. */
  budget: number;
  budgetedSpent: number;
  /** `budgeted`: the part of the day's spending in categories with a budget. */
  days: { day: string; spent: number; budgeted: number }[];
  others: { currency: string; income: number; spent: number }[];
}

/** First steps taken (see server/services/getting-started.ts). */
export interface GettingStartedDTO {
  task: boolean;
  checklist: boolean;
  document: boolean;
  passkey: boolean;
  email: boolean;
}
