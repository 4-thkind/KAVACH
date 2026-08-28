# KAVACH — 5-Minute Pitch Video Script

**Format:** screen recording, laptop at 1600×1000, both servers already running and
`python scripts/seed_db.py` already executed so the console is populated on load.

**Before you hit record**

```bash
python scripts/generate_dataset.py --n 400 --seed 42
python ml/train.py && python ml/evaluate.py && python scripts/seed_db.py
uvicorn backend.app:app --port 8000        # terminal 1
cd frontend && npm run dev                 # terminal 2
```

Open five tabs in this order: `/` · `/batch` · `/ring/RING_01` · `/metrics` · `/verify`
(plus `/audit` ready in a sixth). Close every unrelated window. Judges score honest
metrics at 40% and explainability at 30% — **do not rush sections 3 and 4 to make room for
UI**.

---

## 0:00 – 0:30 · The problem, in one number

**On screen:** `/` — the Overview page, top KPI strip.

> "An Indian D2C brand shipping Cash on Delivery loses five to fifteen percent of gross
> margin to returns and abuse. The painful part is that none of it looks like fraud when
> you inspect one order.
>
> One person orders three kurtas COD, keeps one, refuses two at the door — and does it
> every week. Eight orders arrive in two hours from the same building, the same device,
> and four different spellings of the same address; individually every one of them is
> normal.
>
> KAVACH is an explainable, defense-only risk manager for exactly this loss class."

*Point at the four KPI cards.* Ring precision 0.89 / recall 1.00, return AUC 0.64,
**₹7,401 false-positive cost**, 28.7% friction rate.

> "Everything you're about to see is measured on eighty orders these models have never
> seen — and yes, that AUC is 0.64, not 0.95. I'll explain why that's the honest number."

---

## 0:30 – 1:15 · Live batch scoring

**On screen:** `/batch`.

> "This is the merchant's console. Four hundred orders, three hundred and twenty for
> training and eighty held out."

Select **Held-out set (80 rows · never trained on)** → click **Score batch**.

> "That just ran the real pipeline — leakage-safe features, graph detection, the
> calibrated model, the fusion policy — and wrote an audit record for every single row.
> Same code path as the production API."

*Click a blocked row.* The drawer opens.

> "Every decision opens like this. The exact feature vector as scored. The booster's exact
> SHAP contributions — red pushed the risk up, green pulled it down. The specific
> contributing signals with their values: *phone reused, four prior orders*, not 'suspicious
> activity'. And an audit ID."

*Click filter chips: Ring linked, then Charged back.*

> "Filter by ring linkage, or by orders that were later charged back."

---

## 1:15 – 2:15 · The ring graph — the centrepiece

**On screen:** `/ring/RING_01`.

> "This is why KAVACH is a graph and not just a bigger classifier."

*Hover across two or three nodes so the isolation effect is visible.*

> "Nodes are orders. Every edge is a **concrete shared identifier** — red is a phone, blue
> is a device fingerprint, orange dashed is an address that fuzzy-matched above
> eighty-five percent inside the same pincode, purple is a UPI VPA. Nine orders,
> eighteen-hour burst, one hundred percent COD, ₹41,562 of exposure.
>
> No single one of these rows is anomalous. The *structure* is."

*Point at the ring score panel.*

> "The score is 0.77 and it's plain arithmetic — size, COD share, burst velocity, signal
> diversity, each with its own weight shown. No model in this number. A merchant ops lead
> can reconstruct it on paper and argue with it."

*Point at ORD_GOOD_042 in the graph, then at the member table.*

> "Now look at this node. Hold that thought — I'm coming back to it, because it's wrong,
> and it's wrong on purpose."

---

## 2:15 – 3:30 · Honest metrics (**do not rush this**)

**On screen:** `/metrics`.

> "This is the page I actually want to be judged on."

*Point at the leakage guarantee banner.*

> "`evaluate.py` loads pre-trained artifacts and never calls `.fit()`. If you delete the
> models it fails loudly instead of quietly refitting on the test set. Both scripts assert
> zero order-ID overlap before doing anything, and one entire ring is held out whole so its
> graph structure never leaked into training."

*Point at the ring numbers.*

> "The Sentinel: precision 0.889, recall 1.000, one of one planted rings caught, zero
> spurious clusters."

*Point at the threshold table — specifically the 0.65 row.*

> "And here's the honesty test. At threshold 0.65 the model flags **nothing at all**. I'm
> showing you the row anyway. A properly calibrated model on a twenty-one-percent
> base-rate problem tops out around 0.58 — no held-out order genuinely has a
> sixty-five-percent chance of coming back. So rather than quietly delete the row, the
> shipped policy picks its operating point from the seventy-fifth and ninetieth percentile
> of calibrated out-of-fold **training** probabilities. The held-out set is never used to
> choose a threshold."

*Point at the FP cost panel.*

> "The number the track asks for. Eleven good orders frictioned, times their average value
> of ₹3,364, times a twenty-percent margin — **₹7,401**. And I plot the other side of the
> ledger too: margin plus reverse logistics on every return we missed. Otherwise the only
> incentive is to tighten thresholds forever."

*Drag the threshold slider.*

> "This re-applies the policy to already-stored held-out probabilities. No retraining. This
> is the control a merchant actually gets — and they can see the bill move as they use it."

*Scroll to "What we got wrong".*

> "Every false positive and false negative, by order ID, with its reasons. Unedited."

---

## 3:30 – 4:30 · Verify, evidence, and the human override

**On screen:** `/verify`.

> "A high-return-risk order is not a criminal. Blocking it costs a sale; verifying it costs
> fifteen rupees."

*Click **Send OTP (mock)**, then enter a wrong code first.*

> "Wrong code. The stopping rule: two attempts, ten-minute expiry, and on exhaustion the
> order is **locked and escalated to a human** — never silently released, because
> auto-releasing on failure would be a bypass."

*Enter the correct code. The stepper advances.*

> "Held, sent, entered, verified, released — with Hinglish copy, because the customer on
> the other end of a held COD order in tier-2 India isn't reading English risk-console
> text. Every step wrote an audit record."

**Switch to `/batch`** → open a charged-back row → **Build evidence packet** → open the
PDF.

> "For disputed prepaid orders, KAVACH assembles the chargeback packet automatically:
> invoice, courier proof of delivery, the communication log, and — the part that actually
> matters — the pre-dispatch risk assessment and its full audit trail. We can prove what we
> knew before we shipped."

**Switch to `/audit`.** Search `ORD_GOOD_042`.

> "And here's the node I asked you to hold. Priya Nair. Her phone, device and VPA are all
> her own. She lives five doors from the ring, in the same building — and the address
> matcher treated *House 162, Park Street* and *House 157, Park Street* as one place. KAVACH
> **blocked a ₹4,249 wedding order from a loyal customer.**
>
> That's why ring precision is 0.889 and not 1.000, and I planted it deliberately.
>
> The block is in the log. And directly above it: an override by `ops.riya`, with her
> written justification. The original record was never edited — it keeps its `block`, gets
> stamped with who overrode it, and the new decision is appended. Hash-chained, so a
> deleted line shows up as a break.
>
> The story isn't 'the AI is always right'. It's explainable risk controls with
> accountable human oversight."

---

## 4:30 – 5:00 · Defense-only, and why it wins

**On screen:** `/` or the README's defense-only section.

> "Three things to close on.
>
> **One — defense-only, in code and not just in policy.** No card testing, no identity
> synthesis, no bypass tooling. Explanations say what was observed, never what to change
> to get through. A Razorpay key that doesn't start `rzp_test_` is refused at adapter
> construction — there is no path in this repo that touches a live key. And it runs
> completely without credentials, on an internal mock adapter with identical audit
> semantics.
>
> **Two — full lifecycle, one loss class.** Ring detection before checkout, return-risk
> before dispatch, verification instead of blunt blocking, chargeback evidence after. Not
> four demos: one platform for merchant margin lost to abuse and returns.
>
> **Three — honest.** 0.64 AUC, a threshold row that flags nothing, a planted false
> positive that costs us real precision, and a ₹7,401 bill printed on the front page. I
> could have tuned the generator until this looked like 0.95. A merchant would then enable
> it, watch it block good customers, and turn it off in a week.
>
> KAVACH is built so a merchant can enable it **without fear** — because it tells them
> exactly what it did, what it cost, and how to overrule it.
>
> Thank you."

---

## Timing discipline

| Section | Budget | Cut first if over |
|---|---|---|
| Problem | 0:30 | trim to two sentences |
| Batch scoring | 0:45 | skip the filter chips |
| Ring graph | 1:00 | **protect this — it's the visual differentiator** |
| Metrics | 1:15 | **protect this — it's 40% of the score** |
| Verify + evidence + override | 1:00 | shorten evidence to a 5-second PDF flash |
| Close | 0:30 | trim to the three headline points |

## Recording notes

* Record at 1600×1000 or larger. The tables are dense on purpose; small type is unreadable
  after compression.
* Say the numbers out loud as well as showing them — judges may be listening while
  reading something else.
* Do not apologise for 0.64. Frame it every time as the honest number, with the reason.
* Have `/audit` pre-searched for `ORD_GOOD_042` in a background tab so the override lands
  instantly.
* Upload unlisted to YouTube, put the link in the README and on the submission form.
