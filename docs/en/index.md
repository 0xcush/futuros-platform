---
title: What is Futuros?
description: The intelligence layer for frontier technology in Latin America — data with verifiable provenance, a sovereign model, and results in the service of democratic governance and the private sector.
---

# What is Futuros?

**Futuros is the intelligence layer for frontier technology in Latin America.** It gathers comparable data from 25 countries and 10 sector axes (education, health, security, environment, labor, democratic governance, infrastructure, innovation, justice, social cohesion), links each datum one-to-one with its primary source, and turns it into actionable intelligence for governments, financial institutions, companies, and civil society.

The platform lives at [futuros.xyz](https://futuros.xyz?lang=en). This documentation explains **how it works on the inside**: where the figures come from, how they are verified, and why provenance is the central asset.

## The traceability contract {#el-contrato-de-trazabilidad}

Every figure on screen traces back to a specific primary-source record **in two clicks**. No number without a source. No projection without its base rate and its declared assumption. Every claim carries its citation or its `[SUPUESTO]` (assumption) tag.

This is not a slogan: it is a build rule. The build fails if a citation link points to a generic source instead of the specific country + indicator record. Traceability is the platform's competitive moat, and the constraint that keeps it honest.

### How a figure reaches the screen {#como-llega-una-cifra-a-la-pantalla}

```mermaid
flowchart TD
    A["Primary source<br/>(official API, published dataset)"] --> B["Ingestion<br/>(cited, idempotent adapters)"]
    B --> C["Static cell<br/>(parameter-cache, 260 JSON files)"]
    B --> D["Citation record<br/>(citations.json)"]
    C --> E["Prebuild gates<br/>(check-* chain)"]
    D --> E
    E --> F["Static SPA<br/>(same-origin fetch, no backend)"]
    F --> G["Traced → CiteRef<br/>(superscript with deep-link)"]
```

Every hop in the diagram is verifiable in the repository:

- **Ingestion**: the adapters (`scripts/sources/adapters.ts`, via `scripts/ingest-multisource.ts`) are **additive** (existing indicators are never touched), **idempotent** (re-running replaces by stable id, never duplicates), and **honest** (a gap is discarded, never fabricated).
- **Cell**: one per axis × geography: `public/data/parameter-cache/<axis>__<ISO>.json`, 260 files (10 axes × 26 geographies: 25 countries plus the regional aggregate). The filename uses the axis slug (`trabajo-economia`), which is the schema key and does not change. Each indicator carries `value`, `series`, `vintage_year`, `source_url`, and a `citation_id`.
- **Citation**: one record per figure in `public/data/citations.json` (22,291 records as of Oct 2026, across 491 distinct primary sources), fixed shape `{id, source, title, url, retrieved_at, year}`. The `id` prefix (`wb-…`, `oecd-…`) resolves the source-registry entry (`src/lib/source-registry.ts`), whose `url_template` builds the deep-link.
- **SPA and rendering**: the frontend (`src/lib/api.ts`) does a same-origin `fetch` of those static JSON files (zero backend, zero LLM in the path), and every number goes through `<Traced value cite>`, which attaches a `<CiteRef>`: the figure itself is underlined, hover = a card with title and year, click = the specific source. In `strict` mode, an id that does not resolve renders as a marker **without a link**: a synthetic record that fakes evidence is never fabricated.

### The contract as build invariants {#el-contrato-como-invariantes-de-build}

The contract does not depend on editorial discipline: it is encoded as a **chain of gates** in the `prebuild` hook of `package.json`. The chain runs two typechecks (scripts and server) and the full 2,406-test suite, then twenty-two `check-*` gates, then the four data bakes (`bake-data-health`, `bake-source-ledger`, `bake-api`, `bake-feeds`), and closes by verifying the bake. Any violation is `exit 1`: red build, not a warning, `vite build` never runs on data that breaks an invariant.

| Gate (`scripts/`) | Invariant that breaks the build |
|---|---|
| `check-traced.ts` | No number on block surfaces or country cover surfaces renders outside `<Traced/>` (a grep of the `fmtNumber` / `formatVal` / `toFixed` formatters; exceptions only with an explicit marker, e.g. simulator output). |
| `check-signals.ts` | Every extracted signal has a real `source_url` present in its source document, and its figure (`figure`) appears **verbatim** in the document fragment — no invented numbers. |
| `check-source-links.ts` | Every citation deep-links to a specific record. *Fail-closed*: a new source without a `url_template` falls back to the generic landing page and the build fails; the exceptions are a short, justified allowlist. |
| `check-citations.ts` | Every citation referenced by a pilot or archetype resolves to a real record (in `citations.json`, in the archetype, or to a known key in the source registry) — zero dead citations in front of a stakeholder. |
| `check-scores.ts` | The composite index (`scores.json`) covers every geography in the parameter-cache (minus quarantines), with composite ∈ [0, 100] and no `NaN`. |
| `check-provenance.ts` | Every value under `hash` / `digest` / `signature` keys is a full 64-hex SHA-256 or an explicit "no digest" marker — never a truncated hash that fakes a nonexistent cryptographic guarantee. |
| `check-catalog.ts` | Every dataset registered for the assistant points to an existing, populated file or directory; it also re-emits `catalog.json`, the machine inventory of the corpus. |
| `check-api.ts` | The re-baked static API exactly mirrors `public/data`: same citation count, one observation per cache cell, parseable bulk CSV/XLSX, and ES/EN/PT labels in sync with the metric registry. |

::: tip The operating principle
If it cannot be traced back to a primary source, it is not published as a value. A datum with a cite-only license may appear as a reference, never as a republished figure. Honesty when something is not configured or cannot be verified is part of the contract, not an exception.
:::

## The four-pillar flywheel {#el-volante-de-los-cuatro-pilares}

The platform's strategy is a self-reinforcing cycle:

> Data contributed with consent and verifiable provenance feeds a regional **sovereign model**, whose results strengthen **democratic governance** and accelerate the private sector's **technological frontier**: and that value attracts more data.

No audience is privileged over another: the cycle is the story. Each pillar is at once the result of the previous one and the input of the next. The order is causal, not arbitrary. Read the full cycle in [The four-pillar cycle](/en/pilares/); on the platform itself, the flywheel has its own live surface at [futuros.xyz/pilares](https://futuros.xyz/pilares?lang=en).

## The four strategic pillars {#los-cuatro-pilares-estrategicos}

| # | Pillar | What it is | Live surfaces |
|---|-------|--------|---------------------|
| 1 | **[Data Trust](/en/pilares/fideicomiso-de-datos)** | Contribution infrastructure: institutions, companies, and individuals contribute data under granular consent and receive a verifiable provenance receipt. Rights, not ownership. | [/contribuir](https://futuros.xyz/contribuir?lang=en) · [/datos-abiertos](https://futuros.xyz/datos-abiertos?lang=en) · [/linaje](https://futuros.xyz/linaje?lang=en) |
| 2 | **[Sovereign Model](/en/pilares/modelo-soberano)** | Regional inference on open weights, with the data and the query inside the jurisdiction. Facts live in RAG with deterministic citations — never baked into the weights. | Global assistant — the chat panel lives across the whole platform, available on every route; [/sala](https://futuros.xyz/sala?lang=en) integrates it deeply ("Go deeper in chat") · a "sovereign mode" badge when inference runs on an endpoint inside the region (requires explicit configuration; without it the badge does not appear) |
| 3 | **[Governance & Democracy](/en/pilares/gobernanza-y-democracia)** | The model's results in the service of regulators and institutions: cited observatories, election monitoring, auditable situational intelligence. | [/gobernanza/observatorio](https://futuros.xyz/gobernanza/observatorio?lang=en) · [/gobernanza/regulacion](https://futuros.xyz/gobernanza/regulacion?lang=en) · [/sala](https://futuros.xyz/sala?lang=en) |
| 4 | **[Frontier Intelligence](/en/pilares/inteligencia-de-frontera)** | The private sector's decision layer: markets terminal, BI analysis with deterministic provenance, post-AGI economy and compute-sovereignty lenses. | [/mercados](https://futuros.xyz/mercados?lang=en) · [/explorar](https://futuros.xyz/explorar?lang=en) · [/economia-agi](https://futuros.xyz/economia-agi?lang=en) |

The surfaces listed are a sample, not the full inventory: pillar 3 also includes [/gobernanza/elecciones](https://futuros.xyz/gobernanza/elecciones?lang=en), [/gobernanza/transparencia](https://futuros.xyz/gobernanza/transparencia?lang=en), [/consenso](https://futuros.xyz/consenso?lang=en), and [/prioridades](https://futuros.xyz/prioridades?lang=en); pillar 4, [/soberania-computo](https://futuros.xyz/soberania-computo?lang=en), [/dependencia](https://futuros.xyz/dependencia?lang=en), [/movimientos](https://futuros.xyz/movimientos?lang=en), and [/alertas](https://futuros.xyz/alertas?lang=en), plus the embeddable boards, the MCP server, and the public API. The per-pillar inventory lives in each pillar's chapter.

In grant materials, pillar 3 also carries the name **Governance Engine** (Motor de Gobernanza); the full three-pillar mapping lives in [the grant frame inside the cycle](/en/pilares/#presentacion-en-tres-pilares-marco-del-grant).

The "four strategic pillars" are a lens on the platform's **why**. They are distinct from the 10 sector **axes** (education, health, security…), which are the **content** taxonomy underneath. "Axis" is the canonical noun for each of the ten (`state/TAXONOMY_GLOSSARY.md`): it replaces "dimension", "pillar" and "parameter" in copy, even though the schema key stays `parameter`. "Pillar" is reserved for the four strategic ones, which are always named in full.

## Who it serves {#a-quien-sirve}

- **Governments and regulators**: indicators comparable across countries, observatories of democratic resilience and of regulation, situational intelligence with every alert auditable. The region regulates from its own legal traditions, not with US or EU templates.
- **Financial institutions (IDB, CAF, ECLAC)**: bankable figures: a cited figure is an investable figure. Pilot → financing → decision-maker chain.
- **Private sector**: markets terminal, in-browser BI exploration, dependency and post-AGI economy lenses to decide investment and deployment.
- **Civil society and research**: an open public API, open data with a declared license, anonymous consensus voting, and the lineage of every figure in plain view.

## How to navigate this documentation {#como-navegar-esta-documentacion}

- **Getting started**: this page, [the four-pillar cycle](/en/pilares/), and a [tour of the platform](/en/plataforma/recorrido).
- **The four pillars**: one chapter per pillar, with the thesis, the verifiable mechanics, and the live surfaces: [Data Trust](/en/pilares/fideicomiso-de-datos), [Sovereign Model](/en/pilares/modelo-soberano), [Governance & Democracy](/en/pilares/gobernanza-y-democracia), [Frontier Intelligence](/en/pilares/inteligencia-de-frontera).
- **How it works**: the [data pipeline](/en/plataforma/pipeline-de-datos), [public sources](/en/plataforma/fuentes), [provenance and citations](/en/plataforma/procedencia), the [provenance roadmap](/en/plataforma/procedencia-avanzada), [The Futuros Index](/en/plataforma/indice-futuros), the [assistant](/en/plataforma/asistente), and [methodology and honesty](/en/plataforma/metodologia).
- **Developers (EN)**: the [public API v1](/en/dev/public-api), the [MCP server](/en/dev/mcp), [embeds and white-label](/en/dev/embeds), and [sovereign self-hosting](/en/dev/self-hosting).

Documentation in Spanish for the region's audience; the technical integration reference is in English, following the repository's conventions.
