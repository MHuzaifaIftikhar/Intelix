"""Deterministic Structural Mask Verification & Sanitization Primitives.

Demonstrates the zero-hallucination mathematical verification gate applied to
every candidate email and phone before CRM promotion. Proprietary multi-stage
OSINT graph resolution runs exclusively on the isolated upstream engine.
"""

from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Any

WILDCARD_CHARS = frozenset("*•·")
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")

KNOWN_EMAIL_PROVIDERS: tuple[str, ...] = (
    "gmail.com",
    "yahoo.com",
    "outlook.com",
    "hotmail.com",
    "icloud.com",
    "aol.com",
    "msn.com",
    "proton.me",
    "protonmail.com",
    "live.com",
)


@dataclass(frozen=True, slots=True)
class MaskedEmailPattern:
    raw: str
    local_mask: str
    domain_mask: str
    local_length: int
    local_regex: re.Pattern[str]
    domain_regex: re.Pattern[str]
    email_regex: re.Pattern[str]


def _mask_to_regex_fragment(mask_str: str, *, allow_dot: bool) -> str:
    char_class = r"[a-z0-9._+-]" if allow_dot else r"[a-z0-9-]"
    parts: list[str] = []
    for ch in mask_str.lower():
        if ch in WILDCARD_CHARS:
            parts.append(char_class)
        else:
            parts.append(re.escape(ch))
    return "".join(parts)


def resolve_provider_domain(domain_mask: str) -> str | None:
    """Resolve a masked domain (e.g. `g***l.com`) if exactly one major provider fits."""
    frag = "^" + _mask_to_regex_fragment(domain_mask.strip().lower(), allow_dot=True) + "$"
    pat = re.compile(frag)
    matches = [p for p in KNOWN_EMAIL_PROVIDERS if pat.fullmatch(p)]
    return matches[0] if len(matches) == 1 else None


def parse_masked_email(masked: str) -> MaskedEmailPattern:
    """Compile a masked email address into exact character-position regular expressions."""
    cleaned = (masked or "").strip().lower()
    local, sep, domain = cleaned.partition("@")
    if not sep or not local or not domain or "@" in domain:
        raise ValueError(f"Invalid masked email: {masked!r}")

    local_frag = _mask_to_regex_fragment(local, allow_dot=True)
    resolved_prov = resolve_provider_domain(domain)
    domain_frag = re.escape(resolved_prov) if resolved_prov else _mask_to_regex_fragment(domain, allow_dot=True)

    return MaskedEmailPattern(
        raw=cleaned,
        local_mask=local,
        domain_mask=domain,
        local_length=len(local),
        local_regex=re.compile(f"^{local_frag}$"),
        domain_regex=re.compile(f"^{domain_frag}$"),
        email_regex=re.compile(f"^{local_frag}@{domain_frag}$"),
    )


def format_nanp_phone(raw: str) -> str | None:
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    if len(digits) != 10 or digits[0] in {"0", "1"}:
        return None
    return f"({digits[:3]}) {digits[3:6]}-{digits[6:]}"


def matches_phone_mask(candidate_phone: str, masked_phone: str) -> bool:
    """Verify every visible digit in `masked_phone` aligns with `candidate_phone`."""
    cand_norm = format_nanp_phone(candidate_phone)
    if not cand_norm:
        return False
    cand_digits = re.sub(r"\D", "", cand_norm)

    mask_tokens = [ch for ch in (masked_phone or "") if ch.isdigit() or ch in WILDCARD_CHARS]
    if len(mask_tokens) == 11 and mask_tokens[0] == "1":
        mask_tokens = mask_tokens[1:]
    if len(mask_tokens) != 10:
        return False

    return all(
        m_ch in WILDCARD_CHARS or m_ch == c_ch
        for c_ch, m_ch in zip(cand_digits, mask_tokens)
    )


def neutralize_csv_formula(value: Any, *, preserve_newlines: bool = False) -> str:
    """Neutralize spreadsheet formula-injection vectors (`=`, `+`, `-`, `@`)."""
    if value is None:
        return ""
    text = str(value)
    if not preserve_newlines:
        text = text.replace("\r\n", " ").replace("\n", " ").replace("\r", " ")
    if text.startswith(_FORMULA_PREFIXES) or text.lstrip().startswith(_FORMULA_PREFIXES):
        return "'" + text
    return text
