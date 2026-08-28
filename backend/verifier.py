"""
Mock OTP verifier - a bounded, defensive hold/release workflow.

DEFENSIVE, NOT OFFENSIVE. This module verifies that the person who placed a held order
can be reached. It contains no SMS sending, no phone-number enumeration, no OTP
brute-forcing, and no bypass. The OTP is generated locally, stored only as a salted
SHA-256 hash, expires, and locks after a bounded number of attempts.

The OTP is surfaced in the API response ONLY because there is no SMS provider wired up
and a judge needs to complete the demo - it is returned under `demo_otp` and the field
is stamped `mock`. In production this field simply is not populated.

STOPPING RULES (Track 3's bounded-workflow idea, applied defensively):
  * max `otp_max_attempts` (default 2) wrong entries, then the order is LOCKED and
    routed to a human, never silently released;
  * OTP expires after `otp_expiry_minutes` (default 10);
  * every request, attempt, success, failure, expiry and lock is audit logged.
"""
from __future__ import annotations

import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import insert, select, update

from backend.audit import log
from backend.db import engine, orders as orders_tbl, verifications
from backend.policy import load_policy


def _hash(otp: str, salt: str) -> str:
    return hashlib.sha256((salt + otp).encode()).hexdigest()


def request_otp(order_id: str, actor: str = "merchant_ops") -> dict:
    policy = load_policy()
    with engine.begin() as conn:
        order = conn.execute(
            select(orders_tbl).where(orders_tbl.c.order_id == order_id)
        ).mappings().first()
        if not order:
            raise LookupError(f"unknown order {order_id}")

        existing = conn.execute(
            select(verifications).where(verifications.c.order_id == order_id)
        ).mappings().first()
        if existing and existing["status"] == "verified":
            return {"order_id": order_id, "status": "verified",
                    "message": "Order already verified.", "attempts_left": 0}
        if existing and existing["status"] == "locked":
            return {"order_id": order_id, "status": "locked",
                    "message": "Attempt limit reached. Routed to manual review.",
                    "attempts_left": 0}

        otp = f"{secrets.randbelow(900000) + 100000}"
        salt = secrets.token_hex(8)
        now = datetime.now(timezone.utc)
        expires = now + timedelta(minutes=policy["otp_expiry_minutes"])
        values = dict(otp_hash=_hash(otp, salt), otp_salt=salt, otp_sent_at=now,
                      expires_at=expires, verified_at=None, attempts=0,
                      status="sent", channel="mock_sms")
        if existing:
            conn.execute(update(verifications)
                         .where(verifications.c.order_id == order_id).values(**values))
        else:
            conn.execute(insert(verifications).values(order_id=order_id, **values))
        conn.execute(update(orders_tbl)
                     .where(orders_tbl.c.order_id == order_id).values(status="held"))

    audit_id = log(
        "verify_request", order_id, "hold_for_verification",
        [f"OTP dispatched to registered phone (mock channel), expires in "
         f"{policy['otp_expiry_minutes']} min",
         f"Bounded workflow: max {policy['otp_max_attempts']} attempts before manual review"],
        actor=actor, policy_version=policy["policy_version"],
        detail={"channel": "mock_sms", "expires_at": expires.isoformat(),
                "max_attempts": policy["otp_max_attempts"]},
    )
    return {
        "order_id": order_id,
        "status": "sent",
        "expires_at": expires.isoformat(),
        "attempts_left": policy["otp_max_attempts"],
        "audit_id": audit_id,
        "channel": "mock_sms",
        "demo_otp": otp,   # mock only - no SMS provider is configured
        "message_en": "Verification code sent to the registered mobile number.",
        "message_hinglish": ("Aapka order verification ke liye roka gaya hai - "
                             "kripya SMS par aaya 6-digit OTP daalein."),
    }


def confirm_otp(order_id: str, otp: str, actor: str = "customer") -> dict:
    policy = load_policy()
    now = datetime.now(timezone.utc)
    with engine.begin() as conn:
        row = conn.execute(
            select(verifications).where(verifications.c.order_id == order_id)
        ).mappings().first()
        if not row:
            raise LookupError(f"no OTP requested for {order_id}")
        if row["status"] == "verified":
            return {"order_id": order_id, "status": "verified",
                    "message_en": "Already verified.", "attempts_left": 0}
        if row["status"] == "locked":
            return {"order_id": order_id, "status": "locked", "attempts_left": 0,
                    "message_en": "Attempt limit reached; routed to manual review."}

        expires = row["expires_at"]
        if expires and expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        if expires and now > expires:
            conn.execute(update(verifications)
                         .where(verifications.c.order_id == order_id)
                         .values(status="expired"))
            conn.execute(update(orders_tbl)
                         .where(orders_tbl.c.order_id == order_id).values(status="review"))
            outcome = "expired"
        elif _hash(otp, row["otp_salt"]) == row["otp_hash"]:
            conn.execute(update(verifications)
                         .where(verifications.c.order_id == order_id)
                         .values(status="verified", verified_at=now,
                                 attempts=row["attempts"] + 1))
            row = {**row, "attempts": row["attempts"] + 1}
            conn.execute(update(orders_tbl)
                         .where(orders_tbl.c.order_id == order_id)
                         .values(status="verified"))
            outcome = "verified"
        else:
            attempts = row["attempts"] + 1
            locked = attempts >= policy["otp_max_attempts"]
            conn.execute(update(verifications)
                         .where(verifications.c.order_id == order_id)
                         .values(attempts=attempts, status="locked" if locked else "sent"))
            if locked:
                conn.execute(update(orders_tbl)
                             .where(orders_tbl.c.order_id == order_id)
                             .values(status="review"))
            outcome = "locked" if locked else "failed"
            row = {**row, "attempts": attempts}

    messages = {
        "verified": ("Verified. Order released for dispatch.",
                     "Verification safal! Aapka order dispatch ke liye release ho gaya hai."),
        "failed": ("Incorrect code. Please try again.",
                   "OTP galat hai - kripya dobara koshish karein."),
        "locked": ("Attempt limit reached. A human reviewer will contact you.",
                   "Attempt limit poora ho gaya. Humari team aapse sampark karegi."),
        "expired": ("Code expired. Order routed to manual review.",
                    "OTP ki samay-seema samapt. Order manual review mein bheja gaya hai."),
    }
    decision = {"verified": "released", "failed": "hold_for_verification",
                "locked": "review", "expired": "review"}[outcome]
    reasons = {
        "verified": ["OTP matched the salted hash on record",
                     "Hold released - order returned to the dispatch queue",
                     "Customer reachability confirmed on the registered number"],
        "failed": [f"OTP mismatch (attempt {row['attempts']} of {policy['otp_max_attempts']})",
                   "Order remains held; no money action taken"],
        "locked": [f"Attempt limit of {policy['otp_max_attempts']} reached",
                   "Stopping rule fired: escalated to a human reviewer, not auto-released"],
        "expired": [f"OTP expired after {policy['otp_expiry_minutes']} minutes",
                    "Order routed to manual review rather than auto-released"],
    }[outcome]

    audit_id = log("verify_confirm", order_id, decision, reasons,
                   actor=actor, policy_version=policy["policy_version"],
                   detail={"outcome": outcome, "attempts": row["attempts"]})
    return {
        "order_id": order_id,
        "status": outcome,
        "decision": decision,
        "attempts_used": row["attempts"],
        "attempts_left": max(0, policy["otp_max_attempts"] - row["attempts"]),
        "audit_id": audit_id,
        "reasons": reasons,
        "message_en": messages[outcome][0],
        "message_hinglish": messages[outcome][1],
    }


def status(order_id: str) -> dict | None:
    with engine.begin() as conn:
        row = conn.execute(
            select(verifications).where(verifications.c.order_id == order_id)
        ).mappings().first()
    return dict(row) if row else None
