"""Multi-Sender SSL/TLS SMTP + IMAP Sent-Archive Dispatcher.

Adapted from the Warm Leads Email Automation Engine:
- Multi-sender pool load balancing (`lead_index % len(senders)`)
- Strict follow-up sender continuity lock (same rep always follows up)
- Dual Plain-Text + HTML MIME assembly for maximum inbox deliverability
- Automatic IMAP `INBOX.Sent` archiving (e.g., Hostinger / custom IMAP)
- Built-in `dry_run=True` sandbox mode for safe hackathon & local testing
"""

from __future__ import annotations

from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formatdate, make_msgid
import imaplib
import json
import os
import re
import smtplib
import ssl
import time
from typing import Any

DEFAULT_SMTP_HOST = os.getenv("SMTP_HOST", "smtp.hostinger.com")
DEFAULT_SMTP_PORT = int(os.getenv("SMTP_PORT", "465"))
DEFAULT_IMAP_HOST = os.getenv("IMAP_HOST", "imap.hostinger.com")
DEFAULT_IMAP_PORT = int(os.getenv("IMAP_PORT", "993"))
DEFAULT_CONFIG_FILE = os.getenv("MAILBOXES_CONFIG", "mailboxes.json")


def load_mailboxes_config(config_path: str = DEFAULT_CONFIG_FILE) -> dict[str, Any]:
    """Load multi-mailbox rotation config from `mailboxes.json` or `.env`."""
    config: dict[str, Any] = {
        "smtp_host": DEFAULT_SMTP_HOST,
        "smtp_port": DEFAULT_SMTP_PORT,
        "imap_host": DEFAULT_IMAP_HOST,
        "imap_port": DEFAULT_IMAP_PORT,
        "use_ssl": True,
        "default_sender": None,
        "senders": [],
        "brands": {},
    }

    if os.path.exists(config_path):
        try:
            with open(config_path, "r", encoding="utf-8") as fh:
                file_cfg = json.load(fh)
            for key in ("smtp_host", "smtp_port", "imap_host", "imap_port", "use_ssl", "default_sender", "senders", "brands"):
                if key in file_cfg:
                    config[key] = file_cfg[key]
        except Exception:
            pass

    env_email = os.getenv("DEFAULT_SENDER_EMAIL", "").strip()
    env_pass = os.getenv("DEFAULT_SENDER_PASSWORD", "").strip()
    if env_email and env_pass and not config.get("default_sender"):
        config["default_sender"] = {
            "name": os.getenv("DEFAULT_SENDER_NAME", "Alex"),
            "email": env_email,
            "password": env_pass,
            "from_name": os.getenv("DEFAULT_SENDER_FROM", "Alex | VeriLead Solutions"),
        }

    return config


def get_sender_for_lead(
    config: dict[str, Any],
    brand_name: str = "VeriLead Solutions",
    existing_sender_email: str | None = None,
    lead_index: int = 0,
) -> dict[str, Any] | None:
    """Select sender mailbox with strict follow-up continuity and round-robin rotation."""
    senders = config.get("senders", [])

    if existing_sender_email and existing_sender_email.strip():
        target = existing_sender_email.strip().lower()
        for s in senders:
            if s.get("email", "").strip().lower() == target and s.get("password") not in ("", "YOUR_PASSWORD_HERE", None):
                name = s.get("name") or s["email"].split("@")[0].capitalize()
                return {
                    "email": s["email"].strip(),
                    "password": s["password"].strip(),
                    "from_name": f"{name} | {brand_name}",
                    "name": name,
                    "is_followup": True,
                }

    valid_senders = [
        s for s in senders
        if s.get("email") and s.get("password") and s["password"] != "YOUR_PASSWORD_HERE"
    ]
    if valid_senders:
        chosen = valid_senders[lead_index % len(valid_senders)]
        name = chosen.get("name") or chosen["email"].split("@")[0].capitalize()
        return {
            "email": chosen["email"].strip(),
            "password": chosen["password"].strip(),
            "from_name": f"{name} | {brand_name}",
            "name": name,
            "is_followup": False,
        }

    def_sender = config.get("default_sender")
    if def_sender and def_sender.get("email") and def_sender.get("password") not in ("", "YOUR_PASSWORD_HERE", None):
        name = def_sender.get("name") or def_sender["email"].split("@")[0].capitalize()
        return {
            "email": def_sender["email"].strip(),
            "password": def_sender["password"].strip(),
            "from_name": def_sender.get("from_name", f"{name} | {brand_name}"),
            "name": name,
            "is_followup": False,
        }
    return None


def parse_pitch(pitch_text: str) -> tuple[str, str]:
    """Split `Subject: ...\n\nBody` output from LLM pitch generation."""
    lines = (pitch_text or "").strip().splitlines()
    subject = "Quick question regarding your project inquiry"
    body_lines: list[str] = []
    found_subject = False
    for line in lines:
        stripped = line.strip()
        if not found_subject and stripped.lower().startswith("subject:"):
            subject = stripped[8:].strip() or subject
            found_subject = True
        else:
            body_lines.append(line)
    return subject, "\n".join(body_lines).strip()


def ensure_company_signature(
    body_text: str,
    *,
    sender_name: str = "Alex",
    company_name: str | None = None,
    company_phone: str | None = None,
    company_domain: str | None = None,
    portfolio_url: str | None = None,
) -> str:
    """Guarantee every outbound email includes a clean professional sign-off."""
    comp = company_name or os.getenv("AGENCY_NAME", "VeriLead Digital")
    phone = company_phone or os.getenv("AGENCY_PHONE", "")
    dom = company_domain or os.getenv("AGENCY_DOMAIN", "")
    port = portfolio_url or os.getenv("AGENCY_PORTFOLIO_URL", "")

    result = (body_text or "").strip()
    if comp.lower() not in result.lower():
        contact_line = " | ".join(part for part in (phone, dom) if part)
        sig = f"\n\nBest regards,\n{sender_name}\n{comp}"
        if contact_line:
            sig += f"\n{contact_line}"
        result += sig
    if port and port.lower() not in result.lower():
        result += f"\nPortfolio: {port}"
    return result


def send_email_via_smtp(
    *,
    smtp_host: str,
    smtp_port: int,
    sender_info: dict[str, Any],
    recipient_email: str,
    subject: str,
    body_text: str,
    use_ssl: bool = True,
    dry_run: bool = True,
    cc_email: str | None = None,
    imap_host: str | None = None,
    imap_port: int = 993,
) -> dict[str, Any]:
    """Send dual plain-text + HTML email via SSL/STARTTLS SMTP and archive to IMAP Sent."""
    sender_email = sender_info.get("email", "demo-sender@example.com")
    sender_from = sender_info.get("from_name", sender_email)
    sender_password = sender_info.get("password", "")
    domain_part = sender_email.partition("@")[2] or "example.com"

    if dry_run or not sender_password or sender_password == "YOUR_PASSWORD_HERE":
        return {
            "sent": True,
            "mode": "dry_run_sandbox",
            "from": f"{sender_from} <{sender_email}>",
            "to": recipient_email,
            "cc": cc_email,
            "subject": subject,
        }

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"{sender_from} <{sender_email}>"
    msg["To"] = recipient_email
    if cc_email:
        msg["Cc"] = cc_email
    msg["Reply-To"] = sender_email
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain=domain_part)

    recipients = [recipient_email]
    if cc_email and cc_email.strip().lower() != recipient_email.strip().lower():
        recipients.append(cc_email.strip())

    msg.attach(MIMEText(body_text, "plain", "utf-8"))
    safe_html = re.sub(r"&", "&amp;", body_text).replace("<", "&lt;").replace(">", "&gt;").replace("\n", "<br>")
    html_doc = (
        '<html><body style="font-family: Arial, sans-serif; font-size: 14px; '
        f'line-height: 1.6; color: #222222;">{safe_html}</body></html>'
    )
    msg.attach(MIMEText(html_doc, "html", "utf-8"))

    if smtp_port == 465 or use_ssl:
        ctx = ssl.create_default_context()
        with smtplib.SMTP_SSL(smtp_host, smtp_port, context=ctx, timeout=30) as server:
            server.login(sender_email, sender_password)
            server.sendmail(sender_email, recipients, msg.as_string())
    else:
        with smtplib.SMTP(smtp_host, smtp_port, timeout=30) as server:
            server.ehlo()
            server.starttls(context=ssl.create_default_context())
            server.ehlo()
            server.login(sender_email, sender_password)
            server.sendmail(sender_email, recipients, msg.as_string())

    archived = False
    if imap_host:
        try:
            with imaplib.IMAP4_SSL(imap_host, imap_port, timeout=15) as imap_srv:
                imap_srv.login(sender_email, sender_password)
                st, _ = imap_srv.append(
                    "INBOX.Sent", "\\Seen", imaplib.Time2Internaldate(time.time()), msg.as_bytes()
                )
                archived = st == "OK"
        except Exception:
            archived = False

    return {
        "sent": True,
        "mode": "smtp_live",
        "imap_archived": archived,
        "from": f"{sender_from} <{sender_email}>",
        "to": recipient_email,
        "cc": cc_email,
        "subject": subject,
    }
