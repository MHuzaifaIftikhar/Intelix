# System Architecture â€” Intelix

## High-Level Split Gateway Topology

```mermaid
flowchart LR
    A["Inbound Marketplace Inquiry<br/>(Masked Email / Phone + Scope)"] --> B["Security Guard Middleware<br/>(SHA-256 Seal + Anti-Debug + Time-Lock)"]
    B --> C["Stage 0: Early Spam Gate<br/>(Score <= 1 Blocked Instantly)"]
    C --> D{"Execution Mode"}
    D -- "DEMO_MODE=true" --> E["Local Structural Verifier<br/>+ Synthetic Benchmark Fixtures"]
    D -- "Live Judge Token" --> F["Signed HMAC-SHA256 Client<br/>(Quota-Capped Upstream Engine)"]
    E --> G["Zero-Hallucination Regex Gate<br/>(confirmed_email / confirmed_phone)"]
    F --> G
    G --> H["Multimodal AI Intent Scorer<br/>(Gemini / Llama-3 / Heuristic 1-10)"]
    H --> I{"Verified Contact >= 1?"}
    I -- "Yes" --> J["Formula-Safe CRM / Sheets Payload"]
    I -- "No" --> K["Held in Memory Queue<br/>(0 False Positives)"]
```

## Core Engineering Guarantees

1. **Zero-Hallucination Contact Promotion (`models.py` & `verifier.py`)**
   - Every candidate email must satisfy `parse_masked_email(masked_email).email_regex.fullmatch(email)` across exact character length, visible anchor characters, and canonicalized provider domains.
   - Ambiguous multi-resident or unverified candidates are retained in memory (`status="candidates"`) and **never** exported to CRM/Sheets.
2. **Early Token & API Cost Protection (`ai_scoring.py`)**
   - Gibberish/bot submissions (`score <= 1`) short-circuit in `<5ms` before consuming upstream OSINT or LLM API quota.
3. **Defense-in-Depth Runtime Security (`security_guard.py`)**
   - Combines SHA-256 file sealing, debugger/tracer lockouts, secret zeroization, and HMAC-SHA256 request signing.
