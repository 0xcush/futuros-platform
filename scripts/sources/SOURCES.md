# National statistical sources — ingestion map (25 Futuros countries)

Provenance map for the demographic / vital-statistics layer, modeled on Costa
Rica's INEC (`inec.cr/estadisticas-fuentes/estadisticas-demograficas`:
population estimates & projections, births, deaths, migration). Compiled from a
verified deep-research pass (2026-06-13); endpoint claims were adversarially
verified (3-vote) before being recorded here.

## Decision: CEPALSTAT (CELADE) is the universal demographic ingestion path

No single NSO API covers the region, and the obvious alternatives are gated:

| Candidate | Status (verified 2026-06-13) | Verdict |
|---|---|---|
| UN WPP Data Portal API | `…/dataportalapi/api/v1/data/…` returns **401** — now requires a self-service JWT | ❌ needs token |
| Per-NSO APIs | Only INEGI (MX), IBGE (BR), INDEC/datos.gob.ar (AR), BCRP (PE) expose documented APIs; the rest are file/HTML-only, several bot-gated (e.g. `inec.cr` 403s non-browser agents) | ⚠️ partial, heterogeneous |
| **CEPALSTAT public REST API** | **no auth, `iso3` on every row, covers all 25 + all 6 priority countries, demographic thematic tree** | ✅ **chosen** |

CEPALSTAT republishes CELADE estimates/projections — the same census + vital-
statistics base the NSOs publish nationally — under one uniform JSON shape.

### CEPALSTAT API (the adapter, `adapterCEPALSTAT` in `adapters.ts`)

- Base: `https://api-cepalstat.cepal.org/cepalstat/api/v1`
- OpenAPI spec: `https://api-cepalstat.cepal.org/apispec_1.json` (9 GET endpoints)
- Dimensions: `…/indicator/{id}/dimensions?lang=es` → year-id map + sex/age dims
- Data: `…/indicator/{id}/data?lang=es&format=json` → rows `{value, iso3, dim_*}`
- **Gotcha:** `format=csv` on `/data` returns literal `null`; use `/records` for CSV. The adapter uses JSON, so unaffected.
- Deep-link (citations): `https://statistics.cepal.org/portal/cepalstat/dashboard.html?indicator_id={id}&lang=es`

Indicators ingested (all 25 countries, 1990→current, projections trimmed):

| `indicator_id` | Series | Unit | Pillar |
|---|---|---|---|
| 4788 | Población total (mitad de año) | miles hab. | cohesion-social-inclusion |
| 4795 | Crecimiento anual de la población | /1.000 | cohesion-social-inclusion |
| 4786 | Tasa global de fecundidad | hijos/mujer | salud |
| 4787 | Tasa bruta de natalidad | /1.000 | salud |
| 4785 | Tasa bruta de mortalidad | /1.000 | salud |
| 4794 | Tasa de migración neta | /1.000 | cohesion-social-inclusion |
| 4792 | Relación de dependencia demográfica | % | trabajo-economia |

Other verified regional paths (not yet wired):
- **Redatam** (CELADE census/vital microdata): `redatam.org/redbin/RpWebEngine.exe/Portal` — interactive HTML processor, **not** a JSON/CSV API. Discovery/microdata only.
- **CEPALSTAT `/records`**: CSV with human-readable dimension labels + `iso3` column — alternative to `/data` if labels are wanted.

## Per-country NSO directory

`API`: documented machine-readable API · `files`: bulk CSV/XLSX download ·
`HTML`: tables only · ⚠ = anti-bot / unstable. **Demographic data for every
country is ingested via CEPALSTAT today**; this column records the *sovereign*
source for direct ingestion or narrative citation.

| ISO3 | NSO | Root (verified live) | Access | Registry key |
|---|---|---|---|---|
| ARG | INDEC | indec.gob.ar · `apis.datos.gob.ar/series/api` | API (datos.gob.ar series) | INDEC |
| BLZ | SIB — Statistical Institute of Belize | sib.org.bz | files/HTML | INE |
| BOL | INE Bolivia | ine.gob.bo | files/HTML | INE |
| BRA | IBGE | ibge.gov.br · `servicodados.ibge.gov.br/api/v3` (SIDRA) | API ⚠ (slow/timeouts) | IBGE |
| CHL | INE Chile | ine.gob.cl | files/HTML | INE |
| COL | DANE | dane.gov.co · `datos.gov.co` (Socrata) | API (Socrata open-data) | DANE |
| CRI | INEC Costa Rica | inec.cr | files ⚠ (403 non-browser) | INE → (MEP/MICITT for edu/CTI) |
| CUB | **ONEI** | **onei.gob.cu** (was `one.cu` ✝) | files/HTML | **ONEI** ✦ |
| DOM | ONE | one.gob.do | files/HTML | INE |
| ECU | INEC Ecuador | ecuadorencifras.gob.ec | files/HTML | INE |
| GTM | INE Guatemala | ine.gob.gt | files/HTML | INE |
| GUY | **Bureau of Statistics** | **statisticsguyana.gov.gy** | files/HTML | **BOS_GY** ✦ |
| HND | INE Honduras | ine.gob.hn | files/HTML | INE |
| HTI | **IHSI** | **ihsi.gouv.ht** (was `ihsi.ht` ✝) | files | **IHSI** ✦ |
| JAM | **STATIN** | **statinja.gov.jm** | files/HTML | **STATIN** ✦ |
| MEX | INEGI | inegi.org.mx · `inegi.org.mx/app/api/indicadores/…` | API (token; pop=`1002000001`) | INEGI |
| NIC | INIDE | inide.gob.ni | files/HTML | INE |
| PAN | INEC Panamá (Contraloría) | inec.gob.pa | files/HTML | INE |
| PER | INEI | inei.gob.pe · BCRP `estadisticas.bcrp.gob.pe/…/api` | API (BCRP series) | INEI |
| PRY | INE Paraguay | ine.gov.py | files/HTML | INE |
| SLV | ONEC (BCR) | onec.bcr.gob.sv | files/HTML | INE |
| SUR | **ABS/GBS** | **statistics-suriname.org** ⚠ (redirect-unstable) | files ⚠ | **GBS_SR** ✦ |
| TTO | **CSO** | **cso.gov.tt** | files/HTML | **CSO_TT** ✦ |
| URY | INE Uruguay | ine.gub.uy | files/HTML | INE |
| VEN | INE Venezuela | ine.gob.ve | HTML ⚠ (irregular) | INE |

✦ = registry entry added this pass · ✝ = UNSD-listed URL is **dead**, corrected here

## Other official structured sources (beyond NSOs)

Documented APIs worth wiring next (verified reachable):
- **BCRP — Perú** `https://estadisticas.bcrp.gob.pe/estadisticas/series/api/{code}/json/{from}/{to}` — monetary/price series, JSON, no key.
- **Banco Central do Brasil** `https://dadosabertos.bcb.gov.br` + SGS `…/sgspub` — financial series.
- **Banxico SIE — México** `https://www.banxico.org.mx/SieAPIRest` — token required.
- **datos.gob.ar series — Argentina** `https://apis.datos.gob.ar/series/api/series/?ids={id}` — JSON, no key.
- **datos.gov.co — Colombia** Socrata SODA API over DANE/civil-registry datasets.

Already in the registry as primary national sources (sector-specific): BANXICO,
BCRA, BCV, BCB, MINEDUC, MEP, MICITT, MINDEF, MININT, INMLCF, SESNSP, JNE, CRE,
SENER, COCHILCO, ITAIPU, ANDE, YLB.

## Licensing posture

Most NSO portals declare **no explicit open license** → registry `license:
"cite-only"` for the 6 priority entries. CEPALSTAT data is cited with full
provenance (agency, indicator, year, retrieval date) and deep-linked to the
source record, satisfying attribution. WB/OWID/UN-agency layers carry their own
open/CC-BY terms (already tagged).
