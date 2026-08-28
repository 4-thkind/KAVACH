"""
Append-only audit trail.

Every risk or money decision KAVACH takes is written twice:
  1. audit/audit.jsonl  - append-only file, one JSON object per line. This is the
     record of truth. It is never rewritten, only appended to, so a tampered row is
     visible as a break in the hash chain.
  2. audit_logs table   - a queryable mirror for the dashboard.

Each record carries enough to RECONSTRUCT the decision without the model: the exact
feature vector, the reasons, the policy version, the model version, the actor, and a
hash of the input order. If the model is retrained tomorrow, yesterday's decision is
still explainable from the log alone.
"""
from __future__ import annotations

import hashlib
import json
import os
import threading
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import insert, update

from backend.db import audit_logs, engine

ROOT = Path(__file__).resolve().parents[1]
AUDIT_FILE = Path(os.getenv("AUDIT_FILE", ROOT / "audit" / "audit.jsonl"))
_lock = threading.Lock()  # ponytail: process-local lock; a multi-worker deploy needs
                          # the DB sequence (or an append-only object store) as the
                          # ordering authority instead.
_counter = {"n": 0}


def _next_audit_id() -> str:
    with _lock:
        if _counter["n"] == 0 and AUDIT_FILE.exists():
            _counter["n"] = sum(1 for _ in AUDIT_FILE.open(encoding="utf-8"))
        _counter["n"] += 1
        return f"AUD_{_counter['n']:06d}"


def input_hash(payload: dict) -> str:
    """Stable hash of the scored input - proves the log refers to THIS exact order."""
    blob = json.dumps(payload, sort_keys=True, default=str).encode()
    return "sha256:" + hashlib.sha256(blob).hexdigest()[:32]


def _prev_hash() -> str:
    """Tail hash of the chain, so any deletion or edit of a past line is detectable."""
    if not AUDIT_FILE.exists():
        return "genesis"
    last = None
    with AUDIT_FILE.open(encoding="utf-8") as fh:
        for line in fh:
            if line.strip():
                last = line
    if not last:
        return "genesis"
    return "sha256:" + hashlib.sha256(last.strip().encode()).hexdigest()[:32]


def log(event: str, order_id: str, decision: str, reasons: list[str], *,
        actor: str = "kavach_v1", features: dict | None = None,
        signals: list | dict | None = None, policy_version: str = "v1",
        model_version: str = "return_risk@xgb", overridden_by: str | None = None,
        override_reason: str | None = None, evidence_path: str | None = None,
        detail: dict | None = None, payload: dict | None = None) -> str:
    """Write one audit record to both sinks. Returns the audit_id."""
    audit_id = _next_audit_id()
    ts = datetime.now(timezone.utc)
    record = {
        "ts": ts.isoformat(),
        "audit_id": audit_id,
        "order_id": order_id,
        "event": event,
        "decision": decision,
        "reasons": reasons,
        "signals": signals or [],
        "features": features or {},
        "input_hash": input_hash(payload) if payload else None,
        "prev_hash": _prev_hash(),
        "policy_version": policy_version,
        "model_version": model_version,
        "actor": actor,
        "overridden_by": overridden_by,
        "override_reason": override_reason,
        "evidence_path": evidence_path,
        "detail": detail or {},
    }

    AUDIT_FILE.parent.mkdir(parents=True, exist_ok=True)
    with _lock, AUDIT_FILE.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, default=str) + "\n")

    with engine.begin() as conn:
        conn.execute(insert(audit_logs).values(
            audit_id=audit_id, ts=ts, order_id=order_id, event=event, decision=decision,
            reasons=reasons, signals=signals or [], features=features or {},
            input_hash=record["input_hash"], policy_version=policy_version,
            model_version=model_version, actor=actor, overridden_by=overridden_by,
            override_reason=override_reason, evidence_path=evidence_path,
            detail=record["detail"],
        ))
    return audit_id


def mark_overridden(audit_id: str, by: str, reason: str, new_decision: str) -> None:
    """
    An override never edits history. The original record keeps its decision; we stamp
    who overrode it and append a NEW record carrying the new decision.
    """
    with engine.begin() as conn:
        conn.execute(update(audit_logs)
                     .where(audit_logs.c.audit_id == audit_id)
                     .values(overridden_by=by, override_reason=reason))
    with AUDIT_FILE.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps({
            "ts": datetime.now(timezone.utc).isoformat(),
            "event": "override_marker",
            "supersedes": audit_id,
            "overridden_by": by,
            "override_reason": reason,
            "new_decision": new_decision,
        }) + "\n")


def verify_chain() -> dict:
    """Recompute the hash chain over audit.jsonl. Surfaced on the /audit page."""
    if not AUDIT_FILE.exists():
        return {"ok": True, "records": 0, "broken_at": None}
    prev, n, broken = "genesis", 0, None
    with AUDIT_FILE.open(encoding="utf-8") as fh:
        lines = [ln.strip() for ln in fh if ln.strip()]
    for i, line in enumerate(lines):
        rec = json.loads(line)
        if "prev_hash" in rec:
            if rec["prev_hash"] != prev and broken is None:
                broken = rec.get("audit_id", f"line {i+1}")
            n += 1
        prev = "sha256:" + hashlib.sha256(line.encode()).hexdigest()[:32]
    return {"ok": broken is None, "records": n, "lines": len(lines), "broken_at": broken}
