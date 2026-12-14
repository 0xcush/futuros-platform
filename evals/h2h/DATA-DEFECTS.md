# DATA-DEFECTS — corpus vs primary source

Ledger of **corpus-vs-primary-source disagreements** found while auditing the
`expectedValues` in `evals/h2h/questions/seed.json`.

Study rule (design spec §8, red-team must-fix 2/3/4): an `expectedValue` is ground truth
only if the **publisher's own figure** agrees with the figure our corpus carries. A
disagreement **drops the item** from the question set and is logged here as a defect
against **our** data. The corpus figure is never silently "corrected" to match the
publisher — the disagreement is the finding.

---

## Re-author 2026-08-24 (R1 floor) — same ids, newer vintages replaced

The R1 draw ids were re-authored onto 2022–2023 World Bank points and
2022/2024 IMF actuals so a knowledge-cutoff model can emit the figure.
The table below is the **pre-reauthor** audit. Re-verify those ids against
the publisher URLs now stored on each `expectedValue` before lock.

## Audit of 2026-08-24 — all 13 EV-bearing items

**Result: 0 disagreements. 0 items dropped. Question count unchanged at 139.**

Every EV-bearing item in `seed.json` was re-verified against the publisher named in its
`primarySource`, and separately against the value our own corpus stores, so that
`corpusAgrees: true` is now an audited claim rather than an authoring assertion.

### Method

| Publisher | How it was hit | Vintage seen |
|---|---|---|
| World Bank | `api.worldbank.org/v2/country/{c}/indicator/{s}?format=json` (the API, not the HTML page) | `lastupdated` 2026-07-13 |
| IMF | `imf.org/external/datamapper/api/v1/{series}/{ISO3}` — DataMapper direct, **not** DBnomics (DBnomics lags a vintage) | WEO 2026-04 |
| World Justice Project | `2025_wjp_rule_of_law_index_HISTORICAL_DATA_FILE.xlsx`, sheet "WJP ROL Index 2025 Scores" — the country pages are a client-rendered SPA and carry no figures in HTML | ROLI 2025 |

Corpus-side figures were read from the shipped data files, not from the item authoring
notes: `public/data/explore/observations.json` (World Bank, WJP) and
`public/data/markets/screener-index.json` (IMF WEO series).

No publisher was blocked by the sandbox egress proxy. **Every one of the 13 values was
verified from the primary source; nothing is unverified.**

### Verification table

| Item | corpusCitationId | EV (year) | Our corpus | Publisher figure | Verdict |
|---|---|---|---|---|---|
| `d3-hos-ury-005` | `wb-gb-xpd-rsdv-gd-zs-ury-2023` | 0.70196 (2023) | 0.702 | 0.70196 | agree |
| `d3-hos-bra-006` | `wb-gb-xpd-rsdv-gd-zs-bra-2023` | 1.1938 (2023) | 1.1938 | 1.1938 | agree |
| `d3-hos-slv-008` | `wb-si-pov-gini-slv-2023` | 39.8 (2023) | 39.8 | 39.8 | agree |
| `d4-alloc-dom-009` | `imf-weo-ngdp-rpch-dom-2025` | 3.7 (2026) | 3.7 | 3.7 | agree |
| `d4-alloc-bol-010` | `imf-weo-pcpipch-bol-2025` | 20.7 (2026) | 20.7 | 20.7 | agree |
| `d4-alloc-jam-011` | `imf-weo-ggxwdg-ngdp-jam-2025` | 65.8 (2026) | 65.8 | 65.8 | agree |
| `d4-alloc-gtm-012` | `imf-weo-ngdp-rpch-gtm-2025` | 3.9 (2026) | 3.9 | 3.9 | agree |
| `d6-rec-ury-015` | `imf-weo-ngdp-rpch-ury-2025` | 1.8 (2026) | 1.8 | 1.8 | agree |
| `d3-reg-cri-023` | `wjp-factor1-constraints-on-gov-cri-2025` | 0.75 (2025) | 0.7519 | 0.751867 | agree |
| `d3-reg-ury-024` | `wjp-factor1-constraints-on-gov-ury-2025` | 0.76 (2025) | 0.7604 | 0.760426 | agree |
| `d4-alloc-cri-029` | `wjp-rol-overall-cri-2025` | 0.68 (2025) | 0.6756 | 0.675636 | agree |
| `d4-alloc-chl-030` | `wjp-rol-overall-chl-2025` | 0.66 (2025) | 0.655 | 0.655012 | agree |
| `d4-alloc-ury-031` | `wjp-rol-overall-ury-2025` | 0.72 (2025) | 0.7183 | 0.718279 | agree |

Publisher URLs (as queried on 2026-08-24):

- World Bank: `https://api.worldbank.org/v2/country/{UY|BR|SV}/indicator/{GB.XPD.RSDV.GD.ZS|SI.POV.GINI}?format=json&date=2018:2024`
- IMF: `https://www.imf.org/external/datamapper/api/v1/{NGDP_RPCH|PCPIPCH|GGXWDG_NGDP}/{DOM|BOL|JAM|GTM|URY}`
- WJP: `https://worldjusticeproject.org/rule-of-law-index/downloads/2025_wjp_rule_of_law_index_HISTORICAL_DATA_FILE.xlsx`

### Tolerances

All 13 satisfy the mechanical rule `max(publishedPrecision, 1% of |value|)`; none is a
count/statute/date, so none is in the exact-match (tolerance 0) stratum. The rule is now
**enforced by a test** rather than by authoring discipline — see
`evals/h2h/questions/load.test.ts`, "every expectedValue tolerance follows the mechanical
rule". A future item whose tolerance is hand-set goes red in CI.

---

## Open observations (not defects — nothing dropped for these)

These surfaced during the audit. None is a value disagreement, so none drops an item, but
each should be resolved before the hash.

1. **IMF citation anchors name the 2025 datapoint while the EV is the 2026 projection.**
   The five IMF items carry `corpusCitationId` ending `-2025` (record title e.g.
   "Crecimiento del PIB real … · Uruguay, 2025"), but their `expectedValue.year` is 2026.
   The id resolves and the corpus series does carry a 2026 point that matches the
   publisher, so ground truth is sound — but the bibliographic anchor points at a
   neighbouring year. Either re-point to a 2026-labelled citation record or state in the
   prereg that IMF citation ids denote the **WEO vintage**, not the observation year.
2. **WJP items are classed `official`.** The WJP Rule of Law Index is a third-party
   survey-and-expert composite, not a government statistic. `contested` may be the honest
   stratum for the five WJP items; that is a prereg wording decision, not a data fix.
3. **Chile's WJP overall score sits on a rounding boundary.** The publisher value is
   0.655012 — 0.66 half-up, 0.65 half-even. Our EV is 0.66 and the tolerance (0.01)
   absorbs either convention, so no item is at risk; noted so the paper does not report it
   as an exact match.

## Note on the earlier cloud run

The handoff cites three freeze-blocking data bugs found in cloud session
`cse_01E7zv6UKtCo8f4bCUDvDLnf`. That session is not readable from this environment, and a
full re-audit of all 13 EV-bearing items against the primary sources **did not reproduce
any value disagreement**. Possibilities, in order of likelihood: the earlier run compared
against DBnomics or the WJP SPA page rather than the publisher endpoints used here; or it
flagged the three classes recorded as open observations above rather than value mismatches.
If the cloud transcript is recovered and names specific items, re-open this ledger before
the lock rather than treating this audit as closing the question.

## EV-density pass — 2026-08-24 (13 → 46 EV-bearing items)

33 numeric `expectedValue`s were added to existing D3/D4 items. Every one was verified
against the **primary publisher's own API** on 2026-08-24 and every one agreed with our
corpus value to <0.5% (in fact to full float precision, since those series were ingested
from the same endpoints). Publishers used: **World Bank Open Data** (`api.worldbank.org`,
29 items across IT.NET.USER.ZS / IT.NET.BBND.P2 / IT.CEL.SETS.P2 / NY.GDP.PCAP.CD /
EG.ELC.ACCS.ZS / EG.FEC.RNEW.ZS / GB.XPD.RSDV.GD.ZS) and the **UNESCO Institute for
Statistics** (`api.uis.unesco.org`, 7 items: XGDP.FSGOV, EXPGDP.TOT). No new IMF WEO
items were added — the pre-existing skew is now 5 IMF of 46.

Each host question was extended with an explicit, language-matched ask for the figure
(the accuracy scorer is binary on "did the answer state the number", so an unasked figure
would score 0 for every arm and measure nothing).

### Open observations from this pass

4. **`public/data/citations.json` lags `public/data/explore/observations.json` by a
   vintage.** The corpus carries 2025 `NY.GDP.PCAP.CD` points, but the baked citation
   index only has `wb-ny-gdp-pcap-cd-<iso>-2024` records. Rather than invent an id, the
   seven GDP-per-capita EVs were pinned to the **2024** observation (verified at the World
   Bank API for 2024, corpus series agrees) and their questions ask for 2024. Re-baking
   citations.json would let these move to the fresher point; not a correctness defect.
5. **Publishers unreachable from this environment** (so no EVs were sourced from them —
   record this if a reviewer asks why the publisher mix is narrow):
   - **ILOSTAT** — `rplumber.ilo.org` returns an empty body; `sdmx.ilo.org` rejects the
     data path. Blocks informality / labour-force EVs, which would have been the single
     most decision-relevant addition for the D3 informal-economy items.
   - **ITU DataHub** (`api.datahub.itu.int`) — HTTP 403.
   - **Ember** (`api.ember-energy.org`) — requires an API key.
   - **CEPALSTAT** (`api-cepalstat.cepal.org`) — HTTP 500 on the indicator data path.
   World Bank Open Data re-publishes ITU-sourced connectivity series, so the telecom EVs
   are ITU-origin data attributed to their World Bank publication, not to ITU.
6. **`groundTruthClass` calls made in this pass.** World Bank / UIS statistics are
   `official`; the two modelled World Bank series (EG.ELC.ACCS.ZS access to electricity,
   EG.FEC.RNEW.ZS renewable share) are `staff-estimate`. No contested-jurisdiction
   (VEN/CUB/HTI) figures were added.

---

## D4 re-authoring pass (2026-08-24) — defects found while re-building the rejected set

Context: D4 failed the prereg §5.1 R1 arm-A floor (2/9 = 22.2%) and was re-authored into
`evals/h2h/questions/d4-reauthored.json`. Every one of the 30 new expected values was
verified against the **primary publisher's own API** (World Bank Open Data, IMF DataMapper)
on 2026-08-24, then compared with the corpus figure.

7. **No numeric corpus/publisher disagreement in the re-authored set.** All 30 items'
   corpus values match the publisher within half the item's tolerance — `corpusAgrees` is
   `true` on every item and none was dropped for disagreement. The World Bank families were
   checked against `public/data/markets/screener-index.json`; the IMF WEO families against
   the `citation_id`-tagged series in `public/data/parameter-cache/**`.

8. **PREREGISTRATION.md §10.17 misstates the defect it documents.** It reports
   `d4-alloc-mex-061` as "World Bank GDP per capita of `13988.042` with `tolerance: 1.0`,
   under which the professionally normal answer 'about $14,000' scores **wrong**". The item
   as authored carries `tolerance: 139.88042`; `1.0` is its `publishedPrecision`. Under the
   item's real tolerance, "about $14,000" scores **correct**. No item in `seed.json`
   violates the mechanical rule — `questions/load.test.ts` enforces
   `tolerance == max(publishedPrecision, 1% of value)` over the whole set and is green.
   The 12 items where `tolerance` equals `publishedPrecision` are cases where
   `publishedPrecision` simply *dominates* the 1% term because the value is small
   (indices on 0–1, growth and inflation rates), which is the rule working as written
   rather than an authoring error. §10.17's conclusion — re-author the items — stands;
   its worked example does not. Prereg text is human-edited, so this is recorded, not fixed.

9. **`corpusCitationId` year can disagree with `expectedValue.year`.** Rejected item
   `d4-alloc-jam-011` asked for the IMF's **2026** gross-debt projection while citing
   `imf-weo-ggxwdg-ngdp-jam-2025`, a citation record whose own title and `year` field say
   **2025**. The resolver gate (`groundtruth.resolveExpected`) only checks that the id
   exists, so a year mismatch passes silently. Every re-authored item pins the citation
   year to the expected value's year.

10. **`public/data/markets/screener-index.json` carries dangling citation ids.** Its
    `ny_gdp_pcap_cd` rows cite `wb-ny-gdp-pcap-cd-<iso>-2025` (e.g. `…-per-2025`, value
    9684), but no such record exists in `public/data/citations.json` — verified absent for
    PER, BRA and MEX. This is the sharp form of observation 4 above: not merely a stale
    vintage, but a shipped data surface pointing at citation ids that do not resolve.

11. **The scorer's figure extractor constrains which values can be authored at all.**
    `materialFigures` (`server/chat/faithfulness.ts`) matches only
    `\d{1,3}(?:[.,]\d+)?\s*%`, `\d+[.,]\d+` and `\d{4,}`, and then discards a bare
    four-digit token in 1900–2099 as a year. Measured consequences:
    - a bare integer below 1000 with no percent sign is invisible — "620 MW" yields no
      figure, so such an item can never be scored correct however right the answer is;
    - "1987 MW" is discarded as a year;
    - the ES/PT million grouping "5.100.000" reads as `5.100` → 5100, not 5.1 million;
    - "14 mil dólares" / "6,2 mil dólares" yield no usable reading of the intended value;
    - a 0–1 index is fragile in both directions: "0,66" reads as {66, 0.66} (fine) but the
      equally correct "66 sobre 100" yields nothing.
    Three of the five rejected D4 items that scored 0 targeted a 0–1 index (WJP Rule of Law
    2025). This is why the re-authored set uses only percentages and monetary levels
    ≥ 1000 outside the year-shaped range; `questions/merge-d4.test.ts` pins that as rule A2.
