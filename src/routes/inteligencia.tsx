import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { Card } from "@/components/Card";
import { useT } from "@/i18n/I18nProvider";

/**
 * /inteligencia — the Business Intelligence suite hub (Bloomberg-Launchpad analog).
 *
 * One coherent home for the whole terminal: every analytical surface grouped by
 * the job it does (Explore · Screen & build · Monitor · Lenses · Trust). Makes
 * the BI platform legible and discoverable instead of scattered across the
 * secondary nav. Pure navigation — no data.
 */

interface Tile { to: string; glyph: string; key: string }
interface Group { key: string; tiles: Tile[] }

const GROUPS: Group[] = [
  {
    key: "explore",
    tiles: [
      { to: "/explorar", glyph: "⊹", key: "banco_analisis" },
      { to: "/atlas", glyph: "◌", key: "atlas" },
      { to: "/comparar", glyph: "⇄", key: "comparar" },
      { to: "/diccionario", glyph: "≡", key: "diccionario" },
      { to: "/correlaciones", glyph: "∝", key: "correlaciones" },
      { to: "/similares", glyph: "❉", key: "similares" },
    ],
  },
  {
    key: "screen",
    tiles: [
      { to: "/mercados", glyph: "▦", key: "mercados" },
      { to: "/indice", glyph: "∑", key: "indice" },
      { to: "/prioridades", glyph: "⚖", key: "prioridades" },
      { to: "/pilotos/portfolio", glyph: "▸", key: "portafolio_pilotos" },
    ],
  },
  {
    key: "monitor",
    tiles: [
      { to: "/movimientos", glyph: "↯", key: "movimientos" },
      { to: "/calendario", glyph: "▦", key: "calendario" },
      { to: "/briefing", glyph: "▤", key: "briefing" },
      { to: "/foresight", glyph: "↗", key: "foresight" },
      { to: "/alertas", glyph: "◔", key: "alertas" },
    ],
  },
  {
    key: "lenses",
    tiles: [
      { to: "/economia-agi", glyph: "⊘", key: "economia_agi" },
      { to: "/soberania-computo", glyph: "⚡", key: "soberania_computo" },
      { to: "/accion-climatica", glyph: "✦", key: "accion_climatica" },
      { to: "/dependencia", glyph: "⇉", key: "dependencia" },
      { to: "/convergencia", glyph: "⋔", key: "convergencia" },
      { to: "/horizonte-2035", glyph: "◷", key: "horizonte_2035" },
    ],
  },
  {
    key: "trust",
    tiles: [
      { to: "/confianza", glyph: "◈", key: "confianza" },
      { to: "/linaje", glyph: "⋔", key: "linaje" },
      { to: "/incertidumbre", glyph: "≈", key: "incertidumbre" },
      { to: "/ontologia", glyph: "❖", key: "ontologia" },
      { to: "/metodologia", glyph: "§", key: "metodologia" },
      { to: "/indices", glyph: "⌗", key: "indices" },
      { to: "/datos-abiertos", glyph: "{}", key: "datos_abiertos" },
      { to: "/resumen", glyph: "▤", key: "resumen" },
    ],
  },
];

export function InteligenciaPage() {
  const t = useT();
  const title = t("routes-inteligencia.head_title");
  return (
    <PageShell crumb={title} title={title} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-7">{t("routes-inteligencia.head_intro")}</p>
      <div className="space-y-8">
        {GROUPS.map((g) => (
          <section key={g.key}>
            <h2 className="kicker mb-3 text-[var(--accent)]">{t(`routes-inteligencia.group_${g.key}_title`)}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {g.tiles.map((tile) => (
                <Card key={tile.to} as={Link} to={tile.to} className="group block">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-base text-[var(--accent)] font-mono leading-none">{tile.glyph}</span>
                    <span className="text-sm text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">{t(`routes-inteligencia.tile_${tile.key}_label`)}</span>
                  </div>
                  <p className="text-xs text-[var(--ink-2)] leading-snug">{t(`routes-inteligencia.tile_${tile.key}_desc`)}</p>
                </Card>
              ))}
            </div>
          </section>
        ))}
      </div>
    </PageShell>
  );
}
