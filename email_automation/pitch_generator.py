"""Consultative Warm Lead AI Pitch Generator (Gemini + Deterministic Fallback).

Adapted from the Warm Leads Enrichment Pipeline:
- Cleans prospect names & strips caller annotations
- Detects individual vs. business entity greetings automatically
- Generates concise (75–130 word), 6th-grade-readability warm replies tailored to
  the prospect's exact service request, tech stack, timeline, and goals.
"""

from __future__ import annotations

import os
import re
from typing import Any

import httpx

from email_automation.smtp_dispatcher import ensure_company_signature, parse_pitch


def clean_text_artifacts(text: str) -> str:
    if not text:
        return ""
    cleaned = text
    for old, new in (
        ("bUSAiness", "business"),
        ("BUSAiness", "Business"),
        ("USAed", "used"),
        ("USAing", "using"),
        ("USAer", "user"),
        ("indUSAtry", "industry"),
    ):
        cleaned = cleaned.replace(old, new)
    return cleaned.strip()


def clean_prospect_name(raw_name: str) -> str:
    """Strip caller notes, parentheticals, and `Last, First` inversions."""
    if not raw_name:
        return ""
    cleaned = re.sub(r"\(.*?\)", "", clean_text_artifacts(raw_name)).strip()
    if "," in cleaned:
        parts = [p.strip() for p in cleaned.split(",") if p.strip()]
        if len(parts) >= 2:
            notes_re = re.compile(
                r"\b(connect|connected|call|called|no\.|num|number|phone|first|second|alt|voicemail|busy)\b",
                re.I,
            )
            if any(notes_re.search(p) for p in parts[1:]):
                cleaned = parts[0]
            elif len(parts) == 2 and len(parts[0].split()) == 1 and len(parts[1].split()) == 1:
                cleaned = f"{parts[1]} {parts[0]}"
    return cleaned.strip()


def build_greeting_instruction(prospect_name: str) -> tuple[str, str]:
    """Return `(greeting_line, prompt_instruction)` for person vs. business names."""
    name_clean = clean_prospect_name(prospect_name)
    words = name_clean.split()
    company_tokens = {
        "&", "and", "inc", "llc", "ltd", "corp", "group", "co",
        "studio", "labs", "agency", "solutions", "services", "team",
    }
    is_biz = any(tok in name_clean.lower().split() for tok in company_tokens) or ("&" in name_clean)

    if not name_clean or name_clean.lower() in {"unknown", "none", "n/a", "testuser"}:
        return "Hi there,", "Use greeting: 'Hi there,'"
    if is_biz:
        greet = f"Hi {name_clean}," if "team" in name_clean.lower() else f"Hi {name_clean} team,"
        return greet, f"Use greeting: '{greet}'"
    first = words[0]
    first_fmt = first.upper() if "." in first else first.capitalize()
    greet = f"Hi {first_fmt},"
    return greet, f"Use greeting: '{greet}'"


def construct_warm_prompt(
    *,
    prospect_name: str,
    platform: str = "our partner marketplace",
    query: str,
    sender_name: str = "Alex",
    company_name: str = "VeriLead Digital",
    portfolio_url: str = "",
) -> str:
    _, greeting_instruction = build_greeting_instruction(prospect_name)
    portfolio_clause = (
        f"Mention examples of our work at {portfolio_url} and end with a low-friction question."
        if portfolio_url
        else "End with a low-friction question asking if they have 10 minutes this week for a quick chat."
    )
    return f"""You are {sender_name} from {company_name}.
You are replying to a warm inbound B2B lead who posted a project inquiry on {platform}.

LEAD DETAILS:
- Prospect / Business Name: {clean_prospect_name(prospect_name) or 'Not specified'}
- Source Channel: {platform}
- Exact Project Inquiry:
\"\"\"{clean_text_artifacts(query)[:3000]}\"\"\"

STRICT WRITING RULES:
1. Reference their exact project requirements, platform/tools mentioned, and goals so it is unmistakable you read their brief.
2. Explain concisely in plain English how {company_name} delivers this exact scope—zero buzzwords or fluff.
3. Friendly, peer-to-peer consultative tone, 75 to 125 words total, short 1-2 sentence paragraphs.
4. {greeting_instruction}. Never output bracketed placeholders like [Company] or [Date].
5. {portfolio_clause}

OUTPUT FORMAT:
Subject: <Customized subject line>

<Email body>""".strip()


async def generate_warm_pitch(
    *,
    prospect_name: str,
    query: str,
    platform: str = "Inbound Marketplace",
    sender_name: str = "Alex",
    company_name: str | None = None,
    portfolio_url: str | None = None,
    gemini_api_key: str | None = None,
    gemini_model: str = "gemini-flash-lite-latest",
) -> dict[str, Any]:
    """Generate a personalized subject + body with Gemini, falling back cleanly offline."""
    comp = company_name or os.getenv("AGENCY_NAME", "VeriLead Digital")
    port = portfolio_url if portfolio_url is not None else os.getenv("AGENCY_PORTFOLIO_URL", "")
    api_key = gemini_api_key or os.getenv("GEMINI_API_KEY", "").strip()

    prompt = construct_warm_prompt(
        prospect_name=prospect_name,
        platform=platform,
        query=query,
        sender_name=sender_name,
        company_name=comp,
        portfolio_url=port,
    )

    if api_key:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{gemini_model}:generateContent?key={api_key}"
        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.35, "maxOutputTokens": 350},
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(url, json=payload)
                resp.raise_for_status()
                raw_text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
                subj, body = parse_pitch(raw_text)
                body = ensure_company_signature(
                    body, sender_name=sender_name, company_name=comp, portfolio_url=port
                )
                return {"subject": subj, "body": body, "model": gemini_model}
        except Exception:
            pass

    # Deterministic consultative template fallback when offline / no API key
    greeting, _ = build_greeting_instruction(prospect_name)
    first_line = next(
        (ln.split(":", 1)[-1].strip() for ln in query.splitlines() if "category:" in ln.lower()),
        "your project inquiry",
    )
    subj = f"Quick question about your {first_line} project"
    body = (
        f"{greeting}\n\n"
        f"I just reviewed your inquiry regarding {first_line} and wanted to reach out directly. "
        f"Our team at {comp} specializes in delivering clean, conversion-focused builds tailored "
        f"to the exact workflow and timeline you outlined.\n\n"
        f"Do you have 10 minutes this week to walk through your scope and share a clear roadmap?"
    )
    body = ensure_company_signature(
        body, sender_name=sender_name, company_name=comp, portfolio_url=port
    )
    return {"subject": subj, "body": body, "model": "template-fallback-v1"}
