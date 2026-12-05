import { relations, sql, type SQL } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const ts = (name?: string) =>
  name ? timestamp(name, { withTimezone: true, mode: "date" }) : timestamp({ withTimezone: true, mode: "date" });

const timestamps = {
  createdAt: ts().notNull().defaultNow(),
  updatedAt: ts()
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ════════════════════════════════════════════════════════════════════════
// Auth (Better Auth core + passkey plugin)
// ════════════════════════════════════════════════════════════════════════

export const user = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  ...timestamps,
});

export const session = pgTable(
  "session",
  {
    id: text().primaryKey(),
    expiresAt: ts().notNull(),
    token: text().notNull().unique(),
    ipAddress: text(),
    userAgent: text(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: ts(),
    refreshTokenExpiresAt: ts(),
    scope: text(),
    password: text(),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: ts().notNull(),
    ...timestamps,
  },
  (t) => [index().on(t.identifier)],
);

export const passkey = pgTable(
  "passkey",
  {
    id: text().primaryKey(),
    name: text(),
    publicKey: text().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer().notNull(),
    deviceType: text().notNull(),
    backedUp: boolean().notNull(),
    transports: text(),
    aaguid: text(),
    createdAt: ts().defaultNow(),
  },
  (t) => [index().on(t.userId), index().on(t.credentialID)],
);

// ════════════════════════════════════════════════════════════════════════
// Life management
// ════════════════════════════════════════════════════════════════════════

const owner = () =>
  text()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const taskStatus = pgEnum("task_status", [
  "inbox",
  "next",
  "scheduled",
  "in_progress",
  "waiting",
  "completed",
  "archived",
]);

// ── Households (family sharing) ─────────────────────────────────────────
/**
 * A few people who share some of their life admin. A person belongs to at
 * most one household. What's shared: areas a member chooses to share (their
 * tasks, events, notes and bills, which every member can edit) and single
 * documents (read-only). Everything else stays private.
 */
export const households = pgTable("households", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  ...timestamps,
});

export const householdRole = pgEnum("household_role", ["owner", "member"]);

export const householdMembers = pgTable(
  "household_members",
  {
    householdId: uuid()
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    /** Unique: one household per person. */
    userId: text()
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: "cascade" }),
    role: householdRole().notNull().default("member"),
    joinedAt: ts().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.userId] })],
);

/**
 * An invitation to join, addressed to an email. It's accepted from inside
 * the app by the account with that (confirmed) address, so the invite needs
 * no secret link.
 */
export const householdInvites = pgTable(
  "household_invites",
  {
    id: uuid().primaryKey().defaultRandom(),
    householdId: uuid()
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    /** Lower-cased. */
    email: text().notNull(),
    invitedBy: text().references(() => user.id, { onDelete: "set null" }),
    expiresAt: ts().notNull(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.householdId, t.email), index().on(t.email)],
);

export const areas = pgTable(
  "areas",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    name: text().notNull(),
    color: text().notNull().default("#3D6BFF"),
    sortOrder: integer().notNull().default(0),
    /** Set when the owner shares the area with their household. */
    householdId: uuid().references(() => households.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index().on(t.userId), index().on(t.householdId)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    title: text().notNull(),
    notes: text(),
    status: taskStatus().notNull().default("inbox"),
    priority: smallint().notNull().default(0),
    dueAt: ts(),
    dueHasTime: boolean().notNull().default(false),
    startAt: ts(),
    estimateMinutes: integer(),
    areaId: uuid().references(() => areas.id, { onDelete: "set null" }),
    parentId: uuid().references((): any => tasks.id, { onDelete: "cascade" }),
    /** The goal this task moves forward. */
    goalId: uuid().references((): any => goals.id, { onDelete: "set null" }),
    tags: text().array().notNull().default(sql`'{}'::text[]`),
    recurrence: text(),
    postponeCount: integer().notNull().default(0),
    sortOrder: real().notNull().default(0),
    completedAt: ts(),
    search: tsvector().generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('simple', coalesce(${tasks.title}, '')), 'A') || setweight(to_tsvector('simple', coalesce(${tasks.notes}, '')), 'B')`,
    ),
    ...timestamps,
  },
  (t) => [
    index().on(t.userId, t.status),
    index().on(t.userId, t.dueAt),
    index().on(t.areaId),
    index().on(t.parentId),
    index("tasks_search_idx").using("gin", t.search),
  ],
);

export const eventKind = pgEnum("event_kind", ["event", "focus"]);

export const events = pgTable(
  "events",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    title: text().notNull(),
    description: text(),
    location: text(),
    startsAt: ts().notNull(),
    endsAt: ts().notNull(),
    allDay: boolean().notNull().default(false),
    kind: eventKind().notNull().default("event"),
    taskId: uuid().references(() => tasks.id, { onDelete: "set null" }),
    areaId: uuid().references(() => areas.id, { onDelete: "set null" }),
    participants: text().array().notNull().default(sql`'{}'::text[]`),
    prepNotes: text(),
    recurrence: text(),
    ...timestamps,
  },
  (t) => [index().on(t.userId, t.startsAt), index().on(t.taskId), index().on(t.areaId)],
);

export const reminderStatus = pgEnum("reminder_status", ["pending", "fired", "dismissed", "done"]);
export const reminderCategory = pgEnum("reminder_category", [
  "general",
  "appointment",
  "deadline",
  "bill",
  "renewal",
  "birthday",
  "goal",
]);

export const reminders = pgTable(
  "reminders",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    title: text().notNull(),
    notes: text(),
    remindAt: ts().notNull(),
    category: reminderCategory().notNull().default("general"),
    status: reminderStatus().notNull().default("pending"),
    recurrence: text(),
    /** For event-relative reminders: minutes before the event starts. */
    offsetMinutes: integer(),
    taskId: uuid().references(() => tasks.id, { onDelete: "cascade" }),
    eventId: uuid().references(() => events.id, { onDelete: "cascade" }),
    documentId: uuid().references((): any => documents.id, { onDelete: "cascade" }),
    /** A habit's nudge: skipped on days the habit is already done. */
    habitId: uuid().references((): any => habits.id, { onDelete: "cascade" }),
    /** A bill's due-date reminder: replaced when the bill is paid. */
    billId: uuid().references((): any => bills.id, { onDelete: "cascade" }),
    firedAt: ts(),
    snoozeCount: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index().on(t.userId, t.status, t.remindAt), index().on(t.taskId), index().on(t.eventId), index().on(t.documentId), index().on(t.habitId), index().on(t.billId)],
);

export const notes = pgTable(
  "notes",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    title: text().notNull().default(""),
    body: text().notNull().default(""),
    pinned: boolean().notNull().default(false),
    archived: boolean().notNull().default(false),
    tags: text().array().notNull().default(sql`'{}'::text[]`),
    taskId: uuid().references(() => tasks.id, { onDelete: "set null" }),
    areaId: uuid().references(() => areas.id, { onDelete: "set null" }),
    search: tsvector().generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('simple', coalesce(${notes.title}, '')), 'A') || setweight(to_tsvector('simple', coalesce(${notes.body}, '')), 'B')`,
    ),
    ...timestamps,
  },
  (t) => [index().on(t.userId, t.archived, t.pinned), index().on(t.areaId), index("notes_search_idx").using("gin", t.search)],
);

export const documentCategory = pgEnum("document_category", [
  "identity",
  "finance",
  "home",
  "health",
  "education",
  "work",
  "vehicle",
  "other",
]);
export const documentStatus = pgEnum("document_status", ["queued", "processing", "ready", "failed"]);

/**
 * Uploaded files. The file itself is encrypted in storage (see the web app's
 * storage module); this row holds what the reader found in it. Rows in
 * `queued` are picked up by the document worker.
 */
export const documents = pgTable(
  "documents",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    title: text().notNull(),
    category: documentCategory().notNull().default("other"),
    notes: text(),
    tags: text().array().notNull().default(sql`'{}'::text[]`),
    fileName: text().notNull(),
    mimeType: text().notNull(),
    sizeBytes: integer().notNull(),
    sha256: text().notNull(),
    storageKey: text().notNull(),
    thumbKey: text(),
    pageCount: integer(),
    status: documentStatus().notNull().default("queued"),
    attempts: integer().notNull().default(0),
    lockedAt: ts(),
    error: text(),
    processedAt: ts(),
    /** Text read from the file: embedded PDF text, OCR, or the file itself. */
    text: text(),
    textSource: text(),
    findings: jsonb().$type<{ kind: string; date: string; context: string }[]>().notNull().default(sql`'[]'::jsonb`),
    /** Languages asked for with "Read again"; null reads in the account's languages. */
    languages: text().array(),
    /** Languages OCR used the last time it ran on this document (e.g. "eng+fra"). */
    ocrLanguages: text("ocr_languages"),
    suggestedCategory: documentCategory("suggested_category"),
    /** Confirmed by the user, never set by the reader on its own. */
    expiresOn: date({ mode: "string" }),
    /** Shared read-only with this household, when the owner chooses to. */
    householdId: uuid().references(() => households.id, { onDelete: "set null" }),
    search: tsvector().generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('simple', coalesce(${documents.title}, '')), 'A') || setweight(to_tsvector('simple', coalesce(${documents.notes}, '')), 'B') || setweight(to_tsvector('simple', left(coalesce(${documents.text}, ''), 200000)), 'C')`,
    ),
    ...timestamps,
  },
  (t) => [
    index().on(t.userId, t.createdAt),
    index().on(t.status, t.createdAt),
    index().on(t.userId, t.expiresOn),
    index().on(t.householdId),
    uniqueIndex().on(t.userId, t.sha256),
    index("documents_search_idx").using("gin", t.search),
  ],
);

export const emailStatus = pgEnum("email_status", ["queued", "sending", "sent", "failed"]);

/**
 * Emails waiting to be sent, and a short record of those sent. The web app
 * writes them; the Python worker delivers them over SMTP. Bodies are cleared
 * once sent, so reset links don't linger.
 */
// ── Goals and habits ─────────────────────────────────────────────────────
export const goalStatus = pgEnum("goal_status", ["active", "done", "dropped"]);

export const goals = pgTable(
  "goals",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    title: text().notNull(),
    why: text(),
    areaId: uuid().references(() => areas.id, { onDelete: "set null" }),
    targetDate: date({ mode: "string" }),
    status: goalStatus().notNull().default("active"),
    /** A measurable goal: from `measureStart` to `measureTarget`, in `measureUnit`. */
    measureUnit: text(),
    measureStart: doublePrecision(),
    measureTarget: doublePrecision(),
    measureCurrent: doublePrecision(),
    completedAt: ts(),
    sortOrder: real().notNull().default(0),
    ...timestamps,
  },
  (t) => [index().on(t.userId, t.status)],
);

export const goalMilestones = pgTable(
  "goal_milestones",
  {
    id: uuid().primaryKey().defaultRandom(),
    goalId: uuid()
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    userId: owner(),
    title: text().notNull(),
    dueDate: date({ mode: "string" }),
    doneAt: ts(),
    sortOrder: real().notNull().default(0),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index().on(t.goalId)],
);

/** Each value logged for a measurable goal, for its progress line. */
export const goalEntries = pgTable(
  "goal_entries",
  {
    id: uuid().primaryKey().defaultRandom(),
    goalId: uuid()
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    userId: owner(),
    value: doublePrecision().notNull(),
    note: text(),
    at: ts().notNull().defaultNow(),
  },
  (t) => [index().on(t.goalId, t.at)],
);

export const habits = pgTable(
  "habits",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    title: text().notNull(),
    notes: text(),
    areaId: uuid().references(() => areas.id, { onDelete: "set null" }),
    goalId: uuid().references(() => goals.id, { onDelete: "set null" }),
    /** See habitSchedule in packages/core: daily, set weekdays, or N times a week. */
    schedule: jsonb().$type<{ kind: "daily" } | { kind: "days"; days: number[] } | { kind: "weekly"; times: number }>().notNull(),
    reminderTime: text(),
    /** The local day the habit started; streaks don't count earlier days against it. */
    startDay: date({ mode: "string" }).notNull(),
    archivedAt: ts(),
    sortOrder: real().notNull().default(0),
    ...timestamps,
  },
  (t) => [index().on(t.userId, t.archivedAt)],
);

export const habitCheckins = pgTable(
  "habit_checkins",
  {
    habitId: uuid()
      .notNull()
      .references(() => habits.id, { onDelete: "cascade" }),
    userId: owner(),
    /** The local calendar day it was done. */
    day: date({ mode: "string" }).notNull(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.habitId, t.day] }), index().on(t.userId, t.day)],
);

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().references(() => user.id, { onDelete: "cascade" }),
    toAddress: text().notNull(),
    /** password_reset | verify_email | reminder | test */
    kind: text().notNull(),
    subject: text().notNull(),
    textBody: text(),
    htmlBody: text(),
    status: emailStatus().notNull().default("queued"),
    attempts: integer().notNull().default(0),
    /** Not sent before this time: quiet hours, or a pause before retrying. */
    notBefore: ts().notNull().defaultNow(),
    lockedAt: ts(),
    sentAt: ts(),
    error: text(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index().on(t.status, t.notBefore), index().on(t.userId)],
);

/**
 * A phone or browser that asked for reminders as push notifications. The
 * endpoint is the address its push service gave it; one device belongs to
 * whoever turned notifications on there last.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    endpoint: text().notNull().unique(),
    p256dh: text().notNull(),
    auth: text().notNull(),
    /** Like "Chrome on Android", to tell devices apart. */
    device: text(),
    createdAt: ts().notNull().defaultNow(),
    lastSuccessAt: ts(),
  },
  (t) => [index().on(t.userId)],
);

export const preferences = pgTable("preferences", {
  userId: text()
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  data: jsonb().notNull().default({}),
  onboardedAt: ts(),
  ...timestamps,
});

/** Append-only record of sensitive operations (exports, deletions, session revocations). */
/**
 * What the background worker reports about itself, such as the OCR languages
 * installed where it runs, so the app can offer only those.
 */
export const workerStatus = pgTable("worker_status", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    action: text().notNull(),
    detail: jsonb(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index().on(t.userId, t.createdAt)],
);

// ── Relations ────────────────────────────────────────────────────────────
export const tasksRelations = relations(tasks, ({ one, many }) => ({
  area: one(areas, { fields: [tasks.areaId], references: [areas.id] }),
  parent: one(tasks, { fields: [tasks.parentId], references: [tasks.id], relationName: "subtasks" }),
  subtasks: many(tasks, { relationName: "subtasks" }),
}));

export const eventsRelations = relations(events, ({ one }) => ({
  task: one(tasks, { fields: [events.taskId], references: [tasks.id] }),
  area: one(areas, { fields: [events.areaId], references: [areas.id] }),
}));

// ── Money ───────────────────────────────────────────────────────────────
/** Amounts are integers in the currency's smallest unit (pesewas, cents). */
const minor = () => bigint({ mode: "number" });
export const moneyKind = pgEnum("money_kind", ["expense", "income"]);

export const bills = pgTable(
  "bills",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    title: text().notNull(),
    /** Null when it varies, like electricity. */
    amountMinor: minor(),
    currency: text().notNull(),
    category: text().notNull().default("utilities"),
    /** The next time it's due. */
    dueOn: date({ mode: "string" }).notNull(),
    /** The due date repeats are counted from (a bill due on the 31st stays on the 31st where the month has one). */
    anchorOn: date({ mode: "string" }).notNull(),
    recurrence: text(),
    remindDaysBefore: integer(),
    areaId: uuid().references(() => areas.id, { onDelete: "set null" }),
    notes: text(),
    lastPaidOn: date({ mode: "string" }),
    /** Set when a one-off bill is paid, or the bill is stopped. */
    closedAt: ts(),
    ...timestamps,
  },
  (t) => [index().on(t.userId, t.dueOn), index().on(t.areaId)],
);

export const transactions = pgTable(
  "transactions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    kind: moneyKind().notNull(),
    amountMinor: minor().notNull(),
    currency: text().notNull(),
    category: text().notNull(),
    title: text().notNull(),
    note: text(),
    occurredOn: date({ mode: "string" }).notNull(),
    areaId: uuid().references(() => areas.id, { onDelete: "set null" }),
    billId: uuid().references(() => bills.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index().on(t.userId, t.occurredOn), index().on(t.billId)],
);

export const budgets = pgTable(
  "budgets",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: owner(),
    category: text().notNull(),
    /** A monthly limit. */
    amountMinor: minor().notNull(),
    currency: text().notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex().on(t.userId, t.category, t.currency)],
);

export type Task = typeof tasks.$inferSelect;
export type Event = typeof events.$inferSelect;
export type Reminder = typeof reminders.$inferSelect;
export type Note = typeof notes.$inferSelect;
export type Area = typeof areas.$inferSelect;
export type Document = typeof documents.$inferSelect;
export type Goal = typeof goals.$inferSelect;
export type GoalMilestone = typeof goalMilestones.$inferSelect;
export type GoalEntry = typeof goalEntries.$inferSelect;
export type Habit = typeof habits.$inferSelect;
export type Bill = typeof bills.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type Budget = typeof budgets.$inferSelect;
export type OutboxEmail = typeof emailOutbox.$inferSelect;
export type User = typeof user.$inferSelect;
export type Household = typeof households.$inferSelect;
export type HouseholdMember = typeof householdMembers.$inferSelect;
export type HouseholdInvite = typeof householdInvites.$inferSelect;
