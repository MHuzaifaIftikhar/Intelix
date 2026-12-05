# Intelix â€” Autonomous B2B Lead Verification & Intent Scoring Gateway

![Status](https://img.shields.io/badge/Status-Hackathon_Submission-2563eb)
![Python](https://img.shields.io/badge/Python-3.11%2B-3776ab)
![FastAPI](https://img.shields.io/badge/FastAPI-Async_Gateway-009688)
![License](https://img.shields.io/badge/License-All_Rights_Reserved_(Eval_Only)-ef4444)

**Intelix** is an autonomous, asynchronous B2B Sales Intelligence & Lead Qualification pipeline built with **Python**, **FastAPI**, and **Multimodal LLMs (Gemini / Llama-3)**. It eliminates wasted agency spend and slow sales response times by filtering out spam inquiries, mathematically verifying masked/partial contact disclosures with **zero false positives**, scoring commercial buyer readiness (`1â€“10`), and formatting formula-safe CRM/Google Sheets webhooks in real time.

---

## Key Capabilities

- **Zero-Hallucination Structural Gate (`verifier.py`, `models.py`):** Compiles masked contact patterns (e.g. `e***a@v********s.io`, `(512) ***-0184`) into position-exact regular expressionsâ€”blocking fuzzy mismatches, generic `info@` fallbacks, and ambiguous multi-candidate records from polluting CRMs.
- **Early Spam Short-Circuit & Multimodal AI Intent Scoring (`ai_scoring.py`):** Blocks synthetic/gibberish submissions (`score <= 1`) in `<5ms` and evaluates commercial scope, budget realism, timeline urgency, and hiring readiness (`1â€“10`) via **Google Gemini** (with automatic offline heuristic fallback so judges need **zero API keys** to run locally).
- **Split-Gateway IP Protection (`gateway_client.py`):** Cleanly separates the public verification gateway & dashboard from the isolated upstream OSINT resolution engine via **HMAC-SHA256 signed requests** and a hard **Judge Evaluation Quota**.
- **Runtime Anti-Tamper & Anti-Debug Guard (`security_guard.py`):** Protects application integrity via SHA-256 module sealing (`integrity.manifest.json`), active debugger/tracer detection (`HTTP 423 Locked` + secret zeroization), and evaluation window enforcement.
- **Gated Autonomous Outreach (`email_automation/`):** AI warm-pitch drafting, round-robin multi-sender rotation with follow-up continuity, idempotent (never double-email) dispatch, and an Autopilot mode that auto-emails verified leads scoring â‰¥ 7. Outreach is only possible for leads whose `confirmed_email` passed the mask gate and whose score is > 1. Runs in a zero-network sandbox (`dry_run`) unless live `mailboxes.json` credentials are configured.
- **Spreadsheet Formula-Injection Defense:** Neutralizes `=`, `+`, `-`, and `@` prefixes on every CRM/Google Sheets field.

---

## Quickstart (Zero API Keys Needed â€” Runs in 30 Seconds)

```bash
# 1. Install lightweight gateway dependencies
pip install -r requirements.txt

# 2. Verify cryptographic module integrity seal
python security_guard.py --verify

# 3. Launch the Intelix Dashboard & API Gateway (serves the compiled React app at /)
python app.py
```

The compiled React + Tailwind dashboard ships pre-built in `static/`. To rebuild it after editing `frontend/src`:

```bash
cd frontend && npm install && npm run build   # outputs to ../static
```

Open **`http://127.0.0.1:8080`** in your browser to test the interactive Judge Dashboard across all 8 built-in B2B scenarios (Enterprise Resolved, SMB Webmail Resolved, Ambiguous Zero-False-Positive Holdout, and Spam Gate).

---

## Running Automated Tests

Note: Run `unittest` directly (debuggers/coverage tracers intentionally trigger the anti-reverse-engineering lock, which is verified in its own dedicated test case):

```bash
python -m unittest discover -s tests -v
```

---

## Repository Structure

| File | Purpose |
| :--- | :--- |
| `app.py` | FastAPI gateway server, security middleware (`HTTP 423 Locked`), and REST endpoints |
| `frontend/` | React + TypeScript + Tailwind + Recharts dashboard source (built into `static/`) |
| `static/` | Compiled dashboard bundle served by FastAPI at `/` |
| `email_automation/outreach_engine.py` | Zero-Hallucination outreach gate, sender rotation, idempotent send store, Autopilot & live event log |
| `email_automation/pitch_generator.py` | Gemini warm-pitch generator with deterministic offline fallback |
| `email_automation/smtp_dispatcher.py` | Multi-sender SSL SMTP + IMAP archive dispatcher with `dry_run` sandbox |
| `verifier.py` | Position-exact masked email/phone regex compiler & CSV formula sanitizer |
| `models.py` | Strict Pydantic v2 schemas & `confirmed_email` / `confirmed_phone` invariants |
| `ai_scoring.py` | Gemini LLM commercial-intent scorer + deterministic zero-key fallback |
| `gateway_client.py` | Option A HMAC-signed upstream client, judge quota cap, & synthetic demo fixtures |
| `security_guard.py` | SHA-256 integrity seal, debugger/tracer lock, secret zeroization, & expiry check |
| `protect_build.py` | Optional PyArmor time-bombed encryption / Cython binary compiler helper |
| `ARCHITECTURE.md` | System topology & Mermaid data-flow diagrams |
| `SECURITY.md` | Security architecture & responsible disclosure policy |
| `CODE_OF_CONDUCT.md` | Community & ethical B2B data standards |
| `LICENSE` | Proprietary Hackathon Evaluation License (All Rights Reserved) |

---

## Outreach API

| Endpoint | Purpose |
| :--- | :--- |
| `POST /api/v1/verify` Â· `POST /api/v1/verify/batch` | Verify + score one / up to 100 leads (Autopilot dispatches qualifying leads) |
| `POST /api/v1/outreach/draft` | `{lead_id}` â†’ `{subject, body, sender_name, sender_email, model}` |
| `POST /api/v1/outreach/send` | `{lead_id, subject?, body?, force?}` â€” 400 if not mask-verified or score â‰¤ 1, 409 on duplicate |
| `GET/POST /api/v1/automation/config` | `auto_send_enabled`, `min_score_threshold` (2â€“10), `pacing_delay_seconds` (0â€“30) |
| `GET /api/v1/outreach/history` Â· `GET /api/v1/senders` Â· `GET /api/v1/leads` | Send log, sender pool, lead queue |
| `GET /api/v1/leads/export.csv` | Formula-injection-safe CSV export |
| `GET /api/v1/logs` Â· `GET /api/v1/logs/stream` | Live event log (JSON polling / Server-Sent Events) |

---

## License
Copyright (c) 2026 Intelix Authors. **All Rights Reserved.** Provided strictly for official hackathon evaluation under [`LICENSE`](./LICENSE).
