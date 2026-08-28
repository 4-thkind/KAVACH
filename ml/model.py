"""
Model loading + explanation. Shared by ml/evaluate.py and the live FastAPI service so
that the numbers a judge sees on /metrics and the numbers the API returns come from
exactly the same artifacts.
"""
from __future__ import annotations

import pickle
from pathlib import Path

import numpy as np
import pandas as pd

from ml.features import FEATURE_LABELS, MODEL_FEATURES, matrix

MODEL_DIR = Path(__file__).resolve().parent / "models"
RETURN_MODEL_PATH = MODEL_DIR / "return_risk.pkl"

_cache: dict = {}


def load_return_model() -> dict:
    """Loads {calibrated, base, features, trained_at, ...}. Cached per process."""
    if "return" not in _cache:
        if not RETURN_MODEL_PATH.exists():
            raise FileNotFoundError(
                f"{RETURN_MODEL_PATH} missing - run `python ml/train.py` first."
            )
        with open(RETURN_MODEL_PATH, "rb") as fh:
            _cache["return"] = pickle.load(fh)
    return _cache["return"]


def reset_cache() -> None:
    _cache.clear()


def predict_return(feat_df: pd.DataFrame) -> tuple[np.ndarray, list[list[dict]]]:
    """
    Returns (calibrated_probabilities, per_row_contributions).

    Contributions come from the uncalibrated XGBoost booster's exact SHAP values
    (`pred_contribs=True`). Calibration only monotonically rescales the score, so the
    ranking of contributions is unchanged - the explanation still matches the decision.
    """
    bundle = load_return_model()
    X = matrix(feat_df)
    probs = bundle["calibrated"].predict_proba(X)[:, 1]

    import xgboost as xgb
    booster = bundle["base"].get_booster()
    contribs = booster.predict(xgb.DMatrix(X, feature_names=MODEL_FEATURES),
                               pred_contribs=True)
    rows = []
    for i in range(len(X)):
        c = contribs[i][:-1]  # last column is the bias term
        rows.append([
            {"feature": MODEL_FEATURES[j], "value": float(X[i][j]), "contribution": float(c[j])}
            for j in np.argsort(-np.abs(c))
        ])
    return probs, rows


def contribution_reasons(contribs: list[dict], top_n: int = 3) -> list[str]:
    """Turn the top positive SHAP contributions into merchant-readable sentences."""
    out = []
    for c in contribs:
        # `hour` is a real model input but "time of day (14)" is not a reason a
        # merchant can act on, so it is kept in features and out of the prose.
        if c["contribution"] <= 0 or c["feature"] == "hour":
            continue
        label = FEATURE_LABELS.get(c["feature"], c["feature"])
        out.append(f"{label} ({_fmt(c['feature'], c['value'])})")
        if len(out) >= top_n:
            break
    if not out:
        out.append("no strong return-risk drivers in this order")
    return out


def _fmt(feature: str, value: float) -> str:
    if feature in ("is_cod", "is_fashion", "is_high_value", "is_night", "is_far_shipment"):
        return "yes" if value else "no"
    if feature == "order_value":
        return f"Rs {value:,.0f}"
    if feature == "ship_distance_km":
        return f"{value:,.0f} km"
    if feature == "cod_ratio_per_phone":
        return f"{value:.0%}"
    if feature == "days_since_customer_first_order":
        return "new customer" if value < 1 else f"{value:.1f} days old"
    if float(value).is_integer():
        return f"{int(value)}"
    return f"{value:.2f}"
