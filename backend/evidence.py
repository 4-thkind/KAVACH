"""
Chargeback evidence responder.

When a prepaid order is charged back, the merchant has a short window to submit
evidence to the acquirer. Assembling that packet by hand - invoice, delivery proof,
communication log, the risk assessment made at order time - is exactly the kind of
work that quietly bleeds a D2C team's week.

KAVACH assembles it automatically from artifacts it already holds, because it scored
the order before dispatch: the risk decision, the signals, the audit chain. That is the
argument the merchant actually needs - "we assessed this order, here is what we saw,
here is proof we delivered it".

Both a JSON packet (always) and a PDF (when fpdf2 is installed) are written to
evidence/. JSON is the machine-readable record; the PDF is what gets uploaded.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import desc, select

from backend.audit import log
from backend.db import audit_logs, engine, orders as orders_tbl, risk_scores

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE_DIR = ROOT / "evidence"


def _delivery_proof(order: dict) -> dict:
    """
    Deterministic mock logistics trail derived from the order id.

    Clearly labelled as simulated - no courier API is wired up. The structure mirrors a
    real Delhivery/Bluedart POD payload so the packet shape is credible.
    """
    seed = int(hashlib.sha256(order["order_id"].encode()).hexdigest()[:8], 16)
    created = order["created_at"]
    if isinstance(created, str):
        created = datetime.fromisoformat(created)
    courier = ["Delhivery", "Bluedart", "Ekart", "Shadowfax"][seed % 4]
    awb = f"{['DL','BD','EK','SF'][seed % 4]}{seed % 10**9:09d}"
    picked = created + timedelta(hours=6 + seed % 10)
    delivered = picked + timedelta(days=1 + seed % 4, hours=seed % 9)
    return {
        "simulated": True,
        "courier": courier,
        "awb": awb,
        "pickup_at": picked.isoformat(),
        "delivered_at": delivered.isoformat(),
        "delivery_status": "DELIVERED",
        "pod_signature": f"POD/{awb}/{order['pincode']}",
        "delivered_to_pincode": order["pincode"],
        "otp_confirmed_at_doorstep": bool(seed % 2),
        "note": "Simulated courier trail. Wire a real logistics webhook to replace this.",
    }


def _communication_log(order: dict, delivery: dict) -> list[dict]:
    """
    Timestamps are derived from the courier trail, not invented independently — a packet
    whose comms log contradicts its own proof of delivery is worse than no packet.
    """
    created = order["created_at"]
    if isinstance(created, str):
        created = datetime.fromisoformat(created)
    picked = datetime.fromisoformat(delivery["pickup_at"])
    delivered = datetime.fromisoformat(delivery["delivered_at"])
    return [
        {"at": created.isoformat(), "channel": "email", "direction": "outbound",
         "subject": f"Order {order['order_id']} confirmed",
         "body": f"Thanks! Your order of Rs {float(order['order_value']):,.2f} is confirmed."},
        {"at": picked.isoformat(), "channel": "sms", "direction": "outbound",
         "subject": "Shipped",
         "body": f"Shipped via {delivery['courier']}. Track with AWB {delivery['awb']}."},
        {"at": delivered.isoformat(), "channel": "sms", "direction": "outbound",
         "subject": "Delivered",
         "body": (f"Delivered to pincode {delivery['delivered_to_pincode']}. "
                  "Reply HELP within 7 days for any issue.")},
    ]


def build_packet(order_id: str, actor: str = "kavach_v1") -> dict:
    with engine.begin() as conn:
        order = conn.execute(
            select(orders_tbl).where(orders_tbl.c.order_id == order_id)
        ).mappings().first()
        if not order:
            raise LookupError(f"unknown order {order_id}")
        score = conn.execute(
            select(risk_scores).where(risk_scores.c.order_id == order_id)
            .order_by(desc(risk_scores.c.scored_at))
        ).mappings().first()
        trail = conn.execute(
            select(audit_logs).where(audit_logs.c.order_id == order_id)
            .order_by(audit_logs.c.ts)
        ).mappings().all()

    order = dict(order)
    items = order["items"] if isinstance(order["items"], list) else json.loads(order["items"] or "[]")
    subtotal = sum(float(i["price"]) * int(i["qty"]) for i in items)

    delivery = _delivery_proof(order)
    packet = {
        "packet_version": "kavach-evidence-v1",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "merchant": {
            "name": "Kavach Demo D2C Pvt Ltd",
            "gstin": "29AAACK0000A1Z5 (demo)",
            "support": "support@kavach-demo.in",
            "dispatch_hub": "Bengaluru, Karnataka",
        },
        "dispute": {
            "order_id": order_id,
            "reason_code": "13.1 Merchandise/Services Not Received (simulated)",
            "representment_argument": (
                "The order was risk-assessed before dispatch, delivered to the "
                "cardholder's registered pincode with courier proof of delivery, and "
                "the customer was notified at confirmation, shipment and delivery. "
                "The pre-dispatch risk assessment and its full audit trail are attached."
            ),
        },
        "order": {
            "order_id": order_id,
            "created_at": str(order["created_at"]),
            "customer_id": order["customer_id"],
            "phone_masked": _mask(order["phone"]),
            "email": order["email"],
            "shipping_address": order["address_text"],
            "pincode": order["pincode"],
            "city_state": order["city_state"],
            "payment_method": order["payment_method"],
            "order_value_inr": float(order["order_value"]),
            "status": order["status"],
        },
        "invoice": {
            "invoice_no": f"INV-{order_id.replace('ORD_', '')}",
            "issued_at": str(order["created_at"]),
            "line_items": items,
            "subtotal_inr": round(subtotal, 2),
            "shipping_inr": 0.0,
            "total_inr": float(order["order_value"]),
            "currency": "INR",
        },
        "delivery_evidence": delivery,
        "communication_log": _communication_log(order, delivery),
        "risk_assessment_at_order_time": {
            "return_prob": score["return_prob"] if score else None,
            "is_ring": bool(score["is_ring"]) if score else None,
            "ring_id": score["ring_id"] if score else None,
            "ring_score": score["ring_score"] if score else None,
            "decision": score["decision"] if score else None,
            "action": score["action"] if score else None,
            "reasons": score["reasons"] if score else [],
            "signals": score["signals"] if score else [],
            "features": score["features"] if score else {},
            "audit_id": score["audit_id"] if score else None,
        },
        "audit_trail": [
            {"audit_id": t["audit_id"], "ts": str(t["ts"]), "event": t["event"],
             "decision": t["decision"], "actor": t["actor"],
             "overridden_by": t["overridden_by"], "reasons": t["reasons"]}
            for t in trail
        ],
        "attestation": (
            "Generated by KAVACH. All money actions in this demo run in Razorpay TEST "
            "MODE or through the internal mock adapter. Courier trail is simulated and "
            "labelled as such."
        ),
    }

    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    json_path = EVIDENCE_DIR / f"{order_id}.json"
    json_path.write_text(json.dumps(packet, indent=2, default=str), encoding="utf-8")
    pdf_path = _write_pdf(packet, EVIDENCE_DIR / f"{order_id}.pdf")

    packet["files"] = {
        "json": f"evidence/{json_path.name}",
        "pdf": f"evidence/{pdf_path.name}" if pdf_path else None,
    }
    packet["audit_id"] = log(
        "evidence", order_id, "evidence_generated",
        ["Chargeback evidence packet assembled from order, invoice, delivery proof, "
         "communication log and the pre-dispatch risk decision",
         f"Includes {len(packet['audit_trail'])} audit record(s) proving the decision chain"],
        actor=actor, evidence_path=packet["files"]["pdf"] or packet["files"]["json"],
        detail={"reason_code": packet["dispute"]["reason_code"]},
    )
    return packet


def _write_pdf(packet: dict, path: Path):
    try:
        from fpdf import FPDF
    except ImportError:
        return None

    ink, muted, rule = (17, 24, 39), (100, 116, 139), (203, 213, 225)
    pdf = FPDF(format="A4", unit="mm")
    pdf.set_auto_page_break(auto=True, margin=16)
    pdf.add_page()

    def h1(t):
        pdf.set_font("Helvetica", "B", 17); pdf.set_text_color(*ink)
        pdf.cell(0, 9, t, new_x="LMARGIN", new_y="NEXT")

    def h2(t):
        pdf.ln(2.5); pdf.set_font("Helvetica", "B", 10.5); pdf.set_text_color(*ink)
        pdf.cell(0, 6, t.upper(), new_x="LMARGIN", new_y="NEXT")
        pdf.set_draw_color(*rule); y = pdf.get_y()
        pdf.line(pdf.l_margin, y, 210 - pdf.r_margin, y); pdf.ln(1.5)

    def kv(k, v):
        pdf.set_font("Helvetica", "", 9); pdf.set_text_color(*muted)
        pdf.cell(52, 5.2, str(k), new_x="RIGHT", new_y="TOP")
        pdf.set_text_color(*ink)
        pdf.multi_cell(0, 5.2, str(v)[:170], new_x="LMARGIN", new_y="NEXT")

    def para(t):
        pdf.set_font("Helvetica", "", 9); pdf.set_text_color(*ink)
        pdf.multi_cell(0, 4.8, t, new_x="LMARGIN", new_y="NEXT")

    o, inv, d = packet["order"], packet["invoice"], packet["delivery_evidence"]
    h1("Chargeback Evidence Packet")
    pdf.set_font("Helvetica", "", 9); pdf.set_text_color(*muted)
    pdf.cell(0, 5, f"KAVACH  -  {packet['merchant']['name']}  -  generated "
                   f"{packet['generated_at'][:19]}Z", new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(180, 60, 60)
    pdf.cell(0, 5, "TEST MODE - no real money movement", new_x="LMARGIN", new_y="NEXT")

    h2("Dispute")
    kv("Order ID", packet["dispute"]["order_id"])
    kv("Reason code", packet["dispute"]["reason_code"])
    pdf.ln(1); para(packet["dispute"]["representment_argument"])

    h2("Order & Customer")
    for k, v in [("Placed at", o["created_at"]), ("Customer", o["customer_id"]),
                 ("Phone", o["phone_masked"]), ("Email", o["email"]),
                 ("Ship to", f"{o['shipping_address']}, {o['pincode']}"),
                 ("Payment", o["payment_method"]),
                 ("Order value", f"INR {o['order_value_inr']:,.2f}")]:
        kv(k, v)

    h2(f"Invoice {inv['invoice_no']}")
    pdf.set_font("Helvetica", "B", 8.5); pdf.set_text_color(*muted)
    for w, t in ((78, "ITEM"), (30, "SKU"), (16, "QTY"), (30, "PRICE"), (30, "AMOUNT")):
        pdf.cell(w, 5.5, t, new_x="RIGHT", new_y="TOP")
    pdf.ln(5.5); pdf.set_font("Helvetica", "", 8.5); pdf.set_text_color(*ink)
    for it in inv["line_items"]:
        amt = float(it["price"]) * int(it["qty"])
        for w, t in ((78, str(it["name"])[:42]), (30, str(it["sku"])), (16, str(it["qty"])),
                     (30, f"{float(it['price']):,.2f}"), (30, f"{amt:,.2f}")):
            pdf.cell(w, 5.2, t, new_x="RIGHT", new_y="TOP")
        pdf.ln(5.2)
    pdf.set_font("Helvetica", "B", 9)
    pdf.cell(154, 6, "TOTAL", new_x="RIGHT", new_y="TOP")
    pdf.cell(30, 6, f"INR {inv['total_inr']:,.2f}", new_x="LMARGIN", new_y="NEXT")

    h2("Delivery Evidence (simulated courier trail)")
    for k in ("courier", "awb", "pickup_at", "delivered_at", "delivery_status",
              "pod_signature", "delivered_to_pincode"):
        kv(k.replace("_", " ").title(), d[k])

    h2("Communication Log")
    for c in packet["communication_log"]:
        kv(f"{c['at'][:16]} {c['channel']}", f"{c['subject']} - {c['body']}")

    r = packet["risk_assessment_at_order_time"]
    h2("Pre-Dispatch Risk Assessment (KAVACH)")
    kv("Decision", str(r["decision"]).upper())
    kv("Return probability", r["return_prob"])
    kv("Abuse ring", f"{r['ring_id']} (score {r['ring_score']})" if r["is_ring"] else "none")
    kv("Audit ID", r["audit_id"])
    pdf.ln(1); pdf.set_font("Helvetica", "B", 9); pdf.cell(0, 5, "Reasons",
                                                           new_x="LMARGIN", new_y="NEXT")
    for reason in (r["reasons"] or [])[:8]:
        para(f"  -  {reason}")

    h2("Audit Trail")
    for t in packet["audit_trail"][:14]:
        kv(t["audit_id"], f"{t['ts'][:19]}  {t['event']}  ->  {t['decision']}  "
                          f"({t['overridden_by'] or t['actor']})")

    pdf.ln(3); pdf.set_font("Helvetica", "I", 7.5); pdf.set_text_color(*muted)
    pdf.multi_cell(0, 4, packet["attestation"], new_x="LMARGIN", new_y="NEXT")
    pdf.output(str(path))
    return path


def _mask(p: str) -> str:
    p = str(p or "")
    return f"{p[:2]}xxxxx{p[-3:]}" if len(p) >= 10 else p


def eligible_orders() -> list[dict]:
    """Prepaid orders that were charged back - the packet's target population."""
    with engine.begin() as conn:
        rows = conn.execute(
            select(orders_tbl.c.order_id, orders_tbl.c.order_value,
                   orders_tbl.c.payment_method, orders_tbl.c.city_state,
                   orders_tbl.c.status, orders_tbl.c.created_at)
            .where(orders_tbl.c.label_chargeback == 1)
            .order_by(desc(orders_tbl.c.order_value))
        ).mappings().all()
    out = []
    for r in rows:
        d = dict(r)
        d["order_value"] = float(d["order_value"])
        d["created_at"] = str(d["created_at"])
        d["packet_exists"] = (EVIDENCE_DIR / f"{d['order_id']}.json").exists()
        out.append(d)
    return out
