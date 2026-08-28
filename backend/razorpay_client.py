"""
Money-action adapter. TEST MODE ONLY.

KAVACH gates money. This module is the thing being gated - the single place where an
"allow" decision turns into an actual order creation, and where a "block" decision
turns into a refusal that is logged rather than a silent no-op.

TWO BACKENDS, ONE INTERFACE
  * MockAdapter (default)     - RAZORPAY_ENABLED=false. Same call shape, same audit
                                semantics, no network. The whole app runs with no keys.
  * RazorpayAdapter (opt-in)  - RAZORPAY_ENABLED=true with rzp_test_* credentials.
                                Calls the Razorpay Orders API in TEST MODE.

HARD SAFETY RAILS
  * A key that does not start with `rzp_test_` is REFUSED at construction. There is no
    flag, env var or code path in this repo that will talk to a live key.
  * Only order creation is implemented. No capture, no payout, no refund, no transfer.
  * The KAVACH decision is written into `notes` on every created order, so the money
    record itself carries the reason it was allowed.
"""
from __future__ import annotations

import hashlib
import os
from datetime import datetime, timezone

TEST_KEY_PREFIX = "rzp_test_"


class MoneyActionRefused(Exception):
    pass


class MockAdapter:
    """Internal test adapter - identical flow and audit semantics, zero network."""

    name = "mock"
    mode = "TEST MODE (internal mock adapter)"
    enabled = False

    def create_order(self, order: dict, decision: dict) -> dict:
        oid = order["order_id"]
        rid = "order_MOCK" + hashlib.sha256(oid.encode()).hexdigest()[:10].upper()
        return {
            "created": True,
            "provider": "mock",
            "mode": "test",
            "id": rid,
            "amount": int(round(float(order["order_value"]) * 100)),
            "currency": "INR",
            "receipt": oid,
            "status": "created",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "notes": _notes(oid, decision),
        }


class RazorpayAdapter:
    """Razorpay Orders API, test keys only."""

    name = "razorpay"
    mode = "RAZORPAY TEST MODE"
    enabled = True

    def __init__(self, key_id: str, key_secret: str):
        if not key_id.startswith(TEST_KEY_PREFIX):
            raise MoneyActionRefused(
                f"RAZORPAY_KEY_ID must start with '{TEST_KEY_PREFIX}'. "
                "KAVACH refuses to initialise against a live key."
            )
        import razorpay  # imported lazily so the dependency stays optional
        self.key_id = key_id
        self.client = razorpay.Client(auth=(key_id, key_secret))

    def create_order(self, order: dict, decision: dict) -> dict:
        oid = order["order_id"]
        resp = self.client.order.create({
            "amount": int(round(float(order["order_value"]) * 100)),
            "currency": "INR",
            "receipt": oid,
            "notes": _notes(oid, decision),
        })
        return {"created": True, "provider": "razorpay", "mode": "test", **resp}


def _notes(order_id: str, decision: dict) -> dict:
    """Razorpay `notes` are capped at 15 keys / 256 chars each - keep it tight."""
    return {
        "kavach_decision": str(decision.get("decision", "")),
        "kavach_risk_score": f"{decision.get('risk_score', 0):.4f}",
        "kavach_return_prob": f"{decision.get('return_prob', 0):.4f}",
        "kavach_ring_id": str(decision.get("ring_id") or "none"),
        "kavach_audit_id": str(decision.get("audit_id", "")),
        "kavach_policy": str(decision.get("policy_version", "v1")),
        "kavach_top_reason": str((decision.get("reasons") or [""])[0])[:250],
        "kavach_order_id": order_id,
    }


def _resolve():
    """
    Returns (adapter, fallback_reason). Never raises on missing credentials - the demo
    must run without them - but a LIVE key is always a hard refusal, never a fallback.
    """
    if os.getenv("RAZORPAY_ENABLED", "false").strip().lower() not in ("1", "true", "yes"):
        return MockAdapter(), None
    key_id = (os.getenv("RAZORPAY_KEY_ID") or "").strip()
    key_secret = (os.getenv("RAZORPAY_KEY_SECRET") or "").strip()
    if not key_id or not key_secret:
        return MockAdapter(), "RAZORPAY_ENABLED=true but no credentials are set"
    try:
        return RazorpayAdapter(key_id, key_secret), None
    except MoneyActionRefused:
        raise  # a live key is never silently downgraded
    except ImportError:
        return MockAdapter(), "razorpay SDK not installed (`pip install razorpay`)"
    except Exception as exc:
        return MockAdapter(), f"Razorpay client unavailable: {exc}"


def get_adapter():
    return _resolve()[0]


def adapter_status() -> dict:
    adapter, fallback = _resolve()
    key = (os.getenv("RAZORPAY_KEY_ID") or "").strip()
    requested = os.getenv("RAZORPAY_ENABLED", "false").strip().lower() in ("1", "true", "yes")
    return {
        "provider": adapter.name,
        "mode": adapter.mode,
        "razorpay_enabled": adapter.name == "razorpay",
        "razorpay_requested": requested,
        "fallback_reason": fallback,
        "test_mode_only": True,
        "key_id_masked": (key[:12] + "..." + key[-4:]) if len(key) > 15 else None,
        "note": ("Set RAZORPAY_ENABLED=true with rzp_test_* credentials to create real "
                 "TEST-mode orders. The app is fully functional without them."),
    }
