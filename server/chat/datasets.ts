// The dataset registry — single source of truth for the whole Futuros corpus.
//
// One entry per dataset describes (a) how to address it on disk, (b) how to
// project a record into a compact, cited slice, and (c) how to filter/search it.
// Three consumers read this registry, so a NEW dataset becomes catalogued,
// fetchable by the chat, and (phase 2) semantically searchable from a single
// entry — no new tool code:
//   - prompt.ts        → builds the system-prompt catalog block
//   - tools-generic.ts → get_dataset / search_corpus resolve against it
//   - scripts/build-catalog.ts + build-search-index.ts → validate / embed
//
// Keep this module free of node builtins: it is imported by the serverless
// agent loop (tools-generic.ts) as well as by the build scripts.

import { fold as foldText } from "./fold.js";
import { COLOMBIA_DATASETS } from "./colombia-corpus.js";
import { instrumentEligibleFor } from "./instrument-eligibility.js";
import type { ChatCitation, ChatLang } from "./types.js";

/* ── Spec shape ───────────────────────────────────────────────────────── */

export type DatasetKind =
  | "indicators" // numeric series per parameter×geography
  | "people" // personas / decision-makers
  | "pilots" // bankable pilot designs
  | "cases" // historical case studies
  | "regulation" // AI law / governance status
  | "frontier" // frontier-technology corpus (10 domains, 97 indicators per country)
  | "events" // elections / constitutional moments
  | "finance" // financing instruments
  | "positions" // opposing stakeholder framings
  | "signals" // structured, cited facts extracted from documents
  | "news" // curated recent documents
  | "history" // cited historical narratives (country / ADM1)
  | "pulse"; // regional aggregates

/** How get_dataset turns the request keys into file reads. */
export type Addressing =
  // one file per parameter×country (×state): keys taken from the flat input
  | { mode: "cell"; keys: string[]; path: (k: Record<string, string>) => string }
  // one file per country: e.g. ai-governance/<ISO>.json
  | { mode: "byCountry"; path: (iso: string) => string }
  // one file per slug/id: e.g. cases/<slug>.json
  | { mode: "bySlug"; key: "slug" | "id"; path: (s: string) => string }
  // a single index file holding an array of entries to filter
  | { mode: "index"; indexPath: string; arrayKey?: string };

export interface ProjectResult {
  data: unknown;
  /** Already-formed citation records (minted or carried inline). */
  citations?: ChatCitation[];
  /** Bare citation_ids to resolve against the global citations.json. */
  citationIds?: string[];
  /**
   * Last-resort citation records used ONLY for ids that neither `citations`
   * nor the global registry could resolve — so a projected `citation_id`
   * always renders a chip, but a real deep-linked source record still wins.
   * (Needed by markets-screener: its baked cells cite per-vintage ids that
   * can trail the global registry after a WEO/registry re-bake.)
   */
  citationFallbacks?: ChatCitation[];
}

export interface DatasetSpec {
  id: string;
  title_es: string;
  title_en: string;
  /** One line for the prompt catalog — what's in here + how it's keyed. */
  summary: string;
  kind: DatasetKind;
  addressing: Addressing;
  /**
   * Project a fetched record (file payload, or one index entry) → compact slice.
   * `keys` carries the resolved addressing keys for file-addressed reads (e.g.
   * `{ country: "BRA" }`) and the flat filter args for index reads — so a
   * shared file can slice per-key. Optional third param; older projections
   * that ignore it are untouched.
   */
  project: (rec: unknown, lang: ChatLang, keys?: Record<string, string>) => ProjectResult;
  /** index mode only: does this entry match the (flat) filter args? */
  match?: (entry: Record<string, unknown>, args: Record<string, unknown>) => boolean;

  /* search (phase 2 embeds these; phase 1 keyword-ranks searchText) */
  searchable?: boolean;
  /** Text to embed / keyword-match for a record. */
  searchText?: (rec: Record<string, unknown>) => string;
  /** Display title for a search hit. */
  searchTitle?: (rec: Record<string, unknown>) => string;
  /** The get_dataset keys that re-fetch this record's detail. */
  searchRef?: (rec: Record<string, unknown>) => Record<string, string>;
}

/* ── helpers ──────────────────────────────────────────────────────────── */

const yr = (d?: string): number | undefined => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : undefined);
function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const eqIso = (a: unknown, b: unknown) => String(a ?? "").toUpperCase() === String(b ?? "").toUpperCase();
/** Accent-stripped lowercase fold (same intent as the BM25 arm's: accent-strip
 *  + lowercase), so an unaccented query — "cambio climatico", "identidad de
 *  genero" — still matches the accented corpus text instead of reporting a
 *  false "no such law" empty. */
const fold = (v: unknown): string => foldText(v, { property: true });
const cap = (v: unknown, n: number): string | undefined => {
  const s = v == null ? "" : String(v);
  if (!s) return undefined;
  return s.length > n ? `${s.slice(0, n)}…` : s;
};
/** Searchable text for one legal instrument: title, the law REFERENCE (the
 *  number a reader actually cites), authority, summary and tags. Shared by the
 *  registry's `searchText` and its `query` filter so a subject search and a
 *  filtered fetch agree on what counts as a match. */
function instrumentText(e: Record<string, unknown>): string {
  return [e.title, e.reference, e.authority, e.summary, arr(e.tags).join(" ")]
    .filter(Boolean)
    .join(" · ");
}

/** Keep only the inline citation records the projected rows actually point at.
 *  A file that carries every chip its full roster minted (a frontier country
 *  file carries up to 81) would otherwise ship chips for rows a narrowed read
 *  never returned — an invitation to attribute a figure to a source that is not
 *  on screen. Order follows the ids as projected, so the first chip belongs to
 *  the first cited row. */
function pickCitations(all: unknown, ids: unknown[]): ChatCitation[] {
  const want: string[] = [];
  const seen = new Set<string>();
  for (const i of ids) {
    if (typeof i !== "string" || !i || seen.has(i)) continue;
    seen.add(i);
    want.push(i);
  }
  if (!want.length) return [];
  const byId = new Map<string, ChatCitation>();
  for (const c of arr(all) as ChatCitation[]) if (c && c.id && seen.has(c.id)) byId.set(c.id, c);
  return want.map((id) => byId.get(id)).filter((c): c is ChatCitation => !!c);
}

/** Pick the lang variant of a `<base>_es|_en|_pt` field family, ES fallback. */
const langField =(rec: Record<string, unknown>, base: string, lang: ChatLang): unknown =>
  lang === "en" ? (rec[`${base}_en`] ?? rec[`${base}_es`]) : lang === "pt" ? (rec[`${base}_pt`] ?? rec[`${base}_es`]) : rec[`${base}_es`];

/* ── the registry ─────────────────────────────────────────────────────── */

export const DATASETS: DatasetSpec[] = [
  /* indicators (param × country) — also covered by the get_parameter_data shortcut */
  {
    id: "parameter-data",
    title_es: "Indicadores por parámetro y país",
    title_en: "Indicators per parameter and country",
    summary: "keys: parameter+country. Cited indicators, narrative, governance for one parameter in one country (shortcut: get_parameter_data).",
    kind: "indicators",
    addressing: { mode: "cell", keys: ["parameter", "country"], path: (k) => `parameter-cache/${k.parameter}__${k.country}.json` },
    project: (rec, lang) => {
      const env = rec as { status?: string; payload?: Record<string, unknown> };
      if (!env || env.status !== "ready" || !env.payload) return { data: null };
      const p = env.payload as Record<string, unknown>;
      const ov =
        lang === "en" ? (p.overview_md_en ?? p.overview_md)
        : lang === "pt" ? (p.overview_md_pt ?? p.overview_md)
        : (p.overview_md_es ?? p.overview_md);
      const indicators = arr(p.indicators).map((i) => {
        const ind = i as Record<string, unknown>;
        return { label: ind.label, unit: ind.unit, value: ind.value, delta_pct: ind.delta_pct, vintage_year: ind.vintage_year, citation_id: ind.citation_id };
      });
      return {
        data: { parameter: p.parameter_label, country: p.geography_label, overview_md: ov, indicators, governance: p.governance },
        citations: (p.citations as ChatCitation[]) ?? [],
      };
    },
  },

  /* signals — structured, cited facts extracted from documents */
  {
    id: "signals",
    title_es: "Señales (hechos citados extraídos de documentos)",
    title_en: "Signals (cited facts extracted from documents)",
    summary: "keys: parameter+country. Structured facts (policy_announcement, funding, incident, milestone, risk, contradiction) each with a verbatim figure and a source URL.",
    kind: "signals",
    addressing: { mode: "cell", keys: ["parameter", "country"], path: (k) => `signals/${k.parameter}__${k.country}.json` },
    project: (rec, lang) => {
      const items = arr(rec).slice(0, 12) as Record<string, unknown>[];
      const citations: ChatCitation[] = items.map((s) => ({
        id: String(s.id),
        source: String(s.source_name ?? hostnameOf(String(s.source_url ?? ""))),
        title: String(s.claim_es ?? s.claim_en ?? ""),
        url: String(s.source_url ?? ""),
        year: yr(String(s.date ?? "")),
      }));
      const data = items.map((s) => ({
        citation_id: s.id,
        type: s.type,
        claim: lang === "en" ? (s.claim_en ?? s.claim_es) : (s.claim_es ?? s.claim_en),
        figure: s.figure,
        date: s.date,
      }));
      return { data, citations };
    },
    searchable: true,
    searchText: (s) => `${s.claim_es ?? ""} ${s.figure ?? ""}`,
    searchTitle: (s) => String(s.claim_es ?? s.claim_en ?? "signal"),
    searchRef: (s) => ({ parameter: String(s.parameter ?? ""), country: String(s.geography_id ?? "") }),
  },

  /* social trends — the "pulse" layer (volume / velocity / sentiment / topics / states) */
  {
    id: "social-trends",
    title_es: "Pulso social (tendencias en redes y prensa)",
    title_en: "Social pulse (social & press trends)",
    summary: "keys: parameter+country. Volumen de menciones, velocidad (pico), sentimiento (tono GDELT), temas emergentes y desglose por estado para un parámetro en un país. Capa de atención citada, complementaria a los indicadores oficiales (NO es dato duro).",
    kind: "pulse",
    addressing: { mode: "cell", keys: ["parameter", "country"], path: (k) => `social-trends/${k.parameter}__${k.country}.json` },
    project: (rec, lang) => {
      const d = rec as Record<string, unknown>;
      if (!d || !d.parameter) return { data: null };
      const topics = arr(d.topics).slice(0, 6).map((tt) => {
        const x = tt as Record<string, unknown>;
        return { topic: lang === "en" ? (x.label_en ?? x.label_es) : (x.label_es ?? x.label_en), volume: x.volume, trend: x.trend };
      });
      const states = arr(d.adm1).slice(0, 8).map((a) => {
        const s = a as Record<string, unknown>;
        return { state: s.name, share: s.share, volume: s.volume };
      });
      const samplePosts = arr(d.topics).flatMap((tt) => arr((tt as Record<string, unknown>).sample_posts)).slice(0, 12);
      const citations: ChatCitation[] = samplePosts.map((pp, i) => {
        const p = pp as Record<string, unknown>;
        return {
          id: `pulse-${d.parameter}-${d.geography_id}-${i}`,
          source: String(p.source ?? p.platform ?? "social"),
          title: String(p.title ?? ""),
          url: String(p.url ?? ""),
          year: yr(String(p.date ?? "")),
        };
      });
      return {
        data: {
          parameter: d.parameter, country: d.geography_id, window_days: d.window_days,
          total_volume: d.total_volume, velocity: d.velocity, trend: d.trend,
          mean_sentiment: d.mean_sentiment, sentiment_method: d.sentiment_method,
          rising_topics: topics, top_states: states, platforms: d.platforms,
          note: "Agregado derivado de publicaciones sociales citadas; sentimiento = tono medio de GDELT; estados = menciones que NOMBRAN al estado (señal de atención, no ubicación). Complementa, no sustituye, los indicadores oficiales.",
        },
        citations,
      };
    },
  },

  /* civic pulse — GDELT Events / CAMEO (per-country detail) */
  {
    id: "civic-pulse",
    title_es: "Pulso cívico (protestas, conflicto y cooperación)",
    title_en: "Civic pulse (protest, conflict & cooperation)",
    summary: "key: country (ISO3). Actividad cívica codificada por GDELT (CAMEO): índice de clima cooperación↔conflicto (Goldstein −10..+10), reparto cooperación/conflicto, conteo de protestas y disturbios, velocidad (pico) de disturbios, mezcla de tipos de evento, desglose por estado y eventos citados. Señal DIRECCIONAL codificada por máquina, no un conteo autoritativo. Ranking: get_dataset id=civic-ranking.",
    kind: "pulse",
    addressing: { mode: "byCountry", path: (iso) => `civic/${iso}.json` },
    project: (rec, lang) => {
      const d = rec as Record<string, unknown>;
      if (!d || !d.geography_id) return { data: null };
      const cats = arr(d.top_categories).slice(0, 6).map((cc) => {
        const c = cc as Record<string, unknown>;
        return { type: lang === "en" ? c.label_en : c.label_es, events: c.events };
      });
      const states = arr(d.adm1).slice(0, 8).map((aa) => {
        const a = aa as Record<string, unknown>;
        return { state: a.name, events: a.events, unrest: a.unrest, climate: a.climate };
      });
      const citations: ChatCitation[] = arr(d.sample_events).slice(0, 8).map((ee, i) => {
        const e = ee as Record<string, unknown>;
        return {
          id: `civic-${d.geography_id}-${i}`,
          source: hostnameOf(String(e.url ?? "")) || "GDELT Events",
          title: `${lang === "en" ? e.category_en : e.category_es} (Goldstein ${e.goldstein})`,
          url: String(e.url ?? ""),
          year: yr(String(e.day ?? "")),
        };
      });
      return {
        data: {
          country: d.geography_id, window_days: d.window_days, total_events: d.total_events,
          climate_index: d.climate_index, climate_label: d.climate_label,
          coop_share: d.coop_share, conflict_share: d.conflict_share,
          protest_events: d.protest_events, unrest_events: d.unrest_events,
          unrest_velocity: d.unrest_velocity, unrest_trend: d.unrest_trend,
          event_types: cats, top_states: states,
          note: "GDELT Events (CAMEO): eventos cívicos CODIFICADOS POR MÁQUINA a partir de prensa; el clima = Goldstein medio ponderado por cobertura. Señal direccional (codificación imperfecta), no un conteo oficial de protestas. Estados = ubicación de acción geocodificada.",
        },
        citations,
      };
    },
  },

  /* civic pulse — regional ranking (index) */
  {
    id: "civic-ranking",
    title_es: "Pulso cívico (ranking regional)",
    title_en: "Civic pulse (regional ranking)",
    summary: "no filters. Ranking de países por clima cívico (Goldstein), protestas, disturbios y velocidad de disturbios (GDELT Events/CAMEO). Detalle: get_dataset id=civic-pulse country=<ISO>.",
    kind: "pulse",
    addressing: { mode: "index", indexPath: "civic/_index.json", arrayKey: "keys" },
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return { data: {
        country: e.geography_id, climate_index: e.climate_index, climate_label: e.climate_label,
        total_events: e.total_events, protest_events: e.protest_events,
        unrest_events: e.unrest_events, unrest_velocity: e.unrest_velocity,
      } };
    },
  },

  /* civic attention — Wikipedia pageviews of tracked decision-makers (per-country) */
  {
    id: "civic-attention",
    title_es: "Atención cívica (Wikipedia sobre tomadores de decisión)",
    title_en: "Civic attention (Wikipedia on decision-makers)",
    summary: "key: country (ISO3). A quién LEE el público: vistas reales de Wikipedia (Wikimedia, CC BY-SA) de los tomadores de decisión que Futuros rastrea, por país: total, reparto por pilar, figuras top con tendencia/velocidad de atención, y figuras en alza. Señal de atención pública, nivel país. Cobertura: 21/25 países (faltan BLZ, GUY, SLV, SUR). Ranking: get_dataset id=civic-attention-ranking.",
    kind: "pulse",
    addressing: { mode: "byCountry", path: (iso) => `attention/${iso}.json` },
    project: (rec, lang) => {
      const d = rec as Record<string, unknown>;
      if (!d || !d.geography_id) return { data: null };
      const figures = arr(d.figures).slice(0, 12).map((ff) => {
        const f = ff as Record<string, unknown>;
        return { name: f.name, role: f.role, pillar: f.pillar, views: f.views, trend: f.trend, velocity: f.velocity };
      });
      const rising = arr(d.rising).slice(0, 6).map((ff) => {
        const f = ff as Record<string, unknown>;
        return { name: f.name, pillar: f.pillar, velocity: f.velocity };
      });
      const citations: ChatCitation[] = arr(d.figures).slice(0, 10).map((ff, i) => {
        const f = ff as Record<string, unknown>;
        return { id: `attn-${d.geography_id}-${i}`, source: String(f.project ?? "Wikipedia"), title: `${f.name} — ${f.views} ${lang === "en" ? "views" : "vistas"}`, url: String(f.url ?? "") };
      });
      return {
        data: {
          country: d.geography_id, window_days: d.window_days, total_views: d.total_views,
          figures_tracked: d.figures_tracked, by_pillar: d.by_pillar, top_figures: figures, rising_figures: rising,
          note: "Vistas reales de Wikipedia (Wikimedia, CC BY-SA) de tomadores de decisión rastreados; señal de ATENCIÓN pública a nivel país, complementa prensa y eventos.",
        },
        citations,
      };
    },
  },

  // NOTE: no cross-country attention "ranking" dataset — total pageviews are
  // project-wide global es/pt readership (dominated by 1–2 head-of-state articles +
  // resolution count), NOT comparable as a civic measure across countries. Per-country
  // civic-attention only.

  /* personas — decision-makers (index) */
  {
    id: "personas",
    title_es: "Personas (tomadores de decisión)",
    title_en: "Personas (decision-makers)",
    summary:
      "filters: country, role, layer (1-3), parameter (affinity), status (pass status=former to get EX-office-holders instead). Legislators, regulators, CEOs, advisors across 25 countries. 47 of 1346 entries are ex-office-holders and are EXCLUDED by default. Every entry carries role_since; the full profile carries last_updated, its verification date. Office-holders may have changed since: check the date before asserting anyone currently holds a post. Use get_dataset id=persona id=<persona-id> for a full profile.",
    kind: "people",
    addressing: { mode: "index", indexPath: "personas/_index.json", arrayKey: "entries" },
    match: (e, a) =>
      (!a.country || eqIso(e.iso3, a.country)) &&
      (!a.role || String(e.role) === String(a.role)) &&
      (!a.layer || Number(e.layer) === Number(a.layer)) &&
      // Ex-office-holders are excluded unless explicitly asked for. The `status`
      // arg was already in the get_dataset schema and this dataset ignored it,
      // so a "who runs X" question could be answered with someone who had left.
      (String(a.status ?? "") === "former" ? e.former === true : e.former !== true) &&
      (!a.parameter || arr(e.parameter_affinity).map(String).includes(String(a.parameter))),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return {
        data: {
          id: e.id, name: e.name, country: e.iso3, role: e.role, layer: e.layer, title: e.title,
          agency: e.agency, affinity: e.parameter_affinity,
          role_since: e.role_since ?? null,
          last_event_date: e.last_event_date ?? null,
          ...(e.former === true ? { former: true } : {}),
        },
      };
    },
    searchable: true,
    // The ex-cargo marker rides in the lexical text so keywordSearch stops
    // ranking a departed minister as the sitting one. (46 of the 47 formers are
    // in the baked search index with current-reading titles; those strings only
    // change on a re-bake, but this live walk takes effect immediately.)
    searchText: (e) =>
      `${e.name ?? ""} · ${e.title ?? ""} · ${e.agency ?? ""} · ${arr(e.parameter_affinity).join(" ")}${e.former === true ? " · [ex-cargo]" : ""}`,
    searchTitle: (e) => `${e.name ?? ""} — ${e.agency ?? e.role ?? ""}${e.former === true ? " · [ex-cargo]" : ""}`,
    searchRef: (e) => ({ dataset: "persona", id: String(e.id ?? "") }),
  },

  /* persona — one full profile (bySlug id) */
  {
    id: "persona",
    title_es: "Persona (perfil completo)",
    title_en: "Persona (full profile)",
    summary: "key: id (a persona id from the personas dataset). Full profile for one decision-maker.",
    kind: "people",
    addressing: { mode: "bySlug", key: "id", path: (s) => `personas/${s}.json` },
    project: (rec) => {
      // Deepened profiles reach ~70 KB (dozens of public_record / influence /
      // publication rows) and the handler serializes tool results verbatim, so
      // a raw passthrough could eat a fifth of the context on one "who is X".
      // Project the decision-useful core with per-list caps, and mint the
      // profile's sources as citations so quoted claims have something to
      // attach to. Shallow (index-tier) profiles pass through unchanged by the
      // same code path — every field is optional.
      const e = rec as Record<string, unknown>;
      if (!e || !e.id) return { data: null };
      const positions = arr(e.positions).slice(0, 8).map((pp) => {
        const p = pp as Record<string, unknown>;
        // The position's own date: present on 12,906 of 13,362 rows and
        // previously discarded, which left every recorded stance reading as
        // current.
        return { parameter: p.parameter, sentiment: p.sentiment, as_of: p.date ?? null, excerpt: cap(p.excerpt, 280), source: p.source };
      });
      const record = arr(e.public_record).slice(0, 6).map((rr) => {
        const r = rr as Record<string, unknown>;
        return { date: r.date, kind: r.kind, title: cap(r.title, 280), source: r.source };
      });
      const influence = arr(e.influence).slice(0, 6).map((ii) => {
        const i = ii as Record<string, unknown>;
        return { to: i.to_name, to_role: cap(i.to_role, 120), relation: cap(i.relation, 200) };
      });
      const career = arr(e.career).slice(0, 8).map((cc) => {
        const c = cc as Record<string, unknown>;
        return { role: c.role, organization: c.organization, start: c.start, end: c.end };
      });
      const education = arr(e.education).slice(0, 4).map((dd) => {
        const d = dd as Record<string, unknown>;
        return { degree: d.degree, field: d.field, institution: d.institution, year: d.year };
      });
      const citations: ChatCitation[] = arr(e.sources).slice(0, 12).map((ss, i) => {
        const s = ss as Record<string, unknown>;
        return {
          id: `persona-${e.id}-src-${i}`,
          source: hostnameOf(String(s.url ?? "")) || String(s.kind ?? "perfil"),
          title: String(s.label ?? ""),
          url: String(s.url ?? ""),
          ...(s.retrieved_at ? { retrieved_at: String(s.retrieved_at) } : {}),
        };
      });
      // Say what the caps hid. A silent slice invites the model to read a
      // truncated list as a complete one and write "su único cargo público
      // registrado es X" — an absence claim about a named, living person, which
      // the grounding rules treat as high-stakes precisely because the corpus
      // cannot support it. Reporting totals turns a wrong assertion into a
      // correct bounded one ("6 de 42 registros"). Only fields that actually lost
      // rows appear, so a shallow profile carries no extra bytes.
      const shown: Record<string, number> = {
        positions: positions.length,
        public_record: record.length,
        influence: influence.length,
        career: career.length,
        education: education.length,
      };
      const truncated: Record<string, { shown: number; total: number }> = {};
      for (const [field, n] of Object.entries(shown)) {
        const total = arr(e[field]).length;
        if (total > n) truncated[field] = { shown: n, total };
      }
      return {
        data: {
          id: e.id, name: e.name, country: e.iso3, role: e.role, layer: e.layer,
          title: e.title, agency: e.agency, affinity: e.parameter_affinity,
          role_since: e.role_since, birth_year: e.birth_year, languages: e.languages,
          bio: cap(e.bio, 1600),
          why_now: cap(e.why_now, 700), why_now_date: e.why_now_date,
          positions, public_record: record, influence, career, education,
          tailored_ask: e.tailored_ask, unknowns: arr(e.unknowns).slice(0, 5),
          // `last_updated` IS the verification date — there is no separate
          // verified_as_of field in the corpus — so it is named as one here, and
          // `former` is surfaced rather than left for the reader to infer.
          last_updated: e.last_updated,
          verified_as_of: e.last_updated ?? null,
          ...(e.former === true ? { former: true } : {}),
          currency_note:
            e.former === true
              ? "EX-OFFICE-HOLDER: this person no longer holds the post. Name the cargo and its current holder's office, never this person, as the decision-maker."
              : "`verified_as_of` is when this profile was last checked, not today. Do not assert that this person currently holds the office unless the date is recent; name the CARGO instead, and attach no readiness or sentiment score to a stale record.",
          ...(Object.keys(truncated).length
            ? {
                truncated,
                truncated_note:
                  "Listas recortadas por contexto: `truncated` da mostrados vs total. Nunca presentes una lista recortada como completa ni infieras una ausencia a partir de ella.",
              }
            : {}),
        },
        citations,
      };
    },
  },

  /* persona readiness (shadows) */
  {
    id: "personas-readiness",
    title_es: "Disposición / relación de personas",
    title_en: "Persona readiness / relationship",
    summary:
      "filters: country, layer, status (relationship_status: cold/warm/engaged). Engagement readiness (0-100), blocker and relationship status per decision-maker. CAUTION: readiness 55 is the DEFAULT institutional-role score, not a measurement — it is exactly 55 on 1281 of 1346 rows — and `computed_at` says when the row was derived. Never present a default score as evidence of a real relationship, and never attach one to a person whose profile is not currently verified.",
    kind: "people",
    addressing: { mode: "index", indexPath: "shadows/_index.json", arrayKey: "entries" },
    match: (e, a) =>
      (!a.country || eqIso(e.country, a.country)) &&
      (!a.layer || Number(e.layer) === Number(a.layer)) &&
      (!a.status || String(e.relationship_status) === String(a.status)),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return {
        data: {
          id: e.slug, name: e.name, country: e.country, readiness: e.readiness,
          top_blocker: e.top_blocker, relationship_status: e.relationship_status,
          computed_at: e.computed_at ?? null,
          days_since_update: e.days_since_update ?? null,
          ...(e.readiness === 55 && e.top_blocker == null ? { readiness_is_default: true } : {}),
        },
      };
    },
  },

  /* cases — historical case studies (index) */
  {
    id: "cases",
    title_es: "Casos históricos (éxitos y fracasos LATAM)",
    title_en: "Historical case studies (LATAM successes & failures)",
    summary: "filters: country, parameter, outcome (positivo/negativo). 105 policy case studies with replicability scores. This listing is for discovery; fetch get_dataset id=case slug=<slug> for the cited outcome figures.",
    kind: "cases",
    addressing: { mode: "index", indexPath: "cases/_index.json", arrayKey: "cases" },
    match: (e, a) => {
      const geo = (e.geography ?? {}) as Record<string, unknown>;
      return (
        (!a.country || eqIso(geo.iso3, a.country)) &&
        (!a.parameter || arr(e.parameters).map(String).includes(String(a.parameter))) &&
        (!a.outcome || String(e.outcome) === String(a.outcome))
      );
    },
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      const geo = (e.geography ?? {}) as Record<string, unknown>;
      const rep = (e.replicability ?? {}) as Record<string, unknown>;
      // Index carries case-local metric cite ids that don't resolve globally;
      // expose only qualitative fields here and steer figures to the full case.
      return {
        data: {
          slug: e.slug, name: e.name, country: geo.label, outcome: e.outcome,
          years: [e.year_start, e.year_end], parameters: e.parameters, one_liner: e.one_liner,
          replicability_score: rep.score, metrics_available: arr(e.outcome_metrics).length,
        },
      };
    },
    searchable: true,
    searchText: (e) => `${e.name ?? ""} · ${e.one_liner ?? ""} · ${arr(e.sectors).join(" ")}`,
    searchTitle: (e) => String(e.name ?? "case"),
    searchRef: (e) => ({ dataset: "case", slug: String(e.slug ?? "") }),
  },

  /* case — one full case sheet */
  {
    id: "case",
    title_es: "Caso (ficha completa)",
    title_en: "Case (full sheet)",
    summary: "key: slug (a case slug from the cases dataset). Full case study; outcome_metrics each carry a citation_id resolvable from this record's own citations.",
    kind: "cases",
    addressing: { mode: "bySlug", key: "slug", path: (s) => `cases/${s}.json` },
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      // Case files carry their own inline citation records (metric cite ids are
      // case-local, not in the global registry) — pass them through.
      return { data: e, citations: (e.citations as ChatCitation[]) ?? [] };
    },
  },

  /* pilots — portfolio (index); also covered by find_pilots shortcut */
  {
    id: "pilots",
    title_es: "Cartera de pilotos",
    title_en: "Pilot portfolio",
    summary:
      "filters: country, parameter, capex_max_usd, capex_min_usd, readiness (12mo/24mo/36mo). 67 bankable AI/frontier-tech pilot designs (shortcut: find_pilots). Use the capex/readiness filters for any ticket-ceiling or close-window question instead of eyeballing the list. Detail: get_dataset id=pilot slug=<slug> (or get_pilot).",
    kind: "pilots",
    addressing: { mode: "index", indexPath: "pilots/_index.json" },
    match: (e, a) =>
      (!a.country || eqIso(e.country_primary_iso3, a.country) || arr(e.country_alternates_iso3).some((c) => eqIso(c, a.country))) &&
      (a.capex_max_usd == null || (typeof e.capex_base_usd === "number" && e.capex_base_usd <= Number(a.capex_max_usd))) &&
      (a.capex_min_usd == null || (typeof e.capex_base_usd === "number" && e.capex_base_usd >= Number(a.capex_min_usd))) &&
      (!a.readiness || String(e.readiness) === String(a.readiness)) &&
      (!a.parameter || String(e.parameter_primary) === String(a.parameter) || arr(e.parameter_tags).map(String).includes(String(a.parameter))),
    project: (rec, lang) => {
      const e = rec as Record<string, unknown>;
      return { data: { slug: e.slug, name: langField(e, "name", lang) || e.name_es, pitch: langField(e, "pitch", lang) || e.pitch_es, parameter: e.parameter_primary, country: e.country_primary_iso3, maturity: e.maturity, capex_base_usd: e.capex_base_usd, readiness: e.readiness, time_to_first_impact_months: e.time_to_first_impact_months, impact: e.impact_base != null ? `${e.impact_base} ${e.impact_unit ?? ""}`.trim() : undefined, real_or_designed: e.real_or_designed } };
    },
    searchable: true,
    // All three languages, like the find_pilots/recommend_action haystacks
    // (tools-action.ts pilotNameHay/pilotBodyHay): a PT query must find the
    // pilot whose own name_pt describes it. Raw text — search.ts folds it.
    searchText: (e) => `${e.name_es ?? ""} ${e.name_en ?? ""} ${e.name_pt ?? ""} · ${e.pitch_es ?? ""} ${e.pitch_en ?? ""} ${e.pitch_pt ?? ""}`,
    searchTitle: (e) => String(e.name_es ?? "pilot"),
    searchRef: (e) => ({ dataset: "pilot", slug: String(e.slug ?? "") }),
  },

  /* pilot — one design sheet (shortcut: get_pilot) */
  {
    id: "pilot",
    title_es: "Piloto (ficha de diseño)",
    title_en: "Pilot (design sheet)",
    summary: "key: slug. Full pilot design sheet: economics, bankability gates, financing split, risks, decision-makers, source URLs (shortcut: get_pilot). Figures are design estimates; capex lives under economics.capex_base_usd.",
    kind: "pilots",
    addressing: { mode: "bySlug", key: "slug", path: (s) => `pilots/${s}.json` },
    project: (rec) => {
      const p = rec as Record<string, unknown>;
      // NOTE the three keys deliberately absent from this list: on a pilot DETAIL
      // record `capex_base_usd`, `impact_base` and `impact_unit` are null at top
      // level (0 of 67 carry them) and live under `economics`. Asking for them
      // here returned nothing while the index-backed tools returned a number —
      // the disagreement that let one tier say a pilot cleared US$5M and another
      // say none did.
      const pick = ["slug", "name_es", "name_en", "name_pt", "pitch_es", "pitch_en", "pitch_pt", "parameter_primary", "country_primary_iso3", "owner", "lead_org", "maturity", "capital_tier", "readiness", "time_to_first_impact_months", "economics", "financing", "risks", "bankability", "decision_makers", "source_urls", "scope", "dates", "real_or_designed", "field_status"];
      const econ = (p.economics ?? {}) as Record<string, unknown>;
      return {
        data: {
          ...Object.fromEntries(pick.filter((k) => p[k] != null).map((k) => [k, p[k]])),
          capex_base_usd: econ.capex_base_usd ?? null,
          note: "Design estimates with [ASSUMPTION] basis unless field_status says otherwise. `financing` is the DESIGNED capital split, not arranged co-financing. `decision_makers` rows without a persona_id are NOT verifiable: name the office, not the person.",
        },
        // Bare id STRINGS on disk, so they go through the id resolver rather than
        // being cast to records. The cast is what silently dropped every pilot
        // citation: `flushCitations` filters on `c.id`, and a string has none.
        citationIds: Array.isArray(p.citations) ? (p.citations as unknown[]).filter((c): c is string => typeof c === "string") : [],
      };
    },
  },

  /* AI governance — regulatory status table (index) */
  {
    id: "ai-governance",
    title_es: "Gobernanza de IA (estado regulatorio)",
    title_en: "AI governance (regulatory status)",
    summary: "filters: country. AI-law / data-protection / sandbox / authority status for all 25 countries. Detail: get_dataset id=ai-governance-country country=<ISO>.",
    kind: "regulation",
    addressing: { mode: "index", indexPath: "ai-governance/_index.json", arrayKey: "entries" },
    match: (e, a) => !a.country || eqIso(e.iso3, a.country),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return { data: { country: e.country, iso3: e.iso3, ai_law_status: e.ai_law_status, data_protection_status: e.data_protection_status, sandbox_status: e.sandbox_status, authority_exists: e.authority_exists } };
    },
    searchable: true,
    searchText: (e) => `${e.country ?? ""} AI law data protection sandbox ${e.ai_law_status ?? ""}`,
    searchTitle: (e) => `${e.country ?? ""} — IA: ${e.ai_law_status ?? "?"}`,
    searchRef: (e) => ({ dataset: "ai-governance-country", country: String(e.iso3 ?? "") }),
  },

  /* AI governance — rich per-country detail */
  {
    id: "ai-governance-country",
    title_es: "Gobernanza de IA (detalle por país)",
    title_en: "AI governance (per-country detail)",
    summary: "key: country (ISO3). Detailed AI law, data-protection, sandbox, authority, linked personas and notes for one country.",
    kind: "regulation",
    addressing: { mode: "byCountry", path: (iso) => `ai-governance/${iso}.json` },
    project: (rec) => ({ data: rec }),
  },

  /* frontier corpus — observed coverage per country (index) */
  {
    id: "frontier-ranking",
    title_es: "Corpus de frontera (cobertura por país)",
    title_en: "Frontier corpus (coverage per country)",
    summary:
      "filters: country (optional). 25 rows — pass limit=25 for the whole ranking. Per-country COVERAGE of the frontier corpus across ten domains (ai-compute, semiconductors, nuclear, biotech, quantum, space, patents, research-talent, energy-datacenter, industry): of the 97 indicators, how many return a value fetched from the source, how many of those are a zero the source itself reports, and how many have no source for that country. This ranks OBSERVATION, not capability: a country at the top is well documented, not well equipped, and many of the fetched values are real zeros the source itself reports. Live counts are in each row (`values_fetched`, `of_which_sourced_zero`, `no_source`); do not invent totals. `by_domain_values` is the per-domain value count for that country (patents is 0 everywhere except CHL and COL, and that is a LICENCE fact, not a coverage failure). Detail: get_dataset id=frontier-country country=<ISO> (add domain=<id>). What each domain can and cannot measure: id=frontier-domain. What the corpus deliberately does NOT hold (installed FLOPs/PFLOPS, submarine-cable Tbps, cloud regions, robot density, public-AI-deployment counts): id=frontier-gaps.",
    kind: "frontier",
    addressing: { mode: "index", indexPath: "frontier-indicators/_index.json", arrayKey: "countries_by_sourced_values_desc" },
    match: (e, a) => !a.country || eqIso(e.iso3, a.country),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return {
        data: {
          country: e.name_es,
          iso3: e.iso3,
          indicators: e.indicators,
          values_fetched: Number(e.sourced ?? 0) + Number(e.sourced_zero ?? 0),
          of_which_sourced_zero: e.sourced_zero,
          no_source: e.no_source,
          by_domain_values: e.by_domain,
          means: "observed coverage, not capability",
        },
      };
    },
  },

  /* frontier corpus — per-country detail (has inline citations) */
  {
    id: "frontier-country",
    title_es: "Corpus de frontera (detalle por país)",
    title_en: "Frontier corpus (per-country detail)",
    summary:
      "key: country (ISO3; or countries=[…] for up to 8). Optional filter: domain (ai-compute, semiconductors, nuclear, biotech, quantum, space, patents, research-talent, energy-datacenter, industry) — pass it for a nuclear / biotech / quantum / space / patents question instead of pulling all 97 indicators. Every frontier indicator that resolves to a fetched value for one country, with unit, vintage, source and citation id. `status: sourced-zero` is a zero the SOURCE reports (0 operable power reactors, 0 named quantum computers, 0 catalogued AI clusters): a finding to state, not a gap. Indicators with NO source for this country are dropped from the rows and counted in `no_source` — never read that count as a zero. Each `domains` row says in plain words what that domain can and cannot measure. There is no installed-FLOPs, cable-capacity, cloud-region or robot-density value in here: see id=frontier-gaps before answering one of those.",
    kind: "frontier",
    addressing: { mode: "byCountry", path: (iso) => `frontier-indicators/${iso}.json` },
    project: (rec, lang, keys) => {
      const f = rec as Record<string, unknown>;
      const allDomains = (f.domains as Record<string, unknown>[]) ?? [];
      // Optional domain narrowing. An UNKNOWN domain must not look like an empty
      // one: `industry` is a real domain with zero baked values, so a typo that
      // silently returned the same shape would read as "the corpus measured this
      // and found nothing". Names are checked against the file's own domain list.
      const want = String(keys?.domain ?? "").trim().toLowerCase();
      const known = allDomains.some((d) => String(d.id) === want);
      if (want && !known) {
        return {
          data: {
            country: f.name_es,
            iso3: f.iso3,
            error: `unknown domain "${want}"`,
            valid_domains: allDomains.map((d) => d.id),
          },
        };
      }
      const inScope = ((f.indicators as Record<string, unknown>[]) ?? []).filter((i) => !want || String(i.domain) === want);
      // Positive test on status, never `!== "no-source"`: an unrecognised future
      // status must fall out of the value set, not ride in as a number.
      const rows = inScope.filter((i) => i.status === "sourced" || i.status === "sourced-zero");
      const domains = allDomains.filter((d) => !want || String(d.id) === want);
      return {
        data: {
          country: f.name_es,
          iso3: f.iso3,
          ...(want ? { domain: want } : {}),
          values_fetched: rows.length,
          of_which_sourced_zero: rows.filter((i) => i.status === "sourced-zero").length,
          no_source: inScope.filter((i) => i.status === "no-source").length,
          // Domain notes carry what each domain can and cannot measure.
          domains: domains.map((d) => ({
            domain: d.id,
            label: langField(d, "label", lang),
            note: langField(d, "note", lang),
          })),
          indicators: rows.map((i) => ({
            id: i.id,
            domain: i.domain,
            label: langField(i, "label", lang),
            unit: lang === "en" ? (i.unit_en ?? i.unit) : lang === "pt" ? (i.unit_pt ?? i.unit) : i.unit,
            value: i.value,
            status: i.status,
            as_of: i.as_of,
            source: i.source_name,
            citation_id: i.citation_id,
          })),
          note: "sourced-zero = the source reports zero. no_source = nobody publishes it for this country; it is NOT a zero.",
        },
        // Only the chips the projected rows actually point at — a country file
        // carries every citation the full 100-row roster minted, and shipping the
        // ones a narrowed read never cites invites attribution to a row that is
        // not on screen.
        citations: pickCitations(f.citations, rows.map((i) => i.citation_id)),
      };
    },
  },

  /* frontier corpus — what each of the ten domains can and cannot measure */
  {
    id: "frontier-domain",
    title_es: "Corpus de frontera (qué mide cada dominio)",
    title_en: "Frontier corpus (what each domain measures)",
    summary:
      "filters: domain. The ten frontier domains — `ai-compute`, `semiconductors`, `nuclear`, `biotech`, `quantum`, `space`, `patents`, `research-talent`, `energy-datacenter`, `industry` — each with how many indicators it holds, how many of the 25 countries carry at least one fetched value, and a note stating in plain words what the domain CAN and CANNOT measure (no installed FLOPs anywhere; IAEA publishes operable-reactor zeros where it reports them; the region holds no named quantum machine; WIPO/OECD/RICYT forbid republishing patent counts so only Chile and Colombia carry values; IFR robot density does not cover this atlas). Read the note BEFORE quoting a number from this domain, and quote the note itself when the honest answer is that the thing is not measured. Values: id=frontier-country country=<ISO> domain=<id>.",
    kind: "frontier",
    addressing: { mode: "index", indexPath: "frontier-indicators/_index.json", arrayKey: "domains" },
    match: (e, a) => !a.domain || String(e.id) === String(a.domain).trim().toLowerCase(),
    project: (rec, lang) => {
      const e = rec as Record<string, unknown>;
      return {
        data: {
          domain: e.id,
          label: langField(e, "label", lang),
          indicators: e.indicators,
          countries_with_a_value: e.countries_with_value,
          of_countries: 25,
          measures_and_does_not: langField(e, "note", lang),
        },
      };
    },
    searchable: true,
    // ES + EN + PT in one string: the keyword index folds accents but does not
    // translate, and "nuclear"/"cuántica"/"patentes" must all land here.
    searchText: (e) => `${e.label_es ?? ""} ${e.label_en ?? ""} ${e.label_pt ?? ""} ${e.id ?? ""} · ${e.note_es ?? ""} ${e.note_en ?? ""}`,
    searchTitle: (e) => `Frontera · ${e.label_es ?? e.id}`,
    searchRef: (e) => ({ dataset: "frontier-domain", domain: String(e.id ?? "") }),
  },

  /* frontier corpus — the eight verdicts on the indicators that used to ship */
  {
    id: "frontier-gaps",
    title_es: "Corpus de frontera (lo que no existe y por qué)",
    title_en: "Frontier corpus (what does not exist, and why)",
    summary:
      "filters: id (optional). The eight verdicts from the 2026-08 frontier rebuild: which of the old indicators were RETIRED because no source publishes them, which were REPLACED by real series, and which was KEPT. Call this whenever a question asks for installed compute (`compute_pflops`), data-centre announcements (`dc_announcements_12mo`), an AI-talent stock (`ai_talent_stock`), public-sector AI deployments (`pub_ai_deployments`), submarine-cable capacity in Tbps (`cable_tbps`) or a cloud-region count (`cloud_regions`): the answer is that the number does not exist, and this record says why in one sentence, plus `replaced_by` naming the real series that does exist. Every value once published under these ids was fabricated or unlicensed; never quote one from memory.",
    kind: "frontier",
    addressing: { mode: "index", indexPath: "frontier-indicators/_index.json", arrayKey: "retired" },
    match: (e, a) => !a.id || String(e.id) === String(a.id),
    project: (rec, lang) => {
      const e = rec as Record<string, unknown>;
      return {
        data: {
          indicator_id: e.id,
          verdict: e.verdict,
          why: langField(e, "reason", lang),
          replaced_by: e.replaced_by,
        },
      };
    },
    searchable: true,
    searchText: (e) => `${e.id ?? ""} ${e.verdict ?? ""} · ${e.reason_es ?? ""} ${e.reason_en ?? ""} · ${arr(e.replaced_by).join(" ")}`,
    searchTitle: (e) => `Frontera · ${e.id} (${e.verdict})`,
    searchRef: (e) => ({ dataset: "frontier-gaps", id: String(e.id ?? "") }),
  },

  /* frontier corpus — the 41 sources behind the values, with licence + deep link */
  {
    id: "frontier-sources",
    title_es: "Corpus de frontera (fuentes y licencias)",
    title_en: "Frontier corpus (sources and licences)",
    summary:
      "filters: source (matches the key or the name), license (open / cc-by / share-alike). 41 sources — pass limit=41 for all of them. For each: its licence, its deep-link template where the source publishes per-record URLs (null for Ember and IRENA, whose values are still deep-linked at the citation), and `counts` — what that source actually counts and what it does NOT (DIRAC suppresses equipment columns; GEM's column is capacity ADDED, not installed; GitHub's topic counts never rise above a reporting threshold; GLEIF entities are not companies per country). Every source here is redistributable, which is why its values are baked; cite-only providers (AWS, Azure, GCP, TeleGeography, WIPO, OECD, RICYT) have NO baked values anywhere in the corpus by design.",
    kind: "frontier",
    addressing: { mode: "index", indexPath: "frontier-indicators/_index.json", arrayKey: "sources" },
    match: (e, a) =>
      (!a.source ||
        String(e.key).toLowerCase().includes(String(a.source).toLowerCase()) ||
        String(e.name).toLowerCase().includes(String(a.source).toLowerCase())) &&
      (!a.license || String(e.license) === String(a.license)),
    project: (rec, lang) => {
      const e = rec as Record<string, unknown>;
      return {
        data: {
          source_key: e.key,
          name: e.name,
          license: e.license,
          deep_link: e.deep_link,
          counts: langField(e, "counts", lang),
        },
      };
    },
  },

  /* elections (index) */
  {
    id: "elections",
    title_es: "Calendario electoral",
    title_en: "Electoral calendar",
    summary: "filters: country, status (completed/scheduled/tentative), level. 132 electoral events 2023-2028.",
    kind: "events",
    addressing: { mode: "index", indexPath: "elections/_index.json", arrayKey: "entries" },
    match: (e, a) =>
      (!a.country || eqIso(e.iso3, a.country)) &&
      (!a.status || String(e.status) === String(a.status)) &&
      (!a.level || String(e.level) === String(a.level)),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return { data: { country: e.iso3, title: e.title, level: e.level, date: e.date, status: e.status } };
    },
  },

  /* constitutional moments (index) */
  {
    id: "constitutional",
    title_es: "Momentos constitucionales",
    title_en: "Constitutional moments",
    summary: "filters: country, status, kind (referendum/amendment/constituent-assembly). 12 constitution-level reforms.",
    kind: "events",
    addressing: { mode: "index", indexPath: "constitutional/_index.json", arrayKey: "entries" },
    match: (e, a) =>
      (!a.country || eqIso(e.iso3, a.country)) &&
      (!a.status || String(e.status) === String(a.status)) &&
      (!a.kind || String(e.kind) === String(a.kind)),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return { data: { country: e.iso3, title: e.title, kind: e.kind, status: e.status } };
    },
  },

  /* financing instruments (index array) */
  {
    id: "financing",
    title_es: "Instrumentos de financiamiento",
    title_en: "Financing instruments",
    summary:
      "filters: type (grant, concessional-loan, blended, guarantee, equity, commercial-loan), country, sector, slug. 64 blended-finance / DFI instruments: issuer, type bucket, ticket range (ticket_min_usd / ticket_max_usd), eligibility text, window status and application URL. The catalog carries NO rate, tenor, grace period, concessionality grade or credit rating — never state one. `type` is a catalog bucket, not a verified concessionality grade.",
    kind: "finance",
    addressing: { mode: "index", indexPath: "financing-instruments/_index.json" },
    // Each PROVIDED key must match; unprovided keys don't constrain. (The old
    // clause OR-chained sector/parameter, so a set-but-unmatched sector fell
    // through to "match all" whenever parameter was unset.)
    match: (e, a) =>
      (!a.slug || String(e.slug) === String(a.slug)) &&
      (!a.type || String(e.type) === String(a.type)) &&
      // `countries_eligible` is a STRING on all 64 records, never an array, so
      // `arr()` returned [] and this filter matched NOTHING for every country
      // ever asked — while the summary advertised it. That is why a financing
      // question could report the corpus as holding no instruments.
      (!a.country || instrumentEligibleFor(e, String(a.country))) &&
      (!a.sector || arr(e.sectors).map(String).includes(String(a.sector))) &&
      (!a.parameter || arr(e.sectors).map(String).includes(String(a.parameter))),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return {
        data: {
          slug: e.slug, name: e.name_es, issuer: e.issuer, type: e.type, reimbursable: e.reimbursable,
          ticket: e.ticket_range_label, ticket_min_usd: e.ticket_min_usd, ticket_max_usd: e.ticket_max_usd,
          sectors: e.sectors, countries_eligible: e.countries_eligible,
          ...(e.status ? { window_status: e.status } : {}),
          ...(e.counterpart_pct != null ? { counterpart_pct: e.counterpart_pct } : {}),
          ...(e.disbursement_lag_months != null ? { disbursement_lag_months: e.disbursement_lag_months } : {}),
          application_url: e.application_url,
          terms_note: "No rate, tenor, grace or rating exists for this instrument in the corpus. State the ticket range and the application URL; never state a price or a term.",
        },
      };
    },
    searchable: true,
    searchText: (e) => `${e.name_es ?? ""} ${e.name_en ?? ""} · ${e.issuer ?? ""} · ${arr(e.sectors).join(" ")}`,
    searchTitle: (e) => String(e.name_es ?? "instrument"),
    // Per-record ref, NOT a constant: RRF keys hits by dataset_id+ref, so a
    // constant ref would collapse all 64 instruments into one fused hit (and
    // pile their ranks onto it). slug round-trips through the match filter.
    searchRef: (e) => ({ slug: String(e.slug ?? "") }),
  },

  /* markets screener — curated investment/macro panel (single shared file, sliced per country) */
  {
    id: "markets-screener",
    title_es: "Panel de inversión (screener de mercados)",
    title_en: "Investment panel (markets screener)",
    summary:
      "key: country (ISO3). 29 curated investment/macro indicators with the latest value, year and citation — GDP growth, total investment, FDI stock, fiscal balance, public debt, inflation, informality, WGI, R&D spend, tech exports. The \"can they afford it\" read for any pillar diagnosis. Interactive screener at /mercados.",
    kind: "indicators",
    addressing: { mode: "cell", keys: ["country"], path: () => "markets/screener-index.json" },
    project: (rec, lang, keys) => {
      const d = rec as Record<string, unknown>;
      const iso = String(keys?.country ?? "").toUpperCase();
      const byIso = (d?.data ?? {}) as Record<string, Record<string, Record<string, unknown> | null | undefined>>;
      const row = byIso[iso];
      if (!row) return { data: null };
      const genYear = yr(String(d.generated_at ?? ""));
      const citationIds: string[] = [];
      const citationFallbacks: ChatCitation[] = [];
      const defs = arr(d.indicators) as Record<string, unknown>[];
      const indicators = defs.flatMap((ind) => {
        const cell = row[String(ind.id)];
        if (!cell || cell.v == null) return []; // drop absent/null values (and the s series entirely)
        const label = (ind.label ?? {}) as Record<string, unknown>;
        const cid = cell.c ? String(cell.c) : undefined;
        const year = typeof cell.y === "number" ? cell.y : undefined;
        if (cid) {
          citationIds.push(cid);
          // The baked cell cites a per-vintage id (…-<iso>-<year>) that can
          // trail the global registry (e.g. WEO projection years) — mint a
          // fallback so the chip always resolves; the global record wins.
          citationFallbacks.push({
            id: cid,
            source: String(ind.source ?? "Futuros · panel de inversión"),
            title: `${String(label.es ?? ind.id)} — ${iso}`,
            url: "/mercados",
            ...(year != null ? { year } : {}),
          });
        }
        return [
          {
            id: ind.id,
            label: (lang !== "es" && label[lang]) || label.es,
            unit: ind.unit,
            category: ind.category,
            good_direction: ind.good_direction,
            value: cell.v,
            vintage_year: cell.y,
            // WEO series include projection years — flag values dated past the bake
            ...(genYear != null && year != null && year > genYear ? { projection: true } : {}),
            ...(cid ? { citation_id: cid } : {}),
          },
        ];
      });
      return {
        data: { country: iso, generated_at: d.generated_at, note: cap(d.note, 300), indicators },
        citationIds,
        citationFallbacks,
      };
    },
  },

  /* stakeholder positions (index) */
  {
    id: "positions",
    title_es: "Posiciones (marcos contrapuestos)",
    title_en: "Stakeholder positions (opposing framings)",
    summary: "filters: parameter, id. Opposing framings on contested questions, linked to cases and pilots.",
    kind: "positions",
    addressing: { mode: "index", indexPath: "positions/_index.json", arrayKey: "pairs" },
    match: (e, a) =>
      (!a.id || String(e.id) === String(a.id)) &&
      (!a.parameter || arr(e.parameters).map(String).includes(String(a.parameter))),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return { data: { id: e.id, topic: e.topic, parameters: e.parameters, case_slugs: e.case_slugs, pilot_slugs: e.pilot_slugs } };
    },
    searchable: true,
    searchText: (e) => String(e.topic ?? ""),
    searchTitle: (e) => String(e.topic ?? "position"),
    // Per-record ref (see financing) — a constant ref would fuse all pairs
    // into one RRF hit and give get_dataset nothing to re-fetch by.
    searchRef: (e) => ({ id: String(e.id ?? "") }),
  },

  /* regulation observatory — coverage map (index over pillar × country cells) */
  {
    id: "regulation-observatory",
    title_es: "Observatorio regulatorio (cobertura por pilar y país)",
    title_en: "Regulatory observatory (coverage per pillar and country)",
    summary: "filters: country, parameter. Coverage map of the legal observatory (2,257 instruments, 25 countries × 10 pillars): framework status, instrument count and latest year per cell. Instrument detail: get_dataset id=regulation parameter=<pillar> country=<ISO>. Composite score per country: get_dataset id=regulation-icr.",
    kind: "regulation",
    addressing: { mode: "index", indexPath: "regulation/_index.json", arrayKey: "cells" },
    match: (e, a) =>
      (!a.country || eqIso(e.iso3, a.country)) &&
      (!a.parameter || String(e.pillar) === String(a.parameter)),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      return { data: { country: e.iso3, pillar: e.pillar, framework_status: e.framework_status, instrument_count: e.instrument_count, latest_year: e.latest_year } };
    },
  },

  /* regulation — instrument catalog for one pillar × country cell */
  {
    id: "regulation",
    title_es: "Observatorio regulatorio (instrumentos por pilar y país)",
    title_en: "Regulatory observatory (instruments per pillar and country)",
    summary: "keys: parameter+country. Legal instruments (laws, decrees, strategies, bills, constitutional processes) for one pillar in one country: framework status plus per-instrument reference, authority, enactment date, summary and source URL. Coverage map: get_dataset id=regulation-observatory.",
    kind: "regulation",
    addressing: { mode: "cell", keys: ["parameter", "country"], path: (k) => `regulation/${k.parameter}__${k.country}.json` },
    project: (rec, lang) => {
      const d = rec as Record<string, unknown>;
      if (!d || !d.iso3) return { data: null };
      // Climate/environment cells reach 100+ instruments (~100 KB files). Keep
      // the file's curated order (principal instrument first) and cap at 15,
      // reporting the true total so the model can say what it is not showing.
      const all = arr(d.instruments) as Record<string, unknown>[];
      const items = all.slice(0, 15);
      const citations: ChatCitation[] = items.map((i) => ({
        id: String(i.id),
        source: String(i.source_name ?? i.source_key ?? "registro legal"),
        title: String(i.title ?? ""),
        url: String(i.url ?? ""),
        year: yr(String(i.enacted ?? "")),
      }));
      const instruments = items.map((i) => ({
        citation_id: i.id,
        title: i.title,
        type: i.type,
        status: i.status,
        level: i.level,
        reference: i.reference,
        authority: i.authority,
        enacted: i.enacted,
        summary: langField(i as Record<string, unknown>, "summary", lang) ?? i.summary,
        tags: i.tags,
      }));
      return {
        data: {
          country: d.country, iso3: d.iso3, pillar: d.pillar, pillar_label: d.pillar_label,
          framework_status: d.framework_status, instrument_count: d.instrument_count,
          latest_year: d.latest_year, summary: langField(d, "summary", lang) ?? d.summary,
          instruments, shown: items.length,
        },
        citations,
      };
    },
  },

  /* regulation — the flat instrument catalog, searchable across every cell.
     ACT-19: "51 instrumentos" is not an answer, and until this entry existed the
     regulation corpus was reachable ONLY by knowing the pillar×country address,
     was absent from search_corpus, and had ZERO entries in the semantic index.
     Registering the flat catalog makes every law reachable by SUBJECT; the BM25
     arm walks index-mode datasets live, so it works without re-baking the
     embeddings. */
  {
    id: "regulation-instruments",
    title_es: "Instrumentos legales (catálogo completo, buscable)",
    title_en: "Legal instruments (full searchable catalog)",
    summary:
      "filters: country, parameter (pillar), type (law/decree/strategy/bill/constitution), status, id, query. The 2,257 instruments of the legal observatory as ONE searchable catalog: title, reference (the law number), authority, enactment date, status, summary, source URL and citation_id. Use it to NAME the law behind a topic instead of quoting an instrument count. Article text where it exists: get_dataset id=regulation-provisions country=<ISO>. Per-cell view: get_dataset id=regulation parameter=<pillar> country=<ISO>.",
    kind: "regulation",
    addressing: { mode: "index", indexPath: "regulation/_instruments.json", arrayKey: "instruments" },
    match: (e, a) =>
      (!a.country || eqIso(e.iso3, a.country)) &&
      (!a.parameter || String(e.pillar) === String(a.parameter)) &&
      (!a.type || String(e.type) === String(a.type)) &&
      (!a.status || String(e.status) === String(a.status)) &&
      (!a.id || String(e.id) === String(a.id)) &&
      (!a.query || fold(instrumentText(e)).includes(fold(a.query))),
    project: (rec, lang) => {
      const i = rec as Record<string, unknown>;
      const id = String(i.id ?? "");
      return {
        data: {
          citation_id: id,
          country: i.iso3,
          pillar: i.pillar,
          title: i.title,
          reference: i.reference,
          type: i.type,
          status: i.status,
          authority: i.authority,
          enacted: i.enacted,
          year: i.year,
          summary: langField(i, "summary", lang) ?? i.summary,
          tags: i.tags,
          // 169 of the 2,257 records are illustrative bill-tracker and
          // constitutional-process scenarios. They carry synthetic:true and the
          // prompt forbids naming one as existing law, so the flag must survive
          // the projection rather than being quietly dropped.
          ...(i.synthetic === true ? { synthetic: true } : {}),
          // Article-level text exists only where the source publishes it
          // (Constitute, CC-BY). Reporting the count is what stops the model
          // promising an article it cannot quote.
          provisions: typeof i.provisions === "number" ? i.provisions : 0,
        },
        citations: [
          {
            id,
            source: String(i.source_name ?? i.source_key ?? "registro legal"),
            title: String(i.title ?? ""),
            url: String(i.url ?? ""),
            ...(typeof i.year === "number" ? { year: i.year } : {}),
          },
        ],
      };
    },
    searchable: true,
    searchText: instrumentText,
    searchTitle: (e) => `${e.title ?? ""}${e.reference ? ` (${e.reference})` : ""}`,
    searchRef: (e) => ({ dataset: "regulation-instruments", id: String(e.id ?? "") }),
  },

  /* regulation — article-level provisions, where the source publishes them */
  {
    id: "regulation-provisions",
    title_es: "Articulado de los instrumentos (donde la fuente lo publica)",
    title_en: "Article-level provisions (where the source publishes them)",
    summary:
      "key: country (ISO3); optional parameter (pillar) filter. The ARTICLES themselves (number, label, text, hierarchy) for the instruments whose source publishes machine-readable text: today the 25 constitutions (Constitute Project, CC-BY, 7,225 provisions). Use it to quote the specific article that regulates a topic instead of the whole instrument. Instruments with no article text report provisions:0 in regulation-instruments; never infer an article number.",
    kind: "regulation",
    addressing: { mode: "byCountry", path: (iso) => `regulation/provisions/${iso}.json` },
    project: (rec, _lang, keys) => {
      const f = rec as Record<string, unknown>;
      if (!f || !f.iso3) return { data: null };
      const pillar = keys?.parameter;
      const all = arr(f.provisions) as Record<string, unknown>[];
      const wanted = pillar
        ? all.filter((p) => arr(p.pillars).map(String).includes(pillar) || String(p.pillar ?? "") === pillar)
        : all;
      // Constitutions run to hundreds of articles; the model needs the ones that
      // bear on the pillar, with their real text, not the whole document.
      const items = wanted.slice(0, 12);
      return {
        data: {
          country: f.country,
          iso3: f.iso3,
          instrument: f.instrument_title,
          instrument_ids: f.instrument_ids,
          source: f.source_name,
          license: f.license,
          attribution: f.attribution,
          url: f.url,
          lang: f.lang,
          is_translation: f.is_translation,
          provision_count: f.provision_count,
          ...(pillar ? { filtered_by_pillar: pillar, matched: wanted.length } : {}),
          shown: items.length,
          provisions: items.map((p) => ({
            id: p.id,
            number: p.number,
            label: p.label,
            kind: p.kind,
            text: cap(p.text, 1200),
            ...(Array.isArray(p.context) && p.context.length ? { context: p.context } : {}),
          })),
          note: "Texto del articulado reproducido de la fuente con atribución. Cita el instrumento por su citation_id (regulation-instruments) y nombra el artículo por su `number`/`label`; nunca infieras un número de artículo.",
        },
        citationIds: arr(f.instrument_ids).map(String),
      };
    },
  },

  /* regulation — ICR composite (Índice de Cobertura Regulatoria) per country */
  {
    id: "regulation-icr",
    title_es: "Índice de Cobertura Regulatoria (ICR)",
    title_en: "Regulatory Coverage Index (ICR)",
    summary:
      "filters: country. Per-country ICR score 0-100 = 0.45×amplitud (pillars with a framework) + 0.30×vigencia (in force) + 0.25×actualidad (recent activity), with regional rank, the three subscores, covered/in-force/recent pillar counts, total instruments, latest year and gap pillars (no framework yet). Instrument detail: get_dataset id=regulation parameter=<pillar> country=<ISO>.",
    kind: "regulation",
    addressing: { mode: "index", indexPath: "regulation/_analytics.json", arrayKey: "icr" },
    match: (e, a) => !a.country || eqIso(e.iso3, a.country),
    project: (rec) => {
      const e = rec as Record<string, unknown>;
      const cid = `icr-${String(e.iso3 ?? "").toLowerCase()}`;
      return {
        data: {
          country: e.iso3,
          icr: e.icr,
          rank: e.rank,
          amplitud: e.amplitud,
          vigencia: e.vigencia,
          actualidad: e.actualidad,
          covered_pillars: e.covered_pillars,
          inforce_pillars: e.inforce_pillars,
          recent_pillars: e.recent_pillars,
          total_instruments: e.total_instruments,
          latest_year: e.latest_year,
          gap_pillars: e.gaps,
          citation_id: cid,
        },
        citations: [
          {
            id: cid,
            source: "Futuros · Observatorio regulatorio",
            title: `ICR — ${String(e.country ?? e.iso3 ?? "")}`,
            url: "/governance/regulacion",
            ...(e.latest_year != null ? { year: Number(e.latest_year) } : {}),
          },
        ],
      };
    },
  },

  /* democracy — Índice de Resiliencia Democrática (single regional file) */
  {
    id: "democracy-resilience",
    title_es: "Observatorio de resiliencia democrática",
    title_en: "Democratic resilience observatory",
    summary: "no keys (single regional file; optional country arg is ignored). Índice de Resiliencia Democrática for all 25 countries: composite 0-100, 5y/10y deltas, trajectory, binding constraint, three sub-index scores (rule of law, anticorruption, liberties) and the worst-drifting cited indicator per country. Yearly series live on /governance/observatorio.",
    kind: "indicators",
    addressing: { mode: "cell", keys: [], path: () => "democracy/resilience.json" },
    project: (rec) => {
      const d = rec as Record<string, unknown>;
      const geos = d?.geographies as Record<string, Record<string, unknown>> | undefined;
      if (!geos) return { data: null };
      // backsliding[] carries the worst-drifting indicator (with a globally
      // resolvable citation_id) per geo — join it onto the per-country rows so
      // one fetch answers both "who is backsliding" and "on what evidence".
      const worstByGeo = new Map(arr(d.backsliding).map((b) => [String((b as Record<string, unknown>).geo), b as Record<string, unknown>]));
      const citationIds: string[] = [];
      const countries = Object.entries(geos).map(([iso, g]) => {
        const bc = (g.binding_constraint ?? {}) as Record<string, unknown>;
        const subs = (g.subindices ?? {}) as Record<string, Record<string, unknown>>;
        const w = worstByGeo.get(iso)?.worst_indicator as Record<string, unknown> | undefined;
        if (w?.citation_id) citationIds.push(String(w.citation_id));
        return {
          country: iso,
          composite: g.composite,
          delta_5y: g.delta_5y,
          delta_10y: g.delta_10y,
          trajectory: g.trajectory,
          binding_constraint: { subindex: bc.subindex_key, label: bc.label_es, score: bc.score },
          subindices: Object.fromEntries(Object.entries(subs).map(([k, s]) => [k, s.score])),
          latest_year: g.latest_year,
          confidence: g.confidence,
          ...(w ? { worst_indicator: { id: w.id, label: w.label, source: w.source, citation_id: w.citation_id, delta: w.delta, from_year: w.from_year, to_year: w.to_year } } : {}),
        };
      });
      return {
        data: { method: cap(d.method, 400), scope: d.scope, year_min: d.year_min, year_max: d.year_max, regional: d.regional, countries },
        citationIds,
      };
    },
  },

  /* country history — cited narrative + timeline (one file per country) */
  {
    id: "country-history",
    title_es: "Historia del país (narrativa citada y cronología)",
    title_en: "Country history (cited narrative and timeline)",
    summary: "key: country (ISO3). Cited historical arc for one country: one-line arc, narrative (markdown) and a key-event timeline from the colonial era to today. Subnational: get_dataset id=state-history country=<ISO> state=<ADM1 code>.",
    kind: "history",
    addressing: { mode: "byCountry", path: (iso) => `country-history/${iso}.json` },
    project: (rec, lang) => {
      const d = rec as Record<string, unknown>;
      if (!d || !d.iso3) return { data: null };
      const events = arr(d.events).map((ee) => {
        const e = ee as Record<string, unknown>;
        return { year: e.year, era: langField(e, "era", lang), title: langField(e, "title", lang), note: langField(e, "note", lang) };
      });
      return {
        data: { country: d.iso3, updated: d.updated, arc: langField(d, "arc", lang), narrative_md: langField(d, "narrative_md", lang), events },
        citations: (d.citations as ChatCitation[]) ?? [],
      };
    },
  },

  /* state history — cited narrative + timeline (one file per ADM1 state) */
  {
    id: "state-history",
    title_es: "Historia subnacional (estado / departamento)",
    title_en: "Subnational history (state / department)",
    summary: "keys: country+state, where state is the atlas ADM1 code (the ?state= code on /atlas, e.g. BRA state=SP, ARG state=B). 456 cited state/department histories: arc, narrative and key-event timeline. If the code is unknown, answer from country-history instead of guessing.",
    kind: "history",
    addressing: { mode: "cell", keys: ["country", "state"], path: (k) => `state-history/${k.country}-${k.state.toUpperCase()}.json` },
    project: (rec, lang) => {
      const d = rec as Record<string, unknown>;
      if (!d || !d.iso3) return { data: null };
      const events = arr(d.events).map((ee) => {
        const e = ee as Record<string, unknown>;
        return { year: e.year, era: langField(e, "era", lang), title: langField(e, "title", lang), note: langField(e, "note", lang) };
      });
      return {
        data: { country: d.iso3, state_code: d.state_code, state: d.state_name, updated: d.updated, arc: langField(d, "arc", lang), narrative_md: langField(d, "narrative_md", lang), events },
        citations: (d.citations as ChatCitation[]) ?? [],
      };
    },
  },

  /* source documents — the press/analysis layer the signals are extracted from */
  {
    id: "documents",
    title_es: "Documentos fuente (prensa y análisis por pilar y país)",
    title_en: "Source documents (press and analysis per pillar and country)",
    summary: "keys: parameter+country. The curated source-document layer behind the signals: recent press/analysis items (title, source, tier, date, snippet, URL) for one pillar in one country. Every item returns as a citation; quote from the snippet, not from memory.",
    kind: "news",
    addressing: { mode: "cell", keys: ["parameter", "country"], path: (k) => `documents/${k.parameter}__${k.country}.json` },
    project: (rec) => {
      const items = arr(rec).slice(0, 10) as Record<string, unknown>[];
      if (!items.length) return { data: null };
      const citations: ChatCitation[] = items.map((s) => ({
        id: String(s.id),
        source: String(s.source ?? hostnameOf(String(s.url ?? ""))),
        title: String(s.title ?? ""),
        url: String(s.url ?? ""),
        year: yr(String(s.date ?? "")),
      }));
      const data = items.map((s) => ({
        citation_id: s.id,
        title: s.title,
        source: s.source,
        source_tier: s.source_tier,
        date: s.date,
        snippet: cap(s.snippet, 400),
      }));
      return { data, citations };
    },
  },

  // Colombia · Sala de Crisis. Registered as one spread so the crisis domain
  // stays in its own module (server/chat/colombia-corpus.ts) and this file takes
  // a single append-only line. The specs there enforce the corpus's provenance
  // rule: official aggregates carry a citation, synthetic records carry a
  // demo stamp and no citation, ever.
  ...COLOMBIA_DATASETS,
];

const BY_ID = new Map(DATASETS.map((d) => [d.id, d]));
export function getDatasetSpec(id: string): DatasetSpec | undefined {
  return BY_ID.get(id);
}

/** Compact catalog block for the system prompt — id, label, summary per dataset. */
export function datasetsCatalog(): string {
  return DATASETS.map((d) => `- \`${d.id}\` — ${d.title_es}. ${d.summary}`).join("\n");
}
