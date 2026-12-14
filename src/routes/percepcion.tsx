import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { TopNav } from "@/components/TopNav";
import { COUNTRIES } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { getComposite, getCompositeDelta5y, getPillar } from "@/lib/scores-data";
import { countryName, paramName } from "@/lib/localize-geo";

/**
 * /percepcion — the misperception pre-test (Gapminder mechanic).
 *
 * Gapminder's finding: experts and decision-makers are the *most* confidently
 * wrong about basic development facts. This page tests the visitor against the
 * cited Futuros index BEFORE they browse it, then reveals the real numbers —
 * the gap is the hook. Every question and answer is generated deterministically
 * from the in-memory scores.json cache (loaded at bootstrap), so there is no
 * fabricated data and the quiz is reproducible. Purely additive: no data files,
 * no API, no changes to existing pages.
 */

type Lang = "es" | "en" | "pt";

interface Option {
  key: string;
  label: string;
}
interface Question {
  id: string;
  prompt: string;
  options: Option[];
  correct: string;
  reveal: string;
}

type T = (k: string, params?: Record<string, string | number>) => string;

function buildQuestions(lang: Lang, t: T): Question[] {
  // Real composite per country, dropping any without data.
  const rows = COUNTRIES.map((g) => ({
    iso3: g.iso3,
    pop: g.population,
    composite: getComposite(g.iso3),
    delta: getCompositeDelta5y(g.iso3),
  })).filter((r) => r.composite > 0);

  const byScore = [...rows].sort((a, b) => b.composite - a.composite);
  const byDelta = [...rows].sort((a, b) => b.delta - a.delta);
  const byPop = [...rows].sort((a, b) => b.pop - a.pop);
  const cn = (iso3: string) => countryName(iso3, lang);
  // Stable, answer-neutral option order: alphabetical by localized name.
  const alpha = (opts: Option[]) => [...opts].sort((x, y) => x.label.localeCompare(y.label));

  const questions: Question[] = [];

  // Q1 — composite leader
  {
    const leader = byScore[0];
    const distractors = [byScore[3], byScore[6], byScore[10]].filter(Boolean);
    const picks = [leader, ...distractors];
    questions.push({
      id: "leader",
      prompt: t("routes-percepcion.q_leader"),
      options: alpha(picks.map((r) => ({ key: r.iso3, label: cn(r.iso3) }))),
      correct: leader.iso3,
      reveal:
        `${cn(byScore[0].iso3)} ${byScore[0].composite} · ` +
        `${cn(byScore[1].iso3)} ${byScore[1].composite} · ` +
        `${cn(byScore[2].iso3)} ${byScore[2].composite}`,
    });
  }

  // Q2 — biggest 5-year improver
  {
    const top = byDelta[0];
    const distractors = [byDelta[3], byDelta[6], byDelta[byDelta.length - 1]].filter(Boolean);
    const picks = [top, ...distractors];
    const sign = (d: number) => (d > 0 ? `+${d}` : `${d}`);
    questions.push({
      id: "improver",
      prompt: t("routes-percepcion.q_improver"),
      options: alpha(picks.map((r) => ({ key: r.iso3, label: cn(r.iso3) }))),
      correct: top.iso3,
      reveal: t("routes-percepcion.reveal_improver", { name: cn(top.iso3), delta: sign(top.delta) }),
    });
  }

  // Q3 — strongest pillar for the largest country with data
  {
    const country = byPop[0];
    const pillars = PARAMETERS.map((p) => ({
      slug: p.slug,
      v: getPillar(country.iso3, p.slug)?.latest ?? 0,
    })).sort((a, b) => b.v - a.v);
    const strong = pillars[0];
    // options: strongest + 2 mid + weakest (instructive spread)
    const picks = [pillars[0], pillars[3], pillars[6], pillars[pillars.length - 1]].filter(Boolean);
    questions.push({
      id: "pillar",
      prompt: t("routes-percepcion.q_pillar_strong", { country: cn(country.iso3) }),
      options: alpha(
        picks.map((p) => ({ key: p.slug, label: paramName(p.slug, lang) })),
      ),
      correct: strong.slug,
      reveal: `${paramName(strong.slug, lang)} ${strong.v}/100 · ${cn(country.iso3)}`,
    });
  }

  // Q4 — head-to-head: largest country vs the actual leader (if different)
  {
    const big = byPop[0];
    const leader = byScore[0];
    const b = big.iso3 === leader.iso3 ? byScore[1] : leader;
    const a = big;
    const winner = a.composite >= b.composite ? a : b;
    questions.push({
      id: "higher",
      prompt: t("routes-percepcion.q_higher", { a: cn(a.iso3), b: cn(b.iso3) }),
      options: [
        { key: a.iso3, label: cn(a.iso3) },
        { key: b.iso3, label: cn(b.iso3) },
      ],
      correct: winner.iso3,
      reveal: `${cn(a.iso3)} ${a.composite} · ${cn(b.iso3)} ${b.composite}`,
    });
  }

  // Q5 — how many score above 60
  {
    const count = rows.filter((r) => r.composite >= 60).length;
    const buckets: [string, number, number][] = [
      ["0–6", 0, 6],
      ["7–12", 7, 12],
      ["13–18", 13, 18],
      ["19–25", 19, 25],
    ];
    const correctBucket = buckets.find(([, lo, hi]) => count >= lo && count <= hi) ?? buckets[0];
    questions.push({
      id: "above60",
      prompt: t("routes-percepcion.q_above_count"),
      options: buckets.map(([label]) => ({ key: label, label })),
      correct: correctBucket[0],
      reveal: t("routes-percepcion.reveal_above60", { count }),
    });
  }

  return questions;
}

type Phase = "intro" | "playing" | "done";

export function PercepcionPage() {
  const { lang } = useLang() as { lang: Lang };
  const t = useT();
  const questions = useMemo(() => buildQuestions(lang, t), [lang, t]);

  const [phase, setPhase] = useState<Phase>("intro");
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);

  const total = questions.length;
  const q = questions[step];
  const revealed = picked !== null;
  const isCorrect = revealed && picked === q.correct;

  function choose(key: string) {
    if (revealed) return;
    setPicked(key);
    if (key === q.correct) setScore((s) => s + 1);
  }
  function advance() {
    if (step + 1 >= total) {
      setPhase("done");
    } else {
      setStep((s) => s + 1);
      setPicked(null);
    }
  }
  function restart() {
    setPhase("intro");
    setStep(0);
    setPicked(null);
    setScore(0);
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <TopNav crumb={t("routes-percepcion.crumb")} />
      <main className="max-w-[720px] mx-auto px-6 py-10 pb-24 w-full">
        {phase === "intro" && (
          <section className="max-w-2xl">
            <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-4">{t("routes-percepcion.title")}</h1>
            <p className="text-[15px] text-[var(--ink-2)] leading-relaxed">{t("routes-percepcion.lede")}</p>
            <button
              type="button"
              onClick={() => setPhase("playing")}
              className="mt-8 font-mono text-[12px] tracking-[0.12em] uppercase px-5 py-2.5 rounded-[2px] border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors"
            >
              {t("routes-percepcion.start")} →
            </button>
          </section>
        )}

        {phase === "playing" && q && (
          <section>
            {/* progress */}
            <div className="flex items-center justify-between mb-6">
              <span className="kicker text-[var(--ink-3)]">
                {t("routes-percepcion.question")} {step + 1} {t("routes-percepcion.of")} {total}
              </span>
              <div className="flex gap-1.5" aria-hidden>
                {questions.map((_, i) => (
                  <span
                    key={i}
                    className={`w-2 h-2 rounded-full ${
                      i < step ? "bg-[var(--accent)]" : i === step ? "bg-[var(--ink-2)]" : "bg-[var(--hairline)]"
                    }`}
                  />
                ))}
              </div>
            </div>

            <h2 className="text-xl md:text-2xl font-medium tracking-tight mb-6 leading-snug">{q.prompt}</h2>

            <div className="flex flex-col gap-2.5">
              {q.options.map((o) => {
                const correctOpt = revealed && o.key === q.correct;
                const wrongPick = revealed && o.key === picked && picked !== q.correct;
                return (
                  <button
                    key={o.key}
                    type="button"
                    onClick={() => choose(o.key)}
                    disabled={revealed}
                    aria-pressed={picked === o.key}
                    className={`text-left px-4 py-3 rounded-[2px] border transition-colors text-[15px] flex items-center justify-between gap-3 ${
                      correctOpt
                        ? "border-[var(--accent)] bg-[var(--paper-2)] text-[var(--ink)]"
                        : wrongPick
                          ? "border-[var(--bad)] text-[var(--ink)]"
                          : revealed
                            ? "border-[var(--hairline)] text-[var(--ink-3)]"
                            : "border-[var(--hairline)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--paper-2)]"
                    }`}
                  >
                    <span>{o.label}</span>
                    {correctOpt && <span className="font-mono text-[var(--accent)] text-[13px]">✓</span>}
                    {wrongPick && <span className="font-mono text-[13px]" style={{ color: "#b3251f" }}>✕</span>}
                  </button>
                );
              })}
            </div>

            {revealed && (
              <div className="mt-6 border-l-2 pl-4" style={{ borderColor: isCorrect ? "var(--accent)" : "#b3251f" }}>
                <div
                  className="kicker mb-1"
                  style={{ color: isCorrect ? "var(--accent)" : "#b3251f" }}
                >
                  {isCorrect ? t("routes-percepcion.correct") : t("routes-percepcion.incorrect")}
                </div>
                <p className="font-mono text-[13px] text-[var(--ink-2)]">{q.reveal}</p>
                <button
                  type="button"
                  onClick={advance}
                  className="mt-5 font-mono text-[12px] tracking-[0.12em] uppercase px-5 py-2.5 rounded-[2px] border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors"
                >
                  {step + 1 >= total ? t("routes-percepcion.seeResults") : t("routes-percepcion.next")} →
                </button>
              </div>
            )}
          </section>
        )}

        {phase === "done" && (
          <section className="max-w-2xl">
            <div className="kicker text-[var(--ink-3)] mb-2">{t("routes-percepcion.yourScore")}</div>
            <div className="text-5xl font-medium tracking-tight mb-4">
              {score}
              <span className="text-[var(--ink-3)] text-3xl"> / {total}</span>
            </div>
            <p className="text-[15px] text-[var(--ink-2)] leading-relaxed">
              {score <= 1 ? t("routes-percepcion.belowChance") : score >= 4 ? t("routes-percepcion.beatChance") : t("routes-percepcion.chance")}
            </p>
            <div className="flex flex-wrap gap-2.5 mt-8">
              <Link
                to="/atlas"
                className="font-mono text-[12px] tracking-[0.12em] uppercase px-5 py-2.5 rounded-[2px] border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors"
              >
                {t("routes-percepcion.toAtlas")} →
              </Link>
              <Link
                to="/prioridades"
                className="font-mono text-[12px] tracking-[0.12em] uppercase px-5 py-2.5 rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)] transition-colors"
              >
                {t("routes-percepcion.toPrioridades")} →
              </Link>
              <button
                type="button"
                onClick={restart}
                className="font-mono text-[12px] tracking-[0.12em] uppercase px-5 py-2.5 rounded-[2px] border border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors"
              >
                {t("routes-percepcion.retry")}
              </button>
            </div>
            <p className="text-[11px] text-[var(--ink-3)] mt-10 leading-relaxed border-t border-[var(--hairline)] pt-5">
              {t("routes-percepcion.method")}
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
