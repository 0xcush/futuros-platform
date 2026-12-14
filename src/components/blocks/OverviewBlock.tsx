import { useMemo } from "react";
import { Block } from "./Block";
import type { ParameterPayload } from "../../types/parameter";
import { MarkdownWithCitations } from "../citations/CitationChip";
import { Traced } from "../Traced";
import { VintageBadge } from "../VintageBadge";
import type { DatedCell } from "../../lib/vintage";
import { useT, useLang, type Lang } from "../../i18n/I18nProvider";

interface Section {
  label: string;
  body: string;
}

interface PrimaryStat {
  label: string;
  value: string;
  arrow: string;
  delta: string;
  cite?: string;
}

/** Resolves a `[[cite:ID]]` anchor to the dated record behind it, or null. */
type CiteCellResolver = (id: string | undefined) => DatedCell | null;

interface DiagnosticParsed {
  primaryStats: PrimaryStat[];
  secondary: string;
}

type Risk = "low" | "medium" | "high" | null;

export function OverviewBlock({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const { lang } = useLang();

  const md =
    (lang === "en" && payload.overview_md_en) ||
    (lang === "pt" && payload.overview_md_pt) ||
    payload.overview_md_es ||
    payload.overview_md;

  // The narrative can be older than the payload: refreshes advance indicators
  // without regenerating overview_md. Label the text with ITS vintage
  // (narrative_version, e.g. "v2.0-2026-05" → "mayo de 2026"), never with
  // generated_at.
  const vintage = narrativeVintageLabel(payload.narrative_version, lang);

  // The narrative's own figures carry no year — the diagnostic strip printed
  // Ecuador's 2014 R&D intensity flush against 2024 indicators, and the block's
  // disclaimer only warns that the text may be OLDER than the data, never that
  // an individual figure is. Resolve each stat's vintage
  // from the payload's own citation list, falling back to the year encoded in
  // the citation id for the records the payload does not carry in full.
  const citeCell: CiteCellResolver = useMemo(() => {
    const byId = new Map((payload.citations ?? []).map((c) => [c.id, c] as const));
    return (id) => (id ? { vintage_year: byId.get(id)?.year ?? null, citation_id: id } : null);
  }, [payload.citations]);

  const sections = parseSections(md);
  const diag = sections[0];
  const region = sections[1];
  const gov = sections[2];
  const outlook = sections[3];
  const diagParsed = diag ? parseDiagnostic(diag.body) : null;
  const captureRisk: Risk = gov ? findCaptureRisk(gov.body) : null;
  const structured = sections.length === 4 && diagParsed && diagParsed.primaryStats.length > 0;

  const conf = payload.confidence;
  const confColors: Record<typeof conf, { dot: string; bg: string; label: string }> = {
    high: { dot: "bg-good", bg: "bg-accent-soft text-good", label: t("block.overview.confidence_high") },
    medium: { dot: "bg-amber", bg: "bg-warn-soft text-warn", label: t("block.overview.confidence_medium") },
    low: { dot: "bg-bad", bg: "bg-bad-soft text-bad", label: t("block.overview.confidence_low") },
    quarantine: { dot: "bg-bad", bg: "bg-bad-soft text-bad", label: t("block.overview.confidence_quarantine") },
  };
  const c = confColors[conf];

  return (
    <Block
      title={t("block.overview.title")}
      right={
        <span
          className={`inline-flex items-center gap-2 text-xs font-mono px-2.5 py-1 rounded-full ${c.bg}`}
          title={`validator_score=${payload.validator_score} · falsifier=${payload.falsifier_status}`}
        >
          <span className={`w-2 h-2 rounded-full ${c.dot}`} />
          {c.label} · {/* @traced-meta validator self-score */}{(payload.validator_score * 100).toFixed(0)}%
        </span>
      }
    >
      {vintage && (
        <div
          className="mb-4 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-mute leading-none"
          title={t("components-blocks-OverviewBlock.narrative_vintage_note")}
        >
          {t("components-blocks-OverviewBlock.narrative_vintage")}:{" "}
          <span className="normal-case">{vintage}</span>
        </div>
      )}

      {structured ? (
        <div className="space-y-5">
          <DiagnosticStrip section={diag!} parsed={diagParsed!} citeCell={citeCell} />
          {region && (
            <SectionPanel label={region.label}>
              <MarkdownWithCitations source={region.body} strict />
            </SectionPanel>
          )}
          {gov && (
            <SectionPanel
              label={gov.label}
              right={captureRisk ? <RiskChip level={captureRisk} body={gov.body} /> : undefined}
            >
              <MarkdownWithCitations source={gov.body} strict />
            </SectionPanel>
          )}
          {/* OutlookCallout body is part of the same stale-able narrative */}
      {outlook && <OutlookCallout label={outlook.label} body={outlook.body} />}
        </div>
      ) : (
        <MarkdownWithCitations source={md} strict />
      )}

      <div className="mt-5 pt-3 border-t border-[var(--hairline)] flex flex-wrap gap-x-5 gap-y-1.5 text-[11px] text-ink-mute font-mono">
        <span>
          {t("page.last_updated")}: {new Date(payload.generated_at).toLocaleString(lang)}
        </span>
        {vintage && (
          <span title={t("components-blocks-OverviewBlock.narrative_vintage_note")}>
            {t("components-blocks-OverviewBlock.narrative_vintage")}: {vintage}
          </span>
        )}
        <span>geo: {payload.geography_id}</span>
        <span>level: {payload.geography_level}</span>
        <span>falsifier: {payload.falsifier_status}</span>
      </div>
    </Block>
  );
}

function DiagnosticStrip({
  section,
  parsed,
  citeCell,
}: {
  section: Section;
  parsed: DiagnosticParsed;
  citeCell: CiteCellResolver;
}) {
  return (
    <div>
      <SectionLabel>{section.label}</SectionLabel>
      <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
        {parsed.primaryStats.map((s, i) => (
          <StatTile key={i} stat={s} citeCell={citeCell} />
        ))}
      </div>
      {parsed.secondary && (
        <div className="mt-3 text-xs text-ink-mute leading-relaxed">
          <MarkdownWithCitations source={parsed.secondary} strict />
        </div>
      )}
    </div>
  );
}

function StatTile({ stat, citeCell }: { stat: PrimaryStat; citeCell: CiteCellResolver }) {
  const arrowClass =
    stat.arrow === "↑" || stat.arrow === "▲"
      ? "text-good"
      : stat.arrow === "↓" || stat.arrow === "▼"
      ? "text-bad"
      : "text-ink-dim";
  const valueNode = stat.cite ? (
    <Traced cite={stat.cite} display={<>{stat.value}</>} strict />
  ) : (
    <>{stat.value}</>
  );
  return (
    <div className="border border-[var(--hairline)] bg-[var(--paper)] px-3 py-2.5">
      <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-ink-mute leading-tight line-clamp-2">
        {stat.label}
      </div>
      <div className="mt-1.5 font-mono text-lg text-ink leading-none flex items-baseline gap-2">
        {valueNode}
        <VintageBadge cell={citeCell(stat.cite)} className="text-[10px] text-ink-dim" />
      </div>
      {(stat.arrow || stat.delta) && (
        <div className={`mt-1.5 font-mono text-[11px] leading-none ${arrowClass}`}>
          {stat.arrow && <span aria-hidden className="mr-1">{stat.arrow}</span>}
          <span>{stat.delta}</span>
        </div>
      )}
    </div>
  );
}

function SectionPanel({
  label,
  right,
  children,
}: {
  label: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="border-l-2 border-[var(--hairline)] pl-4">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <SectionLabel>{label}</SectionLabel>
        {right}
      </div>
      <div className="text-sm leading-relaxed text-ink">{children}</div>
    </div>
  );
}

function OutlookCallout({ label, body }: { label: string; body: string }) {
  return (
    <div className="border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4">
      <div className="flex items-center gap-2 mb-1.5">
        <span aria-hidden className="text-[var(--accent)] font-mono text-[11px]">→</span>
        <SectionLabel className="text-[var(--accent)]">{label}</SectionLabel>
      </div>
      <div className="text-sm leading-relaxed text-ink">
        <MarkdownWithCitations source={body} strict />
      </div>
    </div>
  );
}

function SectionLabel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`font-mono text-[10px] uppercase tracking-[0.18em] text-ink-mute leading-none ${className}`}
    >
      {children}
    </div>
  );
}

function RiskChip({ level, body }: { level: Risk; body: string }) {
  if (!level) return null;
  const cls =
    level === "high"
      ? "border-bad/50 text-bad bg-bad-soft"
      : level === "medium"
      ? "border-warn/50 text-warn bg-warn-soft"
      : "border-good/50 text-good bg-accent-soft";
  const word = extractRiskWord(body);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 border rounded-full font-mono text-[10px] uppercase tracking-[0.16em] ${cls}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      <span>{word ?? level}</span>
    </span>
  );
}

// ----- parsers -----

/**
 * "v2.0-2026-05" → localized "mayo de 2026" / "May 2026" / "maio de 2026".
 * Returns null when the version tag carries no parseable YYYY-MM suffix.
 */
function narrativeVintageLabel(version: string | undefined, lang: Lang): string | null {
  if (!version) return null;
  const m = version.match(/(\d{4})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (!y || mo < 1 || mo > 12) return null;
  try {
    return new Intl.DateTimeFormat(lang, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, mo - 1, 1)));
  } catch {
    return `${m[2]}/${m[1]}`;
  }
}

function parseSections(md: string): Section[] {
  const noTitle = md.replace(/^#\s.*\n+/m, "").trim();
  const re = /\*\*([^*\n]+?)\.\*\*\s*/g;
  const matches: { idx: number; label: string; len: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(noTitle))) {
    matches.push({ idx: m.index, label: m[1].trim(), len: m[0].length });
  }
  const sections: Section[] = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].idx + matches[i].len;
    const end = i + 1 < matches.length ? matches[i + 1].idx : noTitle.length;
    sections.push({ label: matches[i].label, body: noTitle.slice(start, end).trim() });
  }
  return sections;
}

function parseDiagnostic(body: string): DiagnosticParsed | null {
  // Split primary stat list from the secondary-indicators tail.
  // The list is "**LABEL** value arrow delta [[cite]] · **LABEL** ... · **LABEL** ...."
  // followed by ". Indicador..." or ". Indicators..." (any sentence break + capital).
  const tailMatch = body.match(
    /\.\s+(?=(?:Indicador|Indicators|Secondary|Indicadores)\b)/i,
  );
  let head: string;
  let secondary = "";
  if (tailMatch && tailMatch.index !== undefined) {
    head = body.slice(0, tailMatch.index);
    secondary = body.slice(tailMatch.index + tailMatch[0].length).trim();
  } else {
    head = body.replace(/\.$/, "");
  }
  const chunks = head.split(/\s·\s/);
  const primaryStats: PrimaryStat[] = [];
  for (const raw of chunks) {
    const parsed = parseStatChunk(raw.trim());
    if (parsed) primaryStats.push(parsed);
  }
  if (primaryStats.length === 0) return null;
  return { primaryStats, secondary };
}

function parseStatChunk(s: string): PrimaryStat | null {
  // Accept: **LABEL** VALUE_TOKENS [ARROW DELTA] [[cite:ID]]
  // Captures: 1=label, 2=value run, 3=arrow (optional), 4=delta (optional), 5=cite (optional)
  const re =
    /^\*\*([^*]+)\*\*\s+(.+?)(?:\s+([↑↓→▲▼])\s+([+\-]?[\d.,]+\s*%?))?\s*(?:\[\[cite:([^\]]+)\]\])?\s*\.?\s*$/u;
  const m = s.match(re);
  if (!m) return null;
  const value = m[2].trim();
  // sanity: value must contain at least one digit
  if (!/\d/.test(value)) return null;
  return {
    label: m[1].trim(),
    value,
    arrow: m[3] ?? "",
    delta: (m[4] ?? "").trim(),
    cite: m[5],
  };
}

function findCaptureRisk(body: string): Risk {
  // First **bold** word in the governance body is the risk level
  // (after we've stripped the section label upstream).
  const m = body.match(/\*\*([^*]+)\*\*/);
  if (!m) return null;
  const w = m[1].trim().toLowerCase();
  if (/(alto|high|elevad)/.test(w)) return "high";
  if (/(medio|médio|medium|media)/.test(w)) return "medium";
  if (/(bajo|baixo|low)/.test(w)) return "low";
  return null;
}

function extractRiskWord(body: string): string | null {
  const m = body.match(/\*\*([^*]+)\*\*/);
  return m ? m[1].trim() : null;
}
