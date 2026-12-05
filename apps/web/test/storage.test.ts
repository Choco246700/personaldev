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
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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
describe("S3 answers", () => {
  // Backblaze's answers, without a network: a missing file, and a bucket that doesn't exist.
  const answer = (status: number, code?: string) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(code ? `<Error><Code>${code}</Code></Error>` : "", { status })));
  const store = () => new S3Store({ endpoint: "https://s3.us-east-005.backblazeb2.com", region: "us-east-005", bucket: "misnamed", accessKeyId: "k", secretAccessKey: "s", pathStyle: true });
  afterAll(() => vi.unstubAllGlobals());

  it("refuses to pretend a file was stored in a bucket that doesn't exist", async () => {
    answer(404, "NoSuchBucket");
    await expect(store().write("a/b", Buffer.from("x"))).rejects.toThrow('no bucket called "misnamed"');
    await expect(store().read("a/b")).rejects.toThrow('no bucket called "misnamed"');
    await expect(store().delete(["a/b"])).rejects.toThrow('no bucket called "misnamed"');
  });

  it("reports a missing file as missing", async () => {
    answer(404, "NoSuchKey");
    await expect(store().read("a/b")).rejects.toBeInstanceOf(MissingFileError);
  });

  it("names the error when the key isn't allowed", async () => {
    answer(403, "AccessDenied");
    await expect(store().write("a/b", Buffer.from("x"))).rejects.toThrow("403 AccessDenied");
  });

  it("uploads the bytes themselves, signed, so the size is always known", async () => {
    const sent: RequestInit[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => (sent.push(init), new Response("", { status: 200 }))));
    await store().write("a/b", Buffer.from("sealed bytes"));
    expect(sent).toHaveLength(1);
    // Not a stream: a stream may go out chunked, with no Content-Length, and S3 answers 411.
    expect(sent[0]!.body).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(sent[0]!.body as Uint8Array).toString()).toBe("sealed bytes");
    const headers = new Headers(sent[0]!.headers);
    expect(headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(headers.get("content-md5")).toBeTruthy();
  });

  it("tries again when the storage server stumbles", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++calls === 1 ? new Response("", { status: 503 }) : new Response("", { status: 200 }))));
    await store().write("a/b", Buffer.from("x"));
    expect(calls).toBe(2);
  });
});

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
