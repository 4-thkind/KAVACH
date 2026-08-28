"""Pydantic request/response contracts for the KAVACH API."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

Decision = Literal["allow", "review", "hold_for_verification", "block"]


class Item(BaseModel):
    sku: str
    name: str = ""
    category: str = ""
    qty: int = 1
    price: float = 0.0


class OrderIn(BaseModel):
    """One order at checkout time. Only order_id, order_value and payment_method are
    strictly required; every missing signal simply contributes nothing to the score."""
    order_id: str
    created_at: datetime | None = None
    customer_id: str = ""
    phone: str = ""
    email: str = ""
    address_text: str = ""
    pincode: str = ""
    city_state: str = ""
    device_id: str = ""
    ip: str = ""
    vpa: str = ""
    payment_method: Literal["COD", "prepaid_card", "prepaid_upi", "netbanking"] = "COD"
    order_value: float = Field(ge=0)
    items: list[Item] = []
    ship_distance_km: float = 0.0


class ScoreRequest(BaseModel):
    order: OrderIn
    # Score against orders already in the database so the ring graph has context.
    use_db_context: bool = True
    actor: str = "kavach_v1"


class Signal(BaseModel):
    signal: str
    label: str
    value: str
    severity: Literal["low", "medium", "high", "critical"]


class ScoreResponse(BaseModel):
    order_id: str
    decision: Decision
    risk_score: float
    return_prob: float
    is_ring: bool
    ring_id: str | None = None
    ring_score: float = 0.0
    reasons: list[str]
    signals: list[Signal]
    features: dict[str, Any]
    top_contributions: list[dict[str, Any]] = []
    action: str
    audit_id: str
    policy_version: str
    model_version: str
    money_action: dict[str, Any] | None = None


class VerifyRequest(BaseModel):
    order_id: str
    actor: str = "merchant_ops"


class VerifyConfirm(BaseModel):
    order_id: str
    otp: str = Field(min_length=4, max_length=8)
    actor: str = "customer"


class OverrideRequest(BaseModel):
    order_id: str
    new_decision: Decision
    reason: str = Field(min_length=3)
    reviewer: str = Field(min_length=2, description="Human accountable for the override")


class RingAction(BaseModel):
    verdict: Literal["confirmed_abuse", "dismissed_fp"]
    reviewer: str = Field(min_length=2)
    note: str = ""


class PolicyUpdate(BaseModel):
    ring_block_threshold: float | None = Field(default=None, ge=0, le=1)
    ring_review_threshold: float | None = Field(default=None, ge=0, le=1)
    return_hold_threshold: float | None = Field(default=None, ge=0, le=1)
    return_review_threshold: float | None = Field(default=None, ge=0, le=1)
    gross_margin: float | None = Field(default=None, ge=0, le=1)
    verification_cost_inr: float | None = Field(default=None, ge=0)
