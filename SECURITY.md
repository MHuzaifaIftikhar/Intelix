# Security Policy & Anti-Tamper Architecture

## 1. Split Gateway Architecture (IP & Credential Isolation)
Intelix uses a **Zero-Trust Split Gateway** design:
- **Public Evaluation Gateway (This Repository):** Hosts the FastAPI verification gateway, deterministic structural regex gates (`verifier.py`), multimodal LLM intent scorer (`ai_scoring.py`), CRM formula-injection sanitizer, and interactive Judge Dashboard (`static/index.html`).
- **Isolated Upstream Resolution Engine (Private Server):** Multi-stage OSINT graph resolution and entity disambiguation run on an isolated private server behind **HMAC-SHA256 request signatures** (`X-Request-Timestamp`, `X-Request-Nonce`, `X-Request-Signature`) and a strict **Judge Evaluation Quota** (`JUDGE_MAX_REQUESTS=30`).

## 2. Runtime Anti-Reverse-Engineering & Integrity Controls (`security_guard.py`)
To protect evaluation integrity and prevent unauthorized tampering:
1. **SHA-256 Source Integrity Seal (`integrity.manifest.json`):** Every core Python module is cryptographically hashed and sealed. Modifying any protected file immediately engages `HTTP 423 Locked (TAMPER_DETECTED)` and scrubs in-memory tokens.
2. **Active Debugger & Instrumentation Lock:** Detects attached debuggers, trace hooks (`sys.gettrace()`, Python 3.12+ `sys.monitoring`), and reverse-engineering/decompiler modules (`pdb`, `bdb`, `pydevd`, `frida`, `uncompyle6`, `pycdc`), locking execution (`REVERSE_ENGINEERING_LOCK`) and zeroizing runtime secrets.
3. **Time-Locked Evaluation Window (`EVALUATION_EXPIRES_AT`):** Automatically disables the evaluation gateway once the hackathon judging period concludes.
4. **CSV / Spreadsheet Formula-Injection Defense:** All CRM/Sheets outbound fields neutralize `=`, `+`, `-`, and `@` prefixes (`neutralize_csv_formula`).

## 3. Reporting a Vulnerability
Please **do not** open public GitHub issues for security findings. Contact the project authors directly through the official hackathon team submission channel so findings can be triaged confidentially.
