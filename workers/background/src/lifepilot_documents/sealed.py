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


class MissingFile(Exception):
    pass


class DiskStore:
    """Sealed files under a folder on this machine (STORAGE_DIR)."""

    kind = "disk"

    def __init__(self, root: str):
        self.root = Path(root).resolve()

    def read(self, key: str) -> bytes:
        try:
            return (self.root / key).read_bytes()
        except FileNotFoundError as e:
            raise MissingFile(key) from e

    def write(self, key: str, data: bytes) -> None:
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        tmp = path.with_name(f"{path.name}.{os.urandom(6).hex()}.tmp")
        tmp.write_bytes(data)
        os.chmod(tmp, 0o600)
        tmp.replace(path)

    def delete(self, key: str) -> None:
        (self.root / key).unlink(missing_ok=True)

    def stored_keys(self):
        """Every stored key (for copying to another store)."""
        for path in sorted(self.root.rglob("*")):
            if path.is_file() and not path.name.endswith(".tmp"):
                key = path.relative_to(self.root).as_posix()
                if _KEY_RE.match(key):
                    yield key

    def size(self, key: str) -> int | None:
        path = self.root / key
        return path.stat().st_size if path.exists() else None


class S3Store:
    """Sealed files in an S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2, MinIO…)."""

    kind = "s3"

    def __init__(self, endpoint: str, bucket: str, access_key_id: str, secret_access_key: str,
                 region: str = "auto", path_style: bool = True, client=None):
        if client is None:
            import boto3
            from botocore.config import Config

            client = boto3.client(
                "s3",
                endpoint_url=endpoint,
                region_name=region,
                aws_access_key_id=access_key_id,
                aws_secret_access_key=secret_access_key,
                config=Config(
                    s3={"addressing_style": "path" if path_style else "virtual"},
                    retries={"max_attempts": 4, "mode": "standard"},
                    # R2 and B2 don't accept the newer default checksums on every call.
                    request_checksum_calculation="when_required",
                    response_checksum_validation="when_required",
                ),
            )
        self.client = client
        self.bucket = bucket

    def read(self, key: str) -> bytes:
        try:
            return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except self.client.exceptions.NoSuchKey as e:
            raise MissingFile(key) from e

    def write(self, key: str, data: bytes) -> None:
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType="application/octet-stream")

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)

    def size(self, key: str) -> int | None:
        try:
            return self.client.head_object(Bucket=self.bucket, Key=key)["ContentLength"]
        except self.client.exceptions.ClientError as e:
            if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
                return None
            raise


def store_from_env(env: dict[str, str] | None = None) -> DiskStore | S3Store:
    """S3 when STORAGE_DRIVER=s3 (or S3_BUCKET is set and STORAGE_DRIVER isn't), otherwise the disk. Same rules as the web app."""
    env = dict(os.environ) if env is None else env
    driver = env.get("STORAGE_DRIVER") or ("s3" if env.get("S3_BUCKET") else "disk")
    if driver == "s3":
        missing = [k for k in ("S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY") if not env.get(k)]
        if missing:
            raise SystemExit(f"STORAGE_DRIVER=s3 needs {', '.join(missing)}.")
        return S3Store(env["S3_ENDPOINT"], env["S3_BUCKET"], env["S3_ACCESS_KEY_ID"], env["S3_SECRET_ACCESS_KEY"],
                       region=env.get("S3_REGION") or "auto", path_style=env.get("S3_PATH_STYLE") != "false")
    if driver != "disk":
        raise SystemExit(f'STORAGE_DRIVER must be "disk" or "s3", not "{driver}".')
    if not env.get("STORAGE_DIR"):
        raise SystemExit("Set STORAGE_DIR (the folder the web app stores documents in), or use STORAGE_DRIVER=s3.")
    return DiskStore(env["STORAGE_DIR"])


class Storage:
    """Seals before writing and unseals after reading, whatever the store."""

    def __init__(self, store: DiskStore | S3Store, key: bytes):
        self.store = store
        self.key = key

    @staticmethod
    def _check(storage_key: str) -> str:
        if not _KEY_RE.match(storage_key):
            raise ValueError(f"Invalid storage key: {storage_key}")
        return storage_key

    def get(self, storage_key: str) -> bytes:
        return unseal(self.store.read(self._check(storage_key)), storage_key, self.key)

    def put(self, storage_key: str, plain: bytes) -> None:
        self.store.write(self._check(storage_key), seal(plain, storage_key, self.key))

    def remove(self, storage_key: str) -> None:
        self.store.delete(self._check(storage_key))
