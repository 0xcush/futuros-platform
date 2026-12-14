/**
 * /embed/chart — the same cited indicator as a small line chart (sparkline-ish),
 * frameable cross-origin. Latest value is labeled and the source chip sits
 * beneath. Kept ≤ ~360px tall and responsive to the iframe width (recharts
 * ResponsiveContainer).
 *
 * No app chrome (MobileNav + AtlasOnboarding no-op under `/embed`).
 */
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceDot,
} from "recharts";
import {
  useEmbedParams,
  useEmbedIndicator,
  resolveSource,
  themeTokens,
  formatValue,
  embedStrings,
  atlasHref,
  geoLabel,
  useEmbedMetricL10n,
  EMBED_FONT_MONO,
  EMBED_FONT_SANS,
} from "./_embed-shared";

export function EmbedChartPage() {
  const { param, iso, indicatorId, theme, lang, accent: brandAccent } = useEmbedParams();
  const { status, payload, indicator, quarantined } = useEmbedIndicator(param, iso, indicatorId);
  const s = embedStrings(lang);
  const metricL10n = useEmbedMetricL10n(lang);
  const tokens = themeTokens(theme, brandAccent);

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

  if (status === "error" || !indicator || !indicator.series?.length) {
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
  const series = indicator.series;
  const last = series[series.length - 1];
  const accent = tokens["--e-accent"];
  const ink3 = tokens["--e-ink-3"];
  const line = tokens["--e-line"];

  return (
    <div style={rootStyle}>
      <article
        style={{
          position: "relative",
          flex: 1,
          display: "flex",
          flexDirection: "column",
          gap: 6,
          padding: "14px 16px 12px",
          background: "var(--e-panel)",
          border: "1px solid var(--e-line)",
          borderRadius: 2,
          boxSizing: "border-box",
          maxHeight: 360,
          overflow: "hidden",
        }}
      >
        {/* header: label + latest value */}
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontFamily: EMBED_FONT_MONO,
                fontSize: 10,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "var(--e-ink-3)",
              }}
            >
              {geoLabel(payload, iso, lang)}
            </div>
            <div
              style={{
                fontSize: 13,
                lineHeight: 1.25,
                color: "var(--e-ink-2)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                maxWidth: "28ch",
              }}
            >
              {label}
            </div>
          </div>
          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <span
              style={{
                fontSize: 24,
                fontWeight: 600,
                letterSpacing: "-0.02em",
                fontVariantNumeric: "tabular-nums",
                color: "var(--e-ink)",
              }}
            >
              {formatValue(last.value)}
            </span>
            {unit && (
              <span style={{ fontSize: 11, color: "var(--e-ink-2)", fontFamily: EMBED_FONT_MONO, marginLeft: 4 }}>
                {unit}
              </span>
            )}
          </div>
        </header>

        {/* chart */}
        <div style={{ flex: 1, minHeight: 110 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
              <XAxis
                dataKey="year"
                tick={{ fontSize: 9, fill: ink3, fontFamily: EMBED_FONT_MONO }}
                tickLine={false}
                axisLine={{ stroke: line }}
                interval="preserveStartEnd"
                minTickGap={24}
              />
              <YAxis hide domain={["auto", "auto"]} />
              <Tooltip itemSorter={() => 0}
                cursor={{ stroke: line }}
                contentStyle={{
                  background: tokens["--e-bg"],
                  border: `1px solid ${line}`,
                  borderRadius: 2,
                  fontFamily: EMBED_FONT_MONO,
                  fontSize: 11,
                  color: tokens["--e-ink"],
                }}
                labelStyle={{ color: ink3 }}
                formatter={(v) => [formatValue(Number(v)), unit]}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke={accent}
                strokeWidth={1.75}
                dot={false}
                isAnimationActive={false}
              />
              <ReferenceDot x={last.year} y={last.value} r={3} fill={accent} stroke="none" />
            </LineChart>
          </ResponsiveContainer>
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

        {/* citation chip beneath */}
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

        {/* Futuros wordmark */}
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

export default EmbedChartPage;
