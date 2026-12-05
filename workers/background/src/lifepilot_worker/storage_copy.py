"""
Copies stored documents from the disk to an S3-compatible bucket, for moving
an existing install to shared storage. Files are copied as they are (still
encrypted); nothing is decrypted or changed. Safe to run more than once: a
file already in the bucket with the same size is skipped.

    pnpm storage:copy            (from the repository root; reads apps/web/.env.local)

It reads STORAGE_DIR for the source and the S3_ settings for the destination,
whatever STORAGE_DRIVER says. Once it finishes, set STORAGE_DRIVER=s3 and
restart the web app and the worker.
"""

from __future__ import annotations

import os
import sys

from lifepilot_documents.sealed import DiskStore, store_from_env


def main() -> None:
    root = os.environ.get("STORAGE_DIR")
    if not root or not os.path.isdir(root):
        sys.exit("STORAGE_DIR must point at the folder the documents are in now.")
    source = DiskStore(root)
    destination = store_from_env({**os.environ, "STORAGE_DRIVER": "s3"})

    copied = skipped = 0
    for key in source.stored_keys():
        size = source.size(key)
        if destination.size(key) == size:
            skipped += 1
            continue
        destination.write(key, source.read(key))
        if destination.size(key) != size:
            sys.exit(f"{key} didn't arrive intact; nothing was deleted. Run this again.")
        copied += 1
        if copied % 50 == 0:
            print(f"  {copied} copied…", flush=True)

    print(f"Done: {copied} copied, {skipped} already there, into the bucket {destination.bucket}.")
    print("Now set STORAGE_DRIVER=s3 in apps/web/.env.local and restart the web app and the worker.")
    print(f"The originals in {root} were left alone; delete them once you're happy.")


if __name__ == "__main__":
    main()
