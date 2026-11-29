#!/usr/bin/env python3
"""Reuse the API keys and mailbox already configured in a local Odysseus install.

  ~/odysseus/venv/bin/python scripts/odysseus_import.py keys
  ~/odysseus/venv/bin/python scripts/odysseus_import.py mail [--days 14] [--dry-run]

Secrets are decrypted in memory only. Keys go to career-ops/.env (0600), the mail password
is never stored or printed, and the mailbox is opened read-only (messages stay unread).
"""
import argparse
import datetime as dt
import email
import email.utils
import imaplib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
from email import policy
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

CAREER_OPS = Path(__file__).resolve().parent.parent / "career-ops"
IMAP_TIMEOUT = 60
MAX_MESSAGE_BYTES = 2_000_000
MAX_REPLY_TEXT = 20_000
KEY_HOSTS = {"api.deepseek.com": "DEEPSEEK_API_KEY", "api.moonshot.ai": "MOONSHOT_API_KEY"}
LINKEDIN_ALERTS = {"jobalerts-noreply@linkedin.com", "jobs-noreply@linkedin.com", "jobs-listings@linkedin.com"}
# Job board domain -> what the path of a single offer looks like.
BOARDS = {
    "pracuj.pl": r",oferta,\d+",
    "justjoin.it": r"^/(job-offer|offers)/.+",
    "nofluffjobs.com": r"/job/.+",
    "theprotocol.it": r"(,oferta,|/szczegoly/praca/).+",
    "bulldogjob.pl": r"^/companies/jobs/\d+-",
    "rocketjobs.pl": r"^/(oferta-pracy|job-offer)/.+",
    "solid.jobs": r"^/offer/\d+",
}
ATS = ("traffit.com", "erecruiter.pl", "greenhouse.io", "greenhouse-mail.io", "lever.co", "recruitee.com",
       "teamtailor.com", "teamtailor-mail.com", "workablemail.com", "smartrecruiters.com", "ashbyhq.com",
       "myworkday.com", "peopleforce.io", "recruitify.ai", "elevato.net")


def under(host, domain):
    return host == domain or host.endswith("." + domain)


def classify(address):
    """'linkedin', 'board', 'reply' or None for a sender address."""
    address = address.lower().strip()
    host = address.rpartition("@")[2]
    if address in LINKEDIN_ALERTS:
        return "linkedin"
    if any(under(host, d) for d in BOARDS):
        return "board"
    if any(under(host, d) for d in ATS):
        return "reply"
    return None


def authentic(message):
    """DMARC pass as recorded by Gmail itself; its header is the topmost one."""
    first = str(message.get_all("Authentication-Results", [""])[0]).strip()
    return first.startswith("mx.google.com;") and re.search(r"\bdmarc=pass\b", first) is not None


class _Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self._href, self._text = [], None, []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self._href, self._text = dict(attrs).get("href"), []

    def handle_data(self, data):
        if self._href:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self._href:
            self.links.append((self._href, " ".join(" ".join(self._text).split())))
            self._href = None


def offer_links(html):
    """Direct offer links only. Tracking redirects are never followed."""
    parser = _Links()
    parser.feed(html)
    found = {}
    for href, text in parser.links:
        try:
            url = urlsplit(href)
            host = (url.hostname or "").lower()
        except ValueError:
            continue
        if url.scheme != "https" or url.username or re.search(r"[\s|]", href):
            continue
        for domain, path in BOARDS.items():
            if under(host, domain) and re.search(path, url.path):
                clean = urlunsplit(("https", host, url.path, "", ""))
                title = text.replace("|", "/")[:150]
                if clean not in found or len(title) > len(found[clean]):
                    found[clean] = title
    return [{"url": u, "title": t or "(oferta z maila)", "company": "?", "location": "", "source": "mail"}
            for u, t in found.items()]


def body(message, kind):
    part = message.get_body(preferencelist=(kind,))
    try:
        return part.get_content() if part else ""
    except (LookupError, ValueError):
        return ""


def write_private(path, text):
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as fh:
        fh.write(text)
    os.replace(tmp, path)


def set_env(path, values):
    lines = path.read_text().splitlines() if path.exists() else []
    for name, value in values.items():
        if not re.fullmatch(r"[A-Za-z0-9._-]{8,300}", value):
            raise ValueError(f"{name} does not look like an API key")
        lines = [l for l in lines if not re.match(rf"\s*(export\s+)?{name}\s*=", l)]
        lines.append(f"{name}={value}")
    write_private(path, "\n".join(lines) + "\n")


class Odysseus:
    def __init__(self, root):
        from cryptography.fernet import Fernet  # ships with the Odysseus venv

        self.db = sqlite3.connect(f"file:{root / 'data' / 'app.db'}?mode=ro", uri=True)
        self.fernet = Fernet((root / "data" / ".app_key").read_bytes())

    def decrypt(self, value):
        if value and value.startswith("enc:"):
            return self.fernet.decrypt(value[4:].encode()).decode()
        return value or ""

    def api_keys(self):
        keys = {}
        for url, secret in self.db.execute("select base_url, api_key from model_endpoints where is_enabled = 1"):
            name = KEY_HOSTS.get(urlsplit(url).hostname)
            if name and secret and name not in keys:
                keys[name] = self.decrypt(secret)
        return keys

    def mailbox(self):
        rows = self.db.execute(
            "select imap_host, imap_port, imap_user, imap_password from email_accounts "
            "where enabled = 1 order by is_default desc").fetchall()
        if not rows:
            raise SystemExit("Odysseus has no enabled mail account")
        host, port, user, password = rows[0]
        return host, int(port or 993), user, self.decrypt(password)


def node(*args):
    executable = shutil.which("node")
    if not executable:
        raise RuntimeError("Node.js executable 'node' was not found on PATH; install Node.js or add it to PATH")
    subprocess.run([executable, *args], cwd=CAREER_OPS, check=True)


def _load_seen(state_file):
    return set(json.loads(state_file.read_text())) if state_file.exists() else set()


def _save_seen(state_file, seen):
    write_private(state_file, json.dumps(sorted(seen)))


def _classify_message(uid, message, seen):
    """Return (sender, kind, key) or None when the message should be skipped."""
    sender = email.utils.parseaddr(str(message.get("From", "")))[1]
    kind = classify(sender)
    key = str(message.get("Message-ID") or f"uid-{uid.decode()}")
    if not kind or key in seen:
        return None
    return sender, kind, key


def _route_message(kind, uid, sender, message, raw, alerts, offers, replies):
    """File a classified message; return whether a board mail had no offer links."""
    if kind == "linkedin":
        alerts.append((uid.decode(), raw))
    elif kind == "board":
        found = offer_links(body(message, "html"))
        offers += found
        return not found
    else:
        text = body(message, "plain") or re.sub(r"<[^>]+>", " ", body(message, "html"))
        subject = " ".join(str(message.get("Subject", "")).split())
        replies.append((sender, subject, text[:MAX_REPLY_TEXT]))
    return False


def _collect_mail(imap, since, seen):
    offers, replies, alerts, no_links, rejected = [], [], [], 0, 0
    ids = []
    for domain in ["linkedin.com", *BOARDS, *ATS]:
        _, data = imap.uid("search", "SINCE", since, "FROM", f'"{domain}"')
        ids += data[0].split()
    for uid in dict.fromkeys(ids):
        _, data = imap.uid("fetch", uid, "(RFC822.SIZE)")
        size = re.search(rb"RFC822\.SIZE (\d+)", data[0])
        if not size or int(size.group(1)) > MAX_MESSAGE_BYTES:
            continue
        _, data = imap.uid("fetch", uid, "(BODY.PEEK[])")
        raw = data[0][1]
        message = email.message_from_bytes(raw, policy=policy.default)
        classified = _classify_message(uid, message, seen)
        if not classified:
            continue
        sender, kind, key = classified
        if not authentic(message):
            rejected += 1
            continue
        seen.add(key)
        no_links += _route_message(kind, uid, sender, message, raw, alerts, offers, replies)
    return offers, replies, alerts, no_links, rejected


def sync_mail(source, days, dry_run):
    state_file = CAREER_OPS / "data" / "mail-state.json"
    seen = _load_seen(state_file)
    since = (dt.date.today() - dt.timedelta(days=days)).strftime("%d-%b-%Y")
    host, port, user, password = source.mailbox()

    with imaplib.IMAP4_SSL(host, port, timeout=IMAP_TIMEOUT) as imap:
        imap.login(user, password)
        imap.select("INBOX", readonly=True)
        offers, replies, alerts, no_links, rejected = _collect_mail(imap, since, seen)

    print(f"alerty LinkedIn: {len(alerts)}, linki z portali: {len(offers)}, maile z systemów rekrutacyjnych: {len(replies)}")
    print(f"maile z portali bez bezpośrednich linków: {no_links}, odrzucone (brak DMARC): {rejected}")
    for sender, subject, _ in replies:
        print(f"  odpowiedź: {sender} | {subject[:100]}")
    if dry_run:
        return

    if alerts:
        folder = CAREER_OPS / "data" / "linkedin-alerts"
        folder.mkdir(parents=True, exist_ok=True)
        for uid, raw in alerts:
            (folder / f"gmail-{uid}.eml").write_bytes(raw)
        node("linkedin-watch.mjs")
    with tempfile.TemporaryDirectory() as tmp:
        if offers:
            leads = Path(tmp) / "leads.json"
            leads.write_text(json.dumps(offers))
            node("--input-type=module", "-e",
                 "import { readFileSync } from 'node:fs'; import { appendToPipeline } from './scan.mjs';"
                 "await appendToPipeline(JSON.parse(readFileSync(process.argv[1], 'utf8')));", str(leads))
        for sender, subject, text in replies:
            mail = Path(tmp) / "reply.txt"
            mail.write_text(f"Subject: {subject}\nFrom: {sender}\n\n{text}")
            node("paste-reply.mjs", "--file", str(mail))
    # Saved last, so a failed import is retried on the next run.
    _save_seen(state_file, seen)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("what", choices=["keys", "mail"])
    parser.add_argument("--odysseus", type=Path, default=Path.home() / "odysseus")
    parser.add_argument("--days", type=int, default=14)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    source = Odysseus(args.odysseus)
    if args.what == "mail":
        sync_mail(source, args.days, args.dry_run)
        return
    keys = source.api_keys()
    if not keys:
        raise SystemExit("No DeepSeek or Kimi key found in Odysseus")
    if not args.dry_run:
        set_env(CAREER_OPS / ".env", keys)
    print(("znalezione" if args.dry_run else "zapisane") + ": " + ", ".join(sorted(keys)))


if __name__ == "__main__":
    main()
