"""
Sealed files, readable by both this worker and the web app.

Layout: b"LPE1" | key id (1 byte) | nonce (12 bytes) | ciphertext | tag (16 bytes),
AES-256-GCM with the storage key as associated data. Must match
apps/web/src/server/storage.ts.
"""

import base64
import os
import re
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

MAGIC = b"LPE1"
KEY_ID = 1
HEADER = len(MAGIC) + 1 + 12
_KEY_RE = re.compile(r"^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+(\.thumb)?$")


def load_key(raw: str | None) -> bytes:
    key = base64.b64decode(raw or "")
    if len(key) != 32:
        raise SystemExit("DOCUMENTS_KEY must be 32 random bytes, base64-encoded (the same value the web app uses).")
    return key


def seal(plain: bytes, aad: str, key: bytes) -> bytes:
    nonce = os.urandom(12)
    return MAGIC + bytes([KEY_ID]) + nonce + AESGCM(key).encrypt(nonce, plain, aad.encode())


def unseal(data: bytes, aad: str, key: bytes) -> bytes:
    if len(data) < HEADER + 16 or data[:4] != MAGIC or data[4] != KEY_ID:
        raise ValueError("Stored file isn't in a format LifePilot can read.")
    return AESGCM(key).decrypt(data[5:HEADER], data[HEADER:], aad.encode())


class Storage:
    def __init__(self, root: str, key: bytes):
        self.root = Path(root).resolve()
        self.key = key

    def _path(self, storage_key: str) -> Path:
        if not _KEY_RE.match(storage_key):
            raise ValueError(f"Invalid storage key: {storage_key}")
        return self.root / storage_key

    def get(self, storage_key: str) -> bytes:
        return unseal(self._path(storage_key).read_bytes(), storage_key, self.key)

    def put(self, storage_key: str, plain: bytes) -> None:
        path = self._path(storage_key)
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        tmp = path.with_name(f"{path.name}.{os.urandom(6).hex()}.tmp")
        tmp.write_bytes(seal(plain, storage_key, self.key))
        os.chmod(tmp, 0o600)
        tmp.replace(path)

    def remove(self, storage_key: str) -> None:
        self._path(storage_key).unlink(missing_ok=True)
