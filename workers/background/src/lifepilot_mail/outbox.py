"""
Delivers queued emails.

The web app writes each email to `email_outbox` and notifies `email_jobs`.
This loop claims a batch with SKIP LOCKED, sends it over one SMTP
connection, and records the outcome. Temporary failures are retried with
growing pauses; a refused address is marked failed straight away. Bodies are
cleared once an email is sent, so reset links don't stay in the database.
"""

from __future__ import annotations

import logging
import threading

import psycopg
from psycopg.rows import dict_row

from .sender import (
    PermanentFailure,
    SmtpConfig,
    SmtpSender,
    TemporaryFailure,
    build_message,
)

log = logging.getLogger("lifepilot.mail")

# Domains reserved for examples and testing (RFC 2606, RFC 6761): mail to them can't be delivered.
RESERVED_TLDS = (".test", ".example", ".invalid", ".localhost")
RESERVED_DOMAINS = {"example.com", "example.net", "example.org"}
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}

BATCH = 20
POLL_SECONDS = 15
# Pause before each retry, in seconds: 1 min, 5 min, 30 min, 2 h, 6 h. Then give up.
BACKOFF = [60, 300, 1800, 7200, 21600]
MAX_ATTEMPTS = len(BACKOFF) + 1

CLAIM = f"""
update email_outbox set status = 'sending', locked_at = now(), attempts = attempts + 1
where id in (
  select id from email_outbox
  where (status = 'queued' and not_before <= now())
     or (status = 'sending' and locked_at < now() - interval '10 minutes')
  order by not_before
  for update skip locked
  limit {BATCH}
)
returning id, to_address, subject, text_body, html_body, kind, attempts
"""


class MailWorker:
    def __init__(self, dsn: str, cfg: SmtpConfig | None, app_url: str, stop: threading.Event):
        self.dsn = dsn
        self.cfg = cfg
        self.app_url = app_url
        self.stop = stop

    def run(self) -> None:
        if not self.cfg:
            log.warning("mail: SMTP_HOST isn't set, so emails stay queued until it is. See apps/web/.env.example.")
            return
        with psycopg.connect(self.dsn, autocommit=True, row_factory=dict_row) as conn:
            conn.execute("listen email_jobs")
            log.info("mail: ready, sending through %s:%s", self.cfg.host, self.cfg.port)
            while not self.stop.is_set():
                while not self.stop.is_set() and self.process_batch(conn):
                    pass
                for _ in conn.notifies(timeout=POLL_SECONDS, stop_after=1):
                    pass

    def process_batch(self, conn: psycopg.Connection) -> int:
        assert self.cfg
        rows = conn.execute(CLAIM).fetchall()
        if not rows:
            return 0
        deliverable = []
        for row in rows:
            if self._undeliverable(row["to_address"]):
                # A real mail server would only bounce it back to the sender's own inbox.
                log.info("mail: skipped %s to %s: test address", row["kind"], _mask(row["to_address"]))
                conn.execute(
                    "update email_outbox set status = 'failed', error = %s, locked_at = null, text_body = null, html_body = null where id = %s",
                    ("Not sent: the address is on a domain reserved for testing, which can't receive email.", row["id"]),
                )
            else:
                deliverable.append(row)
        if not deliverable:
            return len(rows)
        with SmtpSender(self.cfg) as sender:
            for row in deliverable:
                try:
                    msg = build_message(self.cfg, to=row["to_address"], subject=row["subject"], text=row["text_body"], html=row["html_body"], app_url=self.app_url)
                    sender.send(msg)
                except PermanentFailure as e:
                    log.warning("mail: %s to %s refused: %s", row["kind"], _mask(row["to_address"]), e)
                    conn.execute(
                        "update email_outbox set status = 'failed', error = %s, locked_at = null, text_body = null, html_body = null where id = %s",
                        (str(e)[:500], row["id"]),
                    )
                except TemporaryFailure as e:
                    self._retry_later(conn, row, str(e))
                except Exception as e:  # a bad row shouldn't stop the batch
                    log.exception("mail: couldn't send %s", row["id"])
                    self._retry_later(conn, row, f"Unexpected error: {e}")
                else:
                    conn.execute(
                        "update email_outbox set status = 'sent', sent_at = now(), locked_at = null, error = null, text_body = null, html_body = null where id = %s",
                        (row["id"],),
                    )
                    log.info("mail: sent %s to %s", row["kind"], _mask(row["to_address"]))
        return len(rows)

    def _undeliverable(self, address: str) -> bool:
        """
        Addresses on reserved test domains, such as local test accounts at
        example.test. Sent through a real mail server they only bounce back
        to the sending inbox; the local dev mailbox still gets them.
        """
        assert self.cfg
        if self.cfg.host.lower() in LOCAL_HOSTS:
            return False
        domain = address.rpartition("@")[2].strip().lower().rstrip(".")
        if any(domain == d or domain.endswith(f".{d}") for d in RESERVED_DOMAINS):
            return True
        return any(domain == t[1:] or domain.endswith(t) for t in RESERVED_TLDS)

    def _retry_later(self, conn: psycopg.Connection, row: dict, error: str) -> None:
        attempts = row["attempts"]
        if attempts >= MAX_ATTEMPTS:
            log.error("mail: giving up on %s after %d attempts: %s", row["id"], attempts, error)
            conn.execute(
                "update email_outbox set status = 'failed', error = %s, locked_at = null, text_body = null, html_body = null where id = %s",
                (error[:500], row["id"]),
            )
            return
        pause = BACKOFF[attempts - 1]
        log.warning("mail: %s to %s will retry in %ds: %s", row["kind"], _mask(row["to_address"]), pause, error)
        conn.execute(
            "update email_outbox set status = 'queued', error = %s, locked_at = null, not_before = now() + make_interval(secs => %s) where id = %s",
            (error[:500], pause, row["id"]),
        )


def _mask(address: str) -> str:
    """Logs show enough to recognise an address without printing it whole."""
    name, _, domain = address.partition("@")
    return f"{name[:2]}***@{domain}"
