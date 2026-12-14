import { useEffect, useState } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import { paramAbbrev, paramName } from "@/lib/localize-geo";

interface Entry {
  id: string;
  parameter: string;
  mainstream: string;
  counter: string;
  evidence: { label: string; url: string; year?: number }[];
}

interface Bundle {
  generated_at: string;
  entries: Entry[];
}

/**
 * Mainstream-vs-evidence counter-narrative table by parameter.
 * Separate from the existing CounterNarrativeMatrix (which compares
 * Alianza Futuros against geopolitical alternatives).
 */
export function CounterNarrativeByParam({ className = "" }: { className?: string }) {
  const t = useT();
  const { lang } = useLang();
  const [data, setData] = useState<Bundle | null>(null);
  const [param, setParam] = useState<string | "all">("all");

  useEffect(() => {
    void fetch("/data/governance/counter-narrative-matrix.json")
      .then((r) => r.json())
      .then(setData);
  }, []);

  if (!data) {
    return (
      <div className={`${className} space-y-3`}>
        <div className="skeleton h-8" />
        <div className="skeleton h-24" />
        <div className="skeleton h-24" />
      </div>
    );
  }

  const filtered = data.entries.filter(
    (e) => param === "all" || e.parameter === param,
  );
  const params = Array.from(new Set(data.entries.map((e) => e.parameter)));

  return (
    <div className={className}>
      <div className="flex items-center flex-wrap gap-2 mb-4 font-mono text-[10px] uppercase tracking-wider">
        <span className="text-[var(--ink-3)]">{t("components-governance-CounterNarrativeByParam.filter_by_parameter")}</span>
        <button
          type="button"
          onClick={() => setParam("all")}
          className={`px-2 py-1 rounded-[2px] border ${
            param === "all"
              ? "border-[var(--accent)] text-[var(--accent)]"
              : "border-[var(--hairline)] text-[var(--ink-3)]"
          }`}
        >
          {t("components-governance-CounterNarrativeByParam.all")}
        </button>
        {params.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setParam(p)}
            className={`px-2 py-1 rounded-[2px] border ${
              param === p
                ? "border-[var(--accent)] text-[var(--accent)]"
                : "border-[var(--hairline)] text-[var(--ink-3)]"
            }`}
          >
            {paramAbbrev(p, lang)}
          </button>
        ))}
        <span className="ml-auto text-[var(--ink-3)]">{t("components-governance-CounterNarrativeByParam.entries_count", { count: filtered.length })}</span>
      </div>

      <ul className="space-y-3">
        {filtered.map((e) => {
          return (
            <li
              key={e.id}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 grid md:grid-cols-2 gap-4"
            >
              <div className="border-r border-[var(--hairline)] md:pr-4">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--bad)] mb-2">
                  {t("components-governance-CounterNarrativeByParam.dominant_narrative", { name: paramName(e.parameter, lang) })}
                </div>
                <p className="text-[14px] leading-7 text-[var(--ink-2)] italic">
                  "{e.mainstream}"
                </p>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)] mb-2">
                  {t("components-governance-CounterNarrativeByParam.evidence_based_counter_narrative")}
                </div>
                <p className="text-[14px] leading-7 text-[var(--ink-2)]">{e.counter}</p>
                {e.evidence.length > 0 && (
                  <div className="mt-2 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t("components-governance-CounterNarrativeByParam.evidence_label")}{" "}
                    {e.evidence.map((ev, i) => (
                      <span key={ev.url}>
                        <a
                          href={ev.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[var(--accent)] hover:text-[var(--accent-2)]"
                        >
                          {ev.label}
                          {ev.year ? ` (${ev.year})` : ""}
                        </a>
                        {i < e.evidence.length - 1 ? " · " : ""}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
