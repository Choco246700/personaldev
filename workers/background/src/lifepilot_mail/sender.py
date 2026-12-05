"""
Sends email over SMTP with Python's standard library.

Works with any SMTP server: the local development mailbox, a Gmail or
Outlook account (with an app password), or a paid provider later on.
Switching is only a change of environment variables.
"""

from __future__ import annotations

import os
import re
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr
from typing import Self


class PermanentFailure(Exception):
    """The server refused this message for good (unknown address, rejected content)."""


class TemporaryFailure(Exception):
    """Worth trying again later (server down, busy, rate-limited, or our login failed)."""


@dataclass(frozen=True)
class SmtpConfig:
    host: str
    port: int
    security: str  # "starttls" | "ssl" | "none"
    user: str | None
    password: str | None
    from_addr: str
    timeout: float = 20.0

    @classmethod
    def from_env(cls) -> SmtpConfig | None:
        host = os.environ.get("SMTP_HOST", "").strip()
        if not host:
            return None
        security = os.environ.get("SMTP_SECURITY", "starttls").strip().lower()
        default_port = {"ssl": 465, "starttls": 587}.get(security, 25)
        user = os.environ.get("SMTP_USER") or None
        return cls(
            host=host,
            port=int(os.environ.get("SMTP_PORT") or default_port),
            security=security,
            user=user,
            password=os.environ.get("SMTP_PASSWORD") or None,
            from_addr=os.environ.get("SMTP_FROM") or (f"LifePilot <{user}>" if user else "LifePilot <lifepilot@localhost>"),
        )


def build_message(cfg: SmtpConfig, *, to: str, subject: str, text: str | None, html: str | None, app_url: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = cfg.from_addr
    msg["To"] = to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    domain = parseaddr(cfg.from_addr)[1].rpartition("@")[2] or "localhost"
    msg["Message-ID"] = make_msgid(domain=domain)
    # Tells mail servers and auto-responders this was sent by software, so they don't reply.
    msg["Auto-Submitted"] = "auto-generated"
    msg["List-Unsubscribe"] = f"<{app_url.rstrip('/')}/settings#notifications>"
    msg.set_content(text or "")
    if html:
        msg.add_alternative(html, subtype="html")
    return msg


# Some servers answer a sending limit with a 5xx code ("550 5.4.5 Daily sending quota exceeded").
_LIMIT = re.compile(r"quota|limit|rate|too many|try again", re.IGNORECASE)


def _classify(code: int, message: str) -> Exception:
    if 500 <= code < 600 and not _LIMIT.search(message):
        return PermanentFailure(message)
    return TemporaryFailure(message)


class SmtpSender:
    """One connection, opened on first use and reused for a batch."""

    def __init__(self, cfg: SmtpConfig):
        self.cfg = cfg
        self.conn: smtplib.SMTP | None = None

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        if self.conn:
            try:
                self.conn.quit()
            except smtplib.SMTPException:
                pass
            except OSError:
                pass
            self.conn = None

    def _connect(self) -> smtplib.SMTP:
        cfg = self.cfg
        try:
            if cfg.security == "ssl":
                conn: smtplib.SMTP = smtplib.SMTP_SSL(cfg.host, cfg.port, timeout=cfg.timeout, context=ssl.create_default_context())
            else:
                conn = smtplib.SMTP(cfg.host, cfg.port, timeout=cfg.timeout)
                if cfg.security == "starttls":
                    conn.starttls(context=ssl.create_default_context())
            if cfg.user and cfg.password:
                conn.login(cfg.user, cfg.password)
            return conn
        except smtplib.SMTPAuthenticationError as e:
            raise TemporaryFailure(
                "The mail server refused the login. Check SMTP_USER and SMTP_PASSWORD (for Gmail, use an app password)."
            ) from e
        except (OSError, smtplib.SMTPException) as e:
            raise TemporaryFailure(f"Couldn't connect to the mail server {cfg.host}:{cfg.port}: {e}") from e

    def send(self, msg: EmailMessage) -> None:
        if self.conn is None:
            self.conn = self._connect()
        try:
            self.conn.send_message(msg)
        except smtplib.SMTPRecipientsRefused as e:
            code, reason = next(iter(e.recipients.values()))
            raise _classify(code, f"{code} {reason.decode(errors='replace')}") from e
        except smtplib.SMTPResponseException as e:
            message = f"{e.smtp_code} {e.smtp_error.decode(errors='replace') if isinstance(e.smtp_error, bytes) else e.smtp_error}"
            self.conn = None  # the session may be unusable now
            raise _classify(e.smtp_code, message) from e
        except (OSError, smtplib.SMTPException) as e:
            self.conn = None
            raise TemporaryFailure(f"Lost the connection to the mail server: {e}") from e
