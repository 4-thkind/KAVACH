"""
KAVACH API - FastAPI.

    uvicorn backend.app:app --reload --port 8000

AUTH: if KAVACH_API_KEY is set in the environment, every mutating endpoint requires an
`X-API-Key` header. If it is unset (the default), the API is open so a judge can run the
demo with zero configuration. Read endpoints are always open.
"""
from __future__ import annotations

import io
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from dotenv import load_dotenv
from fastapi import (Depends, FastAPI, File, Header, HTTPException, Query,
                     UploadFile)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

from sqlalchemy import desc, func, insert, select, update  # noqa: E402

from backend import evidence as evidence_mod  # noqa: E402
from backend import verifier  # noqa: E402
from backend.audit import AUDIT_FILE, log, mark_overridden, verify_chain  # noqa: E402
from backend.db import (audit_logs, engine, init_db, orders as orders_tbl,  # noqa: E402
                        rings as rings_tbl, risk_scores, verifications)
from backend.models import (OverrideRequest, PolicyUpdate, RingAction,  # noqa: E402
                            ScoreRequest, ScoreResponse, VerifyConfirm, VerifyRequest)
from backend.policy import decide, fp_cost, load_policy, save_policy  # noqa: E402
from backend.razorpay_client import adapter_status, get_adapter  # noqa: E402
from backend.risk_engine import score_batch  # noqa: E402

METRICS_PATH = ROOT / "ml" / "metrics.json"
API_KEY = (os.getenv("KAVACH_API_KEY") or "").strip()

app = FastAPI(
    title="KAVACH — AI Risk Manager for Indian D2C",
    version="1.0.0",
    description="Defense-only abuse-ring detection, return-risk scoring, bounded "
                "verification and chargeback evidence. All money actions are TEST MODE.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in
                   os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
                   .split(",")],
    allow_methods=["*"], allow_headers=["*"],
)


def require_key(x_api_key: str | None = Header(default=None)) -> None:
    """Bounded access. No-op unless KAVACH_API_KEY is configured."""
    if API_KEY and x_api_key != API_KEY:
        raise HTTPException(401, "invalid or missing X-API-Key")


@app.on_event("startup")
def _startup() -> None:
    init_db()


# ------------------------------------------------------------------ meta ------------
@app.get("/health")
def health() -> dict:
    with engine.begin() as conn:
        n_orders = conn.execute(select(func.count()).select_from(orders_tbl)).scalar_one()
        n_audit = conn.execute(select(func.count()).select_from(audit_logs)).scalar_one()
    return {
        "status": "ok",
        "orders_in_db": n_orders,
        "audit_records": n_audit,
        "metrics_available": METRICS_PATH.exists(),
        "models_trained": (ROOT / "ml" / "models" / "return_risk.pkl").exists(),
        "api_key_required": bool(API_KEY),
        "money_adapter": adapter_status(),
        "defense_only": True,
    }


@app.get("/policy")
def get_policy() -> dict:
    return load_policy()


@app.post("/policy", dependencies=[Depends(require_key)])
def update_policy(body: PolicyUpdate) -> dict:
    changes = {k: v for k, v in body.model_dump().items() if v is not None}
    if not changes:
        return load_policy()
    before = load_policy()
    after = save_policy(changes)
    log("policy_update", "-", "policy_changed",
        [f"{k}: {before.get(k)} -> {v}" for k, v in changes.items()],
        actor="merchant_ops", detail={"changes": changes})
    return after


# ------------------------------------------------------------------ scoring ---------
@app.post("/score", response_model=ScoreResponse, dependencies=[Depends(require_key)])
def score_one(body: ScoreRequest) -> ScoreResponse:
    """
    Score a single order. This is the endpoint an AI shopping agent or a checkout hook
    calls before money moves - see /mcp/tools for the agent-readable schema.
    """
    order = body.order.model_dump()
    order["created_at"] = order["created_at"] or datetime.now(timezone.utc)
    order["items"] = json.dumps(order["items"])

    frame = [order]
    if body.use_db_context:
        frame = _db_context_rows() + frame

    df = pd.DataFrame(frame)
    out = score_batch(df, actor=body.actor, persist=False, source="api_single")
    me = next(r for r in out["results"] if r["order_id"] == order["order_id"])

    audit_id = log(
        "score", me["order_id"], me["decision"], me["reasons"],
        actor=body.actor, features=me["features"], signals=me["signals"],
        policy_version=out["policy"]["policy_version"], model_version=out["model_version"],
        detail={"return_prob": me["return_prob"], "ring_id": me["ring_id"],
                "ring_score": me["ring_score"], "source": "api_single",
                "context_orders": len(frame) - 1},
        payload=order,
    )
    me["audit_id"] = audit_id

    money = _money_action(order, me, out["policy"]["policy_version"])
    return ScoreResponse(
        **{k: me[k] for k in ("order_id", "decision", "risk_score", "return_prob",
                              "is_ring", "ring_id", "ring_score", "reasons", "signals",
                              "features", "top_contributions", "action")},
        audit_id=audit_id,
        policy_version=out["policy"]["policy_version"],
        model_version=out["model_version"],
        money_action=money,
    )


@app.post("/score/batch", dependencies=[Depends(require_key)])
async def score_batch_endpoint(
    file: UploadFile | None = File(default=None),
    dataset: str = Query("heldout", pattern="^(heldout|train|all|db)$"),
    persist: bool = Query(True),
) -> dict:
    """
    Score a cohort. Either upload a CSV or use one of the seeded datasets.

    `heldout` is the 80-row set the models have never seen - that is the one a judge
    should score, because the numbers on /metrics come from exactly it.
    """
    if file is not None:
        raw = await file.read()
        try:
            df = pd.read_csv(io.BytesIO(raw))
        except Exception as exc:
            raise HTTPException(400, f"could not parse CSV: {exc}")
        missing = {"order_id", "order_value", "payment_method"} - set(df.columns)
        if missing:
            raise HTTPException(400, f"CSV missing required column(s): {sorted(missing)}")
        if "created_at" not in df.columns:
            df["created_at"] = datetime.now(timezone.utc).isoformat()
        source = f"upload:{file.filename}"
        _upsert_orders(df, partition="uploaded")
    elif dataset == "db":
        df = pd.DataFrame(_db_context_rows())
        source = "db"
    else:
        files = {"heldout": ["orders_heldout.csv"], "train": ["orders.csv"],
                 "all": ["orders.csv", "orders_heldout.csv"]}[dataset]
        df = pd.concat([pd.read_csv(ROOT / "data" / f) for f in files], ignore_index=True)
        source = f"dataset:{dataset}"

    if df.empty:
        raise HTTPException(400, "nothing to score")
    out = score_batch(df, persist=persist, source=source)
    out["source"] = source
    return out


def _db_context_rows() -> list[dict]:
    with engine.begin() as conn:
        rows = conn.execute(select(orders_tbl)).mappings().all()
    out = []
    for r in rows:
        d = dict(r)
        d["order_value"] = float(d["order_value"] or 0)
        d["items"] = json.dumps(d["items"] or [])
        d["created_at"] = d["created_at"]
        d.pop("partition", None)
        d.pop("status", None)
        out.append(d)
    return out


def _upsert_orders(df: pd.DataFrame, partition: str) -> None:
    with engine.begin() as conn:
        for _, r in df.iterrows():
            oid = str(r["order_id"])
            exists = conn.execute(
                select(orders_tbl.c.order_id).where(orders_tbl.c.order_id == oid)
            ).first()
            if exists:
                continue
            items = r.get("items", "[]")
            if isinstance(items, str):
                try:
                    items = json.loads(items)
                except json.JSONDecodeError:
                    items = []
            conn.execute(insert(orders_tbl).values(
                order_id=oid,
                created_at=pd.to_datetime(r.get("created_at"), utc=True,
                                          format="mixed").to_pydatetime(),
                customer_id=str(r.get("customer_id", "")),
                phone=str(r.get("phone", "")), email=str(r.get("email", "")),
                address_text=str(r.get("address_text", "")),
                pincode=str(r.get("pincode", "")), city_state=str(r.get("city_state", "")),
                device_id=str(r.get("device_id", "")), ip=str(r.get("ip", "")),
                vpa=str(r.get("vpa", "")),
                payment_method=str(r.get("payment_method", "COD")),
                order_value=float(r.get("order_value", 0) or 0), items=items,
                ship_distance_km=float(r.get("ship_distance_km", 0) or 0),
                label_abuse_ring=int(r.get("label_abuse_ring", 0) or 0),
                label_return=int(r.get("label_return", 0) or 0),
                label_chargeback=int(r.get("label_chargeback", 0) or 0),
                partition=partition, status="pending",
            ))


def _money_action(order: dict, result: dict, policy_version: str) -> dict:
    """The gate. `allow` creates a TEST-mode order; anything else refuses and logs."""
    adapter = get_adapter()
    if result["decision"] != "allow":
        log("money_action", result["order_id"], result["decision"],
            [f"Money action PREVENTED - decision is '{result['decision']}'",
             f"Provider {adapter.name} was never called",
             result["reasons"][0] if result["reasons"] else "policy gate"],
            actor="kavach_gate", policy_version=policy_version,
            detail={"provider": adapter.name, "created": False})
        return {"created": False, "provider": adapter.name, "mode": adapter.mode,
                "reason": f"blocked by KAVACH policy ({result['decision']})"}
    resp = adapter.create_order(order, {**result, "policy_version": policy_version})
    log("money_action", result["order_id"], "allow",
        [f"Money action ALLOWED - {adapter.mode}",
         f"Test order {resp.get('id')} created for Rs {order['order_value']:,.2f}",
         "KAVACH decision written into order notes"],
        actor="kavach_gate", policy_version=policy_version,
        detail={"provider": adapter.name, "created": True,
                "provider_order_id": resp.get("id"), "notes": resp.get("notes")})
    return {**resp, "mode": adapter.mode}


# ------------------------------------------------------------------ orders ----------
@app.get("/orders")
def list_orders(decision: str | None = None, partition: str | None = None,
                q: str | None = None, limit: int = Query(500, le=2000)) -> dict:
    """Latest score per order, joined onto the order row."""
    with engine.begin() as conn:
        rows = conn.execute(select(orders_tbl).limit(limit)).mappings().all()
        scores = conn.execute(
            select(risk_scores).order_by(risk_scores.c.scored_at)
        ).mappings().all()
    latest = {s["order_id"]: dict(s) for s in scores}
    out = []
    for r in rows:
        d = dict(r)
        d["order_value"] = float(d["order_value"] or 0)
        d["created_at"] = str(d["created_at"])
        s = latest.get(d["order_id"], {})
        d.update({
            "return_prob": s.get("return_prob"), "is_ring": bool(s.get("is_ring")),
            "ring_id": s.get("ring_id"), "ring_score": s.get("ring_score") or 0.0,
            "decision": s.get("decision"), "reasons": s.get("reasons") or [],
            "signals": s.get("signals") or [], "audit_id": s.get("audit_id"),
            "risk_score": max(s.get("return_prob") or 0.0, s.get("ring_score") or 0.0),
        })
        d["phone"] = _mask(d["phone"])
        out.append(d)
    if decision:
        out = [o for o in out if o["decision"] == decision]
    if partition:
        out = [o for o in out if o["partition"] == partition]
    if q:
        ql = q.lower()
        out = [o for o in out if ql in json.dumps(o, default=str).lower()]
    return {"count": len(out), "orders": out}


@app.get("/orders/{order_id}")
def get_order(order_id: str) -> dict:
    with engine.begin() as conn:
        o = conn.execute(select(orders_tbl)
                         .where(orders_tbl.c.order_id == order_id)).mappings().first()
        if not o:
            raise HTTPException(404, "order not found")
        s = conn.execute(select(risk_scores).where(risk_scores.c.order_id == order_id)
                         .order_by(desc(risk_scores.c.scored_at))).mappings().first()
        trail = conn.execute(select(audit_logs).where(audit_logs.c.order_id == order_id)
                             .order_by(audit_logs.c.ts)).mappings().all()
    order = dict(o)
    order["order_value"] = float(order["order_value"] or 0)
    order["created_at"] = str(order["created_at"])
    order["phone"] = _mask(order["phone"])
    return {
        "order": order,
        "score": _clean(dict(s)) if s else None,
        "verification": verifier.status(order_id),
        "audit_trail": [_clean(dict(t)) for t in trail],
        "evidence_available": (ROOT / "evidence" / f"{order_id}.json").exists(),
    }


# ------------------------------------------------------------------ rings -----------
@app.get("/rings")
def list_rings() -> dict:
    with engine.begin() as conn:
        rows = conn.execute(select(rings_tbl)
                            .order_by(desc(rings_tbl.c.ring_score))).mappings().all()
    return {"count": len(rows), "rings": [_clean(dict(r)) for r in rows]}


@app.get("/rings/{ring_id}")
def get_ring(ring_id: str) -> dict:
    with engine.begin() as conn:
        r = conn.execute(select(rings_tbl)
                         .where(rings_tbl.c.ring_id == ring_id)).mappings().first()
        if not r:
            raise HTTPException(404, "ring not found")
        members = conn.execute(
            select(orders_tbl).where(orders_tbl.c.order_id.in_(r["members"]))
        ).mappings().all()
        scores = conn.execute(
            select(risk_scores).where(risk_scores.c.order_id.in_(r["members"]))
        ).mappings().all()
    latest = {s["order_id"]: dict(s) for s in scores}
    nodes = []
    for m in members:
        d = dict(m)
        d["order_value"] = float(d["order_value"] or 0)
        d["created_at"] = str(d["created_at"])
        d["phone"] = _mask(d["phone"])
        s = latest.get(d["order_id"], {})
        d.update({"return_prob": s.get("return_prob"), "decision": s.get("decision"),
                  "reasons": s.get("reasons") or []})
        nodes.append(d)
    nodes.sort(key=lambda n: n["created_at"])
    ring = _clean(dict(r))
    ring["nodes"] = nodes
    ring["timeline"] = [{"order_id": n["order_id"], "created_at": n["created_at"],
                         "order_value": n["order_value"],
                         "payment_method": n["payment_method"]} for n in nodes]
    return ring


@app.post("/rings/{ring_id}/action", dependencies=[Depends(require_key)])
def ring_action(ring_id: str, body: RingAction) -> dict:
    with engine.begin() as conn:
        r = conn.execute(select(rings_tbl)
                         .where(rings_tbl.c.ring_id == ring_id)).mappings().first()
        if not r:
            raise HTTPException(404, "ring not found")
        conn.execute(update(rings_tbl).where(rings_tbl.c.ring_id == ring_id)
                     .values(status=body.verdict, reviewed_by=body.reviewer))
        # Dismissing a ring as a false positive RELEASES its members.
        if body.verdict == "dismissed_fp":
            conn.execute(update(orders_tbl)
                         .where(orders_tbl.c.order_id.in_(r["members"]))
                         .values(status="allowed"))

    verdict_text = ("Confirmed as coordinated abuse by a human reviewer"
                    if body.verdict == "confirmed_abuse"
                    else "Dismissed as a FALSE POSITIVE by a human reviewer; "
                         "members released for dispatch")
    audit_id = log("ring_action", ring_id, body.verdict,
                   [verdict_text,
                    f"Ring score at review time: {r['ring_score']}",
                    f"{len(r['members'])} member order(s) affected",
                    f"Reviewer note: {body.note}" if body.note else
                    "No reviewer note supplied"],
                   actor="merchant_ops", overridden_by=body.reviewer,
                   override_reason=body.note or verdict_text,
                   detail={"ring_id": ring_id, "members": r["members"],
                           "verdict": body.verdict})
    return {"ring_id": ring_id, "status": body.verdict, "reviewer": body.reviewer,
            "audit_id": audit_id, "members_affected": len(r["members"])}


# ------------------------------------------------------------------ verify ----------
@app.post("/verify/request", dependencies=[Depends(require_key)])
def verify_request(body: VerifyRequest) -> dict:
    try:
        return verifier.request_otp(body.order_id, body.actor)
    except LookupError as exc:
        raise HTTPException(404, str(exc))


@app.post("/verify/confirm", dependencies=[Depends(require_key)])
def verify_confirm(body: VerifyConfirm) -> dict:
    try:
        return verifier.confirm_otp(body.order_id, body.otp, body.actor)
    except LookupError as exc:
        raise HTTPException(404, str(exc))


@app.get("/verify/queue")
def verify_queue() -> dict:
    """Orders currently sitting in the hold queue, plus their verification state."""
    with engine.begin() as conn:
        rows = conn.execute(
            select(orders_tbl).where(orders_tbl.c.status.in_(["held", "verified"]))
        ).mappings().all()
        scores = conn.execute(select(risk_scores)).mappings().all()
        vs = conn.execute(select(verifications)).mappings().all()
    latest = {s["order_id"]: dict(s) for s in scores}
    vmap = {v["order_id"]: _clean(dict(v)) for v in vs}
    out = []
    for r in rows:
        d = dict(r)
        d["order_value"] = float(d["order_value"] or 0)
        d["created_at"] = str(d["created_at"])
        d["phone"] = _mask(d["phone"])
        s = latest.get(d["order_id"], {})
        d.update({"return_prob": s.get("return_prob"), "decision": s.get("decision"),
                  "reasons": s.get("reasons") or [], "signals": s.get("signals") or []})
        v = vmap.get(d["order_id"], {})
        d["verification"] = {k: v.get(k) for k in
                             ("status", "attempts", "otp_sent_at", "expires_at",
                              "verified_at")} if v else None
        out.append(d)
    out.sort(key=lambda o: (o["verification"] is not None and
                            o["verification"].get("status") == "verified",
                            -(o.get("return_prob") or 0)))
    return {"count": len(out), "orders": out, "policy": load_policy()}


# ------------------------------------------------------------------ audit -----------
@app.get("/audit")
def get_audit(q: str | None = None, event: str | None = None,
              decision: str | None = None, order_id: str | None = None,
              limit: int = Query(300, le=2000)) -> dict:
    with engine.begin() as conn:
        stmt = select(audit_logs).order_by(desc(audit_logs.c.ts))
        if order_id:
            stmt = stmt.where(audit_logs.c.order_id == order_id)
        if event:
            stmt = stmt.where(audit_logs.c.event == event)
        if decision:
            stmt = stmt.where(audit_logs.c.decision == decision)
        rows = conn.execute(stmt.limit(limit)).mappings().all()
    out = [_clean(dict(r)) for r in rows]
    if q:
        ql = q.lower()
        out = [r for r in out if ql in json.dumps(r, default=str).lower()]
    return {"count": len(out), "records": out, "chain": verify_chain()}


@app.get("/audit/chain")
def audit_chain() -> dict:
    return verify_chain()


@app.get("/audit/export")
def audit_export() -> FileResponse:
    if not AUDIT_FILE.exists():
        raise HTTPException(404, "no audit file yet")
    return FileResponse(AUDIT_FILE, media_type="application/x-ndjson",
                        filename="kavach_audit.jsonl")


@app.post("/audit/override", dependencies=[Depends(require_key)])
def override(body: OverrideRequest) -> dict:
    """
    Human override. The machine is not the last word.

    History is never rewritten: the original audit record keeps its decision and is
    stamped with who overrode it, and a NEW record carrying the new decision is
    appended. That is what makes the trail defensible.
    """
    with engine.begin() as conn:
        s = conn.execute(select(risk_scores).where(risk_scores.c.order_id == body.order_id)
                         .order_by(desc(risk_scores.c.scored_at))).mappings().first()
        if not s:
            raise HTTPException(404, "order has not been scored yet")
        old = s["decision"]
        conn.execute(update(orders_tbl).where(orders_tbl.c.order_id == body.order_id)
                     .values(status={"allow": "allowed", "review": "review",
                                     "hold_for_verification": "held",
                                     "block": "blocked"}[body.new_decision]))

    mark_overridden(s["audit_id"], body.reviewer, body.reason, body.new_decision)
    audit_id = log(
        "override", body.order_id, body.new_decision,
        [f"Human override: '{old}' -> '{body.new_decision}'",
         f"Reviewer justification: {body.reason}",
         f"Supersedes machine decision recorded in {s['audit_id']}",
         "Original record retained unmodified; this is an append, not an edit"],
        actor="merchant_ops", overridden_by=body.reviewer, override_reason=body.reason,
        features=s["features"], signals=s["signals"],
        detail={"previous_decision": old, "supersedes": s["audit_id"],
                "return_prob": s["return_prob"], "ring_id": s["ring_id"]},
    )
    return {"order_id": body.order_id, "previous_decision": old,
            "new_decision": body.new_decision, "reviewer": body.reviewer,
            "audit_id": audit_id, "supersedes": s["audit_id"]}


# ------------------------------------------------------------------ metrics ---------
@app.get("/metrics")
def metrics() -> dict:
    if not METRICS_PATH.exists():
        raise HTTPException(503, "ml/metrics.json missing - run `python ml/evaluate.py`")
    return json.loads(METRICS_PATH.read_text(encoding="utf-8"))


@app.get("/metrics/simulate")
def simulate(return_threshold: float = Query(0.4, ge=0, le=1),
             ring_threshold: float = Query(0.7, ge=0, le=1),
             review_threshold: float | None = Query(None, ge=0, le=1)) -> dict:
    """
    Re-apply the policy to the ALREADY-SCORED held-out probabilities.

    No retraining, no refitting - this is pure policy arithmetic over stored model
    output, which is exactly why a merchant can move the slider safely.
    """
    if not METRICS_PATH.exists():
        raise HTTPException(503, "run `python ml/evaluate.py` first")
    m = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
    policy = {**load_policy(),
              "return_hold_threshold": return_threshold,
              "return_review_threshold": review_threshold
              if review_threshold is not None else min(0.4, return_threshold),
              "ring_block_threshold": ring_threshold,
              "ring_review_threshold": min(0.5, ring_threshold)}

    rows = m["heldout_rows"]
    counts = {"allow": 0, "review": 0, "hold_for_verification": 0, "block": 0}
    tp = fp = fn = tn = 0
    fp_values, held_good = [], 0
    caught_ring_orders = 0
    for r in rows:
        ring = {"ring_score": r["ring_score"]} if r["is_ring"] else None
        d, _, _ = decide(r["return_prob"], ring, policy)
        counts[d] += 1
        bad = r["label_return"] == 1 or r["label_abuse_ring"] == 1
        friction = d != "allow"
        if friction and bad:
            tp += 1
            caught_ring_orders += r["label_abuse_ring"]
        elif friction and not bad:
            fp += 1
            fp_values.append(r["order_value"])
            held_good += d == "hold_for_verification"
        elif not friction and bad:
            fn += 1
        else:
            tn += 1

    avg_fp = sum(fp_values) / len(fp_values) if fp_values else \
        m["dataset"]["heldout_avg_order_value"]
    cost = fp_cost(fp, avg_fp, policy, verifications=held_good)
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    missed = fn * (m["dataset"]["heldout_avg_order_value"] * policy["gross_margin"] +
                   policy["return_logistics_cost_inr"])
    return {
        "thresholds": {"return_hold": return_threshold,
                       "return_review": policy["return_review_threshold"],
                       "ring_block": ring_threshold},
        "decision_counts": counts,
        "confusion_matrix": {"tp": tp, "fp": fp, "fn": fn, "tn": tn},
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(2 * precision * recall / (precision + recall), 4)
              if precision + recall else 0.0,
        "friction_rate": round(1 - counts["allow"] / len(rows), 4),
        "ring_orders_caught": caught_ring_orders,
        "false_positive_cost": cost,
        "missed_return_cost_inr": round(missed, 2),
        "net_cost_inr": round(cost["total_inr"] + missed, 2),
        "note": "Policy re-applied to stored held-out probabilities. No model was refit.",
    }


@app.get("/metrics/report")
def metrics_report() -> dict:
    p = ROOT / "ml" / "metrics.md"
    if not p.exists():
        raise HTTPException(404, "ml/metrics.md missing")
    return {"markdown": p.read_text(encoding="utf-8")}


# ------------------------------------------------------------------ evidence --------
@app.get("/evidence")
def evidence_list() -> dict:
    return {"eligible": evidence_mod.eligible_orders()}


@app.post("/evidence/{order_id}", dependencies=[Depends(require_key)])
def evidence_create(order_id: str) -> dict:
    try:
        return evidence_mod.build_packet(order_id)
    except LookupError as exc:
        raise HTTPException(404, str(exc))


@app.get("/evidence/{order_id}")
def evidence_get(order_id: str) -> JSONResponse:
    p = ROOT / "evidence" / f"{order_id}.json"
    if not p.exists():
        raise HTTPException(404, "packet not generated yet")
    return JSONResponse(json.loads(p.read_text(encoding="utf-8")))


@app.get("/evidence/{order_id}/pdf")
def evidence_pdf(order_id: str) -> FileResponse:
    p = ROOT / "evidence" / f"{order_id}.pdf"
    if not p.exists():
        raise HTTPException(404, "PDF not generated (is fpdf2 installed?)")
    return FileResponse(p, media_type="application/pdf",
                        filename=f"kavach_evidence_{order_id}.pdf")


# ------------------------------------------------------------------ agent tool ------
@app.get("/mcp/tools")
def mcp_tools() -> dict:
    """
    Agent-readable tool schema (Track 1's idea, used defensively).

    An AI shopping agent calls kavach.score_order BEFORE completing checkout and is
    bound by the returned decision. The tool is read-only with respect to money: it
    can refuse a purchase, it can never initiate one.
    """
    from mcp.tool import TOOL_SCHEMA
    return {"tools": [TOOL_SCHEMA],
            "usage": "POST /score with {\"order\": {...}} — the `decision` field is "
                     "binding: `allow` may proceed, anything else must not."}


# ------------------------------------------------------------------ helpers ---------
def _clean(d: dict) -> dict:
    return {k: (str(v) if isinstance(v, datetime) else
                float(v) if hasattr(v, "quantize") else v) for k, v in d.items()}


def _mask(p) -> str:
    p = str(p or "")
    return f"{p[:2]}xxxxx{p[-3:]}" if len(p) >= 10 else p
