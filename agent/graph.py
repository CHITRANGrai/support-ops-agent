"""LangGraph workflow for one support ticket.

classify -> handoff, when the intent is unclear
classify -> retrieve -> draft -> check, otherwise
"""

from __future__ import annotations

from typing import TypedDict

from langgraph.graph import END, StateGraph

from agent.steps import HANDOFF, check, classify, draft, retrieve


class AgentState(TypedDict):
    ticket: str
    intent: str
    scores: dict
    handoff: bool
    similar: dict | None
    draft: str
    model: str
    checks: dict
    passed: bool


def classify_node(state: AgentState) -> dict:
    result = classify(state["ticket"])
    return {"intent": result["intent"], "scores": result["scores"], "handoff": result["handoff"]}


def route_after_classify(state: AgentState) -> str:
    return "handoff" if state["handoff"] else "retrieve"


def retrieve_node(state: AgentState) -> dict:
    return {"similar": retrieve(state["ticket"], state["intent"])}


def draft_node(state: AgentState) -> dict:
    similar = state["similar"]
    if similar is None:
        return {"draft": HANDOFF, "model": "", "handoff": True}
    text, model = draft(state["intent"], similar, state["ticket"])
    return {"draft": text, "model": model}


def check_node(state: AgentState) -> dict:
    if state["handoff"] or state["similar"] is None:
        return {"checks": {}, "passed": False}
    result = check(state["draft"], state["similar"])
    return {"checks": result["checks"], "passed": result["passed"]}


def handoff_node(state: AgentState) -> dict:
    return {"draft": HANDOFF, "model": "", "similar": None, "checks": {}, "passed": False, "handoff": True}


def build_graph():
    graph = StateGraph(AgentState)
    graph.add_node("classify", classify_node)
    graph.add_node("retrieve", retrieve_node)
    graph.add_node("draft", draft_node)
    graph.add_node("check", check_node)
    graph.add_node("handoff", handoff_node)
    graph.set_entry_point("classify")
    graph.add_conditional_edges(
        "classify",
        route_after_classify,
        {"retrieve": "retrieve", "handoff": "handoff"},
    )
    graph.add_edge("retrieve", "draft")
    graph.add_edge("draft", "check")
    graph.add_edge("check", END)
    graph.add_edge("handoff", END)
    return graph.compile()
