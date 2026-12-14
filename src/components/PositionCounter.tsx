import { useEffect, useState } from "react";
import { MarkdownWithCitations } from "@/components/citations/CitationChip";
import { useCitations } from "@/components/citations/CitationDrawer";
import { useT } from "@/i18n/I18nProvider";
import type { PositionPair } from "@/types/position-pair";

interface PositionCounterProps {
  id: string;
  pair?: PositionPair;          // pre-loaded pair (preferred when in detail view)
  defaultCollapsed?: boolean;
}

const PAIR_BASE = "/data/positions";

export function PositionCounter({ id, pair, defaultCollapsed = false }: PositionCounterProps) {
  const t = useT();
  const { registerCitations } = useCitations();
  const [data, setData] = useState<PositionPair | null>(pair ?? null);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (pair) {
      setData(pair);
      registerCitations(pair.citations ?? []);
      return;
    }
    let alive = true;
    fetch(`${PAIR_BASE}/${id}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<PositionPair>;
      })
      .then((p) => {
        if (!alive) return;
        setData(p);
        registerCitations(p.citations ?? []);
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [id, pair, registerCitations]);

  if (error) {
    return (
      <div className="border border-[var(--hairline)] bg-[var(--paper-2)] p-3 text-xs text-[var(--ink-3)]">
        {t("components-PositionCounter.error_unresolved")}{" "}<span className="font-mono">{id}</span>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="border border-[var(--hairline)] bg-[var(--paper-2)] p-3 text-xs text-[var(--ink-3)]">
        {t("components-PositionCounter.loading", { id })}
      </div>
    );
  }

  return (
    <section
      className="border border-[var(--hairline)] bg-[var(--paper)]"
      data-position-pair={data.id}
      aria-label={t("components-PositionCounter.section_aria", { topic: data.topic })}
    >
      <header className="flex items-baseline justify-between gap-3 px-4 py-2.5 border-b border-[var(--hairline)] bg-[var(--paper-2)]">
        <div>
          <div className="kicker text-[var(--ink-3)]">{t("components-PositionCounter.kicker")}</div>
          <h4 className="text-[var(--ink)] text-sm font-medium tracking-tight mt-0.5">
            {data.topic}
          </h4>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="kicker text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
          aria-expanded={!collapsed}
        >
          {collapsed ? t("components-PositionCounter.expand") : t("components-PositionCounter.collapse")}
        </button>
      </header>
      {!collapsed && (
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--hairline)]">
          <Side
            tone="futuros"
            heading={t("components-PositionCounter.heading_futuros")}
            signature={data.futuros_position.signed_by}
            thesis={data.futuros_position.thesis}
            argument={data.futuros_position.argument_md}
          />
          <Side
            tone="counter"
            heading={t("components-PositionCounter.heading_counter")}
            signature={data.counter_position.signed_by}
            thesis={data.counter_position.thesis}
            argument={data.counter_position.argument_md}
          />
        </div>
      )}
    </section>
  );
}

function Side({
  tone,
  heading,
  signature,
  thesis,
  argument,
}: {
  tone: "futuros" | "counter";
  heading: string;
  signature: string;
  thesis: string;
  argument: string;
}) {
  const accent = tone === "futuros" ? "var(--accent)" : "var(--warn)";
  return (
    <div className="p-4">
      <div
        className="kicker mb-2"
        style={{ color: accent }}
        aria-label={heading}
      >
        {heading}
      </div>
      <p className="text-[var(--ink)] text-sm leading-snug font-medium mb-2">{thesis}</p>
      <div className="text-sm text-[var(--ink-2)] leading-relaxed">
        <MarkdownWithCitations source={argument} />
      </div>
      <div className="mt-3 pt-2 border-t border-[var(--hairline)] text-[10px] font-mono text-[var(--ink-3)] uppercase tracking-wider">
        {signature}
      </div>
    </div>
  );
}
