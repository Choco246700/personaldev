import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Encrypted file storage for documents.
 *
 * Every file is sealed with AES-256-GCM before it touches disk. The storage
 * key is bound in as associated data, so a file copied to another user's path
 * fails to open. Layout of a sealed file:
 *
 *   "LPE1" | key id (1 byte) | nonce (12 bytes) | ciphertext | tag (16 bytes)
 *
 * The background worker (workers/background, lifepilot_documents/sealed.py) reads the same format.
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

function root(): string {
  return path.resolve(process.env.STORAGE_DIR ?? path.join(process.cwd(), ".data", "documents"));
}

const SEGMENT = /^[A-Za-z0-9_-]+$/;
const KEY = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+(\.thumb)?$/;

function fileFor(storageKey: string): string {
  if (!KEY.test(storageKey)) throw new Error(`Invalid storage key: ${storageKey}`);
  return path.join(root(), storageKey);
}

export const storage = {
  /** Encrypts and writes atomically (temp file, then rename). */
  async put(storageKey: string, plain: Uint8Array) {
    const file = fileFor(storageKey);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
    await writeFile(tmp, seal(plain, storageKey), { mode: 0o600 });
    await rename(tmp, file);
  },
  async get(storageKey: string): Promise<Buffer> {
    return unseal(await readFile(fileFor(storageKey)), storageKey);
  },
  async remove(...keys: (string | null | undefined)[]) {
    await Promise.all(keys.filter((k): k is string => Boolean(k)).map((k) => rm(fileFor(k), { force: true })));
  },
  /** Removes every file a user has stored. */
  async removeUser(userId: string) {
    if (!SEGMENT.test(userId)) throw new Error("Invalid user id");
    await rm(path.join(root(), userId), { recursive: true, force: true });
  },
};
