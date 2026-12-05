import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../db";

/**
 * Which first steps an account has taken, for the getting-started list on
 * Today. Each one is read from what the person has actually done, so it ticks
 * itself off; nothing is stored about the list except whether it's hidden.
 */
export async function gettingStarted(userId: string) {
  const rows = (await db.execute(sql`
    select
      exists (select 1 from tasks where user_id = ${userId}) as task,
      exists (select 1 from habits where user_id = ${userId}) as checklist,
      exists (select 1 from documents where user_id = ${userId}) as document,
      exists (select 1 from passkey where user_id = ${userId}) as passkey,
      coalesce((select email_verified from "user" where id = ${userId}), false) as email
  `)) as unknown as { task: boolean; checklist: boolean; document: boolean; passkey: boolean; email: boolean }[];
  const r = rows[0]!;
  return { task: r.task, checklist: r.checklist, document: r.document, passkey: r.passkey, email: r.email };
}

export type GettingStarted = Awaited<ReturnType<typeof gettingStarted>>;
