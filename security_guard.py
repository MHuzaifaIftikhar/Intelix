"""Runtime Anti-Tamper, Anti-Debugging, Time-Lock & Integrity Seal Guard.

Protects the VeriLead AI Hackathon Evaluation Gateway against unauthorized
reverse engineering, runtime debugger attachment, source patching, and
post-hackathon unauthorized commercial reuse.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sys
import time

BASE_DIR = Path(__file__).resolve().parent
MANIFEST_PATH = BASE_DIR / "integrity.manifest.json"

PROTECTED_FILES: tuple[str, ...] = (
    "app.py",
    "ai_scoring.py",
    "config.py",
    "gateway_client.py",
    "models.py",
    "security_guard.py",
    "verifier.py",
    "email_automation/smtp_dispatcher.py",
    "email_automation/pitch_generator.py",
    "email_automation/outreach_engine.py",
)

SUSPICIOUS_MODULES: frozenset[str] = frozenset({
    "bdb",
    "pdb",
    "pydevd",
    "debugpy",
    "frida",
    "uncompyle6",
    "decompyle3",
    "pycdc",
    "pyinstrument",
})

_SENSITIVE_ENV_VARS: tuple[str, ...] = (
    "JUDGE_ACCESS_TOKEN",
    "JUDGE_HMAC_SECRET",
    "ENGINE_UPSTREAM_URL",
    "GEMINI_API_KEY",
    "GROQ_API_KEY",
    "CRM_WEBHOOK_URL",
)


class SecurityLockError(PermissionError):
    """Raised when anti-tamper, anti-debug, or evaluation expiry locks engage."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


_LOCK_STATE: dict[str, str | None] = {"code": None, "reason": None}


def zeroize_runtime_secrets() -> None:
    """Scrub sensitive tokens from process environment when a lock triggers."""
    for key in _SENSITIVE_ENV_VARS:
        if key in os.environ:
            os.environ[key] = ""


def engage_lock(code: str, reason: str) -> SecurityLockError:
    """Engage persistent process lock and wipe runtime credentials."""
    _LOCK_STATE["code"] = code
    _LOCK_STATE["reason"] = reason
    zeroize_runtime_secrets()
    return SecurityLockError(code, reason)


def is_locked() -> tuple[bool, str | None, str | None]:
    return (_LOCK_STATE["code"] is not None, _LOCK_STATE["code"], _LOCK_STATE["reason"])


def reset_lock_for_tests() -> None:
    _LOCK_STATE["code"] = None
    _LOCK_STATE["reason"] = None


def _normalized_sha256(path: Path) -> str:
    """Compute line-ending-independent SHA-256 so Windows/Linux git checkouts match."""
    raw = path.read_bytes().replace(b"\r\n", b"\n")
    return hashlib.sha256(raw).hexdigest()


def detect_debugger_or_tracer() -> str | None:
    """Detect attached debuggers, trace hooks, or instrumentation frameworks."""
    if sys.gettrace() is not None:
        return "Active Python execution trace hook (sys.gettrace) detected."

    monitoring = getattr(sys, "monitoring", None)
    if monitoring is not None:
        debugger_id = getattr(monitoring, "DEBUGGER_ID", 0)
        if monitoring.get_tool(debugger_id) is not None:
            return "Active Python 3.12+ sys.monitoring debugger attached."

    loaded = set(sys.modules.keys())
    hit = sorted(loaded.intersection(SUSPICIOUS_MODULES))
    if hit:
        return f"Reverse-engineering / debugger module loaded: {', '.join(hit)}"

    return None


def verify_evaluation_window(expires_at_iso: str) -> str | None:
    """Verify the hackathon evaluation license window has not expired."""
    if not expires_at_iso:
        return None
    try:
        normalized = expires_at_iso.replace("Z", "+00:00")
        expiry = datetime.fromisoformat(normalized)
        if expiry.tzinfo is None:
            expiry = expiry.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) > expiry:
            return f"Hackathon evaluation license expired at {expiry.isoformat()}."
    except ValueError:
        return "Malformed EVALUATION_EXPIRES_AT timestamp; refusing startup."
    return None


def compute_manifest(base_dir: Path = BASE_DIR) -> dict[str, str]:
    digests: dict[str, str] = {}
    for rel in PROTECTED_FILES:
        target = base_dir / rel
        if target.exists():
            digests[rel] = _normalized_sha256(target)
    return digests


def write_manifest(base_dir: Path = BASE_DIR) -> Path:
    digests = compute_manifest(base_dir)
    canonical = json.dumps(digests, sort_keys=True, separators=(",", ":")).encode("utf-8")
    seal = hashlib.sha256(b"VERILEAD-INTEGRITY-V1:" + canonical).hexdigest()
    payload = {
        "schema": "verilead-integrity-v1",
        "protected_files": digests,
        "seal": seal,
    }
    out = base_dir / "integrity.manifest.json"
    out.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return out


def verify_code_integrity(base_dir: Path = BASE_DIR) -> str | None:
    """Verify SHA-256 digests of all protected modules against the signed manifest."""
    manifest_file = base_dir / "integrity.manifest.json"
    if not manifest_file.exists():
        return "Missing integrity.manifest.json seal file."
    try:
        data = json.loads(manifest_file.read_text(encoding="utf-8"))
        expected_files: dict[str, str] = data["protected_files"]
        expected_seal: str = data["seal"]
    except Exception:
        return "Corrupted integrity.manifest.json seal file."

    canonical = json.dumps(expected_files, sort_keys=True, separators=(",", ":")).encode("utf-8")
    recomputed_seal = hashlib.sha256(b"VERILEAD-INTEGRITY-V1:" + canonical).hexdigest()
    if not hmac.compare_digest(expected_seal, recomputed_seal):
        return "Integrity manifest seal mismatch (unauthorized manifest edit)."

    actual = compute_manifest(base_dir)
    for rel in PROTECTED_FILES:
        exp_hash = expected_files.get(rel)
        act_hash = actual.get(rel)
        if not exp_hash or not act_hash or not hmac.compare_digest(exp_hash, act_hash):
            return f"Source tamper detected in protected module '{rel}'."
    return None


def enforce_runtime_security(
    *,
    expires_at_iso: str,
    check_integrity: bool = True,
    check_debugger: bool = True,
) -> None:
    """Run all active anti-tamper, anti-debug, and time-lock checks."""
    locked, code, reason = is_locked()
    if locked:
        raise SecurityLockError(code or "LOCKED", reason or "Runtime security lock active.")

    if check_debugger:
        if dbg_reason := detect_debugger_or_tracer():
            raise engage_lock("REVERSE_ENGINEERING_LOCK", dbg_reason)

    if exp_reason := verify_evaluation_window(expires_at_iso):
        raise engage_lock("EVALUATION_EXPIRED", exp_reason)

    if check_integrity:
        if tamper_reason := verify_code_integrity():
            raise engage_lock("TAMPER_DETECTED", tamper_reason)


def sign_upstream_payload(body_bytes: bytes, secret: str) -> dict[str, str]:
    """Generate anti-replay HMAC-SHA256 headers for private upstream engine calls."""
    ts = str(int(time.time()))
    nonce = secrets.token_hex(12)
    msg = f"{ts}.{nonce}.".encode("ascii") + body_bytes
    sig = hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return {
        "X-Request-Timestamp": ts,
        "X-Request-Nonce": nonce,
        "X-Request-Signature": sig,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="VeriLead Integrity Seal Utility")
    parser.add_argument("--seal", action="store_true", help="Regenerate integrity.manifest.json")
    parser.add_argument("--verify", action="store_true", help="Verify integrity and runtime status")
    args = parser.parse_args()
    if args.seal:
        out = write_manifest()
        print(f"Sealed {len(PROTECTED_FILES)} modules -> {out}")
    elif args.verify:
        err = verify_code_integrity()
        if err:
            raise SystemExit(f"INTEGRITY FAILED: {err}")
        print("INTEGRITY OK")


if __name__ == "__main__":
    main()
