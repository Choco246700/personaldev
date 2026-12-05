import os
import threading
import uuid

import psycopg
import pytest
from psycopg.rows import dict_row

from lifepilot_documents.jobs import DocumentWorker
from lifepilot_documents.reader import OcrConfig
from lifepilot_documents.sealed import DiskStore, Storage

DSN = os.environ.get("TEST_DATABASE_URL", "postgres://localhost:5432/lifepilot_test")


@pytest.fixture
def conn():
    try:
        c = psycopg.connect(DSN, autocommit=True, row_factory=dict_row, connect_timeout=3)
    except psycopg.OperationalError:
        pytest.skip("test database isn't available")
    user = f"readwait{uuid.uuid4().hex[:12]}"
    c.execute('insert into "user" (id, name, email) values (%s, %s, %s)', (user, "Reader", f"{user}@lifepilot.app"))
    c.user = user  # type: ignore[attr-defined]
    yield c
    c.execute('delete from "user" where id = %s', (user,))
    c.close()


def upload(conn, storage: Storage, text: str) -> str:
    doc_id = str(uuid.uuid4())
    key = f"{conn.user}/{doc_id.replace('-', '')}"
    storage.put(key, text.encode())
    conn.execute(
        """insert into documents (id, user_id, title, file_name, mime_type, size_bytes, sha256, storage_key)
           values (%s, %s, 'Lease', 'lease.txt', 'text/plain', %s, %s, %s)""",
        (doc_id, conn.user, len(text), uuid.uuid4().hex, key),
    )
    return doc_id


def test_reads_whats_waiting_then_stops(conn, tmp_path):
    # Other tests' leftovers would be read too; only this test's documents may be waiting.
    conn.execute("update documents set status = 'failed' where status in ('queued', 'processing')")
    storage = Storage(DiskStore(str(tmp_path)), os.urandom(32))
    a = upload(conn, storage, "Tenancy agreement. This lease renews on 12 March 2027.")
    b = upload(conn, storage, "Electricity bill. Payment due 3 January 2027.")
    worker = DocumentWorker(DSN, storage, OcrConfig(), threading.Event())

    assert worker.drain(time_limit=0) == 0  # out of time before starting: nothing claimed
    assert worker.drain(time_limit=60) == 2
    rows = {r["id"]: r for r in conn.execute("select id::text, status, findings from documents where user_id = %s", (conn.user,))}
    assert rows[a]["status"] == rows[b]["status"] == "ready"
    assert any(f["date"] == "2027-03-12" for f in rows[a]["findings"])
    assert worker.drain(time_limit=60) == 0  # nothing left
