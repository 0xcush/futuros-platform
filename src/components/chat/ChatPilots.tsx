// Proactive "cómo mejorar" closing: the model ends substantive answers with a
// ```futuros:pilots``` fence naming 1–3 pilot slugs it got from tool results
// (find_pilots / recommend_action). This renders them as linked cards. Slugs
// are validated against the real pilot index — an invented or stale slug is
// silently dropped, so the block can never fabricate a pilot.

import type { MouseEvent as ReactMouseEvent } from "react";
import { useRouter } from "@tanstack/react-router";
import { useT, type Lang } from "@/i18n/I18nProvider";
import { pilotName, pilotPitch } from "@/lib/pilot-i18n";
import { fieldStatusLabelKey, isFieldStatus } from "@/lib/pilot-stage";
import { usePilotsIndex } from "@/lib/queries";
import { useChatStore } from "@/store/chatStore";
import type { PilotIndexEntry } from "@/components/pilot/PilotCard";
import { CHAT_STRINGS } from "./strings";

export interface PilotsSpec {
  lead?: string;
  pilots: { slug: string; why?: string }[];
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

/** Parse a pilots spec; null unless it names ≥1 plausible slug. Caps at 3,
 *  dedupes, and treats lead/why as plain text (LLM output, never HTML). */
export function parsePilots(json: string): PilotsSpec | null {
  try {
    const o = JSON.parse(json) as { lead?: unknown; pilots?: unknown };
    const seen = new Set<string>();
    const pilots: PilotsSpec["pilots"] = [];
    for (const p of Array.isArray(o.pilots) ? o.pilots : []) {
      if (pilots.length >= 3) break;
      if (typeof p !== "object" || p === null) continue;
      const { slug, why } = p as { slug?: unknown; why?: unknown };
      if (typeof slug !== "string" || !SLUG_RE.test(slug.trim()) || seen.has(slug.trim())) continue;
      seen.add(slug.trim());
      pilots.push({
        slug: slug.trim(),
        why: typeof why === "string" && why.trim() ? why.trim() : undefined,
      });
    }
    if (!pilots.length) return null;
    return {
      lead: typeof o.lead === "string" && o.lead.trim() ? o.lead.trim() : undefined,
      pilots,
    };
  } catch {
    return null;
  }
}

export function ChatPilots({ spec, lang }: { spec: PilotsSpec; lang: Lang }) {
  const s = CHAT_STRINGS[lang];
  const t = useT();
  const router = useRouter();
  // Stage is `field_status`: `maturity` was a lossy re-encoding of
  // it — three buckets derived from seven — so a pilot that is `piloting` in the
  // field read "concept" here. `fieldStatusLabelKey` is the one label authority
  // (`pilots.stage.*`, es/en/pt, including `scaling`, which had no label at all
  // and printed the raw English token). A record with no `field_status` shows
  // no stage chip rather than an invented one.
  const stageLabel = (entry: PilotIndexEntry): string | undefined =>
    isFieldStatus(entry.field_status) ? t(fieldStatusLabelKey(entry.field_status)) : undefined;
  const closePanel = useChatStore((st) => st.closePanel);
  const index = usePilotsIndex();

  const bySlug = new Map((index.data ?? []).map((e) => [e.slug, e]));
  const entries: { entry: PilotIndexEntry; why?: string }[] = [];
  for (const p of spec.pilots) {
    const e = bySlug.get(p.slug);
    if (e) entries.push({ entry: e, why: p.why });
  }

  // Index still loading, or every slug was invented/stale → render nothing;
  // the prose closing above the block carries the recommendation either way.
  if (!entries.length) return null;

  // Navigating behind the fullscreen chat modal is invisible — close it first.
  // The transcript survives in sessionStorage, so nothing is lost.
  const go = (path: string) => (e: ReactMouseEvent) => {
    e.preventDefault();
    closePanel();
    void router.history.push(path);
  };

  return (
    <div className="my-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-3)] px-3 py-2.5">
      <p className="subhead mb-2">
        {spec.lead || s.pilotsLead}
      </p>
      <div className="space-y-1.5">
        {entries.map(({ entry, why }) => (
          <a
            key={entry.slug}
            href={`/pilotos/${entry.slug}`}
            onClick={go(`/pilotos/${entry.slug}`)}
            className="block rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-2 hover:border-[color-mix(in_srgb,var(--accent)_35%,transparent)]"
          >
            <span className="block text-[13px] leading-snug text-[var(--ink)] font-medium">
              {pilotName(entry, lang)}
            </span>
            <span className="mt-0.5 block text-[12.5px] leading-snug text-[var(--ink-2)]">
              {why || pilotPitch(entry, lang)}
            </span>
            <span className="mt-1 block font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-3)]">
              {[
                entry.country_primary_iso3,
                stageLabel(entry),
                `${entry.impact_base.toLocaleString(lang)} ${entry.impact_unit}`,
                s.designEstimate,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </a>
        ))}
      </div>
      <a
        href="/pilotos"
        onClick={go("/pilotos")}
        className="mt-2 inline-block text-[12px] text-[var(--accent)] hover:underline"
      >
        {s.pilotsExploreAll}
      </a>
    </div>
  );
}
