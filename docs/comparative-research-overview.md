# Futuros — Comparative Research & Enhancement Overview

*What the world's best wellbeing-governance, digital-democracy, DPI, and data-foresight initiatives teach us — and how to apply each to Futuros.*

**Compiled:** 2026-06-15 · **Status:** strategy input, not yet a build plan · **Voice:** falsifiable, cited. Every external claim carries a source; uncertain figures are flagged inline.

---

## 0. Executive summary

Futuros today is a **mature, read-only observatory + blueprint**: 25 countries × 10 pillars, ~1,589 cited sources, composite/convergence indices, 1,549 personas, 338 bankable pilots, 80+ case studies, a regulatory/law observatory, compute-sovereignty and AGI-economy lenses, and an AI chat. It is strong on **input data** and **provenance**, and comparatively silent on three things its peers do well:

1. **Participation & consensus** (Taiwan / Audrey Tang) — it has no deliberation layer.
2. **Decision tooling** (Bhutan GNH screen, NZ Wellbeing Budget) — it describes, it doesn't yet *screen policies* or let users *re-weight* the world.
3. **Futures** (Finland, UK foresight, Dubai) — it targets **2035** but has no scenarios/backcasting module.

The single highest-leverage moves, in order: **(1)** a user-weightable composite (OECD-BLI mechanic), **(2)** an AI policy/pilot **screening agent** (Bhutan + NZ + UK "Humphrey"), **(3)** a **2035 scenarios/foresight** module (UK Futures Toolkit + Finland's mandated cycle), **(4)** a **dependency/spillover index** (SDG spillover + your existing sovereignty framing), and **(5)** a bounded **Pol.is-style consensus layer** anchored to specific policy choices (Taiwan). Each maps onto routes that already exist.

---

## 1. Where Futuros stands today (baseline)

| Capability | Status | Route(s) |
|---|---|---|
| Multidimensional atlas (25 countries, 10 pillars, ADM1 drill-down) | Solid | `/atlas`, `/comparar` |
| Cited indicators + deep-link provenance + falsification log | Solid | `/metodologia`, `citations.json`, `falsifications.json` |
| Composite + convergence (σ/β) + sovereignty/AGI/climate lenses | Solid | `/convergencia`, `/soberania-computo`, `/economia-agi`, `/accion-climatica` |
| Personas (1,549) + influence graph + readiness/mandate windows | Solid | `/personas`, `/personas/red` |
| Bankable pilots (338) w/ theory-of-change, risk, financing | Solid | `/pilotos`, `/pilotos/$slug`, `/pilotos/portfolio` |
| Case library (80+), governance institutional design, regulatory observatory | Solid | `/casos`, `/governance/*` |
| Forecast scoreboard (Brier-scored) | Built, **not in main nav** | `/foresight` |
| AI chat (dual-provider) | Live | `/api/chat` |
| **Participation / consensus / deliberation** | **Missing** | — |
| **User-weightable indices** | **Missing** | — |
| **Policy/pilot screening tool** | **Missing** | — |
| **2035 scenarios / foresight module** | **Missing** | — |
| **Data download / API per figure** | **Missing/thin** | — |

---

## 2. Comparator-by-comparator: lessons & concrete applications

### 2.1 Taiwan — Audrey Tang, vTaiwan, Join, Pol.is, g0v

**What it is.** A civic-tech ecosystem that turned consultation into infrastructure. **Pol.is** clusters citizens by their agree/disagree/pass votes on short statements (PCA + k-means, **no replies**) and surfaces *bridging* statements that win agreement *across* clusters — "rough consensus." **vTaiwan** (~26 cases, ~200k participants; flagship: Uber regulation) and the official **Join** platform (>10M visitors; a **5,000-signature petition triggers a mandatory government response**) operationalize it. **g0v** is a "fork-the-government" hacker community (2020 Mask Map → 130+ apps on open data). Tang practiced **radical transparency** (all meetings published) and **"humor over rumor"** anti-disinformation.
*Sources:* compdemocracy.org/case-studies/2014-vtaiwan, join.gov.tw, en.wikipedia.org/wiki/Pol.is, anthropic.com/news/collective-constitutional-ai.
*Honest caveats:* output is **consultative, not binding**; vTaiwan went largely dormant after 2018; participants skew young/educated/male; "80% led to action" is self-reported and conflates "responded" with "enacted."

**Apply to Futuros:**
- **Bounded Pol.is consensus layer** on `/governance/propuestas` — each conversation anchored to a *specific* indicator/policy choice already on the platform (e.g., "How should CELAC prioritize compute-sovereignty investment?"), reusing the exact Pol.is design (short statements, agree/disagree/pass, no replies, live cluster map). Pol.is is open-source (AGPL).
- **Beat Pol.is's labor bottleneck with your agents** — wire the AI chat into a Sensemaker / "Talk to the City"–style summarizer that turns each consensus map into a **cited, Spanish-primary briefing paragraph** (EN/PT parity). This is the natural fusion of your data + agent layers.
- **Borrow Join's binding threshold, scaled:** any consensus topic crossing a participation threshold earns a **formal, sourced response folded into the next CELAC/IDB briefing.** A guaranteed response loop is what separates participation from theater.
- **Pilot quadratic voting on `/enviar-piloto`** — give stakeholders a fixed point-budget to express *intensity* across candidate pilots (QV is the *deployed* Tang mechanism; QF is experimental, defer it).
- **Do NOT copy:** personalizing around one figure (durability risk); pretending consultative output binds sovereign states; ignoring representativeness — *label every consensus map "what this stakeholder set agrees on," never "what the region wants."* Your users skew elite/technocratic harder than Taiwan's did.

### 2.2 Bhutan — Gross National Happiness + Gelephu Mindfulness City

**What it is.** GNH is a **multidimensional, decomposable index**: 4 pillars → 9 equally-weighted domains → 33 indicators, aggregated with the **Alkire-Foster dual-cutoff method** (a per-indicator *sufficiency* threshold + a cross-domain cutoff: "happy" if sufficient in ≥66% of weighted indicators; objective indicators weighted heavier than subjective). Index: 0.743 (2010) → **0.781 (2022)**. The **GNH Policy Screening Tool** (2008) scores every new policy against GNH criteria before approval — it screened **out** WTO accession and tightened mining. **Gelephu Mindfulness City** is a legally-autonomous Special Administrative Region (own Basic Law, ~2,500 km², BIG masterplan, 100% renewable, 8 sectors) — a charter-city pilot of a development philosophy at jurisdictional scale.
*Sources:* ophi.org.uk/gross-national-happiness, bhutanstudies.org.bt, gmc.bt.
*Honest caveats:* youth unemployment ~29% + mass outmigration sit awkwardly beside a rising happiness score (an index that drifts from lived reality loses credibility); GNH's serene image deflected scrutiny from the 1990s Lhotshampa expulsion; GMC's crypto-heavy financing claims are promotional/unaudited.

**Apply to Futuros:**
- **Add an Alkire-Foster "sufficiency" index alongside the goalpost composite.** A goalpost index *ranks*; AF *diagnoses* — it's fully decomposable, so you can show *which domains* and *which subnational groups* drive a country's score. This is exactly what your ADM1 atlas and "binding-constraint per country" framing (already in `/soberania-computo`) want.
- **Build a "GNH-style policy/pilot screening agent"** — the single most differentiated borrow (see also §2.3, §2.6). Score a proposed policy/pilot across pillars + generations, "positivo/neutral/negativo" per pillar, **with citations and explicit, published scoring criteria** (Bhutan's opacity here is a documented weakness). Extends your coherence-checker/kpi-auditor pattern. Treat as decision-support, never a rubber stamp ("window dressing" is GNH's failure mode).
- **Map GMC's charter-city template onto `/pilotos`** — pair each pilot with (a) a **governance/regulatory carve-out** (a regime, not just a project), (b) a **named financing stack**, and (c) a **specific renewable-energy path** — directly satisfying the house rule "don't promise compute sovereignty without a specific renewable + financing path."
- **Reputational guardrail:** keep the index *exposing* rights/governance deficits (you have justice + governance pillars), never a gloss a sponsoring state can hide behind.

### 2.3 Beyond-GDP wellbeing governance — NZ, Wales, OECD BLI, SPI, WEGo, Iceland

**What it is.** A family of "measure what GDP misses + wire it into decisions" frameworks. **NZ Living Standards Framework** → the world's first **Wellbeing Budget (2019)**: spending bids scored across economic/social/environmental/cultural dimensions with an intergenerational "four capitals" lens. **Wales' Well-being of Future Generations Act (2015)**: statutory duty on ~44 public bodies toward 7 goals via "5 ways of working," policed by an independent **Future Generations Commissioner**. **OECD Better Life Index**: a **user-weightable** 11-dimension composite that *deliberately publishes no single ranking*. **Social Progress Index**: ~57 outcome indicators, **GDP excluded by design**, with peer-cohort scorecards scaling national → ADM1 (5,570 Brazilian municipalities). **WEGo**: a soft peer-learning network (Scotland, Iceland, NZ, Wales, Finland + Canada).
*Sources:* treasury.govt.nz (LSF), futuregenerations.wales, oecdbetterlifeindex.org, socialprogress.org/methodology.
*Honest caveats:* equal-weighting is arbitrary and small weight changes swing rankings (almost any country can be made #1 — arXiv 1608.04556); NZ's budget wasn't a hard allocation rule and was COVID-interrupted; Wales' commissioner has weak enforcement teeth.

**Apply to Futuros:**
- **User-weightable composite (highest-leverage, lowest-risk).** Let visitors slide 0–10 weights across the 10 pillars and recompute live, with a shareable `?weights=` URL (you already do `?country=` state on `/economia-agi`). Per the BLI lesson, **never publish one hard ranking as truth** — show how the ranking *moves*. Lets a head of state see their country under *their own* priorities; defuses "who decided the weights."
- **Intergenerational / "Futuras Generaciones" lens.** Reframe existing indicators as **stocks/capitals** (natural, human, social, technological-sovereignty) and project trajectories onto the 2035 frame (you already have σ/β convergence). Operationalizes Wales' "long-term + prevention" without legislation — and directly serves the 2035 mandate.
- **SPI discipline:** tag pillars as "needs / foundations / opportunity" so the observatory reads as a development *ladder*; benchmark each country against ~15 income peers (relative scorecards beat flat "ranked #18").
- **Budget/policy-screening tool** (converges with §2.2, §2.6) — the leap from *dashboard* to *decision* that NZ and Bhutan both made.
- **Avoid:** a single authoritative composite ranking (robustness problem); buried weighting choices (make them visible/user-controlled); over-claiming impact (even NZ's flagship had mixed results).

### 2.4 Digital Public Infrastructure — Estonia, India Stack, Singapore, UAE, Rwanda, GovStack

**What it is.** National "stacks" for identity, payments, and data exchange. **Estonia X-Road**: a *decentralized, no-central-database* interoperability layer (open-source MIT, ~2.2B transactions/yr), + the **once-only principle** + **data embassies** (sovereign continuity abroad). **India Stack**: Aadhaar + UPI (228B transactions in 2025) + DigiLocker; account ownership 35%→80% — exported open-source as **MOSIP**. **Singapore**: GovTech in-house engineering + Singpass + the open-source **AI Verify** governance *testing toolkit* and Model AI Governance Framework. **UAE**: first AI Minister, National AI Strategy 2031, sovereign LLMs + massive (US-chip-dependent) compute. **GovStack**: open, composable "building blocks" with published specs.
*Sources:* ria.ee/X-tee, mosip.io, imda.gov.sg, govstack.global.
*Honest caveats:* India's Aadhaar = a centralized DB → documented biometric-exclusion denials and deaths; Singapore's TraceTogether "bait-and-switch" (COVID data → police); UAE's sovereignty paradox (depends on US chip licenses); Estonia's ROCA vendor flaw cancelled ~750k ID-cards; Estonia's GDP-savings figures are unaudited.

**Apply to Futuros:**
- **Advocate a federated, open-standard backbone — not a central database.** A **"LatAm X-Road profile"** (or GovStack specs) as the regional interoperability standard, explicitly contrasted with Aadhaar-style honeypots. Fits your registry-as-data architecture and sovereignty-first voice.
- **Add a "stack sovereignty" scorecard** beside the compute-sovereignty index — rate each DPI layer (ID, payments, data exchange, AI/compute) on: open-source? regionally governed? forkable? single-vendor exposure? Makes non-alignment *measurable*, not rhetorical.
- **Shared regional DPI is the LatAm-specific multiplier** — no single state has Estonia's cohesion or UAE's capital; the leverage is *pooling*: shared ID/interop specs, a cross-border payments rail (federate Pix/SPEI; UPI proves it crosses borders), and **collective compute procurement** to negotiate chip/cloud access from regional strength. This is the concrete answer to US/China/EU dependency.
- **Build a LatAm-native AI governance framework** (start from AI Verify, *adapt* from LATAM constitutional traditions + informal-economy realities + LGPD/Ley Federal) — with **exclusion auditing as a first-class test** (India's denials are the cautionary spec). Surface in `/governance/ia`.
- **Three primitives to surface as recommendations:** data embassies (regional continuity), once-only principle (efficiency + data minimization), regulatory sandboxes (feed the pilot pipeline).

### 2.5 Best-in-class data platforms — OWID, Gapminder, SPI, SDG Index

**What it is.** **Our World in Data**: per-figure **provenance panels**, dual "how to cite," CSV/JSON/API on *every* chart, and a two-tier **Grapher → Data Explorer** model (one multi-indicator dropdown UI per topic). **Gapminder**: animated time-slider bubble charts, Dollar Street, and a **misperception pre-test** ("people score worse than chimps") *before* showing the data. **SDG Index**: traffic-light + trend-arrow scorecards, distance-to-goalpost normalization, and a **Spillover Index** (how a rich country's footprint undermines *others'* goals).
*Sources:* ourworldindata.org/about, gapminder.org, dashboards.sdgindex.org.
*Honest caveats:* OWID/Gapminder carry an optimism/progress-as-destiny bias (show negative trends honestly); equal-weight SDG aggregation lets strong goals mask failing ones.

**Apply to Futuros:**
- **OWID-style Explorer + universal download.** One multi-indicator dropdown explorer per pillar (e.g., a "Soberanía" explorer roaming compute/power/capital indicators), plus **CSV + JSON + API on every figure** with dual "Cómo citar" (Futuros + upstream). Converts "charts to look at" into "data to *use*" — and deepens falsifiability. You already have the citation layer; this is the natural next step.
- **Gapminder misperception pre-test** — before a head-of-state/IFI user enters a pillar, a 3-question "¿qué tan bien conoce su país?" quiz surfaces their gap, then reveals cited reality. High-impact, low-build, exactly on-brand for "direct, falsifiable."
- **Animated time-slider** on the convergence/trajectory views; group countries by income *level*, not name.
- **Show component-level reds and honest negative trends** — don't let a feel-good aggregate paper over failing sub-indicators (the universal critique of every composite here, and Bhutan's lived-reality gap).

### 2.6 Government foresight units + AI-for-policy — Finland, UK, Singapore, Dubai, UNDP, Nesta

**What it is.** Institutions that make long-term thinking *durable*. **Finland's Committee for the Future**: a *permanent parliamentary* foresight committee — each government must submit a quadrennial **Report on the Future** (~20-yr horizon) and Parliament formally responds. **UK Futures Toolkit**: Three Horizons (H1/H2/H3), axes-of-uncertainty 2×2, backcasting, wind-tunnelling (stress-test policy against scenarios). **Singapore CSF**: Scenario Planning Plus + weak-signal scanning. **Dubai Future Foundation**: foresight made physical + the annual Global 50. **UNDP Accelerator Labs** (~91 labs): surface *existing grassroots/informal-economy* innovation over imported fixes. **Nesta**: challenge prizes + a 5-level **Standards of Evidence** ladder. **AI-for-policy:** the UK's **"Humphrey"** suite analyzes public consultations "1,000× faster"; Pol.is/Decidim/Make.org cluster opinion.
*Sources:* eduskunta.fi, gov.uk Futures Toolkit (Ed.2, 2024), csf.gov.sg, nesta.org.uk, globalgovernmentforum.com (Humphrey).
*Honest caveats:* most foresight units are consultative/non-binding; UK horizon-scanning was called an "echo chamber"; LLMs foster conformity and confident-but-wrong output — keep human-in-the-loop + multi-model sourcing.

**Apply to Futuros:**
- **Ship a 2035 Scenarios / Foresight module (the biggest single gap).** You target 2035 with no futures layer. Adopt the Toolkit primitives concretely: **Three Horizons** (H1 dependency status quo → H2 transition → H3 sovereign LATAM frontier-tech), **axes-of-uncertainty 2×2** per pillar/country, **backcasting** from 2035 KPI goalposts to today's pilots. Let the AI chat *generate and wind-tunnel* scenarios — stress-test each pilot against 3–4 futures.
- **Wire `/foresight` into main nav** — it's built and Brier-scored but undiscoverable. Foresight is on-brand; surface it.
- **AI-agent briefing generation, Humphrey-style** — extend the chat into a Consult-style pipeline that auto-drafts per-country/per-pillar head-of-state briefings and consultation summaries from the cited data layer, human-in-the-loop, with explicit provenance (serves the parent repo's autonomous briefing daemon).
- **Institutional framing for credibility** — frame the blueprint around a *mandated recurring futures cycle* (Finland's report→response), and adopt a **Standards-of-Evidence ladder** for pilot claims (operationalizes "every X% impact needs a model or benchmark"). Borrow UNDP's discipline of surfacing *existing* LatAm/informal-economy innovation, not imported fixes.

### 2.7 Direct LatAm/Global-South peers — fAIr LAC, eLAC, national strategies, LatamGPT, Costa Rica, Rwanda, Estonia-export

**What it is (the field Futuros must differentiate from).** **IDB fAIr LAC+** (responsible-AI hubs; flagship: Jalisco retinopathy screening 6mo→8wk) — but thin documented impact beyond it and Big-Tech-funded. **CAF** funds digital transformation at scale (~US$2.77bn 2019-24) but has no ring-fenced AI flagship. **eLAC2026** (CEPAL) pivoted to "concrete projects" — an admission prior cycles under-delivered. **National strategies:** Brazil leads (PBIA 2024-28 ≈ US$4bn + sovereign compute); Chile/Uruguay/Colombia follow; Mexico lags; **no LatAm country has an enacted comprehensive AI law (June 2026).** **LatamGPT** (CENIA Chile, launched Feb 2026): a *sovereignty* LLM that v1.0 runs on AWS atop Meta Llama — the sovereignty paradox in miniature. **Costa Rica**: durability case (army→social spending; ~98.6% renewable) — institutions outlast programs. **Rwanda**: real small-scale wins (Zipline) but developmental authoritarianism — *not* replicable for a rights-respecting, non-aligned initiative. **Estonia** exports X-Road; IDB itself frames it as "adapt, not copy."
*Sources:* fairlac.iadb.org, cepal.org/eLAC, intellinews.com (LatamGPT), iadb.org (Estonia lessons).
*Honest caveats:* no public consolidated budgets for fAIr LAC / CAF's AI line / several national strategies; post-Feb-2026 legislative statuses move fast.

**Differentiation for Futuros (what peers get wrong → your edge):**
1. **Declarations outrun delivery** (eLAC, CELAC). Futuros' edge is the opposite posture — a falsifiable, cited observatory tracking *real* 2035 outcomes. Lean into measurement nobody else owns.
2. **The sovereignty paradox** — nearly every "sovereign AI" effort runs on US/Chinese capital, cloud, or models. Futuros is differentiated *only if credible*: name dependencies honestly (your data does) and route toward owned compute + renewable power + diversified financing.
3. **Financing-at-scale is the divider** — the only all-fronts shipper (Brazil) has ring-fenced money + owned compute + a statutory home. Futuros is a blueprint, not a balance sheet, so its credible role is the **bankable-pilot + capital-routing layer** pointing IDB/CAF/PJMF money at de-risked, costed projects — not competing for grants.
4. **Parallel-build is the cardinal sin** (Smart Africa's 3 overlapping frameworks). **Explicitly de-conflict with fAIr LAC, eLAC, and national strategies — position as the connective intelligence layer *above* them** (cross-country, cited, sovereignty-scored), not a rival body.

**Credibility partnerships to pursue:** IDB/fAIr LAC+ (de-risking/co-financing channel + named stakeholder); **Patrick J. McGovern Foundation** (~US$76M/yr; 2025 thesis "public institutions must build the AI architecture" ≈ Futuros' thesis — the lead philanthropic-capital prospect); register sovereignty-first tools/datasets as **Digital Public Goods**; adopt **Oxford Insights GARI** + **ECLAC ILIA** as external KPI benchmarks so the index is *triangulated, not self-graded*; cite **UNESCO RAM** as the ethics floor while differentiating on enforcement-*tracking*.

---

## 3. Cross-cutting themes

1. **Move from describing to deciding.** Every standout (NZ budget, Bhutan screen, UK wind-tunnelling, Humphrey) closes the loop from data → a decision artifact. Futuros' biggest opportunity is the **policy/pilot screening agent** + **user-weightable composite** + **2035 backcasting** — three flavors of the same leap.
2. **Make weighting and provenance user-visible, never hidden.** The universal failure of composite indices is opaque/arbitrary weights. Your provenance discipline already leads the field; extend it to *every analytical choice* (weights, scenario assumptions, who proposed a consensus topic).
3. **Sovereignty = open + forkable + regionally-governed, not autarky.** The clean line across X-Road/MOSIP/AI Verify/GovStack (sovereign) vs UAE chip-dependence / Aadhaar centralization (not). Make it a *scorecard*.
4. **Pool to win.** No single LatAm state has the scale; the regional connective layer (shared DPI, collective compute procurement, cross-country consensus) is Futuros' unique strategic position.
5. **Falsifiability is the moat.** Peers issue declarations and self-grade. Futuros tracks real outcomes, cites everything, logs corrections, and triangulates against external benchmarks. Protect this — it's what makes the platform credible to heads of state *and* skeptics.
6. **Surface the criticisms as design requirements.** Exclusion (India), surveillance bait-and-switch (Singapore/Rwanda), vendor lock-in (UAE), unaudited claims (Estonia), index-vs-reality drift (Bhutan), input-not-output theater (vTaiwan). Each is a spec for what to do differently — and on-brand for the house voice.

---

## 4. Prioritized enhancement roadmap

Ranked by leverage ÷ effort. "Effort" is rough engineering size; all assume the existing data layer.

| # | Enhancement | Source inspiration | Effort | Why now |
|---|---|---|---|---|
| **1** | **User-weightable composite** (`?weights=` URL, live recompute, "ranking moves" view; never one hard rank) | OECD BLI | **S** | Highest leverage/lowest risk; reuses composite-score lib + `?country=` pattern |
| **2** | **AI policy/pilot screening agent** (score across pillars + generations, cited, published criteria) | Bhutan GNH screen + NZ budget + UK Humphrey | **M** | The "describe → decide" leap; extends coherence-checker; killer demo for heads of state |
| **3** | **2035 Scenarios / Foresight module** (Three Horizons, 2×2, backcasting; AI wind-tunnels pilots) + wire `/foresight` into nav | UK Futures Toolkit + Finland | **M–L** | Closes the glaring 2035-with-no-futures gap |
| **4** | **Dependency / Spillover + "stack sovereignty" scorecards** | SDG Spillover + Estonia/MOSIP/AI Verify | **M** | Operationalizes non-alignment as measurable; companion to `/soberania-computo` |
| **5** | **OWID-style Explorers + CSV/JSON/API + dual "Cómo citar"** | Our World in Data | **M** | Turns observatory into reusable data infrastructure; deepens falsifiability |
| **6** | **Bounded Pol.is consensus layer** (anchored to specific choices) + agent summarizer + response-loop commitment | Taiwan vTaiwan/Join/Pol.is | **L** | Adds the missing participation dimension; biggest new capability |
| **7** | **Intergenerational "Futuras Generaciones" / four-capitals view** | Wales FGA + NZ LSF | **M** | Reframes existing indicators as stocks; serves 2035 mandate |
| **8** | **Gapminder misperception pre-test** ("¿qué tan bien conoce su país?") | Gapminder | **S** | Low-build, high-impact engagement hook for elite users |
| **9** | **Alkire-Foster sufficiency index** (decomposable, diagnostic) alongside goalpost composite | Bhutan GNH / OPHI | **M–L** | Diagnoses binding constraints by domain × subnational group |
| **10** | **Standards-of-Evidence ladder** for pilot claims + quadratic voting on `/enviar-piloto` | Nesta + Taiwan QV | **S–M** | Operationalizes "every claim needs a model/benchmark"; better pilot prioritization |

**Suggested first sprint:** #1 + #2 + #8 — together they convert Futuros from a thing you *read* into a thing heads of state *use to decide*, and they're all Small/Medium reusing existing libs. #3 and #4 are the next, more strategic wave.

---

## 5. Source appendix (primary references)

- **Taiwan:** compdemocracy.org/case-studies/2014-vtaiwan · join.gov.tw · en.wikipedia.org/wiki/Pol.is · anthropic.com/news/collective-constitutional-ai · plurality.net
- **Bhutan:** ophi.org.uk/gross-national-happiness · bhutanstudies.org.bt · gnhcentrebhutan.org · gmc.bt
- **Wellbeing governance:** treasury.govt.nz (LSF + Wellbeing Budget 2019) · futuregenerations.wales · oecdbetterlifeindex.org · socialprogress.org/methodology · weall.org/wego
- **DPI:** ria.ee (X-Road) · mosip.io · uidai.gov.in · imda.gov.sg (AI Verify) · govstack.global · u.ae (AI Strategy 2031)
- **Data platforms:** ourworldindata.org/about · gapminder.org · dashboards.sdgindex.org
- **Foresight:** eduskunta.fi (Committee for the Future) · gov.uk Futures Toolkit Ed.2 (2024) · csf.gov.sg · dubaifuture.ae · undp.org Accelerator Labs · nesta.org.uk · globalgovernmentforum.com (Humphrey)
- **LatAm peers:** fairlac.iadb.org · cepal.org/eLAC · intellinews.com (LatamGPT) · iadb.org (Estonia lessons) · mcgovern.org · oxfordinsights.com (GARI 2025)

*Uncertainty flags (do not cite as hard fact without re-verification):* vTaiwan "26 cases / 80% action" (self-reported); GNH screening exact scoring scale; GMC crypto-financing claims (promotional); Estonia GDP-savings + India DBT savings (disputed/unaudited); no public consolidated budgets for fAIr LAC / CAF AI line; fast-moving post-2026 legislative statuses.
