"""
Decision policy - the tunable, human-readable layer between model output and money.

The models produce probabilities. The POLICY turns probabilities into actions, and it
is deliberately kept as a small JSON file rather than baked into the model, because:

  * a merchant ops lead must be able to change risk appetite without a retrain;
  * moving a threshold changes the false-positive bill, and that tradeoff belongs to
    the business, not to the data scientist;
  * "why was this blocked" must be answerable by reading four numbers.

Changing thresholds NEVER retrains anything - /metrics/simulate re-applies the policy
to already-scored held-out probabilities.
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POLICY_PATH = ROOT / "ml" / "policy.json"

DEFAULT_POLICY = {
    "policy_version": "v1",
    # Abuse-Ring Sentinel
    "ring_block_threshold": 0.70,
    "ring_review_threshold": 0.50,
    # Return-Risk Scorer
    "return_hold_threshold": 0.65,
    "return_review_threshold": 0.40,
    # Economics used for the false-positive cost calculation
    "gross_margin": 0.20,          # merchant margin on an order
    "verification_cost_inr": 15.0,  # cost of one OTP verification attempt
    "return_logistics_cost_inr": 120.0,  # forward+reverse leg eaten on a return
    # Verifier bounds (Track 3 style stopping rules)
    "otp_max_attempts": 2,
    "otp_expiry_minutes": 10,
}


def load_policy() -> dict:
    if POLICY_PATH.exists():
        try:
            return {**DEFAULT_POLICY, **json.loads(POLICY_PATH.read_text(encoding="utf-8"))}
        except json.JSONDecodeError:
            pass
    return dict(DEFAULT_POLICY)


def save_policy(policy: dict) -> dict:
    merged = {**load_policy(), **policy}
    POLICY_PATH.parent.mkdir(parents=True, exist_ok=True)
    POLICY_PATH.write_text(json.dumps(merged, indent=2), encoding="utf-8")
    return merged


def decide(return_prob: float, ring: dict | None, policy: dict) -> tuple[str, str, list[str]]:
    """
    Fusion policy. Returns (decision, action, policy_reasons).

    Precedence: ring evidence outranks return probability, because a confirmed ring is
    coordinated abuse (a merchant loses the whole cluster) while a high return
    probability is a single-order margin risk that verification can often rescue.
    """
    reasons = []
    rs = float(ring["ring_score"]) if ring else 0.0

    if ring and rs >= policy["ring_block_threshold"]:
        reasons.append(
            f"Abuse-ring score {rs:.2f} >= block threshold {policy['ring_block_threshold']:.2f}"
        )
        return "block", "money_action_prevented", reasons
    if ring and rs >= policy["ring_review_threshold"]:
        reasons.append(
            f"Abuse-ring score {rs:.2f} >= review threshold {policy['ring_review_threshold']:.2f}"
        )
        return "review", "queued_for_manual_review", reasons
    if return_prob >= policy["return_hold_threshold"]:
        reasons.append(
            f"Return probability {return_prob:.2f} >= hold threshold "
            f"{policy['return_hold_threshold']:.2f}"
        )
        return "hold_for_verification", "otp_verification_requested", reasons
    if return_prob >= policy["return_review_threshold"]:
        reasons.append(
            f"Return probability {return_prob:.2f} >= review threshold "
            f"{policy['return_review_threshold']:.2f}"
        )
        return "review", "queued_for_manual_review", reasons

    reasons.append(
        f"Return probability {return_prob:.2f} below review threshold "
        f"{policy['return_review_threshold']:.2f}; no ring linkage"
    )
    return "allow", "money_action_allowed", reasons


def fp_cost(false_positives: int, avg_order_value: float, policy: dict,
            verifications: int | None = None) -> dict:
    """
    The false-positive bill, in rupees.

    A false positive is a GOOD order we friction-ed. The merchant loses the margin on
    a sale that would have completed, plus the cost of the verification we forced on
    the customer. This is the number the track explicitly asks for and it is the one
    that stops a risk team from cranking thresholds down to zero.
    """
    verifications = false_positives if verifications is None else verifications
    lost_margin = false_positives * avg_order_value * policy["gross_margin"]
    verify = verifications * policy["verification_cost_inr"]
    return {
        "false_positives": false_positives,
        "avg_order_value": round(avg_order_value, 2),
        "gross_margin": policy["gross_margin"],
        "lost_margin_inr": round(lost_margin, 2),
        "verification_cost_inr": round(verify, 2),
        "total_inr": round(lost_margin + verify, 2),
        "formula": (f"{false_positives} FP x Rs {avg_order_value:,.0f} x "
                    f"{policy['gross_margin']:.0%} + {verifications} x "
                    f"Rs {policy['verification_cost_inr']:.0f}"),
    }
