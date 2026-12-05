"""
Reads the documents waiting to be read, then exits. For hosting where no
worker runs all the time: .github/workflows/tick.yml runs this whenever the
app reports documents waiting. Several can run at once; each document is
still read once.

    uv run --env-file ../../apps/web/.env.hosted.local lifepilot-read-documents

Its output may be public (GitHub Actions logs of a public repository), so it
says how many documents it read and nothing about them.
"""

from __future__ import annotations

import logging
import os
import sys
import threading

from lifepilot_documents.jobs import DocumentWorker
from lifepilot_documents.reader import OcrConfig
from lifepilot_documents.sealed import Storage, load_key, store_from_env

# Leaves room inside the job's own time limit for setup.
DEFAULT_TIME_LIMIT = 8 * 60


def main() -> None:
    # Warnings only: the per-document lines name document ids.
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "WARNING"), format="%(levelname)s %(message)s")
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        sys.exit("Set DATABASE_URL, DOCUMENTS_KEY and the storage settings (STORAGE_DRIVER=s3 and the S3_ settings).")
    storage = Storage(store_from_env(), load_key(os.environ.get("DOCUMENTS_KEY")))
    worker = DocumentWorker(dsn, storage, OcrConfig(), threading.Event())
    handled = worker.drain(float(os.environ.get("READ_TIME_LIMIT", DEFAULT_TIME_LIMIT)))
    print(f"Read {handled} document{'' if handled == 1 else 's'}. OCR languages here: {', '.join(worker.installed) or 'none'}.")


if __name__ == "__main__":
    main()
