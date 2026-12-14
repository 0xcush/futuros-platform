import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch, Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { Traced } from "@/components/Traced";
import { COUNTRIES } from "@/data/geographies";
import { useLang, type Lang } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";
import { useMetricL10n, type MetricL10n } from "@/lib/metric-l10n";
import { beginTrackedChatTurn } from "@/lib/chat-analytics";
import { useChatStore } from "@/store/chatStore";
import { useCitationsOptional } from "@/components/citations/CitationDrawer";
import type { ChatCitation } from "@server/chat/types";
import type { Citation } from "@/types/parameter";
import {
  assembleSala,
  type Mover,
  type Outlier,
  type SalaCard,
  type SalaFigure,
  type SalaInputs,
  type SalaKind,
} from "@/lib/sala-assemble";

/**
 * /sala — Sala de Situación: a personalized, cited situation-room front-door.
 *
 * AGGREGATES (never duplicates) the single most important item from each
 * analytical layer — instability, biggest mover, top anomaly, live source
 * contradiction, nearest forecast, next election, rising attention — into one
 * severity-ranked screen for a decision-maker, and links back out to each full
 * surface. Pure client-side assembly from already-baked JSON; the deterministic
 * ranker + selectors live in sala-assemble.ts (unit-tested). Zero backend, zero
 * LLM until the user clicks "profundizar en el chat".
 */

const REGION = "LATAM";
const NOW = () => new Date().toISOString();

const KIND_LABEL: Record<Lang, Record<SalaKind, string>> = {
  es: { instability: "Presión de inestabilidad", mover: "Mayor movimiento", anomaly: "Anomalía principal", contradiction: "Contradicción de fuentes", forecast: "Previsión más próxima", election: "Próxima elección", attention: "Atención en ascenso" },
  en: { instability: "Instability pressure", mover: "Biggest move", anomaly: "Top anomaly", contradiction: "Source contradiction", forecast: "Nearest forecast", election: "Next election", attention: "Rising attention" },
  pt: { instability: "Pressão de instabilidade", mover: "Maior movimento", anomaly: "Anomalia principal", contradiction: "Contradição de fontes", forecast: "Previsão mais próxima", election: "Próxima eleição", attention: "Atenção em ascensão" },
};

const UI: Record<Lang, Record<string, string>> = {
  es: { crumb: "Sala de Situación", title: "Sala de Situación", pick: "País", region: "Toda la región", intro: "Lo que hay que saber ahora: la señal más importante de cada capa, ordenada por severidad y citada, con la fecha de corte de cada capa. Cada tarjeta enlaza a su tablero completo.", detail: "Ver detalle", chat: "Profundizar en el chat", empty: "Sin señales destacadas para esta selección.", loading: "Ensamblando la sala…", indexBadge: "índice", scheduledBadge: "evento programado", openBadge: "señal abierta · Wikipedia", why: "Por qué importa", asOf: "capa al", attnNoCoverage: "Atención en ascenso: sin cobertura de Wikipedia para este país todavía.", history: "Ver el historial de conversaciones" },
  en: { crumb: "Situation Room", title: "Situation Room", pick: "Country", region: "Whole region", intro: "What you need to know now: the single most important signal from each layer, severity-ranked and cited, with each layer's as-of date. Each card links to its full board.", detail: "See detail", chat: "Dig deeper in chat", empty: "No standout signals for this selection.", loading: "Assembling the room…", indexBadge: "index", scheduledBadge: "scheduled event", openBadge: "open signal · Wikipedia", why: "Why it matters", asOf: "layer as of", attnNoCoverage: "Rising attention: no Wikipedia coverage for this country yet.", history: "See the conversation history" },
  pt: { crumb: "Sala de Situação", title: "Sala de Situação", pick: "País", region: "Toda a região", intro: "O que você precisa saber agora: o sinal mais importante de cada camada, ordenado por severidade e citado, com a data de corte de cada camada. Cada cartão liga ao seu painel completo.", detail: "Ver detalhe", chat: "Aprofundar no chat", empty: "Sem sinais em destaque para esta seleção.", loading: "Montando a sala…", indexBadge: "índice", scheduledBadge: "evento agendado", openBadge: "sinal aberto · Wikipedia", why: "Por que importa", asOf: "camada até", attnNoCoverage: "Atenção em ascensão: sem cobertura da Wikipedia para este país ainda.", history: "Ver o histórico de conversas" },
};

function badgeLabel(card: SalaCard, t: Record<string, string>): string | null {
  if (card.badge === "index") return t.indexBadge;
  if (card.badge === "scheduled") return t.scheduledBadge;
  if (card.badge === "open-signal") return t.openBadge;
  return null;
}

/** Insights rows carry canonical ES metric labels/units; overlay the registry's
 *  EN/PT text before assembly — sala-assemble.ts is a plain module and can't use
 *  the hook, so it must receive display-ready strings. */
function localizeMetrics<T extends { id?: string; label: string; unit?: string }>(rows: T[], ml: MetricL10n): T[] {
  return rows.map((r) => {
    const { label, unit } = ml(r.id ?? "", r.label, r.unit ?? "");
    return { ...r, label, unit: r.unit == null ? r.unit : unit };
  });
}

const toCitation = (c: ChatCitation): Citation => ({ id: c.id, source: c.source, title: c.title, url: c.url || undefined, retrieved_at: c.retrieved_at ?? "", year: c.year });

/** A figure: Traced (interactive citation) when it carries a real id; otherwise
 *  plain text — NEVER wrapped in a citation marker (honesty contract). */
function Figure({ fig, iso }: { fig: SalaFigure; iso: string | null }) {
  if (fig.cite) {
    return <Traced cite={fig.cite} value={typeof fig.value === "number" ? fig.value : undefined} unit={fig.unit} year={fig.year} geography={iso ?? undefined} display={<span>{fig.text}</span>} />;
  }
  return <span>{fig.text}</span>;
}

export function SalaPage() {
  const { lang } = useLang();
  const t = UI[lang];
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const navigate = useNavigate();
  const openPanel = useChatStore((s) => s.openPanel);
  const setContext = useChatStore((s) => s.setContext);
  const send = useChatStore((s) => s.send);
  const citations = useCitationsOptional();
  const ml = useMetricL10n();

  const sel = (search.c ?? REGION).toUpperCase();
  const iso = sel !== REGION && COUNTRIES.some((c) => c.iso3 === sel) ? sel : null; // null → whole region

  // Region-wide layers (fetched once).
  const [instabIdx, setInstabIdx] = useState<any>(null);
  const [insights, setInsights] = useState<any>(null);
  const [contras, setContras] = useState<any>(null);
  const [forecasts, setForecasts] = useState<any>(null);
  const [elections, setElections] = useState<any>(null);
  // Per-country layers (fetched on selection).
  const [instabFile, setInstabFile] = useState<any>(null);
  const [attnFile, setAttnFile] = useState<any>(null);
  // Attention (Wikipedia) covers 21 of 25 countries; track fetch outcome so a
  // missing country (BLZ, GUY, SLV, SUR) shows an explicit "sin cobertura" line
  // instead of the card silently never appearing.
  const [attnStatus, setAttnStatus] = useState<"idle" | "loading" | "ok" | "missing">("idle");

  useEffect(() => {
    let live = true;
    const g = (url: string, set: (d: any) => void) => fetch(url).then((r) => r.json()).then((d) => { if (live) set(d); }).catch(() => {});
    g("/data/instability-nowcast/_index.json", setInstabIdx);
    g("/data/insights/insights.json", setInsights);
    g("/data/pulse/contradictions.json", setContras);
    g("/data/pulse/forecasts.json", setForecasts);
    g("/data/elections/_index.json", setElections);
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    setInstabFile(null);
    setAttnFile(null);
    setAttnStatus(iso ? "loading" : "idle");
    if (iso) {
      fetch(`/data/instability-nowcast/${iso}.json`).then((r) => r.json()).then((d) => { if (live) setInstabFile(d); }).catch(() => {});
      fetch(`/data/attention/${iso}.json`)
        .then((r) => { if (!r.ok) throw new Error("no coverage"); return r.json(); })
        .then((d) => { if (live) { setAttnFile(d); setAttnStatus("ok"); } })
        .catch(() => { if (live) setAttnStatus("missing"); });
    }
    return () => { live = false; };
  }, [iso]);

  const ready = instabIdx && insights && contras && forecasts && elections;

  const cards = useMemo(() => {
    if (!ready) return [];
    const input: SalaInputs = {
      instabilityEntries: instabIdx.entries ?? [],
      instabilityFile: instabFile,
      movers: localizeMetrics<Mover>(insights.movers ?? [], ml),
      outliers: localizeMetrics<Outlier>(insights.outliers ?? [], ml),
      contradictions: contras.entries ?? [],
      forecasts: forecasts.forecasts ?? [],
      elections: elections.entries ?? [],
      attentionFile: attnFile,
    };
    return assembleSala(input, iso, lang, NOW());
  }, [ready, instabIdx, instabFile, insights, contras, forecasts, elections, attnFile, iso, lang, ml]);

  const label = iso ? countryName(iso, lang) : t.region;

  // As-of stamp per analytical layer (each baked JSON carries generated_at).
  // "Lo que hay que saber ahora" is only honest if every card shows how old its layer is.
  const layerAsOf: Partial<Record<SalaKind, string | undefined>> = {
    instability: instabIdx?.generated_at,
    mover: insights?.generated_at,
    anomaly: insights?.generated_at,
    contradiction: contras?.generated_at,
    forecast: forecasts?.generated_at,
    election: elections?.generated_at,
    attention: attnFile?.generated_at,
  };

  const askChat = (card: SalaCard) => {
    // A click while an earlier answer still streams means "analyze THIS now":
    // stop the active stream so the send below actually runs. Without this the
    // store's streaming guard silently dropped the turn AFTER the submit event
    // fired, leaving phantom tracked submits with no request behind them.
    const st = useChatStore.getState();
    if (st.streaming) st.stop();
    setContext({ route: "/sala", country: iso ?? undefined });
    const generationId = beginTrackedChatTurn(
      {
        length: card.chatPrompt.length,
        lang,
        follow_up: useChatStore.getState().turns.length > 0,
        mode: "briefing",
        route: "/sala",
        country: iso ?? undefined,
      },
      { surface: "sala", via: "sala" },
    );
    openPanel("sala");
    const onCites = citations ? (items: ChatCitation[]) => citations.registerCitations(items.map(toCitation)) : () => {};
    void send(card.chatPrompt, lang, onCites, "briefing", generationId);
  };

  return (
    <PageShell crumb={`${t.crumb} · ${label}`} title={t.title} width="wide">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <span className="kicker">{t.pick}</span>
          <select
            value={sel}
            onChange={(e) => navigate({ to: "/sala", search: { c: e.target.value } as any, replace: true })}
            className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-sm"
          >
            <option value={REGION}>{t.region}</option>
            {[...COUNTRIES].sort((a, b) => countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang))).map((c) => (
              <option key={c.iso3} value={c.iso3}>{countryName(c.iso3, lang)}</option>
            ))}
          </select>
        </label>
      </div>

      <p className="text-sm opacity-70 mb-2 max-w-[720px]">{t.intro}</p>
      <p className="mb-6 text-sm">
        <Link to="/chat" className="underline underline-offset-2 hover:text-[var(--accent)]">
          {t.history} →
        </Link>
      </p>

      {!ready ? (
        <p className="kicker opacity-60">{t.loading}</p>
      ) : cards.length === 0 ? (
        <p className="text-sm opacity-60">{t.empty}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {cards.map((card, i) => {
            const badge = badgeLabel(card, t);
            const asOf = layerAsOf[card.kind];
            return (
              <li key={`${card.kind}-${i}`} className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-3)] px-4 py-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="kicker text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-accent)]">
                    <span className="mr-1.5 opacity-50">{i + 1}</span>{KIND_LABEL[lang][card.kind]}
                  </span>
                  <span className="flex items-center gap-2">
                    {asOf && <span className="font-mono text-[9.5px] text-[var(--ink-3)] whitespace-nowrap">{t.asOf} {asOf.slice(0, 10)}</span>}
                    {badge && <span className="rounded-full border border-[var(--hairline)] px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-wider text-[var(--ink-3)] whitespace-nowrap">{badge}</span>}
                  </span>
                </div>

                <div className="text-lg font-bold tabular-nums text-[var(--ink)]">
                  <Figure fig={card.primary} iso={iso} />
                  {card.primary.unit && <span className="ml-1 text-xs font-normal opacity-50">{card.primary.unit}</span>}
                </div>

                {card.extra && (
                  <div className="mt-0.5 text-sm text-[var(--ink-2)]">
                    <Figure fig={card.extra} iso={iso} />
                  </div>
                )}

                <p className="mt-1.5 text-[13px] leading-snug opacity-75">{card.why}</p>

                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Link
                    to={card.deepLinkTo as any}
                    search={(card.deepLinkSearch ?? {}) as any}
                    className="text-xs text-[var(--color-accent)] hover:underline"
                  >
                    {t.detail} →
                  </Link>
                  <button type="button" onClick={() => askChat(card)} className="text-xs opacity-70 hover:opacity-100 hover:text-[var(--color-accent)]">
                    ✦ {t.chat}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {iso && attnStatus === "missing" && (
        <p className="mt-3 text-xs opacity-50">{t.attnNoCoverage}</p>
      )}
    </PageShell>
  );
}
