"""VeriLead AI — Hackathon Evaluation Gateway, Autonomous Outreach & Dashboard Server.

Implements Option A (Public UI + Verification Gateway + Private Hosted Engine)
guarded by active runtime anti-tamper, anti-debugging, and SHA-256 integrity seals,
plus the Zero-Hallucination gated email outreach pipeline (`email_automation/`).
"""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import csv
import io
import json
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from ai_scoring import LeadIntentScorer
from config import settings
from email_automation.outreach_engine import (
    AutomationConfig,
    AutomationConfigUpdate,
    OutreachDraftRequest,
    OutreachEngine,
    OutreachError,
    OutreachSendRequest,
    serialize_verification,
)
from gateway_client import VerificationGateway, load_all_vault_fixtures
from models import LeadInquiry, LeadVerificationResult
from security_guard import SecurityLockError, enforce_runtime_security, is_locked
from verifier import neutralize_csv_formula

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
STATIC_INDEX = STATIC_DIR / "index.html"
MAX_BATCH_SIZE = 100
SSE_CONNECTION_SECONDS = 25.0


def build_outreach_engine() -> OutreachEngine:
    return OutreachEngine(
        base_dir=BASE_DIR,
        mailboxes_path=settings.mailboxes_config_path,
        store_path=settings.outreach_store_path,
        force_dry_run=settings.outreach_dry_run,
        brand_name=settings.outreach_brand_name,
        demo_redirect_email=settings.demo_redirect_email,
        config=AutomationConfig(
            auto_send_enabled=settings.auto_send_enabled,
            min_score_threshold=settings.auto_send_min_score,
            pacing_delay_seconds=settings.outreach_pacing_delay_seconds,
        ),
        gemini_api_key=settings.gemini_api_key,
        gemini_model=settings.gemini_model,
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    enforce_runtime_security(
        expires_at_iso=settings.evaluation_expires_at,
        check_integrity=settings.strict_integrity_check,
        check_debugger=settings.anti_debug_lock,
    )
    app.state.scorer = LeadIntentScorer()
    app.state.gateway = VerificationGateway(app.state.scorer)
    app.state.outreach = build_outreach_engine()
    eng: OutreachEngine = app.state.outreach
    eng.log("success", "Security", "Integrity seal verified · anti-debug lock armed · evaluation window valid.")
    eng.log(
        "info",
        "Outreach",
        f"Sender pool ready ({eng.config_snapshot()['active_senders']} mailboxes, "
        f"{'sandbox dry-run' if eng.dry_run else 'LIVE SMTP'}).",
    )
    yield


app = FastAPI(
    title="VeriLead AI — Autonomous Lead Verification, Intent Scoring & Outreach Gateway",
    description=(
        "Hackathon Evaluation Gateway showcasing zero-hallucination masked contact "
        "verification, multimodal AI commercial-intent scoring, CRM webhook sanitization, "
        "and gated autonomous warm-email outreach."
    ),
    version="1.1.0",
    lifespan=lifespan,
)


@app.middleware("http")
async def runtime_security_middleware(request: Request, call_next):
    try:
        enforce_runtime_security(
            expires_at_iso=settings.evaluation_expires_at,
            check_integrity=settings.strict_integrity_check,
            check_debugger=settings.anti_debug_lock,
        )
    except SecurityLockError as exc:
        return JSONResponse(
            status_code=423,
            content={
                "status": "locked",
                "lock_code": exc.code,
                "detail": exc.message,
            },
        )
    return await call_next(request)


if (STATIC_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"), name="assets")


# --------------------------------------------------------------------------- #
# State accessors
# --------------------------------------------------------------------------- #
def _gateway() -> VerificationGateway:
    gw: VerificationGateway | None = getattr(app.state, "gateway", None)
    if gw is None:
        gw = VerificationGateway(LeadIntentScorer())
        app.state.gateway = gw
    return gw


def _engine() -> OutreachEngine:
    eng: OutreachEngine | None = getattr(app.state, "outreach", None)
    if eng is None:
        eng = build_outreach_engine()
        app.state.outreach = eng
    return eng


def _outreach_http_error(exc: OutreachError) -> HTTPException:
    return HTTPException(status_code=exc.status_code, detail=exc.message)


def _log_pipeline(eng: OutreachEngine, result: LeadVerificationResult) -> None:
    """Narrate the 5-stage pipeline decision trail into the live event log."""
    lid = result.lead_id
    if result.execution_mode == "early_spam_gate":
        eng.log("warn", "Spam Gate", f"'{lid}' blocked by early spam/gibberish gate (score {result.lead_score}).", lead_id=lid)
        return
    eng.log("info", "Spam Gate", f"'{lid}' passed spam gate.", lead_id=lid)
    if result.confirmed_email:
        eng.log(
            "success",
            "Mask Regex",
            f"{result.masked_email} → {result.confirmed_email} (position-exact match, {result.match_method}).",
            lead_id=lid,
        )
    elif result.masked_email:
        eng.log(
            "warn",
            "Mask Regex",
            f"{result.masked_email}: no candidate passed the structural gate — held out (0 false positives).",
            lead_id=lid,
        )
    eng.log(
        "info" if result.lead_score < 7 else "success",
        "AI Score",
        f"'{lid}' intent {result.lead_score}/10 ({result.scoring_model}): {result.score_reasoning}",
        lead_id=lid,
    )
    eng.log(
        "success" if result.crm_eligible else "info",
        "CRM",
        f"'{lid}' {'promoted to CRM (formula-safe payload)' if result.crm_eligible else 'not CRM eligible'}.",
        lead_id=lid,
    )


async def _verify_and_process(inquiry: LeadInquiry, judge_token: str | None) -> dict[str, Any]:
    gw, eng = _gateway(), _engine()
    eng.log("info", "Gateway", f"Verifying '{inquiry.lead_id}' ({inquiry.first_name}, {inquiry.location})…", lead_id=inquiry.lead_id)
    result = await gw.verify_lead(inquiry, judge_token=judge_token)
    _log_pipeline(eng, result)
    rec = eng.record_result(result)
    auto = await eng.maybe_auto_send(rec)
    payload = eng.serialize_record(rec)
    payload["auto_send_result"] = auto
    return payload


# --------------------------------------------------------------------------- #
# UI & system
# --------------------------------------------------------------------------- #
@app.get("/", include_in_schema=False)
async def dashboard_ui():
    if STATIC_INDEX.exists():
        return FileResponse(STATIC_INDEX)
    return HTMLResponse("<h1>VeriLead AI</h1><p>Frontend not built. Run <code>npm run build</code> in <code>frontend/</code>.</p>")


@app.get("/favicon.svg", include_in_schema=False)
async def favicon_svg():
    fav = STATIC_DIR / "favicon.svg"
    if fav.exists():
        return FileResponse(fav, media_type="image/svg+xml")
    raise HTTPException(status_code=404)


@app.get("/favicon.png", include_in_schema=False)
async def favicon():
    fav = STATIC_DIR / "favicon.png"
    if fav.exists():
        return FileResponse(fav)
    raise HTTPException(status_code=404)


@app.get("/health", tags=["system"])
async def health() -> dict[str, Any]:
    locked, code, _ = is_locked()
    gw = _gateway()
    eng = _engine()
    return {
        "status": "locked" if locked else "ok",
        "lock_code": code,
        "mode": "demo" if (settings.demo_mode or not settings.engine_upstream_url) else "live_upstream",
        "integrity_seal_active": settings.strict_integrity_check,
        "anti_debug_lock_active": settings.anti_debug_lock,
        "evaluation_expires_at": settings.evaluation_expires_at,
        "ai_provider": "gemini" if settings.gemini_api_key else ("groq" if settings.groq_api_key else "heuristic-v1"),
        "judge_quota_remaining": gw.quota_remaining,
        "judge_quota_max": settings.judge_max_requests,
        "outreach": eng.config_snapshot(),
    }


@app.get("/api/v1/samples", tags=["demo"])
async def list_demo_samples() -> dict[str, Any]:
    vault = load_all_vault_fixtures()
    return {
        "samples": [item["inquiry"] for item in vault.values()],
    }


# --------------------------------------------------------------------------- #
# Verification
# --------------------------------------------------------------------------- #
@app.post("/api/v1/verify", tags=["verification"])
async def verify_inquiry(
    inquiry: LeadInquiry,
    x_judge_token: str | None = Header(default=None),
) -> dict[str, Any]:
    try:
        payload = await _verify_and_process(inquiry, x_judge_token)
    except PermissionError as exc:
        _engine().log("error", "Judge Quota", str(exc), lead_id=inquiry.lead_id)
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    payload["judge_quota_remaining"] = _gateway().quota_remaining
    return payload


class BatchVerifyRequest(BaseModel):
    leads: list[LeadInquiry] = Field(..., min_length=1, max_length=MAX_BATCH_SIZE)


@app.post("/api/v1/verify/batch", tags=["verification"])
async def verify_batch(
    req: BatchVerifyRequest,
    x_judge_token: str | None = Header(default=None),
) -> dict[str, Any]:
    eng = _engine()
    eng.log("info", "Batch", f"Batch run started: {len(req.leads)} leads.")
    results: list[dict[str, Any]] = []
    for inquiry in req.leads:
        try:
            results.append(await _verify_and_process(inquiry, x_judge_token))
        except PermissionError as exc:
            eng.log("error", "Judge Quota", str(exc), lead_id=inquiry.lead_id)
            results.append({"lead_id": inquiry.lead_id, "error": str(exc), "error_code": 403})
        except Exception as exc:  # upstream/network failure for a single lead
            eng.log("error", "Gateway", f"'{inquiry.lead_id}' failed: {type(exc).__name__}", lead_id=inquiry.lead_id)
            results.append({"lead_id": inquiry.lead_id, "error": type(exc).__name__, "error_code": 502})
    stats = eng.stats()
    eng.log(
        "success",
        "Batch",
        f"Batch complete: {stats['verified_emails']} verified emails, {stats['emails_sent']} sent, "
        f"{stats['spam_blocked']} spam blocked.",
    )
    return {"results": results, "summary": stats, "judge_quota_remaining": _gateway().quota_remaining}


# --------------------------------------------------------------------------- #
# Leads queue
# --------------------------------------------------------------------------- #
@app.get("/api/v1/leads", tags=["outreach"])
async def list_leads() -> dict[str, Any]:
    eng = _engine()
    return {"leads": eng.list_records(), "summary": eng.stats()}


@app.get("/api/v1/leads/export.csv", tags=["outreach"])
async def export_leads_csv() -> Response:
    eng = _engine()
    cols = [
        "lead_id", "name", "location", "email", "phone", "lead_score", "status",
        "email_status", "sent_at", "sender_email", "score_reasoning", "query",
    ]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(cols)
    for rec in sorted(eng.records.values(), key=lambda r: r.order):
        crm = rec.result.to_crm_payload()  # already formula-neutralized + invariant-gated
        row = {
            **crm,
            "status": rec.result.status,
            "email_status": rec.email_status,
            "sent_at": rec.sent_at or "",
            "sender_email": rec.sender_email or "",
        }
        writer.writerow([
            v if isinstance(v, int) else neutralize_csv_formula(v, preserve_newlines=(c == "query"))
            for c in cols
            for v in [row.get(c, "")]
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="verilead_leads.csv"'},
    )


@app.post("/api/v1/session/reset", tags=["outreach"])
async def reset_session() -> dict[str, Any]:
    eng = _engine()
    eng.reset()
    return {"ok": True, "summary": eng.stats()}


# --------------------------------------------------------------------------- #
# Outreach
# --------------------------------------------------------------------------- #
@app.post("/api/v1/outreach/draft", tags=["outreach"])
async def outreach_draft(req: OutreachDraftRequest) -> dict[str, Any]:
    try:
        return await _engine().draft(req.lead_id)
    except OutreachError as exc:
        raise _outreach_http_error(exc) from exc


@app.post("/api/v1/outreach/send", tags=["outreach"])
async def outreach_send(req: OutreachSendRequest) -> dict[str, Any]:
    eng = _engine()
    try:
        result = await eng.send(req.lead_id, subject=req.subject, body=req.body, force=req.force)
    except OutreachError as exc:
        raise _outreach_http_error(exc) from exc
    return {**result, "lead": eng.serialize_record(eng.get_record(req.lead_id))}


@app.get("/api/v1/outreach/history", tags=["outreach"])
async def outreach_history() -> dict[str, Any]:
    eng = _engine()
    return {"history": list(reversed(eng.history)), "summary": eng.stats()}


@app.get("/api/v1/senders", tags=["outreach"])
async def list_senders() -> dict[str, Any]:
    eng = _engine()
    return {"senders": eng.list_senders(), **eng.config_snapshot()}


@app.get("/api/v1/automation/config", tags=["automation"])
async def get_automation_config() -> dict[str, Any]:
    return _engine().config_snapshot()


@app.post("/api/v1/automation/config", tags=["automation"])
async def set_automation_config(update: AutomationConfigUpdate) -> dict[str, Any]:
    return _engine().update_config(update)


# --------------------------------------------------------------------------- #
# Live event log (JSON polling + Server-Sent Events)
# --------------------------------------------------------------------------- #
@app.get("/api/v1/logs", tags=["logs"])
async def get_logs(after: int = 0, limit: int = 300) -> dict[str, Any]:
    eng = _engine()
    return {"logs": eng.logs_since(after, max(1, min(limit, 1000))), "last_id": eng.last_log_id}


@app.get("/api/v1/logs/stream", tags=["logs"])
async def stream_logs(request: Request, after: int = 0) -> StreamingResponse:
    eng = _engine()
    last_event = request.headers.get("last-event-id", "")
    cursor = int(last_event) if last_event.isdigit() else max(0, after)

    async def event_source():
        nonlocal cursor
        loop = asyncio.get_running_loop()
        deadline = loop.time() + SSE_CONNECTION_SECONDS  # client auto-reconnects w/ Last-Event-ID
        yield "retry: 1500\n\n"
        while loop.time() < deadline:
            if await request.is_disconnected():
                return
            items = eng.logs_since(cursor)
            for item in items:
                cursor = item["id"]
                yield f"id: {item['id']}\nevent: log\ndata: {json.dumps(item)}\n\n"
            if not items:
                yield ": keepalive\n\n"
            await asyncio.sleep(0.6)

    return StreamingResponse(
        event_source(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# Keep the original verification serializer available for API consumers
__all__ = ["app", "serialize_verification"]


if __name__ == "__main__":  # pragma: no cover
    import uvicorn

    uvicorn.run("app:app", host="127.0.0.1", port=8080, reload=False)
