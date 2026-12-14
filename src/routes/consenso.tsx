import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";
import { useCivic } from "@/auth/useCivic";
import { TopNav } from "@/components/TopNav";
import { mergeVectors, resolveInitialVotes } from "@/lib/consenso-votes";

/**
 * /consenso — deliberation / self-positioning layer (Pol.is-inspired).
 *
 * The platform is broadcast-only; this is the first stone of a *participation*
 * layer, modelled on Audrey Tang's vTaiwan / Pol.is. A visitor votes
 * agree/disagree/pass on concrete policy propositions tied to the platform's
 * real tensions (sovereignty↔integration, state↔market), and is placed on a 2D
 * opinion map with labelled quadrants — the same agree/disagree/pass primitive
 * and 2D opinion space Pol.is uses to surface where positions cluster.
 *
 * HONEST SCOPE: the participation backend exists. Answers are civic_action rows
 * (kind=consensus, one per signed-in person, /api/civic); GET /api/consensus
 * serves the read-only anonymous baseline recorded before 2026-10 (Upstash Redis,
 * read-only). This page merges both and runs k-means over the aggregate (the
 * `group` memo below) once >=3 vectors exist, and labels the baseline on
 * screen. Nothing here fabricates other people's opinions. A shared ?v= link
 * only seeds an account that has no answers of its own.
 */

type Vote = -1 | 0 | 1; // disagree / pass / agree
type Axis = "x" | "y";

interface Statement {
  id: string;
  axis: Axis;
  dir: 1 | -1; // sign applied to an "agree" vote on this axis
}

// X axis: −1 = Soberanía/autonomía regional · +1 = Integración global
// Y axis: −1 = Estado (dirigista) · +1 = Mercado
// Each axis has 3 statements where agree → positive pole and 3 → negative pole,
// to blunt acquiescence bias. Statement text lives in routes-consenso.stmt_<id>.
const STATEMENTS: Statement[] = [
  { id: "compute-own", axis: "x", dir: -1 },
  { id: "fdi-any", axis: "x", dir: 1 },
  { id: "data-local", axis: "x", dir: -1 },
  { id: "global-fta", axis: "x", dir: 1 },
  { id: "collective-buy", axis: "x", dir: -1 },
  { id: "global-standards", axis: "x", dir: 1 },
  { id: "state-lead", axis: "y", dir: -1 },
  { id: "market-innov", axis: "y", dir: 1 },
  { id: "public-dpi", axis: "y", dir: -1 },
  { id: "deregulate", axis: "y", dir: 1 },
  { id: "ubi-floor", axis: "y", dir: -1 },
  { id: "private-deploy", axis: "y", dir: 1 },
];

/**
 * RETIRED. Anonymous participant ids no longer exist (answers belong to the
 * signed-in account). Kept only because src/routes/consenso.test.ts, outside the
 * accounts, still imports it; delete both together.
 */
export function mintParticipantId(): string {
  return `anon-${crypto.randomUUID()}`;
}

function encodeVotes(votes: Record<string, Vote>): string {
  return STATEMENTS.map((s) => {
    const v = votes[s.id];
    return v === 1 ? "a" : v === -1 ? "d" : "p";
  }).join("");
}
function decodeVotes(raw: string | null): Record<string, Vote> {
  const out: Record<string, Vote> = {};
  if (!raw || raw.length !== STATEMENTS.length) return out;
  STATEMENTS.forEach((s, i) => {
    const ch = raw[i];
    out[s.id] = ch === "a" ? 1 : ch === "d" ? -1 : 0;
  });
  return out;
}

interface Axes {
  sx: number;
  sy: number;
  hasX: boolean;
  hasY: boolean;
}

/** Project a vote map onto the two policy axes (passes don't count). */
function computeAxes(votes: Record<string, Vote>): Axes {
  let xSum = 0, xN = 0, ySum = 0, yN = 0;
  for (const s of STATEMENTS) {
    const v = votes[s.id];
    if (v !== 1 && v !== -1) continue;
    const contrib = v * s.dir;
    if (s.axis === "x") { xSum += contrib; xN++; }
    else { ySum += contrib; yN++; }
  }
  return { sx: xN ? xSum / xN : 0, sy: yN ? ySum / yN : 0, hasX: xN > 0, hasY: yN > 0 };
}

/** Lightweight 2D k-means (deterministic seeding by spread) for opinion groups. */
function kmeans2d(pts: { x: number; y: number }[], k: number): { centroid: { x: number; y: number }; idx: number[] }[] {
  if (pts.length === 0) return [];
  const K = Math.min(k, pts.length);
  // Deterministic seeds: evenly spaced by x then y order (no RNG → resume-safe).
  const sorted = pts.map((p, i) => ({ p, i })).sort((a, b) => a.p.x - b.p.x || a.p.y - b.p.y);
  let centroids = Array.from({ length: K }, (_, j) => {
    const pick = sorted[Math.floor((j + 0.5) * (sorted.length / K))]?.p ?? sorted[0].p;
    return { x: pick.x, y: pick.y };
  });
  let assign = new Array(pts.length).fill(0);
  for (let iter = 0; iter < 20; iter++) {
    let moved = false;
    pts.forEach((p, i) => {
      let best = 0, bestD = Infinity;
      centroids.forEach((c2, j) => {
        const d = (p.x - c2.x) ** 2 + (p.y - c2.y) ** 2;
        if (d < bestD) { bestD = d; best = j; }
      });
      if (assign[i] !== best) { assign[i] = best; moved = true; }
    });
    centroids = centroids.map((_, j) => {
      const members = pts.filter((_, i) => assign[i] === j);
      if (!members.length) return centroids[j];
      return {
        x: members.reduce((a, m) => a + m.x, 0) / members.length,
        y: members.reduce((a, m) => a + m.y, 0) / members.length,
      };
    });
    if (!moved && iter > 0) break;
  }
  return centroids.map((c2, j) => ({ centroid: c2, idx: pts.map((_, i) => i).filter((i) => assign[i] === j) }));
}

export function ConsensoPage() {
  const t = useT();
  const [votes, setVotes] = useState<Record<string, Vote>>({});
  const [copied, setCopied] = useState(false);
  const civic = useCivic("consensus", "consenso:latam-2035");
  const mineVector = (civic.data?.mine?.payload.votes as string | undefined) ?? null;
  const seeded = useRef(false);

  // Seed once the account's answers are known: stored answers win over ?v=.
  useEffect(() => {
    if (!civic.isLoaded || seeded.current) return;
    seeded.current = true;
    const fromUrl = new URLSearchParams(window.location.search).get("v");
    const initial = resolveInitialVotes(fromUrl, mineVector, STATEMENTS.length);
    if (initial) setVotes(decodeVotes(initial));
  }, [civic.isLoaded, mineVector]);

  // Persist to the account (debounced) + sync ?v= for sharing.
  useEffect(() => {
    const answered = Object.values(votes).some((v) => v !== undefined);
    if (!answered || !seeded.current) return;
    const enc = encodeVotes(votes);
    const u = new URL(window.location.href);
    u.searchParams.set("v", enc);
    window.history.replaceState({}, "", u);
    if (enc === mineVector) return;
    const t2 = setTimeout(() => void civic.write({ votes: enc }), 900);
    return () => clearTimeout(t2);
  }, [votes]); // eslint-disable-line react-hooks/exhaustive-deps -- debounce per answer change only

  function vote(id: string, v: Vote) {
    setVotes((prev) => ({ ...prev, [id]: prev[id] === v ? 0 : v }));
  }
  function reset() {
    setVotes({});
    if (civic.data?.mine) void civic.revoke(civic.data.mine.id);
    const u = new URL(window.location.href);
    u.searchParams.delete("v");
    window.history.replaceState({}, "", u);
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  }

  const answeredCount = STATEMENTS.filter((s) => votes[s.id] === 1 || votes[s.id] === -1).length;

  const { sx, sy, hasX, hasY } = useMemo(() => computeAxes(votes), [votes]);

  const quadrant = useMemo(() => {
    if (!hasX || !hasY) return null;
    if (sx < 0 && sy < 0) return t("routes-consenso.q_sov_state");
    if (sx >= 0 && sy < 0) return t("routes-consenso.q_int_state");
    if (sx < 0 && sy >= 0) return t("routes-consenso.q_sov_market");
    return t("routes-consenso.q_int_market");
  }, [sx, sy, hasX, hasY, t]);

  // ── live aggregation (Pol.is layer) ──
  const [agg, setAgg] = useState<{ configured: boolean; n: number; vectors: string[] } | null>(null);

  // Frozen anonymous baseline (read-only).
  useEffect(() => {
    let alive = true;
    fetch("/api/consensus")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((d) => alive && setAgg(d))
      .catch(() => alive && setAgg({ configured: false, n: 0, vectors: [] }));
    return () => {
      alive = false;
    };
  }, []);

  // Baseline (anonymous, before 2026-10) + identified answers from civic_action.
  const allVectors = useMemo(
    () => mergeVectors(agg?.vectors ?? [], civic.data?.vectors ?? [], STATEMENTS.length),
    [agg, civic.data?.vectors],
  );
  const baselineCount = agg?.vectors.length ?? 0;
  const live = !!agg?.configured || (civic.data?.vectors?.length ?? 0) > 0;

  // Group analysis over every participant vector (baseline + identified).
  const group = useMemo(() => {
    if (allVectors.length < 3) return null;
    const pts = allVectors.map((vec) => {
      const a = computeAxes(decodeVotes(vec));
      return { x: a.sx, y: a.sy, vec };
    });
    const clusters = kmeans2d(pts.map((p) => ({ x: p.x, y: p.y })), 3).filter((cl) => cl.idx.length > 0);

    // Per-statement agreement, and cross-group bridging score.
    const stmtRows = STATEMENTS.map((s, si) => {
      const decoded = allVectors.map((v) => v[si]); // 'a'|'d'|'p'
      const nonPass = decoded.filter((ch) => ch !== "p").length;
      const agree = decoded.filter((ch) => ch === "a").length;
      const agreePct = nonPass ? Math.round((agree / nonPass) * 100) : 0;
      // bridging = lowest agreement across groups is still strong, OR all groups
      // lean the same way. Use the spread of per-group agree-rate: small spread
      // + strong overall = consensus; large spread = divisive.
      const perGroup = clusters.map((cl) => {
        const chs = cl.idx.map((i) => allVectors[i][si]);
        const np = chs.filter((ch) => ch !== "p").length;
        const ag = chs.filter((ch) => ch === "a").length;
        return np ? ag / np : 0.5;
      });
      const spread = Math.max(...perGroup) - Math.min(...perGroup);
      const extremity = Math.abs(agreePct - 50); // how decided overall
      return { s, agreePct, nonPass, spread, extremity };
    }).filter((r) => r.nonPass >= 2);

    const consensus = [...stmtRows]
      .filter((r) => r.spread <= 0.34 && r.extremity >= 15)
      .sort((a, b) => b.extremity - a.extremity || a.spread - b.spread)
      .slice(0, 3);
    const divisive = [...stmtRows]
      .sort((a, b) => b.spread - a.spread)
      .slice(0, 3);

    return { pts, clusters, consensus, divisive };
  }, [allVectors]);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <TopNav crumb={t("routes-consenso.crumb")} />
      <main className="max-w-[1080px] mx-auto px-6 py-10 pb-24 w-full">
        <header className="max-w-3xl">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-4">{t("routes-consenso.title")}</h1>
          <p className="text-[15px] text-[var(--ink-2)] leading-relaxed">{t("routes-consenso.lede")}</p>
        </header>

        <div className="grid lg:grid-cols-[1fr_minmax(320px,420px)] gap-10 mt-10 items-start">
          {/* Statements */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <span className="kicker text-[var(--ink-3)]">
                {answeredCount} / {STATEMENTS.length} {t("routes-consenso.progress")}
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={reset}
                  className="font-mono text-[10px] tracking-[0.1em] uppercase text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
                >
                  {t("routes-consenso.reset")}
                </button>
                <button
                  type="button"
                  onClick={share}
                  className="font-mono text-[10px] tracking-[0.1em] uppercase text-[var(--accent)] hover:text-[var(--ink)] transition-colors"
                >
                  {copied ? t("routes-consenso.shared") : t("routes-consenso.share")}
                </button>
              </div>
            </div>

            <ol className="flex flex-col gap-4">
              {STATEMENTS.map((s, i) => {
                const v = votes[s.id] ?? 0;
                return (
                  <li key={s.id} className="border-b border-[var(--hairline)] pb-4">
                    <p className="text-[14px] text-[var(--ink)] leading-snug mb-2.5">
                      <span className="font-mono text-[var(--ink-3)] text-[12px] mr-2">{i + 1}.</span>
                      {t(`routes-consenso.stmt_${s.id}`)}
                    </p>
                    <div className="flex gap-1.5">
                      {([
                        [1, t("routes-consenso.agree"), "var(--accent)"],
                        [-1, t("routes-consenso.disagree"), "#b3251f"],
                        [0, t("routes-consenso.pass"), "var(--ink-3)"],
                      ] as [Vote, string, string][]).map(([val, label, color]) => {
                        const on = v === val;
                        return (
                          <button
                            key={label}
                            type="button"
                            onClick={() => vote(s.id, val)}
                            aria-pressed={on}
                            className="font-mono text-[11px] tracking-[0.04em] px-3 py-1.5 rounded-[2px] border transition-colors"
                            style={
                              on
                                ? { borderColor: color, color, background: "var(--paper-2)" }
                                : undefined
                            }
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Opinion map */}
          <div className="lg:sticky lg:top-16">
            <div className="kicker text-[var(--ink-3)] mb-3">{t("routes-consenso.your_position")}</div>
            <OpinionMap
              sx={sx}
              sy={sy}
              show={hasX && hasY}
              participants={group?.pts}
              centroids={group?.clusters.map((cl) => cl.centroid)}
            />
            {quadrant ? (
              <div className="mt-4 text-center">
                <div className="text-[15px] text-[var(--accent)]">{quadrant}</div>
              </div>
            ) : (
              <p className="text-[12px] text-[var(--ink-3)] mt-4 text-center">{t("routes-consenso.incomplete")}</p>
            )}

            {/* per-axis bars */}
            {(hasX || hasY) && (
              <div className="mt-6 flex flex-col gap-3">
                <AxisBar label_neg={t("routes-consenso.axis_x_neg")} label_pos={t("routes-consenso.axis_x_pos")} value={sx} active={hasX} />
                <AxisBar label_neg={t("routes-consenso.axis_y_neg")} label_pos={t("routes-consenso.axis_y_pos")} value={sy} active={hasY} />
              </div>
            )}
          </div>
        </div>

        {/* Group consensus (live aggregation) */}
        {live ? (
          <section className="mt-14 border-t border-[var(--hairline)] pt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-3 mb-2">
              <h2 className="text-lg font-medium tracking-tight">{t("routes-consenso.group_title")}</h2>
              <span className="kicker text-[var(--ink-3)]">
                {allVectors.length} {t("routes-consenso.participants")}
              </span>
            </div>
            {baselineCount > 0 && (
              <p className="kicker text-[var(--ink-3)] mb-3">{t("routes-consenso.baseline_note", { count: baselineCount })}</p>
            )}
            {group ? (
              <>
                <p className="text-xs text-[var(--ink-3)] max-w-2xl mb-5 leading-relaxed">{t("routes-consenso.group_intro")}</p>
                <div className="grid md:grid-cols-2 gap-x-10 gap-y-6">
                  <div>
                    <div className="kicker text-[var(--accent)] mb-2">{t("routes-consenso.consensus_stmts")}</div>
                    {group.consensus.length ? (
                      <ul className="flex flex-col gap-2">
                        {group.consensus.map((r) => (
                          <StmtAgree key={r.s.id} text={t(`routes-consenso.stmt_${r.s.id}`)} pct={r.agreePct} good />
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[12px] text-[var(--ink-3)]">—</p>
                    )}
                  </div>
                  <div>
                    <div className="kicker text-[var(--ink-2)] mb-2">{t("routes-consenso.divisive_stmts")}</div>
                    <ul className="flex flex-col gap-2">
                      {group.divisive.map((r) => (
                        <StmtAgree key={r.s.id} text={t(`routes-consenso.stmt_${r.s.id}`)} pct={r.agreePct} good={false} />
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="mt-5 flex items-center gap-4 text-[11px] text-[var(--ink-3)]">
                  <span className="kicker">{t("routes-consenso.groups_label")}:</span>
                  {group.clusters.map((cl, i) => (
                    <span key={i} className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full" style={{ background: GROUP_COLORS[i % GROUP_COLORS.length] }} />
                      {cl.idx.length}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[12px] text-[var(--ink-3)]">{t("routes-consenso.need_more")}</p>
            )}
          </section>
        ) : null}

        {/* Method + honest note */}
        <footer className="mt-14 border-t border-[var(--hairline)] pt-6 max-w-3xl">
          <p className="text-[11px] text-[var(--ink-3)] leading-relaxed">{t("routes-consenso.method")}</p>
          <div className="mt-4 border-l-2 border-[var(--accent)] pl-3">
            <div className="kicker text-[var(--ink-2)] mb-1">
              {live ? t("routes-consenso.live_title") : t("routes-consenso.upgrade_title")}
            </div>
            <p className="text-[11px] text-[var(--ink-3)] leading-relaxed">
              {live ? t("routes-consenso.live_note") : t("routes-consenso.upgrade")}
            </p>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 mt-4">
            <Link to="/prioridades" className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--accent)] hover:text-[var(--ink)] transition-colors">
              {t("routes-consenso.see_prioridades")} →
            </Link>
            <Link to="/dependencia" className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors">
              {t("routes-consenso.see_dependencia")} →
            </Link>
          </div>
        </footer>
      </main>
    </div>
  );
}

const GROUP_COLORS = ["#3471ba", "#eda100", "#e34948"];

function OpinionMap({
  sx,
  sy,
  show,
  participants,
  centroids,
}: {
  sx: number;
  sy: number;
  show: boolean;
  participants?: { x: number; y: number }[];
  centroids?: { x: number; y: number }[];
}) {
  const t = useT();
  const S = 320, P = 26;
  const px = (v: number) => P + ((v + 1) / 2) * (S - 2 * P);
  const py = (v: number) => P + (1 - (v + 1) / 2) * (S - 2 * P); // +y pole at top
  const cx = px(sx);
  const cy = py(sy);
  return (
    <svg viewBox={`0 0 ${S} ${S}`} className="block w-full border border-[var(--hairline)] rounded-[2px]" role="img">
      <line x1={S / 2} y1={P} x2={S / 2} y2={S - P} stroke="var(--hairline)" strokeWidth={0.75} />
      <line x1={P} y1={S / 2} x2={S - P} y2={S / 2} stroke="var(--hairline)" strokeWidth={0.75} />
      <text x={S / 2} y={P - 10} textAnchor="middle" className="fill-[var(--ink-3)]" fontSize={10}>{t("routes-consenso.axis_y_pos")}</text>
      <text x={S / 2} y={S - P + 16} textAnchor="middle" className="fill-[var(--ink-3)]" fontSize={10}>{t("routes-consenso.axis_y_neg")}</text>
      <text x={P - 14} y={S / 2 + 3} textAnchor="middle" className="fill-[var(--ink-3)]" fontSize={10} transform={`rotate(-90 ${P - 14} ${S / 2})`}>{t("routes-consenso.axis_x_neg")}</text>
      <text x={S - P + 14} y={S / 2 + 3} textAnchor="middle" className="fill-[var(--ink-3)]" fontSize={10} transform={`rotate(90 ${S - P + 14} ${S / 2})`}>{t("routes-consenso.axis_x_pos")}</text>
      {/* other participants (faint) */}
      {participants?.map((p, i) => (
        <circle key={i} cx={px(p.x)} cy={py(p.y)} r={3} fill="var(--ink-2)" fillOpacity={0.28} />
      ))}
      {/* cluster centroids */}
      {centroids?.map((g, i) => (
        <circle key={i} cx={px(g.x)} cy={py(g.y)} r={6} fill="none" stroke={GROUP_COLORS[i % GROUP_COLORS.length]} strokeWidth={1.5} />
      ))}
      {show ? (
        <>
          <circle cx={cx} cy={cy} r={7} fill="var(--accent)" />
          <circle cx={cx} cy={cy} r={13} fill="none" stroke="var(--accent)" strokeWidth={1} strokeOpacity={0.4} />
        </>
      ) : (
        <circle cx={S / 2} cy={S / 2} r={3} fill="var(--ink-3)" />
      )}
    </svg>
  );
}

function StmtAgree({ text, pct, good }: { text: string; pct: number; good: boolean }) {
  const t = useT();
  return (
    <li className="text-[12px]">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[var(--ink-2)] leading-snug">{text}</span>
        <span className="font-mono tabular-nums shrink-0" style={{ color: good ? "var(--accent)" : "var(--ink-3)" }}>
          {pct}% {t("routes-consenso.agree_short")}
        </span>
      </div>
    </li>
  );
}

function AxisBar({ label_neg, label_pos, value, active }: { label_neg: string; label_pos: string; value: number; active: boolean }) {
  const pct = ((value + 1) / 2) * 100;
  return (
    <div>
      <div className="flex justify-between text-[10px] text-[var(--ink-3)] mb-1">
        <span>{label_neg}</span>
        <span>{label_pos}</span>
      </div>
      <div className="relative h-1.5 rounded-full bg-[var(--hairline)]">
        <span className="absolute top-1/2 -translate-y-1/2 left-1/2 w-px h-2.5 bg-[var(--ink-3)]" />
        {active && (
          <span
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-[var(--accent)]"
            style={{ left: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
}
