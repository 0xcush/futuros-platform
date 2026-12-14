# Appendix B — Corpus inventory (locked snapshot, 24 August 2026)

Numbers below are counted from the files in this repository at lock time.
They are the object the evaluation claims is the scarce asset.

## B.1 Scale

| Object | Count |
|---|---|
| Citation records (`public/data/citations.json`) | **14,508** |
| Distinct publisher labels on those records | **317** |
| Distinct citation-id prefixes | **189** |
| JSON files under `public/data/**` | **11,671** |
| On-disk size of those JSON files | **184.7 MB** |
| Citation years present | 1986–2026 (31 vintages) |
| Records dated 2020 or later | 12,971 |
| Records dated 2024 or later | 7,768 |
| Records dated 2025 or later | 3,753 |
| LATAM ISO3 geos resolved from citation ids | 25 |

## B.2 Top prefixes

| Prefix | n | Share |
|---|---|---|
| `wb` | 1,560 | 10.8% |
| `paho` | 883 | 6.1% |
| `cepal` | 756 | 5.2% |
| `unodccts` | 692 | 4.8% |
| `idbscl` | 560 | 3.9% |
| `owid` | 526 | 3.6% |
| `epi` | 468 | 3.2% |
| `whoxmart` | 461 | 3.2% |
| `ghed` | 364 | 2.5% |
| `edgar` | 335 | 2.3% |
| `hidr` | 331 | 2.3% |
| `who` | 275 | 1.9% |
| `oec` | 268 | 1.8% |
| `gov` | 251 | 1.7% |
| `heritage` | 250 | 1.7% |
| `itud` | 248 | 1.7% |
| `unsdg` | 245 | 1.7% |
| `ember` | 205 | 1.4% |
| `findex` | 205 | 1.4% |
| `boost` | 198 | 1.4% |

## B.3 Top publisher labels

| Publisher | n |
|---|---|
| World Bank Open Data | 1,240 |
| OPS/PAHO · Indicadores Básicos (PLISA) | 883 |
| UNODC · Encuesta de Tendencias Delictivas (CTS) | 692 |
| BID · SCL Data (encuestas de hogares armonizadas) | 560 |
| CEPALSTAT · CEPAL/ECLAC | 510 |
| Yale · Environmental Performance Index | 468 |
| OMS · Base de datos mundial de gasto en salud (GHED) | 364 |
| JRC EDGAR · Comisión Europea | 335 |
| OMS · Repositorio de Datos sobre Desigualdades en Salud (HIDR) | 331 |
| OMS · xMart, Informe sobre la epidemia mundial de tabaquismo (MPOWER) | 281 |
| OMS · Global Health Observatory | 275 |
| Curated governance map | 250 |
| The Heritage Foundation · Index of Economic Freedom | 250 |
| UIT · DataHub (vía Banco Mundial Data360) | 248 |
| Ember · Yearly Electricity Data | 205 |
| Banco Mundial · Global Findex | 205 |
| Banco Mundial · BOOST (gasto público ejecutado) | 198 |
| CEPALSTAT · CELADE, estimaciones y proyecciones | 182 |
| Observatory of Economic Complexity (OEC) · CEPII BACI | 182 |
| OMS · xMart, Encuesta de Capacidad de País para ENT | 180 |

## B.4 Citation year histogram

| Year | n |
|---|---|
| 2015 | 90 |
| 2016 | 91 |
| 2017 | 81 |
| 2018 | 112 |
| 2019 | 293 |
| 2020 | 278 |
| 2021 | 725 |
| 2022 | 1,225 |
| 2023 | 2,975 |
| 2024 | 4,015 |
| 2025 | 2,816 |
| 2026 | 937 |

## B.5 Dataset families on disk

| Family directory | JSON files |
|---|---|
| `parameter-cache-adm1` | 4,555 |
| `shadows` | 1,484 |
| `personas` | 1,349 |
| `parameter-cache-adm1-series` | 764 |
| `state-history` | 456 |
| `parameter-cache-adm1-universal` | 432 |
| `regulation` | 280 |
| `parameter-cache` | 260 |
| `social-trends` | 251 |
| `news` | 251 |
| `signals` | 250 |
| `documents` | 250 |
| `trends` | 240 |
| `cases` | 106 |
| `subnational-convergence` | 101 |
| `pilots` | 69 |
| `financing-instruments` | 65 |
| `colombia` | 43 |
| `pilot-archetypes` | 31 |
| `elections` | 27 |
| `regulation-raw` | 27 |
| `citations` | 26 |
| `instability-nowcast` | 26 |
| `gender-gap` | 26 |
| `frontier-indicators` | 26 |
| `transparency` | 26 |
| `dependency` | 26 |
| `civic` | 26 |
| `ai-governance` | 26 |
| `social` | 25 |
| `country-history` | 25 |
| `attention` | 25 |
| `positions` | 21 |
| `(root)` | 15 |
| `pulse` | 14 |
| `democracy` | 12 |
| `constitutional` | 9 |
| `governance` | 6 |
| `regional-convergence` | 5 |
| `ontology` | 2 |
| `climate-action` | 2 |
| `markets` | 1 |
| `agi-economy` | 1 |
| `metrics` | 1 |
| `explore` | 1 |
| `compute-sovereignty` | 1 |
| `legislation` | 1 |
| `insights` | 1 |
| `triangulation` | 1 |
| `uncertainty` | 1 |
| `policies` | 1 |
| `polymarket` | 1 |

## B.6 Publisher-verified expected values in the locked instrument

46 items carry exactly one publisher-verified `expectedValue`.

| Publisher | n |
|---|---|
| World Bank | 36 |
| UNESCO Institute for Statistics | 5 |
| IMF | 3 |
| World Justice Project | 2 |

| Series | n |
|---|---|
| `EG.ELC.ACCS.ZS` | 20 |
| `IT.NET.USER.ZS` | 5 |
| `XGDP.FSGOV` | 4 |
| `NGDP_RPCH` | 3 |
| `NY.GDP.PCAP.CD` | 3 |
| `IT.NET.BBND.P2` | 3 |
| `GB.XPD.RSDV.GD.ZS` | 2 |
| `IT.CEL.SETS.P2` | 2 |
| `SI.POV.GINI` | 1 |
| `WJP-ROL-Factor1` | 1 |
| `WJP-ROL-Overall` | 1 |
| `EXPGDP.TOT` | 1 |

Every `expectedValue` also carries a `corpusCitationId` that resolves in `citations.json` and a `corpusAgrees: true` flag. Disagreements were dropped before lock (G3).

