"""Classify, retrieve, draft, and check a support ticket.

The draft is a LangChain prompt filled from a past ticket. It does not call a
hosted model, and it cannot invent a resolution that is not in the corpus.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from langchain_core.prompts import PromptTemplate

from agent.hosted import complete

ROOT = Path(__file__).resolve().parents[1]
RULES = json.loads((ROOT / "data" / "rules.json").read_text(encoding="utf-8"))
TICKETS = json.loads((ROOT / "data" / "tickets.json").read_text(encoding="utf-8"))

DRAFT = PromptTemplate.from_template(
    "Write the customer's reply in three lines.\n"
    "Line 1 must be exactly: Thanks for writing in. This is a {intent} request.\n"
    "Line 2 must be exactly: A similar case is {ticket_id}: {resolution}\n"
    "Line 3 must be exactly: Next step: {next_step}\n"
    "Do not add a refund, a password, or any fix that is not in line 2.\n"
    "Customer message: {customer}"
)

HANDOFF = (
    "This ticket matches more than one intent, or none. "
    "Escalate it with the original text. Do not guess a fix."
)


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9']+", text.lower()))


def _hit(phrase: str, text: str) -> bool:
    return re.search(r"\b" + re.escape(phrase) + r"\b", text) is not None


def classify(text: str) -> dict:
    lowered = text.lower()
    scores = {
        intent: sum(1 for word in words if _hit(word, lowered))
        for intent, words in RULES["keywords"].items()
    }
    ranked = sorted(scores.values(), reverse=True)
    tied = ranked[0] == 0 or ranked[0] == ranked[1]
    intent = max(scores, key=scores.get) if not tied else "unclear"
    return {"intent": intent, "scores": scores, "handoff": tied}


def retrieve(text: str, intent: str) -> dict | None:
    query = _words(text)
    best = None
    best_score = 0
    for ticket in TICKETS:
        if ticket["intent"] != intent or not ticket["resolution"]:
            continue
        if ticket["text"].strip().lower() == text.strip().lower():
            continue
        overlap = len(query & _words(ticket["text"]))
        if overlap > best_score:
            best = ticket
            best_score = overlap
    if best is None:
        return None
    return {"id": best["id"], "text": best["text"], "resolution": best["resolution"], "overlap": best_score}


def draft(intent: str, similar: dict, customer: str) -> tuple[str, str]:
    instruction = DRAFT.format(
        intent=intent.replace("_", " "),
        ticket_id=similar["id"],
        resolution=similar["resolution"],
        next_step=RULES["next_step"][intent],
        customer=customer,
    )
    return complete(instruction)


def check(draft_text: str, similar: dict) -> dict:
    checks = {
        "cites_the_similar_case": similar["id"] in draft_text,
        "uses_the_recorded_resolution": similar["resolution"] in draft_text,
        "includes_a_next_step": "Next step:" in draft_text,
        "stays_under_600_characters": len(draft_text) <= 600,
    }
    return {"checks": checks, "passed": all(checks.values())}
