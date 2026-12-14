/**
 * /embed/board — a composable MULTI-PANEL embed (SOW 5.2). Lays out several
 * single-widget embeds (/embed/stat, /embed/chart) as same-origin iframes in a
 * themed, responsive grid, so a partner can drop ONE iframe and get a whole
 * dashboard. White-label: `?accent=<hex>` + `?brand=<name>` theme the shell AND
 * pass through to every panel — the mechanism a partner microsite (IDB/CAF/CELAC)
 * uses, no code change. Frameable cross-origin (vercel.json sets CSP
 * `frame-ancestors *` on `/embed/(.*)`), and app chrome no-ops under `/embed`.
 *
 * URL:
 *   /embed/board?panels=stat:salud:MEX,chart:educacion:BRA&theme=light&accent=%23004b87&brand=IDB&lang=es
 *   panels = comma-separated `kind:param:iso[:indicator]` (kind = stat | chart)
 */
import { useMemo } from "react";
import { useSearch } from "@tanstack/react-router";
import { embedTokenFromSearch } from "@/lib/embed-token";
import { themeTokens, EMBED_FONT_SANS, type EmbedTheme } from "./_embed-shared";

interface Panel { kind: "stat" | "chart"; param: string; iso: string; indicator?: string }

export function EmbedBoardPage() {
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;

  const { panels, theme, accent, brand, lang } = useMemo(() => {
    const theme: EmbedTheme = search.theme === "light" ? "light" : "dark";
    const accent = search.accent && /^#[0-9a-fA-F]{3,8}$/.test(search.accent) ? search.accent : undefined;
    const lang = search.lang === "en" ? "en" : search.lang === "pt" ? "pt" : "es";
    const panels: Panel[] = (search.panels ?? "")
      .split(",").map((s) => s.trim()).filter(Boolean)
      .map((spec) => {
        const [kind, param, iso, indicator] = spec.split(":").map((x) => (x ?? "").trim());
        return {
          kind: kind === "chart" ? "chart" : "stat",
          param: param || "salud",
          iso: (iso || "MEX").toUpperCase(),
          indicator: indicator || undefined,
        } as Panel;
      })
      .slice(0, 12);
    return { panels, theme, accent, brand: search.brand?.trim() || undefined, lang };
  }, [search.panels, search.theme, search.accent, search.brand, search.lang]);

  const tokens = themeTokens(theme, accent);
  // The board renders no data itself; it hands its token to each child iframe,
  // which installs the /data header wrapper on its own.
  const et = embedTokenFromSearch(search);

  const childSrc = (p: Panel) => {
    const q = new URLSearchParams({ param: p.param, iso: p.iso, theme, lang });
    if (p.indicator) q.set("indicator", p.indicator);
    if (accent) q.set("accent", accent);
    if (et) q.set("et", et);
    return `/embed/${p.kind}?${q.toString()}`;
  };

  return (
    <div style={{
      ...tokens,
      minHeight: "100vh", background: "var(--e-bg)", color: "var(--e-ink)",
      fontFamily: EMBED_FONT_SANS, padding: "12px", boxSizing: "border-box",
    }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: "10px", gap: "8px" }}>
        <span style={{ fontSize: "13px", fontWeight: 600, color: "var(--e-accent)" }}>{brand || "Futuros"}</span>
        <a href="https://futuros.xyz" target="_blank" rel="noopener noreferrer"
           style={{ fontSize: "10px", color: "var(--e-ink-3)", textDecoration: "none" }}>
          {brand ? "powered by Futuros ↗" : "futuros.xyz ↗"}
        </a>
      </div>
      {panels.length === 0 ? (
        <p style={{ fontSize: "12px", color: "var(--e-ink-3)" }}>
          {lang === "en"
            ? "Add panels via the URL: ?panels=stat:salud:MEX,chart:educacion:BRA"
            : lang === "pt"
              ? "Adicione painéis na URL: ?panels=stat:salud:MEX,chart:educacion:BRA"
              : "Agregue paneles en la URL: ?panels=stat:salud:MEX,chart:educacion:BRA"}
        </p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "10px" }}>
          {panels.map((p, i) => (
            <iframe
              key={i}
              src={childSrc(p)}
              title={`${p.kind} ${p.param} ${p.iso}`}
              loading="lazy"
              style={{
                width: "100%", height: p.kind === "chart" ? "220px" : "160px",
                border: "1px solid var(--e-line)", borderRadius: "8px", background: "var(--e-panel)",
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
