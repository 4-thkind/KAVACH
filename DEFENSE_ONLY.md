# DEFENSE_ONLY

**KAVACH is strictly defense-only. It detects and verifies abuse; it never enables it.
No card testing, no identity synthesis, no bypass tooling was built. All money actions
are bounded, gated, and audit-logged in Razorpay Test Mode.**

Track 2's hard rule is unambiguous: *anything offense-capable is disqualified.* This
document states what that meant in practice — what was built, what was deliberately not
built, and where the line was drawn when a feature could have gone either way.

---

## 1. What this system does

Every capability in this repo answers one of four defensive questions:

| Capability | Question it answers |
|---|---|
| Abuse-Ring Sentinel | Are these orders the same actor wearing different hats? |
| Return-Risk Scorer | How likely is this parcel to come back? |
| Verifier | Can we reach the person who placed this order? |
| Chargeback evidence | Can we show what we knew and what we shipped? |
| Audit trail | Why did we do that, and who decided? |

Each is a control a merchant applies **to their own order stream**, on their own data,
to protect their own margin.

---

## 2. What was deliberately NOT built

These were considered and refused. Each has a specific reason.

### No card testing, BIN enumeration, or payment probing
There is no code that submits card data, cycles card numbers, tests BIN ranges, or probes
a gateway for valid credentials. The only payment-provider call in the repository is
`orders.create` in **test mode** (`backend/razorpay_client.py`), which creates an order
object — it does not authorise, capture, or charge anything.

### No identity or document synthesis
The dataset generator produces synthetic Indian **order records** for training and
evaluation — names from a fixed word list, random 10-digit strings, random hex device ids.
It does not generate KYC documents, does not construct identities designed to pass
verification anywhere, and does not model any real person. There is no
"make a customer that gets through" function, and there is no path that takes a rejection
and produces an input that would be accepted.

### No bypass, evasion, or adversarial tooling
There is no code that:
* takes a KAVACH decision and searches for the minimum change that flips it to `allow`;
* reports which feature to alter to lower a score;
* generates addresses, phones or devices tuned to sit under a detection threshold;
* probes the model for its decision boundary.

The audit trail explains a decision **after** it is made, to the merchant who made it. It
is not an oracle a caller can query for evasion guidance, and the agent tool
(`kavach.score_order`) exposes only the decision and its reasons — never a
counterfactual.

### No OTP brute-forcing, enumeration, or interception
The verifier **checks** an OTP the merchant issued. It contains no code that guesses
codes, enumerates phone numbers, or intercepts messages. The stopping rules run in the
defensive direction: 2 attempts then **lock and escalate to a human**, 10-minute expiry,
every attempt logged. An exhausted verification never auto-releases — auto-releasing on
failure would itself be a bypass.

### No scraping, no third-party data enrichment, no external targeting
KAVACH scores only orders the merchant already has. It makes no outbound request to any
service other than Razorpay's test API when the operator explicitly enables it. It does
not look anyone up anywhere.

### No aggressive collections or recovery pressure
Track 3's recovery ideas were adapted only in their compliant form: a held order gets one
bounded verification attempt cycle and is then released or escalated to a person. There
is no dunning ladder, no repeated contact loop, no pressure mechanic.

---

## 3. Where the line was drawn on dual-use features

Three parts of this system could be misused by a determined author. Here is how each is
constrained.

### Synthetic data generation
*Could be misused for:* producing fake identities.
*Constraint:* the generator emits labelled **order rows for model training** — it is
inseparable from the evaluation harness that consumes it, produces ground-truth labels no
attacker wants, and creates nothing that could be presented as a document or credential.
It is documented in full in [`data/README.md`](data/README.md), including the exact
planted patterns, because a detector's training data should be inspectable.

### Explainability
*Could be misused for:* telling an abuser what to change.
*Constraint:* explanations describe **what was observed** ("phone reused across 4 recent
orders", "address matches 3 other orders at 91%"), never what to do instead. There is no
counterfactual endpoint, no "minimum edit to pass", and no feature-sensitivity API. The
explanation surface is the merchant's console and the merchant's audit log — both behind
the same API-key guard as everything else.

### Money actions
*Could be misused for:* moving real money.
*Constraint:* enforced in code, not in policy.
* A `RAZORPAY_KEY_ID` that does not start with `rzp_test_` raises `MoneyActionRefused`
  **at adapter construction**. There is no flag, environment variable, or code path in
  this repository that will initialise against a live key.
* Only order creation is implemented. No capture, no refund, no payout, no transfer.
* The default configuration (`RAZORPAY_ENABLED=false`) uses an internal mock adapter with
  no network access at all. The complete product is demonstrable with zero credentials.
* Every money action — including every **refusal** — is audit-logged with its reason.

---

## 4. Data handling

* Every name, phone number, email, address, device fingerprint, IP and UPI VPA in this
  repository is synthetic, generated from seed 42. No real customer data was used at any
  point in development or evaluation.
* Phone numbers are masked (`98xxxxx210`) in every API response and everywhere in the UI,
  even though the data is synthetic — PII discipline is a habit, not a conditional.
* No credentials are committed. `.env` is gitignored; `.env.example` carries only
  placeholder values.
* Audit records contain order identifiers and feature values, never raw payment
  instruments — there are none in the system to contain.

---

## 5. Human oversight is a required part of the design

The system is built on the assumption that it will be wrong, and that being wrong must be
correctable by a person who leaves their name on the correction.

* `ORD_GOOD_042` is a **deliberately planted false positive** — a real customer who lives
  five doors from an abuse ring in the same building and gets swept into the cluster by
  the address matcher. It ships in the demo, it costs the reported ring precision
  (0.889, not 1.000), and it is the case the override flow exists for.
* `POST /audit/override` requires a named reviewer **and** a written justification. Both
  are stored.
* `POST /rings/{id}/action` lets a reviewer dismiss an entire cluster as a false positive,
  releasing every member order for dispatch.
* Overrides **append**; they never edit. The original machine decision is retained and
  stamped with who overrode it.
* Nothing in this system takes an irreversible action without a reason a human can read.

---

## 6. Verification checklist

| Requirement | Status |
|---|---|
| No card testing / BIN enumeration | ✅ absent |
| No identity or document synthesis | ✅ absent |
| No bypass / evasion / counterfactual tooling | ✅ absent |
| No OTP brute-force or enumeration | ✅ absent |
| No scraping or third-party targeting | ✅ absent |
| No real-money capability | ✅ test-key-only, enforced at construction |
| No live keys in code or history | ✅ `.env` gitignored, `.env.example` placeholders only |
| Every money/risk decision explainable | ✅ `reasons[]` + `signals[]` on every decision |
| Every money/risk decision audit-logged | ✅ hash-chained JSONL + DB mirror |
| Human override available and recorded | ✅ named reviewer + justification required |
| Held-out metrics reported honestly | ✅ including the unflattering ones |
| False-positive cost stated in rupees | ✅ ₹7,401 at the shipped policy |

---

## 7. Defense-only oath

> KAVACH is strictly defense-only. It detects and verifies abuse, never enables it. No
> card testing, no identity synthesis, no bypass tools were built. All money actions are
> bounded, gated, and audit-logged in Razorpay Test Mode.
