/**
 * /embed/stat — a single cited Futuros stat, frameable cross-origin.
 *
 * Renders ONE clean card: big value + unit, label, signed delta chip, and a
 * source chip that deep-links to the primary source (the citation chip "kept
 * intact"). A small Futuros wordmark links back to the live atlas cell.
 *
 * No app chrome: MobileNav + AtlasOnboarding no-op under `/embed` (see those
 * components). The card paints its own background and fills the iframe.
 */
import {
  useEmbedParams,
  useEmbedIndicator,
  resolveSource,
  themeTokens,
  formatValue,
  formatDelta,
  embedStrings,
  atlasHref,
  geoLabel,
  useEmbedMetricL10n,
  EMBED_FONT_MONO,
  EMBED_FONT_SANS,
} from "./_embed-shared";

export function EmbedStatPage() {
  const { param, iso, indicatorId, theme, lang, accent } = useEmbedParams();
  const { status, payload, indicator, quarantined } = useEmbedIndicator(param, iso, indicatorId);
  const s = embedStrings(lang);
  const metricL10n = useEmbedMetricL10n(lang);
  const tokens = themeTokens(theme, accent);

  const rootStyle: React.CSSProperties = {
    ...tokens,
    background: "var(--e-bg)",
    color: "var(--e-ink)",
    fontFamily: EMBED_FONT_SANS,
    minHeight: "100svh",
    width: "100%",
    display: "flex",
    boxSizing: "border-box",
    padding: 0,
    margin: 0,
  };

  if (status === "loading") {
    return (
      <div style={rootStyle}>
        <div style={{ margin: "auto", color: "var(--e-ink-3)", fontFamily: EMBED_FONT_MONO, fontSize: 12 }}>
          ···
        </div>
      </div>
    );
  }

  if (status === "error" || !indicator) {
    return (
      <div style={rootStyle}>
        <div style={{ margin: "auto", color: "var(--e-ink-3)", fontFamily: EMBED_FONT_MONO, fontSize: 12 }}>
          {s.noData}
        </div>
      </div>
    );
  }

  const src = resolveSource(indicator, payload);
  const { label, unit } = metricL10n(indicator.id, indicator.label, indicator.unit ?? "");
  const delta = formatDelta(indicator.delta_pct);
  const deltaUp = (indicator.delta_pct ?? 0) >= 0;
  // Color the delta by whether the movement is good for this indicator.
  const isGood =
    indicator.good_direction === "neutral"
      ? null
      : (deltaUp && indicator.good_direction === "up") ||
        (!deltaUp && indicator.good_direction === "down");
  const deltaColor =
    isGood == null ? "var(--e-ink-3)" : isGood ? "var(--e-good)" : "var(--e-bad)";

  return (
    <div style={rootStyle}>
      <article
        style={{
          position: "relative",
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 6,
          padding: "16px 18px",
          background: "var(--e-panel)",
          border: "1px solid var(--e-line)",
          borderRadius: 2,
          boxSizing: "border-box",
        }}
      >
        {/* label + geography kicker */}
        <div
          style={{
            fontFamily: EMBED_FONT_MONO,
            fontSize: 10,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "var(--e-ink-3)",
            display: "flex",
            gap: 6,
            alignItems: "baseline",
          }}
        >
          <span>{geoLabel(payload, iso, lang)}</span>
        </div>
        <div
          style={{
            fontSize: 13,
            lineHeight: 1.3,
            color: "var(--e-ink-2)",
            maxWidth: "32ch",
          }}
        >
          {label}
        </div>

        {/* value + unit + delta */}
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <span
            style={{
              fontSize: 40,
              lineHeight: 1,
              fontWeight: 600,
              letterSpacing: "-0.02em",
              fontVariantNumeric: "tabular-nums",
              color: "var(--e-ink)",
            }}
          >
            {formatValue(indicator.value)}
          </span>
          {unit && (
            <span style={{ fontSize: 14, color: "var(--e-ink-2)", fontFamily: EMBED_FONT_MONO }}>
              {unit}
            </span>
          )}
          {delta && (
            <span
              title={s.vs3yr}
              style={{
                fontFamily: EMBED_FONT_MONO,
                fontSize: 12,
                color: deltaColor,
                marginLeft: 2,
              }}
            >
              {deltaUp ? "▲" : "▼"} {delta}
            </span>
          )}
        </div>

        {/* quarantine caveat — a validator-flagged cell must carry its warning */}
        {quarantined && (
          <span
            style={{
              fontFamily: EMBED_FONT_MONO,
              fontSize: 10,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--e-bad)",
            }}
          >
            ⚠ {s.quarantined}
          </span>
        )}

        {/* citation chip — links to the primary source */}
        <a
          href={src.url}
          target="_blank"
          rel="noreferrer"
          title={src.name}
          style={{
            display: "inline-flex",
            alignItems: "baseline",
            gap: 4,
            alignSelf: "flex-start",
            marginTop: 2,
            padding: "1px 7px",
            borderRadius: 999,
            fontFamily: EMBED_FONT_MONO,
            fontSize: 10.5,
            color: "var(--e-cite)",
            background: "color-mix(in srgb, var(--e-cite) 12%, transparent)",
            border: "1px solid color-mix(in srgb, var(--e-cite) 28%, transparent)",
            textDecoration: "none",
            maxWidth: "100%",
          }}
        >
          <span aria-hidden>§</span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {s.source}: {src.name}
            {src.year ? ` · ${src.year}` : ""}
          </span>
          <span aria-hidden style={{ opacity: 0.7 }}>↗</span>
        </a>

        {/* Futuros wordmark — back to the live cell */}
        <a
          href={atlasHref(iso, param)}
          target="_blank"
          rel="noreferrer"
          style={{
            position: "absolute",
            top: 10,
            right: 12,
            fontFamily: EMBED_FONT_MONO,
            fontSize: 9,
            letterSpacing: "0.2em",
            textTransform: "uppercase",
            color: "var(--e-accent)",
            textDecoration: "none",
            opacity: 0.85,
          }}
        >
          Futuros ↗
        </a>
      </article>
    </div>
  );
}

export default EmbedStatPage;
