import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/schema.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: {
    // Migrations need a direct connection, not a pooled one (Neon provides both).
    url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "postgres://localhost:5432/lifepilot",
  },
  casing: "snake_case",
  strict: true,
  verbose: true,
});
