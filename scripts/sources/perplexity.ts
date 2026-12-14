/**
 * perplexity.ts — Perplexity Sonar as a question-driven document-discovery source.
 *
 * Sonar answers a focused question with a web-grounded synthesis PLUS a list of
 * cited sources (`search_results` / `citations`). Futuros uses those CITED SOURCES,
 * not the synthesis: for each (pillar × country) it asks "what are the most
 * significant recent developments in <theme> in <country>?" and maps every returned
 * source → a `DocumentItem` (real title + URL) that flows through the existing
 * documents → signals pipeline (snippet+link only; figures are later extracted from
 * the primary sources, never from Sonar's synthesized prose — honesty preserved).
 *
 * Free-first & frugal: cheapest model (`sonar`), capped tokens, rate-limited,
 * env-gated. A missing PERPLEXITY_API_KEY ⇒ provider disabled (returns []), never throws.
 */

import {
  type Provider, type DocumentItem, type DocumentQuery, type SourceTier,
  cleanSnippet, normalizeUrl, sha1, sleep,
} from "./lib";

const PPLX_ENDPOINT = "https://api.perplexity.ai/chat/completions";
const PPLX_MODEL = process.env.PERPLEXITY_MODEL ?? "sonar";

/** Per-pillar Spanish theme used to phrase the research question. */
const PILLAR_THEME: Record<string, string> = {
  salud: "el sistema de salud, la cobertura sanitaria y las políticas de salud pública",
  educacion: "la educación, la cobertura escolar, los aprendizajes y la reforma educativa",
  "trabajo-economia": "el empleo, la informalidad laboral, el crecimiento económico y la desigualdad de ingresos",
  seguridad: "la seguridad ciudadana, el crimen organizado, los homicidios y la violencia",
  "justicia-estado-derecho": "el estado de derecho, la independencia judicial, la corrupción y el sistema de justicia",
  "medio-ambiente-clima": "el cambio climático, la deforestación, las energías renovables y las emisiones",
  infraestructura: "la infraestructura de transporte, la banda ancha, la conectividad y la brecha digital",
  "innovacion-soberania-tecnologica": "la inteligencia artificial, la innovación tecnológica, los centros de datos y la soberanía digital",
  "cohesion-social-inclusion": "la desigualdad social, la inclusión, los pueblos indígenas y la brecha de género",
  "gobernanza-democratica": "la democracia, la transparencia, la integridad electoral y la participación ciudadana",
};

function recencyFilter(daysBack: number): "day" | "week" | "month" | "year" {
  if (daysBack <= 1) return "day";
  if (daysBack <= 7) return "week";
  if (daysBack <= 31) return "month";
  return "year";
}

function hostnameOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}
function tierForUrl(url: string): SourceTier {
  const h = hostnameOf(url);
  if (/(^|\.)(gob|gov)\.[a-z]{2,3}$/.test(h) || h.includes(".gob.") || h.includes(".gov.")) return "primary";
  return "secondary";
}

// ── Rate-limited client (the free tier is strict; one call per cell) ──────────
const PPLX_MAX_CONCURRENT = Math.max(1, Number(process.env.PERPLEXITY_MAX_CONCURRENT ?? 2));
const PPLX_MIN_GAP_MS = Math.max(0, Number(process.env.PERPLEXITY_MIN_GAP_MS ?? 700));
const PPLX_MAX_RETRIES = Math.max(0, Number(process.env.PERPLEXITY_MAX_RETRIES ?? 3));
let pplxActive = 0;
let pplxLastStart = 0;
const pplxWaiters: Array<() => void> = [];
async function acquire(): Promise<void> {
  if (pplxActive >= PPLX_MAX_CONCURRENT) await new Promise<void>((r) => pplxWaiters.push(r));
  pplxActive++;
  const gap = pplxLastStart + PPLX_MIN_GAP_MS - Date.now();
  if (gap > 0) await sleep(gap);
  pplxLastStart = Date.now();
}
function release(): void { pplxActive = Math.max(0, pplxActive - 1); pplxWaiters.shift()?.(); }

export interface PplxSource { title?: string; url: string; date?: string }
export interface PplxResult { content: string; sources: PplxSource[] }

export interface PplxMessage { role: "system" | "user" | "assistant"; content: string }

/** One Sonar chat-completion. Returns null when keyless or on give-up. */
export async function perplexityChat(
  messages: PplxMessage[],
  opts: { maxTokens?: number; recency?: "day" | "week" | "month" | "year"; temperature?: number; model?: string } = {},
): Promise<PplxResult | null> {
  const key = process.env.PERPLEXITY_API_KEY;
  if (!key) return null;
  const body: Record<string, unknown> = {
    model: opts.model ?? PPLX_MODEL,
    messages,
    max_tokens: opts.maxTokens ?? 600,
    temperature: opts.temperature ?? 0.2,
    return_related_questions: false,
  };
  if (opts.recency) body.search_recency_filter = opts.recency;

  await acquire();
  try {
    for (let attempt = 0; attempt <= PPLX_MAX_RETRIES; attempt++) {
      let res: Response;
      try {
        res = await fetch(PPLX_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
          body: JSON.stringify(body),
        });
      } catch {
        if (attempt === PPLX_MAX_RETRIES) return null;
        await sleep(Math.min(800 * 2 ** attempt, 8000));
        continue;
      }
      if (res.ok) {
        const j = (await res.json()) as any;
        const content = String(j?.choices?.[0]?.message?.content ?? "");
        // Newer API returns search_results [{title,url,date}]; older returns citations [url].
        const sr: PplxSource[] = Array.isArray(j?.search_results)
          ? j.search_results.filter((s: any) => s?.url).map((s: any) => ({ title: s.title, url: String(s.url), date: s.date }))
          : Array.isArray(j?.citations)
            ? j.citations.filter(Boolean).map((u: any) => ({ url: String(u) }))
            : [];
        return { content, sources: sr };
      }
      if ((res.status === 429 || res.status >= 500) && attempt < PPLX_MAX_RETRIES) {
        const ra = Number(res.headers.get("retry-after"));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 800 * 2 ** attempt;
        await sleep(Math.min(wait, 12_000));
        continue;
      }
      return null; // non-retryable (4xx other than 429) or retries exhausted
    }
    return null;
  } finally {
    release();
  }
}

// ── Document provider ─────────────────────────────────────────────────────────

const perplexityDocProvider: Provider = {
  key: "perplexity",
  tierFor: tierForUrl,
  enabled: () => !!process.env.PERPLEXITY_API_KEY,
  fetch: async (q) => {
    const theme = PILLAR_THEME[q.parameter];
    if (!theme) return [];
    const question =
      `Enumera los desarrollos, anuncios de política y noticias más significativos sobre ${theme} ` +
      `en ${q.country_es} en el período reciente. Prioriza fuentes primarias (gobierno, organismos ` +
      `oficiales, prensa seria). Sé conciso y cita cada afirmación.`;
    const res = await perplexityChat(
      [
        { role: "system", content: "Eres un analista de políticas públicas para América Latina. Cita fuentes primarias verificables." },
        { role: "user", content: question },
      ],
      { recency: recencyFilter(q.daysBack), maxTokens: 700 },
    );
    if (!res || !res.sources.length) return [];
    const items: DocumentItem[] = [];
    const seen = new Set<string>();
    for (const s of res.sources) {
      const key = normalizeUrl(s.url);
      if (seen.has(key)) continue;
      seen.add(key);
      // Snippet = the SOURCE's real title (verbatim from search_results), never
      // Sonar's synthesized prose — so a downstream figure can only trace to a
      // primary source's own words.
      const title = (s.title || hostnameOf(s.url) || "Fuente").trim();
      items.push({
        id: `perplexity-${sha1(key).slice(0, 12)}`,
        title,
        source: hostnameOf(s.url) || "Perplexity",
        source_tier: tierForUrl(s.url),
        provider: "perplexity",
        date: s.date && !Number.isNaN(new Date(s.date).getTime()) ? new Date(s.date).toISOString() : "",
        snippet: cleanSnippet(title),
        url: s.url,
        parameter: q.parameter,
        geography_id: q.geography_id,
        lang: "es",
      });
    }
    return items;
  },
};

export const PERPLEXITY_PROVIDERS: Provider[] = [perplexityDocProvider];
