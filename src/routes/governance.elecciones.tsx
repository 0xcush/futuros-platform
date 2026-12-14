import { useEffect, useMemo, useState } from "react";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { countryName } from "@/lib/localize-geo";

type ElectionLevel =
  | "national-presidential"
  | "national-legislative"
  | "constitutional-referendum"
  | "subnational-governor"
  | "subnational-mayoral"
  | "primary"
  | "regional-summit";

interface Election {
  id: string;
  iso3: string;
  level: ElectionLevel;
  title: string;
  date: string;
  runoff_date?: string;
  status: "scheduled" | "tentative" | "completed" | "annulled";
  body?: string;
  district?: string;
  notes?: string;
  candidates?: string[];
  official_url?: string;
  sources: { label: string; url: string }[];
  draft?: boolean;
}

interface ElectionsIndex {
  generated_at: string;
  count: number;
  files?: string[];
  by_country: Record<string, number>;
  entries: Pick<Election, "id" | "iso3" | "level" | "title" | "date" | "status">[];
}

const LEVEL_SUFFIX: Record<ElectionLevel, string> = {
  "national-presidential": "level_national_presidential",
  "national-legislative": "level_national_legislative",
  "constitutional-referendum": "level_constitutional_referendum",
  "subnational-governor": "level_subnational_governor",
  "subnational-mayoral": "level_subnational_mayoral",
  primary: "level_primary",
  "regional-summit": "level_regional_summit",
};

const STATUS_TONE: Record<Election["status"], string> = {
  scheduled: "var(--accent)",
  tentative: "var(--warn)",
  completed: "var(--ink-3)",
  annulled: "var(--bad)",
};

export function EleccionesPage() {
  const [index, setIndex] = useState<ElectionsIndex | null>(null);
  const [byCountry, setByCountry] = useState<Record<string, Election[]>>({});
  const [filter, setFilter] = useState<"all" | "upcoming" | "completed">("upcoming");
  const [level, setLevel] = useState<ElectionLevel | "all">("all");
  const [iso3, setIso3] = useState<string | "all">("all");
  const t = useT();
  const { lang } = useLang();

  // Localized country label with the ISO code as the last resort, so a code that
  // is in no roster still identifies the row instead of rendering blank.
  const label = (iso: string) => countryName(iso, lang) || iso;

  const levelLabel = (l: ElectionLevel) =>
    t(`routes-governance-elecciones.${LEVEL_SUFFIX[l]}`);
  const statusLabel = (s: Election["status"]) =>
    t(`routes-governance-elecciones.status_${s}`);

  useEffect(() => {
    void fetch("/data/elections/_index.json")
      .then((r) => r.json())
      .then((i: ElectionsIndex) => {
        setIndex(i);
        const files = i.files ?? Object.keys(i.by_country);
        Promise.all(
          files.map((c) =>
            fetch(`/data/elections/${c}.json`).then((r) => r.json()),
          ),
        ).then((results: { iso3: string; elections: Election[] }[]) => {
          const map: Record<string, Election[]> = {};
          for (const r of results) map[r.iso3] = r.elections;
          setByCountry(map);
        });
      });
  }, []);

  const TODAY_ISO = new Date().toISOString().slice(0, 10);
  const all = useMemo(() => {
    const list: Election[] = [];
    for (const arr of Object.values(byCountry)) list.push(...arr);
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [byCountry]);

  const filtered = useMemo(() => {
    return all.filter((e) => {
      if (level !== "all" && e.level !== level) return false;
      if (iso3 !== "all" && e.iso3 !== iso3) return false;
      // A pending runoff keeps the election "upcoming" after round one.
      const eff = e.runoff_date && e.runoff_date > e.date ? e.runoff_date : e.date;
      if (filter === "upcoming" && eff < TODAY_ISO) return false;
      // Past-dated events belong under "completed" even when the status field
      // has not caught up yet; each row still shows its own status label.
      if (filter === "completed" && e.status !== "completed" && eff >= TODAY_ISO) return false;
      return true;
    });
  }, [all, level, iso3, filter]);

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-elecciones.crumb")}`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-6 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t("routes-governance-elecciones.eyebrow")}
          </p>
          <h1 className="text-[24px] md:text-[28px] leading-tight text-[var(--ink)] mb-3">
            {t("routes-governance-elecciones.title")}
          </h1>
          <p className="text-[14px] leading-7 text-[var(--ink-2)]">
            {t("routes-governance-elecciones.intro")}
          </p>
          {index && (
            <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
              {t("routes-governance-elecciones.count_meta", {
                count: index.count,
                date: index.generated_at,
              })}
            </p>
          )}
        </header>

        <div className="flex flex-wrap items-center gap-3 mb-6 font-mono text-[10px] uppercase tracking-wider">
          <label className="flex items-center gap-2 text-[var(--ink-3)]">
            {t("routes-governance-elecciones.filter_window_label")}
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-[var(--ink)]"
            >
              <option value="upcoming">{t("routes-governance-elecciones.filter_window_upcoming")}</option>
              <option value="completed">{t("routes-governance-elecciones.filter_window_completed")}</option>
              <option value="all">{t("routes-governance-elecciones.filter_window_all")}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[var(--ink-3)]">
            {t("routes-governance-elecciones.filter_level_label")}
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as ElectionLevel | "all")}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-[var(--ink)]"
            >
              <option value="all">{t("routes-governance-elecciones.filter_level_all")}</option>
              {(Object.keys(LEVEL_SUFFIX) as ElectionLevel[])
                .map((v) => [v, levelLabel(v)] as const)
                .sort((a, b) => a[1].localeCompare(b[1], "es"))
                .map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-[var(--ink-3)]">
            {t("routes-governance-elecciones.filter_country_label")}
            <select
              value={iso3}
              onChange={(e) => setIso3(e.target.value)}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-[var(--ink)]"
            >
              <option value="all">{t("routes-governance-elecciones.filter_country_all")}</option>
              {[...new Set(all.map((e) => e.iso3))]
                .sort((a, b) => label(a).localeCompare(label(b), lang))
                .map((c) => (
                  <option key={c} value={c}>
                    {label(c)}
                  </option>
                ))}
            </select>
          </label>
          <span className="ml-auto text-[var(--ink-3)]">
            {filtered.length === 1
              ? t("routes-governance-elecciones.results_one", { count: filtered.length })
              : t("routes-governance-elecciones.results_other", { count: filtered.length })}
          </span>
        </div>

        <ol className="space-y-3">
          {filtered.map((e) => {
            return (
              <li
                key={e.id}
                className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 hover:border-[var(--accent)]/40 transition-colors"
              >
                <div className="flex items-baseline gap-4 flex-wrap">
                  <div className="font-mono text-[13px] text-[var(--accent)] tabular-nums">
                    {e.date}
                  </div>
                  <div className="text-[15px] text-[var(--ink)] flex-1 min-w-0">
                    {e.title}
                    {e.draft && (
                      <span className="ml-2 font-mono text-[9px] uppercase tracking-wider text-[var(--warn)]">
                        [DRAFT]
                      </span>
                    )}
                  </div>
                  <span
                    className="font-mono text-[10px] uppercase tracking-wider"
                    style={{ color: STATUS_TONE[e.status] }}
                  >
                    {statusLabel(e.status)}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                  <span>{label(e.iso3)}</span>
                  <span aria-hidden>·</span>
                  <span>{levelLabel(e.level)}</span>
                  {e.body && (
                    <>
                      <span aria-hidden>·</span>
                      <span>{e.body}</span>
                    </>
                  )}
                  {e.runoff_date && (
                    <>
                      <span aria-hidden>·</span>
                      <span>{t("routes-governance-elecciones.runoff", { date: e.runoff_date })}</span>
                    </>
                  )}
                  {e.official_url && (
                    <>
                      <span aria-hidden>·</span>
                      <a
                        href={e.official_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[var(--accent)] hover:text-[var(--accent-2)]"
                      >
                        {t("routes-governance-elecciones.official_authority")}
                      </a>
                    </>
                  )}
                </div>
                {e.notes && (
                  <p className="mt-2 text-[12px] leading-6 text-[var(--ink-2)]">
                    {e.notes}
                  </p>
                )}
                {e.candidates && e.candidates.length > 0 && (
                  <div className="mt-2 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t("routes-governance-elecciones.candidates_label")}{" "}
                    {e.candidates.map((c, i) => (
                      <span key={c}>
                        <a
                          href={`/personas/${c}`}
                          className="text-[var(--accent)] hover:text-[var(--accent-2)]"
                        >
                          {c}
                        </a>
                        {i < (e.candidates?.length ?? 0) - 1 ? ", " : ""}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        <ProvenanceFooter
          model="claude-opus-4-7"
          ranAt={index?.generated_at ?? "—"}
        />
      </main>
    </div>
  );
}
