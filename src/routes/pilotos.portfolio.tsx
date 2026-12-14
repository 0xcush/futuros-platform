import { useEffect, useMemo, useState, useCallback } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import type { PilotTemplate } from "@/types/pilot";
import {
  simulate,
  defaultSliderState,
  type PortfolioMember,
} from "@/lib/pilot-engine";
import { PortfolioAggregator } from "@/components/pilot/PortfolioAggregator";
import { PortfolioPdfButton } from "@/components/pilot/PortfolioPdfButton";
import { TopNav } from "@/components/TopNav";
import { useT, useLang } from "@/i18n/I18nProvider";
import { usePilotsIndex } from "@/lib/queries";
import { pilotName } from "@/lib/pilot-i18n";
import { parsePilotTemplate } from "@/lib/pilot-validate";
import { paramBySlug } from "@/data/parameters";
import { countryName } from "@/lib/localize-geo";
import { toast } from "@/components/ui/Toast";
import { useSavedItems } from "@/auth/useSavedItems";

const MAX_MEMBERS = 8;
const MIN_MEMBERS = 1; // permit a single-pilot view; aggregate stats still make sense

interface SavedPortfolio {
  id: string;
  name: string;
  ids: string[];
  saved_at: string;
}

function parseIds(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_MEMBERS);
}

export function PilotosPortfolioPage() {
  const t = useT();
  const { lang } = useLang();
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const navigate = useNavigate();
  const { data: index, isPending: indexPending } = usePilotsIndex();

  const initialIds = useMemo(() => parseIds(search?.ids), [search?.ids]);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);
  const [templates, setTemplates] = useState<Record<string, PilotTemplate>>({});
  const [loadingSlugs, setLoadingSlugs] = useState<Set<string>>(new Set());
  const [errorSlugs, setErrorSlugs] = useState<Set<string>>(new Set());
  const { items: savedItems, create: createSaved, remove: removeSaved } = useSavedItems<{ ids: string[]; saved_at: string }>("portfolio");
  const saved: SavedPortfolio[] = useMemo(
    () => savedItems.map((it) => ({ id: it.id, name: it.name, ids: it.payload.ids, saved_at: it.payload.saved_at })),
    [savedItems],
  );
  const [shareCopied, setShareCopied] = useState(false);
  const [picker, setPicker] = useState("");
  const [showPicker, setShowPicker] = useState(false);

  // Keep the URL in sync with selectedIds
  useEffect(() => {
    if (selectedIds.join(",") === (search?.ids ?? "")) return;
    navigate({
      to: "/pilotos/portfolio",
      search: (prev: Record<string, unknown>) => ({
        ...prev,
        ids: selectedIds.length === 0 ? undefined : selectedIds.join(","),
      }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds.join(",")]);

  // Fetch each template lazily
  useEffect(() => {
    let cancelled = false;
    for (const slug of selectedIds) {
      if (templates[slug] || loadingSlugs.has(slug) || errorSlugs.has(slug)) continue;
      setLoadingSlugs((s) => new Set(s).add(slug));
      fetch(`/data/pilots/${slug}.json`)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((raw) => {
          if (cancelled) return;
          const tpl = parsePilotTemplate(raw);
          if (!tpl) throw new Error("invalid pilot template");
          setTemplates((m) => ({ ...m, [slug]: tpl }));
          setLoadingSlugs((s) => { const n = new Set(s); n.delete(slug); return n; });
        })
        .catch(() => {
          if (cancelled) return;
          setErrorSlugs((s) => new Set(s).add(slug));
          setLoadingSlugs((s) => { const n = new Set(s); n.delete(slug); return n; });
        });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds]);

  const members: PortfolioMember[] = useMemo(() => {
    return selectedIds
      .map((slug) => {
        const tpl = templates[slug];
        if (!tpl) return null;
        const kpis = simulate(tpl, defaultSliderState(tpl));
        return { template: tpl, kpis };
      })
      .filter((x): x is PortfolioMember => x !== null);
  }, [selectedIds, templates]);

  const addPilot = useCallback((slug: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(slug)) return prev;
      if (prev.length >= MAX_MEMBERS) {
        toast(t("routes-pilotos-portfolio.toast_limit", { max: MAX_MEMBERS }), { tone: "warn" });
        return prev;
      }
      return [...prev, slug];
    });
  }, []);

  const removePilot = useCallback((slug: string) => {
    setSelectedIds((prev) => prev.filter((s) => s !== slug));
  }, []);

  const clear = () => setSelectedIds([]);

  const onShare = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      navigator.clipboard.writeText(window.location.href);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 1800);
      toast(t("routes-pilotos-portfolio.toast_link_copied"), { tone: "success" });
    } catch {
      window.prompt(t("routes-pilotos-portfolio.prompt_copy_link"), window.location.href);
    }
  }, []);

  const onSave = useCallback(() => {
    if (selectedIds.length === 0) {
      toast(t("routes-pilotos-portfolio.toast_empty"), { tone: "warn" });
      return;
    }
    const name = ((typeof window !== "undefined" ? window.prompt(t("routes-pilotos-portfolio.prompt_name"), t("routes-pilotos-portfolio.default_name_my")) : null) || t("routes-pilotos-portfolio.default_name")).trim().slice(0, 80);
    void createSaved({ name, payload: { ids: [...selectedIds], saved_at: new Date().toISOString() } });
    toast(t("routes-pilotos-portfolio.toast_saved", { name }), { tone: "success" });
  }, [selectedIds, createSaved, t]);

  const loadSaved = (pf: SavedPortfolio) => setSelectedIds(pf.ids.slice(0, MAX_MEMBERS));
  const deleteSaved = (id: string) => removeSaved(id);

  return (
    <div className="min-h-[100svh] bg-[var(--paper)] text-[var(--ink)]">
      <TopNav
        crumb={
          <span className="flex items-center gap-2">
            <Link
              to="/pilotos"
              className="tap-target text-[var(--accent)] hover:text-[var(--accent-2)]"
            >
              ← {t("nav.pilots").toLowerCase()}
            </Link>
            <span className="text-[var(--ink-3)]">{t("routes-pilotos-portfolio.crumb_portfolio")}</span>
          </span>
        }
      />

      {/* Hero */}
      <section className="px-4 sm:px-6 pt-6 pb-4 border-b border-[var(--hairline)]">
        <div className="flex items-start justify-between gap-6 flex-wrap">
          <div className="flex-1 sm:min-w-[320px]">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] mb-2">
              {t("routes-pilotos-portfolio.eyebrow")}
            </div>
            <h1 className="text-xl text-[var(--ink)] mb-2 leading-tight">
              {t("routes-pilotos-portfolio.hero_title")}
            </h1>
            <p className="text-[var(--ink-2)] text-sm leading-snug max-w-[78ch]">
              {t("routes-pilotos-portfolio.hero_desc", { min: MIN_MEMBERS, max: MAX_MEMBERS })}
            </p>
          </div>

          <div className="w-full sm:w-[260px] shrink-0 space-y-2">
            <PortfolioPdfButton members={members} />
            <button
              onClick={onShare}
              className="tap-target-block w-full text-[10px] font-mono uppercase tracking-wider border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-2)] py-2 rounded-[2px] transition-colors"
            >
              {shareCopied ? t("routes-pilotos-portfolio.share_copied") : t("routes-pilotos-portfolio.share")}
            </button>
            <button
              onClick={onSave}
              className="tap-target-block w-full text-[10px] font-mono uppercase tracking-wider border border-[var(--accent)] text-[var(--accent-2)] hover:bg-[var(--accent-soft)] py-2 rounded-[2px] transition-colors"
            >
              {t("routes-pilotos-portfolio.save_btn")}
            </button>
            {selectedIds.length > 0 && (
              <button
                onClick={clear}
                className="tap-target-block w-full text-[10px] font-mono uppercase tracking-wider border border-[var(--hairline)] text-[var(--ink-3)] hover:text-[#b3251f] hover:border-[var(--bad)] py-2 rounded-[2px] transition-colors"
              >
                {t("routes-pilotos-portfolio.clear_btn")}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Body */}
      <main className="px-4 sm:px-6 py-6 pb-24 md:pb-12 grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-4">
        <div className="space-y-4 order-2 xl:order-1">
          <PortfolioAggregator members={members} onRemove={removePilot} />

          {/* Loading / error footers */}
          {loadingSlugs.size > 0 && (
            <div className="text-[10px] font-mono text-[var(--ink-3)]">
              {t("routes-pilotos-portfolio.loading_pilots", { count: loadingSlugs.size })}
            </div>
          )}
          {errorSlugs.size > 0 && (
            <div className="text-[10px] font-mono text-[#b3251f]">
              {t("routes-pilotos-portfolio.load_error", { slugs: Array.from(errorSlugs).join(", ") })}
            </div>
          )}
        </div>

        <aside className="space-y-4 order-1 xl:order-2">
          {/* Picker */}
          <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
            <header className="flex items-center justify-between mb-3">
              <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
                {t("routes-pilotos-portfolio.add_pilot")}
              </h3>
              <button
                type="button"
                onClick={() => setShowPicker((v) => !v)}
                className="text-[10px] font-mono text-[var(--accent-2)] hover:text-[var(--accent)] tap-target"
              >
                {showPicker ? t("routes-pilotos-portfolio.hide") : t("routes-pilotos-portfolio.search")}
              </button>
            </header>
            {showPicker && (
              <>
                <input
                  type="text"
                  value={picker}
                  onChange={(e) => setPicker(e.target.value)}
                  placeholder={t("routes-pilotos-portfolio.filter_placeholder")}
                  className="w-full bg-[var(--paper-2)] border border-[var(--hairline)] px-2 py-1.5 text-xs rounded-[2px] text-[var(--ink)] mb-2 focus:border-[var(--accent)] outline-none"
                  style={{ fontSize: 16 }}
                />
                <ul className="max-h-[320px] overflow-y-auto space-y-1">
                  {indexPending && (
                    <li className="text-[10px] font-mono text-[var(--ink-3)]">{t("routes-pilotos-portfolio.loading_catalog")}</li>
                  )}
                  {!indexPending && (index ?? [])
                    .filter((p) => {
                      if (selectedIds.includes(p.slug)) return false;
                      if (!picker.trim()) return true;
                      const q = picker.trim().toLowerCase();
                      const haystack = `${pilotName(p, lang)} ${p.owner} ${p.country_primary_iso3} ${p.parameter_primary}`.toLowerCase();
                      return haystack.includes(q);
                    })
                    .slice(0, 50)
                    .map((p) => {
                      const param = paramBySlug(p.parameter_primary);
                      return (
                        <li key={p.slug}>
                          <button
                            type="button"
                            onClick={() => { addPilot(p.slug); setPicker(""); }}
                            className="w-full text-left px-2 py-1.5 hover:bg-[var(--paper-2)] rounded-[2px] group"
                          >
                            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)]">
                              <span className="text-[var(--accent)]">{param?.icon ?? "○"}</span>
                              <span title={countryName(p.country_primary_iso3, lang)}>
                                {p.country_primary_iso3}
                              </span>
                              {p.real_or_designed && (
                                <span className={p.real_or_designed === "real" ? "text-[var(--accent)]" : "text-[#b3251f]"}>
                                  · {p.real_or_designed === "real" ? t("routes-pilotos-portfolio.badge_real") : t("routes-pilotos-portfolio.badge_designed")}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[var(--ink)] truncate group-hover:text-[var(--accent-2)] mt-0.5">
                              {pilotName(p, lang)}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                </ul>
              </>
            )}
            {!showPicker && (
              <p className="text-[10px] font-mono text-[var(--ink-3)]">
                {t("routes-pilotos-portfolio.picker_hint_prefix")}<Link to="/pilotos" className="text-[var(--accent)] hover:underline">/pilotos</Link>{t("routes-pilotos-portfolio.picker_hint_suffix")}
              </p>
            )}
          </section>

          {/* Saved portfolios */}
          <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
            <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-3">
              {t("routes-pilotos-portfolio.saved_title", { count: saved.length })}
            </h3>
            {saved.length === 0 ? (
              <p className="text-[10px] font-mono text-[var(--ink-3)]">
                {t("routes-pilotos-portfolio.saved_empty")}
              </p>
            ) : (
              <ul className="space-y-2">
                {saved.map((pf) => (
                  <li key={pf.id} className="flex items-start gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => loadSaved(pf)}
                      className="flex-1 text-left bg-[var(--paper-2)] border border-[var(--hairline-2)] hover:border-[var(--accent)]/60 rounded-[2px] px-2 py-1.5"
                    >
                      <div className="text-[var(--ink)] truncate">{pf.name}</div>
                      <div className="text-[10px] font-mono text-[var(--ink-3)] mt-0.5">
                        {t("routes-pilotos-portfolio.saved_meta", { count: pf.ids.length })} · {new Date(pf.saved_at).toLocaleDateString(lang)}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSaved(pf.id)}
                      className="tap-target text-[10px] font-mono text-[var(--ink-3)] hover:text-[#b3251f]"
                      aria-label={t("routes-pilotos-portfolio.delete_aria", { name: pf.name })}
                      title={t("routes-pilotos-portfolio.delete_title")}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </main>
    </div>
  );
}
