"""
Reads uploaded documents.

Waits for uploads (Postgres LISTEN on `document_jobs`, with a poll as a
fallback), claims one queued document at a time with SKIP LOCKED so several
workers can run side by side, reads it, and stores what it found.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import replace

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .findings import find_dates, guess_category
from .reader import (
    OcrConfig,
    UnreadableDocument,
    choose_languages,
    installed_languages,
    read_document,
)
from .sealed import Storage

log = logging.getLogger("lifepilot.documents")

MAX_ATTEMPTS = 3
STALE_AFTER = "10 minutes"
POLL_SECONDS = 10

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
returning id, user_id, storage_key, mime_type, file_name, attempts, languages
"""

# A worker that died mid-document leaves it in `processing`; after the last attempt, give up on it.
ABANDON = f"""
update documents set status = 'failed', locked_at = null,
  error = 'Reading this document kept failing. Try again, or upload a clearer copy.'
where status = 'processing' and attempts >= {MAX_ATTEMPTS} and locked_at < now() - interval '{STALE_AFTER}'
"""


class DocumentWorker:
    def __init__(self, dsn: str, storage: Storage, ocr: OcrConfig, stop: threading.Event):
        self.dsn = dsn
        self.storage = storage
        self.ocr = ocr
        self.stop = stop
        self.installed: list[str] = []

    @property
    def stopping(self) -> bool:
        return self.stop.is_set()

    def publish_languages(self, conn: psycopg.Connection) -> None:
        """Tells the app which OCR languages are installed here, so Settings offers only those."""
        self.installed = installed_languages(self.ocr.command)
        conn.execute(
            """
            insert into worker_status (key, value, updated_at) values ('ocr_languages', %s, now())
            on conflict (key) do update set value = excluded.value, updated_at = now()
            """,
            (Jsonb(self.installed),),
        )
        log.info("documents: OCR languages installed: %s", ", ".join(self.installed) or "none")

    def run(self) -> None:
        with psycopg.connect(self.dsn, autocommit=True, row_factory=dict_row) as conn:
            conn.execute("listen document_jobs")
            self.publish_languages(conn)
            log.info("documents: ready")
            while not self.stopping:
                conn.execute(ABANDON)
                while not self.stopping and self.process_one(conn):
                    pass
                # Sleep until an upload is announced or the poll interval passes.
                for _ in conn.notifies(timeout=POLL_SECONDS, stop_after=1):
                    pass

    def drain(self, time_limit: float) -> int:
        """
        Reads what's waiting, then returns how many documents it handled. For
        hosting without a long-running worker, where a scheduled job calls this
        now and then. Stops starting new documents once `time_limit` seconds
        have passed; whatever is left waits for the next run.
        """
        deadline = time.monotonic() + time_limit
        handled = 0
        with psycopg.connect(self.dsn, autocommit=True, row_factory=dict_row) as conn:
            self.publish_languages(conn)
            conn.execute(ABANDON)
            while not self.stopping and time.monotonic() < deadline and self.process_one(conn):
                handled += 1
        return handled

    def process_one(self, conn: psycopg.Connection) -> bool:
        job = conn.execute(CLAIM).fetchone()
        if not job:
            return False
        doc_id = job["id"]
        started = time.monotonic()
        thumb_key = f"{job['storage_key']}.thumb"
        try:
            pref = conn.execute(
                "select data->>'dateOrder' as date_order, data->'documentLanguages' as languages from preferences where user_id = %s",
                (job["user_id"],),
            ).fetchone() or {}
            date_order = pref.get("date_order") or "DMY"
            # "Read again in…" wins; otherwise the account's languages; otherwise the server default.
            wanted = job["languages"] or pref.get("languages")
            languages = choose_languages(wanted if isinstance(wanted, list) else None, self.installed, self.ocr.languages)
            data = self.storage.get(job["storage_key"])
            result = read_document(data, job["mime_type"], replace(self.ocr, languages=languages))
            findings = [f.as_dict() for f in find_dates(result.text, date_order)]
            category = guess_category(result.text, job["file_name"])
            if result.preview:
                self.storage.put(thumb_key, result.preview)

            saved = conn.execute(
                """
                update documents set status = 'ready', text = %s, text_source = %s, page_count = %s,
                  findings = %s, suggested_category = %s, thumb_key = %s, ocr_languages = %s,
                  processed_at = now(), locked_at = null, error = null
                where id = %s
                returning id
                """,
                (result.text or None, result.source, result.page_count, Jsonb(findings), category,
                 thumb_key if result.preview else None,
                 languages if result.source in ("ocr", "mixed") else None, doc_id),
            ).fetchone()
            if not saved:  # deleted while we were reading it
                self.storage.remove(thumb_key)
            log.info("read %s: %s (%s), %d chars, %d dates, %.1fs", doc_id, result.source, languages, len(result.text),
                     len(findings), time.monotonic() - started)
        except UnreadableDocument as e:
            self.fail(conn, doc_id, str(e), final=True)
        except Exception:  # anything else may be temporary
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
