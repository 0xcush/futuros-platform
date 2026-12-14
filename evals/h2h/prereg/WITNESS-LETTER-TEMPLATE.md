# Third-party lock witness letter (template)

**Purpose:** satisfy V2 independence control — a party **without product stake**
holds the instrument hash **before** any generation spend.

**Status:** template only · replace bracketed fields · do not sign until
`questions-v2-candidates.json` is final

---

## Letter

**Date:** [YYYY-MM-DD]

**Witness organization:** [Legal firm / university lab / IDB Innovation Lab / notary]

**Witness contact:** [Name, title, email]

**Study:** Futuros × Latam-GPT head-to-head evaluation — confirmatory stratum (V2)

**Parties:** Futuros Initiative ([legal entity]) · methods lead [name]

---

### 1. Artifacts received

On **[date/time UTC]**, the Witness received the following files from the Methods
Lead, via **[secure channel: S3 pre-signed URL / encrypted email / physical USB]**:

| Artifact | SHA-256 |
|---|---|
| `evals/h2h/prereg/AMENDMENT-2026-08-24-funder-v2.md` (signed) | `[64-hex]` |
| `evals/h2h/questions/questions-v2-confirmatory.json` | `[64-hex]` |
| `evals/h2h/prereg/lock-v2.json` (draft) | `[64-hex]` |

The Witness **did not** modify file contents. The Witness **stored** a copy in
**[location: escrow vault / institutional repository]**.

---

### 2. Pre-generation attestation

The Witness confirms:

1. Receipt occurred **before** any arm A/B/C/D generation on the confirmatory
   stratum (OpenRouter or Vast.ai spend).
2. The SHA-256 values above match the files received.
3. The Witness has **no equity, employment, or paid advisory relationship** with
   Futuros or Latam-GPT vendors beyond this custody engagement.
4. The Witness will **not** release item text publicly until **[embargo date /
   post-report release policy]** without written authorization from Methods Lead.

---

### 3. Post-lock change policy

Any change to the confirmatory question set after this receipt requires:

- A dated amendment signed by Methods Lead
- A **new** witness receipt with updated hashes
- Explicit labeling of the prior lock as superseded

Silent drift is forbidden.

---

### 4. Verification instructions (public)

Third parties may verify integrity by:

```bash
sha256sum evals/h2h/questions/questions-v2-confirmatory.json
# compare to published hash in lock-v2.json
```

Prereg amendment hash must match the signed PDF archived by Witness.

---

### 5. Signatures

**Witness:** _________________________ Date: _________

**Methods Lead (Futuros):** _________________________ Date: _________

---

## Custodian candidates (internal shortlist — not commitments)

| Option | Pros | Cons |
|---|---|---|
| IDB Innovation Lab | Funder alignment, institutional credibility | procurement lead time |
| CAF methods unit | Allocator audience trust | same |
| University statistics dept | Academic independence | may lack secure escrow |
| Commercial notary / law firm | Fast, familiar | cost; less domain visibility |

**Budget envelope:** $2–5k (FUNDER-V2-PLAN §Phase 0).

**MOU checklist:** embargo period, liability cap, data retention, conflict disclosure.
