import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export * from "./schema";
export { schema };

export type Database = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __lifepilotSql?: postgres.Sql };

/**
 * One pooled connection per process. In development, Next.js reloads modules
 * on every change; caching on globalThis keeps us from leaking pools.
 */
export function createDb(url = process.env.DATABASE_URL ?? "postgres://localhost:5432/lifepilot"): Database {
  const sql =
    globalForDb.__lifepilotSql ??
    postgres(url, {
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
      idle_timeout: 20,
      // Through a connection pooler (such as Neon's "-pooler" address, used on serverless
      // hosting), each query may land on a different server connection, so statements
      // can't be prepared once and reused.
      prepare: !/-pooler\./.test(url) && process.env.DATABASE_PREPARE !== "false",
    });
  if (process.env.NODE_ENV !== "production") globalForDb.__lifepilotSql = sql;
  return drizzle(sql, { schema, casing: "snake_case" });
}
