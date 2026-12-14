# Frontier citation-id prefixes (2026-08)

**Authority for the adapter phase.** Every citation an adapter mints for a frontier
source MUST start with that source's prefix from this table, or `inferSourceKey`
cannot resolve it and `scripts/check-source-links.ts` fails the build.

Companion files: `state/FRONTIER_SOURCES_2026-08.md` (the spec),
`state/frontier-sources.json` (the 117 records),
`scripts/sources/registry/sources.ts` (the ingestion registry),
`src/lib/source-registry.ts` (these keys, their `url_template` and the prefix ladder).

## Id shape

```
<prefix><metric-slug>-<iso3-lowercase>-<year>     e.g. iaea-cnpp-reactors-arg-2025
<prefix><metric-slug>-latam-<year>                regional aggregate
<prefix><metric-slug>-<year>                      global-only source (no geo)
```

`parseMultiId` strips a trailing 4-digit year and a trailing lowercase ISO3 (or
`latam`), so anything between the prefix and the geo is free-form metric slug.
Prefixes are matched longest-first: `openaire-quantum-` resolves before `openaire-`.

## Rules that are not optional

1. **Every citation carries a specific `url`.** The `url_template` in
   `src/lib/source-registry.ts` is the FALLBACK for a chip with no citation record.
   An adapter that emits a citation whose `url` equals the source's `url_root`
   fails `check-source-links` (fail-closed, no exemptions added for this wave).
2. **A fetch failure is never a zero.** A country absent from a payload is absent
   from the output; a zero the source actually reports is published as a value.
3. **`cite-only` sources are never baked.** They may only ever produce a citation
   reference. The licence column below is the same gate as `redistribute:false`
   in `scripts/sources/registry/sources.ts`.
4. **Do not invent a prefix.** If a new frontier product needs one, add a row here
   AND a `SourceKey` + registry entry + `inferSourceKey` rule in the same change.

## Table

### AI & compute

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `epochdc-` | `EPOCH_AI_DATA_CENTERS` | `EPOCH_AI_DATA_CENTERS` | ready | cc-by | yes |
| `epochgpu-` | `EPOCH_GPU_CLUSTERS` | `EPOCH_GPU_CLUSTERS` | ready | cc-by | yes |
| `top500-` | `TOP500` | `TOP500` | ready | cite-only | no (cite-only) |
| `green500-` | `GREEN500` | `GREEN500` | ready | cite-only | no (cite-only) |
| `aipi-` | `IMF_AIPI` | `IMF_AIPI` | ready | cite-only | no (cite-only) |
| `hfhub-` | `HUGGINGFACE_HUB` | `HUGGINGFACE_HUB` | ready | cite-only | no (cite-only) |
| `comtradehw-` | `UN_COMTRADE_COMPUTE_HW` | `UN_COMTRADE_COMPUTE_HW` | ready | cite-only | no (cite-only) |
| `aiid-` | `AIID` | `AIID` | ready | share-alike | yes |
| `oa-ai-` | `OPENALEX_AI_TOPICS` | `OPENALEX_AI_TOPICS` | ready | open | yes |
| `mlperf-` | `MLPERF_RESULTS` | `MLPERF_RESULTS` | ready | open | yes |
| `crfmeg-` | `CRFM_ECOSYSTEM_GRAPHS` | `CRFM_ECOSYSTEM_GRAPHS` | ready | cite-only | no (cite-only) |
| `girai-` | `GIRAI` (pre-existing) | `GIRAI` | research | cite-only | no (cite-only) |

### semiconductors

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `etochip-` | `ETO_CHIP_SUPPLY` | `ETO_CHIP_SUPPLY` | ready | non-commercial | yes |
| `oecsemi-` | `OEC_SEMI_TRADE` | `OEC_SEMI_TRADE` | ready | cite-only | no (cite-only) |
| `usgs-` | `USGS` (pre-existing) | `USGS_MCS_SEMI_MINERALS` | ready | open | yes |
| `oa-semi-` | `OPENALEX_SEMI` | `OPENALEX_SEMI` | ready | open | yes |
| `wsts-` | `WSTS_BILLINGS` | `WSTS_BILLINGS` | ready | cite-only | no (cite-only) |
| `comtradesemi-` | `UN_COMTRADE_SEMI` | `UN_COMTRADE_SEMI` | research | cite-only | no (cite-only) |
| `baci-` | `CEPII_BACI_HS6` | `CEPII_BACI_HS6` | research | open | yes |
| `witstrn-` | `WITS_TARIFF_SEMI` | `WITS_TARIFF_SEMI` | research | cite-only | no (cite-only) |
| `comexstat-` | `COMEXSTAT_BR_SEMI` | `COMEXSTAT_BR_SEMI` | research | cite-only | no (cite-only) |
| `bisel-` | `ECFR_BIS_ENTITY_LIST` | `ECFR_BIS_ENTITY_LIST` | research | open | yes |

### nuclear

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `iaea-cnpp-` | `IAEA_CNPP` | `IAEA_CNPP` | ready | cc-by | yes |
| `iaea-rrdb-` | `IAEA_RRDB` | `IAEA_RRDB` | ready | cc-by | yes |
| `iaea-dirac-` | `IAEA_DIRAC` | `IAEA_DIRAC` | ready | cc-by | yes |
| `oa-nuclear-` | `OPENALEX_NUCLEAR_FRONTIER` | `OPENALEX_NUCLEAR_FRONTIER` | ready | open | yes |
| `iaea-inis-` | `IAEA_INIS` | `IAEA_INIS` | ready | cc-by | yes |
| `onsbr-` | `ONS_BR_NUCLEAR` | `ONS_BR_NUCLEAR` | ready | cc-by | yes |
| `iaea-exfor-` | `IAEA_NDS_EXFOR` | `IAEA_NDS_EXFOR` | ready | cc-by | yes |
| `wna-` | `WNA_COUNTRY_PROFILES` | `WNA_COUNTRY_PROFILES` | ready | cite-only | no (cite-only) |
| `owidnuc-` | `OWID_EMBER_NUCLEAR` | `OWID_EMBER_NUCLEAR` | research | cc-by | yes |

### biotech

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `ena-` | `ENA_INSDC_GEO` | `ENA_INSDC_GEO` | ready | open | yes |
| `gwas-` | `GWAS_CATALOG_ANCESTRY` | `GWAS_CATALOG_ANCESTRY` | ready | open | yes |
| `nihrpt-` | `NIH_REPORTER` | `NIH_REPORTER` | ready | open | yes |
| `pathoplexus-` | `PATHOPLEXUS_LAPIS` | `PATHOPLEXUS_LAPIS` | ready | share-alike | yes |
| `anvisa-` | `ANVISA_MEDICAMENTOS` | `ANVISA_MEDICAMENTOS` | ready | open | yes |
| `gbif-` | `GBIF_OCCURRENCE` | `GBIF_OCCURRENCE` | ready | cc-by | yes |
| `ctgov-` | `CTGOV_V2` | `CTGOV_V2` | research | open | yes |
| `absch-ircc-` | `ABSCH_IRCC` | `ABSCH_IRCC` | research | cite-only | no (cite-only) |
| `absch-med-` | `ABSCH_NATIONAL_MEASURES` | `ABSCH_NATIONAL_MEASURES` | research | cite-only | no (cite-only) |
| `igem-` | `IGEM_TEAMS` | `IGEM_TEAMS` | research | cite-only | no (cite-only) |
| `biolabs-` | `GLOBAL_BIOLABS` | `GLOBAL_BIOLABS` | research | cite-only | no (cite-only) |

### quantum

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `oa-quantum-` | `OPENALEX_QUANTUM_WORKS` | `OPENALEX_QUANTUM_WORKS` | ready | open | yes |
| `openaire-quantum-` | `OPENAIRE_QUANTUM` | `OPENAIRE_QUANTUM` | ready | share-alike | yes |
| `qoss-` | `UNITARY_QOSS_SURVEY` | `UNITARY_QOSS_SURVEY` | ready | cite-only | no (cite-only) |
| `ghigq-` | `GITHUB_INNOVATION_GRAPH_QUANTUM` | `GITHUB_INNOVATION_GRAPH_QUANTUM` | ready | open | yes |
| `wdquantum-` | `WIKIDATA_QUANTUM_HARDWARE` | `WIKIDATA_QUANTUM_HARDWARE` | ready | open | yes |
| `arxivqp-` | `ARXIV_QUANTPH` | `ARXIV_QUANTPH` | ready | open | yes |
| `metriq-` | `METRIQ_DATA` | `METRIQ_DATA` | ready | cc-by | yes |
| `wpqpu-` | `WIKIPEDIA_QPU_LIST` | `WIKIPEDIA_QPU_LIST` | ready | share-alike | no (cite-only) |
| `qureca-` | `QURECA_QUANTUM_INVESTMENT` | `QURECA_QUANTUM_INVESTMENT` | ready | cite-only | no (cite-only) |
| `stipq-` | `OECD_STIP_QUANTUM` | `OECD_STIP_QUANTUM` | research | cite-only | no (cite-only) |
| `oa-quantinst-` | `OPENALEX_QUANTUM_INSTITUTIONS` | `OPENALEX_QUANTUM_INSTITUTIONS` | research | open | yes |

### space

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `unoosa-` | `UNOOSA_OSOINDEX` | `UNOOSA_OSOINDEX` | ready | cite-only | no (cite-only) |
| `gcat-satcat-` | `GCAT_SATCAT` | `GCAT_SATCAT` | ready | cc-by | yes |
| `starlink-` | `STARLINK_AVAILABILITY` | `STARLINK_AVAILABILITY` | ready | cite-only | no (cite-only) |
| `bdcstac-` | `INPE_BDC_STAC` | `INPE_BDC_STAC` | ready | cc-by | yes |
| `cdse-` | `COPERNICUS_CDSE` | `COPERNICUS_CDSE` | ready | open | yes |
| `satnogs-` | `SATNOGS_NETWORK` | `SATNOGS_NETWORK` | ready | share-alike | yes |
| `landsat-` | `USGS_LANDSATLOOK_STAC` | `USGS_LANDSATLOOK_STAC` | ready | open | yes |
| `nasacmr-` | `NASA_CMR` | `NASA_CMR` | ready | open | yes |
| `celestrak-` | `CELESTRAK_SATCAT` | `CELESTRAK_SATCAT` | research | cite-only | no (cite-only) |
| `ll2-` | `THESPACEDEVS_LL2` | `THESPACEDEVS_LL2` | research | cite-only | no (cite-only) |
| `igs-` | `IGS_NETWORK` | `IGS_NETWORK` | research | open | yes |
| `oa-space-` | `OPENALEX_SPACE_SCIENCE` | `OPENALEX_SPACE_SCIENCE` | research | open | yes |

### patents & IP

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `wipo-ipstats-` | `WIPO_IPSTATS_TECH` | `WIPO_IPSTATS_TECH` | ready | cite-only | no (cite-only) |
| `ricytpat-` | `RICYT_PATENTS` | `RICYT_PATENTS` | ready | cite-only | no (cite-only) |
| `epolod-` | `EPO_LOD_SPARQL` | `EPO_LOD_SPARQL` | ready | cite-only | no (cite-only) |
| `wipo-ipc-` | `WIPO_IPC_TECH_CONCORDANCE` | `WIPO_IPC_TECH_CONCORDANCE` | ready | cite-only | no (cite-only) |
| `inapi-` | `INAPI_CL_PATENTS` | `INAPI_CL_PATENTS` | ready | open | yes |
| `sicco-` | `SIC_CO_PATENTS_IPC` | `SIC_CO_PATENTS_IPC` | ready | share-alike | yes |
| `oecdpat-ft-` | `OECD_PAT_FRONTIER_TECH` | `OECD_PAT_FRONTIER_TECH` | research | cite-only | no (cite-only) |
| `oecdpat-wipo-` | `OECD_PAT_WIPO_FIELDS` | `OECD_PAT_WIPO_FIELDS` | research | cite-only | no (cite-only) |
| `inpibr-` | `INPI_BR_BULK_PATENTS` | `INPI_BR_BULK_PATENTS` | research | cite-only | no (cite-only) |
| `wipogreen-` | `WIPO_GREEN_TECH_DB` | `WIPO_GREEN_TECH_DB` | research | cite-only | no (cite-only) |

### research & talent

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `ricyt-` | `RICYT` | `RICYT` | ready | cite-only | no (cite-only) |
| `oa-frontier-` | `OPENALEX_FRONTIER_TOPICS` | `OPENALEX_FRONTIER_TOPICS` | ready | open | yes |
| `openaire-` | `OPENAIRE_GRAPH` | `OPENAIRE_GRAPH` | ready | share-alike | yes |
| `github-` | `GITHUB` (pre-existing) | `GITHUB_INNOVATION_GRAPH` | ready | open | yes |
| `ror-` | `ROR` | `ROR` | ready | open | yes |
| `orcid-` | `ORCID_PUBLIC` | `ORCID_PUBLIC` | ready | open | yes |
| `doaj-` | `DOAJ` | `DOAJ` | ready | share-alike | yes |
| `re3data-` | `RE3DATA` | `RE3DATA` | ready | open | yes |
| `capes-` | `CAPES_BR` | `CAPES_BR` | ready | cc-by | yes |
| `arxiv-` | `ARXIV_API` | `ARXIV_API` | ready | open | yes |
| `natureindex-` | `NATURE_INDEX` | `NATURE_INDEX` | research | non-commercial | no (cite-only) |

### energy & datacenter

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `azure-` | `AZURE_REGION_GLOBE` | `AZURE_REGION_GLOBE` | ready | cite-only | no (cite-only) |
| `gcp-` | `GCP_CLOUD_SCOPES` | `GCP_CLOUD_SCOPES` | ready | cite-only | no (cite-only) |
| `osmdc-` | `OSM_OVERPASS_DC` | `OSM_OVERPASS_DC` | ready | share-alike | yes |
| `ioda-` | `IODA_ALERTS` | `IODA_ALERTS` | ready | cite-only | no (cite-only) |
| `gemnuc-` | `GEM_NUCLEAR_TRACKER` | `GEM_NUCLEAR_TRACKER` | ready | cc-by | yes |
| `gppd-` | `WRI_GPPD` | `WRI_GPPD` | ready | cc-by | yes |
| `aqueduct-` | `WRI_AQUEDUCT40` | `WRI_AQUEDUCT40` | ready | cc-by | yes |
| `gsa-` | `GLOBAL_SOLAR_ATLAS` | `GLOBAL_SOLAR_ATLAS` | ready | cc-by | yes |
| `gpprice-` | `GPP_ELECTRICITY_PRICE` | `GPP_ELECTRICITY_PRICE` | ready | non-commercial | no (cite-only) |
| `aws-` | `AWS_REGION_SERVICES` | `AWS_REGION_SERVICES` | research | cite-only | no (cite-only) |
| `telegeo-` | `TELEGEO` (pre-existing) | `TELEGEOGRAPHY_SCM` | research | cite-only | no (cite-only) |
| `pdbfac-` | `PEERINGDB_FAC` | `PEERINGDB_FAC` | research | open | yes |
| `lacnic-` | `LACNIC_DELEGATED` | `LACNIC_DELEGATED` | research | open | yes |
| `ripestat-` | `RIPESTAT` (pre-existing) | `RIPESTAT_COUNTRY_RESOURCES` | research | cite-only | no (cite-only) |

### industry & deployment

| Prefix | SourceKey | Record (registry v2) | Status | Licence | Bakeable |
|---|---|---|---|---|---|
| `stip-` | `STIP_COMPASS` | `STIP_COMPASS` | ready | cite-only | no (cite-only) |
| `secopfr-` | `SECOP_FRONTIER_SLICE` | `SECOP_FRONTIER_SLICE` | ready | share-alike | yes |
| `mercadopublico-` | `CHILECOMPRA_MP` | `CHILECOMPRA_MP` | ready | cite-only | no (cite-only) |
| `gleif-` | `GLEIF_LEI` | `GLEIF_LEI` | ready | open | yes |
| `yc-` | `YC_COMPANIES` | `YC_COMPANIES` | ready | cite-only | no (cite-only) |
| `ifrrobot-` | `IFR_ROBOT_DENSITY_OWID` | `IFR_ROBOT_DENSITY_OWID` | ready | cite-only | no (cite-only) |
| `wbnada-` | `WB_MICRODATA_NADA` | `WB_MICRODATA_NADA` | ready | cite-only | no (cite-only) |
| `comtradefr-` | `UN_COMTRADE_FRONTIER_GOODS` | `UN_COMTRADE_FRONTIER_GOODS` | research | cite-only | no (cite-only) |
| `pncpfr-` | `PNCP_FRONTIER_SLICE` | `PNCP_FRONTIER_SLICE` | research | cite-only | no (cite-only) |

## Keys reused rather than duplicated

Five frontier records resolve to a SourceKey that already existed. Use the
pre-existing prefix; do NOT mint a second key for the same publisher product.

| Frontier record | Existing SourceKey | Prefix | Why |
|---|---|---|---|
| `GITHUB_INNOVATION_GRAPH` | `GITHUB` | `github-` | `GITHUB` in `src/lib/source-registry.ts` IS the GitHub Innovation Graph, already wired with a per-country `url_template` and 52 live citations. |
| `USGS_MCS_SEMI_MINERALS` | `USGS` | `usgs-` | `USGS` IS the Mineral Commodity Summaries. A `url_template` was added to that entry in this wave (it had none, and no `usgs-` citation exists yet), resolving `usgs-<commodity>-<iso3>-<year>` to the per-commodity MCS PDF. |
| `TELEGEOGRAPHY_SCM` | `TELEGEO` | `telegeo-` | `TELEGEO` IS the Submarine Cable Map, with 23 live `telegeo-` citations. A `url_template` matching those citations' existing per-country URLs was added in this wave. |
| `RIPESTAT_COUNTRY_RESOURCES` | `RIPESTAT` | `ripestat-` | Already wired and baked by gap wave E with 104 live citations. **Open licence conflict:** the frontier probe reads RIPE's Art. 3.3 as forbidding redistribution, while `src/lib/gap-sources-e/net-measurement.ts` declares `license: "open"`. Owner of wave E must resolve. |
| `GIRAI` | `GIRAI` | `girai-` | Already registered by gap wave F as an honest gap. The frontier probe confirms the same finding: narrative HTML, no structured per-country payload. Nothing to add. |

**Two of those five have no `url_template`** (`GIRAI`, `RIPESTAT`), so their
`deepLinkFor` fallback is the provider landing. Both already ship citations that
carry a specific `url` of their own, which is what `check-source-links` reads, so
nothing is broken today. But an adapter emitting a `ripestat-` or `girai-` citation
MUST stamp a specific `source_url`, or that row fails the build.

`RICYT` is the opposite case: gap wave F registered it as an honest-gap stub
(`src/lib/gap-sources-f/ricyt.ts`, "no citation prefix will match until a future
wave emits scores"). This IS that wave, so `RICYT` is now a full entry in
`SOURCE_REGISTRY` with a `url_template`. `lookupSourceMeta` reads `SOURCE_REGISTRY`
first, so the wave-F stub is now shadowed and can be deleted by its owner.
`RICYT_PATENTS` is a separate product and takes `ricytpat-` (which does NOT start
with `ricyt-`, so the GAP rule cannot capture it).

## Blocked records: no prefix, no key

These 8 records have a live endpoint, a clean structured auth refusal and ZERO
LATAM values ever observed. They can never mint a citation, so they get no
`SourceKey` and no prefix. They stay in `scripts/sources/registry/sources.ts` so
nobody re-researches them.

- `TRADE_GOV_CSL` (semiconductors) — env_key; ITA / trade.gov — Consolidated Screening List
- `CENSUS_INTLTRADE_SEMI` (semiconductors) — env_key; US Census Bureau — international trade API, chip imports from LATAM
- `CLOUDFLARE_RADAR_PQC` (quantum) — env_key; Cloudflare Radar — post-quantum-encrypted HTTPS share per country
- `ESA_DISCOSWEB` (space) — registration; ESA DISCOSweb — Database and Information System Characterising Objects in Space
- `EPO_OPS` (patents-ip) — env_key; EPO Open Patent Services 3.2 — REST over DOCDB/INPADOC
- `USPTO_ODP` (patents-ip) — env_key; USPTO Open Data Portal — Patent File Wrapper / applications search
- `LENS_ORG` (patents-ip) — approval; Lens.org — scholarly + patent API (patent-to-literature linkage)
- `GOOGLE_PATENTS_BQ` (patents-ip) — approval; Google Patents Public Data (BigQuery public dataset)

