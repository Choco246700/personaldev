/**
 * File storage back ends. The disk tests always run. The S3 tests need an
 * S3-compatible server: set S3_TEST_ENDPOINT, e.g. a local moto server
 * (`cd workers/background && uv run moto_server -p 5055`, then
 * S3_TEST_ENDPOINT=http://localhost:5055).
 */
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { AwsClient } from "aws4fetch";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DiskStore, MissingFileError, S3Store, storage, storeFromEnv, unseal, useStore } from "@/server/storage";

process.env.DOCUMENTS_KEY ??= Buffer.alloc(32, 7).toString("base64");

async function exercise() {
  await storage.put("userA/doc1", Buffer.from("lease text"));
  await storage.put("userA/doc1.thumb", Buffer.from("thumb"));
  await storage.put("userB/doc2", Buffer.from("other user"));
  expect((await storage.get("userA/doc1")).toString()).toBe("lease text");

  await storage.remove("userA/doc1.thumb", null, undefined);
  await expect(storage.get("userA/doc1.thumb")).rejects.toBeInstanceOf(MissingFileError);
  await storage.remove("userA/doc1.thumb"); // already gone: fine

  await storage.removeUser("userA");
  await expect(storage.get("userA/doc1")).rejects.toBeInstanceOf(MissingFileError);
  expect((await storage.get("userB/doc2")).toString()).toBe("other user");

  await expect(storage.put("../escape", Buffer.from("x"))).rejects.toThrow(/Invalid storage key/);
  await expect(storage.removeUser("../..")).rejects.toThrow(/Invalid user id/);
}

describe("disk storage", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "lp-store-"));
    useStore(new DiskStore(dir));
  });
  afterAll(async () => {
    useStore(null);
    await rm(dir, { recursive: true, force: true });
  });

  it("stores sealed files, deletes them, and deletes one user's files only", async () => {
    await exercise();
    expect(await readdir(dir)).toEqual(["userB"]);
  });
});

describe("choosing a store from the environment", () => {
  it("uses the disk unless S3 is configured, and says what's missing", () => {
    expect(storeFromEnv({ STORAGE_DIR: "/tmp/x" } as unknown as NodeJS.ProcessEnv).kind).toBe("disk");
    const s3 = { S3_ENDPOINT: "https://example.r2.cloudflarestorage.com", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s" };
    expect(storeFromEnv(s3 as unknown as NodeJS.ProcessEnv).kind).toBe("s3");
    expect(storeFromEnv({ ...s3, STORAGE_DRIVER: "disk" } as unknown as NodeJS.ProcessEnv).kind).toBe("disk");
    expect(() => storeFromEnv({ STORAGE_DRIVER: "s3", S3_ENDPOINT: "x" } as unknown as NodeJS.ProcessEnv)).toThrow(/S3_BUCKET/);
    expect(() => storeFromEnv({ STORAGE_DRIVER: "ftp" } as unknown as NodeJS.ProcessEnv)).toThrow(/disk/);
  });
});

const endpoint = process.env.S3_TEST_ENDPOINT;
describe.skipIf(!endpoint)("S3-compatible storage", () => {
  const bucket = `lp-test-${Date.now()}`;
  const creds = { accessKeyId: "test", secretAccessKey: "test" };
  const aws = new AwsClient({ ...creds, region: "us-east-1", service: "s3" });

  beforeAll(async () => {
    const res = await aws.fetch(`${endpoint}/${bucket}`, { method: "PUT" });
    expect(res.ok).toBe(true);
    useStore(new S3Store({ endpoint: endpoint!, region: "us-east-1", bucket, pathStyle: true, ...creds }));
  });
  afterAll(() => useStore(null));

  it("stores only ciphertext in the bucket", async () => {
    await storage.put("userC/doc1", Buffer.from("tenancy agreement"));
    const raw = Buffer.from(await (await aws.fetch(`${endpoint}/${bucket}/userC/doc1`)).arrayBuffer());
    expect(raw.subarray(0, 4).toString()).toBe("LPE1");
    expect(raw.includes(Buffer.from("tenancy"))).toBe(false);
    expect(unseal(raw, "userC/doc1").toString()).toBe("tenancy agreement");
    await storage.removeUser("userC");
  });

  it("stores, deletes, and deletes one user's files only", exercise);

  it("deletes more files than one listing page holds", async () => {
    const keys = Array.from({ length: 1005 }, (_, i) => `userD/f${i}`);
    for (let i = 0; i < keys.length; i += 100) await Promise.all(keys.slice(i, i + 100).map((k) => storage.put(k, Buffer.from("x"))));
    await storage.removeUser("userD");
    const list = await (await aws.fetch(`${endpoint}/${bucket}?list-type=2&prefix=userD/`)).text();
    expect(list).not.toContain("<Key>");
  }, 60_000);
});
