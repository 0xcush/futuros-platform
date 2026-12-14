import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import type {
  PersonaIndexEntry,
  PersonaLayer,
} from "@/types/persona-profile";
import type { ParameterSlug } from "@futuros/shared";
import { EngagementChip } from "./EngagementChip";
import { useT } from "@/i18n/I18nProvider";

interface Props {
  iso3?: string;
  parameter?: ParameterSlug;
  /** Top-N — defaults to 5. */
  limit?: number;
  title?: string;
}

interface Index {
  count: number;
  generated_at: string;
  entries: PersonaIndexEntry[];
}

/** Layer rank — Layer 1 first, then 2, then 3. Within layer, prefer presidents. */
function rank(p: PersonaIndexEntry): number {
  const layerWeight: Record<PersonaLayer, number> = { 1: 0, 2: 100, 3: 200 };
  const roleWeight =
    p.role === "presidente" ? 0 :
    p.role === "ministro" ? 5 :
    p.role === "multilateral-lead" ? 10 :
    p.role === "consejero" ? 15 :
    p.role === "fundador" ? 20 : 30;
  return layerWeight[p.layer] + roleWeight;
}

/**
 * Compact 5-row decision-maker list, embeddable on pilot pages and parameter
 * detail blocks. Filters by (iso3, parameter) tuple — at least one is needed
 * for a meaningful result; with neither it shows the global Layer-1 list.
 */
export function DecisionMakerMap({
  iso3,
  parameter,
  limit = 5,
  title,
}: Props) {
  const t = useT();
  const resolvedTitle =
    title ?? t("components-persona-DecisionMakerMap.default_title");
  const [entries, setEntries] = useState<PersonaIndexEntry[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/data/personas/_index.json")
      .then((r) => r.json())
      .then((j: Index) => {
        if (!cancelled) setEntries(j.entries);
      })
      .catch(() => {
        if (!cancelled) setEntries([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (entries === null) {
    return (
      <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
        <p className="kicker mb-2">{resolvedTitle}</p>
        <p className="text-[12px] text-[var(--ink-3)] font-mono">
          {t("components-persona-DecisionMakerMap.loading")}
        </p>
      </div>
    );
  }

  const filtered = entries
    .filter((e) => {
      if (iso3 && !e.multilateral && e.iso3 !== iso3) return false;
      if (parameter && !e.parameter_affinity.includes(parameter)) return false;
      return true;
    })
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, limit);

  if (!filtered.length) {
    return (
      <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
        <p className="kicker mb-2">{resolvedTitle}</p>
        <p className="text-[12px] text-[var(--ink-3)] italic">
          {t("components-persona-DecisionMakerMap.empty_state")}
        </p>
        <Link
          to="/personas"
          className="inline-block mt-2 text-[11px] font-mono text-[var(--accent)] hover:text-[var(--accent-2)] uppercase tracking-wider"
        >
          {t("components-persona-DecisionMakerMap.link_full_rolodex")} →
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
      <div className="flex items-center justify-between mb-2">
        <p className="kicker">{resolvedTitle}</p>
        <Link
          to="/personas"
          className="text-[10px] font-mono text-[var(--accent)] hover:text-[var(--accent-2)] uppercase tracking-wider"
        >
          {t("components-persona-DecisionMakerMap.link_view_all")} →
        </Link>
      </div>
      <ul className="divide-y divide-[var(--hairline)]">
        {filtered.map((p) => (
          <li key={p.id} className="py-2 first:pt-0 last:pb-0">
            <div className="flex items-center justify-between gap-3">
              <Link
                to="/personas/$id"
                params={{ id: p.id }}
                className="flex-1 min-w-0 hover:text-[var(--accent)] transition-colors"
              >
                <p className="text-[13px] font-medium text-[var(--ink)] truncate">
                  {p.name}
                </p>
                <p className="text-[11px] text-[var(--ink-3)] font-mono truncate">
                  L{p.layer} · {p.title}
                </p>
              </Link>
              <EngagementChip personaId={p.id} compact />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
