import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/ListSkeleton";
import { useT, useLang } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import {
  usePilotsIndex,
  useFinancingInstrumentsIndex,
} from "@/lib/queries";
import {
  buildRegionalStrategy,
  type RegionalPilot,
  type RegionalParameter,
  type RegionalArchetype,
  type RegionalHorizonBucket,
  type RegionalInstrument,
  type RegionalCountry,
  type StrategyInstrument,
} from "@/lib/strategy-regional";
import { usd, instrumentName, ParamChip } from "@/components/strategy/shared";

/**
 * /estrategia/regional — Ruta Regional, the CELAC/regional investment roll-up.
 *
 * Where Ruta País (/estrategia) answers "where should THIS country invest?",
 * this view answers "where should the REGION invest, TOGETHER?" — the
 * CELAC / IDB / CAF framing at the platform's core.
 *
 * DATA: aggregates straight from the FLAT pilots/_index.json (count read from the
 *       loaded index, never hardcoded) plus
 * the financing-instruments index — exactly TWO fetches, NO per-pilot hydration.
 * Every figure shown is a sum/count of the index's own cited fields, or a
 * composite/parameter score from the in-bundle primitives — composed entirely
 * by src/lib/strategy-regional.ts. This route never computes a figure.
 */

const HORIZON_KEY: Record<string, string> = {
  H1: "estrategia.horizon.h1",
  H2: "estrategia.horizon.h2",
  H3: "estrategia.horizon.h3",
};

export function EstrategiaRegionalPage() {
  const t = useT();
  const { lang } = useLang();
  const pilotsIndex = usePilotsIndex();
  const instrumentsIndex = useFinancingInstrumentsIndex();

  const strategy = useMemo(() => {
    if (pilotsIndex.data == null || instrumentsIndex.data == null) return null;
    const pilots = (pilotsIndex.data ?? []) as unknown as RegionalPilot[];
    const instruments = (instrumentsIndex.data ?? []) as unknown as StrategyInstrument[];
    return buildRegionalStrategy(pilots, instruments, lang);
  }, [pilotsIndex.data, instrumentsIndex.data, lang]);

  // Catalog size is read from the index the page already aggregates, never
  // written into the copy — a hardcoded count goes stale the moment the corpus
  // changes, which is exactly how "250+" survived to 337.
  const pilotCount = pilotsIndex.data?.length ?? 0;

  const isError = pilotsIndex.isError || instrumentsIndex.isError;
  const isLoading = pilotsIndex.isPending || instrumentsIndex.isPending || strategy == null;

  const backCta = (
    <Link
      to="/estrategia"
      className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
    >
      ← {t("estrategia.regional.back")}
    </Link>
  );

  if (isError) {
    return (
      <PageShell crumb={t("routes-estrategia-regional.crumb")} width="wide">
        <div className="mb-4">{backCta}</div>
        <EmptyState
          glyph="×"
          kicker={t("estrategia.error.kicker")}
          body={t("estrategia.error.body")}
        />
      </PageShell>
    );
  }

  if (isLoading) {
    return (
      <PageShell crumb={t("routes-estrategia-regional.crumb")} width="wide">
        <div className="mb-4">{backCta}</div>
        <div className="border border-[var(--hairline)] rounded-[2px] p-4">
          <ListSkeleton rows={8} />
        </div>
      </PageShell>
    );
  }

  const s = strategy!;
  // The regional gaps drive the gaps section + instrument coverage (weakest 4).
  const gapParams = s.byParameter.slice(0, 4);

  return (
    <PageShell crumb={t("routes-estrategia-regional.crumb")} width="wide">
      <div className="space-y-8">
        <header>
          <div className="flex items-center justify-between gap-2 mb-3">
            {backCta}
          </div>
          <div className="kicker text-[var(--ink-3)]">{t("estrategia.regional.kicker")}</div>
          <h1 className="text-xl font-medium tracking-tight text-[var(--ink)] mt-1">
            {t("estrategia.regional.title")}
          </h1>
          <p className="text-[13px] text-[var(--ink-2)] max-w-[78ch] mt-2 leading-relaxed">
            {t("estrategia.regional.lede", { n: pilotCount })}
          </p>
        </header>

        {/* Headline stat strip — Σ over the index. */}
        <HeadlineStrip s={s} />

        {/* Regional gaps — weakest mean score first, with coverage. */}
        <section>
          <h2 className="kicker text-[var(--ink-3)] mb-1 border-b border-[var(--hairline)] pb-2">
            {t("estrategia.regional.gaps.section")}
          </h2>
          <p className="text-[11px] text-[var(--ink-3)] leading-relaxed mt-2 mb-3 max-w-[78ch]">
            {t("estrategia.regional.gaps.note")}
          </p>
          <GapList params={s.byParameter} gapCount={gapParams.length} />
        </section>

        {/* Cross-country replicable archetypes. */}
        <section>
          <h2 className="kicker text-[var(--ink-3)] mb-1 border-b border-[var(--hairline)] pb-2">
            {t("estrategia.regional.archetypes.section")}
          </h2>
          <p className="text-[11px] text-[var(--ink-3)] leading-relaxed mt-2 mb-3 max-w-[78ch]">
            {t("estrategia.regional.archetypes.note")}
          </p>
          <ArchetypeGrid archetypes={s.crossCountryArchetypes} />
        </section>

        {/* Horizon distribution. */}
        <section>
          <h2 className="kicker text-[var(--ink-3)] mb-3 border-b border-[var(--hairline)] pb-2">
            {t("estrategia.regional.horizons.section")}
          </h2>
          <HorizonStrip horizons={s.horizonDistribution} total={s.pilotCount} />
        </section>

        {/* Top regional financing instruments. */}
        <section>
          <h2 className="kicker text-[var(--ink-3)] mb-1 border-b border-[var(--hairline)] pb-2">
            {t("estrategia.regional.instruments.section")}
          </h2>
          <p className="text-[11px] text-[var(--ink-3)] leading-relaxed mt-2 mb-3 max-w-[78ch]">
            {t("estrategia.regional.instruments.note")}
          </p>
          <InstrumentGrid instruments={s.topInstruments} />
        </section>

        {/* Ranked country table — links into the per-country Ruta País. */}
        <section>
          <h2 className="kicker text-[var(--ink-3)] mb-3 border-b border-[var(--hairline)] pb-2">
            {t("estrategia.regional.countries.section")}
          </h2>
          <CountryTable rows={s.byCountry} />
        </section>

        <p className="text-[11px] text-[var(--ink-3)] leading-relaxed border-t border-[var(--hairline)] pt-4 max-w-[78ch]">
          {t("estrategia.regional.methodology", { n: pilotCount })}
        </p>
      </div>
    </PageShell>
  );
}

/* ───────────────────────────── Headline strip ──────────────────────────── */

function StatBig({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="px-4 py-3">
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</div>
      <div
        className="font-mono text-[20px] leading-none mt-1"
        style={{ color: accent ? "var(--accent)" : "var(--ink)" }}
      >
        {value}
      </div>
    </div>
  );
}

function HeadlineStrip({
  s,
}: {
  s: { totalCapitalUsd: number; pilotCount: number; countryCount: number; archetypeCount: number };
}) {
  const t = useT();
  return (
    <section className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)]">
      <div className="grid grid-cols-2 md:grid-cols-4 divide-x divide-[var(--hairline-2)]">
        <StatBig label={t("estrategia.regional.stat.capital")} value={usd(s.totalCapitalUsd)} accent />
        <StatBig label={t("estrategia.regional.stat.pilots")} value={String(s.pilotCount)} />
        <StatBig label={t("estrategia.regional.stat.countries")} value={String(s.countryCount)} />
        <StatBig label={t("estrategia.regional.stat.archetypes")} value={String(s.archetypeCount)} />
      </div>
    </section>
  );
}

/* ───────────────────────────── Regional gaps ───────────────────────────── */

/** Mean-score bar: regional mean (accent) on a hairline track. 0–100. */
function MeanBar({ mean }: { mean: number }) {
  const m = Math.max(0, Math.min(100, mean));
  return (
    <div className="relative h-1 w-full bg-[var(--hairline)] rounded-[2px] overflow-hidden mt-1">
      <div className="absolute inset-y-0 left-0 bg-[var(--accent)] opacity-60" style={{ width: `${m}%` }} />
    </div>
  );
}

function GapList({ params, gapCount }: { params: RegionalParameter[]; gapCount: number }) {
  const t = useT();
  const { lang } = useLang();
  return (
    <div className="grid grid-cols-1 gap-1.5">
      {params.map((p, i) => {
        const isGap = i < gapCount;
        return (
          <div
            key={p.slug}
            className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2"
            style={isGap ? { borderColor: "var(--warn)" } : undefined}
          >
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5 min-w-0">
                {isGap && <span className="font-mono text-[10px] text-[var(--warn)] shrink-0">▾</span>}
                <span className="text-[13px] text-[var(--ink)] truncate">{paramName(p.slug, lang)}</span>
              </div>
              <span className="font-mono text-[11px] text-[var(--ink-2)] shrink-0">
                {p.meanScore}
                <span className="text-[var(--ink-3)]">/100</span>
              </span>
            </div>
            <MeanBar mean={p.meanScore} />
            <div className="flex items-center justify-between gap-2 mt-1.5 font-mono text-[10px] text-[var(--ink-3)]">
              <span>{t("estrategia.regional.gaps.coverage", { n: p.pilotCount })}</span>
              <span className="text-[var(--ink-2)]">{usd(p.capexUsd)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ─────────────────────────── Cross-country archetypes ──────────────────── */

function archetypeName(
  a: Pick<RegionalArchetype, "name_es" | "name_en" | "name_pt" | "archetype">,
  lang: "es" | "en" | "pt",
): string {
  if (lang === "en") return a.name_en || a.name_es || a.name_pt || a.archetype;
  if (lang === "pt") return a.name_pt || a.name_es || a.name_en || a.archetype;
  return a.name_es || a.name_en || a.name_pt || a.archetype;
}

function ArchetypeGrid({ archetypes }: { archetypes: RegionalArchetype[] }) {
  const t = useT();
  const { lang } = useLang();

  if (archetypes.length === 0) {
    return (
      <p className="text-[12px] text-[var(--ink-3)] border border-dashed border-[var(--hairline)] rounded-[2px] px-2.5 py-2">
        {t("estrategia.regional.archetypes.empty")}
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {archetypes.map((a) => (
        <div
          key={a.archetype}
          className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] text-[var(--ink)] truncate">{archetypeName(a, lang)}</span>
            <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{a.archetype}</span>
          </div>
          <div className="border-t border-[var(--hairline-2)] pt-2 mt-2 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-[var(--accent)]">
              {t("estrategia.regional.archetypes.span", { c: a.countryCount, p: a.pilotCount })}
            </span>
            <span className="font-mono text-[11px] text-[var(--ink-2)] shrink-0">{usd(a.capexUsd)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1 mt-2">
            {a.countries.map((iso) => (
              <Link
                key={iso}
                to="/estrategia"
                search={{ country: iso }}
                className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)] transition-colors"
                title={countryName(iso, lang)}
              >
                {iso}
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ───────────────────────── Horizon distribution ────────────────────────── */

function HorizonStrip({ horizons, total }: { horizons: RegionalHorizonBucket[]; total: number }) {
  const t = useT();
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {horizons.map((h) => {
        const pct = total > 0 ? Math.round((h.pilotCount / total) * 100) : 0;
        return (
          <div key={h.id} className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] p-3">
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="kicker text-[var(--accent)]">{h.id}</span>
                <span className="kicker text-[var(--ink-3)] truncate">
                  {t(HORIZON_KEY[h.id] ?? "")} · {h.label}
                </span>
              </div>
            </div>
            <div className="flex items-baseline gap-1.5 mt-2">
              <span className="font-mono text-[20px] leading-none text-[var(--ink)]">{h.pilotCount}</span>
              <span className="font-mono text-[10px] text-[var(--ink-3)]">{t("estrategia.regional.horizons.pilots")}</span>
            </div>
            {/* share bar — pilots in this horizon vs all pilots. */}
            <div className="relative h-1 w-full bg-[var(--hairline)] rounded-[2px] overflow-hidden mt-2">
              <div className="absolute inset-y-0 left-0 bg-[var(--accent)] opacity-60" style={{ width: `${pct}%` }} />
            </div>
            <div className="flex items-center justify-between gap-2 mt-2 font-mono text-[10px] text-[var(--ink-3)]">
              <span>{pct}%</span>
              <span className="text-[var(--ink-2)]">{usd(h.capexUsd)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ────────────────────────── Top instruments ────────────────────────────── */

function InstrumentGrid({ instruments }: { instruments: RegionalInstrument[] }) {
  const t = useT();
  const { lang } = useLang();

  if (instruments.length === 0) {
    return (
      <p className="text-[12px] text-[var(--ink-3)] border border-dashed border-[var(--hairline)] rounded-[2px] px-2.5 py-2">
        {t("estrategia.regional.instruments.empty")}
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {instruments.map((inst) => (
        <div
          key={inst.slug}
          className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] text-[var(--ink)] truncate">{instrumentName(inst, lang)}</span>
            {inst.type && (
              <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{inst.type}</span>
            )}
          </div>
          {inst.issuer && (
            <div className="kicker text-[var(--ink-3)] mt-0.5 truncate normal-case">{inst.issuer}</div>
          )}
          <div className="border-t border-[var(--hairline-2)] pt-2 mt-2 flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {inst.matchedGapSlugs.map((sl) => (
                <ParamChip key={sl} slug={sl} lang={lang} />
              ))}
            </div>
            <span className="font-mono text-[10px] text-[var(--ink-2)] shrink-0">
              {inst.ticketRangeLabel ??
                (inst.ticketMinUsd != null || inst.ticketMaxUsd != null
                  ? `${usd(inst.ticketMinUsd)} – ${usd(inst.ticketMaxUsd)}`
                  : "—")}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[10px] text-[var(--accent)]">
            {t("estrategia.regional.instruments.reach", { n: inst.eligibleCountryCount })}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ─────────────────────────── Ranked country table ──────────────────────── */

function CountryTable({ rows }: { rows: RegionalCountry[] }) {
  const t = useT();
  const { lang } = useLang();
  return (
    <div className="border border-[var(--hairline)] rounded-[2px] overflow-hidden">
      {/* header row */}
      <div className="grid grid-cols-[2rem_1fr_4rem_3.5rem_5rem] items-center gap-2 px-2.5 py-2 border-b border-[var(--hairline)] bg-[var(--paper)] text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
        <span>#</span>
        <span>{t("estrategia.regional.countries.col_country")}</span>
        <span className="text-right">{t("estrategia.regional.countries.col_score")}</span>
        <span className="text-right">{t("estrategia.regional.countries.col_pilots")}</span>
        <span className="text-right">{t("estrategia.regional.countries.col_capex")}</span>
      </div>
      {rows.map((c, i) => (
        <Link
          key={c.iso3}
          to="/estrategia"
          search={{ country: c.iso3 }}
          className="grid grid-cols-[2rem_1fr_4rem_3.5rem_5rem] items-center gap-2 px-2.5 py-2 border-b border-[var(--hairline-2)] last:border-b-0 hover:bg-[var(--paper-2)] transition-colors group"
        >
          <span className="font-mono text-[10px] text-[var(--ink-3)]">{i + 1}</span>
          <span className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
              {countryName(c.iso3, lang)}
            </span>
            <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{c.iso3}</span>
          </span>
          <span className="font-mono text-[13px] text-[var(--accent)] text-right">{c.composite}</span>
          <span className="font-mono text-[11px] text-[var(--ink-2)] text-right">{c.pilotCount}</span>
          <span className="font-mono text-[11px] text-[var(--ink-2)] text-right">{usd(c.capexUsd)}</span>
        </Link>
      ))}
    </div>
  );
}

export default EstrategiaRegionalPage;
