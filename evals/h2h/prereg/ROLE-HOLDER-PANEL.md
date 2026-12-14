# Role-holder panel — construct validity (V2 secondary)

**Status:** recruitment spec · **secondary metric** — does not replace numeric primary  
**Minimum:** 20 D3/D4 confirmatory items reviewed · pre-registered in amendment §4

---

## 1. Why

Numeric accuracy can be **right** while the question is **wrong for the ministry**.
Funders ask: *“Would a regulator actually ask this?”* The panel answers construct
validity, not product superiority.

---

## 2. Panel composition (minimum)

| Role | Items (blinded) | Primary question |
|---|---:|---|
| Former regulator / data-protection authority | 8 | Is this the question you would ask? Is the answer actionable? |
| Allocator / MDB project finance | 8 | Would you take this analysis to investment committee? |
| Ministry chief of staff / policy unit | 4 | Is this decision-useful in your context? |

**Total:** 20 items · each item reviewed by **≥1** panelist (≥2 preferred on allocators).

Target geography: **≥6** LATAM jurisdictions represented across panelists.

---

## 3. Blinding protocol

Panelists receive:

- The **question text** (matched framing, T1 template)
- **Four anonymized answers** (labels X1–X4, order randomized)
- **No arm names**, no vendor branding

They do **not** receive: evidence packets, corpus citations, or numeric golds.

---

## 4. Instrument (per item)

| Field | Scale | Notes |
|---|---|---|
| `on_point` | yes / partial / no | “Is this the right question for your role?” |
| `actionable` | 1–5 | Only if on_point ≠ no |
| `best_answer` | X1–X4 | Which response they would brief upward |
| `free_text` | optional | Anonymized quotes for funder deck |

---

## 5. Pre-registered success threshold

On confirmatory stratum items reviewed:

- **≥70%** rated `on_point = yes` or `partial` **and**
- Panel **best_answer** distribution reported (not a Holm cell)

Failure does **not** invalidate numeric primary; it blocks “decision-ready for
ministries” copy in the funder brief.

---

## 6. Consent & compensation

- Light consent form: voluntary, anonymized quotes, no attribution without approval
- Stipend: **$250–500** per panelist (FUNDER-V2-PLAN budget $5–15k all-in)
- IRB: likely exempt (expert review of synthetic prompts) — confirm with counsel

---

## 7. Ingest format

Structured CSV or spreadsheet → `evals/h2h/.cache/role-holder/` (gitignored):

```csv
item_id,panelist_role,on_point,actionable,best_answer,quote
conf-d3-reg-001,regulator,yes,4,X2,"..."
```

Analysis script (Phase 4): aggregate by role; join to confirmatory ids only.

---

## 8. Recruitment tracker (fill in)

| # | Role | Jurisdiction | Status | Items assigned |
|---|---|---|---|---|
| 1 | Regulator | | invited | |
| 2 | Regulator | | | |
| 3 | Allocator | | | |
| 4 | Allocator | | | |
| 5 | Policy CoS | | | |

**Gate before lock:** 3 names confirmed willing · 5-item wording preview scheduled.
