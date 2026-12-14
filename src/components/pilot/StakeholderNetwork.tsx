import { useMemo } from "react";
import { useT, useLang } from "@/i18n/I18nProvider";
import type { StakeholderNode, StakeholderEdge } from "@/types/pilot";

/**
 * Stakeholder map, rendered as role *lanes* rather than a node-link graph.
 *
 * The previous SVG laid out six 200px columns side-by-side (≈1370px wide), so
 * it overflowed the content column, truncated every label to 24 chars, and the
 * crossing edges were impossible to follow. Here each role (sponsor, funder,
 * implementer, …) is a full-width lane that wraps to the available space, every
 * actor shows its full name + rationale, and each actor's outgoing relationships
 * are spelled out as colored word-chips ("financia →", "firma ✓", "bloquea ⊘").
 * No horizontal scroll, no truncation, and the "who funds / decides / blocks"
 * question is answered in words.
 */
export function StakeholderNetwork({
  nodes,
  edges,
}: {
  nodes?: StakeholderNode[];
  edges?: StakeholderEdge[];
}) {
  const t = useT();
  const { lang } = useLang();

  const byId = useMemo(() => {
    const m: Record<string, StakeholderNode> = {};
    for (const n of nodes ?? []) m[n.id] = n;
    return m;
  }, [nodes]);

  const outgoing = useMemo(() => {
    const m: Record<string, StakeholderEdge[]> = {};
    for (const e of edges ?? []) (m[e.from] ??= []).push(e);
    return m;
  }, [edges]);

  if (!nodes || nodes.length === 0) return null;

  const BUCKET_LABEL: Record<StakeholderNode["bucket"], string> = {
    sponsor: t("pilots.stakeholder.sponsor"),
    funder: t("pilots.stakeholder.funder"),
    implementer: t("pilots.stakeholder.implementer"),
    beneficiary: t("pilots.stakeholder.beneficiary"),
    civic: t("pilots.stakeholder.civic"),
    opposition: t("pilots.stakeholder.opposition"),
  };

  const EDGE_META: Record<StakeholderEdge["kind"], { color: string; glyph: string }> = {
    funds:          { color: "var(--cite)",   glyph: "→" },
    signs_off:      { color: "var(--accent)", glyph: "✓" },
    implements:     { color: "var(--ink-2)",  glyph: "⚙" },
    accountable_to: { color: "var(--ink-2)",  glyph: "↑" },
    depends_on:     { color: "var(--ink-3)",  glyph: "⋯" },
    blocks:         { color: "var(--bad)",    glyph: "⊘" },
  };

  const grouped = LANE_ORDER.map((bucket) => ({
    bucket,
    items: nodes.filter((n) => n.bucket === bucket).sort((a, b) => a.layer - b.layer),
  })).filter((g) => g.items.length > 0);

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="mb-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
          {t("pilots.section.stakeholder_network")}
        </h3>
        <p className="text-[11px] text-[var(--ink-3)] mt-1 font-mono">
          {t("pilots.stakeholder.subtitle")}
        </p>
      </header>

      <div className="space-y-3">
        {grouped.map(({ bucket, items }) => {
          const accent = BUCKET_ACCENT[bucket];
          return (
            <div
              key={bucket}
              className="rounded-[2px] border border-[var(--hairline)] bg-[var(--bg)]"
              style={{ boxShadow: `inset 3px 0 0 0 ${accent}` }}
            >
              <div className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: accent }} aria-hidden />
                <span className="font-mono uppercase tracking-wider text-[10px]" style={{ color: accent }}>
                  {BUCKET_LABEL[bucket]}
                </span>
                <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">·&nbsp;{items.length}</span>
              </div>
              <div className="grid gap-2 px-3 pb-3 sm:grid-cols-2">
                {items.map((n) => {
                  const rationale = pickField(n, "rationale", lang);
                  const rels = outgoing[n.id] ?? [];
                  return (
                    <div key={n.id} className="border border-[var(--hairline)] rounded-[2px] p-2.5 bg-[var(--paper)]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[13px] text-[var(--ink)] leading-snug">
                          {pickLocalized(n, lang)}
                        </span>
                        <span className="font-mono text-[9px] text-[var(--ink-3)] shrink-0 mt-0.5 border border-[var(--hairline)] rounded-[2px] px-1 py-0.5">
                          L{n.layer}
                        </span>
                      </div>
                      {rationale && (
                        <p className="text-[11px] text-[var(--ink-3)] leading-snug mt-1">{rationale}</p>
                      )}
                      {rels.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {rels.map((e, i) => {
                            const meta = EDGE_META[e.kind] ?? EDGE_META.depends_on;
                            const target = byId[e.to];
                            return (
                              <span
                                key={i}
                                className="inline-flex items-center gap-1 font-mono text-[10px] px-1.5 py-0.5 rounded-[2px]"
                                style={{ color: meta.color, background: `color-mix(in srgb, ${meta.color} 12%, transparent)` }}
                                title={pickEdgeNote(e, lang) || undefined}
                              >
                                <span aria-hidden>{meta.glyph}</span>
                                <span>{t(`pilots.stakeholder.edge.${e.kind}`)}</span>
                                {target && (
                                  <span className="text-[var(--ink-3)]">
                                    {shorten(pickLocalized(target, lang))}
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <Legend t={t} edgeMeta={EDGE_META} />
    </section>
  );
}

const LANE_ORDER: StakeholderNode["bucket"][] = [
  "sponsor",
  "funder",
  "implementer",
  "civic",
  "beneficiary",
  "opposition",
];

const BUCKET_ACCENT: Record<StakeholderNode["bucket"], string> = {
  sponsor: "var(--accent)",
  funder: "var(--cite)",
  implementer: "var(--ink-2)",
  beneficiary: "var(--accent-2)",
  civic: "var(--warn)",
  opposition: "var(--bad)",
};

function pickLocalized(n: StakeholderNode, lang: string): string {
  if (lang === "en" && n.label_en) return n.label_en;
  if (lang === "pt" && n.label_pt) return n.label_pt;
  return n.label_es;
}

function pickField(
  n: StakeholderNode,
  base: "rationale",
  lang: string,
): string {
  const en = n[`${base}_en` as keyof StakeholderNode] as string | undefined;
  const pt = n[`${base}_pt` as keyof StakeholderNode] as string | undefined;
  const es = n[`${base}_es` as keyof StakeholderNode] as string | undefined;
  if (lang === "en" && en) return en;
  if (lang === "pt" && pt) return pt;
  return es ?? "";
}

/**
 * Edge tooltip note, resolved across all three languages. `note_es` was read
 * unguarded, so an `_en`/`_pt` sibling on the edge could never surface.
 */
function pickEdgeNote(e: StakeholderEdge, lang: string): string {
  const rec = e as unknown as Record<string, unknown>;
  const en = rec.note_en;
  const pt = rec.note_pt;
  if (lang === "en" && typeof en === "string" && en) return en;
  if (lang === "pt" && typeof pt === "string" && pt) return pt;
  return typeof e.note_es === "string" ? e.note_es : "";
}

/** Trim a target label to its leading clause so relationship chips stay compact. */
function shorten(s: string): string {
  const cut = s.split(/[(/–—]/)[0].trim();
  return cut.length <= 22 ? cut : cut.slice(0, 21) + "…";
}

function Legend({
  t,
  edgeMeta,
}: {
  t: (k: string) => string;
  edgeMeta: Record<StakeholderEdge["kind"], { color: string; glyph: string }>;
}) {
  const order: StakeholderEdge["kind"][] = [
    "funds",
    "signs_off",
    "implements",
    "accountable_to",
    "depends_on",
    "blocks",
  ];
  return (
    <div className="mt-4 pt-3 border-t border-[var(--hairline)] flex flex-wrap gap-x-4 gap-y-1.5 text-[10px] font-mono text-[var(--ink-3)]">
      {order.map((kind) => (
        <span key={kind} className="flex items-center gap-1.5">
          <span aria-hidden style={{ color: edgeMeta[kind].color }}>{edgeMeta[kind].glyph}</span>
          {t(`pilots.stakeholder.edge.${kind}`)}
        </span>
      ))}
    </div>
  );
}
