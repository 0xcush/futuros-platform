# Pilot archetype authoring spec

You write **one** archetype JSON file to `public/data/pilot-archetypes/<slug>.json`. The schema is in `src/types/pilot.ts` (`PilotArchetype` interface). Read it before starting.

## Project context

Futuros is a regional Latin American AI & frontier-tech blueprint. Pilots are bankable proposals that ground the blueprint in concrete deployments. Each archetype represents a class of pilot (e.g. "AI tutor", "sovereign cloud", "deforestation radar") deployed across multiple LATAM countries. 25 countries × 10 dimensions × diverse archetypes.

Voice and standards (from `CLAUDE.md`):
- Spanish primary; English secondary; Portuguese only if you have time
- Direct, concrete, falsifiable. No bland hedging.
- Every quantitative claim either has a source URL/citation or is marked `[ASSUMPTION]` in context
- Tables, checklists, structured data over prose
- Sovereignty-first framing, non-aligned posture, critical of US/CN/EU dependencies

## Accuracy requirement — non-negotiable

This archetype goes onto a public site that promises "every figure is traceable to its primary reference". You must:

1. **Cite primary sources for every quantitative claim** — World Bank indicator URL, peer-reviewed study DOI, IDB/CAF/CEPAL publication, government statistics agency. Use WebSearch + WebFetch to find them. Do not invent numbers.
2. **Identify real comparable cases** — Estonia X-Road, India Aadhaar, Brazil PIX, Uruguay Plan Ceibal, Costa Rica REDD+, Chile CMF, etc. Each `ComparableCase` entry must be a real program with a real outcome and a real URL you've checked.
3. **Use `verifications[]` to record per-field provenance** — each verification entry pins a field path inside the document to either `verified` (with citation_id), `modeled` (derived from documented methodology), or `draft` (projection / assumption, must be honest).
4. **No placeholder names** — for stakeholder graph nodes, name institutions (e.g., "Ministerio de Educación Chile" / "BID División EDU" / "Plan Ceibal Uruguay"), never persons unless you've verified the office holder.
5. **Currency, time, and units must be explicit** — write "USD 12M (2024)" not "12M". Write "+18% utilización (BID PISA-D 2022)" not "+18%".

If you cannot find a source for a claim within reasonable effort, **omit the claim** or mark it `draft` in the verifications ledger. Better a shorter, more honest archetype than a long unsupported one.

## Research workflow

For each archetype, spend the first 5–10 minutes researching before writing. Search for:

- The closest real-world peer programs in LATAM and globally (e.g., for `ai-tutor`: Khanmigo, Squirrel AI, Plan Ceibal AI Tutor, Brazil MEC's GenAI pilots, IDB's BIDLab education-AI grants)
- Published cost/impact benchmarks (IDB Learning Loss series, World Bank EdTech evidence, McKinsey, CEPAL)
- Recent (≤24 months) policy decisions, RFPs, or funding announcements in target countries
- The 2-3 strongest skeptics — what would peer-reviewed critics say breaks this design at scale?

Use this research to populate the archetype's `comparable_cases`, `regulatory_pathway`, `comparable_cases[].url`, `further_reading[].url`. Embed source URLs liberally; the citation system can register them later.

## JSON shape

All keys optional except `slug`, `name_es`. Aim for an archetype that fills MOST sections — but skip any section where you don't have grounded content.

```jsonc
{
  "slug": "ai-tutor",                       // matches filename
  "name_es": "Tutor IA en español + lenguas indígenas para secundaria",
  "name_en": "AI tutor in Spanish + indigenous languages for secondary education",

  "problem_statement": [
    { "es": "El 51% de estudiantes de 15 años en LATAM no alcanza el nivel mínimo de comprensión lectora (PISA 2022, OECD). En Chile, 32% — la cifra más baja de la región — sigue por debajo del promedio OECD (26%).", "en": "..." },
    { "es": "...", "en": "..." }
  ],

  "mechanism_narrative": [
    { "es": "El tutor IA opera como un asistente del docente, no como un reemplazo. Bajo currícula del ministerio, ...", "en": "..." }
  ],

  "theory_of_change": [
    {
      "kind": "inputs",
      "bullets_es": [
        "USD 21.6M capex (3 años) — BID + CAF + Tesoro",
        "Currícula MINEDUC alineada y firmada",
        "Modelo open-weights (Llama 3.1 70B) en infra regional"
      ],
      "bullets_en": ["..."]
    },
    { "kind": "activities", "bullets_es": [...] },
    { "kind": "outputs", "bullets_es": [...] },
    { "kind": "outcomes", "bullets_es": [...] },
    { "kind": "impact", "bullets_es": [...] }
  ],

  "value_chain": [
    {
      "label_es": "Estudiante usa tutor IA",
      "label_en": "Student uses AI tutor",
      "delta": "60-75% adopción año 2 (Plan Ceibal 2019)",
      "note_es": "Reemplaza ~20 min de tarea pasiva con práctica interactiva"
    },
    { "label_es": "Mejora en aprendizaje", "delta": "+0.18σ PISA-D (BID 2022)", "note_es": "..." },
    ...
  ],

  "stakeholder_graph": {
    "nodes": [
      { "id": "mineduc", "label_es": "Ministerio de Educación", "bucket": "sponsor", "layer": 1, "rationale_es": "Firma convenio marco, asigna currícula" },
      { "id": "bid", "label_es": "BID División Educación", "bucket": "funder", "layer": 2, "rationale_es": "Préstamo concesional + asistencia técnica" },
      { "id": "caf", "label_es": "CAF Educación", "bucket": "funder", "layer": 2 },
      { "id": "unesco", "label_es": "UNESCO LATAM", "bucket": "implementer", "layer": 2 },
      { "id": "teachers", "label_es": "Sindicato docente", "bucket": "civic", "layer": 2 },
      { "id": "ed_priv", "label_es": "EdTech privada local", "bucket": "implementer", "layer": 3 },
      { "id": "students", "label_es": "Estudiantes secundaria", "bucket": "beneficiary", "layer": 3 }
    ],
    "edges": [
      { "from": "bid", "to": "mineduc", "kind": "funds" },
      { "from": "mineduc", "to": "teachers", "kind": "accountable_to" },
      { "from": "teachers", "to": "mineduc", "kind": "blocks" },
      { "from": "ed_priv", "to": "mineduc", "kind": "implements" },
      ...
    ]
  },

  "beneficiaries": [
    { "tier": "direct", "count_es": "432,000 estudiantes/año", "description_es": "Secundaria pública con celular ≥2GB RAM" },
    { "tier": "indirect", "count_es": "~85,000 docentes", "description_es": "Reducción carga corrección automatizada" },
    { "tier": "system", "count_es": "+0.18σ PISA-D meta", "description_es": "Sistema educativo nacional ranking OECD" }
  ],

  "sensitivity": [
    { "factor_es": "Adopción docente (%)", "factor_en": "Teacher adoption (%)", "low_swing_pct": -42, "high_swing_pct": 28 },
    { "factor_es": "Costo de inferencia LLM ($/MTok)", "low_swing_pct": -18, "high_swing_pct": 35 },
    { "factor_es": "Efecto aprendizaje (σ)", "low_swing_pct": -55, "high_swing_pct": 22 },
    { "factor_es": "Tasa de descuento (BID)", "low_swing_pct": -8, "high_swing_pct": 9 }
  ],

  "comparable_cases": [
    {
      "name": "Plan Ceibal AI Tutor",
      "country": "URY",
      "year_started": 2019,
      "outcome_es": "63% adopción semanal en 1,200 escuelas; +0.12σ en matemática (eval. interna 2022)",
      "lesson_es": "Inversión en formación docente (≥80h) precondición; sin ella adopción cae al 18%",
      "url": "https://www.ceibal.edu.uy/",
      "citation_id": "ceibal-impact-2022"
    },
    {
      "name": "Khanmigo (Khan Academy GenAI)",
      "country": "USA",
      "year_started": 2023,
      "outcome_es": "...",
      "lesson_es": "...",
      "url": "https://www.khanmigo.ai/"
    },
    ...
  ],

  "technical_architecture": {
    "nodes": [
      { "id": "lms", "label_es": "LMS escolar", "layer": "interface", "tech_es": "Moodle / Schoology" },
      { "id": "tutor", "label_es": "Capa de tutoría IA", "layer": "compute", "tech_es": "Llama 3.1 70B + RAG curricular" },
      { "id": "data", "label_es": "Lago datos pedagógico", "layer": "data", "tech_es": "Parquet on S3-compatible regional storage" },
      { "id": "audit", "label_es": "Auditoría algorítmica", "layer": "governance", "tech_es": "Plan de auditoría anual (Ley IA Chile 2025)" },
      { "id": "sis", "label_es": "Sistema gestión escolar", "layer": "integration", "tech_es": "SIGE / IEMS APIs" }
    ],
    "edges": [
      { "from": "lms", "to": "tutor", "label": "REST" },
      { "from": "tutor", "to": "data", "label": "Parquet" },
      ...
    ]
  },

  "regulatory_pathway": [
    {
      "step": 1,
      "label_es": "Convenio marco MINEDUC + BID",
      "jurisdiction_es": "Ministerio de Educación + Contraloría",
      "months_eta": 6,
      "status": "yellow",
      "detail_es": "Aprobación del convenio en Consejo Nacional de Educación, financiamiento BID préstamo CL-Lxxxx"
    },
    { "step": 2, "label_es": "Auditoría algorítmica previa", "jurisdiction_es": "...", "months_eta": 4, "status": "yellow", "detail_es": "..." },
    ...
  ],

  "exit_strategy": [
    { "phase": "pilot", "starts_month": 0, "summary_es": "12 colegios, 1 región, evaluación A/B", "owner_es": "BID + MINEDUC", "success_es": "+0.05σ matemática vs control" },
    { "phase": "scale", "starts_month": 18, "summary_es": "Despliegue nacional progresivo", "owner_es": "MINEDUC + EdTech local", "success_es": "60% cobertura secundaria pública" },
    { "phase": "handoff", "starts_month": 48, "summary_es": "Operación 100% pública", "owner_es": "MINEDUC + cooperativa docente", "success_es": "Sostenibilidad fiscal con presupuesto regular" }
  ],

  "monitoring_plan": [
    { "label_es": "Estudiantes activos/mes", "baseline": "0", "year1_target": "120k", "year3_target": "432k", "cadence": "monthly", "owner_es": "MINEDUC", "falsifier_es": "Si <40% son sesiones <5min, considerar inflada" },
    ...
  ],

  "open_questions": [
    "¿La auditoría algorítmica anual es suficiente o se requiere certificación previa por uso?",
    "¿Cómo se manejarán datos de menores bajo el marco GDPR-aligned chileno?"
  ],

  "further_reading": [
    { "label": "BID — Aprendizaje Adaptativo en LATAM (2023)", "url": "https://publications.iadb.org/en/publications/english/document/Adaptive-Learning-in-Latin-America.pdf" },
    { "label": "OECD PISA 2022 LATAM resumen", "url": "https://www.oecd.org/pisa/" }
  ],

  "last_update": "2026-05-20",

  "verifications": [
    { "path": "problem_statement[0]", "status": "verified", "citation_id": "oecd-pisa-2022-lac" },
    { "path": "value_chain[1].delta", "status": "verified", "citation_id": "bid-pisad-2022" },
    { "path": "comparable_cases[0]", "status": "verified", "citation_id": "ceibal-impact-2022" },
    { "path": "sensitivity[0]", "status": "modeled", "note_es": "Derivado de elasticidad documentada en BID PISA-D" },
    { "path": "beneficiaries[0].count_es", "status": "modeled", "note_es": "Población secundaria pública Chile 2024 (INE)" }
  ]
}
```

## Mandatory minimums for each archetype

| Section | Minimum |
|---|---|
| problem_statement | 2 paragraphs ES + EN, citing PISA / WB / IDB / CEPAL where possible |
| theory_of_change | 5 columns (inputs, activities, outputs, outcomes, impact), 3+ bullets each |
| value_chain | 4+ steps with quantified deltas |
| beneficiaries | direct + indirect + system tiers |
| sensitivity | 4+ factors |
| comparable_cases | 3+ real precedents with verified URLs |
| stakeholder_graph | 6+ nodes covering all 6 buckets, 8+ edges |
| technical_architecture | 5+ nodes covering all 5 layers |
| regulatory_pathway | 3+ steps |
| exit_strategy | all 3 phases |
| monitoring_plan | 4+ KPIs with baseline + targets + falsifier |
| further_reading | 4+ links you've actually loaded with WebFetch |
| verifications | one entry per quantitative claim |

## Output

Write the JSON file directly to `public/data/pilot-archetypes/<your-archetype-slug>.json`. Use the Write tool.

After writing, report briefly (≤120 words):
- Which sources you used
- Which sections you wrote at full depth vs which are minimal because you couldn't verify
- Any open questions about the design

Do not edit other files. Do not run commands beyond research (WebSearch, WebFetch, Read).
