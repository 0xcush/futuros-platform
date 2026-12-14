# Futuros data-source catalog — v2 (2026-06-13)

The universe of programmatically-callable data sources for the 26 LATAM/Caribbean
geos across the 10 pillars. **v2 supersedes the v1 ~80-source backlog**: built
from a 9-agent probe sweep (~350 endpoints curl/WebFetch-verified live on
2026-06-12/13). Full per-source detail (endpoints, volumes, licenses, gotchas)
lives in `state/source-research-2026-06-13/*.md` — this file is the index,
status board, and wiring queue.

| Research file | Domain |
|---|---|
| `un-multilateral.md` | UN system & multilateral statistical APIs |
| `ifi-procurement-aid.md` | IFIs, OCDS procurement, aid flows, China finance |
| `national-sources.md` | NSO/central-bank/portal/electoral, all 25 countries |
| `ai-frontier-tech.md` | AI, science, OSS, connectivity, patents, startups |
| `climate-energy-geo.md` | Climate, energy, disasters, geospatial, agriculture |
| `governance-security.md` | Democracy, justice, crime, opinion, migration, gender |
| `economy-trade-labor.md` | Trade, labor, inequality, prices, finance, logistics |
| `news-docs-realtime.md` | GDELT stack, news, gazettes, legislative, Wikidata, archives |
| `health-education-social.md` | Health/education deep verticals + national microdata |

**Status legend:** ✅ wired · 🎯 P0 (wire next — verified open) · 🟡 P1 (high
value, minor friction) · ⚪ P2 (specialist/heavy/stale) · 📌 cite-only (license
prohibits ingestion) · 🔒 blocked (WAF/auth issue with documented workaround).

**Sizing headline:** total addressable open volume for our 26 geos ≈
**0.5–1B observations** (vs ~45k baked today). Top blocks: procurement OCDS
~50M+, Comtrade HS6 150M+ (cap at HS2/BACI), ILOSTAT 60–90M, FAOSTAT 20–30M,
DataSUS ~40M, CEPALSTAT ~10M, GDELT GKG ~50–100k docs/day.

---

## Wired (live) — 29

Two generic engines built 2026-06-13 — `makeSdmxAdapter` (CSV) and
`makeDbnomicsAdapter` (`meta`) in `scripts/sources/lib.ts` — now drive 6 new/expanded
institutions by config. Probe specs that fed them: `state/source-research-2026-06-13/`
and the `source-probe-sweep` workflow.

### Numeric series → parameter-cache
| Source | Key | Status note |
|---|---|---|
| **ILOSTAT (SDMX)** | **ILOSTAT** | **wired — 8 flows: informality, unemployment, NEET, labour participation (+female), labour-income share, working poverty, social-protection coverage; up to 25 geos.** |
| **UNICEF (SDMX)** | **UNICEF** | **wired — 7 flows: DTP3 + MCV1 immunization, skilled-birth, basic-water, open-defecation, antenatal-care-4, early-breastfeeding; up to 25 geos.** |
| **OECD Rev. Stats LAC (SDMX)** | **OECD** | **wired — tax structure (income/SSC/goods&services %GDP), 23 geos; `format=csvfile`, concurrency:1 (OECD throttles). R&D MSTI excluded (only 5 LAC geos).** |
| **IMF WEO (DBnomics)** | **IMF** | **wired — `makeDbnomicsAdapter`; GDP growth/per-capita/current-account, 24 geos, to 2030 projections. Replaces Akamai-blocked DataMapper.** |
| **UNCTAD (DBnomics)** | **UNCTAD** | **wired — container-port throughput + inward FDI stock %GDP, 24 geos (name-slug country dim; annual frozen at 2019).** |
| **WTO (DBnomics)** | **WTO** | **wired — merchandise + commercial-services exports AND imports (4 indicators), 24–25 geos, current to 2025 (M49 country codes).** |
| World Bank (legacy pipeline) | WB | expand 39 → ~800 indicators (W1) |
| WHO GHO | WHO | expand 3 → curated slice of 3,059 indicators (verified count) |
| UNESCO UIS | UIS | expand 2 → curated slice of 5,063 (new public API, no key) |
| OpenAlex | OPENALEX | expand 1 metric → group_bys over 7.24M LAC works (verified) |
| GitHub Innovation Graph | GITHUB | ingest all 7 datasets + collaboration edges, not 2 |
| Climate Watch (WRI) | CW | fine as-is |
| Our World in Data | OWID | fine as-is |
| UNHCR | UNHCR | fine as-is |
| UN SDG | UNSD | expand → 713 series (release-tagged vintage) |
| IMF DataMapper | IMF | ❌ dead via Akamai → **replace with api.imf.org SDMX (221 flows, keyless, verified)** |
| PeeringDB | PEERINGDB | add `fac` + `net` objects; mark no-IXP countries `true-zero` |
| Transparency CPI | TI_CPI | fine as-is |
| **UCDP GED 26.1** | **UCDP** | **wired 2026-07-01 — organized-violence deaths + events/yr, 25 geos 0-filled 2000–2025 (keyless zip; CC BY 4.0). WorldMonitor-inspired.** |
| **GDACS** | **GDACS** | **wired 2026-07-01 — significant + high-alert disaster events/yr, 25 geos 2010–2025 (keyless GeoJSON, per-year paging). WorldMonitor-inspired.** |
| **FAOSTAT** | **FAO** | **wired 2026-07-01 — prevalence of undernourishment + food production index, 25 geos (keyless bulk zips; CC BY-NC-SA). WorldMonitor-inspired.** |
| **EIA (International)** | **EIA** | **wired 2026-07-01 — electricity net generation + renewable share, 25 geos (keyless bulk INTL.zip NDJSON; US-gov public domain). WorldMonitor-inspired.** |

### Alta frecuencia (HF), registrados 2026-09-30, no publicados
| Source | Key | Status note |
|---|---|---|
| Banxico SIE remesas + SPEI | BANXICO_SIE | wired — MEX, JSON del widget SIE; remesas mensuales y SPEI diario. No publicado. |
| Banxico SIE CSV | BANXICO_SIE_CSV | wired — MEX, FIX, tasa objetivo, TIIE 28 y reservas. Complementa BANXICO_SIE. No publicado. |
| CAMMESA demanda (SSPM 367.3) | CAMMESA_DEMAND | wired — ARG, demanda mensual MEM vía datos.gob.ar. No publicado. |
| WFP precios de mercado (HDX) | WFP_PRICES | wired — 16 geos con paquete; mediana por producto, sin índice nacional. No publicado. |
| ChileCompra órdenes de compra | CHILECOMPRA_OC | wired — CHL, agregados mensuales del ZIP keyless. No publicado. |
| Ember mezcla mensual | EMBER_MONTHLY_MIX | wired — 12 geos; acciones y demanda. La generación total sigue en EMBER_MONTHLY. No publicado. |
| OpenAQ archivo S3 | OPENAQ_ARCHIVE | wired — promedio diario país de PM2.5/PM10. El registro OPENAQ (API v3) sigue en ready hasta tener clave. No publicado. |
| ONS carga SIN | ONS_LOAD | wired — BRA, carga y mezcla horaria del SIN (días y meses completos). No publicado. |
| ONS embalses EAR/ENA | ONS_RESERVOIRS | wired — BRA, energía almacenada e afluente por subsistema + SIN. No publicado. |
| Mercado Público CL | MERCADO_PUBLICO_CL | wired — CHL, conteos diarios por estado (API ticket). Complementa CHILECOMPRA_OC. No publicado. |
| PAHO dengue semanal | PAHO_DENGUE | wired — YTD por país al cierre de la semana epidemiológica. No publicado. |
| Remesas CA mensuales | CA_REMITTANCES | wired — GTM/SLV/HND/DOM vía bancos centrales. Complementa BANXICO_SIE (MEX). No publicado. |
| Sentinel-5P CO | SENTINEL5P_CO | wired — columna CO media por país (AWS meeo-s5p). No publicado. |
| Sentinel-5P NO2 | SENTINEL5P_NO2 | wired — columna NO2 troposférica media por país. No publicado. |
| Anatel BLF/SMP por UF | ANATEL | wired — BRA, 27 UF series + densidad BLF por 100 hogares. |
| BCB Pix por UF | BCB_PIX | wired — BRA, tx Pix por pagador PF/mes, 27 UF. |
| Chile SII empresas | SII_CHL | wired — CHL, 16 regiones, empresas y participación femenina. |
| Conab granos por UF | CONAB | wired — BRA, rendimiento/producción/área, 27 UF. |
| INEGI DENUE establecimientos | DENUE | wired — MEX, 32 entidades, share info+servicios profesionales. |
| CNJ Justiça em Números | CNJ_JUSTICA_NUMEROS | wired — BRA, 27 TJ, congestión IAD casos/magistrados. Complementa CNJ_DATAJUD. |
| INEGI ENOE microdatos (TIL1) | INEGI_ENOE_MICRODATOS | wired — MEX, 32 entidades, tasa informalidad laboral TIL1. Preferido sobre ENOE BIE. |
| IMSS asegurados por entidad | IMSS | wired — MEX, 32 entidades, puestos/asegurados/SBC/eventual; celdas `*__MEX__<slug>__<id>.json`. |
| PNCP Pregão por UF | PNCP_BRA | wired — BRA, 27 UF conteos anuales Pregão Eletrônico. |
| MapBiomas LULC por ADM1 | MAPBIOMAS | wired — BRA/ARG/CHL native vegetation share ADM1 series. |
| INPE PRODES por UF | INPE_PRODES | wired — BRA Amazonia Legal + Cerrado tasas anuales por UF. |
| OSM amenities (Geofabrik) | OSM_GEOFABRIK | wired — 22 geos, hospital/clinic/school/bank per 100k (country series). |

### Documents → documents/ + news/ + signals/
| Provider | Key | Status note |
|---|---|---|
| GDELT 2.0 DOC | gdelt | keep as query layer; bulk moves to GKG/Events firehose (P0 below) |
| RSS curado | rss | fine; grow feeds.ts with presidency/gazette/fact-check feeds below |
| Exa | exa | fine (keyed) |
| Querido Diário | gazette | 🔒 CF blocks the API itself (verified) — needs server/residential IP or OKBR partnership |

---

## 🎯 P0 wiring queue (~70 sources, all probe-verified)

Grouped by the generic adapter engine that unlocks them (see `DATA_1000X_PLAN.md` §3).

### SdmxAdapter (one engine, ~8 institutions)
- **ILOSTAT** — 1,207 dataflows / 1,951 indicators verified; LAC ≈ 60–90M obs; CC BY 4.0. Informality flows (`DF_EMP_NIFL_*`) are the flagship. Bulk paths 404 — SDMX is canonical.
- **IMF SDMX (api.imf.org)** — 221 flows verified keyless; legacy host DNS-dead. CPI/ER/EER/FAS/GFS/WEO + bonus `WPCPER` crypto parallel FX rates.
- **OECD SDMX** — 1,521 flows verified; CRS activity-level aid (~1M LAC rows, purpose→pillar 1:1) + `DSD_REV_LAC@DF_REV{ISO3}` tax flows.
- **UNICEF Data Warehouse** — 73 flows; rows carry DATA_SOURCE + SOURCE_LINK (citation-grade).
- **BIS** — policy rates verified live (`/api/v2/structure/` path; plain path 501s).
- **UNdata** — `DF_UNDATA_ENERGY` full energy balances ≈ 1–1.5M LAC obs (compute-sovereignty load-bearing).
- **UNCTADstat bulk** — 7z CSVs work **with browser UA only** (403 default curl); or via DBnomics.
- **INE Chile .Stat** — SDMX-JSON, ADM1 (16 regiones) native.

### DBnomics (meta-transport, P0 adoption)
93 providers verified incl. IMF/WB/ILO/UNCTAD/WTO/BIS/CEPII/FAO/OECD; no auth, no
rate-limit drama; **every series has a stable db.nomics.world URL** for
citations. Default transport for IMF/UNCTAD/WTO/CEPII; direct-source fallbacks
for freshness-critical series.

### CkanAdapter (one engine, ~10 portals)
- **IDB** — 1,386 datasets; idb-projects CSV = 29,294 rows verified.
- **OCHA HDX** — 3,628 datasets tagged to our 25 country groups (verified count); also the open mirror for WFP prices, R4V (10 packages), IOM DTM.
- **datos.gov.co (Socrata/SODA)** — 8,426 datasets verified; crime/health/education municipal.
- **dados.gov.br** (free key) · **datos.gob.mx legacy CKAN** (1,652 — new UI has NO API) · **datos.gob.ar** (1,235 + Series de Tiempo API 25k series) · **datos.gob.cl** (3,114) · **catalogodatos.gub.uy** (2,681) · **datos.gob.do** (1,057) · **datosabiertos.gob.ec** (1,575).

### OcdsAdapter (procurement — the volume king, ~50M+ rows)
- **OCP Data Registry** (data.open-contracting.org) — normalized JSONL for ~15+ LAC publishers; **build the pipeline against this**, add live APIs for freshness.
- **SECOP II (COL)** — 12–20M rows, fresh (verified 2026-06-08); app-token + `$where` paging.
- **DNCP (PRY)** — verified OCDS; ~1.5–2M releases; reference publisher.
- **PNCP (BRA)** (wired): Pregão Eletrônico process counts per UF × complete calendar year; bake `scripts/sources/adm1/bake-pncp-bra.ts`.
- 🟡 Mercado Público (CHL, ticket), SERCOP (ECU, via registry), ComprasMX (MEX — CompraNet is DNS-dead), ARCE (URY, 24yr depth), DGCP (DOM).

### EventAdapter (events/NRT)
- **GDELT GKG 2.1 + Events 2.0 firehose** — 15-min batches, no auth; LAC ≈ 50–100k docs/day + 20–40k events/day; themes/tone/protest counts per country×pillar. The single biggest upgrade available.
- **GDACS** (verified live JSON) · **ReliefWeb v2** (v1 is 410-dead; appname now needs approval — register) · **USGS quakes** (2,234 M4+ LAC events 2025 measured) · **NASA FIRMS** (free key) · **OpenAQ v3** (free key; v2 deprecated) · **DesInventar** (per-country full-DB ZIPs verified — 500k+ municipality-level disaster records, LAC-native) · **IBTrACS** hurricanes.

### EntityAdapter (structured entities)
- **Wikidata SPARQL + EntityData** — CC0; 4,779 ARG politicians measured → ~50k+ LAC politicians; canonical entity registry linking GDELT mentions ↔ personas/stakeholders.
- **WB Projects** (ARG=380 measured) · **WB Finances One** (old Socrata retired) · **WB BOOST** (line-item budgets, 5–20M rows) · **WB IDS** (577 debt indicators × creditor) · **IATI** (~127k LAC activities measured; rare CUB coverage) · **BU China-LAC loans** (~150 rows, geopolitically load-bearing) · **GCF projects API** (verified, streams full dump) · **Digital Policy Alert** (CC BY 4.0! free key; tech-regulation events for 6 LAC jurisdictions) · **STIP Compass CSV** (36.8MB verified — all LAC AI strategies; powers OECD.AI) · **OpenSanctions** (bulk verified; NC license — screening only) · **Constitute** (verified JSON API; article-level ES deep-links).

### MicrodataAdapter (kills the 4,048 synthetic ADM1 cells)
- **IBGE SIDRA/agregados** — ADM1+ADM2 native (verified: São Paulo município pop returned).
- **DataSUS** — SIM/SINASC/SIH microdata FTP verified; **~40M mortality rows**; `.dbc` decode (pysus).
- **INEP** — Censo Escolar (180k schools), ENEM ~4M/yr; school-level.
- **TSE** — 168 datasets; ballot-box-level results, all elections.
- **INEGI** (token) + **SESNSP** (municipal monthly crime, ~1.6M rows, fully redistributable) + **CONEVAL** (municipal poverty).
- **DANE** (NADA API verified) + **ICFES Saber 11** (wired): department mean punt_global, calendar-A 2014-2022 via datos.gov.co aggregates; bake `scripts/sources/adm1/bake-icfes.ts` → `parameter-cache-adm1-series-icfes/`.
- **INE Chile** + **MINEDUC/SIMCE** (school-level) + **DEIS** (403 WAF — UA spoof).
- **BCRP Peru** (~14k series incl. regional + EMBI backdoor) · **INEI** (geo-blocked — LATAM egress).
- **UDAPE Bolivia** (dossier ADM1 Excel) · national microdata per `national-sources.md`.

### Series/BulkAdapter (one-file adds, alphabetical)
**CEPALSTAT** (1,718 indicators verified, ES-native, per-row provenance — politically the right lead source) · **CELADE** (ADM1 projections) · **PAHO Core Indicators** (no API — CSV scrape w/ retries) · **WHO TB CSV** (3MB verified) · **WHO WIISE** immunization OData · **DHS indicator API** (TotalPages 2148 verified; equity disaggregation by wealth quintile) · **UN WPP** (single-age bulk 68MB verified; WPP2026 swap mid-2026) · **PIP poverty** (verified open API) · **WID** (fresh 2026-04-29; per-country zips) · **SEDLAC** (Excel) · **FAO FPMA food prices** (588 LAC series verified) · **Pink Sheet** (URL rotates — scrape landing) · **Findex via WDI** · **Comtrade** (keyless preview verified; HS2 + BACI for depth) · **BACI CEPII** (197.5MB verified; fixes VEN/HTI gaps) · **V-Dem v16** (zips verified — **bump from v15**) · **IDEA GSoD v9 CSV** (verified) · **BTI 2026 XLSX** (verified) · **WJP** (historical XLSX verified; root 403s but file serves) · **RSF per-year CSVs** (2013–2026 verified, ES labels) · **PTS CSV** (verified) · **UCDP GED 26.1** (zip verified; API now needs free token) · **UNODC** (portal moved to data.unodc.org — remap) · **CEPALSTAT femicide + OIG** (indicator 2780 verified) · **FBSP Anuário** (BRA security canon) · **World Prison Brief** (scrape, pre-trial detention) · **Latinobarómetro + LAPOP** (aggregates only — start registrations now) · **R4V via HDX** · **FAOSTAT bulk** (170.4M rows in manifest; REST is 401-gated) · **Ember GCS CSV** · **IRENA PxWeb** · **Global Energy Monitor** (asset-level, ADM1) · **WB CCKP** (verified — pre-aggregated climate obs+projections per country AND ADM1; biggest effort-saver) · **Climate TRACE** (verified keyless; independent emissions, sovereignty framing) · **ND-GAIN** · **GFW** (ADM1/ADM2 zonal built-in) · **Aqueduct** (province rankings) · **INPE TerraBrasilis WFS** (old REST 404 — WFS verified) · **CHIRPS** · **geoBoundaries** (CC BY — THE ADM1 join key) · **NASA POWER** · **Epoch AI CSVs** (verified; "0 LAC frontier models" narrative) · **Ookla S3 parquet** (NC; sub-national broadband all 26) · **ITU via WB Data360** (no direct API) · **Cloudflare Radar / OONI / IODA** (outage triangulation; OONI VE = 42.8M measurements) · **LACNIC delegated** (96,192 records verified) + **APNIC IPv6** · **TeleGeography cable GeoJSON** (728KB verified) · **WIPO** · **UN eGov** · **StatCounter CSV** (verified) · **SciELO ArticleMeta** (556k BRA articles verified) · **Redalyc OAI** (verified) · **UN Tourism** · **OLADE sieLAC** (scrape; all 26 incl. CUB).

### Provider/documents (news & docs layer)
- **Wayback SPN/CDX** — all three endpoints verified. **Wire into the citation pipeline BEFORE scaling ingestion** (archive every cited URL → immortal deep-links).
- **Google News RSS** (per-geo, no auth, verified) — 26×10 matrix · **Media Cloud** (free key; per-country LAC collections) · **INLABS DOU** (BRA gazette bulk XML) · **SIDOF DOF** (MEX — undocumented JSON verified) · gazette scrapers CHL/COL/PER/ARG · presidency feeds (Planalto RSS verified; rest scrape) · **Câmara+Senado BRA APIs** (verified live bills) · **Ley Chile** (`opt=61` XML verified) · **CNJ DataJud** (public key verified) · **CEPAL OAI-PMH** (verified; ~40k docs; same harvester for CAF Scioteca) · NEP-LAM weekly · fact-check RSS ×4 verified + Google FactCheck API · Corte Constitucional COL + CorteIDH · Google Trends trending RSS (verified, no auth) · Telegram public channels (VEN/CUB/NIC gap-filler).

---

## 📌 Cite-only (license prohibits baking — registry-enforced)
ACLED · GTD · Crunchbase/Dealroom/SimilarWeb/data.ai · EIU · Gallup · InSight
Crime · Igarapé (no bulk) · ITC Trade Map · WageIndicator · Numbeo · GSMA ·
Chainalysis · CEMLA · fDi Markets · LIS · MPI · OCCRP Aleph · Trading Economics
· Tortoise · X/Twitter · Lattes (no scrape).
**Aggregates-only (microdata restricted):** Latinobarómetro, LAPOP, WVS, DHS/MICS
microdata, IPUMS, IHME GBD.
**NC/share-alike (OK for us, flag):** WJP, Ookla, OSM (ODbL), EM-DAT, WHO
(CC BY-NC-SA), FAOSTAT (NC-SA), ITU, Constitute (NC), OpenSanctions (NC), HRMI
(NC), Cloudflare Radar (NC), ISOC Pulse (NC-SA), SCImago (NC).

## 🔧 Broken/migrated endpoints (fix existing + planned configs)
| Was | Now |
|---|---|
| IMF `dataservices.imf.org` | **DNS-dead** → `api.imf.org/external/sdmx/2.1` (keyless) |
| WB `finances.worldbank.org` Socrata | retired → Finances One `dexapps/fone` API |
| FAOSTAT REST `/api/v1/` | 401-gated → bulk zips `bulks-faostat.fao.org` |
| ReliefWeb v1 | **410** → v2 + approved appname |
| UNODC `dataunodc.un.org` bulk XLSX | dead → `data.unodc.org` portal exports |
| INPE TerraBrasilis `/api/v1/` | 404 → GeoServer WFS |
| V-Dem v15 | superseded → **v16** |
| UCDP API | now token-gated (free); ZIPs open |
| CompraNet (MEX) | DNS-dead → ComprasMX + OCP mirrors |
| IDB MapAmericas | dead — drop |
| BCRA v2/v3 | **410 Gone** → v4 (version-pin all central banks) |
| ILOSTAT bulk paths | 404 → SDMX REST |
| Freedom House FIW 2025/26 files | email request (data@freedomhouse.org); 2013–24 files live |
| ParlGov | **drop — zero LAC coverage** |
| Invenómica EMBI | 404 → EMBI via BCRP series API |
| MapBiomas GraphQL | moved — re-derive at wiring; stats XLSX open |
| datos.gob.mx new UI | no API → legacy CKAN path |
| CPJ API | 404 (site rebuilt) → re-find export XHR |
| OWID covid host | blocks curl → GitHub raw |
| Berkeley Earth country files | lbl.gov host down → resolve from berkeleyearth.org/data |
| Old Dialogue China map | 404 → BU GDP Center canonical |

## 🔑 Free keys/registrations to obtain (all no-cost)
Cloudflare Radar · ITU DataHub · ISOC Pulse · WTO · US Census · FRED · EIA ·
NASA FIRMS · OpenAQ · GFW query · WDPA · IUCN (lag: days) · Comtrade ·
IATI Datastore · Media Cloud · Digital Policy Alert · dados.gov.br · INEGI ·
Banxico · BCCh · BCCR · Mercado Público ticket · Portal da Transparência ·
IPC · IOM DTM · EM-DAT · Ember API · HDX HAPI (self-issued) · ReliefWeb appname
(approval) · UCDP token · Latinobarómetro/LAPOP (forms) · GEM (email link) ·
HRMI (form) · TOP500 (login).

## 🌐 Access engineering (WAF/geo findings)
1. **Set a browser User-Agent globally** — ILO rplumber and UNCTAD bulk silently fail without it (verified).
2. **~6 countries geo-block US datacenter IPs** (PER ×3, Registraduría-CO, TSE-GT, INEC-CR, TE-PA, ECJ-JM) + IPU, CEAD-CL, r4v.info, WJP-root, UNAIDS, MICS, DEIS-CL, TECHO, SCImago — the pipeline needs a **browser-grade fetcher and/or LATAM egress** for this tier; many have open mirrors (HDX, UNSD) noted per source.
3. Prefer bulk/CSV over APIs where both exist (Ember GCS, WFP via HDX, FAOSTAT bulk, WID per-country zips).
4. Machine-readable vintage labels exist (SDG `release`, UIS `versions/default`, FAOSTAT manifest dates) — wire into citations from day one.

## Caribbean gap watch
GUY SUR BLZ TTO JAM HTI are missing from Latinobarómetro, FOTN, BTI(partial),
SEDLAC, GCB. Caribbean-complete sources to weight: **LAPOP, FIW, WJP (32 LAC),
WPB, GSoD, IDB, CDB(P2), UN Tourism, ECLAC**. CUB is invisible in WB/IDB/IMF
lending — IATI (2,034 activities), GEF, OLADE, CRS, ONEI annuaries are the
quantitative windows. Design pillar scores to degrade gracefully to alternates.

---

## License discipline (enforced via registry `license` field — see plan §2)
- **Cite-only, never bake:** see 📌 list above; type-enforced (no T1-writing adapter can exist for them).
- **Aggregates-only:** survey microdata → publish computed country-year aggregates with method note.
- **Snippet+link only** for all document providers — never store article bodies.
- **NC sources:** fine for this non-commercial initiative; flagged in registry; re-review if commercialization ever occurs.

## Batch 05 · ADM1 (2026-10-15)

| key | name | geo | cadence | bake | status |
|---|---|---|---|---|---|
| SECOP_COL | Colombia SECOP II dept aggregates | COL ADM1 | annual (from daily feed) | `scripts/sources/adm1/bake-secop.ts` | wired |
| SESNSP | Mexico SESNSP delitos + RNID | MEX ADM1 | annual + monthly RNID | `scripts/sources/adm1/bake-sesnsp-delitos.ts` | wired |
| SIAP | SIAP cierre agrícola | MEX ADM1 | annual | `scripts/sources/adm1/bake-siap.ts` | wired |
| TSE | TSE turnout (presidential / municipal) | BRA ADM1 | biennial | `scripts/sources/adm1/bake-tse.ts` | wired |
| IBGE_PNADC_UF | IBGE PNAD Contínua por UF | BRA ADM1 | quarterly | `scripts/sources/adm1/bake-pnadc.ts` | wired |

## Batch 06 · country_series (2026-10-15)

| key | name | geo | cadence | adapter | status |
|---|---|---|---|---|---|
| UIS_ERCE | UNESCO LLECE ERCE 2019 / TERCE 2013 (UIS) | country (17) | ~6 years | `scripts/sources/gap/wave-h/erce-2019.ts` | wired |
| GBIF | GBIF occurrence API aggregates | country (25) | annual (t-2) | `scripts/sources/gap/wave-h/gbif-occurrences.ts` | wired |
| GFW_TCL | GFW UMD Hansen tree cover loss | country (25) | annual | `scripts/sources/gap/wave-h/gfw-tree-cover-loss.ts` | wired |
| GITHUB | GitHub Innovation Graph expanded | country (25) | quarterly | `scripts/sources/gap/wave-h/github-ig-expand.ts` | wired |
| ECLAC | CEPALSTAT time use / unpaid care (OIG) | country (11) | annual | `scripts/sources/gap/wave-g/cepal-time-use.ts` | wired |

## Batch 07 · country_series (2026-10-15)

| key | name | geo | cadence | adapter | status |
|---|---|---|---|---|---|
| GLOTTOLOG | Glottolog CLDF v5.3 languages + AES | country (25) | by release | `scripts/sources/gap/wave-h/glottolog-languages.ts` | wired |
| UNCOMTRADE | UN Comtrade HS export composition | country (22) | annual | `scripts/sources/gap/wave-g/comtrade-hs-composition.ts` | wired |
| DIGITAL_POLICY_ALERT | Digital Policy Alert event counts (DPALERT) | country (16) | annual from daily | `scripts/sources/gap/wave-g/dpa-digital-policy.ts` | wired |
| EIA_IES | EIA International Energy Statistics | country (25) | annual | `scripts/sources/gap/wave-i/eia-ies.ts` | wired |
| EMBER | Ember power-sector emissions (+ deep-link fix) | country (25) | annual | `scripts/sources/gap/wave-i/ember-power-emissions.ts` | wired |
| EMDAT | EM-DAT country profiles (HDX mirror) | country (25) | daily profiles | `scripts/sources/gap/wave-i/emdat-hdx-profiles.ts` | wired |
| GEMAPS | GEM Adult Population Survey key indicators | country (10) | annual | `scripts/sources/gap/wave-g/gem-key-aps.ts` | wired |

## Batch 08 · country_series (2026-10-15)

| key | name | geo | cadence | adapter | status |
|---|---|---|---|---|---|
| GFW_TCL | GFW UMD Hansen tree cover loss | country (25) | annual | `scripts/sources/gap/wave-h/gfw-tree-cover-loss.ts` | wired (batch 06; skipped wave-I OWID mirror) |
| HRMI | HRMI Rights Tracker ESR | country (23) | by release (2019) | `scripts/sources/gap/wave-g/hrmi-esr-rights.ts` | wired |
| ITU_DH_V3 | ITU DataHub v3 ICT indicators | country (25) | annual | `scripts/sources/gap/wave-i/itu-datahub-v3.ts` | wired |
| IUCNRLI | IUCN Red List Index (SDG 15.5.1) | country (25) | annual | `scripts/sources/gap/wave-g/iucn-red-list-index.ts` | wired |
| LAPOP | LAPOP AmericasBarometer | country (24) | 2-3 years | `scripts/sources/gap/wave-g/lapop-americasbarometer.ts` | wired |
| LATINOBAROMETRO | Latinobarómetro democracy opinion | country (17) | annual waves | `scripts/sources/gap/wave-g/latinobarometro-opinion.ts` | wired |
| MEDIACLOUD_WAYBACK | Media Cloud Wayback AI news share | country (20) | annual from daily | `scripts/sources/gap/wave-g/mediacloud-ai-attention.ts` | wired |

## Batch 09 · country_series (2026-10-15)

| key | name | geo | cadence | adapter | status |
|---|---|---|---|---|---|
| RELIEFWEB | ReliefWeb disasters list (HDX mirror) | country (25) | daily export / annual publish | `scripts/sources/gap/wave-i/reliefweb-disasters.ts` | wired |
| UCDP | UCDP GED by violence type (ns/os/civ/sb) | country (25) | annual | `scripts/sources/gap/wave-g/ucdp-ged-violence-type.ts` | wired (reuses UCDP) |
| WDPA | WDPA protected areas via WDI | country (25) | annual | `scripts/sources/gap/wave-g/wdpa-protected-area.ts` | wired |
| OPENALEX_FACETS | OpenAlex OA share + SDG works | country (25) | monthly | `scripts/sources/gap/wave-h/openalex-expand.ts` | wired |
| OVERTURE | Overture Maps Places country counts | country (25) | by release (~monthly) | `scripts/sources/gap/wave-g/overture-places.ts` | wired |
| IATI | IATI aid disbursements (d-portal) | country (25) | monthly | `scripts/sources/gap/wave-h/iati-aid.ts` | wired (skipped: already on main #1244) |
| IBTRACS | NOAA IBTrACS tropical-cyclone exposure | country (16) | weekly | `scripts/sources/gap/wave-h/ibtracs-storms.ts` | wired (skipped: already on main #1234) |

## Batch 10 · country_series (2026-10-15)

| key | name | geo | cadence | adapter | status |
|---|---|---|---|---|---|
| OECD_PISA | OECD PISA 2022 mean scores (math/read/sci) | country (14) | triennial | `scripts/sources/gap/wave-h/pisa.ts` | wired |
| PSMSL | PSMSL RLR annual mean sea level | country (9) | annual | `scripts/sources/gap/wave-h/psmsl-sea-level.ts` | wired |
| IMF_IFS | IMF IFS FX + reserves (DBnomics / FRED mirror) | country (23) | annual | `scripts/sources/gap/wave-g/fred-mirror.ts` | wired |
| WIPO_IPSTATS | WIPO IP Statistics (patents + trademarks by origin) | country (23) | annual | `scripts/sources/gap/wave-h/wipo-patents.ts` | wired |
| UNTOURISM | UN Tourism inbound arrivals and receipts | country (21) | annual | `scripts/sources/gap/wave-h/un-tourism-arrivals.ts` | wired (skipped: already on main #1237) |
