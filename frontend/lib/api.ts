"use client";

import { useCallback, useEffect, useState } from "react";

export const API =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://localhost:8000";

const API_KEY = process.env.NEXT_PUBLIC_KAVACH_API_KEY ?? "";

function headers(json = true): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h["Content-Type"] = "application/json";
  if (API_KEY) h["X-API-Key"] = API_KEY;
  return h;
}

export async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { headers: headers(false), cache: "no-store" });
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(() => r.statusText)}`);
  return r.json();
}

export async function post<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    method: "POST",
    headers: headers(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(() => r.statusText)}`);
  return r.json();
}

export async function postForm<T>(path: string, form: FormData): Promise<T> {
  const r = await fetch(`${API}${path}`, { method: "POST", headers: headers(false), body: form });
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(() => r.statusText)}`);
  return r.json();
}

/** Tiny data hook. No SWR — one dependency less, and the console is not chatty. */
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(() => {
    if (!path) return;
    setLoading(true);
    get<T>(path)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(String(e.message ?? e)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);

  useEffect(reload, [reload]);
  return { data, error, loading, reload };
}

// ---------------------------------------------------------------- shared types ----
export type Decision = "allow" | "review" | "hold_for_verification" | "block";

export interface Signal {
  signal: string;
  label: string;
  value: string;
  severity: "low" | "medium" | "high" | "critical";
}

export interface ScoredOrder {
  order_id: string;
  created_at: string;
  customer_id?: string;
  order_value: number;
  payment_method: string;
  city_state: string;
  pincode: string;
  phone?: string;
  vpa?: string;
  address_text?: string;
  return_prob: number;
  is_ring: boolean;
  ring_id: string | null;
  ring_score: number;
  risk_score: number;
  decision: Decision;
  action?: string;
  status?: string;
  reasons: string[];
  signals: Signal[];
  features?: Record<string, number>;
  top_contributions?: { feature: string; value: number; contribution: number }[];
  audit_id?: string;
  label_return?: number;
  label_abuse_ring?: number;
  label_chargeback?: number;
  partition?: string;
}

export interface Ring {
  ring_id: string;
  members: string[];
  size: number;
  ring_score: number;
  signals: Record<string, string[]>;
  edges: { source: string; target: string; kinds: string[]; values: Record<string, string> }[];
  reasons: string[];
  span_hours: number;
  cod_ratio: number;
  total_value: number;
  score_breakdown: Record<string, number>;
  status: string;
  reviewed_by: string | null;
  detected_at: string;
  nodes?: ScoredOrder[];
  timeline?: { order_id: string; created_at: string; order_value: number; payment_method: string }[];
}

export interface AuditRecord {
  audit_id: string;
  ts: string;
  order_id: string;
  event: string;
  decision: string;
  reasons: string[];
  signals: Signal[];
  features: Record<string, number>;
  input_hash: string | null;
  policy_version: string;
  model_version: string;
  actor: string;
  overridden_by: string | null;
  override_reason: string | null;
  evidence_path: string | null;
  detail: Record<string, unknown>;
}

export interface Policy {
  policy_version: string;
  ring_block_threshold: number;
  ring_review_threshold: number;
  return_hold_threshold: number;
  return_review_threshold: number;
  gross_margin: number;
  verification_cost_inr: number;
  return_logistics_cost_inr: number;
  otp_max_attempts: number;
  otp_expiry_minutes: number;
  threshold_source?: string;
}

export interface Metrics {
  generated_at: string;
  evaluated_on: string;
  guarantee: string;
  dataset: Record<string, number | string>;
  model: {
    return_risk: string;
    trained_at: string;
    train_cv_5fold: Record<string, number>;
    feature_importances: { feature: string; gain: number }[];
  };
  return_risk: {
    roc_auc: number;
    pr_auc: number;
    brier: number;
    positives: number;
    thresholds: Record<string, ThresholdMetric>;
    sweep: SweepPoint[];
    pr_curve: { recall: number; precision: number }[];
    roc_curve: { fpr: number; tpr: number }[];
  };
  abuse_ring: {
    order_level: ThresholdMetric;
    detected_components: number;
    ground_truth_rings_in_heldout: number;
    rings_caught: number;
    ring_level: RingMatch[];
    spurious_components: string[];
    detected: Ring[];
  };
  policy: Policy & {
    decision_counts: Record<string, number>;
    friction_rate: number;
    policy_false_positives: number;
    policy_false_negatives: number;
    false_positive_cost: FpCost;
  };
  false_positive_cost: { "at_0.40"?: FpCost; "at_0.65"?: FpCost; policy_level: FpCost };
  failure_analysis: {
    false_positives: FailureCase[];
    false_negatives: FailureCase[];
    note: string;
  };
  limitations: string[];
  heldout_rows: ScoredOrder[];
}

export interface ThresholdMetric {
  precision: number;
  recall: number;
  f1: number;
  confusion_matrix: { tn: number; fp: number; fn: number; tp: number };
  fp_cost?: FpCost;
}

export interface SweepPoint {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  flagged: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  fp_cost_inr: number;
  missed_return_cost_inr: number;
  net_cost_inr: number;
}

export interface FpCost {
  false_positives: number;
  avg_order_value: number;
  gross_margin: number;
  lost_margin_inr: number;
  verification_cost_inr: number;
  total_inr: number;
  formula: string;
}

export interface RingMatch {
  truth_ring: string;
  members_in_heldout: string[];
  detected_ring: string | null;
  detected_members: string[];
  ring_score: number;
  jaccard: number;
  member_recall: number;
  caught: boolean;
}

export interface FailureCase {
  order_id: string;
  return_prob: number;
  decision: string;
  label_return: number;
  label_abuse_ring: number;
  order_value: number;
  payment_method: string;
  city_state: string;
  reasons: string[];
  top_contributions: { feature: string; value: number; contribution: number }[];
}

export interface Simulation {
  thresholds: Record<string, number>;
  decision_counts: Record<string, number>;
  confusion_matrix: { tp: number; fp: number; fn: number; tn: number };
  precision: number;
  recall: number;
  f1: number;
  friction_rate: number;
  ring_orders_caught: number;
  false_positive_cost: FpCost;
  missed_return_cost_inr: number;
  net_cost_inr: number;
  note: string;
}

export interface Health {
  status: string;
  orders_in_db: number;
  audit_records: number;
  metrics_available: boolean;
  models_trained: boolean;
  api_key_required: boolean;
  money_adapter: {
    provider: string;
    mode: string;
    razorpay_enabled: boolean;
    razorpay_requested: boolean;
    fallback_reason: string | null;
    test_mode_only: boolean;
    key_id_masked: string | null;
    note: string;
  };
  defense_only: boolean;
}
