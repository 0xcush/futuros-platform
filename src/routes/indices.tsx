import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang } from "@/i18n/I18nProvider";
import { useT } from "@/i18n/I18nProvider";
import { paramAbbrev, pickSuffixed } from "@/lib/localize-geo";
import { PARAMETERS } from "@/data/parameters";

/**
 * /indices — composite-index transparency hub (SOW Phase 3.3).
 *
 * Every published Futuros composite, with its weighted tree, methodology and
 * normalization laid bare (the BMI/Climatescope pattern) — the antidote to the
 * incumbents' opaque black-box scores. Weights and methodology are read from the
 * actual baked index files (no fabrication); each links to its live index page
 * and to the user-buildable /indice.
 */

interface WeightItem { key: string; label_es?: string; label_en?: string; label_pt?: string; label?: string; slug?: string; weight: number }
interface IndexDoc {
  slug: string; route: string; acronym: string;
  /** `${methodBase}_es|_en|_pt` — resolved at render by the active language. */
  weights: WeightItem[]; methodBase: string; methodI18n: Record<string, string>; n?: number;
}

// Static descriptors; weights+method+n hydrate from the baked files at runtime.
//
// `methodBase` is a BASE name, never a pinned `…_es` path. A literal
// "methodology_es" here is invisible to any `.foo_es` grep and silently pinned
// the whole hub to Spanish — the translations were sitting in `methodology_en` /
// `methodology_pt` the whole time. `methodSuffixed: false` marks the one file
// (scores.json) whose Spanish lives in an unsuffixed base field.
const SPECS: { slug: string; route: string; acronym: string; file: string; weightsAt?: string; methodBase: string; methodSuffixed?: boolean; nAt?: string }[] = [
  { slug: "composite", route: "/comparar", acronym: "ICF", file: "/data/scores.json", methodBase: "method", methodSuffixed: false },
  { slug: "isc", route: "/soberania-computo", acronym: "ISC", file: "/data/compute-sovereignty/_index.json", weightsAt: "weights", methodBase: "methodology", nAt: "n_countries" },
  { slug: "iac", route: "/accion-climatica", acronym: "IAC", file: "/data/climate-action/_index.json", weightsAt: "weights", methodBase: "methodology", nAt: "n_countries" },
  { slug: "icr", route: "/gobernanza/regulacion", acronym: "ICR", file: "/data/regulation/_analytics.json", weightsAt: "weights", methodBase: "methodology" },
];

// The composite (ICF) weights the 10 ejes equally. The legend labels come from the
// canonical authority via `slug`, not from a local copy — the retired one said
// "Labor and Economy" in English and "Medio Ambiente" where the canon says
// "Ambiente".
const PILLAR10: WeightItem[] = PARAMETERS.map((p) => ({
  key: p.slug,
  slug: p.slug,
  weight: 0.1,
}));

const COLORS = ["#1baf7a", "#3471ba", "#eb6834", "#e87ba4", "#4a3aa7", "#199e70", "#eda100", "#6496d5", "#008300", "#9085e9"];

function get(obj: any, path?: string) { return path ? path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj) : undefined; }

export function IndicesPage() {
  const { lang } = useLang();
  const t = useT();
  const [docs, setDocs] = useState<IndexDoc[]>([]);

  useEffect(() => {
    let live = true;
    Promise.all(SPECS.map(async (s) => {
      try {
        const d = await fetch(s.file).then((r) => r.json());
        const weights: WeightItem[] = s.slug === "composite" ? PILLAR10 : (get(d, s.weightsAt) ?? []);
        // Snapshot the three language variants (not the whole multi-MB blob) so
        // the render can resolve by language without refetching on a lang switch.
        const b = s.methodBase;
        const methodI18n: Record<string, string> = {
          [`${b}_es`]: String(get(d, s.methodSuffixed === false ? b : `${b}_es`) ?? ""),
          [`${b}_en`]: String(get(d, `${b}_en`) ?? ""),
          [`${b}_pt`]: String(get(d, `${b}_pt`) ?? ""),
        };
        return { slug: s.slug, route: s.route, acronym: s.acronym,
          weights, methodBase: b, methodI18n, n: s.nAt ? get(d, s.nAt) : 25 } as IndexDoc;
      } catch {
        return { slug: s.slug, route: s.route, acronym: s.acronym, weights: s.slug === "composite" ? PILLAR10 : [], methodBase: s.methodBase, methodI18n: {}, n: 25 } as IndexDoc;
      }
    })).then((r) => { if (live) setDocs(r); });
    return () => { live = false; };
  }, []);

  return (
    <PageShell crumb={t("routes-indices.head_title")} title={t("routes-indices.head_title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-2">{t("routes-indices.head_intro")}</p>
      <Link to="/indice" className="inline-block text-sm text-[var(--color-accent)] hover:underline mb-7">{t("routes-indices.head_build")}</Link>

      <div className="space-y-5">
        {docs.map((d) => {
          const total = d.weights.reduce((a, w) => a + (w.weight || 0), 0) || 1;
          // Three-way with ES fallback; "" when the file carries no method text.
          const method = pickSuffixed(d.methodI18n, d.methodBase, lang);
          // Weight label: an eje slug resolves through the canonical authority,
          // then the localized sibling, then the unsuffixed `label`, then the raw
          // key. Never pinned to one language.
          const wLabel = (w: WeightItem) =>
            w.slug ? paramAbbrev(w.slug, lang) : (pickSuffixed(w, "label", lang) || w.label || w.key);
          return (
            <div key={d.slug} className="border border-[var(--hairline)] rounded-lg p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
                <div>
                  <span className="text-lg font-bold">{t(`routes-indices.title_${d.slug}`)}</span>
                  <span className="kicker text-xs opacity-50 ml-2">{d.acronym}</span>
                </div>
                <Link to={d.route} className="text-xs text-[var(--color-accent)] hover:underline shrink-0">{t("routes-indices.head_open")}</Link>
              </div>
              <p className="text-sm opacity-75 mb-3">{t(`routes-indices.blurb_${d.slug}`)} {d.n ? <span className="kicker text-[10px] opacity-50">· {d.n} {t("routes-indices.head_countries")}</span> : null}</p>

              {d.weights.length > 0 && (
                <div className="mb-3">
                  <div className="kicker text-[10px] opacity-50 mb-1.5">{t("routes-indices.head_weights")}</div>
                  {/* stacked weight bar */}
                  <div className="flex h-5 w-full rounded overflow-hidden mb-2">
                    {d.weights.map((w, i) => (
                      <div key={i} style={{ width: `${(w.weight / total) * 100}%`, background: COLORS[i % COLORS.length] }} title={`${wLabel(w)}: ${Math.round((w.weight / total) * 100)}%`} />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {d.weights.map((w, i) => (
                      <span key={i} className="text-[11px] kicker flex items-center gap-1">
                        <span className="inline-block w-2 h-2 rounded-sm" style={{ background: COLORS[i % COLORS.length] }} />
                        {wLabel(w)}
                        <span className="opacity-50 font-mono">{Math.round((w.weight / total) * 100)}%</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {method && (
                <div>
                  <div className="kicker text-[10px] opacity-50 mb-1">{t("routes-indices.head_method")}</div>
                  <p className="text-xs opacity-70 max-w-[820px] leading-relaxed">{method}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </PageShell>
  );
}
