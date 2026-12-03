import type { Area, Note, Reminder, Task, Event as EventRow } from "@lifepilot/db/schema";
import type { Wire } from "./api";

export type TaskDTO = Wire<Omit<Task, "search">> & { subtasks: Wire<Omit<Task, "search">>[] };
export type SubtaskDTO = Wire<Omit<Task, "search">>;
export type NoteDTO = Wire<Omit<Note, "search">>;
export type ReminderDTO = Wire<Reminder>;
export type AreaDTO = Wire<Area>;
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
  type: "task" | "note" | "event" | "reminder";
  id: string;
  title: string;
  snippet: string | null;
  date: string | null;
  status?: string;
  rank: number;
}
