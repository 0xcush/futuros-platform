# Observatory layer — "state of the nation" sources

The national-development **observatory** class: the independent/academic and
official "state of the nation" synthesis institutions of Latin America & the
Caribbean, plus the one regional backbone that harmonizes them (CEPALSTAT). This
layer sits alongside the multilateral backbones (World Bank, ILOSTAT, UIS, WHO,
UN-SDG, OWID) and the NSO/CKAN tier already in `scripts/sources/`.

**Why it exists.** The archetype is Costa Rica's **Programa Estado de la Nación
(PEN)** — a CONARE (public-university) research program publishing an annual
sustainable-human-development report since 1994, with a public indicator API and
a DSpace repository of every chapter. Nothing of this *class* was in the registry
before 2026-06-13. A *true* PEN analog (independent, academic, annual,
multi-sector, with its own indicator system) is **rare** in the region — so this
catalog records the honest landscape: who has reusable data, who is
document-only, and who has no analog at all.

Code: `scripts/sources/observatory.ts` · scoped ingest:
`scripts/ingest-observatory.ts` (numeric) + `scripts/ingest-observatory-docs.ts`
(PEN report chapters). Both are wired into the continuous `ingest-multisource` /
`ingest-documents` cycle, so the daemon maintains the data.

---

## Wired (live, deep-linked, barrier-green)

| Source | Geo | Surface | What | Deep-link |
|---|---|---|---|---|
| **PEN — Estado de la Nación** | CRI | indicator API | 36 CR-national indicators across all 10 parameters (INEC / MEP / Poder Judicial / Organismo Judicial provenance) | `…/api/datos_indicadores?indicators=[<id>]` per indicator |
| **PEN — DSpace repository** | CRI | documents | report chapters as cited cards on CR parameter pages | persistent Handle `hdl.handle.net/20.500.12337/*` |
| **IBGE — Síntese de Indicadores Sociais** | BRA | SIDRA API | Gini of household income (national) | `sidra.ibge.gov.br/tabela/7435` |
| **CEPALSTAT (ECLAC)** | 25 países | data API | **14 cross-pillar indicators** (below) | `…/indicator/{id}/data?…&members={area_id}` per country |
| **World Bank PIP** | 24 países | data API | poverty headcount at \$2.15 / \$6.85 international lines (incl. full Caribbean) | `pip.worldbank.org/country-profiles/{ISO3}` |
| **INDEC — Series de Tiempo** | ARG | data API | 6 national indicators (real GDP, EMAE, unemployment, poverty, Gini, investment) | `apis.datos.gob.ar/series/api/series/?ids=<id>` |
| **INE/MIDES — Observatorio Social** | URY | CKAN | 5 national indicators (unemployment, Gini, inflation, life expectancy, GDP pc; vintage ~2017–18) | `catalogodatos.gub.uy/dataset/{pkg}/resource/{rid}` |
| **INE.Stat** | CHL | SDMX-XML | unemployment + informal employment (national-total) | `stat.ine.cl/Index.aspx?DataSetCode={flow}` |

**National NSO sources assessed but NOT wired** (no clean national data path):
🇲🇽 **INEGI** — the dev token is scoped to BISE (census demographics, redundant
with CEPAL); economic BIE was migrated 2025-11 (legacy keys dead, catalog
unauthorized). 🇨🇴 **DANE/datos.gov.co** — Socrata search returns tangential
datasets; headline indicators are departmental or PDF-only, not uniform national
series. 🇪🇨 **Ecuador** — datosabiertos.gob.ec + BCE both dead; INEC is
WordPress + in-page xlsx. All three remain covered regionally (CEPALSTAT / WB /
PIP / IMF / OWID).

**CEPALSTAT indicators wired** (id → parameter): poverty `3328`, Gini `3289`,
GDP per capita `2206`, unemployment `127`, internet users `4020`, households w/
internet `1877`, renewable energy `3883`, maternal mortality `3750`, homicide
rate `3986`, women in parliament `3835`, CO₂ per capita `5649`, safely-managed
water `3845`, sanitation `3848`, electricity access `3881`. Coverage 16–25
countries each; ES-native; every record carries `iso3`.

> CEPALSTAT is the **friction-free regional path**: one API, every country,
> `iso3` on each record. The demographic CEPAL adapter (`adapters.ts`) already
> covers population/fertility/mortality/migration/dependency/femicide/q5q1/social
> expenditure — this layer adds the cross-pillar social/economic/environmental
> slice without overlap.

---

## Registered (catalogued in `OBSERVATORY_SOURCES`, adapter is next work)

A true national analog with **reusable indicator data** is rare; most peers are
bulk-download, HTML-scrape, or document-only. Registered honestly with their
real access tier:

| Country | Institution | Type | Indicator access | Next-wiring path |
|---|---|---|---|---|
| 🇲🇽 MEX | **CONEVAL** (multidim. poverty; absorbed by INEGI 2025-07) | official observatory | bulk Excel/ZIP + municipal ArcGIS | XLSX adapter |
| 🇻🇪 VEN | **ENCOVI** (UCAB-IIES) | indep. academic survey | dashboard + PDF, no microdata | curated cited signals from INSO-ENCOVI |
| 🇧🇴 BOL | **UDAPE — Dossier de Estadísticas** | gov synthesis (since 1990) | HTML tables (per-sub-table deep-link) | HTML-table scrape adapter |
| 🇯🇲 JAM | **PIOJ — Economic & Social Survey** | gov synthesis (the Caribbean standout) | annual publication, document-level | document provider |
| 🇨🇴 COL | **Red de Ciudades Cómo Vamos** | indep. city-observatory network | `ciudatos.com` + perception survey | subnational open-data adapter |
| 🇺🇾 URY | **INEEd — Estado de la Educación** | indep. (education-only) | Mirador dashboard + PDF | Mirador adapter + document provider |

Full per-source metadata (URLs, license, notes) lives in the typed
`OBSERVATORY_SOURCES` array in `observatory.ts`.

---

## The honest regional landscape (no analog / document-only)

From a 27-country sweep (verified 2026-06): a real PEN-style analog exists cleanly
in **almost no country but Costa Rica**. The defensible substitutes by archetype:

- **De-facto stats where official stats collapsed:** 🇻🇪 ENCOVI, 🇦🇷 UCA/ODSA *Barómetro de la Deuda Social*.
- **Official multidimensional-poverty bodies:** 🇲🇽 CONEVAL→INEGI, 🇨🇴 DANE-IPM, 🇨🇱 MIDESO (Observatorio Social / CASEN).
- **Government annual synthesis:** 🇧🇴 UDAPE, 🇯🇲 PIOJ-ESSJ, 🇧🇷 IBGE-SIS, 🇨🇺 ONEI *Anuario*.
- **"Cómo Vamos" city-observatory network:** 🇨🇴 mature (20 programs), 🇵🇪 Lima, 🇪🇨 Quito, 🇲🇽 México ¿Cómo Vamos?.
- **Sector-specific PEN-style:** 🇺🇾 INEEd (education); PEN's own siblings (Educación, Justicia, Región, CTI).
- **Think-tank stand-ins:** 🇭🇳 FOSDEH, 🇸🇻 FUSADES, 🇬🇹 ASIES/CIEN.
- **Central-bank annual report = the honest stand-in** for the English/Dutch
  Caribbean (🇧🇸 🇧🇧 🇬🇾 🇸🇷 🇹🇹 🇭🇹) — no independent synthesis exists.
- **Suppressed / defunct:** 🇳🇮 FUNIDES (legal personality cancelled 2022); 🇻🇪 INE & UNDP-INDH discontinued.

For the full Caribbean + cross-country comparability, **CEPALSTAT + World Bank
(WDI/PIP) + the thematic SDMX set** remain the deep-linkable backbone; reserve
national-observatory ingestion for the depth those miss.

---

## How to extend

**Add CEPALSTAT indicators** (friction-free — no registry edit needed): append a
`CepalDef` to `CEPAL_INDICATORS` in `observatory.ts` (`id`, `prefix`, ES/EN
labels, `unit`, `dir`, `pillars`). The engine decodes the year member, collapses
sex/geography/report-type axes to their aggregate member, and relaxes any
constraint that matches no rows. Validate coverage + value ranges before
committing; drop city/municipal-keyed indicators (no country dimension).

**Wire a national observatory:** add an `Adapter` (numeric) and/or a `Provider`
(documents) to `observatory.ts`, then a `SourceMeta` entry + `inferSourceKey`
prefix in `src/lib/source-registry.ts` with a `url_template` that deep-links to
the specific record. Run the scoped ingest, then `check-source-links` — it
**fails the build** if any citation sits on a generic landing instead of a
specific record.

**Honesty contract:** every value carries a real deep-link; a country/indicator
with no data is dropped, never faked; a dead endpoint yields `[]`, never a throw;
cite-only / dashboard-only sources are marked as such, never baked as numeric
series.
