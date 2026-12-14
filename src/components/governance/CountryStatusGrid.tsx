/**
 * Estado actual por país de la disposición a firmar la Alianza Futuros.
 * Renderiza grid con codificación de postura estructural + persona champion
 * + ventana de decisión + link al persona file.
 */

import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";
import type { CountryStatusBundle, StructuralPosture } from "./types";

const POSTURE_COLOR: Record<StructuralPosture, string> = {
  champion: "var(--accent)",
  "lean-yes": "var(--accent)",
  neutral: "var(--ink-3)",
  "lean-no": "var(--warn)",
  blocker: "var(--bad)",
  transition: "var(--ink-3)",
};

const POSTURE_OPACITY: Record<StructuralPosture, number> = {
  champion: 1.0,
  "lean-yes": 0.55,
  neutral: 0.35,
  "lean-no": 0.55,
  blocker: 0.85,
  transition: 0.25,
};

const POSTURE_ORDER: StructuralPosture[] = [
  "champion",
  "lean-yes",
  "neutral",
  "lean-no",
  "blocker",
  "transition",
];

const POSTURE_LABEL: Record<StructuralPosture, string> = {
  champion: "champion",
  "lean-yes": "lean-yes",
  neutral: "neutral",
  "lean-no": "lean-no",
  blocker: "blocker",
  transition: "transition",
};

interface CountryStatusGridProps {
  className?: string;
}

export function CountryStatusGrid({ className = "" }: CountryStatusGridProps) {
  const t = useT();
  const [bundle, setBundle] = useState<CountryStatusBundle | null>(null);

  useEffect(() => {
    void fetch("/data/governance/country-status.json")
      .then((r) => r.json())
      .then(setBundle)
      .catch(() => setBundle(null));
  }, []);

  if (!bundle) {
    return (
      <div
        className={`bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 ${className}`}
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-CountryStatusGrid.loading")}
        </p>
      </div>
    );
  }

  // Group by posture
  const groups = POSTURE_ORDER.map((p) => ({
    posture: p,
    countries: bundle.countries.filter((c) => c.structural_posture === p),
  })).filter((g) => g.countries.length > 0);

  const target = bundle.summary.founding_round_target_2027Q1;
  const likely = bundle.summary.founding_round_likely_signers;
  const stretch = bundle.summary.founding_round_stretch;

  return (
    <section
      className={`bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 ${className}`}
    >
      <header className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--accent)]">
          {t("components-governance-CountryStatusGrid.header_status", { target })}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
          {t("components-governance-CountryStatusGrid.header_countries", {
            count: bundle.countries.length,
          })}
        </span>
      </header>

      <h3 className="text-[20px] leading-tight text-[var(--ink)] mb-2">
        {t("components-governance-CountryStatusGrid.heading")}
      </h3>
      <p className="text-[13px] leading-6 text-[var(--ink-2)] mb-5 max-w-3xl">
        {t("components-governance-CountryStatusGrid.intro_posture")}{" "}
        <strong className="text-[var(--ink)]">{likely.join(" · ")}</strong>.{" "}
        {t("components-governance-CountryStatusGrid.stretch_label")}{" "}
        <span className="text-[var(--ink-2)]">{stretch.join(" · ")}</span>.
      </p>

      {groups.map((g) => (
        <div key={g.posture} className="mb-6 last:mb-0">
          <header className="flex items-center gap-3 mb-2">
            <span
              className="inline-block w-3 h-3"
              style={{
                background: POSTURE_COLOR[g.posture],
                opacity: POSTURE_OPACITY[g.posture],
              }}
            />
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--ink-2)]">
              {POSTURE_LABEL[g.posture]} · {g.countries.length}
            </span>
          </header>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {g.countries.map((c) => (
              <article
                key={c.iso3}
                className="bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/60 transition-colors"
              >
                <header className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
                      {c.iso3}
                    </span>
                    <strong className="text-[13px] text-[var(--ink)]">{c.country}</strong>
                  </div>
                  <span
                    className="inline-block w-2 h-2"
                    style={{
                      background: POSTURE_COLOR[c.structural_posture],
                      opacity: POSTURE_OPACITY[c.structural_posture],
                    }}
                    aria-label={c.structural_posture}
                  />
                </header>
                <Link
                  to="/personas/$id"
                  params={{ id: c.persona_id }}
                  className="block text-[12px] text-[var(--ink-2)] hover:text-[var(--accent)] mb-1"
                >
                  {c.champion_name}
                </Link>
                <p className="text-[11px] leading-5 text-[var(--ink-3)] mb-2">{c.champion_title}</p>
                <p className="text-[12px] leading-5 text-[var(--ink-2)] mb-2">{c.rationale}</p>
                <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent)]">
                  {t("components-governance-CountryStatusGrid.ventana_label")}{" "}
                  <span className="text-[var(--ink-2)] font-sans normal-case">{c.ventana_decision}</span>
                </div>
              </article>
            ))}
          </div>
        </div>
      ))}

      {/* Multilateral anchors */}
      {bundle.multilateral_anchors.length > 0 && (
        <div className="mt-8 pt-6 border-t border-[var(--hairline)]">
          <header className="flex items-center gap-3 mb-3">
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--accent)]">
              {t("components-governance-CountryStatusGrid.multilateral_header")}
            </span>
          </header>
          <div className="grid sm:grid-cols-2 gap-2">
            {bundle.multilateral_anchors.map((m) => (
              <article
                key={m.id}
                className="bg-[var(--bg)] border border-[var(--hairline)] rounded-[2px] p-3"
              >
                <header className="flex items-center justify-between mb-1">
                  <Link
                    to="/personas/$id"
                    params={{ id: m.id }}
                    className="text-[13px] text-[var(--ink)] hover:text-[var(--accent)]"
                  >
                    {m.name}
                  </Link>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                    {m.structural_posture}
                  </span>
                </header>
                <p className="text-[11px] text-[var(--ink-3)] mb-1">{m.title}</p>
                <p className="text-[12px] text-[var(--accent)] font-mono mb-1">{m.role}</p>
                <p className="text-[12px] leading-5 text-[var(--ink-2)]">{m.rationale}</p>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
