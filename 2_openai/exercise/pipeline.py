"""Code-owned cold-email loop: draft, pick, refine, send, and continue a thread."""

import asyncio
import fcntl
import html
import json
import os
import re
import secrets
import uuid
from collections.abc import Mapping
from contextlib import contextmanager
from email.utils import parseaddr
from pathlib import Path
from typing import Any, Literal

import resend
from agents import Agent, Runner, trace
from dotenv import load_dotenv
from pydantic import BaseModel

REPO_ROOT = Path(__file__).resolve().parents[2]
THREADS_PATH = Path(__file__).resolve().parent / "threads.json"
FROM_ADDRESS = "ComplAI <onboarding@resend.dev>"
DEFAULT_MODEL = "gpt-6-luna"
MAX_REPLIES = 3

load_dotenv(REPO_ROOT / ".env", override=True)

_reply_lock = asyncio.Lock()

REFINER_INSTRUCTIONS = """
You rewrite one cold sales email for ComplAI.
You receive a selected draft. Rewrite it once so it is tighter and more specific.
Keep it a cold email from ComplAI about SOC 2 readiness.
Do not add an explanation.
The first line must be: Subject: <subject line>
Then a blank line, then the plain-text body only.
"""

SDR_INSTRUCTIONS = """
You are an SDR at ComplAI continuing one email thread.
ComplAI is an AI SaaS tool that helps teams prepare for SOC 2 audits:
organize evidence, track controls, and find gaps.

Choose exactly one action:
- reply: answer what they asked, or ask one follow-up. Under 120 words.
- book_call: they want to talk. Propose a 15-minute call. Under 120 words.
- stop: they declined, unsubscribed, or asked not to be contacted.
  Leave text_body and html_body as empty strings.

Do not invent pricing, customers, or certifications.
If you do not know a fact, say so and offer a call.
text_body is plain text. html_body is a simple HTML version of the same text, or empty.
"""


class SdrDecision(BaseModel):
    action: Literal["reply", "book_call", "stop"]
    text_body: str
    html_body: str


def outbound_ready() -> None:
    missing = [
        name
        for name in ("RESEND_API_KEY", "RESEND_INBOUND_DOMAIN", "EMAIL_ADDRESS")
        if not os.getenv(name, "").strip()
    ]
    if missing:
        raise RuntimeError(
            "Missing "
            + ", ".join(missing)
            + " in .env. RESEND_INBOUND_DOMAIN is the host only, such as aldanareo.resend.app."
        )
    inbound_domain()
    prospect = os.environ["EMAIL_ADDRESS"].strip()
    if "@" not in prospect:
        raise RuntimeError("EMAIL_ADDRESS is not an email address.")


def inbound_domain() -> str:
    domain = os.getenv("RESEND_INBOUND_DOMAIN", "").strip().lower()
    if not domain:
        raise RuntimeError("RESEND_INBOUND_DOMAIN is not set.")
    if "@" in domain or domain.startswith("<"):
        raise RuntimeError(
            "RESEND_INBOUND_DOMAIN must be the host only, such as aldanareo.resend.app. "
            "Omit the <foo>@ placeholder."
        )
    return domain


def configure_resend() -> None:
    outbound_ready()
    resend.api_key = os.environ["RESEND_API_KEY"]


def parse_draft(text: str) -> tuple[str, str]:
    cleaned = text.strip()
    lines = cleaned.splitlines()
    if lines and re.fullmatch(r"sales_agent[123]", lines[0].strip().strip("'\"")):
        cleaned = "\n".join(lines[1:]).strip()
    match = re.search(r"(?im)^\s*\**\s*subject:\s*\**\s*(.+?)\s*\**\s*$", cleaned)
    if not match:
        return "SOC 2 readiness with ComplAI", cleaned
    subject = match.group(1).strip().strip("*").strip()[:180]
    body = (cleaned[: match.start()] + cleaned[match.end() :]).strip()
    body = re.sub(r"(?m)^\s*\*+\s*$", "", body).strip()
    return subject or "SOC 2 readiness with ComplAI", body


def text_to_html(text: str) -> str:
    paragraphs = []
    for paragraph in re.split(r"\n\s*\n", text.strip()):
        escaped = html.escape(paragraph).replace("\n", "<br>\n")
        paragraphs.append(f"<p>{escaped}</p>")
    return "\n".join(paragraphs)


def strip_quoted_history(text: str) -> str:
    head = re.split(
        r"\nOn .{0,300}wrote:\s*\n|\n-----Original Message-----|\n_{5,}|\nFrom: .+\nSent: ",
        text,
        maxsplit=1,
        flags=re.IGNORECASE,
    )[0]
    kept = [line for line in head.splitlines() if not line.strip().startswith(">")]
    return "\n".join(kept).strip()


def html_to_text(value: str) -> str:
    text = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", value)
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</p>", "\n\n", text)
    text = re.sub(r"<[^>]+>", "", text)
    return html.unescape(text).strip()


def parse_address(value: str | None) -> str:
    if not value:
        return ""
    _, address = parseaddr(value)
    return (address or value).strip()


def thread_id_from_addresses(addresses: list[str], domain: str) -> str | None:
    for raw in addresses:
        address = parse_address(raw)
        local, _, host = address.lower().partition("@")
        if host == domain and local:
            return local
    return None


def reply_subject(subject: str) -> str:
    stripped = subject.strip()
    if stripped.lower().startswith("re:"):
        return stripped
    return f"Re: {stripped}"


def _empty_store() -> dict[str, Any]:
    return {"threads": {}}


@contextmanager
def _locked_store():
    THREADS_PATH.parent.mkdir(parents=True, exist_ok=True)
    THREADS_PATH.touch(exist_ok=True)
    with THREADS_PATH.open("r+", encoding="utf-8") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            raw = handle.read()
            data = json.loads(raw) if raw.strip() else _empty_store()
            data.setdefault("threads", {})
            yield data
            handle.seek(0)
            handle.truncate()
            json.dump(data, handle, indent=2, ensure_ascii=False)
            handle.write("\n")
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def read_thread(thread_id: str) -> dict[str, Any] | None:
    with _locked_store() as data:
        thread = data["threads"].get(thread_id)
        return json.loads(json.dumps(thread)) if thread else None


def write_thread(thread: dict[str, Any]) -> None:
    with _locked_store() as data:
        data["threads"][thread["id"]] = thread


def _new_thread_id() -> str:
    with _locked_store() as data:
        existing = set(data["threads"])
    for _ in range(5):
        thread_id = secrets.token_hex(4)
        if thread_id not in existing:
            return thread_id
    raise RuntimeError("Could not allocate a thread id.")


def _send(
    *,
    to: str,
    subject: str,
    text_body: str,
    html_body: str,
    reply_to: str,
    headers: dict[str, str],
) -> str:
    configure_resend()
    result = resend.Emails.send(
        {
            "from": FROM_ADDRESS,
            "to": [to],
            "subject": subject,
            "text": text_body,
            "html": html_body,
            "reply_to": reply_to,
            "headers": headers,
        }
    )
    return str(result["id"])


async def draft_refine_and_send(
    writers: list[Agent], picker: Agent, model: str
) -> dict[str, Any]:
    """Draft with three agents, pick a winner, rewrite it once, and send it."""
    outbound_ready()
    if len(writers) != 3:
        raise ValueError("Pass the three sales agents, in order.")

    message = "Write a cold sales email"
    refiner = Agent(name="Sales Refiner", instructions=REFINER_INSTRUCTIONS, model=model)
    with trace("Exercise refine and send"):
        results = await asyncio.gather(*(Runner.run(agent, message) for agent in writers))
        labeled = "\n\n".join(
            f"sales_agent{index}:\n\n{result.final_output}"
            for index, result in enumerate(results, start=1)
        )
        best = await Runner.run(picker, "Cold sales emails:\n\n" + labeled)
        refined = await Runner.run(
            refiner,
            "Rewrite this selected cold email:\n\n" + best.final_output,
        )

    subject, text_body = parse_draft(refined.final_output)
    if not text_body:
        raise RuntimeError("The refiner returned an empty email.")
    html_body = text_to_html(text_body)
    thread_id = _new_thread_id()
    domain = inbound_domain()
    reply_to = f"{thread_id}@{domain}"
    message_id = f"<{uuid.uuid4()}@{domain}>"
    prospect = os.environ["EMAIL_ADDRESS"].strip()
    _send(
        to=prospect,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
        reply_to=reply_to,
        headers={"Message-ID": message_id, "X-Thread-Id": thread_id},
    )
    thread = {
        "id": thread_id,
        "prospect": prospect,
        "subject": subject,
        "reply_to": reply_to,
        "turns": [{"role": "agent", "text": text_body}],
        "status": "open",
        "reply_count": 0,
        "message_ids": [message_id],
        "processed_email_ids": [],
    }
    write_thread(thread)
    print(f"[sdr] sent to {prospect}")
    print(f"[sdr] reply-to {reply_to}")
    return thread


def _field(value: Any, key: str, default: Any = None) -> Any:
    if isinstance(value, Mapping):
        return value.get(key, default)
    return getattr(value, key, default)


def _addresses(payload: Mapping[str, Any], received: Any) -> list[str]:
    found: list[str] = []
    for source in (payload, received):
        for key in ("to", "cc", "received_for"):
            values = _field(source, key) or []
            if isinstance(values, str):
                found.append(values)
            else:
                found.extend(str(item) for item in values)
    return found


def _prospect_text(received: Any) -> str:
    text = _field(received, "text") or ""
    if not str(text).strip():
        text = html_to_text(str(_field(received, "html") or ""))
    stripped = strip_quoted_history(str(text))
    return stripped or "(The reply had no new text outside the quoted thread.)"


def _transcript(thread: dict[str, Any]) -> str:
    lines = []
    for turn in thread["turns"]:
        speaker = "SDR" if turn["role"] == "agent" else "Prospect"
        lines.append(f"{speaker}:\n{turn['text']}")
    return "\n\n".join(lines)


def sdr_agent(model: str) -> Agent:
    return Agent(
        name="SDR",
        instructions=SDR_INSTRUCTIONS,
        model=model,
        output_type=SdrDecision,
    )


def verify_webhook(payload: str, headers: Mapping[str, str]) -> dict[str, Any]:
    secret = os.getenv("RESEND_WEBHOOK_SECRET", "").strip()
    if not secret:
        raise ValueError("RESEND_WEBHOOK_SECRET is not set")
    event = resend.Webhooks.verify(
        {
            "payload": payload,
            "headers": {
                "id": headers.get("svix-id", ""),
                "timestamp": headers.get("svix-timestamp", ""),
                "signature": headers.get("svix-signature", ""),
            },
            "webhook_secret": secret,
        }
    )
    if not isinstance(event, dict):
        raise ValueError("webhook payload was not an object")
    return event


async def handle_received_email(
    event: dict[str, Any], model: str = DEFAULT_MODEL
) -> dict[str, str]:
    """Continue one stored thread from a verified email.received event."""
    data = event.get("data") or {}
    email_id = str(data.get("email_id") or "")
    if not email_id:
        raise RuntimeError("email.received event had no email_id")

    async with _reply_lock:
        domain = inbound_domain()
        thread_id = thread_id_from_addresses(_addresses(data, {}), domain)
        if not thread_id:
            print("[sdr] ignored reply with no thread id")
            return {"status": "ignored", "reason": "no_thread"}

        thread = read_thread(thread_id)
        if thread is None:
            print(f"[sdr] ignored unknown thread {thread_id}")
            return {"status": "ignored", "reason": "unknown_thread"}
        if email_id in thread["processed_email_ids"]:
            return {"status": "duplicate"}
        if thread["status"] != "open" or thread["reply_count"] >= MAX_REPLIES:
            print(f"[sdr] ignored closed thread {thread_id}")
            return {"status": "ignored", "reason": "closed"}

        sender = parse_address(str(data.get("from") or ""))
        if sender.lower() != thread["prospect"].lower():
            print(f"[sdr] ignored sender {sender or '(missing)'} on thread {thread_id}")
            return {"status": "ignored", "reason": "sender"}

        configure_resend()
        received = resend.Emails.Receiving.get(email_id)
        prospect_text = _prospect_text(received)
        result = await Runner.run(
            sdr_agent(model),
            (
                f"Thread subject: {thread['subject']}\n\n"
                f"Conversation so far:\n{_transcript(thread)}\n\n"
                f"New reply from the prospect:\n{prospect_text}"
            ),
        )
        decision = result.final_output
        if not isinstance(decision, SdrDecision):
            decision = SdrDecision.model_validate(decision)

        latest = read_thread(thread_id)
        if latest is None or email_id in latest["processed_email_ids"]:
            return {"status": "duplicate"}
        if latest["status"] != "open" or latest["reply_count"] >= MAX_REPLIES:
            return {"status": "ignored", "reason": "closed"}
        thread = latest
        thread["turns"].append({"role": "prospect", "text": prospect_text})
        thread["processed_email_ids"].append(email_id)

        inbound_message_id = str(data.get("message_id") or _field(received, "message_id") or "")
        if decision.action == "stop":
            thread["status"] = "stopped"
            write_thread(thread)
            print(f"[sdr] stopped thread {thread_id}")
            return {"status": "stopped"}

        if decision.action not in {"reply", "book_call"}:
            raise RuntimeError(f"Unexpected SDR action: {decision.action}")
        text_body = decision.text_body.strip()
        if not text_body:
            raise RuntimeError("SDR returned an empty reply.")

        references = [item for item in thread["message_ids"] if item]
        if inbound_message_id and inbound_message_id not in references:
            references.append(inbound_message_id)
        outbound_message_id = f"<{uuid.uuid4()}@{domain}>"
        headers = {
            "Message-ID": outbound_message_id,
            "X-Thread-Id": thread_id,
        }
        if references:
            headers["References"] = " ".join(references)
        if inbound_message_id:
            headers["In-Reply-To"] = inbound_message_id
        _send(
            to=thread["prospect"],
            subject=reply_subject(thread["subject"]),
            text_body=text_body,
            html_body=decision.html_body.strip() or text_to_html(text_body),
            reply_to=thread["reply_to"],
            headers=headers,
        )
        thread["turns"].append({"role": "agent", "text": text_body})
        thread["message_ids"] = [*references, outbound_message_id]
        thread["reply_count"] += 1
        if decision.action == "book_call":
            thread["status"] = "booked"
        write_thread(thread)
        print(f"[sdr] {decision.action} on thread {thread_id}")
        return {"status": decision.action}
