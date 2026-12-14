import { useT, useLang } from "@/i18n/I18nProvider";
import type { BeneficiaryTier } from "@/types/pilot";
import { highlightFacts } from "./_highlight";

/**
 * Impact pyramid. A real pyramid now: the broad base is the *direct* tier
 * (the largest reached population) and the apex is the *system* tier (the
 * distilled, highest-order outcome). The previous version inverted this — it
 * put the system tier at the widest box and squeezed the longest text into the
 * narrowest apex, which wrapped badly.
 *
 * Two parts that share a color key:
 *   1. a stacked-trapezoid pyramid graphic showing each tier's headline figure
 *      at a glance (widths grow toward the base);
 *   2. color-matched detail cards below carrying the full count phrase and the
 *      who/why description, so no text gets crammed into a tapering shape.
 */
export function ImpactPyramid({ tiers }: { tiers?: BeneficiaryTier[] }) {
  const t = useT();
  const { lang } = useLang();
  if (!tiers || tiers.length === 0) return null;

  const TIER_LABEL: Record<BeneficiaryTier["tier"], string> = {
    direct: t("pilots.impact.direct"),
    indirect: t("pilots.impact.indirect"),
    system: t("pilots.impact.system"),
  };

  const TIER_TONE: Record<BeneficiaryTier["tier"], { color: string; tint: string }> = {
    system:   { color: "var(--toc-impact)",  tint: "color-mix(in srgb, var(--toc-impact) 12%, transparent)"  },
    indirect: { color: "var(--toc-outcome)", tint: "color-mix(in srgb, var(--toc-outcome) 10%, transparent)" },
    direct:   { color: "var(--toc-output)",  tint: "color-mix(in srgb, var(--toc-output) 10%, transparent)" },
  };

  // Apex → base ordering. system is the narrow point; direct is the wide base.
  const apexToBase = (["system", "indirect", "direct"] as const)
    .map((tier) => tiers.find((b) => b.tier === tier))
    .filter((b): b is BeneficiaryTier => !!b);

  // Half-widths (% of container) at each band boundary, apex (top) → base.
  // Tuned so the apex still reads ~40% wide (its figure fits) and the base
  // fills the full width.
  const edges = [22, 35, 47, 50];
  const bandH = 58;

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="mb-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
          {t("pilots.section.impact_pyramid")}
        </h3>
        <p className="text-[11px] text-[var(--ink-3)] mt-1 font-mono">
          {t("pilots.impact.subtitle")}
        </p>
      </header>

      {/* Pyramid graphic — each band is a centered trapezoid; the figure sits in
          an un-clipped overlay so it never gets cut by the slanted sides. */}
      <div className="relative mx-auto max-w-[520px]">
        {apexToBase.map((b, i) => {
          const tone = TIER_TONE[b.tier] ?? TIER_TONE.direct;
          const fig = splitFigure(pickCount(b, lang));
          const topHalf = edges[i];
          const botHalf = edges[i + 1];
          const clip = `polygon(${50 - topHalf}% 0, ${50 + topHalf}% 0, ${50 + botHalf}% 100%, ${50 - botHalf}% 100%)`;
          return (
            <div key={b.tier} className="relative" style={{ height: bandH, marginBottom: i < apexToBase.length - 1 ? 2 : 0 }}>
              {/* slanted fill */}
              <div
                className="absolute inset-0"
                style={{
                  clipPath: clip,
                  WebkitClipPath: clip,
                  background: tone.tint,
                  borderTop: i === 0 ? `1.5px solid ${tone.color}` : undefined,
                }}
                aria-hidden
              />
              {/* baseline accent of each band, drawn full-width-ish for a crisp tier edge */}
              <div
                className="absolute left-0 right-0 bottom-0 h-[2px] mx-auto"
                style={{ width: `${botHalf * 2}%`, background: tone.color, opacity: 0.85 }}
                aria-hidden
              />
              {/* figure overlay (unclipped) */}
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                <span
                  className="font-mono uppercase tracking-[0.15em] text-[9px] leading-none mb-0.5"
                  style={{ color: tone.color, opacity: 0.85 }}
                >
                  {TIER_LABEL[b.tier]}
                </span>
                <span
                  className="font-mono tabular-nums leading-none"
                  style={{ color: tone.color, fontSize: i === 0 ? 15 : 17 }}
                >
                  {fig.figure}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Detail cards — full count phrase + who/why, color-matched to the bands.
          Base tier first so the cards read base → apex (broad reach → distilled
          impact), matching how funders narrate beneficiaries. */}
      <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
        {[...apexToBase].reverse().map((b) => {
          const tone = TIER_TONE[b.tier] ?? TIER_TONE.direct;
          const fig = splitFigure(pickCount(b, lang));
          return (
            <div
              key={b.tier}
              className="border border-[var(--hairline)] bg-[var(--bg)] rounded-[2px] p-3"
              style={{ boxShadow: `inset 3px 0 0 0 ${tone.color}` }}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span
                  className="font-mono uppercase tracking-wider text-[10px]"
                  style={{ color: tone.color }}
                >
                  {TIER_LABEL[b.tier]}
                </span>
                {fig.modeled && (
                  <span className="font-mono text-[8px] uppercase tracking-wider text-[var(--warn)] border border-[var(--warn)]/40 px-1 py-0.5 rounded-[2px]">
                    {t("components-pilot-ImpactPyramid.badge_modeled")}
                  </span>
                )}
              </div>
              <div className="font-mono tabular-nums text-[15px] leading-tight" style={{ color: tone.color }}>
                {fig.figure}
              </div>
              {fig.rest && (
                <div className="text-[12px] text-[var(--ink-2)] leading-snug mt-0.5">{fig.rest}</div>
              )}
              <div className="text-[12px] text-[var(--ink-2)] leading-relaxed mt-2 pt-2 border-t border-[var(--hairline)]/60">
                {highlightFacts(pickDescription(b, lang))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Split a count phrase like "1,000–3,000 vidas salvadas/año [MODELADO]" into a
 * leading quantity, a trailing qualifier, and a modeled flag. Falls back to
 * treating the whole string as the figure when no leading number is found.
 */
function splitFigure(raw: string): { figure: string; rest: string; modeled: boolean } {
  const modeled = /\[modelado\]/i.test(raw) || /\[modeled\]/i.test(raw);
  const cleaned = raw.replace(/\[(modelado|modeled)\]/gi, "").trim();
  // Leading quantity: optional ~/≈/</>, digits with separators, optional range,
  // optional magnitude suffix (M/B/K/mil/millones) and a trailing %/+.
  const m = cleaned.match(
    /^([~≈<>]?\s?\d[\d.,]*(?:\s?[–-]\s?\d[\d.,]*)?\s?(?:%|M|B|K|k|mil(?:lones)?|mn|bn)?\+?)\s*(.*)$/,
  );
  if (m && m[1]) {
    return { figure: m[1].trim(), rest: m[2].trim(), modeled };
  }
  return { figure: cleaned, rest: "", modeled };
}

function pickCount(b: BeneficiaryTier, lang: string): string {
  if (lang === "en" && b.count_en) return b.count_en;
  if (lang === "pt" && b.count_pt) return b.count_pt;
  return b.count_es;
}

function pickDescription(b: BeneficiaryTier, lang: string): string {
  if (lang === "en" && b.description_en) return b.description_en;
  if (lang === "pt" && b.description_pt) return b.description_pt;
  return b.description_es;
}
