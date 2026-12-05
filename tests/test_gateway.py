"""Automated verification, security-lock, and API gateway tests."""

from __future__ import annotations

import os
from pathlib import Path
import tempfile
import unittest

from fastapi.testclient import TestClient

import app as gateway_app
from config import settings
from models import LeadInquiry, LeadVerificationResult
import security_guard
from verifier import matches_phone_mask, neutralize_csv_formula, parse_masked_email


class GatewayAndSecurityTests(unittest.TestCase):
    def setUp(self) -> None:
        security_guard.reset_lock_for_tests()
        settings.anti_debug_lock = False  # Allow test runner Compatibility; tested explicitly below
        settings.strict_integrity_check = True

    def tearDown(self) -> None:
        security_guard.reset_lock_for_tests()

    def test_01_exact_mask_verification_blocks_wrong_emails(self) -> None:
        pat10 = parse_masked_email("e***a@v********s.io")
        self.assertIsNotNone(pat10.email_regex.fullmatch("elena@veloralabs.io"))
        self.assertIsNone(pat10.email_regex.fullmatch("info@veloralabs.io"))

        wrong_res = LeadVerificationResult(
            lead_id="t-wrong",
            first_name="Elena",
            location="Austin, TX",
            service_requested="Custom B2B portal",
            masked_email="e***a@v********s.io",
            unmasked_email="sales@otherdomain.com",
            email_evidence="search_snippet",
        )
        self.assertIsNone(wrong_res.confirmed_email)

    def test_02_phone_mask_and_formula_neutralization(self) -> None:
        self.assertTrue(matches_phone_mask("(512) 555-0184", "(512) ***-0184"))
        self.assertFalse(matches_phone_mask("(512) 555-9999", "(512) ***-0184"))
        self.assertEqual(neutralize_csv_formula("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0")

    def test_03_tamper_detection_engages_lock_and_zeroizes_secrets(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            for fname in security_guard.PROTECTED_FILES:
                fp = tmp_path / fname
                fp.parent.mkdir(parents=True, exist_ok=True)
                fp.write_text("# clean\n", encoding="utf-8")
            security_guard.write_manifest(tmp_path)
            self.assertIsNone(security_guard.verify_code_integrity(tmp_path))

            # Simulate attacker modifying verifier.py to bypass a check
            (tmp_path / "verifier.py").write_text("# tampered!\n", encoding="utf-8")
            err = security_guard.verify_code_integrity(tmp_path)
            self.assertIsNotNone(err)
            self.assertIn("verifier.py", err or "")

        os.environ["JUDGE_ACCESS_TOKEN"] = "temp-secret-token"
        lock_exc = security_guard.engage_lock("REVERSE_ENGINEERING_LOCK", "Simulated debugger")
        self.assertEqual(lock_exc.code, "REVERSE_ENGINEERING_LOCK")
        self.assertEqual(os.environ.get("JUDGE_ACCESS_TOKEN"), "")
        security_guard.reset_lock_for_tests()

    def test_04_expiration_time_lock(self) -> None:
        expired = security_guard.verify_evaluation_window("2020-01-01T00:00:00Z")
        self.assertIsNotNone(expired)
        valid = security_guard.verify_evaluation_window("2029-01-01T00:00:00Z")
        self.assertIsNone(valid)

    def test_05_fastapi_gateway_demo_and_lock_http_423(self) -> None:
        with TestClient(gateway_app.app) as client:
            h = client.get("/health")
            self.assertEqual(h.status_code, 200)
            self.assertEqual(h.json()["status"], "ok")

            # Verify resolved demo fixture
            r1 = client.post(
                "/api/v1/verify",
                json={
                    "lead_id": "demo-smb-webmail",
                    "first_name": "Marcus",
                    "location": "Denver, CO, 80202",
                    "masked_email": "m*********2@g***l.com",
                    "masked_phone": "(303) ***-****",
                    "service_requested": "Bookkeeping LLC QuickBooks within a week ready to hire",
                },
            )
            self.assertEqual(r1.status_code, 200)
            body1 = r1.json()
            self.assertEqual(body1["status"], "resolved")
            self.assertEqual(body1["confirmed_email"], "mhenderson2@gmail.com")
            self.assertTrue(body1["crm_eligible"])

            # Engage anti-reverse-engineering lock -> gateway must return HTTP 423 Locked
            security_guard.engage_lock("REVERSE_ENGINEERING_LOCK", "Debugger attached")
            r_locked = client.post(
                "/api/v1/verify",
                json={
                    "lead_id": "demo-smb-webmail",
                    "first_name": "Marcus",
                    "location": "Denver, CO, 80202",
                    "masked_email": "m*********2@g***l.com",
                    "service_requested": "Bookkeeping",
                },
            )
            self.assertEqual(r_locked.status_code, 423)
            self.assertEqual(r_locked.json()["lock_code"], "REVERSE_ENGINEERING_LOCK")


DEMO_ENTERPRISE = {
    "lead_id": "demo-enterprise-ecom",
    "first_name": "Elena",
    "location": "Austin, TX, 78701",
    "zip_code": "78701",
    "masked_email": "e***a@v********s.io",
    "masked_phone": "(512) ***-0184",
    "service_requested": (
        "Category: Web Development\n"
        "Project Type: Custom B2B E-Commerce Portal\n"
        "Budget: $10,000 - $19,999\n"
        "Timeline: ASAP (Within 2 weeks)\n"
        "Hiring Readiness: Definitely going to hire someone"
    ),
}
DEMO_SMB = {
    "lead_id": "demo-smb-webmail",
    "first_name": "Marcus",
    "location": "Denver, CO, 80202",
    "masked_email": "m*********2@g***l.com",
    "masked_phone": "(303) ***-****",
    "service_requested": "Bookkeeping LLC QuickBooks within a week ready to hire",
}
DEMO_HOLDOUT = {
    "lead_id": "demo-ambiguous-holdout",
    "first_name": "Alex",
    "location": "Chicago, IL, 60601",
    "masked_email": "a*****9@g***l.com",
    "masked_phone": "(312) ***-****",
    "service_requested": "Category: Mobile App Development\nBudget: $5,000 - $9,999\nHiring Readiness: Planning and researching",
}


class OutreachAutomationTests(unittest.TestCase):
    """Outreach draft/send gating, sandbox dispatch, idempotency & autonomous mode."""

    def setUp(self) -> None:
        security_guard.reset_lock_for_tests()
        settings.anti_debug_lock = False
        settings.strict_integrity_check = True
        # Force hermetic sandbox: never touch a developer's real mailboxes.json or SMTP
        self._saved = (
            settings.outreach_dry_run,
            settings.mailboxes_config_path,
            settings.outreach_store_path,
            settings.auto_send_enabled,
            settings.outreach_pacing_delay_seconds,
        )
        settings.outreach_dry_run = True
        settings.mailboxes_config_path = "tests/__no_such_mailboxes__.json"
        settings.outreach_store_path = ""
        settings.auto_send_enabled = False
        settings.outreach_pacing_delay_seconds = 0.0
        self._env_backup = {k: os.environ.pop(k, None) for k in ("DEFAULT_SENDER_EMAIL", "DEFAULT_SENDER_PASSWORD")}

    def tearDown(self) -> None:
        (
            settings.outreach_dry_run,
            settings.mailboxes_config_path,
            settings.outreach_store_path,
            settings.auto_send_enabled,
            settings.outreach_pacing_delay_seconds,
        ) = self._saved
        for k, v in self._env_backup.items():
            if v is not None:
                os.environ[k] = v
        security_guard.reset_lock_for_tests()

    def test_06_outreach_draft_returns_pitch_and_rotating_sender(self) -> None:
        with TestClient(gateway_app.app) as client:
            self.assertEqual(client.post("/api/v1/verify", json=DEMO_ENTERPRISE).status_code, 200)
            r = client.post("/api/v1/outreach/draft", json={"lead_id": "demo-enterprise-ecom"})
            self.assertEqual(r.status_code, 200, r.text)
            d = r.json()
            for key in ("subject", "body", "sender_name", "sender_email", "model"):
                self.assertTrue(d.get(key), f"missing {key}")
            self.assertIn("Elena", d["body"])
            self.assertTrue(d["dry_run"])
            self.assertTrue(d["sender_email"].endswith(".example"))
            self.assertNotIn("password", d)

            # Unknown leads and unverified leads cannot be drafted
            self.assertEqual(client.post("/api/v1/outreach/draft", json={"lead_id": "nope"}).status_code, 404)
            client.post("/api/v1/verify", json=DEMO_HOLDOUT)
            self.assertEqual(
                client.post("/api/v1/outreach/draft", json={"lead_id": "demo-ambiguous-holdout"}).status_code, 400
            )

    def test_07_send_rejects_unverified_email_and_spam(self) -> None:
        with TestClient(gateway_app.app) as client:
            holdout = client.post("/api/v1/verify", json=DEMO_HOLDOUT).json()
            self.assertIsNone(holdout["confirmed_email"])
            r = client.post("/api/v1/outreach/send", json={"lead_id": "demo-ambiguous-holdout", "force": True})
            self.assertEqual(r.status_code, 400)
            self.assertIn("Zero-Hallucination", r.json()["detail"])

            # Candidate email that violates the mask must never become sendable
            bad = dict(DEMO_ENTERPRISE, lead_id="custom-bad-candidate", candidate_email="info@veloralabs.io")
            body = client.post("/api/v1/verify", json=bad).json()
            self.assertIsNone(body["confirmed_email"])
            self.assertEqual(
                client.post("/api/v1/outreach/send", json={"lead_id": "custom-bad-candidate"}).status_code, 400
            )

            # Spam (score <= 1) is blocked even with a mask-matching candidate
            spam = {
                "lead_id": "custom-spam",
                "first_name": "Bot",
                "location": "Nowhere",
                "masked_email": "e***a@v********s.io",
                "candidate_email": "elena@veloralabs.io",
                "service_requested": "nononono asdf",
            }
            self.assertEqual(client.post("/api/v1/verify", json=spam).json()["lead_score"], 1)
            self.assertEqual(client.post("/api/v1/outreach/send", json={"lead_id": "custom-spam"}).status_code, 400)
            self.assertEqual(client.get("/api/v1/outreach/history").json()["history"], [])

    def test_08_dry_run_dispatch_and_duplicate_send_prevention(self) -> None:
        with TestClient(gateway_app.app) as client:
            client.post("/api/v1/verify", json=DEMO_ENTERPRISE)
            r1 = client.post(
                "/api/v1/outreach/send",
                json={"lead_id": "demo-enterprise-ecom", "subject": "Hello\r\nBcc: evil@example.com", "body": "Hi Elena"},
            )
            self.assertEqual(r1.status_code, 200, r1.text)
            sent = r1.json()
            self.assertEqual(sent["mode"], "dry_run_sandbox")
            self.assertEqual(sent["recipient_email"], "elena@veloralabs.io")
            self.assertEqual(sent["email_status"], "Sent")
            self.assertNotIn("\n", sent["subject"])  # header-injection neutralized
            self.assertEqual(sent["lead"]["email_status"], "Sent")
            first_sender = sent["sender_email"]

            # Idempotency: same recipient is never double-emailed without force
            r2 = client.post("/api/v1/outreach/send", json={"lead_id": "demo-enterprise-ecom"})
            self.assertEqual(r2.status_code, 409)
            # Same recipient under a different lead id is also blocked
            client.post("/api/v1/verify", json=dict(DEMO_ENTERPRISE, lead_id="dup-elena", candidate_email="elena@veloralabs.io"))
            self.assertEqual(client.post("/api/v1/outreach/send", json={"lead_id": "dup-elena"}).status_code, 409)

            # force=true sends a follow-up locked to the original sender (continuity)
            r3 = client.post("/api/v1/outreach/send", json={"lead_id": "demo-enterprise-ecom", "force": True})
            self.assertEqual(r3.status_code, 200)
            self.assertTrue(r3.json()["is_followup"])
            self.assertEqual(r3.json()["sender_email"], first_sender)

            # A new recipient rotates to the next mailbox in the pool
            client.post("/api/v1/verify", json=DEMO_SMB)
            r4 = client.post("/api/v1/outreach/send", json={"lead_id": "demo-smb-webmail"})
            self.assertEqual(r4.status_code, 200)
            self.assertNotEqual(r4.json()["sender_email"], first_sender)

            hist = client.get("/api/v1/outreach/history").json()["history"]
            self.assertEqual(len(hist), 3)
            senders = client.get("/api/v1/senders").json()
            self.assertTrue(senders["dry_run"])
            self.assertTrue(all("password" not in s for s in senders["senders"]))

    def test_09_autonomous_auto_send_on_high_scoring_verified_leads(self) -> None:
        with TestClient(gateway_app.app) as client:
            cfg = client.post(
                "/api/v1/automation/config",
                json={"auto_send_enabled": True, "min_score_threshold": 7, "pacing_delay_seconds": 0},
            ).json()
            self.assertTrue(cfg["auto_send_enabled"])
            self.assertTrue(cfg["dry_run"])
            self.assertEqual(
                client.post("/api/v1/automation/config", json={"min_score_threshold": 1}).status_code, 422
            )

            batch = client.post(
                "/api/v1/verify/batch", json={"leads": [DEMO_ENTERPRISE, DEMO_SMB, DEMO_HOLDOUT]}
            )
            self.assertEqual(batch.status_code, 200, batch.text)
            by_id = {r["lead_id"]: r for r in batch.json()["results"]}

            ent = by_id["demo-enterprise-ecom"]
            self.assertGreaterEqual(ent["lead_score"], 7)
            self.assertEqual(ent["email_status"], "Sent")
            self.assertTrue(ent["auto_sent"])
            self.assertTrue(ent["sent_at"])
            self.assertTrue(ent["sender_email"])
            self.assertEqual(by_id["demo-smb-webmail"]["email_status"], "Sent")
            self.assertNotEqual(ent["sender_email"], by_id["demo-smb-webmail"]["sender_email"])
            self.assertEqual(by_id["demo-ambiguous-holdout"]["email_status"], "Not Sent")

            summary = batch.json()["summary"]
            self.assertEqual(summary["auto_sent"], 2)
            self.assertEqual(summary["emails_sent_sandbox"], 2)
            self.assertEqual(summary["emails_sent_live"], 0)

            # Re-verifying an auto-sent lead must not email it again
            again = client.post("/api/v1/verify", json=DEMO_ENTERPRISE).json()
            self.assertIsNone(again["auto_send_result"])
            self.assertEqual(len(client.get("/api/v1/outreach/history").json()["history"]), 2)

            # Below-threshold verified leads are held when autopilot threshold is raised
            client.post("/api/v1/automation/config", json={"min_score_threshold": 10})
            low = dict(
                DEMO_SMB,
                lead_id="custom-low",
                masked_email="j***n@a**e.co",
                candidate_email="jason@acme.co",
                service_requested="Need help with a small website update for our team",
            )
            res = client.post("/api/v1/verify", json=low).json()
            self.assertEqual(res["confirmed_email"], "jason@acme.co")
            self.assertLess(res["lead_score"], 10)
            self.assertEqual(res["email_status"], "Not Sent")

            logs = client.get("/api/v1/logs").json()["logs"]
            self.assertTrue(any(l["source"] == "Autopilot" for l in logs))
            self.assertTrue(any("Sandbox Dispatch" == l["source"] for l in logs))

    def test_10_dashboard_and_csv_export(self) -> None:
        with TestClient(gateway_app.app) as client:
            root = client.get("/")
            self.assertEqual(root.status_code, 200)
            self.assertIn("text/html", root.headers["content-type"])
            client.post("/api/v1/verify", json=dict(DEMO_SMB, first_name="=HYPERLINK(1)"))
            csv_text = client.get("/api/v1/leads/export.csv").text
            self.assertIn("'=HYPERLINK(1)", csv_text)
            leads = client.get("/api/v1/leads").json()
            self.assertEqual(leads["summary"]["leads_processed"], 1)


if __name__ == "__main__":
    unittest.main()
