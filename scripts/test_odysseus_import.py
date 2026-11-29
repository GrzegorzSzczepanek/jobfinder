"""Run with: ~/odysseus/venv/bin/python -m unittest discover -s scripts -p 'test_*.py'
Uses a throwaway fake Odysseus database and a fake IMAP server, never the real ones."""
import email
import sqlite3
import stat
import tempfile
import unittest
from email import policy
from email.message import EmailMessage
from pathlib import Path
from unittest import mock

from cryptography.fernet import Fernet

import odysseus_import as m


def mail(sender, auth="mx.google.com; dmarc=pass header.from=x", html=None, text="hi", subject="s", mid="<1@x>"):
    msg = EmailMessage()
    msg["Authentication-Results"] = auth
    msg["From"], msg["Subject"], msg["Message-ID"] = sender, subject, mid
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
    return msg


class PureTests(unittest.TestCase):
    def test_classify_rejects_lookalike_domains(self):
        self.assertEqual(m.classify("jobalerts-noreply@linkedin.com"), "linkedin")
        self.assertIsNone(m.classify("messages-noreply@linkedin.com"))
        self.assertEqual(m.classify("alert@mail.pracuj.pl"), "board")
        self.assertEqual(m.classify("no-reply@acme.traffit.com"), "reply")
        for bad in ("a@evilpracuj.pl", "a@pracuj.pl.evil.com", "a@gmail.com", ""):
            self.assertIsNone(m.classify(bad), bad)

    def test_only_gmails_own_topmost_dmarc_result_counts(self):
        self.assertTrue(m.authentic(mail("a@pracuj.pl")))
        for auth in ("mx.google.com; dmarc=fail", "evil.com; dmarc=pass"):
            self.assertFalse(m.authentic(mail("a@pracuj.pl", auth=auth)), auth)
        forged = mail("a@pracuj.pl", auth="mx.google.com; dmarc=fail")
        forged["Authentication-Results"] = "mx.google.com; dmarc=pass"
        self.assertFalse(m.authentic(forged))

    def test_offer_links_keep_direct_https_offers_without_tracking(self):
        html = """<a href="https://www.pracuj.pl/praca/dev,oferta,123?utm=1"><b>Python | Dev</b></a>
        <a href="https://www.pracuj.pl/praca/dev,oferta,123"></a>
        <a href="https://justjoin.it/job-offer/acme-ai">AI</a>
        <a href="https://justjoin.it/settings">x</a><a href="http://justjoin.it/job-offer/y">x</a>
        <a href="https://evil.com/job-offer/z">x</a><a href="https://u@justjoin.it/job-offer/z">x</a>
        <a href="https://click.example.com/?u=https://justjoin.it/job-offer/t">x</a><a href="https://[bad">x</a>"""
        got = {o["url"]: o["title"] for o in m.offer_links(html)}
        self.assertEqual(got, {"https://www.pracuj.pl/praca/dev,oferta,123": "Python / Dev",
                               "https://justjoin.it/job-offer/acme-ai": "AI"})

    def test_set_env_keeps_other_lines_is_private_and_refuses_injection(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = Path(tmp) / ".env"
            env.write_text("A=1\nexport DEEPSEEK_API_KEY=old\n")
            m.set_env(env, {"DEEPSEEK_API_KEY": "sk-new-123456"})
            self.assertEqual(env.read_text(), "A=1\nDEEPSEEK_API_KEY=sk-new-123456\n")
            self.assertEqual(stat.S_IMODE(env.stat().st_mode), 0o600)
            with self.assertRaises(ValueError):
                m.set_env(env, {"DEEPSEEK_API_KEY": "abc12345\nEVIL=1"})

    def test_node_missing_raises_clear_error(self):
        with mock.patch.object(m.shutil, "which", return_value=None), \
                mock.patch.object(m.subprocess, "run") as run:
            with self.assertRaises(RuntimeError) as ctx:
                m.node("linkedin-watch.mjs")
        self.assertIn("node", str(ctx.exception).lower())
        run.assert_not_called()


class FakeImap:
    def __init__(self, messages):
        self.messages, self.calls = messages, []

    def __call__(self, *a, **k):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def login(self, user, password):
        self.calls.append(("login", user, password))

    def select(self, box, readonly=False):
        self.calls.append(("select", box, readonly))

    def uid(self, command, *args):
        if command == "search":
            return "OK", [b" ".join(str(i).encode() for i in range(len(self.messages)))]
        uid, what = args
        raw = self.messages[int(uid)].as_bytes()
        if "SIZE" in what:
            return "OK", [b"1 (RFC822.SIZE %d)" % len(raw)]
        self.calls.append(("fetch", what))
        return "OK", [(b"x", raw)]


class SyncTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "data").mkdir()
        key = Fernet.generate_key()
        (root / "data" / ".app_key").write_bytes(key)
        enc = lambda v: "enc:" + Fernet(key).encrypt(v.encode()).decode()
        db = sqlite3.connect(root / "data" / "app.db")
        db.execute("create table model_endpoints (base_url, api_key, is_enabled)")
        db.execute("create table email_accounts (imap_host, imap_port, imap_user, imap_password, enabled, is_default)")
        db.executemany("insert into model_endpoints values (?,?,?)", [
            ("https://api.deepseek.com/v1", enc("sk-deep-123456"), 1),
            ("https://api.moonshot.ai/v1", enc("sk-kimi-123456"), 1),
            ("https://openrouter.ai/api/v1", enc("sk-other-123456"), 1)])
        db.execute("insert into email_accounts values ('imap.test',993,'me@test',?,1,1)", (enc("app-password"),))
        db.commit()
        db.close()
        self.source = m.Odysseus(root)
        self.core = root / "career-ops"
        (self.core / "data").mkdir(parents=True)

    def tearDown(self):
        self.source.db.close()
        self.tmp.cleanup()

    def test_decrypts_only_the_two_providers(self):
        self.assertEqual(self.source.api_keys(),
                         {"DEEPSEEK_API_KEY": "sk-deep-123456", "MOONSHOT_API_KEY": "sk-kimi-123456"})

    def test_sync_is_read_only_routes_mail_and_does_not_repeat(self):
        imap = FakeImap([
            mail("a@pracuj.pl", html='<a href="https://www.pracuj.pl/praca/x,oferta,9">Dev</a>', mid="<a>"),
            mail("hr@acme.traffit.com", subject="Zaproszenie", mid="<b>"),
            mail("jobalerts-noreply@linkedin.com", mid="<c>"),
            mail("a@pracuj.pl", auth="mx.google.com; dmarc=fail", mid="<d>"),
            mail("friend@gmail.com", mid="<e>")])
        runs = []
        with mock.patch.object(m, "CAREER_OPS", self.core), mock.patch.object(m.imaplib, "IMAP4_SSL", imap), \
                mock.patch.object(m, "node", lambda *a: runs.append(a[0])):
            m.sync_mail(self.source, 7, dry_run=True)
            self.assertEqual(runs, [])
            self.assertFalse((self.core / "data" / "mail-state.json").exists())
            m.sync_mail(self.source, 7, dry_run=False)
            self.assertEqual(runs, ["linkedin-watch.mjs", "--input-type=module", "paste-reply.mjs"])
            runs.clear()
            m.sync_mail(self.source, 7, dry_run=False)
            self.assertEqual(runs, [])
        self.assertIn(("select", "INBOX", True), imap.calls)
        self.assertEqual({c[1] for c in imap.calls if c[0] == "fetch"}, {"(BODY.PEEK[])"})


if __name__ == "__main__":
    unittest.main()
