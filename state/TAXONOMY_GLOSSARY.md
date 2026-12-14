# Futuros — Glosario taxonómico canónico / Canonical taxonomy glossary

**Status: canonical.** Single source of truth for what the 10 sectoral units are
*called*, in ES/EN/PT, and for the noun used to refer to the concept. Created
2026-08-13 to close audit findings **T-1** (four different English labels for
`trabajo-economia`) and **T-3** (six different nouns for the same concept).

Update here first; propagate second. The machine-readable authority is
`src/data/parameters.ts` — this document explains it and rules on the copy that
surrounds it.

---

## 1. The concept noun: EJE / AXIS / EIXO

| lang | singular | plural |
|------|----------|--------|
| ES | eje | ejes |
| EN | axis | axes |
| PT | eixo | eixos |

Decision of Juandi + Marcus, 2026-08-13 call. It **supersedes** every other noun
previously used for these ten units:

- ~~dimensión / dimension / dimensão~~
- ~~pilar / pillar / pilar~~ (when it means one of the ten — see §4)
- ~~parámetro / parameter~~ (the field name `parameter_*` and the slug key stay;
  the *user-facing word* does not)

The data key stays `parameter` / `parameter_primary` / `PARAMETER_SLUGS`
everywhere in code and JSON. This ruling is about copy, not schema — renaming
the wire format is a different, much larger and unfunded change.

---

## 2. The ten ejes

`abbrev` is the chip / radar-vertex form: one word, always the most salient noun
of `name` and always a substring of it, so the short and long labels read as the
same eje. `short` is a one-line descriptor — it describes the eje, it never
names it, and it must not be used where a name is expected.

| slug | ES name | EN name | PT name |
|------|---------|---------|---------|
| `salud` | Salud | Health | Saúde |
| `educacion` | Educación | Education | Educação |
| `trabajo-economia` | **Trabajo y Economía** | **Work and Economy** | **Trabalho e Economia** |
| `seguridad` | Seguridad | Security | Segurança |
| `justicia-estado-derecho` | Justicia y Estado de Derecho | Justice and Rule of Law | Justiça e Estado de Direito |
| `medio-ambiente-clima` | Medio Ambiente y Clima | Environment and Climate | Meio Ambiente e Clima |
| `infraestructura` | Infraestructura | Infrastructure | Infraestrutura |
| `innovacion-soberania-tecnologica` | Innovación y Soberanía Tecnológica | Innovation and Technological Sovereignty | Inovação e Soberania Tecnológica |
| `cohesion-social-inclusion` | Cohesión Social e Inclusión | Social Cohesion and Inclusion | Coesão Social e Inclusão |
| `gobernanza-democratica` | Gobernanza Democrática | Democratic Governance | Governança Democrática |

| slug | ES abbrev | EN abbrev | PT abbrev |
|------|-----------|-----------|-----------|
| `salud` | Salud | Health | Saúde |
| `educacion` | Educación | Education | Educação |
| `trabajo-economia` | Economía | Economy | Economia |
| `seguridad` | Seguridad | Security | Segurança |
| `justicia-estado-derecho` | Justicia | Justice | Justiça |
| `medio-ambiente-clima` | Ambiente | Environment | Ambiente |
| `infraestructura` | Infraestructura | Infrastructure | Infraestrutura |
| `innovacion-soberania-tecnologica` | Innovación | Innovation | Inovação |
| `cohesion-social-inclusion` | Cohesión | Cohesion | Coesão |
| `gobernanza-democratica` | Gobernanza | Governance | Governança |

| slug | ES short | EN short | PT short |
|------|----------|----------|----------|
| `salud` | Sistemas de salud + bienestar | Health systems + wellbeing | Sistemas de saúde + bem-estar |
| `educacion` | Aprendizaje + capital humano | Learning + human capital | Aprendizagem + capital humano |
| `trabajo-economia` | Empleo, productividad, formalidad | Jobs, productivity, formality | Emprego, produtividade, formalidade |
| `seguridad` | Seguridad ciudadana + crimen | Citizen security + crime | Segurança cidadã + crime |
| `justicia-estado-derecho` | Sistema de justicia + impunidad | Justice system + impunity | Sistema de justiça + impunidade |
| `medio-ambiente-clima` | Clima + biodiversidad + agua | Climate + biodiversity + water | Clima + biodiversidade + água |
| `infraestructura` | Energía, transporte, conectividad | Energy, transport, connectivity | Energia, transporte, conectividade |
| `innovacion-soberania-tecnologica` | I+D, IA, soberanía de cómputo | R&D, AI, compute sovereignty | P&D, IA, soberania de computação |
| `cohesion-social-inclusion` | Equidad, género, pueblos originarios | Equity, gender, Indigenous peoples | Equidade, gênero, povos originários |
| `gobernanza-democratica` | Democracia, transparencia, voz | Democracy, transparency, voice | Democracia, transparência, voz |

### The `trabajo-economia` ruling (T-1)

The slug carries both nouns, so the label must too. Retired, in all three
languages and on every surface: "Economía"/"Economy" **as a name**,
"Labor and economy", "Labor and Economy", "Work & Economy", "TRABAJO", "Trabajo".
"Economía / Economy / Economia" survives **only** as the `abbrev`.

---

## 3. How to read a label — never re-type one

```ts
import { paramName, paramShort, paramAbbrev } from "@/lib/localize-geo";

paramName("trabajo-economia", lang)   // "Trabajo y Economía" / "Work and Economy"
paramAbbrev("trabajo-economia", lang) // "Economía" / "Economy"   — chips, radar axes
paramShort("trabajo-economia", lang)  // "Empleo, productividad, formalidad" — sublabel
```

Rules:

1. **No slug→label map may exist outside `src/data/parameters.ts`.** Thirteen
   rival maps caused T-1; they are being deleted lane by lane. A new one is a
   regression, not a shortcut.
2. All three accessors are locale-aware and total: an unknown slug returns the
   slug itself, never `""`. A blank chip is a bug; a visible slug is a lead.
3. Server-side and partner-facing code reads `public/data/parameters.json`,
   which carries the same `name_*`, `short_*` and `abbrev_*` triplets. That file
   is **generated** by `scripts/fetch-and-bake.ts` from `PARAMETERS` — edit the
   TypeScript, re-bake, never hand-edit the JSON.
4. `public/api/v1/parameters.json` is baked from the serving copy by
   `scripts/bake-api.ts` during `prebuild`; `scripts/check-api.ts` fails the
   build if any row loses its ES/EN/PT name triplet.

Geography labels obey the same shape: `countryName(iso3, lang)` over
`src/data/geographies.ts`. `EXTRA_COUNTRY_NAMES` there is a **display-name
fallback only** for ISO3 codes that appear in shipped data outside the covered
set (BRB, BHS, USA, ESP + the non-LATAM benchmark cases). The canonical
`COUNTRIES` array stays at **25 economies** — coverage claims read that array,
and widening it would silently restate the platform's scope.

---

## 4. EXCLUSIONS — what must NOT be renamed

The copy sweep replaces "dimensión / pilar / parámetro" with "eje" **only when
the word refers to one of the ten above**. The following are different concepts
that legitimately use the same words. Renaming them is a defect.

| # | Do not rename | Why |
|---|---------------|-----|
| 1 | **The four strategic pillars** — Fideicomiso de Datos · Modelo Soberano · Gobernanza y Democracia · Inteligencia de Frontera (EN: Data Trust · Sovereign Model · Governance & Democracy · Frontier Intelligence; PT: Fundo de Dados · Modelo Soberano · Governança e Democracia · Inteligência de Fronteira) | A parallel thesis lens over the platform, canonical in `state/FOUR_PILLARS.md`. They are *pilares estratégicos* by deliberate naming decision, precisely so they do not collide with the ten. Includes the Pillar-3 alias **Motor de Gobernanza / Governance Engine / Motor de Governança**, and the three-pillar grant frame. |
| 2 | **Real chart axes** — "eje X", "x-axis", "eixo Y", axis labels, tick labels, `axisLabel`/`xAxis` props, chart accessibility strings | A cartesian axis is not a sectoral unit. In EN these now collide with the concept noun ("axes"), so read the surrounding sentence before touching any occurrence. |
| 3 | **Other domains' "pillars"** — WGI/V-Dem/ND-GAIN/Heritage sub-index names, the ICR coverage pillars, SDG goals, any third-party framework's own vocabulary | Quoted from the source. Renaming a source's terminology misquotes it and breaks the citation's verbatim contract. |
| 4 | **The `parameter` schema key** and everything built on it: `parameter_primary`, `PARAMETER_SLUGS`, `parameter-cache/`, `/api/v1` field names, `parameter_affinity`, dataset ids, query keys | Wire format consumed by partners, the chat corpus and 250+ baked files. Copy changes; contracts do not. |
| 5 | **Ministry / institution names containing "Trabajo"** (e.g. "Ministerio de Trabajo y Previsión Social") | Proper nouns. |
| 6 | **Historical documents** under `state/` and dated audit records | They record what was said on a date. |

When a string is ambiguous, leave it and flag it — a wrong rename inside a
citation or a chart axis is more expensive than an un-swept sentence.

---

## 5. Related canon

- `state/FOUR_PILLARS.md` — the four strategic pillars (exclusion #1).
- `src/data/parameters.ts` — the machine-readable label authority.
- `src/lib/localize-geo.ts` — the only sanctioned read path.
- `src/lib/vintage.ts` — the sibling ruling on data freshness (max 2 years).
- `state/AUDIT_JUANDI_IMPLEMENTATION_MAP.md` — which package sweeps which files.
