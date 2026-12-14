import { Link } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";

/**
 * Four-way weave between a country atlas pane and the regional surfaces that
 * already recortan by ISO: regulación, sala, pulso, observatorio.
 *
 * Same stitch both ways — atlas → surface with country filter; each surface
 * already (or now) accepts `?country=` / `?c=` / `?iso=` so the reader never
 * lands on a siloed regional page.
 */
const SURFACES = [
  {
    to: "/governance/regulacion",
    searchKey: "country" as const,
    labelKey: "components-CountrySurfaceStrip.regulacion",
    glyph: "▣",
  },
  {
    to: "/sala",
    searchKey: "c" as const,
    labelKey: "components-CountrySurfaceStrip.sala",
    glyph: "◫",
  },
  {
    to: "/pulso",
    searchKey: "iso" as const,
    labelKey: "components-CountrySurfaceStrip.pulso",
    glyph: "◍",
  },
  {
    to: "/governance/observatorio",
    searchKey: "country" as const,
    labelKey: "components-CountrySurfaceStrip.observatorio",
    glyph: "◎",
  },
  {
    to: "/asignadores",
    searchKey: "c" as const,
    labelKey: "components-CountrySurfaceStrip.asignadores",
    glyph: "◈",
  },
] as const;

export function CountrySurfaceStrip({ iso }: { iso: string }) {
  const t = useT();
  return (
    <nav
      aria-label={t("components-CountrySurfaceStrip.aria")}
      className="flex flex-wrap items-center gap-2 border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-2"
    >
      <span className="kicker text-[var(--ink-3)] mr-1">
        {t("components-CountrySurfaceStrip.kicker")}
      </span>
      {SURFACES.map((s) => (
        <Link
          key={s.to}
          to={s.to as never}
          search={{ [s.searchKey]: iso } as never}
          className="kicker border border-[var(--hairline)] px-2 py-1 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
        >
          {s.glyph} {t(s.labelKey)}
        </Link>
      ))}
    </nav>
  );
}
