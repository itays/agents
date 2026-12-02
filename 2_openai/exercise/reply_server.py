"""Resend inbound webhook. Run from 2_openai:

uv run uvicorn exercise.reply_server:app --port 8000
"""

from fastapi import FastAPI, HTTPException, Request

from .pipeline import handle_received_email, verify_webhook

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@app.post("/webhooks/resend")
async def resend_webhook(request: Request) -> dict[str, str]:
    payload = (await request.body()).decode("utf-8", errors="replace")
    try:
        event = verify_webhook(payload, request.headers)
    except Exception:
        raise HTTPException(status_code=401, detail="invalid signature") from None
    if event.get("type") != "email.received":
        return {"status": "ignored"}
    try:
        return await handle_received_email(event)
    except Exception:
        print("[sdr] failed to handle a verified reply")
        raise HTTPException(status_code=500, detail="reply failed") from None
