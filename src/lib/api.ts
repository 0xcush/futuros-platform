// pure-frontend API layer. All data comes from /public/data/*.json baked
// once at scaffold time. Zero backend, zero LLM, zero network beyond same-origin.

import type { ParameterPayload, NewsItem, DocumentItem, Signal } from "../types/parameter";
import type { RegulationCell } from "../types/regulation";
import type { TrendData, SocialRollup, TrendsIndex } from "../types/trends";
import type { CivicData, CivicIndex } from "../types/civic";
import type { AttentionData, AttentionIndex } from "../types/attention";
import { mockParameterPayload, mockNews } from "./mocks";

interface ServerEnvelopeReady {
  status: "ready";
  parameter_slug: string;
  geography_iso: string;
  payload: ParameterPayload;
  quarantine?: boolean;
  confidence?: "high" | "medium" | "low" | null;
  generated_at?: string;
}

export interface ParameterFetchResult {
  payload: ParameterPayload;
  source: "static" | "mock";
  status: "ready" | "not_generated" | "quarantined";
  quarantineReason?: string;
}

async function tryStatic<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(path);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Loads a pre-baked parameter cache row. The bake script writes one file per
 * (parameter × geography) into /data/parameter-cache/<slug>__<iso>.json.
 *
 * If the file doesn't exist (e.g. country we don't have content for yet),
 * fall back to the existing deterministic mock so the UI still renders all
 * 10 blocks without breaking.
 */
export async function fetchParameter(slug: string, geographyId: string): Promise<ParameterFetchResult> {
  const candidates = [geographyId];
  const dash = geographyId.indexOf("-");
  if (dash > 0) candidates.push(geographyId.slice(0, dash));

  for (const key of candidates) {
    const env = await tryStatic<ServerEnvelopeReady>(
      `/data/parameter-cache/${encodeURIComponent(slug)}__${encodeURIComponent(key)}.json`,
    );
    if (env && env.status === "ready" && env.payload) {
      const payload: ParameterPayload = {
        ...env.payload,
        quarantine: !!env.quarantine,
      } as ParameterPayload;
      // Baked envelopes pre-date the state-resolution heatmap. If they carry
      // country-level rows (no `label` / `country_id`), overlay the state grid
      // from the deterministic mock so the heatmap renders at the new resolution
      // without requiring a re-bake.
      const needsStateOverlay =
        !payload.heatmap.length ||
        payload.heatmap.every((r) => !("label" in r) || r.label == null);
      if (needsStateOverlay) {
        const mock = mockParameterPayload(slug, geographyId);
        payload.heatmap = mock.heatmap;
      }
      return {
        payload,
        source: "static",
        status: env.quarantine ? "quarantined" : "ready",
      };
    }
  }

  return {
    payload: mockParameterPayload(slug, geographyId),
    source: "mock",
    status: "not_generated",
  };
}

export async function fetchNews(slug: string, geographyId: string): Promise<NewsItem[]> {
  const items =
    (await tryStatic<NewsItem[]>(`/data/news/${encodeURIComponent(slug)}__${encodeURIComponent(geographyId)}.json`)) ??
    (await tryStatic<NewsItem[]>("/data/news/_default.json")) ??
    null;
  if (items && items.length) return items;
  return mockNews(slug, geographyId);
}

/**
 * Multi-provider documents (newspapers / RSS / gazettes / search) with provider
 * + source_tier. Falls back to projecting the legacy news/ file onto the
 * DocumentItem shape so older baked data still renders.
 */
export async function fetchDocuments(slug: string, geographyId: string): Promise<DocumentItem[]> {
  const docs = await tryStatic<DocumentItem[]>(
    `/data/documents/${encodeURIComponent(slug)}__${encodeURIComponent(geographyId)}.json`,
  );
  if (docs && docs.length) return docs;
  // Legacy fallback: project NewsItem[] (no tier/provider) onto DocumentItem.
  const news = await fetchNews(slug, geographyId);
  return news.map((n) => ({ ...n, provider: "news", source_tier: "secondary" as const }));
}

/** Extracted, cited signals for a (parameter × geography). Empty if none baked. */
export async function fetchSignals(slug: string, geographyId: string): Promise<Signal[]> {
  const items = await tryStatic<Signal[]>(
    `/data/signals/${encodeURIComponent(slug)}__${encodeURIComponent(geographyId)}.json`,
  );
  return items ?? [];
}

/**
 * Social-trend ("pulse") cell for a (pillar × country) — volume, velocity,
 * sentiment, emerging topics and a per-state breakdown, baked by bake-trends.ts.
 * A subnational geography_id falls back to its country slice. Null when none baked.
 */
export async function fetchTrends(slug: string, geographyId: string): Promise<TrendData | null> {
  const candidates = [geographyId];
  const dash = geographyId.indexOf("-");
  if (dash > 0) candidates.push(geographyId.slice(0, dash));
  for (const key of candidates) {
    if (!/^[A-Z]{3}$/.test(key)) continue; // skip LATAM / non-country ids
    const cell = await tryStatic<TrendData>(
      `/data/social-trends/${encodeURIComponent(slug)}__${encodeURIComponent(key)}.json`,
    );
    if (cell) return cell;
  }
  return null;
}

/** Country-level social rollup (cross-pillar) for the pulse panel + map. */
export async function fetchSocialRollup(geographyId: string): Promise<SocialRollup | null> {
  const candidates = [geographyId];
  const dash = geographyId.indexOf("-");
  if (dash > 0) candidates.push(geographyId.slice(0, dash));
  for (const key of candidates) {
    if (!/^[A-Z]{3}$/.test(key)) continue;
    const rollup = await tryStatic<SocialRollup>(`/data/social/${encodeURIComponent(key)}.json`);
    if (rollup) return rollup;
  }
  return null;
}

/** Global trends manifest + hot leaderboard (the /pulso board). Null if none baked. */
export async function fetchTrendsIndex(): Promise<TrendsIndex | null> {
  return tryStatic<TrendsIndex>("/data/social-trends/_index.json");
}

/** Civic pulse (GDELT Events / CAMEO) for a country. Null if none baked. */
export async function fetchCivic(geographyId: string): Promise<CivicData | null> {
  const candidates = [geographyId];
  const dash = geographyId.indexOf("-");
  if (dash > 0) candidates.push(geographyId.slice(0, dash));
  for (const key of candidates) {
    if (!/^[A-Z]{3}$/.test(key)) continue;
    const civic = await tryStatic<CivicData>(`/data/civic/${encodeURIComponent(key)}.json`);
    if (civic) return civic;
  }
  return null;
}

/** Global civic ranking (unrest/climate board). Null if none baked. */
export async function fetchCivicIndex(): Promise<CivicIndex | null> {
  return tryStatic<CivicIndex>("/data/civic/_index.json");
}

/** Civic attention (Wikipedia pageviews of tracked decision-makers) for a country. */
export async function fetchAttention(geographyId: string): Promise<AttentionData | null> {
  const candidates = [geographyId];
  const dash = geographyId.indexOf("-");
  if (dash > 0) candidates.push(geographyId.slice(0, dash));
  for (const key of candidates) {
    if (!/^[A-Z]{3}$/.test(key)) continue;
    const attn = await tryStatic<AttentionData>(`/data/attention/${encodeURIComponent(key)}.json`);
    if (attn) return attn;
  }
  return null;
}

/** Global attention ranking. Null if none baked. */
export async function fetchAttentionIndex(): Promise<AttentionIndex | null> {
  return tryStatic<AttentionIndex>("/data/attention/_index.json");
}

/**
 * Regulatory Observatory cell for a (pillar × country). Baked by
 * scripts/bake-regulation.ts to /data/regulation/<pillar>__<ISO3>.json. Cells
 * are keyed by ISO3 only (no subnational resolution), so a geography_id like
 * "ARG-BA" falls back to its country slice. Returns null when no cell exists
 * (honest coverage gap → the block renders a "sin marco" state).
 */
export async function fetchRegulationCell(
  pillar: string,
  geographyId: string,
): Promise<RegulationCell | null> {
  const candidates = [geographyId];
  const dash = geographyId.indexOf("-");
  if (dash > 0) candidates.push(geographyId.slice(0, dash));
  for (const key of candidates) {
    if (!/^[A-Z]{3}$/.test(key)) continue; // skip LATAM / non-country ids
    const cell = await tryStatic<RegulationCell>(
      `/data/regulation/${encodeURIComponent(pillar)}__${encodeURIComponent(key)}.json`,
    );
    if (cell) return cell;
  }
  return null;
}

/** Saves to localStorage instead of POSTing — no backend. */
export async function saveScenario(payload: unknown): Promise<{ id: string }> {
  const id = crypto.randomUUID();
  try {
    const key = "futuros.scenarios";
    const prev = JSON.parse(localStorage.getItem(key) ?? "[]");
    prev.push({ id, payload, saved_at: new Date().toISOString() });
    localStorage.setItem(key, JSON.stringify(prev));
  } catch {
    // ignore storage errors
  }
  return { id };
}

/**
 * "Generar narrativa" — no backend. Yields a deterministic stub narrative that
 * mentions the active scenario inputs so the simulator block looks alive.
 */
export async function* streamNarrative(args: {
  parameter: string;
  geography_id: string;
  intent: "narrate-scenario";
  inputs: Record<string, number>;
  citations: string[];
  lang?: "es" | "en" | "pt";
}): AsyncGenerator<string> {
  const g = args.geography_id, p = args.parameter;
  const byLang = {
    es:
      `Bajo los supuestos seleccionados para ${g} en la dimensión ${p}, ` +
      `el escenario sugiere mejoras moderadas en los indicadores primarios sin comprometer ` +
      `la equidad regional. La intervención más sensible al ajuste es el componente de ` +
      `inversión pública, que muestra elasticidad positiva [[cite:wb-wdi-2024]]. ` +
      `Persisten riesgos de captura institucional y desigualdad subnacional [[cite:cepal-equidad-2023]] ` +
      `que requieren co-diseño con sociedad civil.`,
    en:
      `Under the selected assumptions for ${g} in the ${p} dimension, ` +
      `the scenario suggests moderate improvements in the primary indicators without compromising ` +
      `regional equity. The intervention most sensitive to the adjustment is the public-investment ` +
      `component, which shows positive elasticity [[cite:wb-wdi-2024]]. ` +
      `Risks of institutional capture and subnational inequality persist [[cite:cepal-equidad-2023]] ` +
      `and require co-design with civil society.`,
    pt:
      `Sob os pressupostos selecionados para ${g} na dimensão ${p}, ` +
      `o cenário sugere melhorias moderadas nos indicadores primários sem comprometer ` +
      `a equidade regional. A intervenção mais sensível ao ajuste é o componente de ` +
      `investimento público, que mostra elasticidade positiva [[cite:wb-wdi-2024]]. ` +
      `Persistem riscos de captura institucional e desigualdade subnacional [[cite:cepal-equidad-2023]] ` +
      `que exigem co-desenho com a sociedade civil.`,
  };
  const text = byLang[args.lang ?? "es"] ?? byLang.es;
  for (const word of text.split(/(\s+)/)) {
    yield word;
    await new Promise((r) => setTimeout(r, 35));
  }
}
