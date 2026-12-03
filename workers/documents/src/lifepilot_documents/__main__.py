"""
The document worker.

Waits for uploads (Postgres LISTEN on `document_jobs`, with a poll as a
fallback), claims one queued document at a time with SKIP LOCKED so several
workers can run side by side, reads it, and stores what it found.

Run it with the web app's environment:

    uv run --env-file ../../apps/web/.env.local lifepilot-documents
"""

from __future__ import annotations

import logging
import os
import signal
import sys
import time

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .findings import find_dates, guess_category
from .reader import OcrConfig, UnreadableDocument, read_document
from .sealed import Storage, load_key

log = logging.getLogger("lifepilot.documents")

MAX_ATTEMPTS = 3
STALE_AFTER = "10 minutes"
POLL_SECONDS = 20

CLAIM = f"""
update documents set status = 'processing', locked_at = now(), attempts = attempts + 1
where id = (
  select id from documents
  where attempts < {MAX_ATTEMPTS}
    and (status = 'queued' or (status = 'processing' and locked_at < now() - interval '{STALE_AFTER}'))
  order by created_at
  for update skip locked
  limit 1
)
returning id, user_id, storage_key, mime_type, file_name, attempts
"""

# A worker that died mid-document leaves it in `processing`; after the last attempt, give up on it.
ABANDON = f"""
update documents set status = 'failed', locked_at = null,
  error = 'Reading this document kept failing. Try again, or upload a clearer copy.'
where status = 'processing' and attempts >= {MAX_ATTEMPTS} and locked_at < now() - interval '{STALE_AFTER}'
"""


class Worker:
    def __init__(self, dsn: str, storage: Storage, ocr: OcrConfig):
        self.dsn = dsn
        self.storage = storage
        self.ocr = ocr
        self.stopping = False

    def run(self) -> None:
        with psycopg.connect(self.dsn, autocommit=True, row_factory=dict_row) as conn:
            conn.execute("listen document_jobs")
            log.info("ready, waiting for documents")
            while not self.stopping:
                conn.execute(ABANDON)
                while not self.stopping and self.process_one(conn):
                    pass
                # Sleep until an upload is announced or the poll interval passes.
                for _ in conn.notifies(timeout=POLL_SECONDS, stop_after=1):
                    pass

    def process_one(self, conn: psycopg.Connection) -> bool:
        job = conn.execute(CLAIM).fetchone()
        if not job:
            return False
        doc_id = job["id"]
        started = time.monotonic()
        thumb_key = f"{job['storage_key']}.thumb"
        try:
            data = self.storage.get(job["storage_key"])
            result = read_document(data, job["mime_type"], self.ocr)
            pref = conn.execute(
                "select data->>'dateOrder' as date_order from preferences where user_id = %s", (job["user_id"],)
            ).fetchone()
            date_order = (pref or {}).get("date_order") or "DMY"
            findings = [f.as_dict() for f in find_dates(result.text, date_order)]
            category = guess_category(result.text, job["file_name"])
            if result.preview:
                self.storage.put(thumb_key, result.preview)

            saved = conn.execute(
                """
                update documents set status = 'ready', text = %s, text_source = %s, page_count = %s,
                  findings = %s, suggested_category = %s, thumb_key = %s,
                  processed_at = now(), locked_at = null, error = null
                where id = %s
                returning id
                """,
                (result.text or None, result.source, result.page_count, Jsonb(findings), category,
                 thumb_key if result.preview else None, doc_id),
            ).fetchone()
            if not saved:  # deleted while we were reading it
                self.storage.remove(thumb_key)
            log.info("read %s: %s, %d chars, %d dates, %.1fs", doc_id, result.source, len(result.text),
                     len(findings), time.monotonic() - started)
        except UnreadableDocument as e:
            self.fail(conn, doc_id, str(e), final=True)
        except Exception as e:  # noqa: BLE001 - anything else may be temporary
            log.exception("couldn't read %s (attempt %d)", doc_id, job["attempts"])
            final = job["attempts"] >= MAX_ATTEMPTS
            self.fail(conn, doc_id, "LifePilot couldn't read this document. Try again in a while.", final=final)
        return True

    def fail(self, conn: psycopg.Connection, doc_id: str, message: str, *, final: bool) -> None:
        if final:
            conn.execute("update documents set status = 'failed', error = %s, locked_at = null where id = %s", (message, doc_id))
        else:
            # Stays "processing" and is claimed again once the lock goes stale: a built-in pause before retrying.
            conn.execute("update documents set locked_at = now() where id = %s", (doc_id,))

def main() -> None:
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(message)s")
    dsn = os.environ.get("DATABASE_URL")
    root = os.environ.get("STORAGE_DIR")
    if not dsn or not root:
        sys.exit("Set DATABASE_URL and STORAGE_DIR (and DOCUMENTS_KEY). Run with --env-file ../../apps/web/.env.local.")
    worker = Worker(dsn, Storage(root, load_key(os.environ.get("DOCUMENTS_KEY"))), OcrConfig())

    def stop(*_: object) -> None:
        log.info("stopping after the current document")
        worker.stopping = True

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    worker.run()


if __name__ == "__main__":
    main()
