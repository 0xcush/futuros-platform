import { useAtlasStore } from "@/store/atlasStore";
import { countryByIso } from "@/data/geographies";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";

export function Breadcrumb() {
  const { lang } = useLang();
  const t = useT();
  const zoomLevel = useAtlasStore((s) => s.zoomLevel);
  const countryIso = useAtlasStore((s) => s.countryIso);
  const stateCode = useAtlasStore((s) => s.stateCode);
  const setZoom = useAtlasStore((s) => s.setZoom);
  const resetToRegion = useAtlasStore((s) => s.resetToRegion);

  const country = countryIso ? countryByIso(countryIso) : null;
  const state = country?.states?.find((s) => s.code === stateCode);

  return (
    <nav
      className="flex items-center gap-2 font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--ink-3)] leading-none"
      aria-label={t("components-Breadcrumb.aria_label_geography")}
    >
      <button onClick={resetToRegion} className="tap-bounce hover:text-[var(--accent)] transition-colors">
        LATAM
      </button>
      {country && (
        <>
          <span className="text-[var(--hairline)]" aria-hidden="true">/</span>
          <button
            onClick={() => setZoom("country", { country: country.iso3, state: null })}
            className={`tap-bounce hover:text-[var(--accent)] transition-colors ${
              zoomLevel === "country" ? "text-[var(--ink)]" : ""
            }`}
          >
            {countryName(country.iso3, lang)}
          </button>
        </>
      )}
      {state && (
        <>
          <span className="text-[var(--hairline)]" aria-hidden="true">/</span>
          <span className="text-[var(--ink)]">{state.name}</span>
        </>
      )}
    </nav>
  );
}
