import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { COUNTRIES } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { capitalName, countryName, paramName, paramShort } from "@/lib/localize-geo";
import type { Lang } from "@/i18n/I18nProvider";
import type { PilotIndexEntry } from "@/components/pilot/PilotCard";
import type { PersonaIndexEntry } from "@/types/persona-profile";

export type PaletteKind = "route" | "country" | "parameter" | "pilot" | "persona";

export interface PaletteItem {
  id: string;
  kind: PaletteKind;
  /** Glyph shown left of the label (mono terminal glyph). */
  glyph: string;
  /** Resolved primary label for the active language. */
  label: string;
  /** Secondary line (kicker) — code, sub-region, country, role… */
  sublabel?: string;
  /** Right-aligned mono code (ISO, slug fragment). */
  code?: string;
  /** All tokens to match against (multilingual labels + codes + slugs). */
  tokens: (string | undefined)[];
  /** Navigation target. `kind: "atlas-*"` items carry store side-effects. */
  to?: string;
  /** When set, drives the atlas store before navigating to /atlas. */
  atlas?: { country?: string; parameter?: string };
}

/** Static route entries. Labels resolved through navigation.json keys. */
interface RouteDef {
  to: string;
  glyph: string;
  labelKey: string;
  kickerKey: string;
}

export const PALETTE_ROUTES: RouteDef[] = [
  { to: "/atlas", glyph: "◌", labelKey: "nav.atlas", kickerKey: "nav.kicker.atlas" },
  { to: "/pilotos", glyph: "✚", labelKey: "nav.pilots", kickerKey: "nav.kicker.pilots" },
  { to: "/personas", glyph: "◐", labelKey: "nav.personas", kickerKey: "nav.kicker.personas" },
  { to: "/comparar", glyph: "⇄", labelKey: "nav.comparar", kickerKey: "nav.kicker.comparar" },
  { to: "/inteligencia", glyph: "◈", labelKey: "nav.inteligencia", kickerKey: "nav.kicker.inteligencia" },
  { to: "/pulso", glyph: "◍", labelKey: "nav.pulso", kickerKey: "nav.kicker.pulso" },
  { to: "/gobernanza", glyph: "▣", labelKey: "nav.governance", kickerKey: "nav.kicker.governance" },
  { to: "/colombia", glyph: "◭", labelKey: "nav.colombia", kickerKey: "nav.kicker.colombia" },
  { to: "/personas/red", glyph: "⇄", labelKey: "nav.personas_red", kickerKey: "nav.kicker.personas_red" },
  { to: "/pilotos/portfolio", glyph: "▸", labelKey: "nav.pilots_portfolio", kickerKey: "nav.kicker.pilots_portfolio" },
  { to: "/foresight", glyph: "↗", labelKey: "nav.foresight", kickerKey: "nav.kicker.foresight" },
  { to: "/investigacion/biblioteca", glyph: "¶", labelKey: "nav.investigacion_biblioteca", kickerKey: "nav.kicker.investigacion_biblioteca" },
  { to: "/biblioteca", glyph: "☰", labelKey: "nav.biblioteca", kickerKey: "nav.kicker.biblioteca" },
  { to: "/economia-agi", glyph: "⊘", labelKey: "nav.economia_agi", kickerKey: "nav.kicker.economia_agi" },
  { to: "/prioridades", glyph: "⚖", labelKey: "nav.prioridades", kickerKey: "nav.kicker.prioridades" },
  { to: "/percepcion", glyph: "?", labelKey: "nav.percepcion", kickerKey: "nav.kicker.percepcion" },
  { to: "/horizonte-2035", glyph: "◷", labelKey: "nav.horizonte_2035", kickerKey: "nav.kicker.horizonte_2035" },
  { to: "/casos", glyph: "◇", labelKey: "nav.casos", kickerKey: "nav.kicker.casos" },
  { to: "/mercados", glyph: "▦", labelKey: "nav.mercados", kickerKey: "nav.kicker.mercados" },
  { to: "/explorar", glyph: "⊹", labelKey: "nav.explorar", kickerKey: "nav.kicker.explorar" },
  { to: "/indice", glyph: "∑", labelKey: "nav.indice", kickerKey: "nav.kicker.indice" },
  { to: "/correlaciones", glyph: "∝", labelKey: "nav.correlaciones", kickerKey: "nav.kicker.correlaciones" },
  { to: "/similares", glyph: "❉", labelKey: "nav.similares", kickerKey: "nav.kicker.similares" },
  { to: "/indices", glyph: "⌗", labelKey: "nav.indices", kickerKey: "nav.kicker.indices" },
  { to: "/movimientos", glyph: "↯", labelKey: "nav.movimientos", kickerKey: "nav.kicker.movimientos" },
  { to: "/calendario", glyph: "▦", labelKey: "nav.calendario", kickerKey: "nav.kicker.calendario" },
  { to: "/briefing", glyph: "▤", labelKey: "nav.briefing", kickerKey: "nav.kicker.briefing" },
  { to: "/linaje", glyph: "⋔", labelKey: "nav.linaje", kickerKey: "nav.kicker.linaje" },
  { to: "/incertidumbre", glyph: "≈", labelKey: "nav.incertidumbre", kickerKey: "nav.kicker.incertidumbre" },
  { to: "/diccionario", glyph: "≡", labelKey: "nav.diccionario", kickerKey: "nav.kicker.diccionario" },
  { to: "/simulaciones", glyph: "≈", labelKey: "nav.simulaciones", kickerKey: "nav.kicker.simulaciones" },
  { to: "/convergencia", glyph: "⋔", labelKey: "nav.convergencia", kickerKey: "nav.kicker.convergencia" },
  { to: "/triangulacion", glyph: "⊠", labelKey: "nav.triangulacion", kickerKey: "nav.kicker.triangulacion" },
  { to: "/inestabilidad", glyph: "◭", labelKey: "nav.inestabilidad", kickerKey: "nav.kicker.inestabilidad" },
  { to: "/soberania-computo", glyph: "⚡", labelKey: "nav.soberania", kickerKey: "nav.kicker.soberania" },
  { to: "/frontera", glyph: "▚", labelKey: "nav.frontera", kickerKey: "nav.kicker.frontera" },
  { to: "/dependencia", glyph: "⇌", labelKey: "nav.dependencia", kickerKey: "nav.kicker.dependencia" },
  { to: "/consenso", glyph: "⊜", labelKey: "nav.consenso", kickerKey: "nav.kicker.consenso" },
  { to: "/instituciones", glyph: "◉", labelKey: "nav.instituciones", kickerKey: "nav.kicker.instituciones" },
  { to: "/datos-abiertos", glyph: "⤓", labelKey: "nav.datos_abiertos", kickerKey: "nav.kicker.datos_abiertos" },
  { to: "/metodologia", glyph: "§", labelKey: "nav.metodologia", kickerKey: "nav.kicker.metodologia" },
  { to: "/enviar-piloto", glyph: "✚", labelKey: "nav.send_pilot", kickerKey: "nav.kicker.send_pilot" },
];

interface PersonaIndexFile {
  count: number;
  generated_at: string;
  entries: PersonaIndexEntry[];
}

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "default" });
  if (!r.ok) throw new Error(`fetch ${url} failed: ${r.status}`);
  return (await r.json()) as T;
}

/**
 * Builds the full palette index. Routes + countries + parameters are
 * synchronous (in-bundle data). Pilots + personas are lazy-fetched via
 * React Query and gated by `enabled` so the network never fires until the
 * palette has been opened at least once. The query keys mirror the app's
 * canonical ones (src/lib/queries.ts) so the cache is shared.
 */
export function usePaletteItems(
  enabled: boolean,
  lang: Lang,
  t: (k: string) => string,
): { items: PaletteItem[]; loadingDeep: boolean } {
  const pilots = useQuery({
    queryKey: ["pilots", "index"] as const,
    queryFn: () => fetchJson<PilotIndexEntry[]>("/data/pilots/_index.json"),
    enabled,
    staleTime: 5 * 60_000,
  });

  const personas = useQuery({
    queryKey: ["personas", "index"] as const,
    queryFn: () => fetchJson<PersonaIndexFile>("/data/personas/_index.json"),
    enabled,
    staleTime: 5 * 60_000,
  });

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];

    // Routes / pages
    for (const r of PALETTE_ROUTES) {
      const label = t(r.labelKey);
      out.push({
        id: `route:${r.to}`,
        kind: "route",
        glyph: r.glyph,
        label,
        sublabel: t(r.kickerKey),
        code: r.to,
        tokens: [label, r.to, t(r.kickerKey)],
        to: r.to,
      });
    }

    // Countries (25) → /atlas with country selected. Label/sublabel follow the
    // active language; tokens carry ES + EN + PT names + capitals so search
    // matches regardless of the UI language.
    for (const c of COUNTRIES) {
      out.push({
        id: `country:${c.iso3}`,
        kind: "country",
        glyph: "◌",
        label: countryName(c.iso3, lang),
        sublabel: capitalName(c.iso3, lang),
        code: c.iso3,
        tokens: [
          c.name, c.name_en, c.name_pt,
          c.shortName, c.shortName_en, c.shortName_pt,
          c.iso3, c.iso2,
          c.capital, c.capital_en, c.capital_pt,
        ],
        atlas: { country: c.iso3 },
      });
    }

    // Parameters (10) → /atlas with parameter open. Same multilingual token set.
    for (const p of PARAMETERS) {
      out.push({
        id: `parameter:${p.slug}`,
        kind: "parameter",
        glyph: p.icon || "§",
        label: paramName(p.slug, lang),
        sublabel: paramShort(p.slug, lang),
        code: p.slug,
        tokens: [
          p.name, p.name_en, p.name_pt,
          p.short, p.short_en, p.short_pt,
          p.slug,
        ],
        atlas: { parameter: p.slug },
      });
    }

    // Pilots (lazy) → /pilotos/$slug
    const pilotList = pilots.data ?? [];
    for (const p of pilotList) {
      const label = lang === "en" ? p.name_en ?? p.name_es : lang === "pt" ? p.name_pt ?? p.name_es : p.name_es;
      out.push({
        id: `pilot:${p.slug}`,
        kind: "pilot",
        glyph: "✚",
        label,
        sublabel: p.country_primary_iso3,
        code: p.slug,
        tokens: [p.name_es, p.name_en, p.name_pt, p.slug, p.country_primary_iso3, p.parameter_primary],
        to: `/pilotos/${p.slug}`,
      });
    }

    // Personas (lazy) → /personas/$id
    const personaList = personas.data?.entries ?? [];
    for (const pn of personaList) {
      out.push({
        id: `persona:${pn.id}`,
        kind: "persona",
        glyph: "◐",
        label: pn.name,
        sublabel: pn.agency || pn.role,
        code: pn.iso3,
        tokens: [pn.name, pn.agency, pn.role, pn.title, pn.iso3, pn.id],
        to: `/personas/${pn.id}`,
      });
    }

    return out;
  }, [pilots.data, personas.data, lang, t]);

  return { items, loadingDeep: enabled && (pilots.isPending || personas.isPending) };
}
