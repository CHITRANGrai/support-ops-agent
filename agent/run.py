"""Run the graph on every sample ticket and write public/traces.json."""

from __future__ import annotations

import json
from pathlib import Path

from agent.steps import TICKETS
from agent.graph import build_graph


def run_all() -> list[dict]:
    app = build_graph()
    out = Path(__file__).resolve().parents[1] / "public" / "traces.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    traces = json.loads(out.read_text(encoding="utf-8")) if out.exists() else []
    done = {row["id"] for row in traces if row.get("model") or row.get("handoff")}
    for ticket in TICKETS:
        if ticket["id"] in done:
            continue
        state = app.invoke(
            {
                "ticket": ticket["text"],
                "intent": "",
                "scores": {},
                "handoff": False,
                "similar": None,
                "draft": "",
                "model": "",
                "checks": {},
                "passed": False,
            }
        )
        path = ["classify", "handoff"] if state["handoff"] else ["classify", "retrieve", "draft", "check"]
        traces.append(
            {
                "id": ticket["id"],
                "ticket": ticket["text"],
                "expected_intent": ticket["intent"],
                "path": path,
                "intent": state["intent"],
                "scores": state["scores"],
                "handoff": state["handoff"],
                "similar": state["similar"],
                "draft": state["draft"],
                "model": state.get("model", ""),
                "checks": state["checks"],
                "passed": state["passed"],
            }
        )
        out.write_text(json.dumps(traces, indent=2), encoding="utf-8")
        print(ticket["id"], "handoff" if state["handoff"] else state.get("model", "draft"), flush=True)
    return traces


def main() -> None:
    traces = run_all()
    out = Path(__file__).resolve().parents[1] / "public" / "traces.json"
    handed = sum(1 for row in traces if row["handoff"])
    failed = [row["id"] for row in traces if not row["handoff"] and not row["passed"]]
    missed = [
        row["id"]
        for row in traces
        if row["expected_intent"] != "unclear" and row["intent"] != row["expected_intent"]
    ]
    print(f"traces {len(traces)} handoffs {handed} check_failures {failed} intent_misses {missed}")
    if failed or missed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
