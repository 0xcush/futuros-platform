import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { GovernanceNav } from "@/components/governance/GovernanceNav";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { ProvenanceFooter } from "@/components/governance/ProvenanceFooter";
import { countryName, paramName } from "@/lib/localize-geo";
import type { RegulationInstrumentsIndex, RegulationInstrumentRow, RegStatus } from "@/types/regulation";

const I18N_PREFIX = "routes-governance-regulacion";
const MAX_ROWS = 200;

const STATUS_SUFFIX: Record<RegStatus, string> = {
  "in-effect": "status_in_effect",
  partial: "status_partial",
  proposed: "status_proposed",
  draft: "status_draft",
  repealed: "status_repealed",
  none: "status_none",
};

const TYPE_SUFFIX: Record<string, string> = {
  constitution: "type_constitution",
  law: "type_law",
  code: "type_code",
  decree: "type_decree",
  regulation: "type_regulation",
  resolution: "type_resolution",
  strategy: "type_strategy",
  treaty: "type_treaty",
  standard: "type_standard",
  bill: "type_bill",
};

type SortKey = "title" | "country" | "pillar" | "year" | "status" | "type";

export function RegulacionInstrumentosPage() {
  const t = useT();
  const { lang } = useLang();
  const [index, setIndex] = useState<RegulationInstrumentsIndex | null>(null);
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("");
  const [pillar, setPillar] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<SortKey>("title");
  const [dir, setDir] = useState<"asc" | "desc">("asc");

  useEffect(() => {
    void fetch("/data/regulation/_instruments.json")
      .then((r) => r.json())
      .then(setIndex)
      .catch(() => setIndex(null));
  }, []);

  const filtered = useMemo(() => {
    if (!index) return [];
    const q = query.trim().toLowerCase();
    let rows = index.instruments.filter((row) => {
      if (country && row.iso3 !== country) return false;
      if (pillar && row.pillar !== pillar) return false;
      if (type && row.type !== type) return false;
      if (status && row.status !== status) return false;
      if (!q) return true;
      const blob = [
        row.title,
        row.reference,
        row.authority,
        row.summary,
        row.id,
        countryName(row.iso3, lang),
        paramName(row.pillar, lang),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
    const sign = dir === "asc" ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      const av = sortValue(a, sort, lang);
      const bv = sortValue(b, sort, lang);
      if (av < bv) return -sign;
      if (av > bv) return sign;
      return a.title.localeCompare(b.title, lang);
    });
    return rows;
  }, [index, query, country, pillar, type, status, sort, dir, lang]);

  const shown = filtered.slice(0, MAX_ROWS);
  const types = useMemo(() => {
    if (!index) return [];
    return [...new Set(index.instruments.map((r) => r.type).filter(Boolean))].sort();
  }, [index]);

  function toggleSort(key: SortKey) {
    if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSort(key);
      setDir("asc");
    }
  }

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={`${t("nav.governance")} · ${t(`${I18N_PREFIX}.crumb`)} · ${t(`${I18N_PREFIX}.instrumentos_crumb`)}`} />
      <GovernanceNav />

      <main className="max-w-[1400px] mx-auto px-6 py-8 pb-24 md:pb-12 w-full">
        <header className="mb-6 max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
            {t(`${I18N_PREFIX}.instrumentos_eyebrow`)}
          </p>
          <h1 className="text-[24px] md:text-[28px] leading-tight text-[var(--ink)] mb-3">
            {t(`${I18N_PREFIX}.instrumentos_title`)}
          </h1>
          <p className="text-[14px] leading-relaxed text-[var(--ink-2)] mb-4">{t(`${I18N_PREFIX}.instrumentos_intro`)}</p>
          <Link to="/gobernanza/regulacion" className="text-[13px] text-[var(--accent)] hover:underline">
            {t(`${I18N_PREFIX}.instrumentos_back`)}
          </Link>
        </header>

        <div className="flex flex-wrap gap-2 mb-4">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(`${I18N_PREFIX}.instrumentos_search`)}
            className="flex-1 min-w-[200px] rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-3 py-2 text-[13px]"
          />
          <select value={country} onChange={(e) => setCountry(e.target.value)} className="rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2 py-2 text-[13px]">
            <option value="">{t(`${I18N_PREFIX}.instrumentos_filter_country_all`)}</option>
            {(index?.countries ?? []).map((iso) => (
              <option key={iso} value={iso}>{countryName(iso, lang) || iso}</option>
            ))}
          </select>
          <select value={pillar} onChange={(e) => setPillar(e.target.value)} className="rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2 py-2 text-[13px]">
            <option value="">{t(`${I18N_PREFIX}.instrumentos_filter_pillar_all`)}</option>
            {(index?.pillars ?? []).map((p) => (
              <option key={p} value={p}>{paramName(p, lang)}</option>
            ))}
          </select>
          <select value={type} onChange={(e) => setType(e.target.value)} className="rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2 py-2 text-[13px]">
            <option value="">{t(`${I18N_PREFIX}.instrumentos_filter_type_all`)}</option>
            {types.map((ty) => (
              <option key={ty} value={ty}>{t(`${I18N_PREFIX}.${TYPE_SUFFIX[ty] ?? "type_law"}`)}</option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2 py-2 text-[13px]">
            <option value="">{t(`${I18N_PREFIX}.instrumentos_filter_status_all`)}</option>
            {(Object.keys(STATUS_SUFFIX) as RegStatus[]).map((s) => (
              <option key={s} value={s}>{t(`${I18N_PREFIX}.${STATUS_SUFFIX[s]}`)}</option>
            ))}
          </select>
        </div>

        <p className="font-mono text-[11px] text-[var(--ink-3)] mb-3">
          {t(`${I18N_PREFIX}.instrumentos_count`, { filtered: filtered.length, all: index?.instrument_count ?? 0 })}
        </p>

        <div className="overflow-x-auto border border-[var(--hairline)] rounded-xl">
          <table className="w-full text-[13px] border-collapse">
            <thead>
              <tr className="bg-[var(--paper-2)]">
                <Th label={t(`${I18N_PREFIX}.instrumentos_th_title`)} onClick={() => toggleSort("title")} active={sort === "title"} dir={dir} />
                <Th label={t(`${I18N_PREFIX}.instrumentos_th_pillar`)} onClick={() => toggleSort("pillar")} active={sort === "pillar"} dir={dir} />
                <Th label={t(`${I18N_PREFIX}.instrumentos_th_type`)} onClick={() => toggleSort("type")} active={sort === "type"} dir={dir} />
                <Th label={t(`${I18N_PREFIX}.instrumentos_th_status`)} onClick={() => toggleSort("status")} active={sort === "status"} dir={dir} />
                <Th label={t(`${I18N_PREFIX}.instrumentos_th_year`)} onClick={() => toggleSort("year")} active={sort === "year"} dir={dir} />
                <Th label={t(`${I18N_PREFIX}.instrumentos_th_reference`)} onClick={() => toggleSort("country")} active={sort === "country"} dir={dir} />
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <InstrumentRow key={row.id} row={row} lang={lang} t={t} />
              ))}
            </tbody>
          </table>
        </div>

        {!index && <p className="mt-4 text-[var(--ink-3)]">{t(`${I18N_PREFIX}.loading`)}</p>}
        {index && filtered.length === 0 && <p className="mt-4 text-[var(--ink-3)]">{t(`${I18N_PREFIX}.instrumentos_empty`)}</p>}
        {filtered.length > MAX_ROWS && (
          <p className="mt-3 text-[12px] text-[var(--ink-3)]">
            {t(`${I18N_PREFIX}.instrumentos_truncated`, { shown: MAX_ROWS, total: filtered.length })}
          </p>
        )}
      </main>

      <ProvenanceFooter
        model="claude-opus-4-8"
        ranAt={index?.generated_at?.slice(0, 10) ?? "2026-06-14"}
      />
    </div>
  );
}

function Th({ label, onClick, active, dir }: { label: string; onClick: () => void; active: boolean; dir: "asc" | "desc" }) {
  return (
    <th className="text-left font-mono text-[10px] uppercase tracking-wider text-[var(--ink-2)] px-3 py-2 border-b border-[var(--hairline)]">
      <button type="button" onClick={onClick} className="hover:text-[var(--ink)]">
        {label}
        {active ? (dir === "asc" ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );
}

function InstrumentRow({
  row,
  lang,
  t,
}: {
  row: RegulationInstrumentRow;
  lang: ReturnType<typeof useLang>["lang"];
  t: ReturnType<typeof useT>;
}) {
  const status = row.status as RegStatus;
  return (
    <tr className="border-b border-[var(--hairline-2)] hover:bg-[var(--paper-2)]">
      <td className="px-3 py-2 align-top text-[var(--ink)]">
        {row.url ? (
          <a href={row.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">
            {row.title}
          </a>
        ) : (
          row.title
        )}
        {row.synthetic && <span className="ml-1 text-[10px] text-[var(--warn)]">{t(`${I18N_PREFIX}.unverified`)}</span>}
      </td>
      <td className="px-3 py-2 align-top text-[var(--ink-2)]">{paramName(row.pillar, lang)}</td>
      <td className="px-3 py-2 align-top font-mono text-[11px] text-[var(--ink-2)]">
        {row.type ? t(`${I18N_PREFIX}.${TYPE_SUFFIX[row.type] ?? "type_law"}`) : "—"}
      </td>
      <td className="px-3 py-2 align-top font-mono text-[11px] text-[var(--ink-2)]">
        {status ? t(`${I18N_PREFIX}.${STATUS_SUFFIX[status]}`) : "—"}
      </td>
      <td className="px-3 py-2 align-top font-mono tabular-nums text-[var(--ink-2)]">{row.year ?? "—"}</td>
      <td className="px-3 py-2 align-top font-mono text-[11px] text-[var(--ink-2)]">
        {row.reference || countryName(row.iso3, lang) || row.iso3}
      </td>
    </tr>
  );
}

function sortValue(row: RegulationInstrumentRow, key: SortKey, lang: ReturnType<typeof useLang>["lang"]): string | number {
  switch (key) {
    case "country":
      return countryName(row.iso3, lang) || row.iso3;
    case "pillar":
      return paramName(row.pillar, lang);
    case "year":
      return row.year ?? 0;
    case "status":
      return row.status ?? "";
    case "type":
      return row.type ?? "";
    default:
      return row.title;
  }
}
