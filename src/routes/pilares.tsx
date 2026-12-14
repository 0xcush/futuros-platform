import React from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";

/**
 * /pilares — the platform thesis (tres pilares en landing/nav; flywheel canónico
 * sigue documentado en state/FOUR_PILLARS.md).
 *
 * Landing + nav present three: Fideicomiso · Inteligencia y frontera · Gobernanza.
 * The sovereign-inference seam (historically Pilar 2) lives under Inteligencia —
 * it is not a fourth pillar on these surfaces. The 10 sectoral ejes are content
 * taxonomy underneath.
 * Canonical source: state/FOUR_PILLARS.md.
 */

interface PillarLink {
  to: string;
  labelKey: string;
}

interface Pillar {
  num: string; // "01".."04"
  nameKey: string; // ES canonical name
  subtitleKey: string; // EN subtitle
  thesisKey: string;
  commitmentKeys: string[]; // falsifiable claims
  links: PillarLink[]; // live surfaces
}

const PILLARS: Pillar[] = [
  {
    num: "01",
    nameKey: "pilares.p1.name",
    subtitleKey: "pilares.p1.subtitle",
    thesisKey: "pilares.p1.thesis",
    commitmentKeys: ["pilares.p1.c1", "pilares.p1.c2", "pilares.p1.c3", "pilares.p1.c4"],
    links: [
      { to: "/contribuir", labelKey: "pilares.link.contribuir" },
      { to: "/datos-abiertos", labelKey: "pilares.link.datos_abiertos" },
      { to: "/metodologia", labelKey: "pilares.link.metodologia" },
    ],
  },
  {
    num: "02",
    nameKey: "pilares.p2.name",
    subtitleKey: "pilares.p2.subtitle",
    thesisKey: "pilares.p2.thesis",
    commitmentKeys: ["pilares.p2.c1", "pilares.p2.c2", "pilares.p2.c3", "pilares.p2.c4"],
    links: [
      { to: "/sala", labelKey: "pilares.link.sala" },
      { to: "/confianza", labelKey: "pilares.link.confianza" },
      { to: "/linaje", labelKey: "pilares.link.linaje" },
    ],
  },
  {
    num: "03",
    nameKey: "pilares.p3.name",
    subtitleKey: "pilares.p3.subtitle",
    thesisKey: "pilares.p3.thesis",
    commitmentKeys: ["pilares.p3.c1", "pilares.p3.c2", "pilares.p3.c3"],
    links: [
      { to: "/gobernanza/observatorio", labelKey: "pilares.link.observatorio" },
      { to: "/gobernanza/regulacion", labelKey: "pilares.link.regulacion" },
      { to: "/gobernanza/elecciones", labelKey: "pilares.link.elecciones" },
      { to: "/sala", labelKey: "pilares.link.sala" },
    ],
  },
  {
    num: "04",
    nameKey: "pilares.p4.name",
    subtitleKey: "pilares.p4.subtitle",
    thesisKey: "pilares.p4.thesis",
    commitmentKeys: ["pilares.p4.c1", "pilares.p4.c2", "pilares.p4.c3"],
    links: [
      { to: "/mercados", labelKey: "pilares.link.mercados" },
      { to: "/explorar", labelKey: "pilares.link.explorar" },
      { to: "/economia-agi", labelKey: "pilares.link.economia_agi" },
      { to: "/soberania-computo", labelKey: "pilares.link.soberania" },
    ],
  },
];

// The four causal links of the loop, spelled out (state/FOUR_PILLARS.md § "How the
// pillars reinforce each other"). Rendered as compact cards.
const LOOP_LINKS: { arrow: string; titleKey: string; bodyKey: string }[] = [
  { arrow: "01 → 02", titleKey: "pilares.loop.l1_2.title", bodyKey: "pilares.loop.l1_2.body" },
  { arrow: "02 → 03", titleKey: "pilares.loop.l2_3.title", bodyKey: "pilares.loop.l2_3.body" },
  { arrow: "02 → 04", titleKey: "pilares.loop.l2_4.title", bodyKey: "pilares.loop.l2_4.body" },
  { arrow: "03 + 04 → 01", titleKey: "pilares.loop.l34_1.title", bodyKey: "pilares.loop.l34_1.body" },
];

export function PilaresPage() {
  const t = useT();

  return (
    <PageShell crumb={t("pilares.crumb")} width="wide">
      {/* Header */}
      <header className="mb-12 max-w-[70ch]">
        <div className="kicker text-cite mb-3">{t("pilares.kicker")}</div>
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">{t("pilares.title")}</h1>
        <p className="text-ink-mute leading-relaxed text-base md:text-lg">{t("pilares.intro")}</p>
      </header>

      {/* Flywheel diagram */}
      <section className="mb-16">
        <div className="kicker text-ink-dim mb-3">{t("pilares.flywheel_label")}</div>
        <div className="panel-soft p-5 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-stretch gap-3 md:gap-0">
            {PILLARS.map((p, i) => (
              <React.Fragment key={p.num}>
                <FlywheelNode
                  num={p.num}
                  name={t(p.nameKey)}
                  subtitle={t(p.subtitleKey)}
                />
                {i < PILLARS.length - 1 && <FlywheelArrow />}
              </React.Fragment>
            ))}
          </div>

          {/* Loop-back arrow */}
          <div className="mt-5 pt-4 border-t border-dashed border-line flex items-center gap-3">
            <span className="font-mono text-cite text-lg leading-none" aria-hidden>
              ⟲
            </span>
            <span className="hidden sm:inline-block flex-1 border-t border-dashed border-line/70" aria-hidden />
            <span className="kicker text-cite">{t("pilares.flywheel_caption")}</span>
          </div>
        </div>
        <p className="text-xs text-ink-dim leading-relaxed mt-3 max-w-[70ch]">
          {t("pilares.flywheel_hint")}
        </p>
      </section>

      {/* One section per pillar */}
      {PILLARS.map((p) => (
        <section key={p.num} className="mb-14 max-w-[80ch]">
          <header className="mb-4 flex items-baseline gap-3 border-b border-line pb-3">
            <span className="font-mono text-lg md:text-xl text-cite leading-none">{p.num}</span>
            <div>
              <h2 className="text-xl md:text-2xl font-medium text-ink tracking-tight leading-tight">
                {t(p.nameKey)}
              </h2>
              <div className="kicker text-ink-dim mt-1">{t(p.subtitleKey)}</div>
            </div>
          </header>

          <p className="text-ink-mute leading-relaxed mb-5">{t(p.thesisKey)}</p>

          <div className="kicker text-ink-dim mb-2">{t("pilares.commitments_label")}</div>
          <ul className="space-y-2 mb-6">
            {p.commitmentKeys.map((k) => (
              <li key={k} className="flex items-baseline gap-2.5 text-sm text-ink leading-relaxed">
                <span className="font-mono text-cite text-xs shrink-0 mt-0.5" aria-hidden>
                  ▸
                </span>
                <span>{t(k)}</span>
              </li>
            ))}
          </ul>

          <div className="kicker text-ink-dim mb-2">{t("pilares.surfaces_label")}</div>
          <div className="flex flex-wrap gap-2">
            {p.links.map((l) => (
              <Link
                key={`${p.num}-${l.to}`}
                to={l.to}
                className="group inline-flex items-baseline gap-2 font-mono text-[11px] px-2.5 py-1.5 border border-line text-ink-mute hover:text-cite hover:border-cite/60 transition-colors"
              >
                <span className="text-ink-dim group-hover:text-cite/70">{l.to}</span>
                <span>{t(l.labelKey)}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}

      {/* How the pillars reinforce each other */}
      <section className="mb-8 max-w-[80ch]">
        <header className="mb-5 flex items-baseline gap-3 border-b border-line pb-3">
          <span className="font-mono text-sm text-cite">∞</span>
          <h2 className="text-xl md:text-2xl font-medium text-ink tracking-tight">
            {t("pilares.loop_title")}
          </h2>
        </header>
        <p className="text-ink-mute leading-relaxed mb-6">{t("pilares.loop_intro")}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {LOOP_LINKS.map((l) => (
            <article key={l.arrow} className="panel-soft p-5 flex flex-col">
              <div className="font-mono text-sm text-cite mb-2">{l.arrow}</div>
              <h3 className="text-base font-medium text-ink mb-2 leading-snug">{t(l.titleKey)}</h3>
              <p className="text-sm text-ink-mute leading-relaxed">{t(l.bodyKey)}</p>
            </article>
          ))}
        </div>
      </section>
    </PageShell>
  );
}

function FlywheelNode({ num, name, subtitle }: { num: string; name: string; subtitle: string }) {
  return (
    <div className="flex-1 min-w-0 bg-bg border border-line p-4 flex flex-col">
      <div className="font-mono text-cite text-sm mb-2">{num}</div>
      <div className="text-sm md:text-[15px] font-medium text-ink leading-tight">{name}</div>
      <div className="kicker text-ink-dim mt-1">{subtitle}</div>
    </div>
  );
}

function FlywheelArrow() {
  return (
    <div
      className="flex items-center justify-center text-ink-dim font-mono px-1 md:px-1.5 py-1 md:py-0 shrink-0"
      aria-hidden
    >
      <span className="hidden md:inline text-lg">→</span>
      <span className="md:hidden text-base">↓</span>
    </div>
  );
}
