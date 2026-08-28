"""
Database layer. SQLite by default so a judge can clone and run with zero setup;
PostgreSQL by changing one environment variable.

    DATABASE_URL=sqlite:///./kavach.db                       (default)
    DATABASE_URL=postgresql+psycopg://user:pass@host/kavach  (production)

The schema is the one in the spec. JSON columns use SQLAlchemy's portable JSON type,
which maps to JSONB on PostgreSQL and TEXT-with-JSON-serialisation on SQLite.
"""
from __future__ import annotations

import os
from pathlib import Path

from sqlalchemy import (JSON, Boolean, Column, DateTime, Float, Index, Integer,
                        MetaData, Numeric, String, Table, Text, create_engine)

ROOT = Path(__file__).resolve().parents[1]
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{ROOT / 'kavach.db'}")

_connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, future=True, connect_args=_connect_args)
metadata = MetaData()

orders = Table(
    "orders", metadata,
    Column("order_id", String, primary_key=True),
    Column("created_at", DateTime(timezone=True)),
    Column("customer_id", String),
    Column("phone", String),
    Column("email", String),
    Column("address_text", Text),
    Column("pincode", String),
    Column("city_state", String),
    Column("device_id", String),
    Column("ip", String),
    Column("vpa", String),
    Column("payment_method", String),
    Column("order_value", Numeric),
    Column("items", JSON),
    Column("ship_distance_km", Float),
    Column("label_abuse_ring", Integer, default=0),
    Column("label_return", Integer, default=0),
    Column("label_chargeback", Integer, default=0),
    Column("partition", String),          # "train" | "heldout" - provenance, never a feature
    Column("status", String, default="pending"),
)

risk_scores = Table(
    "risk_scores", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("order_id", String, index=True),
    Column("scored_at", DateTime(timezone=True)),
    Column("return_prob", Float),
    Column("is_ring", Boolean),
    Column("ring_id", String),
    Column("ring_score", Float),
    Column("decision", String),
    Column("action", String),
    Column("reasons", JSON),
    Column("signals", JSON),
    Column("features", JSON),
    Column("contributions", JSON),
    Column("audit_id", String),
)

audit_logs = Table(
    "audit_logs", metadata,
    Column("audit_id", String, primary_key=True),
    Column("ts", DateTime(timezone=True)),
    Column("order_id", String),
    Column("event", String),              # score | verify_request | override | evidence | ring_action
    Column("decision", String),
    Column("reasons", JSON),
    Column("signals", JSON),
    Column("features", JSON),
    Column("input_hash", String),
    Column("policy_version", String),
    Column("model_version", String),
    Column("actor", String),
    Column("overridden_by", String),
    Column("override_reason", Text),
    Column("evidence_path", String),
    Column("detail", JSON),
)

rings = Table(
    "rings", metadata,
    Column("ring_id", String, primary_key=True),
    Column("detected_at", DateTime(timezone=True)),
    Column("members", JSON),
    Column("signals", JSON),
    Column("edges", JSON),
    Column("reasons", JSON),
    Column("ring_score", Float),
    Column("size", Integer),
    Column("span_hours", Float),
    Column("cod_ratio", Float),
    Column("total_value", Float),
    Column("score_breakdown", JSON),
    Column("status", String, default="detected"),   # detected | confirmed_abuse | dismissed_fp
    Column("reviewed_by", String),
)

verifications = Table(
    "verifications", metadata,
    Column("order_id", String, primary_key=True),
    Column("otp_hash", String),
    Column("otp_salt", String),
    Column("otp_sent_at", DateTime(timezone=True)),
    Column("expires_at", DateTime(timezone=True)),
    Column("verified_at", DateTime(timezone=True)),
    Column("attempts", Integer, default=0),
    Column("status", String),             # sent | verified | expired | locked
    Column("channel", String),
)

for tbl, cols in [
    (orders, ["phone", "device_id", "vpa", "created_at", "status", "pincode"]),
    (risk_scores, ["decision"]),
    (audit_logs, ["order_id", "ts", "decision"]),
]:
    for c in cols:
        Index(f"ix_{tbl.name}_{c}", tbl.c[c])


def init_db() -> None:
    metadata.create_all(engine)


def reset_db() -> None:
    metadata.drop_all(engine)
    metadata.create_all(engine)
