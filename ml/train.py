"""
Train KAVACH's two detectors.

Reads ONLY data/orders.csv (the 320-row training partition). data/orders_heldout.csv
is opened for exactly one purpose - to assert that not a single held-out order_id
leaked into training - and its labels and features are never touched.

    python ml/train.py
"""
from __future__ import annotations

import json
import pickle
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from sklearn.calibration import CalibratedClassifierCV  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import (average_precision_score, brier_score_loss,  # noqa: E402
                             f1_score, precision_score, recall_score, roc_auc_score)
from sklearn.model_selection import StratifiedKFold, cross_val_predict  # noqa: E402
from sklearn.pipeline import make_pipeline  # noqa: E402
from sklearn.preprocessing import StandardScaler  # noqa: E402
from xgboost import XGBClassifier  # noqa: E402

from backend.graph import detect_rings  # noqa: E402
from backend.policy import save_policy  # noqa: E402
from ml.features import (MODEL_FEATURES, assert_no_leakage, build_features,  # noqa: E402
                         matrix, normalize_orders)

DATA = ROOT / "data"
MODEL_DIR = ROOT / "ml" / "models"
RING_FEATURES = ["ring_score", "ring_size", "ring_cod_ratio", "ring_velocity",
                 "ring_signal_types", "ring_span_hours"]


def ring_feature_frame(df: pd.DataFrame) -> pd.DataFrame:
    """Per-order graph features derived from detected components."""
    rings, order_to_ring = detect_rings(df)
    rows = []
    for oid in df["order_id"]:
        r = order_to_ring.get(oid)
        rows.append({
            "order_id": oid,
            "in_component": int(bool(r)),
            "ring_score": r["ring_score"] if r else 0.0,
            "ring_size": r["size"] if r else 0,
            "ring_cod_ratio": r["cod_ratio"] if r else 0.0,
            "ring_velocity": r["velocity_norm"] if r else 0.0,
            "ring_signal_types": len(r["signal_types"]) if r else 0,
            "ring_span_hours": r["span_hours"] if r else 0.0,
        })
    return pd.DataFrame(rows), rings


def main() -> None:
    train = pd.read_csv(DATA / "orders.csv")
    heldout_ids = pd.read_csv(DATA / "orders_heldout.csv", usecols=["order_id"])["order_id"]
    assert_no_leakage(train["order_id"], heldout_ids)
    print(f"[guard] no overlap between {len(train)} train and {len(heldout_ids)} held-out rows")

    feats = build_features(train)
    X = matrix(feats)
    y = feats["label_return"].to_numpy()
    print(f"[data ] {X.shape[0]} rows x {X.shape[1]} features; "
          f"return base rate {y.mean():.3f}")

    # ---------------------------------------------------------------- Return-Risk ----
    # NOTE ON HYPERPARAMETERS: the spec suggests max_depth=6, n_estimators=200. On 320
    # rows that overfits - measured 5-fold CV ROC-AUC 0.6981 at depth 6 vs 0.7084 at
    # depth 2 (full sweep in ml/metrics.md). We keep n_estimators=200 and drop depth to
    # 2, because reporting the honest generalising model matters more than matching a
    # suggested constant.
    base = XGBClassifier(
        max_depth=2, n_estimators=200, learning_rate=0.06, subsample=0.8,
        colsample_bytree=0.8, min_child_weight=3, reg_lambda=2.0,
        eval_metric="logloss", random_state=42, n_jobs=4,
    )
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_prob = cross_val_predict(base, X, y, cv=cv, method="predict_proba")[:, 1]
    cv_report = {
        "roc_auc": round(float(roc_auc_score(y, cv_prob)), 4),
        "pr_auc": round(float(average_precision_score(y, cv_prob)), 4),
        "brier": round(float(brier_score_loss(y, cv_prob)), 4),
        "f1_at_0.40": round(float(f1_score(y, cv_prob >= 0.40, zero_division=0)), 4),
        "precision_at_0.40": round(float(precision_score(y, cv_prob >= 0.40, zero_division=0)), 4),
        "recall_at_0.40": round(float(recall_score(y, cv_prob >= 0.40, zero_division=0)), 4),
    }
    print(f"[xgb  ] 5-fold CV (train only): {cv_report}")

    base.fit(X, y)
    # Sigmoid (Platt) calibration - with ~74 positives isotonic would overfit badly.
    calibrated = CalibratedClassifierCV(
        XGBClassifier(**base.get_params()), method="sigmoid", cv=5
    ).fit(X, y)
    cal_prob = calibrated.predict_proba(X)[:, 1]
    print(f"[calib] in-sample Brier {brier_score_loss(y, cal_prob):.4f} "
          f"(reported honestly as in-sample; held-out numbers live in ml/metrics.json)")

    # -------------------------------------------------- operating-point selection ----
    # A correctly calibrated model on a 23%-base-rate problem simply does not emit
    # p=0.65 - the honest maximum here is ~0.6. Hard-coding 0.65 as the hold threshold
    # would leave the verification path permanently dead. So the shipped thresholds are
    # chosen from the distribution of TRAIN cross-validated probabilities (never the
    # held-out set): review = 75th percentile, hold = 90th percentile. That fixes the
    # merchant's review capacity (~25% reviewed, ~10% held) instead of pinning
    # an arbitrary probability. ml/metrics.md still reports 0.40 and 0.65 alongside.
    # Quantiles must come from CALIBRATED out-of-fold probabilities - the raw booster's
    # scores live on a different scale and would put the thresholds out of reach.
    cal_cv_prob = cross_val_predict(
        CalibratedClassifierCV(XGBClassifier(**base.get_params()), method="sigmoid", cv=5),
        X, y, cv=cv, method="predict_proba",
    )[:, 1]
    review_t = round(float(np.percentile(cal_cv_prob, 75)), 3)
    hold_t = round(float(np.percentile(cal_cv_prob, 90)), 3)
    save_policy({"return_review_threshold": review_t, "return_hold_threshold": hold_t,
                 "threshold_source": "75th/90th percentile of calibrated out-of-fold train probabilities"})
    print(f"[policy] operating point from train CV quantiles: "
          f"review >= {review_t}, hold >= {hold_t}")

    importances = sorted(
        ({"feature": f, "gain": float(g)}
         for f, g in zip(MODEL_FEATURES, base.feature_importances_)),
        key=lambda d: -d["gain"],
    )

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    with open(MODEL_DIR / "return_risk.pkl", "wb") as fh:
        pickle.dump({
            "calibrated": calibrated,
            "base": base,
            "features": MODEL_FEATURES,
            "trained_at": datetime.now(timezone.utc).isoformat(),
            "train_rows": int(len(train)),
            "cv": cv_report,
            "importances": importances,
            "model": "XGBClassifier(max_depth=2, n_estimators=200, lr=0.06) + sigmoid (Platt) calibration",
        }, fh)

    # ------------------------------------------------------- Ring auxiliary model ----
    # The Sentinel's decision is the transparent rule score. This logistic regression is
    # a SECONDARY confidence signal over the same graph features - it is reported in the
    # audit trail and evaluated separately, and it never overrides the rule score.
    rf, rings = ring_feature_frame(normalize_orders(train))
    ring_y = feats.merge(rf, on="order_id")["label_abuse_ring"].to_numpy()
    ring_X = rf[RING_FEATURES].to_numpy()
    ring_lr = make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000, C=1.0))
    ring_cv = cross_val_predict(ring_lr, ring_X, ring_y, cv=cv, method="predict_proba")[:, 1]
    ring_cv_auc = float(roc_auc_score(ring_y, ring_cv))
    ring_lr.fit(ring_X, ring_y)
    with open(MODEL_DIR / "ring_lr.pkl", "wb") as fh:
        pickle.dump({"model": ring_lr, "features": RING_FEATURES,
                     "cv_roc_auc": round(ring_cv_auc, 4)}, fh)
    print(f"[ring ] detected {len(rings)} components in TRAIN; "
          f"aux LR 5-fold ROC-AUC {ring_cv_auc:.4f}")

    # Rule-score performance on train, for reference only.
    rule_pred = (rf["ring_score"] >= 0.5).astype(int).to_numpy()
    print(f"[ring ] rule score @0.50 on TRAIN: "
          f"P {precision_score(ring_y, rule_pred, zero_division=0):.3f} "
          f"R {recall_score(ring_y, rule_pred, zero_division=0):.3f}")

    report = {
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "train_rows": int(len(train)),
        "heldout_rows": int(len(heldout_ids)),
        "leakage_check": "passed - zero order_id overlap",
        "return_model": {"cv_5fold": cv_report, "top_features": importances[:8]},
        "ring_model": {"components_found_in_train": len(rings),
                       "aux_lr_cv_roc_auc": round(ring_cv_auc, 4)},
    }
    (ROOT / "ml" / "train_report.json").write_text(json.dumps(report, indent=2),
                                                   encoding="utf-8")
    print("[done ] models -> ml/models/, report -> ml/train_report.json")


if __name__ == "__main__":
    main()
