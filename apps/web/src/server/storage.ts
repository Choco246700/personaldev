import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";

/**
 * Encrypted file storage for documents.
 *
 * Every file is sealed with AES-256-GCM before it leaves this process, so the
 * disk or the storage provider only ever holds ciphertext. The storage key is
 * bound in as associated data, so a file copied to another user's path fails
 * to open. Layout of a sealed file:
 *
 *   "LPE1" | key id (1 byte) | nonce (12 bytes) | ciphertext | tag (16 bytes)
 *
 * Sealed files live on the server's disk (STORAGE_DIR) or in an S3-compatible
 * bucket (AWS S3, Cloudflare R2, Backblaze B2, MinIO…), which several web
 * servers and workers can share. The background worker (workers/background,
 * lifepilot_documents/sealed.py) reads and writes the same format and keys.
 */

const MAGIC = Buffer.from("LPE1");
const KEY_ID = 1;
const HEADER = MAGIC.length + 1 + 12;

let cachedKey: Buffer | null = null;
function key(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = process.env.DOCUMENTS_KEY;
  const buf = raw ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (buf.length !== 32) {
    throw new Error("DOCUMENTS_KEY must be 32 random bytes, base64-encoded. Generate one with `openssl rand -base64 32`.");
  }
  cachedKey = buf;
  return buf;
}

export function seal(plain: Uint8Array, aad: string): Buffer {
  const nonce = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), nonce);
  c.setAAD(Buffer.from(aad, "utf8"));
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, Buffer.from([KEY_ID]), nonce, body, c.getAuthTag()]);
}

export function unseal(sealed: Buffer, aad: string): Buffer {
  if (sealed.length < HEADER + 16 || !sealed.subarray(0, 4).equals(MAGIC) || sealed[4] !== KEY_ID) {
    throw new Error("Stored file isn't in a format LifePilot can read.");
  }
  const d = createDecipheriv("aes-256-gcm", key(), sealed.subarray(5, HEADER));
  d.setAAD(Buffer.from(aad, "utf8"));
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  return Buffer.concat([d.update(sealed.subarray(HEADER, sealed.length - 16)), d.final()]);
}

const SEGMENT = /^[A-Za-z0-9_-]+$/;
const KEY = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+(\.thumb)?$/;

function checkKey(storageKey: string) {
  if (!KEY.test(storageKey)) throw new Error(`Invalid storage key: ${storageKey}`);
  return storageKey;
}

export class MissingFileError extends Error {
  constructor(storageKey: string) {
    super(`Stored file not found: ${storageKey}`);
  }
}

/** Where sealed bytes are kept. Keys are already validated. */
export interface BlobStore {
  readonly kind: "disk" | "s3";
  read(key: string): Promise<Buffer>;
  write(key: string, bytes: Buffer): Promise<void>;
  delete(keys: string[]): Promise<void>;
  /** Deletes everything under `prefix/` (one user's files). */
  deletePrefix(prefix: string): Promise<void>;
}

export class DiskStore implements BlobStore {
  readonly kind = "disk";
  constructor(private readonly root: string) {}

  private file(key: string) {
    return path.join(this.root, key);
  }
  async read(key: string) {
    try {
      return await readFile(this.file(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new MissingFileError(key);
      throw e;
    }
  }
  /** Atomic: a temp file, then rename. */
  async write(key: string, bytes: Buffer) {
    const file = this.file(key);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
    await writeFile(tmp, bytes, { mode: 0o600 });
    await rename(tmp, file);
  }
  async delete(keys: string[]) {
    await Promise.all(keys.map((k) => rm(this.file(k), { force: true })));
  }
  async deletePrefix(prefix: string) {
    await rm(path.join(this.root, prefix), { recursive: true, force: true });
  }
}

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** bucket in the path (https://host/bucket/key) rather than the host name; what R2, B2 and MinIO expect. */
  pathStyle: boolean;
}

const xmlEscape = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Any S3-compatible bucket, signed with SigV4. */
export class S3Store implements BlobStore {
  readonly kind = "s3";
  private readonly aws: AwsClient;
  private readonly base: string;
  private readonly bucket: string;

  constructor(cfg: S3Config) {
    this.aws = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, region: cfg.region, service: "s3" });
    const endpoint = new URL(cfg.endpoint);
    this.base = cfg.pathStyle ? `${endpoint.origin}/${cfg.bucket}` : `${endpoint.protocol}//${cfg.bucket}.${endpoint.host}`;
    this.bucket = cfg.bucket;
  }

  private url(key = "", query = "") {
    return `${this.base}/${key.split("/").map(encodeURIComponent).join("/")}${query}`;
  }

  /**
   * Any answer other than success is an error, except a missing file when
   * reading (`missingOk`). A missing bucket is always an error: otherwise a
   * misnamed bucket would make every upload look stored when it wasn't.
   */
  private async send(url: string, { what, missingOk, ...init }: RequestInit & { what: string; missingOk?: boolean }) {
    const res = await this.fetchSigned(url, init);
    if (res.ok) return res;
    const body = await res.text();
    const code = body.match(/<Code>([^<]+)<\/Code>/)?.[1];
    if (res.status === 404 && missingOk && code !== "NoSuchBucket") return null;
    throw new Error(
      code === "NoSuchBucket"
        ? `File storage has no bucket called "${this.bucket}". Check S3_BUCKET and S3_ENDPOINT.`
        : `File storage refused to ${what} (${res.status} ${code ?? res.statusText}).`,
    );
  }

  /**
   * Signs the request, then sends the body as the bytes themselves. A signed
   * Request carries its body as a stream, which some runtimes (Vercel's among
   * them) send without a Content-Length, and S3 refuses an upload of unknown
   * size (411 MissingContentLength). Network failures and 5xx answers are
   * tried again, up to three times, with a growing pause.
   */
  private async fetchSigned(url: string, init: RequestInit) {
    for (let attempt = 0; ; attempt++) {
      const signed = await this.aws.sign(url, init);
      try {
        const res = await fetch(signed.url, { method: signed.method, headers: signed.headers, body: init.body });
        if (res.status < 500 || attempt >= 3) return res;
        await res.body?.cancel();
      } catch (e) {
        if (attempt >= 3) throw e;
      }
      await new Promise((r) => setTimeout(r, 100 * 2 ** attempt + Math.random() * 100));
    }
  }

  async read(key: string) {
    const res = await this.send(this.url(key), { method: "GET", what: "read a file", missingOk: true });
    if (!res) throw new MissingFileError(key);
    return Buffer.from(await res.arrayBuffer());
  }

  async write(key: string, bytes: Buffer) {
    await this.send(this.url(key), {
      method: "PUT",
      body: new Uint8Array(bytes),
      headers: { "Content-Type": "application/octet-stream", "Content-MD5": createHash("md5").update(bytes).digest("base64") },
      what: "store a file",
    });
  }

  async delete(keys: string[]) {
    // Up to 1000 per request.
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000);
      if (batch.length === 1) {
        await this.send(this.url(batch[0]), { method: "DELETE", what: "delete a file", missingOk: true });
        continue;
      }
      const body = `<?xml version="1.0" encoding="UTF-8"?><Delete><Quiet>true</Quiet>${batch.map((k) => `<Object><Key>${xmlEscape(k)}</Key></Object>`).join("")}</Delete>`;
      const res = await this.send(this.url("", "?delete"), {
        method: "POST",
        body,
        headers: { "Content-Type": "application/xml", "Content-MD5": createHash("md5").update(body).digest("base64") },
        what: "delete files",
      });
      const failed = (await res!.text()).match(/<Error>[\s\S]*?<\/Error>/g);
      if (failed?.length) throw new Error(`File storage couldn't delete ${failed.length} file(s).`);
    }
  }

  async deletePrefix(prefix: string) {
    let token: string | undefined;
    do {
      const q = new URLSearchParams({ "list-type": "2", prefix: `${prefix}/`, "max-keys": "1000" });
      if (token) q.set("continuation-token", token);
      const res = await this.send(this.url("", `?${q}`), { method: "GET", what: "list files" });
      const xml = await res!.text();
      const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => decodeXml(m[1]!));
      if (keys.length) await this.delete(keys);
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? decodeXml(xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] ?? "") : undefined;
    } while (token);
  }
}

const decodeXml = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#\d+);/g, (_, e: string) =>
    e === "amp" ? "&" : e === "lt" ? "<" : e === "gt" ? ">" : e === "quot" ? '"' : e === "apos" ? "'" : String.fromCharCode(Number(e.slice(1))),
  );

/**
 * The store chosen by the environment: S3 when STORAGE_DRIVER=s3 (or when
 * S3_BUCKET is set and STORAGE_DRIVER isn't), otherwise the disk.
 */
export function storeFromEnv(env: NodeJS.ProcessEnv = process.env): BlobStore {
  const driver = env.STORAGE_DRIVER ?? (env.S3_BUCKET ? "s3" : "disk");
  if (driver === "s3") {
    const missing = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].filter((k) => !env[k]);
    if (missing.length) throw new Error(`STORAGE_DRIVER=s3 needs ${missing.join(", ")}.`);
    return new S3Store({
      endpoint: env.S3_ENDPOINT!,
      region: env.S3_REGION || "auto",
      bucket: env.S3_BUCKET!,
      accessKeyId: env.S3_ACCESS_KEY_ID!,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      pathStyle: env.S3_PATH_STYLE !== "false",
    });
  }
  if (driver !== "disk") throw new Error(`STORAGE_DRIVER must be "disk" or "s3", not "${driver}".`);
  // Where uploaded files live at runtime: data, not code, so the build shouldn't trace or bundle it.
  return new DiskStore(path.resolve(/*turbopackIgnore: true*/ env.STORAGE_DIR ?? path.join(process.cwd(), ".data", "documents")));
}

let store: BlobStore | null = null;
const current = () => (store ??= storeFromEnv());

/** For tests: use another store. */
export function useStore(s: BlobStore | null) {
  store = s;
}

export const storage = {
  /** Encrypts, then writes. */
  async put(storageKey: string, plain: Uint8Array) {
    await current().write(checkKey(storageKey), seal(plain, storageKey));
  },
  async get(storageKey: string): Promise<Buffer> {
    return unseal(await current().read(checkKey(storageKey)), storageKey);
  },
  async remove(...keys: (string | null | undefined)[]) {
    const list = keys.filter((k): k is string => Boolean(k)).map(checkKey);
    if (list.length) await current().delete(list);
  },
  /** Removes every file a user has stored. */
  async removeUser(userId: string) {
    if (!SEGMENT.test(userId)) throw new Error("Invalid user id");
    await current().deletePrefix(userId);
  },
};
