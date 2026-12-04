"""
LifePilot's background worker: reads uploaded documents, sends email, and
keeps reminders firing when nobody has the app open. One process, one thread
per job; run several processes and they share the work safely.

    pnpm worker      (from the repository root)
"""

from __future__ import annotations

import logging
import os
import signal
import sys
import threading

from lifepilot_documents.jobs import DocumentWorker
from lifepilot_documents.reader import OcrConfig
from lifepilot_documents.sealed import Storage, load_key, store_from_env
from lifepilot_mail.outbox import MailWorker
from lifepilot_mail.sender import SmtpConfig

from .heartbeat import Heartbeat
from .ticker import Ticker

log = logging.getLogger("lifepilot")


def main() -> None:
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(message)s")
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        sys.exit("Set DATABASE_URL (and DOCUMENTS_KEY, and STORAGE_DIR or the S3_ settings). From the repository root, `pnpm worker` loads apps/web/.env.local.")
    store = store_from_env()
    log.info("documents: files are stored %s", f"in the bucket {store.bucket}" if store.kind == "s3" else f"in {store.root}")
    app_url = os.environ.get("APP_URL") or os.environ.get("BETTER_AUTH_URL") or "http://localhost:3000"
    stop = threading.Event()

    jobs: list[tuple[str, object]] = [
        ("documents", DocumentWorker(dsn, Storage(store, load_key(os.environ.get("DOCUMENTS_KEY"))), OcrConfig(), stop)),
        ("mail", MailWorker(dsn, SmtpConfig.from_env(), app_url, stop)),
    ]
    secret = os.environ.get("WORKER_SECRET")
    if secret:
        jobs.append(("ticker", Ticker(app_url, secret, stop)))
    else:
        log.warning("WORKER_SECRET isn't set, so reminders aren't fired or emailed while the app is closed.")

    # What this worker does, for the app's status check: mail needs SMTP settings, reminders need the shared secret.
    jobs.append(("heartbeat", Heartbeat(dsn, stop, {"documents": True, "mail": SmtpConfig.from_env() is not None, "reminders": bool(secret)})))

    def run(name: str, job: object) -> None:
        try:
            job.run()  # type: ignore[attr-defined]
        except Exception:
            log.exception("%s stopped with an error; stopping the worker so it can be restarted", name)
            stop.set()

    threads = [threading.Thread(target=run, args=job, name=job[0], daemon=True) for job in jobs]

    def on_signal(*_: object) -> None:
        log.info("stopping")
        stop.set()

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)
    for t in threads:
        t.start()
    while not stop.wait(1):
        pass
    for t in threads:
        t.join(timeout=20)
    # A job that crashed exits non-zero, so a process manager restarts the worker.
    sys.exit(0 if all(not t.is_alive() for t in threads) else 1)


if __name__ == "__main__":
    main()
