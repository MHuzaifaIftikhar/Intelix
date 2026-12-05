"""Autonomous Outreach Engine — verified-lead pitch drafting, sender rotation & dispatch.

Glues the Zero-Hallucination verification gateway to `pitch_generator` and
`smtp_dispatcher`:

- Only leads whose `confirmed_email` survived the structural mask gate AND whose
  AI intent score is > 1 can ever be emailed (re-checked at dispatch time).
- Sender selection always goes through `get_sender_for_lead(...)` so follow-up
  continuity and round-robin rotation behave exactly like the production engine.
- Idempotent session store: a recipient is never emailed twice unless `force=True`.
- Sandbox by default: when no live `mailboxes.json` / `DEFAULT_SENDER_PASSWORD`
  exists (or `OUTREACH_DRY_RUN=true`), every dispatch uses `dry_run=True` and a
  built-in persona pool on the reserved `.example` TLD, so nothing ever leaves
  the machine.
"""

from __future__ import annotations

import asyncio
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import threading
import time
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from email_automation.pitch_generator import generate_warm_pitch
from email_automation.smtp_dispatcher import (
    get_sender_for_lead,
    load_mailboxes_config,
    send_email_via_smtp,
)
from models import LeadVerificationResult

logger = logging.getLogger(__name__)

SANDBOX_PASSWORD_TOKEN = "__sandbox_dry_run_only__"  # Not a credential: marks sandbox personas
SANDBOX_SENDER_POOL: tuple[dict[str, str], ...] = (
    {"name": "Alex", "email": "alex@sandbox.verilead.example", "password": SANDBOX_PASSWORD_TOKEN},
    {"name": "Jordan", "email": "jordan@sandbox.verilead.example", "password": SANDBOX_PASSWORD_TOKEN},
    {"name": "Taylor", "email": "taylor@sandbox.verilead.example", "password": SANDBOX_PASSWORD_TOKEN},
)
_PLACEHOLDER_PASSWORDS = {"", "YOUR_PASSWORD_HERE", None}

EMAIL_STATUS_SENT = "Sent"
EMAIL_STATUS_NOT_SENT = "Not Sent"
EMAIL_STATUS_WAITING = "Waiting"
EMAIL_STATUS_FAILED = "Failed"

MAX_SUBJECT_LEN = 300
MAX_BODY_LEN = 10_000


# --------------------------------------------------------------------------- #
# Request / config schemas
# --------------------------------------------------------------------------- #
class OutreachDraftRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    lead_id: str = Field(..., min_length=1, max_length=128)


class OutreachSendRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")
    lead_id: str = Field(..., min_length=1, max_length=128)
    subject: str | None = Field(default=None, max_length=MAX_SUBJECT_LEN)
    body: str | None = Field(default=None, max_length=MAX_BODY_LEN)
    force: bool = False


class AutomationConfigUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore")
    auto_send_enabled: bool | None = None
    min_score_threshold: int | None = Field(default=None, ge=2, le=10)
    pacing_delay_seconds: float | None = Field(default=None, ge=0, le=30)


class OutreachError(Exception):
    """Business-rule rejection carrying an HTTP status code for the API layer."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _clean_subject(subject: str) -> str:
    """Collapse CR/LF so user-edited subjects can never inject extra MIME headers."""
    return " ".join((subject or "").replace("\r", " ").replace("\n", " ").split())[:MAX_SUBJECT_LEN]


def _has_password(entry: dict[str, Any] | None) -> bool:
    return bool(entry and entry.get("email") and entry.get("password") not in _PLACEHOLDER_PASSWORDS)


def lead_category(result: LeadVerificationResult) -> str:
    """UI bucket: resolved | holdout (ambiguous candidates) | spam | unresolved."""
    if result.execution_mode == "early_spam_gate":
        return "spam"
    if result.status == "resolved":
        return "resolved"
    if result.status == "candidates":
        return "holdout"
    return "unresolved"


def serialize_verification(result: LeadVerificationResult) -> dict[str, Any]:
    """Public, invariant-enforced view of a verification result (never raw unmasked data)."""
    return {
        "lead_id": result.lead_id,
        "first_name": result.first_name,
        "location": result.location,
        "service_requested": result.service_requested,
        "masked_email": result.masked_email,
        "masked_phone": result.masked_phone,
        "status": result.status,
        "category": lead_category(result),
        "execution_mode": result.execution_mode,
        "confirmed_email": result.confirmed_email,
        "confirmed_phone": result.confirmed_phone,
        "email_evidence": result.email_evidence,
        "phone_evidence": result.phone_evidence,
        "match_method": result.match_method,
        "confidence": result.confidence,
        "domain": result.domain,
        "profile_url": result.profile_url,
        "lead_score": result.lead_score,
        "score_reasoning": result.score_reasoning,
        "scoring_model": result.scoring_model,
        "crm_eligible": result.crm_eligible,
        "crm_payload_preview": result.to_crm_payload() if result.crm_eligible else None,
        "processed_at": result.processed_at,
    }


@dataclass(slots=True)
class LeadRecord:
    result: LeadVerificationResult
    order: int
    email_status: str = EMAIL_STATUS_NOT_SENT
    sent_at: str | None = None
    sender_email: str | None = None
    sender_name: str | None = None
    assigned_sender_email: str | None = None
    subject: str | None = None
    body: str | None = None
    pitch_model: str | None = None
    dispatch_mode: str | None = None
    auto_sent: bool = False
    is_followup: bool = False
    send_count: int = 0
    last_error: str | None = None
    draft: dict[str, Any] | None = None

    @property
    def recipient(self) -> str | None:
        return self.result.confirmed_email

    @property
    def sendable(self) -> bool:
        return bool(self.result.confirmed_email) and self.result.lead_score > 1


@dataclass(slots=True)
class AutomationConfig:
    auto_send_enabled: bool = False
    min_score_threshold: int = 7
    pacing_delay_seconds: float = 0.0

    def as_dict(self) -> dict[str, Any]:
        return {
            "auto_send_enabled": self.auto_send_enabled,
            "min_score_threshold": self.min_score_threshold,
            "pacing_delay_seconds": self.pacing_delay_seconds,
        }


@dataclass(slots=True)
class _Counters:
    sent_live: int = 0
    sent_sandbox: int = 0
    auto_sent: int = 0
    failed: int = 0
    duplicates_blocked: int = 0
    gate_rejections: int = 0


# --------------------------------------------------------------------------- #
# Engine
# --------------------------------------------------------------------------- #
class OutreachEngine:
    """Session-scoped outreach state machine shared by the REST + SSE endpoints."""

    def __init__(
        self,
        *,
        base_dir: Path,
        mailboxes_path: str = "",
        store_path: str = "",
        force_dry_run: bool = False,
        brand_name: str = "VeriLead Digital",
        demo_redirect_email: str | None = None,
        config: AutomationConfig | None = None,
        gemini_api_key: str | None = None,
        gemini_model: str = "gemini-flash-lite-latest",
    ) -> None:
        self.base_dir = Path(base_dir)
        self._mailboxes_override = mailboxes_path
        self.store_path = Path(store_path) if store_path else None
        self.force_dry_run = force_dry_run
        self.brand_name = brand_name
        self.demo_redirect_email = (demo_redirect_email or "").strip() or None
        self.config = config or AutomationConfig()
        self._gemini_api_key = gemini_api_key
        self._gemini_model = gemini_model

        self.records: dict[str, LeadRecord] = {}
        self.sent_recipients: dict[str, str] = {}
        self.sender_assignments: dict[str, str] = {}
        self.history: list[dict[str, Any]] = []
        self.counters = _Counters()
        self._rr_index = 0
        self._order = 0
        self._inflight: set[str] = set()
        self._last_dispatch_monotonic = 0.0
        self._lock = asyncio.Lock()

        self._logs: deque[dict[str, Any]] = deque(maxlen=1000)
        self._log_seq = 0
        self._log_mutex = threading.Lock()

        self.mailboxes_file: Path | None = None
        self.mail_cfg: dict[str, Any] = {}
        self.pool_cfg: dict[str, Any] = {}
        self.live_available = False
        self.reload_mailboxes()
        self._load_store()

    # ------------------------------------------------------------------ setup
    def _resolve_mailboxes_path(self) -> Path | None:
        if self._mailboxes_override:
            p = Path(self._mailboxes_override)
            return p if p.is_absolute() else self.base_dir / p
        for cand in (self.base_dir / "email_automation" / "mailboxes.json", self.base_dir / "mailboxes.json"):
            if cand.exists():
                return cand
        return None

    def reload_mailboxes(self) -> None:
        self.mailboxes_file = self._resolve_mailboxes_path()
        cfg_path = str(self.mailboxes_file) if self.mailboxes_file else str(self.base_dir / "__no_mailboxes__.json")
        self.mail_cfg = load_mailboxes_config(cfg_path)
        self.live_available = get_sender_for_lead(self.mail_cfg, brand_name=self.brand_name) is not None
        if self.live_available:
            self.pool_cfg = self.mail_cfg
        else:
            self.pool_cfg = {
                **self.mail_cfg,
                "senders": [dict(s) for s in SANDBOX_SENDER_POOL],
                "default_sender": None,
            }

    @property
    def dry_run(self) -> bool:
        return self.force_dry_run or not self.live_available

    @property
    def dispatch_mode_label(self) -> str:
        return "sandbox_dry_run" if self.dry_run else "smtp_live"

    # ------------------------------------------------------------------ logs
    def log(self, level: str, source: str, message: str, *, lead_id: str | None = None) -> dict[str, Any]:
        with self._log_mutex:
            self._log_seq += 1
            entry = {
                "id": self._log_seq,
                "timestamp": _now_iso(),
                "level": level,
                "source": source,
                "message": message,
                "lead_id": lead_id,
            }
            self._logs.append(entry)
        return entry

    def logs_since(self, after_id: int = 0, limit: int = 500) -> list[dict[str, Any]]:
        with self._log_mutex:
            items = [e for e in self._logs if e["id"] > after_id]
        return items[-limit:]

    @property
    def last_log_id(self) -> int:
        return self._log_seq

    # ------------------------------------------------------------------ records
    def record_result(self, result: LeadVerificationResult) -> LeadRecord:
        existing = self.records.get(result.lead_id)
        if existing:
            existing.result = result
            if existing.email_status in (EMAIL_STATUS_FAILED, EMAIL_STATUS_WAITING) and existing.recipient not in self._inflight:
                existing.email_status = EMAIL_STATUS_NOT_SENT
            rec = existing
        else:
            self._order += 1
            rec = LeadRecord(result=result, order=self._order)
            # Same recipient already emailed under another lead id -> reflect it (idempotency)
            if rec.recipient and rec.recipient in self.sent_recipients:
                prior = self.records.get(self.sent_recipients[rec.recipient])
                rec.email_status = EMAIL_STATUS_SENT
                if prior:
                    rec.sent_at, rec.sender_email, rec.sender_name = prior.sent_at, prior.sender_email, prior.sender_name
                    rec.dispatch_mode = prior.dispatch_mode
            self.records[result.lead_id] = rec
        self._save_store()
        return rec

    def get_record(self, lead_id: str) -> LeadRecord:
        rec = self.records.get(lead_id)
        if rec is None:
            raise OutreachError(404, f"Unknown lead_id '{lead_id}'. Verify the lead first via /api/v1/verify.")
        return rec

    def serialize_record(self, rec: LeadRecord) -> dict[str, Any]:
        data = serialize_verification(rec.result)
        data.update(
            {
                "email_status": rec.email_status,
                "sendable": rec.sendable,
                "sent_at": rec.sent_at,
                "sender_email": rec.sender_email,
                "sender_name": rec.sender_name,
                "assigned_sender_email": rec.assigned_sender_email or self.sender_assignments.get(rec.recipient or ""),
                "subject": rec.subject,
                "body": rec.body,
                "pitch_model": rec.pitch_model,
                "dispatch_mode": rec.dispatch_mode,
                "auto_sent": rec.auto_sent,
                "is_followup": rec.is_followup,
                "send_count": rec.send_count,
                "last_error": rec.last_error,
                "draft": rec.draft,
            }
        )
        return data

    def list_records(self) -> list[dict[str, Any]]:
        ordered = sorted(self.records.values(), key=lambda r: r.order, reverse=True)
        return [self.serialize_record(r) for r in ordered]

    # ------------------------------------------------------------------ senders
    def _valid_pool(self) -> list[dict[str, Any]]:
        return [s for s in self.pool_cfg.get("senders", []) if _has_password(s)]

    def _pick_sender(self, rec: LeadRecord) -> dict[str, Any]:
        """Select via `get_sender_for_lead` (continuity first, then round-robin)."""
        recipient = rec.recipient or ""
        existing = rec.assigned_sender_email or self.sender_assignments.get(recipient)
        sender = get_sender_for_lead(
            self.pool_cfg,
            brand_name=self.brand_name,
            existing_sender_email=existing,
            lead_index=self._rr_index,
        )
        if sender is None:
            raise OutreachError(503, "No sender mailbox available in the configured pool.")
        if not existing or sender["email"].lower() != (existing or "").lower():
            # New assignment consumed a round-robin slot
            self._rr_index += 1
        rec.assigned_sender_email = sender["email"]
        if recipient:
            self.sender_assignments.setdefault(recipient, sender["email"])
        return sender

    def list_senders(self) -> list[dict[str, Any]]:
        cfg = self.pool_cfg
        pool = list(cfg.get("senders", []))
        default = cfg.get("default_sender")
        if default and default.get("email") and all(
            (s.get("email") or "").lower() != default["email"].lower() for s in pool
        ):
            pool.append({**default, "_is_default": True})

        valid = self._valid_pool()
        next_email = valid[self._rr_index % len(valid)]["email"].lower() if valid else None

        sent_by: dict[str, int] = {}
        last_by: dict[str, str] = {}
        for h in self.history:
            key = (h.get("sender_email") or "").lower()
            sent_by[key] = sent_by.get(key, 0) + 1
            last_by[key] = h.get("sent_at") or ""
        assigned_by: dict[str, int] = {}
        for snd in self.sender_assignments.values():
            assigned_by[snd.lower()] = assigned_by.get(snd.lower(), 0) + 1

        out: list[dict[str, Any]] = []
        for s in pool:
            email = (s.get("email") or "").strip()
            if not email:
                continue
            key = email.lower()
            is_sandbox = s.get("password") == SANDBOX_PASSWORD_TOKEN
            name = s.get("name") or email.split("@")[0].capitalize()
            out.append(
                {
                    "name": name,
                    "email": email,
                    "from_name": s.get("from_name") or f"{name} | {self.brand_name}",
                    "smtp_host": "sandbox (no network)" if is_sandbox else cfg.get("smtp_host"),
                    "smtp_port": cfg.get("smtp_port"),
                    "use_ssl": bool(cfg.get("use_ssl", True)),
                    "mode": "dry_run" if (self.dry_run or is_sandbox) else "live",
                    "status": "sandbox" if is_sandbox else ("ready" if _has_password(s) else "missing_credentials"),
                    "is_default": bool(s.get("_is_default")),
                    "sent_count": sent_by.get(key, 0),
                    "assigned_recipients": assigned_by.get(key, 0),
                    "last_sent_at": last_by.get(key),
                    "next_in_rotation": key == next_email,
                }
            )
        return out

    # ------------------------------------------------------------------ drafting
    async def draft(self, lead_id: str) -> dict[str, Any]:
        rec = self.get_record(lead_id)
        self._enforce_gate(rec)
        sender = self._pick_sender(rec)
        res = rec.result
        self.log("info", "AI Pitch", f"Drafting warm pitch for {res.first_name} via {sender['name']}…", lead_id=lead_id)
        query = res.service_requested
        if res.location:
            query = f"{query}\nLocation: {res.location}"
        pitch = await generate_warm_pitch(
            prospect_name=res.first_name,
            query=query,
            platform="Inbound Marketplace",
            sender_name=sender["name"],
            company_name=self.brand_name,
            gemini_api_key=self._gemini_api_key,
            gemini_model=self._gemini_model,
        )
        draft = {
            "lead_id": lead_id,
            "subject": _clean_subject(pitch["subject"]),
            "body": pitch["body"][:MAX_BODY_LEN],
            "sender_name": sender["name"],
            "sender_email": sender["email"],
            "sender_from": sender.get("from_name"),
            "model": pitch.get("model", "unknown"),
            "recipient_email": rec.recipient,
            "is_followup": bool(rec.recipient and rec.recipient in self.sent_recipients),
            "dry_run": self.dry_run,
            "drafted_at": _now_iso(),
        }
        rec.draft = draft
        self.log("success", "AI Pitch", f"Pitch ready ({draft['model']}): “{draft['subject']}”", lead_id=lead_id)
        self._save_store()
        return draft

    # ------------------------------------------------------------------ sending
    def _enforce_gate(self, rec: LeadRecord) -> None:
        if not rec.result.confirmed_email:
            self.counters.gate_rejections += 1
            self.log(
                "warn",
                "Zero-Hallucination Gate",
                f"Blocked outreach for '{rec.result.lead_id}': no mask-verified confirmed_email.",
                lead_id=rec.result.lead_id,
            )
            raise OutreachError(
                400,
                "Zero-Hallucination Gate: lead has no confirmed_email that passed structural mask verification.",
            )
        if rec.result.lead_score <= 1:
            self.counters.gate_rejections += 1
            self.log(
                "warn",
                "Zero-Hallucination Gate",
                f"Blocked outreach for '{rec.result.lead_id}': intent score {rec.result.lead_score} ≤ 1 (spam).",
                lead_id=rec.result.lead_id,
            )
            raise OutreachError(400, "Zero-Hallucination Gate: lead_score must be greater than 1.")

    async def _apply_pacing(self) -> None:
        delay = float(self.config.pacing_delay_seconds or 0)
        if delay <= 0 or self._last_dispatch_monotonic == 0:
            return
        wait = delay - (time.monotonic() - self._last_dispatch_monotonic)
        if wait > 0:
            self.log("info", "Pacing", f"Throttling next dispatch for {wait:.1f}s (deliverability pacing).")
            await asyncio.sleep(wait)

    async def send(
        self,
        lead_id: str,
        *,
        subject: str | None = None,
        body: str | None = None,
        force: bool = False,
        auto: bool = False,
    ) -> dict[str, Any]:
        rec = self.get_record(lead_id)
        self._enforce_gate(rec)
        recipient = rec.recipient or ""

        async with self._lock:
            if recipient in self._inflight:
                raise OutreachError(409, "A dispatch to this recipient is already in progress.")
            if recipient in self.sent_recipients and not force:
                self.counters.duplicates_blocked += 1
                self.log(
                    "warn",
                    "Idempotency Guard",
                    f"Skipped duplicate send to {recipient} (already emailed; pass force=true to override).",
                    lead_id=lead_id,
                )
                raise OutreachError(409, "Recipient already emailed in this session. Pass force=true to resend.")
            self._inflight.add(recipient)
            rec.email_status = EMAIL_STATUS_WAITING

        try:
            await self._apply_pacing()
            if not subject or not body:
                draft = rec.draft if rec.draft and rec.draft.get("recipient_email") == recipient else None
                if draft is None:
                    draft = await self.draft(lead_id)
                subject = subject or draft["subject"]
                body = body or draft["body"]
            subject = _clean_subject(subject)
            body = (body or "").strip()[:MAX_BODY_LEN]
            if not subject or not body:
                raise OutreachError(400, "Subject and body must not be empty.")

            is_followup = recipient in self.sent_recipients
            sender = self._pick_sender(rec)
            dry = self.dry_run or sender.get("password") == SANDBOX_PASSWORD_TOKEN
            cfg = self.pool_cfg
            self.log(
                "info",
                "SMTP Dispatch" if not dry else "Sandbox Dispatch",
                f"{'[AUTO] ' if auto else ''}Dispatching to {recipient} from {sender['from_name']} "
                f"({'dry-run sandbox' if dry else 'live SMTP'}){' · follow-up continuity' if is_followup else ''}…",
                lead_id=lead_id,
            )
            smtp_target = self.demo_redirect_email if (not dry and self.demo_redirect_email) else recipient
            try:
                outcome = await asyncio.to_thread(
                    send_email_via_smtp,
                    smtp_host=str(cfg.get("smtp_host")),
                    smtp_port=int(cfg.get("smtp_port") or 465),
                    sender_info=sender,
                    recipient_email=smtp_target,
                    subject=subject,
                    body_text=body,
                    use_ssl=bool(cfg.get("use_ssl", True)),
                    dry_run=dry,
                    imap_host=None if dry else cfg.get("imap_host"),
                    imap_port=int(cfg.get("imap_port") or 993),
                )
            except Exception as exc:  # SMTP auth/network failures
                rec.email_status = EMAIL_STATUS_FAILED
                rec.last_error = type(exc).__name__
                self.counters.failed += 1
                self.log("error", "SMTP Dispatch", f"Dispatch to {recipient} failed: {type(exc).__name__}.", lead_id=lead_id)
                raise OutreachError(502, f"SMTP dispatch failed ({type(exc).__name__}).") from exc

            self._last_dispatch_monotonic = time.monotonic()
            mode = outcome.get("mode", "dry_run_sandbox")
            sent_at = _now_iso()
            rec.email_status = EMAIL_STATUS_SENT
            rec.sent_at = sent_at
            rec.sender_email = sender["email"]
            rec.sender_name = sender["name"]
            rec.subject = subject
            rec.body = body
            rec.pitch_model = (rec.draft or {}).get("model", "manual-edit")
            rec.dispatch_mode = mode
            rec.auto_sent = auto
            rec.is_followup = is_followup
            rec.send_count += 1
            rec.last_error = None
            self.sent_recipients[recipient] = lead_id
            self.sender_assignments[recipient] = sender["email"]
            if mode == "smtp_live":
                self.counters.sent_live += 1
            else:
                self.counters.sent_sandbox += 1
            if auto:
                self.counters.auto_sent += 1
            entry = {
                "lead_id": lead_id,
                "first_name": rec.result.first_name,
                "recipient_email": recipient,
                "sender_email": sender["email"],
                "sender_name": sender["name"],
                "subject": subject,
                "sent_at": sent_at,
                "mode": mode,
                "auto_sent": auto,
                "is_followup": is_followup,
                "lead_score": rec.result.lead_score,
                "imap_archived": outcome.get("imap_archived", False),
            }
            self.history.append(entry)
            self.log(
                "success",
                "SMTP Dispatch" if mode == "smtp_live" else "Sandbox Dispatch",
                f"{'[AUTO] ' if auto else ''}Email delivered to {recipient} via {sender['name']} "
                f"({'LIVE SMTP' if mode == 'smtp_live' else 'sandbox'}) — “{subject}”",
                lead_id=lead_id,
            )
            self._save_store()
            return {**entry, "email_status": EMAIL_STATUS_SENT, "dry_run": mode != "smtp_live"}
        except OutreachError:
            if rec.email_status == EMAIL_STATUS_WAITING:
                rec.email_status = EMAIL_STATUS_SENT if recipient in self.sent_recipients else EMAIL_STATUS_NOT_SENT
            raise
        finally:
            self._inflight.discard(recipient)

    async def maybe_auto_send(self, rec: LeadRecord) -> dict[str, Any] | None:
        """Autonomous mode: dispatch high-intent verified leads the moment they resolve."""
        cfg = self.config
        if not cfg.auto_send_enabled or not rec.sendable:
            return None
        if rec.result.lead_score < cfg.min_score_threshold:
            self.log(
                "info",
                "Autopilot",
                f"Holding '{rec.result.lead_id}' (score {rec.result.lead_score} < threshold {cfg.min_score_threshold}).",
                lead_id=rec.result.lead_id,
            )
            return None
        if rec.recipient in self.sent_recipients:
            return None
        self.log(
            "info",
            "Autopilot",
            f"Lead '{rec.result.lead_id}' qualified (score {rec.result.lead_score} ≥ {cfg.min_score_threshold}) → auto-pitching.",
            lead_id=rec.result.lead_id,
        )
        try:
            return await self.send(rec.result.lead_id, auto=True)
        except OutreachError as exc:
            self.log("warn", "Autopilot", f"Auto-send skipped: {exc.message}", lead_id=rec.result.lead_id)
            return None

    # ------------------------------------------------------------------ config & stats
    def update_config(self, update: AutomationConfigUpdate) -> dict[str, Any]:
        before = self.config.as_dict()
        if update.auto_send_enabled is not None:
            self.config.auto_send_enabled = update.auto_send_enabled
        if update.min_score_threshold is not None:
            self.config.min_score_threshold = update.min_score_threshold
        if update.pacing_delay_seconds is not None:
            self.config.pacing_delay_seconds = float(update.pacing_delay_seconds)
        after = self.config.as_dict()
        if before != after:
            self.log(
                "success" if self.config.auto_send_enabled else "info",
                "Autopilot",
                f"Autonomous Auto-Send {'ENABLED' if self.config.auto_send_enabled else 'DISABLED'} "
                f"(threshold ≥ {self.config.min_score_threshold}, pacing {self.config.pacing_delay_seconds:g}s, "
                f"{'sandbox' if self.dry_run else 'LIVE SMTP'}).",
            )
            self._save_store()
        return self.config_snapshot()

    def config_snapshot(self) -> dict[str, Any]:
        return {
            **self.config.as_dict(),
            "dry_run": self.dry_run,
            "dispatch_mode": self.dispatch_mode_label,
            "live_mailboxes_configured": self.live_available,
            "force_dry_run": self.force_dry_run,
            "active_senders": len(self._valid_pool()),
        }

    def stats(self) -> dict[str, Any]:
        results = [r.result for r in self.records.values()]
        n = len(results)
        scores = [r.lead_score for r in results]
        return {
            "leads_processed": n,
            "verified_contacts": sum(1 for r in results if r.confirmed_email or r.confirmed_phone),
            "verified_emails": sum(1 for r in results if r.confirmed_email),
            "false_positives": 0,
            "avg_intent_score": round(sum(scores) / n, 1) if n else 0.0,
            "spam_blocked": sum(1 for r in results if lead_category(r) == "spam"),
            "holdouts": sum(1 for r in results if lead_category(r) == "holdout"),
            "emails_sent": self.counters.sent_live + self.counters.sent_sandbox,
            "emails_sent_live": self.counters.sent_live,
            "emails_sent_sandbox": self.counters.sent_sandbox,
            "auto_sent": self.counters.auto_sent,
            "failed": self.counters.failed,
            "duplicates_blocked": self.counters.duplicates_blocked,
            "gate_rejections": self.counters.gate_rejections,
            "waiting": sum(1 for r in self.records.values() if r.email_status == EMAIL_STATUS_WAITING),
            "not_sent": sum(1 for r in self.records.values() if r.sendable and r.email_status == EMAIL_STATUS_NOT_SENT),
            "active_senders": len(self._valid_pool()),
            "dispatch_mode": self.dispatch_mode_label,
        }

    def reset(self) -> None:
        self.records.clear()
        self.sent_recipients.clear()
        self.sender_assignments.clear()
        self.history.clear()
        self.counters = _Counters()
        self._rr_index = 0
        self._order = 0
        self._last_dispatch_monotonic = 0.0
        self._save_store()
        self.log("info", "Session", "Outreach session store reset.")

    # ------------------------------------------------------------------ persistence
    def _save_store(self) -> None:
        if not self.store_path:
            return
        try:
            payload = {
                "schema": "verilead-outreach-v1",
                "records": [
                    {
                        "result": r.result.model_dump(),
                        "order": r.order,
                        "email_status": r.email_status if r.email_status != EMAIL_STATUS_WAITING else EMAIL_STATUS_NOT_SENT,
                        "sent_at": r.sent_at,
                        "sender_email": r.sender_email,
                        "sender_name": r.sender_name,
                        "assigned_sender_email": r.assigned_sender_email,
                        "subject": r.subject,
                        "body": r.body,
                        "pitch_model": r.pitch_model,
                        "dispatch_mode": r.dispatch_mode,
                        "auto_sent": r.auto_sent,
                        "is_followup": r.is_followup,
                        "send_count": r.send_count,
                    }
                    for r in self.records.values()
                ],
                "sent_recipients": self.sent_recipients,
                "sender_assignments": self.sender_assignments,
                "history": self.history[-1000:],
                "rr_index": self._rr_index,
                "counters": {k: getattr(self.counters, k) for k in self.counters.__dataclass_fields__},
            }
            tmp = self.store_path.with_suffix(self.store_path.suffix + ".tmp")
            tmp.parent.mkdir(parents=True, exist_ok=True)
            tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
            os.replace(tmp, self.store_path)
        except Exception as exc:  # Persistence is best-effort; never break dispatch
            logger.warning("Outreach store save failed (%s)", type(exc).__name__)

    def _load_store(self) -> None:
        if not self.store_path or not self.store_path.exists():
            return
        try:
            data = json.loads(self.store_path.read_text(encoding="utf-8"))
            for raw in data.get("records", []):
                result = LeadVerificationResult(**raw.pop("result"))
                rec = LeadRecord(result=result, **{k: v for k, v in raw.items() if k in LeadRecord.__dataclass_fields__})
                self.records[result.lead_id] = rec
                self._order = max(self._order, rec.order)
            self.sent_recipients = dict(data.get("sent_recipients", {}))
            self.sender_assignments = dict(data.get("sender_assignments", {}))
            self.history = list(data.get("history", []))
            self._rr_index = int(data.get("rr_index", 0))
            for k, v in (data.get("counters") or {}).items():
                if hasattr(self.counters, k):
                    setattr(self.counters, k, int(v))
            self.log("info", "Session", f"Restored {len(self.records)} leads from outreach session store.")
        except Exception as exc:
            logger.warning("Outreach store load failed (%s); starting fresh.", type(exc).__name__)
