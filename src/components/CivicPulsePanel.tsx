import { useLang, useT } from "@/i18n/I18nProvider";
import { Link } from "@tanstack/react-router";
import { useCivic, climateColor, climateKey, civicDirectionGlyph, civicDirectionColor, fmtGoldstein } from "@/lib/civic";
import { pickSuffixed } from "@/lib/localize-geo";
import { Sparkline } from "./charts/Sparkline";

/**
 * CivicPulsePanel — the "Pulso cívico" block (GDELT Events / CAMEO) for the country
 * overview pane. Shows the cooperation↔conflict climate index (Goldstein), the
 * coop/conflict split, protest + unrest counts with an unrest-velocity spike, the
 * event-type mix, a per-state breakdown, and cited sample events.
 *
 * HONESTY: every figure is derived from GDELT's MACHINE-CODED events (coding is
 * imperfect) — a directional civic signal, not an authoritative protest count.
 * Empty/loading states are tasteful, never broken.
 */
export function CivicPulsePanel({ iso }: { iso: string }) {
  const t = useT();
  const { lang } = useLang();
  const { civic, loaded } = useCivic(iso);

  // As-of stamp: a GDELT 3-day window is only meaningful if the reader can see WHEN
  // it was baked — a stalled cadence must be self-labeling, never posing as current.
  const asOf = civic?.generated_at
    ? `${t("pulse.window", { days: civic.window_days })} · ${t("pulse.asof", { date: civic.generated_at.slice(0, 10) })}`
    : null;

  if (!loaded) return <div className="kicker text-[var(--ink-3)]">{t("pulse.loading")}</div>;
  if (!civic || !civic.total_events) {
    return (
      <div className="border border-[var(--hairline)] px-3 py-4 bg-[var(--paper)]">
        <div className="text-[13px] text-[var(--ink-2)]">{t("pulse.civic.none")}</div>
        <div className="kicker text-[var(--ink-3)] mt-1">{t("pulse.civic.none.hint")}</div>
        {asOf && <div className="kicker text-[var(--ink-3)] mt-1">{asOf}</div>}
      </div>
    );
  }

  // Below the sufficiency threshold, GDELT-coded events for a country are dominated by
  // mis-geocoded foreign articles — the counts, categories and sample events are noise.
  // Show a compact, honest "insufficient signal" state instead of surfacing that noise.
  if (!civic.climate_sufficient) {
    return (
      <div className="border border-[var(--hairline)] px-3 py-4 bg-[var(--paper)]">
        <div className="text-[13px] text-[var(--ink-2)]">{t("pulse.civic.insufficient")}</div>
        <div className="kicker text-[var(--ink-3)] mt-1">{t("pulse.civic.none.hint")}</div>
        {asOf && <div className="kicker text-[var(--ink-3)] mt-1">{asOf}</div>}
      </div>
    );
  }

  const coopPct = Math.round(civic.coop_share * 100);
  const conflictPct = Math.round(civic.conflict_share * 100);

  return (
    <div className="space-y-4">
      {asOf && <div className="kicker text-[var(--ink-3)]">{asOf}</div>}
      {/* Header strip */}
      <div className="border border-[var(--hairline)] bg-[var(--paper)] px-3 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px]">
        <Stat label={t("pulse.civic.events")} value={String(civic.total_events)} mono />
        <div>
          <div className="kicker text-[var(--ink-2)]">{t("pulse.civic.climate")}</div>
          {civic.climate_sufficient ? (
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="font-mono" style={{ color: climateColor(civic.climate_index) }}>
                {fmtGoldstein(civic.climate_index)}
              </span>
              <span style={{ color: climateColor(civic.climate_index) }}>
                {t(`pulse.civic.climate.${climateKey(civic.climate_label)}`)}
              </span>
            </div>
          ) : (
            <div className="mt-0.5 text-[var(--ink-3)]">{t("pulse.civic.insufficient")}</div>
          )}
        </div>
        <Stat label={t("pulse.civic.protest")} value={String(civic.protest_events)} mono />
        <div>
          <div className="kicker text-[var(--ink-2)]">{t("pulse.civic.unrest")}</div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono">
            <span className="text-[var(--ink)]">{civic.unrest_events}</span>
            <span style={{ color: civicDirectionColor(civic.unrest_trend) }} title={t("pulse.civic.velocity")}>
              {civicDirectionGlyph(civic.unrest_trend)} {civic.unrest_velocity > 0 ? `+${civic.unrest_velocity}` : civic.unrest_velocity}σ
            </span>
          </div>
        </div>
      </div>

      {/* Cooperation ↔ conflict split */}
      <div>
        <div className="kicker text-[var(--ink-2)] mb-1">{t("pulse.civic.split")}</div>
        <div className="flex h-3 w-full overflow-hidden border border-[var(--hairline)]">
          <div style={{ width: `${coopPct}%`, background: "#12703c" }} title={`${t("pulse.civic.coop")} ${coopPct}%`} />
          <div style={{ width: `${conflictPct}%`, background: "#b3251f" }} title={`${t("pulse.civic.conflict")} ${conflictPct}%`} />
        </div>
        <div className="flex justify-between mt-1 text-[12px] text-[var(--ink-2)]">
          <span>{t("pulse.civic.coop")} {coopPct}%</span>
          <span>{t("pulse.civic.conflict")} {conflictPct}%</span>
        </div>
      </div>

      {/* Daily unrest series — fills empty vertical space with the window's path. */}
      {civic.series.length >= 3 && (
        <div>
          <div className="kicker text-[var(--ink-2)] mb-1.5">{t("pulse.civic.series")}</div>
          <div className="h-10 min-w-0">
            <Sparkline
              data={civic.series.map((p, i) => ({ year: i, value: p.unrest }))}
              width={280}
              height={40}
              color="#b3251f"
              fill
            />
          </div>
        </div>
      )}

      {/* Event-type mix — CAMEO root labels. pickSuffixed resolves label_en/label_pt
          with an ES fallback; the GDELT bake ships _es/_en only today, so PT reads ES
          until label_pt lands (previously PT was structurally unreachable). */}
      {civic.top_categories.length > 0 && (
        <div>
          <div className="kicker text-[var(--ink-2)] mb-1.5">{t("pulse.civic.types")}</div>
          <div className="flex flex-wrap gap-1.5">
            {civic.top_categories.map((c) => (
              <span key={c.root} className="text-[12px] border border-[var(--hairline)] px-2 py-0.5 bg-[var(--paper)]">
                {pickSuffixed(c, "label", lang)} <span className="font-mono text-[var(--ink-3)]">{c.events}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Per-state breakdown */}
      {civic.adm1.length > 0 && (
        <div>
          <div className="kicker text-[var(--ink-2)] mb-1.5">{t("pulse.civic.states")}</div>
          <div className="space-y-1">
            {civic.adm1.slice(0, 6).map((a) => (
              <div key={a.code} className="flex items-center justify-between text-[13px] border-b border-[var(--hairline)] pb-1">
                <span className="text-[var(--ink)]">{a.name}</span>
                <span className="flex items-center gap-3 font-mono text-[11px]">
                  <span className="text-[var(--ink-2)]" title={t("pulse.civic.events")}>{a.events}</span>
                  {a.unrest > 0 && <span style={{ color: "#b3251f" }} title={t("pulse.civic.unrest")}>{a.unrest}⚑</span>}
                  <span style={{ color: climateColor(a.climate) }}>{fmtGoldstein(a.climate)}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cited sample events */}
      {civic.sample_events.length > 0 && (
        <div>
          <div className="kicker text-[var(--ink-2)] mb-1.5">{t("pulse.civic.samples")}</div>
          <div className="space-y-1">
            {civic.sample_events.slice(0, 4).map((s, i) => (
              <a
                key={i}
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-[13px] text-[var(--ink-2)] hover:text-[var(--ink)] truncate"
                title={s.url}
              >
                <span className="font-mono text-[10px]" style={{ color: climateColor(s.goldstein) }}>{fmtGoldstein(s.goldstein)}</span>{" "}
                {pickSuffixed(s, "category", lang)}
                <span className="text-[var(--ink-3)]"> · {s.day}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Method note */}
      <div className="text-[10px] text-[var(--ink-3)] leading-snug">
        {t("pulse.civic.method")}{" "}
        <Link to="/metodologia" className="underline">{t("pulse.civic.method.link")}</Link>
      </div>
    </div>
  );
}

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="kicker text-[var(--ink-2)]">{label}</div>
      <div className={`mt-0.5 text-[20px] leading-none text-[var(--ink)] ${mono ? "font-mono tabular-nums" : ""}`}>{value}</div>
    </div>
  );
}
