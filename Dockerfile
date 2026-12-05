FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080 \
    DEMO_MODE=true \
    OUTREACH_DRY_RUN=true \
    STRICT_INTEGRITY_CHECK=true \
    ANTI_DEBUG_LOCK=true

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py ai_scoring.py config.py gateway_client.py models.py security_guard.py verifier.py integrity.manifest.json ./
COPY email_automation ./email_automation
COPY static ./static

RUN python security_guard.py --verify

EXPOSE 8080
CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080}"]
