# Futuros — Los Cuatro Pilares / The Four Pillars

**Status: canonical.** This document is the single source of truth for the platform's
strategic framing. Every narrative surface (landing, thesis page, methodology, chat
system prompt, docs site, strategy docs) derives from it. Update here first; propagate
second. Date: 2026-07-02. Updated: 2026-08-05 (grant three-pillar frame, Pillar-3
alias, ROADMAP components, Pillar-1 hard-truth corrections).

The four pillars are a **parallel lens** over the platform — a "why/how" thesis layer.
The 10 sectoral pillars (educación, salud, seguridad…) remain the content taxonomy
underneath and are unchanged. To avoid collision with those, the four are always
called **pilares estratégicos** (strategic pillars) or "los cuatro pilares" in copy.

---

## The flywheel (one sentence)

**ES:** Datos aportados con consentimiento y procedencia verificable alimentan un
modelo soberano regional, cuyos resultados fortalecen la gobernanza democrática y
aceleran la frontera tecnológica del sector privado — y ese valor atrae más datos.

**EN:** Consent-based, provenance-verified data feeds a sovereign regional model whose
outputs strengthen democratic governance and accelerate the private-sector frontier —
and that value attracts more data.

**PT:** Dados contribuídos com consentimento e proveniência verificável alimentam um
modelo soberano regional, cujos resultados fortalecem a governança democrática e
aceleram a fronteira tecnológica do setor privado — e esse valor atrai mais dados.

No single audience is privileged: the loop is the story. Each pillar is both an
outcome of the previous one and an input to the next.

```
        ┌──────────────────────────────────────────────────────┐
        │                                                      │
        ▼                                                      │
  1 FIDEICOMISO DE DATOS ──▶ 2 MODELO SOBERANO                 │
    (corpus con procedencia)   (inferencia + pesos propios)     │
                                     │                          │
              ┌──────────────────────┴───────────────┐          │
              ▼                                      ▼          │
  3 GOBERNANZA Y DEMOCRACIA              4 INTELIGENCIA DE FRONTERA
    (reguladores, instituciones)           (sector privado, inversión)
              │                                      │          │
              └────────────── valor + confianza ─────┴──────────┘
                        (más contribuyentes, más datos)
```

---

## Pillar 1 — Fideicomiso de Datos / Data Trust / Fundo de Dados

**Thesis (ES).** Construir el fideicomiso de datos de la región: una infraestructura
de contribución donde instituciones, empresas y personas aportan datos bajo
consentimiento granular y revocable, reciben un recibo de procedencia verificable, y
se convierten en partes interesadas de primera clase — derechos, no propiedad;
compensación inmediata en reputación, no promesas diferidas.

**Key commitments (all falsifiable):**
- Every contribution produces an append-only provenance receipt, verifiable by a
  sha-256 hash over the pledge metadata ({who, what, license, consent, timestamp});
  on-chain-ready, off-chain today. Not cryptographically signed yet: the hash proves
  content integrity and the ledger proves issuance; HMAC/Ed25519 signing is a planned
  upgrade.
- On the `/contribuir` surface, email never enters the ledger or analytics
  (pseudonymous hash only); it is used solely for contact and to verify a revocation.
  Consent purpose-bound and revocable; CARE/LGPD-aware. **Scope note (2026-08-05):**
  this claim holds for `/contribuir` only. Other lead-capture surfaces (`/alertas`,
  `/enviar-piloto`, intro-request buttons) send the raw email to analytics via
  `identifyLead`; do not restate the claim platform-wide.
- **Hard truth (2026-08-05):** pseudonymity is only as strong as the salt. The
  contributor hash depends on `TRUST_ID_SALT` being set in the environment; the
  fallback `DEFAULT_ID_SALT` ("futuros-data-trust-v1", `server/trust/ledger.ts:192`)
  is public in the repo, so without the env var the pseudonymous ids are computable
  by anyone who knows an email. Deployments must set `TRUST_ID_SALT`.
- Contributed data will inherit, once ingested into the corpus, the same build-time
  license-posture gate as every other source: the receipt already records the corpus
  posture its license allows. Today a pledge is a commitment, not an automatic
  ingestion path.
- Long term, stewardship sits with an independent trustee body, not the operator.

**Live surfaces:** `/contribuir` (contribution + receipt ledger, PR #273; Upstash
append-only store). Source registry license gate (`scripts/sources/registry/`).
**Design doc:** `state/DATA_TRUST_AND_SOVEREIGN_LLM.md` (Pillar 1).

**ROADMAP (not built; never present as live):**
- ROADMAP: sensitivity tiering + encryption at rest per tier for contributed records.
- ROADMAP: ZK proof-of-record (prove a record exists in the ledger without revealing it).
- ROADMAP: community notes on contributions (public, attributed context and disputes).
- ROADMAP: charter-defined contributor incentives (compensation rules set by the trust
  charter, not ad hoc by the operator).

## Pillar 2 — Modelo Soberano / Sovereign Model / Modelo Soberano

**Thesis (ES).** Construir un modelo soberano sobre los datos propietarios del
fideicomiso: primero inferencia en la región sobre pesos abiertos detrás de la misma
costura de proveedor (los datos nunca salen de la jurisdicción), después ajuste fino /
destilación cuando el corpus lo justifique. Los hechos viven en RAG con citas
deterministas; los pesos solo aprenden comportamiento — nunca horneamos hechos en el
modelo, porque romperíamos el foso de la procedencia.

**Key commitments:**
- Sovereign inference is a provider toggle (`server/chat/provider.ts` baseURL seam),
  not a rewrite; frontier quality remains the default until eval parity.
- Fine-tune/distill is gated by the existing eval harness (faithfulness/retrieval).
- The moat is the provenance-verified corpus + grounding discipline, not base weights.

**Live surfaces:** chat provider abstraction (`server/chat/provider.ts`), faithfulness
and confidence system (PRs #264/#265), Voyage/BM25 retrieval, eval harness.
**Design doc:** `state/DATA_TRUST_AND_SOVEREIGN_LLM.md` (Pillar 2, phases 3–4).
Sovereign inference itself is a built and tested switch, not the production default.

**ROADMAP (not built; never present as live):**
- ROADMAP: regional adaptation pass (fine-tune/distill for regional behavior, gated by
  the eval harness).
- ROADMAP: ZK inference over encrypted records ("compute without possess" on the most
  sensitive tiers).

## Pillar 3 — Gobernanza y Democracia / Governance & Democracy / Governança e Democracia

**Thesis (ES).** Poner los resultados de los modelos al servicio de la gobernanza
democrática y de los reguladores de la región: observatorios citados de resiliencia
democrática y regulación, monitoreo de elecciones y transparencia, inteligencia
situacional verificable — cada cifra con su fuente, cada alerta auditable. La región
regula desde sus propias tradiciones legales, no con plantillas de EE.UU./UE.

**Alias oficial:** Motor de Gobernanza / Governance Engine / Motor de Governança
(see naming rules below; used in the grant three-pillar frame).

**Live surfaces:** `/governance/observatorio` (Índice de Resiliencia Democrática,
PR #245), `/governance/regulacion` (2,257 instruments in the 2026-07-30 bake, ICR
Coverage Index),
`/governance/elecciones`, `/governance/transparencia`, `/sala` (situation room,
PR #281), `/consenso` (Pol.is), `/prioridades`.

**ROADMAP (not built; never present as live):**
- ROADMAP: end-to-end pilots (a contributed dataset flowing through the trust, the
  model, and an institutional decision, documented as one auditable case).
- ROADMAP: institution-facing API and data feeds (regulators and multilaterals
  consuming the observatories programmatically).

## Pillar 4 — Inteligencia de Frontera / Frontier Intelligence / Inteligência de Fronteira

**Thesis (ES).** Dar al sector privado la inteligencia para acelerar la frontera en
América Latina: terminal de mercados e indicadores comparables, exploración y análisis
BI con procedencia determinista, lentes de economía post-AGI y soberanía de cómputo —
la capa de decisión que convierte datos verificados en inversión y despliegue de
tecnología de frontera.

**Live surfaces:** `/mercados` (+ `/mercados/$iso`, IMF WEO screener), `/explorar`,
`/movimientos`, `/alertas` + embed boards, `/economia-agi`, `/soberania-computo`,
`/dependencia`, chat BI tools (SQL console, forecasts, discoveries, MCP server,
public API `public/api/v1/**`).

---

## How the pillars reinforce each other (the loop, spelled out)

1 → 2: The trust grows the only asset that matters for a regional model — a
provenance-verified, license-clean corpus nobody else has.
2 → 3: A sovereign model means regulators consume intelligence whose data, weights,
and inference sit inside the region's jurisdiction — auditable end to end.
2 → 4: The same model powers the private-sector decision layer; provenance makes the
intelligence bankable (a cited figure is an investable figure).
3 + 4 → 1: Institutions that rely on the outputs become contributors; firms that
profit from the intelligence pay into the flywheel with data and fees. Value and
credibility recruit the next cohort of contributors.

## Marco de presentación: tres pilares en landing y nav (2026-08-29)

Superficies de primera visita (landing + nav compartida) presentan **tres pilares
estratégicos**. Los diez ejes sectoriales son taxonomía de contenido, no un
cuarto pilar. Override de producto sobre el marco de grant de 2026-08-05:

| Pilar en landing / nav | Qué agrupa |
|---|---|
| 1. Fideicomiso de Datos | Pilar 1 (trust) |
| 2. Inteligencia y frontera | Pilar 4 + la costura de inferencia soberana (Pilar 2 como seam, no pilar aparte en esta superficie) |
| 3. Gobernanza y Democracia | Pilar 3 |

El documento canónico de cuatro pilares sigue existiendo para el flywheel interno
y `/pilares` puede desglosar la costura soberana; la landing y el nav no
reintroducen un cuarto pilar ni el marco grant “Motor de Gobernanza” sin
señalarlo.

## Marco de presentación del grant: tres pilares (2026-08-05)

Para propuestas de financiamiento (grants, LOIs, presentaciones a fundaciones), la
plataforma se presenta como **tres pilares**. Es un marco de presentación, no un
cambio de canon: el canon de plataforma sigue siendo los cuatro pilares de este
documento, y este marco es una proyección de los cuatro sobre tres.

| Pilar del grant | Pilares de plataforma que agrupa |
|---|---|
| 1. Fideicomiso de Datos / Data Trust | Pilar 1 |
| 2. Modelo Soberano / Sovereign Model | Pilar 2 |
| 3. Motor de Gobernanza / Governance Engine | Pilar 3 + la capa de decisión del Pilar 4 |

En este marco, el Pilar 4 "Inteligencia de Frontera" se reposiciona como la **vía de
salida hacia el sector privado dentro del Motor de Gobernanza**: la misma capa de
decisión (mercados, BI, alertas, API pública) presentada como el track privado del
motor, junto al track institucional (observatorios, reguladores). Nada del Pilar 4
desaparece; cambia el agrupamiento, no el contenido ni el orden causal del ciclo.

Reglas de uso:
- Landing + nav compartida: **tres pilares** (Fideicomiso · Inteligencia y frontera · Gobernanza y Democracia). Los 10 ejes no son un cuarto pilar.
- `/pilares` y docs de estrategia pueden desglosar la costura soberana (Pilar 2) como seam bajo Inteligencia.
- Materiales de grant: tres pilares, con "Motor de Gobernanza / Governance Engine"
  como nombre del tercero cuando se use el marco grant 2026-08-05.
- Nunca mezclar los marcos en una misma superficie sin señalarlo.

## Naming rules for copy

- ES: "los cuatro pilares estratégicos" — Fideicomiso de Datos · Modelo Soberano ·
  Gobernanza y Democracia · Inteligencia de Frontera.
- EN: Data Trust · Sovereign Model · Governance & Democracy · Frontier Intelligence.
- PT: Fundo de Dados · Modelo Soberano · Governança e Democracia · Inteligência de
  Fronteira.
- **Official alias for Pillar 3:** Motor de Gobernanza (ES) / Governance Engine (EN) /
  Motor de Governança (PT). Valid on any surface; mandatory in grant materials (see
  the three-pillar frame above).
- Never call them "pillars 1–10" or mix with sectoral pillars; ordinal order is fixed
  (trust → model → governance → frontier) because it is the causal order of the loop.
- Voice: direct, concrete, falsifiable; no aspirational claims without a mechanism.
