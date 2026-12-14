import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { paramName } from "@/lib/localize-geo";
import { useAttention, attnTrendGlyph, attnTrendColor, fmtViews } from "@/lib/attention";

/**
 * AttentionPanel — the "Atención cívica" block (Wikimedia pageviews) for the country
 * overview pane. Shows which tracked decision-makers the public is reading about:
 * total attention, pillar split, top figures with attention trend/velocity, and the
 * figures whose attention is rising. Each figure links to their persona record.
 *
 * HONESTY: real Wikipedia pageviews (Wikimedia, CC BY-SA), country-level, method-
 * tagged — an attention signal, never a popularity/endorsement claim. Empty/loading
 * states are tasteful, never broken.
 */
export function AttentionPanel({ iso }: { iso: string }) {
  const t = useT();
  const { lang } = useLang();
  const { attn, loaded } = useAttention(iso);

  /**
   * `figure.role` is the raw PersonaRole enum ("ministro", "multilateral-lead"):
   * a slug for every reader, and Spanish for the EN/PT ones. Resolve it through
   * the routes-personas.role_* family, which is keyed on that same enum.
   * t() returns the key itself when nothing matches, so an unknown role from a
   * future harvest degrades to its raw value rather than to "routes-personas.…".
   * Those labels carry a disambiguating tail ("empresario/a · CEO"); this chip
   * sits inline beside a name, so keep only the head segment.
   */
  const roleLabel = (role: string): string => {
    const key = `routes-personas.role_${role.replace(/-/g, "_")}`;
    const resolved = t(key);
    if (resolved === key) return role;
    return resolved.split(" · ")[0];
  };

  if (!loaded) return <div className="kicker text-[var(--ink-3)]">{t("pulse.loading")}</div>;
  if (!attn || !attn.figures.length) {
    return (
      <div className="border border-[var(--hairline)] px-3 py-4 bg-[var(--paper)]">
        <div className="text-[13px] text-[var(--ink-2)]">{t("pulse.attn.none")}</div>
        <div className="kicker text-[var(--ink-3)] mt-1">{t("pulse.attn.none.hint")}</div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header strip */}
      <div className="border border-[var(--hairline)] bg-[var(--paper)] px-3 py-3 grid grid-cols-2 sm:grid-cols-3 gap-3 text-[12px]">
        <Stat label={t("pulse.attn.figures")} value={String(attn.figures_tracked)} mono />
        <Stat label={t("pulse.attn.views")} value={fmtViews(attn.total_views)} mono />
        <Stat label={t("pulse.window")} value={`${attn.window_days}d`} mono />
      </div>

      {/* Pillar split */}
      {attn.by_pillar.length > 0 && (
        <div>
          <div className="kicker text-[var(--ink-2)] mb-1.5">{t("pulse.attn.by_pillar")}</div>
          <div className="flex flex-wrap gap-1.5">
            {attn.by_pillar.slice(0, 6).map((p) => (
              <span key={p.parameter} className="text-[12px] border border-[var(--hairline)] px-2 py-0.5 bg-[var(--paper)]">
                {paramName(p.parameter, lang)} <span className="font-mono text-[var(--ink-3)]">{Math.round(p.share * 100)}%</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Top figures */}
      <div>
        <div className="kicker text-[var(--ink-2)] mb-1.5">{t("pulse.attn.figures")}</div>
        <div className="space-y-1">
          {attn.figures.slice(0, 8).map((f) => (
            <div key={f.persona_id + f.url} className="flex items-center justify-between text-[13px] border-b border-[var(--hairline)] pb-1">
              <span className="min-w-0 flex items-baseline gap-2">
                <Link to="/personas/$id" params={{ id: f.persona_id }} className="text-[var(--ink)] hover:underline truncate">
                  {f.name}
                </Link>
                {f.role && (
                  <span className="kicker text-[var(--ink-2)] shrink-0">{roleLabel(f.role)}</span>
                )}
              </span>
              <span className="flex items-center gap-2.5 font-mono text-[11px] shrink-0">
                <a href={f.url} target="_blank" rel="noopener noreferrer" className="text-[var(--ink-2)] hover:text-[var(--ink)]" title="Wikipedia">
                  {fmtViews(f.views)}
                </a>
                <span style={{ color: attnTrendColor(f.trend) }} title={t("pulse.attn.velocity")}>
                  {attnTrendGlyph(f.trend)}{f.velocity > 0 ? `+${f.velocity}` : f.velocity}σ
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Rising */}
      {attn.rising.length > 0 && (
        <div>
          <div className="kicker text-[var(--ink-2)] mb-1">{t("pulse.attn.rising")}</div>
          <div className="flex flex-wrap gap-1.5">
            {attn.rising.slice(0, 6).map((f) => (
              <Link key={f.persona_id} to="/personas/$id" params={{ id: f.persona_id }}
                className="text-[12px] border border-[var(--hairline)] px-2 py-0.5 bg-[var(--paper)] hover:border-[var(--ink-3)]">
                {f.name} <span className="font-mono" style={{ color: "#8a5a08" }}>+{f.velocity}σ</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Method note */}
      <div className="text-[10px] text-[var(--ink-3)] leading-snug">
        {t("pulse.attn.method")}{" "}
        <Link to="/metodologia" className="underline">{t("pulse.civic.method.link")}</Link>
      </div>
    </div>
  );
}

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="kicker text-[var(--ink-2)]">{label}</div>
      <div className={`mt-0.5 text-[var(--ink)] ${mono ? "font-mono" : ""}`}>{value}</div>
    </div>
  );
}
