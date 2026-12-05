"""Strict Pydantic v2 schemas with Zero-Hallucination verification invariants."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from verifier import matches_phone_mask, neutralize_csv_formula, parse_masked_email, resolve_provider_domain


class LeadInquiry(BaseModel):
    """Inbound B2B marketplace inquiry with masked or partial contact fields."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")

    lead_id: str = Field(..., min_length=1, max_length=128)
    first_name: str = Field(..., min_length=1, max_length=120)
    location: str = Field(..., min_length=1, max_length=200)
    zip_code: str | None = Field(default=None, max_length=24)
    service_requested: str = Field(..., min_length=1, max_length=8000)
    masked_email: str = Field(default="", max_length=320)
    masked_phone: str | None = Field(default=None, max_length=50)
    candidate_email: str | None = Field(
        default=None,
        max_length=320,
        description="Optional public candidate email to validate through the structural gate.",
    )
    candidate_phone: str | None = Field(
        default=None,
        max_length=60,
        description="Optional public candidate phone to validate through the NANP mask gate.",
    )

    @field_validator("zip_code", "masked_phone", "candidate_email", "candidate_phone")
    @classmethod
    def _blank_to_none(cls, value: str | None) -> str | None:
        return value or None

    @field_validator("masked_email")
    @classmethod
    def _must_contain_at(cls, value: str) -> str:
        if value:
            local, _, domain = value.partition("@")
            if not local.strip() or not domain.strip() or "@" in domain:
                raise ValueError("masked_email must contain exactly one non-empty local and domain part")
        return value


class LeadVerificationResult(BaseModel):
    """Verified, AI-scored output enforcing strict zero-false-positive gates."""

    model_config = ConfigDict(str_strip_whitespace=True)

    lead_id: str
    first_name: str
    location: str
    zip_code: str | None = None
    service_requested: str
    masked_email: str = ""
    masked_phone: str | None = None

    unmasked_email: str | None = None
    match_method: str = "none"
    confidence: float = 0.0
    email_evidence: str = "missing"

    phone: str | None = None
    phone_evidence: str = "missing"
    domain: str | None = None
    profile_url: str | None = None

    lead_score: int = 5
    score_reasoning: str = ""
    scoring_model: str = "heuristic"
    execution_mode: str = "demo"
    status: str = "unresolved"
    processed_at: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds")
    )

    @property
    def confirmed_email(self) -> str | None:
        """Ironclad invariant: never emit an email that violates the masked pattern."""
        if not self.unmasked_email or self.email_evidence in {
            "missing", "unresolved", "error", "top_candidates", "public_candidate",
        }:
            return None
        domain = self.unmasked_email.rsplit("@", 1)[-1].lower()
        if self.email_evidence == "inferred" and resolve_provider_domain(domain) is not None:
            return None
        if self.masked_email:
            try:
                if not parse_masked_email(self.masked_email).email_regex.fullmatch(self.unmasked_email.lower()):
                    return None
            except ValueError:
                return None
        return self.unmasked_email.lower()

    @property
    def confirmed_phone(self) -> str | None:
        """Ironclad invariant: never emit a masked or non-matching phone number."""
        if (
            not self.phone
            or any(c in "*•·" for c in self.phone)
            or self.phone_evidence in {"missing", "masked", "top_candidates", "snippet_candidate", "public_candidate"}
        ):
            return None
        if self.masked_phone:
            first_num = self.phone.split(",")[0].strip()
            if not matches_phone_mask(first_num, self.masked_phone):
                return None
        return self.phone

    @property
    def crm_eligible(self) -> bool:
        return bool(self.confirmed_email or self.confirmed_phone) and self.lead_score > 1

    def to_crm_payload(self) -> dict[str, Any]:
        """Sanitized CRM / Google Sheets webhook payload (formula-injection safe)."""
        ts = self.processed_at
        return {
            "lead_id": neutralize_csv_formula(self.lead_id),
            "platform": "Inbound Marketplace",
            "date": ts[:10] if len(ts) >= 10 else "",
            "time": ts[11:19] if len(ts) >= 19 else "",
            "name": neutralize_csv_formula(self.first_name),
            "location": neutralize_csv_formula(self.location),
            "email": neutralize_csv_formula(self.confirmed_email or ""),
            "phone": neutralize_csv_formula(self.confirmed_phone or ""),
            "lead_score": self.lead_score,
            "score_reasoning": neutralize_csv_formula(self.score_reasoning),
            "query": neutralize_csv_formula(self.service_requested, preserve_newlines=True),
        }
