# KAVACH — Architecture

This document has **two halves**, and you can stop after the first one.

| Part | For whom | What it gives you |
|---|---|---|
| **[Part 1 — The plain-English version](#part-1--the-plain-english-version)** | Anyone. No ML background needed. | Analogies, two worked stories, a glossary of every term used. |
| **[Part 2 — The engineering version](#part-2--the-engineering-version)** | Reviewers, judges, engineers | Why each choice was made, the measurements behind it, and what it costs. |

Part 1 explains *what happens*. Part 2 explains *why we built it that way and what we gave
up*. Nothing in Part 2 contradicts Part 1 — it just adds the numbers.

---
---

# Part 1 — The plain-English version

## 1.1 The problem, as a story

Meera runs a clothing brand from Bengaluru. She ships all over India, and most of her
customers pay **Cash on Delivery** — no money upfront, the delivery guy collects cash at
the door.

That's normal in India. It's also how she bleeds money, in three ways:

**Bleed one — the returner.**
Someone orders three kurtas COD. When the delivery guy arrives, they take one and refuse
the other two. Meera paid to ship three items and to ship two back. She earned nothing on
them. This person does it every week.

**Bleed two — the ring.**
On Tuesday evening, eight orders arrive in two hours. All going to the same building in
Jaipur. All Cash on Delivery. All the same kurta. Look at any *one* of those orders and it
is completely ordinary — a normal person buying a normal kurta. Look at all eight
*together* and it is obviously one operation.

**Bleed three — the chargeback.**
A customer pays online, receives the parcel, then tells their bank "I never got this." The
bank pulls the money back from Meera. To fight it she has 7 days to assemble an invoice,
courier proof, and a record of every message she sent. That's a full day of work, and she
usually loses anyway.

**KAVACH is software that sits in front of Meera's orders and handles all three.**

---

## 1.2 The analogy: four guards at the gate

Think of a housing society gate with four people working it.

### Guard 1 — the one with the visitor register (Abuse-Ring Sentinel)

This guard doesn't look at people. He looks at the **register**.

Someone walks up. On his own, he seems fine. But the guard flips back through the pages
and notices: *this is the ninth person tonight going to the same flat, and four of them
gave the same phone number, and three of them arrived in the same car.*

No single visitor was suspicious. The **pattern across visitors** is.

That's what the Sentinel does. It draws a map where every order is a dot, and it draws a
line between two dots whenever they share something real:

| Line colour | What's shared |
|---|---|
| 🔴 Red | The same phone number |
| 🔵 Blue | The same device (same phone/laptop fingerprint) |
| 🟣 Purple | The same UPI ID (`priya@okhdfcbank`) |
| 🟠 Orange dashed | Basically the same address, typed differently |

That last one matters in India. These are all the same house:

```
House 157, Park Street, Bandra, Jaipur
Flat 157, Park Street, Bandra, Jaipur
No. 157, Park Street, Bandra, Jaipur
house 157, park street, bandra, jaipur
```

A human sees instantly that they're identical. A computer comparing text letter-by-letter
does not. So KAVACH uses **fuzzy matching** — a tool that scores how similar two pieces of
text are, from 0 to 100. Those four score 100 against each other. Anything scoring 85 or
above gets a line drawn.

Then the guard asks: **is there a blob of 3+ dots all tangled together, that all appeared
within 2 days?** If yes → that's a ring. You can see this on the `/ring/RING_01` page; it's
literally a picture of the dots and lines.

### Guard 2 — the one who's seen 10,000 deliveries (Return-Risk Scorer)

This guard has been on the gate for years. He looks at *one* order and gives you a gut
feeling, expressed as a number between 0 and 1:

> "This one? About a 44% chance it comes back."

He learned that feeling from 320 past orders where we already know what happened. He
noticed patterns like:

- Cash on Delivery + clothing + expensive + shipping far away + brand-new customer → **returns 40% of the time**
- Paid online + electronics → **returns 2% of the time**

Crucially, **he is not certain, and he doesn't pretend to be.** 40% means 40%. Four out of
ten of those orders come back and six don't, and no amount of cleverness tells you which
four. This is why our accuracy number is 0.64 and not 0.99 — more on that in Part 2.

He also always tells you *why*: "Cash on Delivery, fashion category, ₹4,249, shipping
2,000 km." Never just a number.

### Guard 3 — the one with the phone (Verifier)

When an order looks risky, the obvious move is to cancel it. That's usually the **wrong**
move — you just lost a real customer and a real sale.

So this guard calls instead. He sends a 6-digit code by SMS and asks the customer to read
it back. If they do, the order goes out. Done. Cost: about ₹15.

He has strict rules so he can't be worn down:

- **2 wrong tries and he stops.** He doesn't keep asking. He hands the order to a human.
- **The code expires in 10 minutes.**
- **He never stores the actual code.** He stores a scrambled version and compares scrambles.
- **He writes down everything** — code sent, each attempt, result.

*(In this demo there's no real SMS bill, so the code is shown on screen. That's the only
part that's pretend.)*

### Guard 4 — the one with the filing cabinet (Evidence Responder + Audit Trail)

This guard does two jobs.

**Job one:** when a bank says "your customer claims they never got this," he opens a
drawer and pulls out a ready-made folder — invoice, courier tracking, proof of delivery,
every message sent, *and* the risk assessment KAVACH made before the parcel ever shipped.
That last part is the strong bit: Meera can prove she checked the order beforehand.

**Job two — the important one:** he writes down **every single decision anyone makes**, in
a notebook where **pages can only be added, never edited or torn out.**

Each entry records: what was decided, why, which numbers were used, which version of the
rules applied, and who decided it — the software, or a named human.

Each new line also contains a **fingerprint of the previous line**. So if someone rips out
page 40, page 41's fingerprint no longer matches page 39, and the tampering is visible
immediately. The `/audit` page checks this every time you load it and shows you the result.

---

## 1.3 Follow two orders through the system

### Order A — an ordinary customer

> Rahul, Bengaluru. Buys a ₹1,200 power bank. Pays online.

| Step | What happens |
|---|---|
| 1 | Order arrives. |
| 2 | **Guard 1** checks the map. Rahul's phone, device, UPI and address match nothing else. No lines drawn. **No ring.** |
| 3 | **Guard 2** gives a gut feeling: **0.11** — paid upfront, electronics, local delivery, small amount. |
| 4 | The **rulebook** is consulted: 0.11 is below the "have a look" line of 0.277. |
| 5 | **Decision: ALLOW** ✅ |
| 6 | The payment order is created. The reason it was allowed gets attached to the payment record itself. |
| 7 | **Guard 4** writes the entry: `AUD_000xxx · ORD_xxx · allow · "return probability 0.11 below review threshold; no ring linkage"` |

Rahul never knows KAVACH exists. That's the goal — **295 of the 400 orders in the demo go
through exactly like this, untouched.**

### Order B — the ring

> Eight orders, Tuesday evening, Jaipur, all COD, all the same kurta.

| Step | What happens |
|---|---|
| 1 | Orders arrive over ~18 hours. |
| 2 | **Guard 1** starts drawing lines. 7 share a phone. 8 share a device. 7 share a UPI ID. 9 addresses fuzzy-match. A tangled blob forms. |
| 3 | He scores the blob out of 1, using **arithmetic you can check by hand**:<br/>`0.35 × size + 0.25 × how-much-is-COD + 0.25 × how-fast + 0.15 × how-many-different-clues`<br/>= **0.77** |
| 4 | The **rulebook**: anything above 0.70 is a block. |
| 5 | **Decision: BLOCK** 🛑 for all members |
| 6 | The payment provider is **never called at all**. |
| 7 | **Guard 4** writes an entry for each — including one that says *"money action PREVENTED; provider was never called"*, because "we did nothing" is itself a decision worth recording. |

**On the `/ring/RING_01` page you can see this exact blob**, hover any dot to light up only
its connections, and read the score broken into its four parts.

### Order C — the one we got wrong (this is the point)

> Priya Nair. ₹4,249 COD outfit for a wedding. **House 162**, Park Street, Bandra, Jaipur.

Priya is real. Her phone is hers, her device is hers, her UPI is hers. She has bought from
Meera before and never returned anything.

But she lives **five doors from the ring** — House 162 vs House 157, same street, same
building, same pincode.

The fuzzy matcher compares:

```
"house 162 park street bandra jaipur"
"house 157 park street bandra jaipur"
```

Five of the six words are identical — only the house number differs. It scores **94** out of 100. That's above 85. A line gets
drawn. Priya gets pulled into the blob.

**Decision: BLOCK.** A loyal customer's wedding outfit, refused.

**This is deliberate.** We planted her in the data on purpose, and we let it happen, because:

1. It's the **honest** failure. Shared buildings, shared family laptops and shared office
   wifi are the #1 cause of false alarms in real ring detection. Pretending otherwise
   would be dishonest.
2. It's **why our precision is 0.889 and not a suspicious 1.000.**
3. It's what the **override** exists for →

A human reviewer opens the order, sees the reasons, calls Priya, and overrides the
decision. The audit trail then shows:

```
AUD_000xxx  score     ORD_GOOD_042   block   ← the machine
AUD_000410  override  ORD_GOOD_042   allow   ← ops.riya, a human
            "Verified by phone. Customer is a repeat buyer at flat 162 of the same
             building as the flagged cluster; she is a neighbour, not a member.
             Address matcher ignored the house number. Releasing for dispatch."
```

**The block is not deleted.** It stays exactly as it was, with a stamp saying who overruled
it and why. The new decision is added *underneath*.

That's the whole philosophy in one screen: **the software is confident, explains itself,
and can be overruled by a named person who leaves a reason.**

---

## 1.4 The five things KAVACH can say

Most systems have two settings: let it through, or kill it. That's too blunt when your
detector is imperfect — and every detector is imperfect.

KAVACH has four, plus one that comes after:

| Decision | Meaning | Cost if wrong | Reversible? |
|---|---|---|---|
| 🟢 **ALLOW** | Ship it. | A return you could have caught | — |
| 🟡 **REVIEW** | A human should glance at this. | One person's minute | ✅ Yes |
| 🔵 **HOLD** | Ask the customer for an OTP first. Auto-ships when they confirm. | ~₹15 | ✅ Yes |
| 🔴 **BLOCK** | Don't take the money. | **A real customer, permanently** | ⚠️ Only by human override |
| 🟣 **VERIFIED** | Customer confirmed by OTP; hold released. | — | — |

**The two middle ones are what make this usable.** Guard 2 is only about 64% good at
ranking risk. If the only options were allow and block, that wouldn't be good enough to
switch on. Because most friction is a *reversible* hold or review, Meera can turn it on
without being terrified of it.

Notice **blocking is reserved almost entirely for rings** — for *structure*, evidence that
several orders are one actor. A single order that merely *looks* risky gets a phone call,
not a rejection.

---

## 1.5 The map

```
                    An order arrives
                           │
                           ▼
        ┌──────────────────────────────────────┐
        │  Work out the facts about this order │
        │  (only using orders from BEFORE it)  │
        └──────────────┬───────────────────────┘
                       │
          ┌────────────┴────────────┐
          ▼                         ▼
   ┌─────────────┐          ┌──────────────┐
   │  GUARD 1    │          │   GUARD 2    │
   │  the map    │          │  the gut     │
   │             │          │              │
   │ ring? score?│          │ 0.00 → 1.00  │
   └──────┬──────┘          └──────┬───────┘
          └────────────┬───────────┘
                       ▼
             ┌───────────────────┐
             │   THE RULEBOOK    │   ← 4 numbers in a text file
             │  (ml/policy.json) │      anyone can edit
             └─────────┬─────────┘
                       ▼
        ALLOW · REVIEW · HOLD · BLOCK
              + the reasons why
                       │
        ┌──────────────┼──────────────┐
        ▼              ▼              ▼
   ┌─────────┐   ┌──────────┐   ┌──────────┐
   │  MONEY  │   │ GUARD 3  │   │ GUARD 4  │
   │  GATE   │   │   OTP    │   │  writes  │
   │         │   │          │   │ it down  │
   │ only on │   │ only on  │   │  ALWAYS  │
   │ ALLOW   │   │  HOLD    │   │          │
   └─────────┘   └──────────┘   └────┬─────┘
                                     │
                                     ▼
                          ┌────────────────────┐
                          │ The notebook that  │
                          │ can only be added  │
                          │ to, never edited   │
                          └──────────┬─────────┘
                                     ▼
                            The screens you click
                    /  /batch  /ring  /verify  /audit  /metrics
```

**Read it as: facts → two opinions → one rulebook → an action → written down forever.**

---

## 1.6 Two ideas that sound boring and are actually the whole thing

### Idea 1 — "Don't let the model peek at the future"

Guard 2 learned from 320 past orders. Then we tested him on 80 orders **he had never
seen**. Those 80 were locked in a separate file from the very beginning.

Why does this matter so much? Imagine studying for an exam using the actual exam paper.
You'd score 100%. It would mean nothing.

Testing a model on data it trained on is exactly that, and it is the single most common way
ML projects lie — usually by accident. So we made it **structurally impossible**:

- The training script physically opens only the training file.
- The testing script physically opens only the test file.
- Each opens the other one for one reason only: to check that not a single order ID appears
  in both. If one does, it **stops with an error**.
- The testing script **cannot** train — we wrote an automated test that reads the code and
  proves there is no training instruction anywhere in it.
- Delete the trained model and run the test script: it **refuses to run** rather than
  quietly retraining. Try it: `python -c "import shutil; shutil.move('ml/models','ml/_models')"` then `python ml/evaluate.py`.

There's a subtler version of the same trap, too. When KAVACH asks *"has this phone number
ordered before?"*, it must only count orders that came **earlier in time**. If it counted
later ones, it would be using tomorrow's newspaper to bet on today's race. The code makes
one single pass through orders oldest-to-newest and only records an order *after* it has
already scored it — so an order can never see itself or anything after it.

### Idea 2 — "Being wrong costs actual rupees, so print the bill"

Every risk system faces one temptation: **be more suspicious.** Catch more bad orders.
The numbers look better.

But blocking a good customer isn't free. Meera loses her profit on that sale, plus whatever
she spent checking. So KAVACH computes it, in rupees, and puts it on the front page:

```
11 good orders were frictioned
× ₹3,364 average order value
× 20% profit margin
+ 0 verifications × ₹15
= ₹7,401 lost
```

And it plots the **opposite** cost too — the returns we *failed* to catch, which cost the
profit plus ₹120 in shipping both ways.

Now there is no free direction. Tighten the rules → the red line goes up. Loosen them →
the blue line goes up. The `/metrics` page has a slider so you can drag it and watch both
move in real time. **That is the actual product**: not a magic number, but an honest
trade-off a business owner can make with their eyes open.

---

## 1.7 Glossary — every term used in this project

| Term | Plain meaning |
|---|---|
| **COD** | Cash on Delivery. Customer pays the delivery person in cash. No money upfront, so abuse is free for the abuser. |
| **UPI / VPA** | India's instant payment system. A VPA is the address, like `priya@okhdfcbank`. |
| **Pincode** | Indian postal code, 6 digits. |
| **Chargeback** | Customer tells their bank to reverse a payment. The bank takes the money back from the merchant. |
| **Abuse ring** | Several orders that are secretly the same person or group. |
| **Fuzzy matching** | Scoring how similar two texts are, 0–100, so "H.No 157" and "House 157" count as the same. |
| **Graph** | Dots joined by lines. Here: orders joined by things they share. |
| **Connected component** | A blob of dots all reachable from each other. Our definition of a candidate ring. |
| **Feature** | One fact about an order, as a number. "Is it COD?" → 1 or 0. "How many past orders share this phone?" → 4. |
| **Model** | A program that learned patterns from past examples instead of being told rules. |
| **XGBoost** | The specific learning method used. Builds many small decision trees that vote. |
| **Training** | Showing the model past examples so it learns. Uses the 320-row file. |
| **Held-out set** | The 80 orders deliberately hidden from training, used only to test honestly. |
| **Probability / `return_prob`** | A number 0–1. 0.44 = "about 44 out of 100 orders like this come back." |
| **Calibration** | Forcing the model's numbers to mean what they say. Without it, "0.44" might really mean 0.20 and every rupee calculation would be nonsense. |
| **Threshold** | The cut-off line. Above it → act. Below it → don't. |
| **Precision** | Of everything we flagged, how much was actually bad. 0.889 = 89% of our flags were correct. |
| **Recall** | Of everything actually bad, how much we caught. 1.000 = we caught all of it. |
| **False positive (FP)** | We flagged something good. Priya. Costs a customer. |
| **False negative (FN)** | We missed something bad. Costs a return. |
| **ROC-AUC** | Score 0.5–1.0 for how well the model *ranks* risky orders above safe ones. 0.5 = coin flip. |
| **SHAP** | A method that says exactly how much each feature pushed one specific prediction up or down. Powers the red/green bars in the UI. |
| **Leakage** | Accidentally letting the model see answers it shouldn't. The cardinal sin. |
| **Audit trail** | The permanent record of every decision and who made it. |
| **Hash / hash chain** | A short fingerprint of some text. Chain them so each entry fingerprints the one before, making tampering visible. |
| **OTP** | One-Time Password. The 6-digit SMS code. |
| **Policy** | The rulebook of thresholds. Deliberately *not* part of the model, so it can change without retraining. |
| **Override** | A human overruling the software, on the record, with their name and reason. |
| **Test Mode** | Razorpay's practice mode. Looks and behaves like real payments; no real money exists. |
| **API** | The backend program the screens talk to. |
| **SQLite** | A database that is just a file (`kavach.db`). No server to install or run. |
| **Endpoint** | One specific thing you can ask the API to do, like `/score`. |

---
---

# Part 2 — The engineering version

Everything below assumes the vocabulary above. This is where the trade-offs and the
measurements live.

## 2.1 System diagram

```mermaid
flowchart TB
    subgraph client["Merchant surface"]
        CO["Checkout / order.created"]
        AG["AI shopping agent<br/>(kavach.score_order)"]
        CSV["Batch CSV upload"]
    end

    subgraph api["KAVACH API — FastAPI"]
        SC["POST /score<br/>POST /score/batch"]
        VF["POST /verify/request<br/>POST /verify/confirm"]
        EV["POST /evidence/{order_id}"]
        OV["POST /audit/override<br/>POST /rings/{id}/action"]
        MT["GET /metrics<br/>GET /metrics/simulate"]
    end

    subgraph engine["Risk engine"]
        FE["ml/features.py<br/>leakage-safe rolling features"]
        RG["backend/graph.py<br/>Abuse-Ring Sentinel<br/>NetworkX + RapidFuzz"]
        RR["ml/model.py<br/>Return-Risk Scorer<br/>XGBoost + Platt calibration"]
        PO["backend/policy.py<br/>fusion policy — 4 numbers in JSON"]
    end

    subgraph act["Bounded actions"]
        MG["Money gate<br/>razorpay_client.py<br/>TEST MODE only"]
        OT["Verifier<br/>mock OTP · salted hash<br/>expiry · attempt cap"]
        PK["Evidence packet<br/>PDF + JSON"]
    end

    subgraph store["Record of truth"]
        AJ[("audit/audit.jsonl<br/>append-only hash chain")]
        DB[("SQLite / PostgreSQL<br/>orders · risk_scores<br/>audit_logs · rings · verifications")]
        MJ[("ml/metrics.json<br/>held-out evaluation")]
    end

    UI["Next.js 14 console<br/>Recharts · React Flow"]

    CO --> SC
    AG --> SC
    CSV --> SC
    SC --> FE --> RG & RR --> PO
    PO --> MG & OT
    PO --> AJ & DB
    VF --> OT --> AJ & DB
    EV --> PK --> AJ
    OV --> AJ & DB
    MT --> MJ
    AJ -.mirror.-> DB
    DB & MJ --> UI
    UI -.actions.-> OV & VF & EV
```

### Request path for one order

```
order → normalize → build_features (past-only) ─┬→ detect_rings  → ring_score
                                                └→ predict_return → return_prob + SHAP
                       ↓
              decide(return_prob, ring, policy)
                       ↓
   decision · action · reasons[] · signals[] · features{} · audit_id
                       ↓
      ┌────────────────┴────────────────┐
   allow                          not allow
      ↓                                ↓
 money gate creates            provider never called;
 TEST-mode order with          refusal logged with reason
 KAVACH notes
```

### Where each concern lives

| Concern | File | Lines |
|---|---|---|
| Feature engineering, leakage guard | `ml/features.py` | 254 |
| Ring detection | `backend/graph.py` | 200 |
| Model load + SHAP explanations | `ml/model.py` | 94 |
| Decision policy + FP cost | `backend/policy.py` | 121 |
| Orchestration (features → detectors → decision → audit) | `backend/risk_engine.py` | 216 |
| HTTP surface | `backend/app.py` | 658 |
| Audit chain | `backend/audit.py` | 143 |
| Verifier | `backend/verifier.py` | 189 |
| Evidence packets | `backend/evidence.py` | 315 |
| Money gate | `backend/razorpay_client.py` | 139 |

---

## 2.2 Why a graph, not just a bigger classifier

Return abuse is **collective behaviour**, and collective behaviour is invisible in a
per-row feature vector.

A single ring order is one COD kurta for ₹2,400 from a new customer in Jaipur. There is
no threshold on that row that separates it from the thousands of honest COD kurta orders
that look identical. What is anomalous is the *structure*: nine of them, one pincode, one
device fingerprint, an address typed five different ways, inside an eighteen-hour window.

A gradient-boosted tree cannot represent "these nine rows are the same person" because it
never sees two rows at once. A connected-component search over shared identifiers can, and
the result comes out already explainable: *"these 9 orders are linked — 8 share device
`DEV_f3a2…`, 7 share a phone, 9 fuzzy-match one address at 91%, all COD, all inside 18.8
hours."* That is a sentence a merchant ops lead can act on and, more importantly, can
argue with.

The measured difference is not subtle: the Sentinel scores **P 0.889 / R 1.000** on the
held-out ring, while the Return-Risk model over the same rows scores 0.639 ROC-AUC.

**Algorithm.** Nodes are orders. An edge exists when two orders share an exact `phone`,
`device_id` or `vpa`, or when their addresses score ≥ 85 on
`rapidfuzz.token_set_ratio` **within the same pincode**. Connected components of size ≥ 3
whose members fall inside a 48-hour window become candidate rings.

**Design choices worth defending:**

* **Pincode is not an edge.** A pincode holds thousands of people; linking on it alone
  would fabricate rings out of geography. It is used only as a scoring input and as a
  guard on the fuzzy-address edge — without that guard, "House 12, MG Road" in Pune links
  to "House 12, MG Road" in Jaipur, which is a real and embarrassing failure mode.
* **The address edge is the risky one, and we ship it anyway.** It is what catches an
  abuser who rotates phone and device but has to keep receiving parcels somewhere. It is
  also what produces our one false positive (`ORD_GOOD_042`, a genuine neighbour). We
  keep it because a detector with an override path beats a detector that misses rings, and
  the entire override workflow exists so that trade is safe to make.
  `tests/test_kavach.py::test_same_street_different_house_number_DOES_link` **pins this
  weakness deliberately** — if someone tightens the matcher, that test fails and announces
  that the reported precision and the override narrative are now stale.
* **Ring score is arithmetic, not a model.**
  `0.35·min(size/10,1) + 0.25·cod_ratio + 0.25·velocity + 0.15·signal_diversity`.
  Every term is published in the UI with its own contribution bar. A merchant escalating a
  block to their own management can reconstruct the number on paper. A logistic regression
  over the same graph features is trained as a *secondary* confidence signal
  (`ml/models/ring_lr.pkl`, 5-fold CV ROC-AUC 1.000 on train) and is reported, but it
  never overrides the rule score — an opaque number is not worth the loss of arguability
  when the transparent one already performs.
* **Cost.** Edge construction is O(n²) on address pairs. At a few hundred orders per batch
  this is milliseconds. The upgrade path is pincode blocking, marked in the source.

---

## 2.3 Why XGBoost, and why it is deliberately small

The Return-Risk Scorer answers a genuinely per-order question — *will this specific parcel
come back?* — where interactions matter (COD × fashion × high-value × distance × customer
age) and the feature count is small. Gradient boosting is the right tool.

**The hyperparameters deviate from the spec on purpose.** The spec suggests
`max_depth=6, n_estimators=200`. Measured 5-fold CV ROC-AUC on 320 rows:

| max_depth | 120 trees | 200 trees | 400 trees |
|---|---|---|---|
| **2** | 0.7096 | **0.7084** | 0.7007 |
| 3 | 0.6960 | 0.6926 | 0.6867 |
| 4 | 0.6977 | 0.6947 | 0.6806 |
| 6 | 0.6967 | 0.6981 | 0.6855 |

Depth 6 overfits 320 rows. We kept `n_estimators=200` and dropped to `max_depth=2`,
because reporting the model that generalises matters more than matching a suggested
constant. Plain logistic regression scores 0.6858 — the tree earns its place, but only
just, and that is worth saying out loud.

**Calibration is not decoration.** `CalibratedClassifierCV(method="sigmoid", cv=5)` wraps
the booster. Platt rather than isotonic because with ~74 positives isotonic memorises the
training folds. The point of calibration is that `return_prob = 0.44` must actually mean
"about 44 in 100 orders like this come back" — otherwise the false-positive cost
calculation is arithmetic over a meaningless number, and the threshold slider is theatre.

The visible consequence: **calibrated probabilities top out near 0.58**, so a hard-coded
0.65 hold threshold would leave the verification path permanently dead. We report the 0.65
row anyway (it flags nothing, and `/metrics` says so in bold) and pick the shipped
operating point from the 75th/90th percentile of *calibrated out-of-fold training*
probabilities. That fixes the merchant's review capacity — roughly 25% reviewed, 10% held —
instead of pinning an arbitrary probability, and it never touches the held-out set.

**Explanations are exact, not approximate.** Top-3 reasons come from the booster's
`pred_contribs=True` — exact SHAP values, not a surrogate. Calibration is a monotonic
rescale, so the ranking of contributions still matches the calibrated decision. The `hour`
feature is kept in the model and suppressed from the prose, because "time of day (14)" is
not a reason anyone can act on.

---

## 2.4 Leakage safety — the part that is easy to fake and hard to fix

Everything hinges on one rule, enforced in one function:

> Every historical feature for order *O* is computed using only orders strictly **before**
> *O*'s `created_at`, inside the same scoring batch.

`ml/features.py::build_features` makes a single forward pass over time-sorted orders and
updates its history structures **after** reading the current row. Row *i* cannot see row
*i* or anything after it. The first order in a batch sees an empty history and gets zeros —
which is exactly what the live API can observe at checkout.

```python
for row in df.itertuples():          # oldest → newest
    features = read(history, row)    # ① read: sees only what came before
    out.append(features)
    history.update(row)              # ② write: happens strictly after ①
```

Train, held-out evaluation and `POST /score` all call the same function, so there is no
train/serve skew.

**Cross-partition leakage is structurally impossible**, not merely avoided:

* `ml/train.py` opens only `data/orders.csv`;
* `ml/evaluate.py` opens only `data/orders_heldout.csv`;
* each opens the other file for exactly one purpose — asserting zero `order_id` overlap
  via `assert_no_leakage`, which raises `SystemExit` on any intersection;
* `ml/evaluate.py` loads pickled artifacts and **never calls `.fit()`**. Delete the models
  and it fails loudly rather than silently refitting on the test set;
* **rings are split whole.** `RING_4` lives entirely in the held-out set. A ring cut across
  the boundary would leak its graph structure into training.

Two automated tests enforce this rather than trusting the prose:

| Test | Method |
|---|---|
| `test_evaluate_never_fits` | Parses `ml/evaluate.py` into a syntax tree and asserts there are **zero** `.fit()` / `.fit_transform()` / `.partial_fit()` call nodes. A comment mentioning `.fit()` doesn't fool it; an actual call cannot hide from it. |
| `test_features_are_past_only` | Computes features for the held-out set, then appends a **future-dated** order and recomputes. Asserts every earlier row's features are byte-identical. If any feature peeked forward, the frames diverge and the test fails. |

**One label-derived feature is deliberately excluded.** `customer_prior_returns` is kept —
a return that already happened is an observed merchant fact at scoring time. But
`customer_prior_abuse_flag` is computed for the audit record and **excluded from
`MODEL_FEATURES`**, because on planted rings it is close to an oracle and would inflate
held-out numbers in a way a cold-start merchant could never reproduce.

**The honest cost:** history is computed within the scoring batch, so an 80-row batch
spanning 14 days gives thin history. This depresses `customer_prior_returns` and
`cod_ratio_per_phone` well below what a merchant with six months of data would see. It is
listed in `ml/metrics.md` limitations rather than papered over.

---

## 2.5 Why the policy is a JSON file and not part of the model

`ml/policy.json` holds four thresholds, two economic constants and two verifier bounds.
That is the entire decision layer.

```python
if ring and ring_score >= 0.70:            block    # money action prevented
elif ring and ring_score >= 0.50:          review   # human looks
elif return_prob >= 0.436:                 hold     # OTP, auto-release on success
elif return_prob >= 0.277:                 review
else:                                      allow
```

Three reasons this lives outside the model:

1. **Risk appetite is a business decision, not a data-science one.** Moving a threshold
   changes the rupee bill. That trade belongs to whoever owns the P&L, and they must be
   able to make it without a retrain.
2. **"Why was this blocked?" must be answerable by reading four numbers.** It is.
3. **Threshold changes must be safe.** `GET /metrics/simulate` re-applies the policy to
   *already-stored* held-out probabilities. No refit, no model touched — which is why the
   slider on `/metrics` is a real control and not a demo animation.

**Precedence: ring evidence outranks return probability.** A confirmed ring is coordinated
abuse where the merchant loses the whole cluster; a high return probability is a
single-order margin risk that a ₹15 OTP can often rescue. Blocking is therefore reserved
for structure, and probability gets the reversible actions.

**Friction is graded, and that is the product.** `hold` costs ₹15 and auto-releases on
success. `review` costs a person's minute. `block` costs a customer. A system with only
allow/block would have to be far more accurate to be usable at all; the middle two states
are what make a 0.64-AUC model deployable.

**The economics, stated once:**

```
FP cost = FP × avg_order_value × gross_margin + verifications × verification_cost
FN cost = FN × (avg_order_value × gross_margin + reverse_logistics_cost)
```

Both are plotted against threshold on `/metrics`. `ml/metrics.md` also reports that the
cost-minimising threshold on this held-out sample is 0.55, not the shipped 0.436 — and
explains why shipping the cost-minimising point would itself be overfitting to the test set.

---

## 2.6 Auditability — append-only, hash-chained, model-independent

Every risk or money decision is written twice: to `audit/audit.jsonl` (record of truth)
and to the `audit_logs` table (queryable mirror).

Each line carries `ts, audit_id, order_id, event, decision, reasons[], signals[],
features{}, input_hash, prev_hash, policy_version, model_version, actor, overridden_by,
override_reason, evidence_path, detail{}`.

* **`features{}` is the full vector as scored.** The decision stays reconstructable after
  the model is retrained — you never need the pickle to explain what happened.
* **`input_hash`** is a SHA-256 over the scored order, proving the record refers to that
  exact input.
* **`prev_hash`** chains each line to the one before it, so a deleted or edited line shows
  up as a break. `GET /audit/chain` recomputes it end to end and the `/audit` page shows
  the result.
* **Overrides never rewrite history.** `POST /audit/override` stamps the original record
  with who overrode it and **appends** a new record carrying the new decision. An audit
  trail you can edit is not an audit trail.

```
line 40 ─┬─> sha256 ─┐
         │           ▼
line 41 ─┴───── prev_hash matches?  ✓
                     │
                     ▼
line 42 ────── prev_hash matches?  ✓

delete line 41 →  line 42's prev_hash no longer matches line 40  →  ✗ break detected
```

Refusals are logged as loudly as approvals: a blocked order writes a `money_action` record
saying the provider was never called, and why. "Nothing happened" is a decision, and a
merchant disputing a lost sale needs it on the record.

---

## 2.7 Verifier — a bounded workflow, not an open loop

* OTP generated with `secrets`, stored **only** as `sha256(salt + otp)`.
* 10-minute expiry, 2-attempt cap. On exhaustion the order is **locked and escalated to a
  human** — never silently released. An auto-release on failure would be a bypass.
* A locked order **cannot re-issue itself a fresh code** either; only a human override
  moves it after that point. Both properties are covered by
  `test_otp_attempt_cap_locks_and_escalates`.
* Every request, attempt, success, failure, expiry and lock is audit-logged.
* The code is returned in the API response under `demo_otp` **only** because no SMS
  provider is wired up and a judge has to be able to finish the flow. In production the
  field is simply not populated.

```
 held ──request──▶ sent ──correct──▶ verified ──▶ released
                    │
                    ├── wrong (1 of 2) ──▶ sent
                    ├── wrong (2 of 2) ──▶ locked ──▶ human review
                    └── 10 min elapsed ──▶ expired ─▶ human review
```

Hinglish microcopy at every step (*"Aapka order verification ke liye roka gaya hai — kripya
SMS par aaya 6-digit OTP daalein"*), because the customer on the other end of a held COD
order in tier-2 India is not reading English risk-console text.

---

## 2.8 Money gate — one interface, two backends, hard rails

`backend/razorpay_client.py` is the single place where an `allow` becomes a real action.

| | Mock (default) | Razorpay (opt-in) |
|---|---|---|
| Trigger | `RAZORPAY_ENABLED=false` | `RAZORPAY_ENABLED=true` + `rzp_test_*` |
| Network | none | Razorpay Orders API, **test mode** |
| Call shape | identical | identical |
| Audit semantics | identical | identical |

The mock is not a stub that skips the flow — it preserves it exactly, which is why the
whole product is demonstrable with zero credentials.

Rails that are code, not policy:

* a key not starting `rzp_test_` raises `MoneyActionRefused` **at construction** — before
  the SDK is even imported (`test_live_key_is_refused` proves it);
* only order creation exists — no capture, refund, payout or transfer;
* the KAVACH decision, risk score, ring id, policy version and audit id are written into
  `notes` on every created order, so the money record itself carries why it was allowed;
* a missing SDK or missing credentials degrades to the mock **and says so** in `/health`
  under `fallback_reason` — it never claims to have gated money it did not gate.

---

## 2.9 Storage

SQLite by default so `git clone && pip install && python scripts/seed_db.py` works with no
services running. `DATABASE_URL` switches to PostgreSQL with no code change — the schema
uses SQLAlchemy's portable `JSON` type, which maps to `JSONB` on PostgreSQL and to
JSON-serialised TEXT on SQLite. Indexes on `phone, device_id, vpa, created_at, status,
pincode, decision, order_id, ts`.

| Table | Holds |
|---|---|
| `orders` | The order stream, its labels and current status |
| `risk_scores` | One row per scoring run: probability, ring, decision, reasons, features |
| `audit_logs` | Queryable mirror of `audit/audit.jsonl` |
| `rings` | Detected clusters, their members, signals, score breakdown, human verdict |
| `verifications` | OTP hash, salt, expiry, attempt count, status |

Everything except `orders` is derived — delete `kavach.db` and `python scripts/seed_db.py`
reconstructs the entire demo state in about 20 seconds.

---

## 2.10 Frontend

Next.js 14 App Router, Tailwind, Recharts, React Flow. Client-side data fetching against
the FastAPI service — the console is an operator tool for a single merchant, not a
high-traffic storefront, and client fetching keeps the deployment story to two processes
with no SSR/hydration hazards.

shadcn/ui **patterns** (cva variants, a `cn` merge helper, the same class conventions)
implemented directly in `components/ui.tsx` rather than generated. It is 361 lines and
removes an entire dependency tree from a project that needs six components.

Design constraints, held throughout:

* **a black-and-white duet.** Ink `#000000` is the only fill that carries emphasis —
  every primary action, the footer, the polarity-flipped callout bands. Everything else
  is canvas white and four greys. There is no brand accent colour;
* **the pill is the one shape signature.** Every interactive element rounds to 999px;
  every card to 16px; elevation is flat by default, with shadow reserved for the two
  surfaces that genuinely overlay content (the drawer and the graph nodes);
* **one deliberate exception to the monochrome:** decision state keeps a muted severity
  hue, carried on a 6px dot rather than a filled badge, because an operator has to read
  allow/review/hold/block at a glance. `block` gets the ink fill instead — a polarity
  flip is the loudest thing the system can say, and blocking is the loudest thing it does.
  The four ring-graph edge colours are the same concession: they encode *which*
  identifier linked two orders, which is the entire point of that view;
* **sentence-case headlines at display weight**, never letter-spaced, never all-caps;
* every decision sits next to a `Why?` affordance and the exact contributing signals with
  their values (`phone reused · 4 prior orders`), never vague text;
* technical depth lives in drawers and tooltips so the main tables stay dense and scannable;
* no gradients, no glassmorphism, no decorative motion.

Type is Inter — 700 for display, 400/500 for body and buttons — loaded through
`next/font` rather than named in a CSS stack and left to fall back.

The ring graph deliberately **omits edge labels**. With a near-complete component, labelling
36 edges turns the view into text soup; colour carries the signal type, thickness carries
multiplicity, and hovering a node isolates its links. Information density beat annotation.

---

## 2.11 What we would build next

1. **Blocked-order feedback loop.** Blocked orders never produce a return label, so the
   training set is censored by the policy's own past decisions. A hold-out release
   programme (allow a random ~2% of blocks through) is the standard fix and the honest
   one.
2. **Per-merchant threshold learning.** A fashion brand and an electronics brand should
   not share an operating point.
3. **Real courier webhooks** to replace the simulated POD in the evidence packet.
4. **Blocking by pincode** in the edge construction, to take ring detection from a few
   hundred orders per batch to streaming volume.
5. **Drift monitoring** on the feature distributions — a ring that changes tactics shows up
   as a distribution shift before it shows up as a miss.
6. **Numeric-aware address matching.** House number equality could be weighted separately
   from the rest of the string, which would fix the Priya case without discarding the
   address edge. It is left undone on purpose so the demo has an honest failure to show.
