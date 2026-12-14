import { useMemo, useState } from "react";
import { COUNTRIES, type Geography } from "@/data/geographies";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";

interface Props {
  selected: string[];      // iso3 array, 2-8 typical
  onChange: (next: string[]) => void;
  max?: number;
}

const REGION_ORDER: Geography["region"][] = ["mexico", "centroamerica", "caribe", "andina", "brasil", "cono-sur"];
const REGION_LABEL_KEY: Record<Geography["region"], string> = {
  mexico: "region_mexico",
  centroamerica: "region_centroamerica",
  caribe: "region_caribe",
  andina: "region_andina",
  brasil: "region_brasil",
  "cono-sur": "region_cono_sur",
};

export function CountryChipPicker({ selected, onChange, max = 8 }: Props) {
  const t = useT();
  const { lang } = useLang();
  const [query, setQuery] = useState("");
  const sel = useMemo(() => new Set(selected), [selected]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byRegion = new Map<Geography["region"], Geography[]>();
    for (const c of COUNTRIES) {
      const name = countryName(c.iso3, lang);
      // Match the ES name too so the search works regardless of display language.
      if (q && !name.toLowerCase().includes(q) && !c.name.toLowerCase().includes(q) && !c.iso3.toLowerCase().includes(q)) continue;
      const list = byRegion.get(c.region) ?? [];
      list.push(c);
      byRegion.set(c.region, list);
    }
    return REGION_ORDER
      .map((r) => ({
        region: r,
        label: t(`components-compare-CountryChipPicker.${REGION_LABEL_KEY[r]}`),
        // Countries alphabetical (locale-aware) within each region group.
        items: (byRegion.get(r) ?? []).sort((a, b) =>
          countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang), lang),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [query, t, lang]);

  const toggle = (iso: string) => {
    if (sel.has(iso)) {
      onChange(selected.filter((s) => s !== iso));
    } else {
      if (selected.length >= max) return;
      onChange([...selected, iso]);
    }
  };

  return (
    <div className="border-2 border-[var(--hairline)] bg-[var(--paper)]">
      <div className="flex items-center justify-between gap-3 p-3 border-b-2 border-[var(--hairline)]">
        <div className="flex items-baseline gap-3">
          <span className="text-xs font-mono uppercase tracking-wider text-[var(--ink-3)]">{t("components-compare-CountryChipPicker.label_countries")}</span>
          <span className="text-xs font-mono text-[var(--accent)]">{selected.length} / {max}</span>
        </div>
        <input
          type="search"
          placeholder={t("components-compare-CountryChipPicker.search_placeholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="text-xs font-mono bg-transparent border border-[var(--hairline)] px-2 py-1 w-40 focus:outline-none focus:border-[var(--accent)]"
        />
      </div>

      {selected.length > 0 && (
        <div className="px-3 py-2 border-b border-[var(--hairline)] flex flex-wrap gap-1.5">
          {selected.map((iso) => (
            <button
              key={iso}
              onClick={() => toggle(iso)}
              className="text-[11px] font-mono uppercase tracking-wider bg-[var(--accent-soft)] text-[var(--accent)] px-2 py-1 border border-[var(--accent)] hover:border-[var(--accent-2)]"
            >
              {countryName(iso, lang) || iso} <span className="ml-1 text-[var(--ink-3)]">×</span>
            </button>
          ))}
        </div>
      )}

      <div className="p-3 space-y-3">
        {grouped.map((g) => (
          <div key={g.region}>
            <div className="text-[10px] font-mono uppercase tracking-widest text-[var(--ink-3)] mb-1.5">
              {g.label}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {g.items.map((c) => {
                const isOn = sel.has(c.iso3);
                const disabled = !isOn && selected.length >= max;
                return (
                  <button
                    key={c.iso3}
                    onClick={() => toggle(c.iso3)}
                    disabled={disabled}
                    className={`text-[11px] font-mono px-2 py-1 border transition-colors ${
                      isOn
                        ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]"
                        : disabled
                          ? "text-[var(--ink-4)] border-[var(--hairline)] cursor-not-allowed"
                          : "text-[var(--ink-2)] border-[var(--hairline)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    }`}
                  >
                    {c.iso3}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
