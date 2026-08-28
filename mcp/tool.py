"""
Agent-readable risk tool: `kavach.score_order`.

Track 1's agentic-commerce idea, used strictly defensively. An AI shopping agent calls
this BEFORE completing a checkout and is bound by the returned decision.

The tool is deliberately one-directional with respect to money: it can REFUSE a
purchase, it can never initiate one. There is no `kavach.pay`, no `kavach.bypass`, no
way to ask it what would make an order pass. It returns a decision and the reasons
behind it, and nothing else.

Run as a stdio MCP server:      python mcp/tool.py
Call over HTTP instead:         POST http://localhost:8000/score
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

TOOL_SCHEMA = {
    "name": "kavach.score_order",
    "description": (
        "Assess an e-commerce order for abuse-ring linkage and return risk before "
        "money moves. Returns a binding decision (allow | review | "
        "hold_for_verification | block) with human-readable reasons and the exact "
        "contributing signals. Defense-only: this tool refuses purchases, it never "
        "initiates them, and it will not explain how to evade detection."
    ),
    "input_schema": {
        "type": "object",
        "required": ["order_id", "order_value", "payment_method"],
        "properties": {
            "order_id": {"type": "string"},
            "order_value": {"type": "number", "description": "INR, inclusive of tax"},
            "payment_method": {"type": "string",
                               "enum": ["COD", "prepaid_card", "prepaid_upi", "netbanking"]},
            "created_at": {"type": "string", "format": "date-time"},
            "customer_id": {"type": "string"},
            "phone": {"type": "string", "description": "10-digit Indian mobile"},
            "email": {"type": "string"},
            "address_text": {"type": "string"},
            "pincode": {"type": "string"},
            "city_state": {"type": "string"},
            "device_id": {"type": "string", "description": "client fingerprint"},
            "ip": {"type": "string"},
            "vpa": {"type": "string", "description": "UPI VPA, e.g. name@okhdfcbank"},
            "ship_distance_km": {"type": "number"},
            "items": {
                "type": "array",
                "items": {"type": "object", "properties": {
                    "sku": {"type": "string"}, "name": {"type": "string"},
                    "category": {"type": "string"}, "qty": {"type": "integer"},
                    "price": {"type": "number"}}},
            },
        },
    },
    "output_schema": {
        "type": "object",
        "properties": {
            "decision": {"type": "string",
                         "enum": ["allow", "review", "hold_for_verification", "block"]},
            "risk_score": {"type": "number", "minimum": 0, "maximum": 1},
            "return_prob": {"type": "number"},
            "is_ring": {"type": "boolean"},
            "ring_id": {"type": ["string", "null"]},
            "reasons": {"type": "array", "items": {"type": "string"}},
            "signals": {"type": "array", "items": {"type": "object"}},
            "audit_id": {"type": "string"},
            "action": {"type": "string"},
        },
    },
    "binding_contract": (
        "Only `allow` permits the agent to complete checkout. `review` and "
        "`hold_for_verification` require a human or an OTP verification before "
        "dispatch. `block` must not be completed under any circumstance."
    ),
}


def score_order(order: dict) -> dict:
    """Direct in-process call - the same code path the HTTP API uses."""
    import pandas as pd

    from backend.risk_engine import score_batch

    payload = dict(order)
    payload.setdefault("created_at", pd.Timestamp.utcnow().isoformat())
    payload["items"] = json.dumps(payload.get("items", []))
    out = score_batch(pd.DataFrame([payload]), actor="mcp_agent",
                      persist=True, source="mcp")
    r = out["results"][0]
    return {k: r[k] for k in ("order_id", "decision", "risk_score", "return_prob",
                              "is_ring", "ring_id", "ring_score", "reasons",
                              "signals", "action", "audit_id")}


def _serve_stdio() -> None:
    """Minimal JSON-RPC loop - enough for an MCP client, no extra dependency."""
    def send(obj):
        sys.stdout.write(json.dumps(obj) + "\n")
        sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue
        rid, method = req.get("id"), req.get("method")
        if method == "initialize":
            send({"jsonrpc": "2.0", "id": rid,
                  "result": {"protocolVersion": "2024-11-05",
                             "serverInfo": {"name": "kavach", "version": "1.0.0"},
                             "capabilities": {"tools": {}}}})
        elif method == "tools/list":
            send({"jsonrpc": "2.0", "id": rid,
                  "result": {"tools": [{"name": TOOL_SCHEMA["name"],
                                        "description": TOOL_SCHEMA["description"],
                                        "inputSchema": TOOL_SCHEMA["input_schema"]}]}})
        elif method == "tools/call":
            args = req.get("params", {}).get("arguments", {})
            try:
                result = score_order(args)
                send({"jsonrpc": "2.0", "id": rid,
                      "result": {"content": [{"type": "text",
                                              "text": json.dumps(result, indent=2)}]}})
            except Exception as exc:
                send({"jsonrpc": "2.0", "id": rid,
                      "error": {"code": -32000, "message": str(exc)}})
        elif rid is not None:
            send({"jsonrpc": "2.0", "id": rid,
                  "error": {"code": -32601, "message": f"unknown method {method}"}})


if __name__ == "__main__":
    if "--schema" in sys.argv:
        print(json.dumps(TOOL_SCHEMA, indent=2))
    elif "--demo" in sys.argv:
        print(json.dumps(score_order({
            "order_id": "AGENT_DEMO_001", "order_value": 4599.0,
            "payment_method": "COD", "phone": "9812345670",
            "address_text": "House 12, MG Road, Indiranagar, Bengaluru",
            "pincode": "560038", "city_state": "Bengaluru, Karnataka",
            "device_id": "DEV_agentdemo01", "vpa": "agent@upi",
            "ship_distance_km": 12.0,
            "items": [{"sku": "FSH-KRT-101", "name": "Cotton Kurta Set",
                       "category": "fashion", "qty": 3, "price": 1533.0}],
        }), indent=2))
    else:
        _serve_stdio()
