import os
import threading

import psycopg
import pytest

from lifepilot_worker.heartbeat import Heartbeat

DSN = os.environ.get("TEST_DATABASE_URL", "postgres://localhost:5432/lifepilot_test")


def test_heartbeat_records_time_and_jobs():
    try:
        conn = psycopg.connect(DSN, autocommit=True, connect_timeout=3)
    except psycopg.OperationalError:
        pytest.skip("test database isn't available")
    with conn:
        conn.execute("delete from worker_status where key = 'heartbeat'")
        hb = Heartbeat(DSN, threading.Event(), {"documents": True, "mail": False, "reminders": True})
        hb.beat(conn)
        hb.beat(conn)
        value, fresh = conn.execute("select value, updated_at > now() - interval '5 seconds' from worker_status where key = 'heartbeat'").fetchone()
        assert value == {"documents": True, "mail": False, "reminders": True}
        assert fresh
        conn.execute("delete from worker_status where key = 'heartbeat'")
