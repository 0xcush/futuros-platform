---
title: Platform tour
description: Index of every Futuros surface — atlas, assistant, governance, AGI economy, pulse, priorities, pilots, people, climate, data and trust, alerts and embeds — with its route and the strategic pillar it serves.
---

# Platform tour

This page is the complete index of the product: every surface visible at [futuros.xyz](https://futuros.xyz?lang=en), what it does, and which of [the four strategic pillars](../pilares/) it serves. The pillars are a parallel lens over the platform, **1 Data Trust · 2 Sovereign Model · 3 Governance & Democracy · 4 Frontier Intelligence**: not the 10-axis sectoral taxonomy that lives underneath. In grant materials, pillar 3 carries the alias **Governance Engine** and absorbs pillar 4's decision layer: the full mapping lives in [the three-pillar presentation](../pilares/#presentacion-en-tres-pilares-marco-del-grant).

Everything below runs on the same substrate: baked static JSON, linked one-to-one to its primary source, served as a SPA. The rule is constant on every screen, [every figure traces back to its source in two clicks](./procedencia).

**The front door.** The root of [futuros.xyz](https://futuros.xyz?lang=en) serves a static landing page (the postbuild renames `landing.html`→`index.html`; the SPA lives at `spa.html` via rewrite); inside the SPA, `/` redirects to `/atlas`, the canonical entry surface. The four-pillar thesis has its own live page: [/pilares](https://futuros.xyz/pilares?lang=en).

**On every page.** Some capabilities are not a route but global chrome: the chat launcher (the assistant is available from any page, not just /sala), the command palette (⌘K), the installable PWA mode with offline support, and the `?lang=` parameter (ES/EN/PT) that persists across navigation. Most surfaces are purely static; **fourteen serverless functions** back the interactive ones, the assistant and the protocol (`chat`, `chat-turns`, `mcp`), the data trust (`contribute`, `revoke`, `intake`), deliberation (`consensus`, `questions`, `backlog`), alerts (`alerts-subscribe`, `alerts-digest`), policy screening (`policy-screen`), the outreach hop (`o`) and posture auditing (`env-levers`). The detail lives in the developer docs.

## Atlas and countries {#atlas-y-paises}

The comparable-data substrate: 25 countries, 10 sectoral axes, historical series back to 2000.

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Atlas | [/atlas](https://futuros.xyz/atlas?lang=en) · [/atlas/$iso](https://futuros.xyz/atlas?lang=en) | Flagship map. The regional cover leads into a country; each country has its own route (`/atlas/BRA`), with its own title, its own history entry and its own shareable link, and that is where the 10 axes and their cited indicators live. Old `?country=` links redirect to the new route, keeping the rest of the query. | 4 · 3 |
| Explore | [/explorar](https://futuros.xyz/explorar?lang=en) | Self-serve exploration workbench: 625 metrics × 25 countries, table/trend/scatter views, transformations (index=100, z, YoY), CSV/SVG/PNG export, shareable URL — with a SQL console (DuckDB-WASM) as an on-demand tab; its engine loads at runtime from the jsDelivr CDN and degrades gracefully offline. | 4 |
| Markets | [/mercados](https://futuros.xyz/mercados?lang=en) · [/mercados/$iso](https://futuros.xyz/mercados?lang=en) | Screener-style terminal of comparable indicators: ranking, as-of year, index=100, CSV export, watchlist; per-country sheet with IMF WEO. | 4 |
| Compare | [/comparar](https://futuros.xyz/comparar?lang=en) | Head-to-head country comparison on any indicator. | 4 |
| Correlations | [/correlaciones](https://futuros.xyz/correlaciones?lang=en) | Relationships between indicators, with the explicit warning that association ≠ causation. | 4 |
| Similar | [/similares](https://futuros.xyz/similares?lang=en) | Most similar countries by indicator profile. | 4 |
| Index (builder) | [/indice](https://futuros.xyz/indice?lang=en) | Builder for your own composite indices: pick components, weights and normalization (min-max/z) over cited indicators; all 25 countries re-rank live, entirely client-side. | 4 |
| Indices (transparency) | [/indices](https://futuros.xyz/indices?lang=en) | Transparency hub for the published composites (ICF, ISC, IAC, ICR): weight tree and methodology read from the baked files themselves. The ICF (goalpost, `scores.json`) appears on /comparar and in the atlas headline. | 4 · 3 |

## Assistant and intelligence {#asistente-e-inteligencia}

The chat assistant with deterministic grounding and the synthesis rooms. Full detail in [The assistant](./asistente).

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Situation Room | [/sala](https://futuros.xyz/sala?lang=en) | Personalized situation room + cited, grounded chat; top-1 per layer (instability, movement, anomaly, contradiction, forecast, election, attention). | 2 · 3 |
| Intelligence | [/inteligencia](https://futuros.xyz/inteligencia?lang=en) | Hub gathering the analytical surfaces. | 4 |
| Briefing | [/briefing](https://futuros.xyz/briefing?lang=en) | Generated briefing with provenance. | 3 · 4 |
| Summary | [/resumen](https://futuros.xyz/resumen?lang=en) | Printable executive summary. | 3 · 4 |

## Governance and democracy {#gobernanza-y-democracia}

Cited observatories in service of regulators and institutions. The heart of [Pillar 3](../pilares/gobernanza-y-democracia).

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Governance (hub) | [/governance](https://futuros.xyz/governance?lang=en) | Entry point to the governance observatories. | 3 |
| Democratic observatory | [/gobernanza/observatorio](https://futuros.xyz/gobernanza/observatorio?lang=en) · [/gobernanza/observatorio/metodologia](https://futuros.xyz/gobernanza/observatorio/metodologia?lang=en) | Democratic Resilience Index: 3 sub-indices (19 cited indicators: rule of law, anti-corruption, democratic integrity) + backsliding board + public methodology and falsifiability page. | 3 |
| Regulation | [/gobernanza/regulacion](https://futuros.xyz/gobernanza/regulacion?lang=en) | AI and climate law tracker: **2,257 instruments** (2,088 verified, 169 flagged `synthetic` and excluded from the index) over 6 connected catalogues, 10 axes, 25 countries, Regulatory Coverage Index (ICR), temporal layer. | 3 |
| Elections | [/gobernanza/elecciones](https://futuros.xyz/gobernanza/elecciones?lang=en) | Election monitoring by country. | 3 |
| Transparency | [/gobernanza/transparencia](https://futuros.xyz/gobernanza/transparencia?lang=en) | Government transparency and open-data indicators. | 3 |
| Constitutional | [/gobernanza/constitucional](https://futuros.xyz/gobernanza/constitucional?lang=en) | Constitutional frameworks (Constitute) as the base for regulation rooted in the region's own legal traditions. | 3 |
| AI (governance) | [/gobernanza/ia](https://futuros.xyz/gobernanza/ia?lang=en) | AI-governance landscape by country. | 3 |
| Oracle | [/gobernanza/oracle](https://futuros.xyz/gobernanza/oracle?lang=en) | Cited interrogation of the governance corpus. | 3 · 2 |
| Proposals | [/gobernanza/propuestas](https://futuros.xyz/gobernanza/propuestas?lang=en) · /governance/propuestas/$id | Cited policy proposals; each with its own detail page (amendment threads, votes, provenance footer). | 3 |

Every one of these routes also answers under the Spanish alias **`/gobernanza…`** (for example
[/gobernanza/regulacion](https://futuros.xyz/gobernanza/regulacion?lang=en)): it is the same page
served by two paths, not two implementations. `/governance…` remains the canonical route, links
already shared and the assistant's citations point there, so the alias adds access without
breaking anything.

## AGI economy and compute {#economia-agi-y-computo}

The post-AGI decision lens and infrastructure sovereignty. Part of [Pillar 4](../pilares/inteligencia-de-frontera).

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| AGI economy | [/economia-agi](https://futuros.xyz/economia-agi?lang=en) | Post-AGI scarce-complements lens: 6 cited dimensions + capital/net-position sliders + scenario presets. | 4 |
| Compute sovereignty | [/soberania-computo](https://futuros.xyz/soberania-computo?lang=en) | Compute readiness index (power + connectivity + capital) for 25 countries, and the sovereign-stack cost for all 33 CELAC states, with the fiscal, grid and rental comparison. | 4 · 2 |
| Dependency | [/dependencia](https://futuros.xyz/dependencia?lang=en) | Trade and technology dependencies (UN Comtrade), non-aligned posture. | 4 |
| Foresight | [/foresight](https://futuros.xyz/foresight?lang=en) | Prospective scenarios. | 4 |
| Horizon 2035 | [/horizonte-2035](https://futuros.xyz/horizonte-2035?lang=en) | Trajectories toward the 2035 goalposts. | 4 · 3 |

## Pulse and signals {#pulso-y-senales}

Near-real-time movement: anomalies, convergence, instability, social perception.

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Pulse | [/pulso](https://futuros.xyz/pulso?lang=en) | Social pulse by state and country (GDELT + dormant sources). | 4 · 3 |
| Convergence | [/convergencia](https://futuros.xyz/convergencia?lang=en) | σ/β convergence across countries and trajectories. | 4 |
| Instability | [/inestabilidad](https://futuros.xyz/inestabilidad?lang=en) | Instability nowcast. | 3 |
| Triangulation | [/triangulacion](https://futuros.xyz/triangulacion?lang=en) | Cross-checking the same fact across independent sources. | 1 · 4 |
| Movements | [/movimientos](https://futuros.xyz/movimientos?lang=en) | Detection of material changes in the series. | 4 |
| Perception | [/percepcion](https://futuros.xyz/percepcion?lang=en) | Comparative citizen perception. | 3 |

## Priorities and strategy {#prioridades-y-estrategia}

From data to regional decision: priorities, consensus, coalitions.

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Priorities | [/prioridades](https://futuros.xyz/prioridades?lang=en) | Comparative, cited regional priorities. | 3 |
| Strategy | [/estrategia](https://futuros.xyz/estrategia?lang=en) · [/estrategia/regional](https://futuros.xyz/estrategia/regional?lang=en) | Strategic framework and its regional cut. | 3 · 4 |
| Consensus | [/consenso](https://futuros.xyz/consenso?lang=en) | Anonymous Pol.is-style voting (degrades to local if no backend). | 3 |
| Coalitions | [/coaliciones](https://futuros.xyz/coaliciones?lang=en) | Actor-coalition map. | 3 |

## Pilots and financing {#pilotos-y-financiamiento}

Bankable design: pilots, portfolio, instruments, simulations, cases.

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Pilots | [/pilotos](https://futuros.xyz/pilotos?lang=en) · [/pilotos/$slug](https://futuros.xyz/pilotos?lang=en) · [/pilotos/compare](https://futuros.xyz/pilotos/compare?lang=en) · [/pilotos/portfolio](https://futuros.xyz/pilotos/portfolio?lang=en) | Catalog of bankable pilots, per-pilot sheet, comparison and portfolio. | 4 · 3 |
| Submit pilot | [/enviar-piloto](https://futuros.xyz/enviar-piloto?lang=en) · [/enviar-piloto/cola](https://futuros.xyz/enviar-piloto/cola?lang=en) | Pilot-proposal intake and its queue. | 1 · 4 |
| Instruments | [/instrumentos](https://futuros.xyz/instrumentos?lang=en) | Available financing instruments. | 4 |
| Simulations | [/simulaciones](https://futuros.xyz/simulaciones?lang=en) | Financing and costing simulations. | 4 |
| Cases | [/casos](https://futuros.xyz/casos?lang=en) · [/casos/$slug](https://futuros.xyz/casos?lang=en) | Reference cases. | 4 · 3 |

## People {#personas}

The actors of the regional ecosystem, with an influence graph.

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| People | [/personas](https://futuros.xyz/personas?lang=en) · [/personas/$id](https://futuros.xyz/personas?lang=en) | Directory of actor profiles (decision-makers, regulators, private sector, civil society). | 3 · 4 |
| People network | [/personas/red](https://futuros.xyz/personas/red?lang=en) | Baked D3 influence graph (`_graph.json`). | 3 |
| Compare people | [/personas/compare](https://futuros.xyz/personas/compare?lang=en) | Profile comparison. | 3 |

## Climate {#clima}

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Climate action | [/accion-climatica](https://futuros.xyz/accion-climatica?lang=en) | Climate action index (IAC) across 25 countries: mitigation, adaptation, risk (CCKP, ND-GAIN, OpenAQ). | 4 · 3 |

## Data and trust {#datos-y-confianza}

The surfaces that make the platform auditable. Detail in [Provenance and citations](./procedencia) and [Methodology and honesty](./metodologia).

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Contribute | [/contribuir](https://futuros.xyz/contribuir?lang=en) | Data contribution with granular consent and a verifiable provenance receipt; the email is never stored. Core of [Pillar 1](../pilares/fideicomiso-de-datos). | 1 |
| How it works | [/como-funciona](https://futuros.xyz/como-funciona?lang=en) | Technical, visual walkthrough for partners: how we capture, verify, protect and publish data, with a declared status per stage and labs that recompute receipts in the browser. See [How it works](./como-funciona). | 1 |
| Open data | [/datos-abiertos](https://futuros.xyz/datos-abiertos?lang=en) | Public-API download (JSON/CSV/SDMX-CSV/XLSX) under an additive contract. | 1 · 4 |
| Methodology | [/metodologia](https://futuros.xyz/metodologia?lang=en) | The Futuros Protocol: how every figure is built, cited and verified. | 1 · 3 |
| Dictionary | [/diccionario](https://futuros.xyz/diccionario?lang=en) | Glossary of indicators and metrics. | 1 |
| Lineage | [/linaje](https://futuros.xyz/linaje?lang=en) | Data lineage: origin and transformations of every series. | 1 |
| Trust | [/confianza](https://futuros.xyz/confianza?lang=en) | Trust scores and data health per indicator. | 1 · 2 |
| Uncertainty | [/incertidumbre](https://futuros.xyz/incertidumbre?lang=en) | Explicit surface for uncertainty and the vintage of the figures. | 1 |
| Data gaps | [/vacios](https://futuros.xyz/vacios?lang=en) | Public record of what the corpus does **not** hold. When a corpus tool comes back empty the assistant files a ticket; the page lists them ranked by demand, because that ranking is the ingestion queue. Tickets are anonymous: they carry country, axis, empty datasets and missing indicators, never the question. Served by `GET /api/backlog` (see [public API](../dev/public-api#backlog-—-api-backlog)). | 1 · 4 |
| Ontology | [/ontologia](https://futuros.xyz/ontologia?lang=en) | Entity graph of the ecosystem. | 1 · 4 |
| Institutions | [/instituciones](https://futuros.xyz/instituciones?lang=en) | Multilateral interoperability (SDMX/SDG/M49/DCAT) and institutional badges. | 1 · 4 |

## Alerts and calendar {#alertas-y-calendario}

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Alerts | [/alertas](https://futuros.xyz/alertas?lang=en) | Alert subscription with email confirmation (Mailgun), live. The weekly digest is published as JSON (`GET /api/alerts-digest`) and fanned out by the Monday 13:00 UTC cron to configured webhooks only; automatic email delivery is in preparation (roadmap). Degrades to `mailto` if no backend. | 4 · 3 |
| Calendar | [/calendario](https://futuros.xyz/calendario?lang=en) | Calendar of events and releases. | 3 · 4 |

## Embeds {#embeds}

Embeddable, white-label surfaces for external reuse (`CSP frame-ancestors *`).

| Surface | Route | What it does | Pillar |
|---|---|---|---|
| Embed stat / chart / board | [/embed/stat](https://futuros.xyz/embed/stat?lang=en) · [/embed/chart](https://futuros.xyz/embed/chart?lang=en) · [/embed/board](https://futuros.xyz/embed/board?lang=en) | Embeddable card, chart or board, white-labeled via `?accent=&brand=&theme=`; they keep the reconstructed citation. | 4 |
| Embed builder | [/incrustar](https://futuros.xyz/incrustar?lang=en) | Visual generator for the embed code. | 4 |

---

There are also two operator surfaces outside this public index: `/admin/buzon` (pilot intake inbox) and `/admin/inconsistencies` (inconsistency reports).

**Outreach hop (GTM).** `https://futuros.xyz/o/{token}` is a first-party 302, not a page: the token is opaque (UUID); the token→destination map lives in the `OUTREACH_REDIRECTS` env (Data, not the repo); destination allowlist `futuros.xyz` / `docs.futuros.xyz` / `v2.futuros.xyz`. The hop `$identify`s in PostHog with the token as `distinct_id` (`identify_reason=hop_mint`) and emits `hop_redirect` (destination host/path). An optional `OUTREACH_ROSTER` may write name, institution, email or `internal` as person properties, never as the id. It sets the `futuros_o` cookie so a later product visit re-identifies (`identify_reason=client_session`). If the stored destination is one of the static marketing shells (`/`, `/en`, `/pt`), the hop lands on `/atlas` instead, preserving language and query: those shells are served straight from the filesystem and the SPA never boots there, so the visitor could start neither a session nor chat, and `hop_redirect` records the real landing rather than the stored destination. `docs.futuros.xyz` destinations are never rewritten (there is no `/atlas` there) and receive the token via `?o=`. Env shape and 404s: [self-hosting](../dev/self-hosting#outreach-hop).

For the internal details of how all of this gets filled and verified, continue with [The data pipeline](./pipeline-de-datos), [Provenance and citations](./procedencia), [The assistant](./asistente) and [Methodology and honesty](./metodologia).
