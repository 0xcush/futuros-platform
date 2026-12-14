import { useEffect, useMemo, useState } from "react";
import { countryByIso } from "@/data/geographies";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName, pickLocalized } from "@/lib/localize-geo";
import { Traced } from "../Traced";

interface PulseMover {
  iso: string;
  name_es: string;
  delta_pct: number;
  citation_id?: string;
}

interface PulsePosition {
  iso: string;
  name_es: string;
  rank: number;
  total: number;
  value: number;
  delta_pct: number | null;
  citation_id?: string;
}

interface PulseBrief {
  parameter: string;
  label_es: string;
  label_en?: string;
  label_pt?: string;
  iso_date: string;
  regional_unit?: string;
  good_direction?: "up" | "down" | "neutral";
  leader?: { iso: string; name_es: string; value: number; citation_id?: string };
  laggard?: { iso: string; name_es: string; value: number; citation_id?: string };
  movers?: PulseMover[];
  positions?: PulsePosition[];
}

const PARAM_SLUGS = [
  "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
  "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion", "gobernanza-democratica",
];

interface NovedadItem {
  parameter: string;
  label: string;
  date: string;
  kind: "leader" | "laggard" | "mover" | "position";
  value: number;
  unit?: string;
  citationId?: string;
  deltaPct?: number;
  rank?: number;
  total?: number;
  goodDirection?: "up" | "down" | "neutral";
}

/**
 * NovedadesBlock — country-filtered pulse stream.
 *
 * Reads /data/pulse/brief/{param}.json (one per parameter), then surfaces
 * items where the focused country appears as leader, laggard, or top mover.
 * Falls back to a "sin novedades" placeholder when nothing matches.
 */
export function NovedadesBlock({ iso }: { iso: string }) {
  const t = useT();
  const { lang } = useLang();
  const country = countryByIso(iso);
  const [items, setItems] = useState<NovedadItem[]>([]);
  const [briefDate, setBriefDate] = useState<string | null>(null); // newest brief iso_date → honest as-of in the empty state
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      const briefs = await Promise.all(
        PARAM_SLUGS.map((slug) =>
          fetch(`/data/pulse/brief/${slug}.json`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ),
      );
      if (cancelled) return;
      const dates = briefs.filter((b): b is PulseBrief => !!b?.iso_date).map((b) => b.iso_date).sort();
      setBriefDate(dates.length ? dates[dates.length - 1] : null);
      const out: NovedadItem[] = [];
      briefs.forEach((b: PulseBrief | null) => {
        if (!b) return;
        // Briefs carry label_es/_en/_pt; pickLocalized keys off a bare base, so remap.
        const label = pickLocalized({ label: b.label_es, label_en: b.label_en, label_pt: b.label_pt }, "label", lang);
        // One item per parameter for this country. Priority: leader > laggard > mover > position.
        if (b.leader?.iso === iso) {
          out.push({
            parameter: b.parameter,
            label,
            date: b.iso_date,
            kind: "leader",
            value: b.leader.value,
            unit: b.regional_unit,
            citationId: b.leader.citation_id,
          });
          return;
        }
        if (b.laggard?.iso === iso) {
          out.push({
            parameter: b.parameter,
            label,
            date: b.iso_date,
            kind: "laggard",
            value: b.laggard.value,
            unit: b.regional_unit,
            citationId: b.laggard.citation_id,
          });
          return;
        }
        const mover = (b.movers ?? []).find((m) => m.iso === iso);
        if (mover) {
          out.push({
            parameter: b.parameter,
            label,
            date: b.iso_date,
            kind: "mover",
            value: mover.delta_pct,
            deltaPct: mover.delta_pct,
            citationId: mover.citation_id,
          });
          return;
        }
        const pos = b.positions?.find((p) => p.iso === iso);
        if (pos) {
          out.push({
            parameter: b.parameter,
            label,
            date: b.iso_date,
            kind: "position",
            value: pos.value,
            unit: b.regional_unit,
            citationId: pos.citation_id,
            deltaPct: pos.delta_pct ?? undefined,
            rank: pos.rank,
            total: pos.total,
            goodDirection: b.good_direction,
          });
        }
      });
      // Surface special status first (leader/laggard/mover), then ranked positions
      // ordered by absolute delta-vs-3yr-mean so the freshest moves bubble up.
      const priority: Record<NovedadItem["kind"], number> = { leader: 0, laggard: 1, mover: 2, position: 3 };
      out.sort((a, b) => {
        const p = priority[a.kind] - priority[b.kind];
        if (p !== 0) return p;
        const da = Math.abs(a.deltaPct ?? 0);
        const db = Math.abs(b.deltaPct ?? 0);
        return db - da;
      });
      setItems(out.slice(0, 6));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [iso, lang]);

  const empty = useMemo(() => !loading && items.length === 0, [loading, items]);

  if (!country) return null;

  return (
    <div>
      {loading && (
        <div className="font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--ink-3)]">
          {t("components-blocks-NovedadesBlock.loading")}
        </div>
      )}
      {empty && (
        <div className="border border-[var(--hairline)] px-3 py-4 text-center">
          <div className="font-mono text-[10px] tracking-[0.22em] uppercase text-[var(--ink-3)]">
            {t("components-blocks-NovedadesBlock.empty_heading")}
          </div>
          <div className="text-[12px] text-[var(--ink-3)] mt-1">
            {t("components-blocks-NovedadesBlock.empty_detail", { name: countryName(iso, lang), date: briefDate ?? "—" })}
          </div>
        </div>
      )}
      {!loading && items.length > 0 && (
        <ul className="divide-y divide-[var(--hairline)]">
          {items.map((n, i) => (
            <li key={`${n.parameter}-${n.kind}-${i}`} className="py-2.5 grid grid-cols-[60px_84px_1fr] gap-3 items-baseline">
              <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
                {n.date}
              </span>
              <KindChip kind={n.kind} />
              <NovedadText item={n} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NovedadText({ item }: { item: NovedadItem }) {
  const t = useT();
  const labelLower = item.label.toLowerCase();
  if (item.kind === "leader") {
    return (
      <div className="text-[13px] text-[var(--ink-2)] leading-snug">
        <span className="text-[var(--ink)]">
          {t("components-blocks-NovedadesBlock.leader_prefix", { label: labelLower })}{" "}
          {item.citationId ? (
            <Traced cite={item.citationId} display={formatPretty(item.value, item.unit, t)} unit={item.unit} label={item.label} />
          ) : (
            formatPretty(item.value, item.unit, t)
          )}
          .
        </span>{" "}
        <span className="kicker">#{item.parameter}</span>
      </div>
    );
  }
  if (item.kind === "laggard") {
    return (
      <div className="text-[13px] text-[var(--ink-2)] leading-snug">
        <span className="text-[var(--ink)]">
          {t("components-blocks-NovedadesBlock.laggard_prefix", { label: labelLower })}{" "}
          {item.citationId ? (
            <Traced cite={item.citationId} display={formatPretty(item.value, item.unit, t)} unit={item.unit} label={item.label} />
          ) : (
            formatPretty(item.value, item.unit, t)
          )}
          {t("components-blocks-NovedadesBlock.laggard_suffix")}
        </span>{" "}
        <span className="kicker">#{item.parameter}</span>
      </div>
    );
  }
  if (item.kind === "position") {
    const rankTxt = item.rank && item.total
      ? t("components-blocks-NovedadesBlock.rank_of", { rank: item.rank, total: item.total })
      : "—";
    const hasDelta = item.deltaPct != null && Number.isFinite(item.deltaPct);
    const sign = hasDelta && item.deltaPct! >= 0 ? "+" : "";
    const pct = hasDelta ? item.deltaPct!.toFixed(1) + "%" : t("components-blocks-NovedadesBlock.no_data");
    const arrow = !hasDelta
      ? "→"
      : item.goodDirection === "down"
      ? item.deltaPct! < 0 ? "↑" : "↓"
      : item.deltaPct! > 0 ? "↑" : item.deltaPct! < 0 ? "↓" : "→";
    return (
      <div className="text-[13px] text-[var(--ink-2)] leading-snug">
        <span className="text-[var(--ink)]">
          {t("components-blocks-NovedadesBlock.position_prefix", { label: labelLower })}{" "}
          {item.citationId ? (
            <Traced cite={item.citationId} display={formatPretty(item.value, item.unit, t)} unit={item.unit} label={item.label} />
          ) : (
            formatPretty(item.value, item.unit, t)
          )}{" "}
          {t("components-blocks-NovedadesBlock.position_suffix", {
            rank: rankTxt,
            arrow,
            delta: hasDelta ? `${sign}${pct}` : pct,
          })}
        </span>{" "}
        <span className="kicker">#{item.parameter}</span>
      </div>
    );
  }
  // mover
  const pct = item.deltaPct != null ? item.deltaPct.toFixed(1) : "0";
  const sign = item.deltaPct != null && item.deltaPct >= 0 ? "+" : "";
  return (
    <div className="text-[13px] text-[var(--ink-2)] leading-snug">
      <span className="text-[var(--ink)]">
        {t("components-blocks-NovedadesBlock.mover_prefix", { label: labelLower })}{" "}
        {item.citationId ? (
          <Traced cite={item.citationId} display={`${sign}${pct}%`} label={t("components-blocks-NovedadesBlock.mover_trace_label", { label: item.label })} />
        ) : (
          `${sign}${pct}%`
        )}{" "}
        {t("components-blocks-NovedadesBlock.mover_suffix")}
      </span>{" "}
      <span className="kicker">#{item.parameter}</span>
    </div>
  );
}

function KindChip({ kind }: { kind: NovedadItem["kind"] }) {
  const t = useT();
  const label =
    kind === "leader" ? t("components-blocks-NovedadesBlock.kind_leader") :
    kind === "laggard" ? t("components-blocks-NovedadesBlock.kind_laggard") :
    kind === "mover" ? t("components-blocks-NovedadesBlock.kind_mover") :
    t("components-blocks-NovedadesBlock.kind_position");
  const color =
    kind === "leader" ? "var(--good)" :
    kind === "laggard" ? "var(--bad)" :
    kind === "mover" ? "var(--ink-2)" :
    "var(--ink-3)";
  return (
    <span
      className="font-mono text-[9px] uppercase tracking-[0.12em] border px-1.5 py-0.5 w-fit justify-self-start whitespace-nowrap text-center"
      style={{ color, borderColor: color }}
    >
      {label}
    </span>
  );
}

/**
 * Pulse briefs carry `regional_unit` as canonical Spanish — one brief is baked
 * for all three languages. Translate the word forms so an English reader gets
 * "index", not "índice". Symbolic units ("%", "/100k", "USD") are
 * language-neutral and pass through untouched.
 */
function localizeUnit(
  unit: string | undefined,
  t: (k: string, params?: Record<string, string | number>) => string,
): string | undefined {
  if (unit === "años") return t("components-blocks-NovedadesBlock.unit_years");
  if (unit === "índice") return t("components-blocks-NovedadesBlock.unit_index");
  return unit;
}

function formatPretty(
  v: number,
  unit: string | undefined,
  t: (k: string, params?: Record<string, string | number>) => string,
): string {
  if (!Number.isFinite(v)) return "—";
  if (unit === "%") return `${v.toFixed(1)}%`;
  const word = localizeUnit(unit, t);
  if (unit === "años") return `${v.toFixed(1)} ${word}`;
  if (Math.abs(v) >= 1000) return v.toFixed(0);
  return v.toFixed(1) + (word ? ` ${word}` : "");
}
