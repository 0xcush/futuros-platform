# Data-ingestion layer

Futuros sources data through one pluggable layer with **three source kinds**, all
sharing the same honesty contract (real citation per item, gaps dropped never
faked, failure-isolated, idempotent).

```
scripts/sources/lib.ts        geo maps, HTTP/CSV/buffer helpers, ALL shared types,
                              mergeDocuments(), makeDocumentAdapter()
scripts/sources/adapters.ts   SeriesAdapter + BulkAdapter objects → ALL_ADAPTERS
scripts/sources/providers.ts  Document Providers (gdelt/exa/rss/gazette) → ALL_PROVIDERS
scripts/sources/feeds.ts      curated RSS/gazette allowlist
scripts/sources/observatory.ts  national observatory + direct NSO/central-bank adapters
scripts/sources/nso/<ISO3>.json curated first-party NSO indicator layer (27 countries)
scripts/sources/official/       HTML/PDF refresh spine (direct fetch; Firecrawl opt-in only)
scripts/sources/SOURCES_CATALOG.md   the source-universe index (v2, ~250 sources) + wiring status

scripts/ingest-multisource.ts runMultisource() — series/bulk → parameter-cache
scripts/ingest-documents.ts   runDocuments()   — documents → documents/ + news/
scripts/bake-signals.ts       runSignals()     — LLM extraction → signals/
scripts/ingest-all.ts         orchestrates all three + freshness ledger
scripts/check-signals.ts      build-time honesty gate for signals
```

Run: `bun run ingest:all` (or `ingest:multisource` / `ingest:documents` / `bake:signals` individually).

## The 1000x system (registry + generic engines)

As of 2026-06-13 the source universe is captured as **machine-readable data**,
not prose. See `DATA_1000X_PLAN.md` (architecture), `DATA_AUDIT_2026-06-13.md`
(current-state baseline), and `state/source-research-2026-06-13/*.md` (the
9-domain, ~350-endpoint probe sweep behind it).

```
scripts/sources/registry/schema.ts    SourceRecord type + validateRegistry()
                                       (the build-time license + honesty gate)
scripts/sources/registry/sources.ts   the seed — verified P0 sources as typed data
                                       (assertRegistryValid runs at module load)
```

The registry is the single source of truth; `SOURCES_CATALOG.md` is its human
view. Each record names the **generic engine** that ingests it, so adding a
source is config, not a new script. Beyond the three original kinds below, the
plan defines five generic engines — `sdmx` (ILOSTAT/IMF/OECD/UNICEF/BIS),
`ckan` (HDX/IDB/Socrata portals), `ocds` (SECOP/DNCP/PNCP procurement),
`event` (GDELT/GDACS/DesInventar/OpenAQ), `entity` (Wikidata/IATI/projects),
`microdata` (DataSUS/INEP/IBGE/SESNSP → real ADM1, retiring the 4,048 synthetic
cells) — plus `meta` (DBnomics as one transport over IMF/UNCTAD/WTO/CEPII/…).

**The license gate is structural:** `validateRegistry()` makes it a build error
to wire a `redistribute:false` source to any value-producing engine — cite-only
data can only ever feed a document `provider` or remain a citation reference.

## The three kinds

1. **`SeriesAdapter`** — numeric time-series from a live JSON API. Returns
   `IndicatorData[]` (`byCountry: Map<iso3, SeriesPoint[]>`); appended to
   `public/data/parameter-cache/<param>__<iso>.json` cells with a deep-link
   citation. Self-validates: drops an indicator with <8-country coverage.
2. **`BulkAdapter`** — same contract, but `run()` downloads + parses a file
   (CSV/XLSX/ZIP) via `fetchBuffer`. Not a distinct type — just a `SeriesAdapter`
   that reads a file (e.g. Transparency CPI's annual XLSX). Lives in `ALL_ADAPTERS`.
3. **`DocumentAdapter` + `Provider`** — newspapers / search / RSS / gazettes. A
   `Provider` answers one `(topic, country, window)` query with normalized
   `DocumentItem`s (**snippet + link only**); `makeDocumentAdapter` fans across
   providers, dedups (URL-normalize then title-Jaccard ≥ 0.82) and tier-ranks.
   Output → `documents/<param>__<iso>.json` (+ a `news/` projection for the
   legacy NewsfeedBlock).

A fourth derived layer, **signals**, is not a source but an LLM extraction over
documents → `signals/<param>__<iso>.json`. HONESTY is enforced by a deterministic
validator + `check-signals` build gate, never trusted to the model: every
`figure` must be a verbatim substring of its source document's snippet and every
`source_url` must be one of the provided documents.

## Design contract (all kinds)

- **Additive** — World Bank indicators are never modified; new ones appended.
- **Idempotent** — re-runs replace only this layer's items (matched by id),
  prune stale citations/signals; no duplicates, no orphans.
- **Honest** — every value/figure carries a real deep-link citation registered in
  `citations.json`; a country with no data is dropped, never imputed.
- **Failure-isolated** — a dead source/provider yields `[]`, never a thrown ingest.

## Add a source (3 small surfaces, every time)

- **Numeric (live JSON):** add one `SeriesAdapter` object in `adapters.ts` (copy
  the WHO/CPI pattern — self-validate `byCountry.size ≥ 8`), add its `SourceKey`
  + Spanish methodology + `inferSourceKey` prefix in `src/lib/source-registry.ts`,
  append to `ALL_ADAPTERS`.
- **Bulk file (xlsx/zip/csv):** same — a `SeriesAdapter` whose `run()` uses
  `fetchBuffer` + `parseCsv`/XLSX. One adapter + one registry entry + `ALL_ADAPTERS`.
- **Newspaper/search/RSS/gazette:** add one `Provider` object in `providers.ts`
  (`{key, tierFor, enabled, fetch}`), add its `SourceKey` + methodology + the
  `doc-<key>-` prefix in `source-registry.ts`, append to `ALL_PROVIDERS`. The
  merge/dedup/rank and the signal extractor pick it up automatically.

## Currently wired

**Series/bulk** (`adapters.ts` → `ALL_ADAPTERS`, ~45 adapters):

- *Multilateral backbone:* World Bank (legacy + expansion + Human Capital),
  WHO, UNESCO UIS, **CEPALSTAT** (CELADE demography), ILOSTAT, UNICEF,
  UN SDG (UNSD), UNODC, UNCTAD, WTO, OECD Revenue LAC, IMF WEO (+ the
  Akamai-gated legacy IMF stub), UNHCR, FAOSTAT, OWID (+ Grapher).
- *Frontier & connectivity:* OpenAlex, GitHub, **PeeringDB**, APNIC,
  Cloudflare Radar, TeleGeography cables, PortWatch.
- *Climate & energy (first-party where it exists):* Climate Watch,
  Climate TRACE, Ember, IRENA, **EIA**, Global Energy Monitor, GDACS,
  USGS earthquakes, OpenAQ.
- *Governance & risk:* V-Dem, WJP, BTI, International IDEA GSoD,
  **Transparency CPI**, Political Terror Scale, Fragile States Index, UCDP,
  OFAC, INFORM, WID.

**National first-party** (`observatory.ts` → `OBSERVATORY_ADAPTERS`, merged
into every `ingest:multisource` run): **PEN** (Costa Rica's Programa Estado de
la Nación: indicator API + DSpace document provider), **IBGE SIS/SIDRA**
(Brazil), a CEPALSTAT observatory slice (incl. fiscal space + external
position), World Bank PIP poverty lines, and direct NSO/central-bank
retrieval: INDEC (ARG), INE (URY/PRY/HND), INE.Stat (CHL), DANE (COL),
SESNSP (MEX), INEC (ECU), INEI + **BCRP** (PER), INE/BCB (BOL). Plus the
**curated NSO layer** (`scripts/sources/nso/<ISO3>.json`, `adapterCuratedNSO`):
~270 hand-verified first-party indicators across 27 country files (energy,
fiscal, digital-sovereignty cells no API serves), every value deep-linked to
its official machine-readable source.

**Documents:** **GDELT** (free), **RSS** (curated feeds), **Exa**
(keyed), **Perplexity** (keyed, dormant until `PERPLEXITY_API_KEY`), the PEN
DSpace repository provider; **gazette** wired-but-dormant
(`FUTUROS_ENABLE_GAZETTE=1`, Querido Diário is Cloudflare-blocked).

The freshness ledger (`public/data/refresh-meta.json`) tracks every wired
source at feed level — ~200 `sources` rows / 884 series as of 2026-09-08; the
file's own `sources` map and `source_ledger_series` stamp carry the live
counts. See `SOURCES_CATALOG.md` for the full source
universe (v2, ~250 sources superseding the v1 ~80-source backlog) with
endpoints, auth, license, and wiring status: each a one-file add under the
contract above.

## License discipline

`SourceMeta.license` gates redistribution. Non-commercial / share-alike sources
(WJP, Ookla, OSM, EM-DAT) are fine for this non-commercial initiative but flagged;
**ACLED / Crunchbase are cite-only — never baked**. All document providers store
snippet + link only, never full article bodies.
