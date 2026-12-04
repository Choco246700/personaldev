"""
Asks the web app, every 30 seconds, to fire reminders nobody saw in the app
and queue their emails. The firing rules (repeats, event reminders, quiet
hours) live in one place, the web app; this is only the clock.
"""

from __future__ import annotations

import json
import logging
import threading
import urllib.error
import urllib.request

log = logging.getLogger("lifepilot.ticker")


class Ticker:
    def __init__(self, app_url: str, secret: str, stop: threading.Event, interval: float = 30.0):
        self.url = f"{app_url.rstrip('/')}/api/internal/tick"
        self.secret = secret
        self.stop = stop
        self.interval = interval
        self.failures = 0

    def run(self) -> None:
        log.info("ticker: checking for due reminders every %ds", self.interval)
        while not self.stop.is_set():
            self.tick()
            self.stop.wait(self.interval)

    def tick(self) -> dict | None:
        req = urllib.request.Request(self.url, method="POST", headers={"Authorization": f"Bearer {self.secret}", "User-Agent": "lifepilot-worker"})
        try:
            with urllib.request.urlopen(req, timeout=20) as res:
                result = json.loads(res.read() or b"{}")
        except urllib.error.HTTPError as e:
            self._failed(f"the web app answered {e.code}" + (" (WORKER_SECRET differs between the web app and the worker)" if e.code == 401 else ""))
            return None
        except (urllib.error.URLError, OSError, ValueError) as e:
            self._failed(f"couldn't reach {self.url}: {e}")
            return None
        if self.failures:
            log.info("ticker: reaching the web app again")
        self.failures = 0
        if result.get("fired"):
            log.info("ticker: fired %s reminders, queued %s emails", result.get("fired"), result.get("emailed"))
        return result

    def _failed(self, why: str) -> None:
        self.failures += 1
        # Say it once, then once every ~5 minutes, rather than every 30 seconds.
        if self.failures == 1 or self.failures % 10 == 0:
            log.warning("ticker: %s", why)
