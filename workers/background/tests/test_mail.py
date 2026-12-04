import os
import socket
import threading
from email import message_from_bytes, policy

import psycopg
import pytest
from aiosmtpd.controller import Controller
from psycopg.rows import dict_row

from lifepilot_mail.outbox import BACKOFF, MAX_ATTEMPTS, MailWorker
from lifepilot_mail.sender import SmtpConfig, build_message
from lifepilot_worker.mailbox import Handler as MailboxHandler

DSN = os.environ.get("TEST_DATABASE_URL", "postgres://localhost:5432/lifepilot_test")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Inbox:
    def __init__(self, reject: str | None = None):
        self.messages: list = []
        self.reject = reject

    async def handle_RCPT(self, server, session, envelope, address, rcpt_options):  # noqa: N802
        if self.reject and address.endswith(self.reject):
            return "550 5.1.1 No such user here"
        envelope.rcpt_tos.append(address)
        return "250 OK"

    async def handle_DATA(self, server, session, envelope):  # noqa: N802
        self.messages.append(message_from_bytes(envelope.content, policy=policy.default))
        return "250 OK"


@pytest.fixture
def smtp():
    inbox = Inbox(reject="@nowhere.test")
    port = free_port()
    c = Controller(inbox, hostname="127.0.0.1", port=port)
    c.start()
    yield inbox, SmtpConfig(host="127.0.0.1", port=port, security="none", user=None, password=None, from_addr="LifePilot <hello@lifepilot.test>", timeout=5)
    c.stop()


@pytest.fixture
def conn():
    try:
        c = psycopg.connect(DSN, autocommit=True, row_factory=dict_row, connect_timeout=3)
    except psycopg.OperationalError:
        pytest.skip("test database isn't available")
    c.execute("delete from email_outbox where user_id is null and to_address like '%%.test'")
    yield c
    c.execute("delete from email_outbox where user_id is null and to_address like '%%.test'")
    c.close()


def queue(conn, to: str, subject="Reset your LifePilot password") -> str:
    return conn.execute(
        "insert into email_outbox (to_address, kind, subject, text_body, html_body) values (%s, 'password_reset', %s, %s, %s) returning id",
        (to, subject, "Open https://app.test/reset?token=abc", "<p>Open <a href='https://app.test/reset?token=abc'>this</a></p>"),
    ).fetchone()["id"]


def row(conn, id_):
    return conn.execute("select * from email_outbox where id = %s", (id_,)).fetchone()


def test_message_has_text_html_and_automation_headers():
    cfg = SmtpConfig("h", 25, "none", None, None, "LifePilot <hello@lifepilot.test>")
    msg = build_message(cfg, to="ama@example.test", subject="Reminder: Call mum", text="Call mum", html="<p>Call mum</p>", app_url="https://app.test/")
    assert msg["Auto-Submitted"] == "auto-generated"
    assert msg["List-Unsubscribe"] == "<https://app.test/settings#notifications>"
    assert msg["Message-ID"].endswith("@lifepilot.test>")
    assert [p.get_content_type() for p in msg.iter_parts()] == ["text/plain", "text/html"]


def test_sends_queued_email_and_forgets_the_body(conn, smtp):
    inbox, cfg = smtp
    id_ = queue(conn, "ama@example.test")
    assert MailWorker(DSN, cfg, "https://app.test", threading.Event()).process_batch(conn) >= 1
    # Only this test's email: other tests may have left mail queued in the shared test database.
    [msg] = [m for m in inbox.messages if m["To"] == "ama@example.test"]
    assert msg["Subject"] == "Reset your LifePilot password"
    assert "token=abc" in msg.get_body(preferencelist=("plain",)).get_content()
    r = row(conn, id_)
    assert r["status"] == "sent" and r["sent_at"] is not None
    assert r["text_body"] is None and r["html_body"] is None, "reset links don't stay in the database"


def test_test_addresses_are_skipped_on_a_real_mail_server(conn, smtp):
    inbox, local = smtp
    # The same inbox, reached by a name that isn't localhost, stands in for a real provider like Gmail.
    real = SmtpConfig(host="mail.lifepilot.internal", port=local.port, security="none", user=None, password=None, from_addr=local.from_addr, timeout=5)
    worker = MailWorker(DSN, real, "https://app.test", threading.Event())
    ids = [queue(conn, a) for a in ("kofi@example.test", "ama@example.com", "x@sub.example.org", "esi@sample.invalid")]
    worker.process_batch(conn)
    for id_ in ids:
        r = row(conn, id_)
        assert r["status"] == "failed" and "reserved for testing" in r["error"]
        assert r["text_body"] is None
    assert inbox.messages == []
    assert not worker._undeliverable("me@gmail.com")
    assert not worker._undeliverable("me@examplecorp.com")
    # The local dev mailbox still catches them.
    assert not MailWorker(DSN, local, "https://app.test", threading.Event())._undeliverable("kofi@example.test")


def test_refused_address_fails_without_retrying(conn, smtp):
    _, cfg = smtp
    id_ = queue(conn, "ghost@nowhere.test")
    MailWorker(DSN, cfg, "https://app.test", threading.Event()).process_batch(conn)
    r = row(conn, id_)
    assert r["status"] == "failed"
    assert r["error"].startswith("550")


def test_server_down_retries_later_then_gives_up(conn):
    cfg = SmtpConfig("127.0.0.1", free_port(), "none", None, None, "LifePilot <hello@lifepilot.test>", timeout=2)
    worker = MailWorker(DSN, cfg, "https://app.test", threading.Event())
    id_ = queue(conn, "ama@example.test")
    worker.process_batch(conn)
    r = row(conn, id_)
    assert r["status"] == "queued" and r["attempts"] == 1
    assert "Couldn't connect" in r["error"]
    waited = conn.execute("select extract(epoch from not_before - now()) as s from email_outbox where id = %s", (id_,)).fetchone()["s"]
    assert BACKOFF[0] - 5 < waited <= BACKOFF[0]
    # Not picked up again before the pause is over.
    assert worker.process_batch(conn) == 0
    # On the last attempt it gives up.
    conn.execute("update email_outbox set attempts = %s, not_before = now() where id = %s", (MAX_ATTEMPTS - 1, id_))
    worker.process_batch(conn)
    assert row(conn, id_)["status"] == "failed"


def test_two_workers_never_send_the_same_email_twice(conn, smtp):
    inbox, cfg = smtp
    ids = [queue(conn, f"user{i}@example.test", subject=f"n{i}") for i in range(12)]
    stop = threading.Event()

    def drain():
        with psycopg.connect(DSN, autocommit=True, row_factory=dict_row) as c:
            w = MailWorker(DSN, cfg, "https://app.test", stop)
            while w.process_batch(c):
                pass

    threads = [threading.Thread(target=drain) for _ in range(3)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    subjects = [m["Subject"] for m in inbox.messages]
    assert sorted(subjects) == sorted(f"n{i}" for i in range(12))
    assert all(row(conn, i)["status"] == "sent" for i in ids)


def test_dev_mailbox_saves_messages(tmp_path):
    port = free_port()
    c = Controller(MailboxHandler(tmp_path), hostname="127.0.0.1", port=port)
    c.start()
    try:
        from lifepilot_mail.sender import SmtpSender

        cfg = SmtpConfig("127.0.0.1", port, "none", None, None, "LifePilot <hello@lifepilot.test>")
        with SmtpSender(cfg) as s:
            s.send(build_message(cfg, to="a@example.test", subject="Confirm your email", text="https://x.test/v", html="<b>hi</b>", app_url="https://x.test"))
    finally:
        c.stop()
    assert len(list(tmp_path.glob("*-confirm-your-email.eml"))) == 1
    assert list(tmp_path.glob("*.html"))[0].read_text() == "<b>hi</b>\n"
