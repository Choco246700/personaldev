"""
A mailbox for development: an SMTP server on localhost that keeps every
email instead of delivering it. Each one is saved as .eml (opens in Mail)
and .html (opens in a browser), and links in it are printed, so a password
reset link is one click away.

    pnpm mailbox
"""

from __future__ import annotations

import os
import re
import time
from email import message_from_bytes, policy
from pathlib import Path


def mail_dir() -> Path:
    if os.environ.get("MAILBOX_DIR"):
        return Path(os.environ["MAILBOX_DIR"])
    storage = os.environ.get("STORAGE_DIR")
    return (Path(storage).parent / "mail") if storage else Path(".data/mail")


class Handler:
    def __init__(self, folder: Path):
        self.folder = folder
        self.folder.mkdir(parents=True, exist_ok=True)

    async def handle_DATA(self, server, session, envelope):  # noqa: N802 - aiosmtpd's name
        msg = message_from_bytes(envelope.content, policy=policy.default)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        slug = re.sub(r"[^a-z0-9]+", "-", str(msg["Subject"]).lower()).strip("-")[:50]
        base = self.folder / f"{stamp}-{slug}"
        base.with_suffix(".eml").write_bytes(envelope.content)
        html = msg.get_body(preferencelist=("html",))
        text = msg.get_body(preferencelist=("plain",))
        if html:
            base.with_suffix(".html").write_text(html.get_content())
        links = sorted(set(re.findall(r"https?://[^\s\"'<>]+", text.get_content() if text else "")))
        print(f"\n  To:      {', '.join(envelope.rcpt_tos)}\n  Subject: {msg['Subject']}\n  Saved:   {base}.html", flush=True)
        for link in links:
            print(f"  Link:    {link}", flush=True)
        return "250 Message accepted for delivery"


def main() -> None:
    try:
        from aiosmtpd.controller import Controller
    except ImportError:
        raise SystemExit("The development mailbox needs aiosmtpd: run `uv sync` in workers/background.")
    port = int(os.environ.get("MAILBOX_PORT", "1025"))
    folder = mail_dir().resolve()
    controller = Controller(Handler(folder), hostname="127.0.0.1", port=port)
    controller.start()
    print(f"Development mailbox on localhost:{port}. Emails are kept in {folder}, never delivered. Ctrl+C to stop.", flush=True)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        pass
    finally:
        controller.stop()


if __name__ == "__main__":
    main()
