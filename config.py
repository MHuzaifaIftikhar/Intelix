"""Environment-driven configuration for the VeriLead AI Evaluation Gateway.

Zero secrets, zero personal identifiers, and safe defaults out of the box.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import os
from pathlib import Path

try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent / ".env")
except ImportError:
    pass


def _env_str(key: str, default: str = "") -> str:
    val = os.getenv(key)
    return val.strip() if val is not None else default


def _env_int(key: str, default: int) -> int:
    raw = _env_str(key, "")
    try:
        return int(raw) if raw else default
    except ValueError:
        return default


def _env_bool(key: str, default: bool) -> bool:
    raw = _env_str(key, "").lower()
    if raw in {"1", "true", "yes", "on"}:
        return True
    if raw in {"0", "false", "no", "off"}:
        return False
    return default


@dataclass(slots=True)
class GatewaySettings:
    # Mode & Private Upstream Engine (Option A Split Architecture)
    demo_mode: bool = field(default_factory=lambda: _env_bool("DEMO_MODE", True))
    engine_upstream_url: str = field(default_factory=lambda: _env_str("ENGINE_UPSTREAM_URL", ""))
    judge_access_token: str = field(default_factory=lambda: _env_str("JUDGE_ACCESS_TOKEN", ""), repr=False)
    judge_hmac_secret: str = field(default_factory=lambda: _env_str("JUDGE_HMAC_SECRET", ""), repr=False)
    judge_max_requests: int = field(default_factory=lambda: max(1, _env_int("JUDGE_MAX_REQUESTS", 30)))

    # Multimodal AI Intent Scoring (Optional in Demo Mode; heuristic fallback included)
    gemini_api_key: str | None = field(
        default_factory=lambda: _env_str("GEMINI_API_KEY", "") or None, repr=False
    )
    gemini_model: str = field(default_factory=lambda: _env_str("GEMINI_MODEL", "gemini-flash-lite-latest"))
    groq_api_key: str | None = field(
        default_factory=lambda: _env_str("GROQ_API_KEY", "") or None, repr=False
    )
    groq_model: str = field(default_factory=lambda: _env_str("GROQ_MODEL", "llama-3.1-8b-instant"))

    # Anti-Tamper & Hackathon Evaluation Time-Lock
    evaluation_expires_at: str = field(
        default_factory=lambda: _env_str("EVALUATION_EXPIRES_AT", "2027-01-31T23:59:59Z")
    )
    strict_integrity_check: bool = field(
        default_factory=lambda: _env_bool("STRICT_INTEGRITY_CHECK", True)
    )
    anti_debug_lock: bool = field(
        default_factory=lambda: _env_bool("ANTI_DEBUG_LOCK", True)
    )

    # Optional CRM / Google Sheets Webhook Preview
    crm_webhook_url: str | None = field(
        default_factory=lambda: _env_str("CRM_WEBHOOK_URL", "") or None, repr=False
    )
    export_csv_path: Path = field(
        default_factory=lambda: Path(_env_str("EXPORT_CSV_PATH", "./verified_leads_demo.csv"))
    )

    # Autonomous Outreach (email_automation/) — sandbox dry-run unless live mailboxes are configured
    outreach_dry_run: bool = field(default_factory=lambda: _env_bool("OUTREACH_DRY_RUN", False))
    mailboxes_config_path: str = field(default_factory=lambda: _env_str("MAILBOXES_CONFIG", ""))
    outreach_store_path: str = field(default_factory=lambda: _env_str("OUTREACH_STORE_PATH", ""))
    outreach_brand_name: str = field(default_factory=lambda: _env_str("AGENCY_NAME", "Intelix"))
    auto_send_enabled: bool = field(default_factory=lambda: _env_bool("AUTO_SEND_ENABLED", False))
    auto_send_min_score: int = field(
        default_factory=lambda: min(10, max(2, _env_int("AUTO_SEND_MIN_SCORE", 7)))
    )
    outreach_pacing_delay_seconds: float = field(
        default_factory=lambda: float(min(30, max(0, _env_int("OUTREACH_PACING_DELAY_SECONDS", 0))))
    )
    demo_redirect_email: str | None = field(
        default_factory=lambda: _env_str("DEMO_REDIRECT_EMAIL", "") or None
    )
    local_vault_csv: str = field(
        default_factory=lambda: _env_str("LOCAL_VAULT_CSV", "local_vault.csv")
    )


settings = GatewaySettings()
