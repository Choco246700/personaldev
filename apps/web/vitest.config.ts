import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` throws outside a React Server environment; tests run services directly.
      "server-only": fileURLToPath(new URL("./test/empty.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/lifepilot_test",
      TZ: "UTC",
      // A throwaway key and folder: test files never mix with real ones.
      DOCUMENTS_KEY: Buffer.alloc(32, 7).toString("base64"),
      STORAGE_DIR: mkdtempSync(path.join(tmpdir(), "lifepilot-test-")),
      BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123",
      BETTER_AUTH_URL: "http://localhost:3000",
    },
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
