import { useEffect, useMemo, useState } from "react";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useT } from "@/i18n/I18nProvider";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { countryByIso } from "@/data/geographies";

type ConstKind =
  | "constituent-assembly"
  | "referendum"
  | "amendment"
  | "judicial-review"
  | "reform-commission";

type ConstStatus = "in-progress" | "proposed" | "rejected" | "ratified" | "stalled";

interface ConstProcess {
  id: string;
  iso3: string;
  title: string;
  kind: ConstKind;
  status: ConstStatus;
  start_date: string;
  expected_end?: string;
  summary: string;
  key_articles?: string[];
  parameters: string[];
  linked_personas?: string[];
  sources: { label: string; url: string }[];
  draft?: boolean;
}

interface ConstIndex {
  generated_at: string;
  count: number;
  by_country: Record<string, number>;
  entries: Pick<ConstProcess, "id" | "iso3" | "title" | "kind" | "status">[];
}

const KIND_KEY: Record<ConstKind, string> = {
  "constituent-assembly": "kind_constituent_assembly",
  referendum: "kind_referendum",
  amendment: "kind_amendment",
  "judicial-review": "kind_judicial_review",
  "reform-commission": "kind_reform_commission",
};

const STATUS_KEY: Record<ConstStatus, string> = {
  "in-progress": "status_in_progress",
  proposed: "status_proposed",
  rejected: "status_rejected",
  ratified: "status_ratified",
  stalled: "status_stalled",
};

const STATUS_COLOR: Record<ConstStatus, string> = {
  "in-progress": "var(--accent)",
  proposed: "var(--warn)",
  rejected: "var(--bad)",
  ratified: "var(--accent-2)",
  stalled: "var(--ink-3)",
};

export function ConstitucionalPage() {
  const [index, setIndex] = useState<ConstIndex | null>(null);
  const [byCountry, setByCountry] = useState<Record<string, ConstProcess[]>>({});
  const [iso3, setIso3] = useState<string | "all">("all");
  const [status, setStatus] = useState<ConstStatus | "all">("all");
  const t = useT();

  useEffect(() => {
    void fetch("/data/constitutional/_index.json")
      .then((r) => r.json())
      .then((i: ConstIndex) => {
        setIndex(i);
        const countries = Object.keys(i.by_country);
        Promise.all(
          countries.map((c) =>
            fetch(`/data/constitutional/${c}.json`).then((r) => r.json()),
          ),
        ).then((results: { iso3: string; processes: ConstProcess[] }[]) => {
          const map: Record<string, ConstProcess[]> = {};
          for (const r of results) map[r.iso3] = r.processes;
          setByCountry(map);
        });
      });
  }, []);

  const all = useMemo(() => {
    const list: ConstProcess[] = [];
    for (const arr of Object.values(byCountry)) list.push(...arr);
    return list.sort((a, b) => b.start_date.localeCompare(a.start_date));
  }, [byCountry]);

  const filtered = useMemo(() => {
    return all.filter((c) => {
      if (iso3 !== "all" && c.iso3 !== iso3) return false;
      if (status !== "all" && c.status !== status) return false;
      return true;
    });
  }, [all, iso3, status]);

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · ${t("routes-governance-constitucional.crumb")}`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-6 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t("routes-governance-constitucional.eyebrow")}
          </p>
          <h1 className="text-[24px] md:text-[28px] leading-tight text-[var(--ink)] mb-3">
            {t("routes-governance-constitucional.title")}
          </h1>
          <p className="text-[14px] leading-7 text-[var(--ink-2)]">
            {t("routes-governance-constitucional.intro")}
          </p>
          {index && (
            <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
              {t("routes-governance-constitucional.count_meta", {
                count: index.count,
                date: index.generated_at,
              })}
            </p>
          )}
        </header>

        <div className="flex flex-wrap items-center gap-3 mb-6 font-mono text-[10px] uppercase tracking-wider">
          <label className="flex items-center gap-2 text-[var(--ink-3)]">
            {t("routes-governance-constitucional.filter_country")}
            <select
              value={iso3}
              onChange={(e) => setIso3(e.target.value)}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-[var(--ink)]"
            >
              <option value="all">{t("routes-governance-constitucional.filter_all")}</option>
              {Object.keys(byCountry)
                .sort()
                .map((c) => (
                  <option key={c} value={c}>
                    {countryByIso(c)?.name ?? c}
                  </option>
                ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-[var(--ink-3)]">
            {t("routes-governance-constitucional.filter_status")}
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ConstStatus | "all")}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-[var(--ink)]"
            >
              <option value="all">{t("routes-governance-constitucional.filter_all")}</option>
              <option value="in-progress">{t("routes-governance-constitucional.status_in_progress")}</option>
              <option value="stalled">{t("routes-governance-constitucional.status_stalled")}</option>
              <option value="proposed">{t("routes-governance-constitucional.status_proposed")}</option>
              <option value="ratified">{t("routes-governance-constitucional.status_ratified")}</option>
              <option value="rejected">{t("routes-governance-constitucional.status_rejected")}</option>
            </select>
          </label>
          <span className="ml-auto text-[var(--ink-3)]">
            {filtered.length === 1
              ? t("routes-governance-constitucional.results_one", {
                  count: filtered.length,
                })
              : t("routes-governance-constitucional.results_other", {
                  count: filtered.length,
                })}
          </span>
        </div>

        <ul className="space-y-4">
          {filtered.map((c) => {
            const country = countryByIso(c.iso3);
            return (
              <li
                key={c.id}
                className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-5"
              >
                <div className="flex items-baseline gap-3 flex-wrap mb-2">
                  <h2 className="text-[16px] leading-tight text-[var(--ink)] flex-1 min-w-0">
                    {c.title}
                    {c.draft && (
                      <span className="ml-2 font-mono text-[9px] uppercase tracking-wider text-[var(--warn)]">
                        {t("routes-governance-constitucional.draft_badge")}
                      </span>
                    )}
                  </h2>
                  <span
                    className="font-mono text-[10px] uppercase tracking-wider"
                    style={{ color: STATUS_COLOR[c.status] }}
                  >
                    {t(`routes-governance-constitucional.${STATUS_KEY[c.status]}`)}
                  </span>
                </div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-3">
                  {country?.name ?? c.iso3} ·{" "}
                  {t(`routes-governance-constitucional.${KIND_KEY[c.kind]}`)} ·{" "}
                  {t("routes-governance-constitucional.since", {
                    date: c.start_date,
                  })}
                  {c.expected_end
                    ? ` · ${t("routes-governance-constitucional.expected", {
                        date: c.expected_end,
                      })}`
                    : ""}
                </div>
                <p className="text-[14px] leading-7 text-[var(--ink-2)] mb-3">
                  {c.summary}
                </p>
                {c.key_articles && c.key_articles.length > 0 && (
                  <div className="mb-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
                      {t("routes-governance-constitucional.key_articles")}
                    </div>
                    <ul className="list-disc list-inside text-[13px] text-[var(--ink-2)] space-y-1">
                      {c.key_articles.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {c.linked_personas && c.linked_personas.length > 0 && (
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-2">
                    {t("routes-governance-constitucional.linked_personas")}:{" "}
                    {c.linked_personas.map((p, i) => (
                      <span key={p}>
                        <a
                          href={`/personas/${p}`}
                          className="text-[var(--accent)] hover:text-[var(--accent-2)]"
                        >
                          {p}
                        </a>
                        {i < (c.linked_personas?.length ?? 0) - 1 ? ", " : ""}
                      </span>
                    ))}
                  </div>
                )}
                {c.sources.length > 0 && (
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t("routes-governance-constitucional.sources")}:{" "}
                    {c.sources.map((s, i) => (
                      <span key={s.url}>
                        <a
                          href={s.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[var(--accent)] hover:text-[var(--accent-2)]"
                        >
                          {s.label}
                        </a>
                        {i < c.sources.length - 1 ? " · " : ""}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <ProvenanceFooter
          model="claude-opus-4-7"
          ranAt="2026-05-12"
        />
      </main>
    </div>
  );
}
