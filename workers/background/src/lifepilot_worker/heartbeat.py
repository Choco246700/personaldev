"""
Tells the web app the worker is alive: every 30 seconds it writes the time
and what this worker does to `worker_status` (key "heartbeat"). The app warns
when it goes quiet, since emails, reminders while the app is closed and
document reading all wait for the worker.
"""

from __future__ import annotations

import json
import logging
import threading

import psycopg

log = logging.getLogger("lifepilot.heartbeat")

INTERVAL = 30.0


class Heartbeat:
    def __init__(self, dsn: str, stop: threading.Event, jobs: dict[str, bool], interval: float = INTERVAL):
        self.dsn = dsn
        self.stop = stop
        self.jobs = jobs
        self.interval = interval

    def beat(self, conn: psycopg.Connection) -> None:
        conn.execute(
            """
            insert into worker_status (key, value, updated_at) values ('heartbeat', %s, now())
            on conflict (key) do update set value = excluded.value, updated_at = now()
            """,
            (json.dumps(self.jobs),),
        )

    def run(self) -> None:
        while not self.stop.is_set():
            try:
                with psycopg.connect(self.dsn, autocommit=True) as conn:
                    while not self.stop.is_set():
                        self.beat(conn)
                        self.stop.wait(self.interval)
            except psycopg.OperationalError as e:
                log.warning("heartbeat: lost the database (%s); trying again", e)
                self.stop.wait(self.interval)
