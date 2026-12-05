import { currencyCode } from "./money";
import { patchOf } from "./patch";
import { z } from "zod";

/**
 * Domain schemas shared by the web app, the API and (later) the mobile app.
 * Dates travel as ISO-8601 strings over the wire.
 */

export const TASK_STATUSES = [
  "inbox",
  "next",
  "scheduled",
  "in_progress",
  "waiting",
  "completed",
  "archived",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  inbox: "Inbox",
  next: "Next",
  scheduled: "Scheduled",
  in_progress: "In progress",
  waiting: "Waiting",
  completed: "Completed",
  archived: "Archived",
};

/** Saved views over tasks. Unlike statuses, a task can appear in several. */
export const TASK_VIEWS = ["today", "upcoming", "inbox", "all", "someday", "overdue", "completed"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];
export const TASK_VIEW_LABEL: Record<TaskView, string> = {
  today: "Today",
  upcoming: "Upcoming",
  inbox: "Inbox",
  all: "All tasks",
  someday: "Someday",
  overdue: "Overdue",
  completed: "Completed",
};

/** 0 = none, 1 = low, 2 = medium, 3 = high */
export const PRIORITIES = [0, 1, 2, 3] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = {
  0: "No priority",
  1: "Low",
  2: "Medium",
  3: "High",
};

const isoDate = z.iso.datetime({ offset: true });
const optionalIso = isoDate.nullish();
const rrule = z
  .string()
  .max(200)
  .regex(/^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;[A-Z]+=[A-Z0-9,+-]+)*$/, "Invalid recurrence rule")
  .nullish();
const tags = z.array(z.string().trim().min(1).max(40)).max(20);

// ── Areas (life categories) ─────────────────────────────────────────────
export const areaInput = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#3D6BFF"),
});
export type AreaInput = z.infer<typeof areaInput>;
export const areaPatch = patchOf(areaInput).extend({
  /** Share the area with your household, or stop sharing it. */
  shared: z.boolean().optional(),
});
export type AreaPatch = z.input<typeof areaPatch>;

// ── Households ──────────────────────────────────────────────────────────
export const householdNameInput = z.object({ name: z.string().trim().min(1, "Give the household a name").max(60) });
/** Leaving: take what you added to shared areas with you, or leave it for the household. */
export const householdLeaveInput = z.object({ items: z.enum(["take", "leave"]).default("take") });
export const householdInviteInput = z.object({ email: z.string().trim().max(254).pipe(z.email("Enter an email address")) });

// ── Tasks ───────────────────────────────────────────────────────────────
export const taskInput = z.object({
  title: z.string().trim().min(1, "Give the task a title").max(300),
  notes: z.string().max(20_000).nullish(),
  status: z.enum(TASK_STATUSES).default("inbox"),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).default(0),
  dueAt: optionalIso,
  dueHasTime: z.boolean().default(false),
  startAt: optionalIso,
  estimateMinutes: z.number().int().min(5).max(24 * 60).nullish(),
  areaId: z.uuid().nullish(),
  parentId: z.uuid().nullish(),
  /** The goal this task moves forward. */
  goalId: z.uuid().nullish(),
  tags: tags.default([]),
  recurrence: rrule,
});
export type TaskInput = z.input<typeof taskInput>;

export const taskPatch = patchOf(taskInput).extend({
  /** Set when the user pushes a task to a later date: increments postpone count. */
  postponed: z.boolean().optional(),
});
export type TaskPatch = z.input<typeof taskPatch>;

export const taskQuery = z.object({
  view: z.enum(TASK_VIEWS).default("all"),
  status: z.enum(TASK_STATUSES).optional(),
  areaId: z.uuid().optional(),
  priority: z.coerce.number().int().min(0).max(3).optional(),
  tag: z.string().optional(),
  q: z.string().max(200).optional(),
  /** Client's UTC offset-aware "now"; used for today/overdue boundaries. */
  tz: z.string().max(64).optional(),
});
export type TaskQuery = z.infer<typeof taskQuery>;

// ── Events ──────────────────────────────────────────────────────────────
export const EVENT_KINDS = ["event", "focus"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

const eventBase = z.object({
    title: z.string().trim().min(1, "Give the event a title").max(300),
    description: z.string().max(20_000).nullish(),
    location: z.string().max(300).nullish(),
    startsAt: isoDate,
    endsAt: isoDate,
    allDay: z.boolean().default(false),
    kind: z.enum(EVENT_KINDS).default("event"),
    taskId: z.uuid().nullish(),
    areaId: z.uuid().nullish(),
    participants: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
    prepNotes: z.string().max(5_000).nullish(),
    recurrence: rrule,
    /** Minutes before start to remind; creates an event-relative reminder. */
    remindMinutesBefore: z.number().int().min(0).max(60 * 24 * 14).nullish(),
});
export const eventInput = eventBase.refine((e) => new Date(e.endsAt) >= new Date(e.startsAt), {
    message: "The event has to end after it starts",
    path: ["endsAt"],
  });
export type EventInput = z.input<typeof eventInput>;
export const eventPatch = patchOf(eventBase);
export type EventPatch = z.input<typeof eventPatch>;

export const rangeQuery = z.object({
  from: isoDate,
  to: isoDate,
});

// ── Reminders ───────────────────────────────────────────────────────────
export const REMINDER_STATUSES = ["pending", "fired", "dismissed", "done"] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export const REMINDER_CATEGORIES = [
  "general",
  "appointment",
  "deadline",
  "bill",
  "renewal",
  "birthday",
  "goal",
] as const;
export type ReminderCategory = (typeof REMINDER_CATEGORIES)[number];

export const reminderInput = z.object({
  title: z.string().trim().min(1, "Say what to remind you about").max(300),
  notes: z.string().max(5_000).nullish(),
  remindAt: isoDate,
  category: z.enum(REMINDER_CATEGORIES).default("general"),
  recurrence: rrule,
  taskId: z.uuid().nullish(),
  eventId: z.uuid().nullish(),
  documentId: z.uuid().nullish(),
});
export type ReminderInput = z.input<typeof reminderInput>;

export const reminderAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("snooze"), minutes: z.number().int().min(1).max(60 * 24 * 7) }),
  z.object({ action: z.literal("reschedule"), remindAt: isoDate }),
  z.object({ action: z.literal("dismiss") }),
  z.object({ action: z.literal("done") }),
]);
export type ReminderAction = z.infer<typeof reminderAction>;

// ── Notes ───────────────────────────────────────────────────────────────
export const noteInput = z.object({
  title: z.string().trim().max(300).default(""),
  body: z.string().max(100_000).default(""),
  pinned: z.boolean().default(false),
  archived: z.boolean().default(false),
  tags: tags.default([]),
  taskId: z.uuid().nullish(),
  areaId: z.uuid().nullish(),
});
export type NoteInput = z.input<typeof noteInput>;
export const notePatch = patchOf(noteInput).extend({
  /**
   * The version of the note the edit was made on (its updatedAt). If the
   * note has changed since, say someone in the household edited it, the
   * save is refused rather than overwriting their words. Leave it out to
   * save regardless.
   */
  baseUpdatedAt: z.iso.datetime({ offset: true }).optional(),
});

// ── Documents ───────────────────────────────────────────────────────────
/**
 * Languages documents can be read in: Tesseract's code and the name shown.
 * `dates`: the date finder also knows this language's words ("expires",
 * "date d'expiration", …); in the others it still finds dates written in
 * numbers or with English month names, and the text is still searchable.
 */
export const OCR_LANGUAGES = [
  { code: "eng", name: "English", dates: true },
  { code: "fra", name: "French", dates: true },
  { code: "spa", name: "Spanish", dates: true },
  { code: "por", name: "Portuguese", dates: true },
  { code: "deu", name: "German", dates: true },
  { code: "ita", name: "Italian", dates: false },
  { code: "nld", name: "Dutch", dates: false },
  { code: "swa", name: "Swahili", dates: false },
  { code: "yor", name: "Yoruba", dates: false },
  { code: "ara", name: "Arabic", dates: false },
  { code: "hin", name: "Hindi", dates: false },
  { code: "chi_sim", name: "Chinese (Simplified)", dates: false },
  { code: "rus", name: "Russian", dates: false },
  { code: "tur", name: "Turkish", dates: false },
] as const;
export type OcrLanguage = (typeof OCR_LANGUAGES)[number]["code"];
const OCR_CODES = OCR_LANGUAGES.map((l) => l.code) as [OcrLanguage, ...OcrLanguage[]];
/** Reading in more than three languages at once makes Tesseract slower and less accurate. */
export const MAX_DOCUMENT_LANGUAGES = 3;
export const documentLanguages = z.array(z.enum(OCR_CODES)).min(1).max(MAX_DOCUMENT_LANGUAGES);

/** "Read again", optionally in other languages than the account's. */
export const documentReread = z.object({ languages: documentLanguages.optional() });

export const DOCUMENT_CATEGORIES = ["identity", "finance", "home", "health", "education", "work", "vehicle", "other"] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  identity: "Identity",
  finance: "Money & bills",
  home: "Home",
  health: "Health",
  education: "Education",
  work: "Work",
  vehicle: "Vehicle",
  other: "Other",
};

export const DOCUMENT_STATUSES = ["queued", "processing", "ready", "failed"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** Dates the reader can find in a document, by what the document calls them. */
export const FINDING_KINDS = ["expiry", "renewal", "due", "issue", "start", "date"] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];
export const FINDING_LABEL: Record<FindingKind, string> = {
  expiry: "Expires",
  renewal: "Renews or ends",
  due: "Due",
  issue: "Issued",
  start: "Starts",
  date: "Mentioned",
};
export interface DocumentFinding {
  kind: FindingKind;
  /** Calendar date, YYYY-MM-DD. */
  date: string;
  /** The words around the date, as written in the document. */
  context: string;
}

export const DOCUMENT_TYPES = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG image",
  "image/png": "PNG image",
  "image/webp": "WebP image",
  "text/plain": "Text file",
} as const;
export type DocumentMime = keyof typeof DOCUMENT_TYPES;
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const documentPatch = z.object({
  title: z.string().trim().min(1, "Give the document a name").max(200),
  category: z.enum(DOCUMENT_CATEGORIES),
  notes: z.string().max(10_000).nullable(),
  tags: tags,
  expiresOn: calendarDate.nullable(),
  /** Share it, read-only, with your household. */
  shared: z.boolean(),
}).partial();
export type DocumentPatch = z.input<typeof documentPatch>;

export const documentQuery = z.object({
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  q: z.string().trim().max(200).optional(),
});

/** Reminders ahead of a date in a document: one per lead time, at 9:00 local time. */
export const documentRemindersInput = z.object({
  date: calendarDate,
  kind: z.enum(FINDING_KINDS).default("expiry"),
  daysBefore: z.array(z.number().int().min(0).max(365)).min(1).max(4),
});
export type DocumentRemindersInput = z.input<typeof documentRemindersInput>;

// ── Preferences ─────────────────────────────────────────────────────────
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const SKY_MODES = ["live", "day", "night"] as const;
export type SkyMode = (typeof SKY_MODES)[number];

export const REMINDER_SOUNDS = ["chime", "bell", "beep", "none"] as const;
export type ReminderSound = (typeof REMINDER_SOUNDS)[number];

export const preferencesInput = z.object({
  timezone: z.string().max(64),
  dayStart: hhmm,
  dayEnd: hhmm,
  focusBlockMinutes: z.number().int().min(15).max(180),
  breakMinutes: z.number().int().min(0).max(60),
  /** Fraction of free time the planner may fill (0.5–0.9). The rest stays open. */
  planLoad: z.number().min(0.5).max(0.9),
  dateOrder: z.enum(["DMY", "MDY"]),
  skyMode: z.enum(SKY_MODES),
  quietStart: hhmm.nullish(),
  quietEnd: hhmm.nullish(),
  browserNotifications: z.boolean(),
  /** Played when a reminder comes due while LifePilot is open (not during quiet hours). */
  reminderSound: z.enum(REMINDER_SOUNDS),
  /** Email reminders that fire while LifePilot isn't open (only to a confirmed address). */
  emailReminders: z.boolean(),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]),
  /**
   * Where sunrise and sunset are worked out for, rounded to about a kilometre.
   * Null: estimated from the time zone.
   */
  location: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).nullable(),
  /** Languages the account's documents are usually in, for OCR. */
  documentLanguages,
  /** The account's currency (ISO 4217). Null until the app has guessed it from the browser's region. */
  currency: currencyCode.nullable(),
  /** The welcome tour was finished or skipped. Settings can start it again. */
  tourSeen: z.boolean(),
  /** The getting-started list on Today was put away. */
  hideGettingStarted: z.boolean(),
});
export type Preferences = z.infer<typeof preferencesInput>;
export const preferencesPatch = preferencesInput.partial();

export const DEFAULT_PREFERENCES: Preferences = {
  timezone: "Africa/Accra",
  dayStart: "07:00",
  dayEnd: "22:00",
  focusBlockMinutes: 90,
  breakMinutes: 10,
  planLoad: 0.75,
  dateOrder: "DMY",
  skyMode: "live",
  quietStart: "22:30",
  quietEnd: "06:30",
  browserNotifications: false,
  reminderSound: "chime",
  emailReminders: true,
  weekStartsOn: 1,
  location: null,
  documentLanguages: ["eng"],
  currency: null,
  tourSeen: false,
  hideGettingStarted: false,
};

// ── Plan acceptance ─────────────────────────────────────────────────────
export const planAccept = z.object({
  blocks: z
    .array(
      z.object({
        taskId: z.uuid(),
        title: z.string().min(1).max(300),
        startsAt: isoDate,
        endsAt: isoDate,
      }),
    )
    .min(1)
    .max(40),
});
export type PlanAccept = z.infer<typeof planAccept>;
