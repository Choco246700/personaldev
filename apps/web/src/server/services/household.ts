import "server-only";
import { householdInviteInput, householdLeaveInput, householdNameInput } from "@lifepilot/core/schemas";
import {
  areas,
  bills,
  documents,
  emailOutbox,
  events,
  householdInvites,
  householdMembers,
  households,
  notes,
  reminders,
  tasks,
  transactions,
  user,
} from "@lifepilot/db";
import { and, asc, eq, gt, inArray, isNull, ne, sql, type AnyColumn } from "drizzle-orm";
import { householdOf } from "../access";
import { db } from "../db";
import { appUrl, enqueueEmail } from "../email/outbox";
import { householdInviteEmail } from "../email/templates";
import { HttpError, notFound } from "../http";
import { resyncBillReminders } from "./money";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Members, counting invitations still open. Small on purpose: it's a family, not a team. */
export const MAX_HOUSEHOLD = 8;
const INVITE_DAYS = 14;
/** An invitation can be sent again after this long, so a mistyped click doesn't email twice. */
const RESEND_AFTER_MS = 10 * 60_000;
const INVITES_PER_HOUR = 10;

const normalEmail = (e: string) => e.trim().toLowerCase();

async function me(userId: string) {
  const [u] = await db.select({ id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified }).from(user).where(eq(user.id, userId));
  if (!u) throw new HttpError(401, "unauthorized", "Sign in to continue.");
  return u;
}

async function requireOwner(userId: string) {
  const m = await householdOf(userId);
  if (!m) throw new HttpError(409, "no_household", "You're not in a household.");
  if (m.role !== "owner") throw new HttpError(403, "not_owner", "Only the household's owner can do that.");
  return m;
}

/**
 * The user's household (members, and invitations sent if they own it), and
 * any invitations addressed to them.
 */
export async function getHousehold(userId: string) {
  const u = await me(userId);
  const now = new Date();
  const invitations = await db
    .select({ id: householdInvites.id, householdId: households.id, household: households.name, invitedBy: user.name, expiresAt: householdInvites.expiresAt })
    .from(householdInvites)
    .innerJoin(households, eq(households.id, householdInvites.householdId))
    .leftJoin(user, eq(user.id, householdInvites.invitedBy))
    .where(and(eq(householdInvites.email, normalEmail(u.email)), gt(householdInvites.expiresAt, now)))
    .orderBy(asc(householdInvites.createdAt));

  const m = await householdOf(userId);
  if (!m) return { you: userId, household: null, invitations };

  const [h] = await db.select().from(households).where(eq(households.id, m.householdId));
  const members = await db
    .select({ userId: user.id, name: user.name, email: user.email, role: householdMembers.role, joinedAt: householdMembers.joinedAt })
    .from(householdMembers)
    .innerJoin(user, eq(user.id, householdMembers.userId))
    .where(eq(householdMembers.householdId, m.householdId))
    .orderBy(asc(householdMembers.joinedAt));
  const invites =
    m.role === "owner"
      ? await db
          .select({ id: householdInvites.id, email: householdInvites.email, createdAt: householdInvites.createdAt, expiresAt: householdInvites.expiresAt })
          .from(householdInvites)
          .where(and(eq(householdInvites.householdId, m.householdId), gt(householdInvites.expiresAt, now)))
          .orderBy(asc(householdInvites.createdAt))
      : [];
  const count = sql<number>`count(*)`.mapWith(Number);
  const [[sharedAreas], [sharedDocs]] = await Promise.all([
    db.select({ n: count }).from(areas).where(eq(areas.householdId, m.householdId)),
    db.select({ n: count }).from(documents).where(eq(documents.householdId, m.householdId)),
  ]);

  return {
    /** The caller's id, so the app can tell their things from what others added. */
    you: userId,
    household: { id: h!.id, name: h!.name, role: m.role, members, invites, sharedAreas: sharedAreas?.n ?? 0, sharedDocuments: sharedDocs?.n ?? 0 },
    invitations,
  };
}

export async function createHousehold(userId: string, raw: unknown) {
  const { name } = householdNameInput.parse(raw);
  if (await householdOf(userId)) throw new HttpError(409, "already_member", "You're already in a household. Leave it first to start another.");
  try {
    await db.transaction(async (tx) => {
      const [h] = await tx.insert(households).values({ name }).returning();
      await tx.insert(householdMembers).values({ householdId: h!.id, userId, role: "owner" });
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new HttpError(409, "already_member", "You're already in a household.");
    throw e;
  }
  return getHousehold(userId);
}

export async function renameHousehold(userId: string, raw: unknown) {
  const { name } = householdNameInput.parse(raw);
  const m = await requireOwner(userId);
  await db.update(households).set({ name }).where(eq(households.id, m.householdId));
  return getHousehold(userId);
}

/**
 * Invites someone by email. The answer is the same whether or not the
 * address has an account, so inviting can't be used to find out who does.
 */
export async function inviteMember(userId: string, raw: unknown) {
  const email = normalEmail(householdInviteInput.parse(raw).email);
  const m = await requireOwner(userId);
  const inviter = await me(userId);
  if (email === normalEmail(inviter.email)) throw new HttpError(422, "invalid", "That's your own address.");

  const [member] = await db
    .select({ id: user.id })
    .from(householdMembers)
    .innerJoin(user, eq(user.id, householdMembers.userId))
    .where(and(eq(householdMembers.householdId, m.householdId), sql`lower(${user.email}) = ${email}`));
  if (member) throw new HttpError(409, "already_member", "They're already in your household.");

  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 86_400_000);
  const [existing] = await db
    .select()
    .from(householdInvites)
    .where(and(eq(householdInvites.householdId, m.householdId), eq(householdInvites.email, email)));
  if (existing && existing.expiresAt > now && now.getTime() - existing.createdAt.getTime() < RESEND_AFTER_MS) {
    throw new HttpError(409, "invited", "You've just invited them. Give the email a few minutes to arrive.");
  }

  // Inviting and cancelling in a loop mustn't turn into a way to email someone over and over.
  const [{ sent } = { sent: 0 }] = await db
    .select({ sent: sql<number>`count(*)`.mapWith(Number) })
    .from(emailOutbox)
    .where(and(eq(emailOutbox.userId, userId), eq(emailOutbox.kind, "household_invite"), gt(emailOutbox.createdAt, new Date(now.getTime() - 3_600_000))));
  if (sent >= INVITES_PER_HOUR) throw new HttpError(429, "slow_down", "That's a lot of invitations for one hour. Try again later.");

  const [h] = await db.select({ name: households.name }).from(households).where(eq(households.id, m.householdId));
  await db.transaction(async (tx) => {
    // Count with the household locked, so two invites at once can't pass the limit together.
    await tx.execute(sql`select 1 from ${households} where ${households.id} = ${m.householdId} for update`);
    const [{ n } = { n: 0 }] = await tx
      .select({ n: sql<number>`(select count(*) from ${householdMembers} where ${householdMembers.householdId} = ${m.householdId}) + count(*)`.mapWith(Number) })
      .from(householdInvites)
      .where(and(eq(householdInvites.householdId, m.householdId), gt(householdInvites.expiresAt, now), ne(householdInvites.email, email)));
    if (n >= MAX_HOUSEHOLD) throw new HttpError(409, "full", `A household can have up to ${MAX_HOUSEHOLD} people, counting open invitations.`);

    await tx
      .insert(householdInvites)
      .values({ householdId: m.householdId, email, invitedBy: userId, expiresAt, createdAt: now })
      .onConflictDoUpdate({ target: [householdInvites.householdId, householdInvites.email], set: { invitedBy: userId, expiresAt, createdAt: now } });
    await enqueueEmail(
      { ...householdInviteEmail({ inviter: inviter.name, household: h!.name, email, appUrl: appUrl() }), to: email, kind: "household_invite", userId },
      tx,
    );
  });
  return getHousehold(userId);
}

export async function cancelInvite(userId: string, inviteId: string) {
  const m = await requireOwner(userId);
  const res = await db
    .delete(householdInvites)
    .where(and(eq(householdInvites.id, inviteId), eq(householdInvites.householdId, m.householdId)))
    .returning({ id: householdInvites.id });
  if (!res.length) throw notFound("That invitation");
  return getHousehold(userId);
}

async function invitationFor(userId: string, inviteId: string) {
  const u = await me(userId);
  const [inv] = await db
    .select()
    .from(householdInvites)
    .where(and(eq(householdInvites.id, inviteId), eq(householdInvites.email, normalEmail(u.email)), gt(householdInvites.expiresAt, new Date())));
  if (!inv) throw notFound("That invitation");
  return { inv, u };
}

export async function acceptInvite(userId: string, inviteId: string) {
  const { inv, u } = await invitationFor(userId, inviteId);
  // Every account confirms its email before it can sign in; this keeps an unconfirmed one out regardless.
  if (!u.emailVerified) throw new HttpError(403, "unverified", "Confirm your email address first.");
  if (await householdOf(userId)) throw new HttpError(409, "already_member", "You're already in a household. Leave it first to join this one.");
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from ${households} where ${households.id} = ${inv.householdId} for update`);
      const [{ n } = { n: 0 }] = await tx
        .select({ n: sql<number>`count(*)`.mapWith(Number) })
        .from(householdMembers)
        .where(eq(householdMembers.householdId, inv.householdId));
      if (n >= MAX_HOUSEHOLD) throw new HttpError(409, "full", "That household is full.");
      await tx.insert(householdMembers).values({ householdId: inv.householdId, userId, role: "member" });
      await tx.delete(householdInvites).where(eq(householdInvites.id, inv.id));
    });
    // Shared bills start reminding the new member too.
    const shared = await db
      .select({ id: bills.id })
      .from(bills)
      .innerJoin(areas, eq(areas.id, bills.areaId))
      .where(eq(areas.householdId, inv.householdId));
    await finish(shared.map((b) => b.id));
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new HttpError(409, "already_member", "You're already in a household.");
    throw e;
  }
  return getHousehold(userId);
}

export async function declineInvite(userId: string, inviteId: string) {
  const { inv } = await invitationFor(userId, inviteId);
  await db.delete(householdInvites).where(eq(householdInvites.id, inv.id));
  return getHousehold(userId);
}

/**
 * What happens to the things someone added to shared areas when they lose
 * access to them: "take" moves them out of the area and they stay theirs,
 * "leave" keeps them in the area for the household (they pass to the area's
 * owner).
 */
export type ItemsOnLeaving = "take" | "leave";

export async function leaveHousehold(userId: string, raw: unknown = {}) {
  const { items } = householdLeaveInput.parse(raw ?? {});
  const m = await householdOf(userId);
  if (!m) throw new HttpError(409, "no_household", "You're not in a household.");
  await finish(await db.transaction((tx) => endMembership(tx, m.householdId, userId, items)));
  return getHousehold(userId);
}

/** Someone removed takes what they added with them: it's theirs. */
export async function removeMember(userId: string, memberId: string) {
  const m = await requireOwner(userId);
  if (memberId === userId) throw new HttpError(422, "invalid", "To leave the household yourself, use Leave.");
  const [target] = await db
    .select()
    .from(householdMembers)
    .where(and(eq(householdMembers.householdId, m.householdId), eq(householdMembers.userId, memberId)));
  if (!target) throw notFound("That member");
  await finish(await db.transaction((tx) => endMembership(tx, m.householdId, memberId, "take")));
  return getHousehold(userId);
}

/**
 * Leaves the household as part of deleting the account. With "take" what
 * they added goes with the account (and is deleted with it); with "leave"
 * it stays with the household.
 */
export async function leaveBeforeDeletion(userId: string, items: ItemsOnLeaving) {
  const m = await householdOf(userId);
  if (m) await finish(await db.transaction((tx) => endMembership(tx, m.householdId, userId, items)));
}

/**
 * Takes someone out of a household:
 * - their shared areas stop being shared, and everyone else takes back what they added to them;
 * - what they added to other members' shared areas goes with them, or stays (`items`);
 * - their shared documents stop being shared;
 * - if they owned the household, the longest-standing member takes over, and a household left empty is deleted.
 * Returns the bills whose reminders need redoing once this commits.
 */
async function endMembership(tx: Tx, householdId: string, userId: string, items: ItemsOnLeaving) {
  // One change at a time per household.
  await tx.execute(sql`select 1 from ${households} where ${households.id} = ${householdId} for update`);
  const memberRows = await tx.select().from(householdMembers).where(eq(householdMembers.householdId, householdId));
  const leaving = memberRows.find((r) => r.userId === userId);
  if (!leaving) return [];
  const others = memberRows.filter((r) => r.userId !== userId);

  const shared = await tx
    .select({ id: areas.id, userId: areas.userId })
    .from(areas)
    .where(eq(areas.householdId, householdId));
  const theirs = shared.filter((a) => a.userId === userId).map((a) => a.id);
  const othersAreas = shared.filter((a) => a.userId !== userId).map((a) => a.id);

  const bills1 = await loseAccess(tx, theirs, others.map((o) => o.userId), "take");
  const bills2 = await loseAccess(tx, othersAreas, [userId], items);
  if (theirs.length) await tx.update(areas).set({ householdId: null }).where(inArray(areas.id, theirs));
  await tx.update(documents).set({ householdId: null }).where(and(eq(documents.userId, userId), eq(documents.householdId, householdId)));
  await tx.delete(householdMembers).where(and(eq(householdMembers.householdId, householdId), eq(householdMembers.userId, userId)));

  if (!others.length) {
    await tx.delete(households).where(eq(households.id, householdId));
  } else if (leaving.role === "owner") {
    const next = [...others].sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime())[0]!;
    await tx.update(householdMembers).set({ role: "owner" }).where(and(eq(householdMembers.householdId, householdId), eq(householdMembers.userId, next.userId)));
  }
  await pruneReminders(tx, memberRows.map((r) => r.userId));
  return [...bills1, ...bills2];
}

/** After a sharing change commits: bills remind whoever can see them now. */
export async function finish(billIds: string[]) {
  await resyncBillReminders([...new Set(billIds)]);
}

/**
 * `losing` are about to lose access to `areaIds`. With "take", what each of
 * them added there moves out of the area and stays theirs; with "leave", it
 * stays in the area and passes to the area's owner. Subtasks always stay
 * with their parent task. Their private spending drops the area either way.
 * Returns the open bills involved, whose reminders need redoing.
 */
export async function loseAccess(tx: Tx, areaIds: string[], losing: string[], items: ItemsOnLeaving) {
  if (!areaIds.length || !losing.length) return [];
  const scope = (t: { areaId: AnyColumn; userId: AnyColumn }) => and(inArray(t.areaId, areaIds), inArray(t.userId, losing));
  const involved = await tx.select({ id: bills.id }).from(bills).where(and(scope(bills), isNull(bills.closedAt)));

  if (items === "take") {
    await tx.update(tasks).set({ areaId: null }).where(and(scope(tasks), isNull(tasks.parentId)));
    await tx.update(events).set({ areaId: null }).where(scope(events));
    await tx.update(notes).set({ areaId: null }).where(scope(notes));
    await tx.update(bills).set({ areaId: null }).where(scope(bills));
  } else {
    const areaOwner = (col: AnyColumn) => sql`(select ${areas.userId} from ${areas} where ${areas.id} = ${col})`;
    // A goal is private, so a handed-over task stops counting towards the old owner's goal.
    await tx.update(tasks).set({ userId: areaOwner(tasks.areaId), goalId: null }).where(and(scope(tasks), isNull(tasks.parentId)));
    await tx.update(events).set({ userId: areaOwner(events.areaId) }).where(scope(events));
    await tx.update(notes).set({ userId: areaOwner(notes.areaId) }).where(scope(notes));
    await tx.update(bills).set({ userId: areaOwner(bills.areaId) }).where(scope(bills));
  }
  // Subtasks in these areas follow their parent, wherever it went and whoever has it now.
  await tx.execute(sql`
    update ${tasks} s set area_id = p.area_id, user_id = p.user_id, goal_id = case when s.user_id = p.user_id then s.goal_id else null end
    from ${tasks} p
    where s.parent_id = p.id and s.area_id in ${areaIds}`);
  await tx.update(transactions).set({ areaId: null }).where(and(inArray(transactions.userId, losing), inArray(transactions.areaId, areaIds)));
  return involved.map((b) => b.id);
}

/**
 * Removes reminders `users` set on tasks, events and bills they can't open
 * any more. Run after a sharing change, once visibility is final.
 */
export async function pruneReminders(tx: Tx, users: string[]) {
  if (!users.length) return;
  const sharedWith = sql`(select a.id from ${areas} a join ${householdMembers} m on m.household_id = a.household_id where m.user_id = r.user_id)`;
  const canSee = (table: typeof tasks | typeof events | typeof bills, col: "task_id" | "event_id" | "bill_id") =>
    sql`exists (select 1 from ${table} x where x.id = r.${sql.identifier(col)} and (x.user_id = r.user_id or x.area_id in ${sharedWith}))`;
  await tx.execute(sql`
    delete from ${reminders} r
    where r.user_id in ${users}
      and r.status in ('pending', 'fired')
      and ((r.task_id is not null and not ${canSee(tasks, "task_id")})
        or (r.event_id is not null and not ${canSee(events, "event_id")})
        or (r.bill_id is not null and not ${canSee(bills, "bill_id")}))`);
}

/** For the account export: the household, its members' names, and invitations involving the user. */
export async function householdForExport(userId: string) {
  const h = await getHousehold(userId);
  return {
    household: h.household ? { name: h.household.name, role: h.household.role, members: h.household.members.map(({ name, role, joinedAt }) => ({ name, role, joinedAt })) } : null,
    invitationsReceived: h.invitations.map(({ household, invitedBy, expiresAt }) => ({ household, invitedBy, expiresAt })),
  };
}
