import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { Traced } from "@/components/Traced";
import {
  useAidShipments,
  useFondoLedger,
  useHouseholds,
  useMissingPersons,
  usePromises,
  useReconstructionProjects,
  useRegisterColombiaCitations,
  useShelters,
  useSituationReports,
  latestReport,
} from "@/components/colombia/shared/useColombiaData";
import { useDonationChannels } from "@/components/colombia/verificar/useDonationChannels";
import { useTechPromises } from "@/components/colombia/reloj/useTechPromises";
import { useServicesStatus } from "@/components/colombia/servicios/useServicesStatus";
import {
  PILLARS,
  PITCH_SECTIONS,
  PRESENTER_INTERVAL_S,
  SUITE_MODULES,
  type PitchSection,
  type SuiteModule,
} from "@/components/colombia/propuesta/modules";
import { ReferentesSection } from "@/components/colombia/propuesta/ReferentesSection";
import { useLang, useT } from "@/i18n/I18nProvider";
import { numLocale } from "./movimientos";
import type { SituationFigures } from "@/types/colombia";

/**
 * /colombia/propuesta — the pitch.
 *
 * The reason the rest of this suite exists: the page we put on screen in a
 * government meeting. It is deliberately unexciting. Three cited figures for the
 * problem, one card per surface with the number it already renders, the four
 * pillars mapped onto this crisis, a two-week deployment plan, and a short list
 * of what we need from the state. Every figure on the page is pulled live from
 * the same corpus the surfaces read, so the pitch cannot drift from the product.
 *
 * `?presenter=1` turns it into a self-advancing deck for the room: one section
 * at a time, arrows and space to drive it manually, Escape to fall back to the
 * scrolling page.
 */

const CONTACT = "hola@futuros.xyz";
const CITE_OFFICIAL = "col-ungrd-balance-2026-08-12";
const CITE_ADDRESS = "col-adle-alocucion-2026-08-12";

interface PropuestaSearch {
  presenter?: string;
}

export function ColombiaPropuestaPage() {
  const t = useT();
  const { lang } = useLang();
  useRegisterColombiaCitations();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as PropuestaSearch;
  const presenter = search.presenter === "1";

  const reports = useSituationReports();
  const households = useHouseholds();
  const cases = useMissingPersons();
  const shelters = useShelters();
  const shipments = useAidShipments();
  const ledger = useFondoLedger();
  const projects = useReconstructionProjects();
  const promises = usePromises();
  const channels = useDonationChannels();
  const techPromises = useTechPromises();
  const servicesStatus = useServicesStatus();

  const report = latestReport(reports.data?.reports);
  const official = report?.provenance === "oficial_transcrito";
  const cite = official ? CITE_OFFICIAL : CITE_ADDRESS;

  const num = useCallback(
    (n: number | undefined) => (n != null && Number.isFinite(n) ? n.toLocaleString(numLocale(lang)) : "—"),
    [lang],
  );

  /** Row counts behind each module card. Demo data, labelled as such on the card. */
  const counts = useMemo(
    () => ({
      households: households.data?.households.length,
      cases: cases.data?.cases.length,
      shelters: shelters.data?.shelters.length,
      shipments: shipments.data?.shipments.length,
      ledger: ledger.data?.entries.length,
      projects: projects.data?.projects.length,
      promises: promises.data?.promises.length,
    }),
    [households.data, cases.data, shelters.data, shipments.data, ledger.data, projects.data, promises.data],
  );

  /** Row counts from the real data (cited files, not fixtures). */
  const realCounts = useMemo(
    () => ({
      channels: channels.data?.channels.length,
      tech_promises: techPromises.data?.promises.length,
      services: servicesStatus.data?.services.length,
    }),
    [channels.data, techPromises.data, servicesStatus.data],
  );

  const moduleStat = useCallback(
    (m: SuiteModule): { value: string; real: boolean } => {
      if (m.stat.kind === "figure") {
        const key = m.stat.key as keyof SituationFigures;
        return { value: num(report?.figures[key]), real: true };
      }
      if (m.stat.kind === "real_count") {
        return { value: num(realCounts[m.stat.source]), real: true };
      }
      return { value: num(counts[m.stat.source]), real: false };
    },
    [report, counts, realCounts, num],
  );

  /* ── presenter mode ─────────────────────────────────────────────────── */

  const [slide, setSlide] = useState(0);

  const exitPresenter = useCallback(() => {
    navigate({ to: "/colombia/propuesta", search: {}, replace: true });
  }, [navigate]);

  useEffect(() => {
    if (!presenter) return;
    const step = (d: number) => setSlide((s) => (s + d + PITCH_SECTIONS.length) % PITCH_SECTIONS.length);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        step(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        step(-1);
      } else if (e.key === "Escape") {
        exitPresenter();
      }
    };
    window.addEventListener("keydown", onKey);
    // Auto-advance is the point of presenter mode, but a reader who prefers
    // reduced motion gets manual control only rather than a moving page.
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timer = reduced ? null : window.setInterval(() => step(1), PRESENTER_INTERVAL_S * 1000);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (timer != null) window.clearInterval(timer);
    };
  }, [presenter, exitPresenter]);

  const visible = (s: PitchSection) => !presenter || PITCH_SECTIONS[slide] === s;

  /* ── sections ───────────────────────────────────────────────────────── */

  const problema = (
    <Section id="problema" kicker={t("colombia-h.pitch.problema.kicker")} title={t("colombia-h.pitch.problema.title")}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <BigStat
          label={t("colombia-h.fig.people_affected")}
          value={<Traced cite={cite} value={report?.figures.people_affected} display={num(report?.figures.people_affected)} year={2026} />}
          note={t("colombia-h.pitch.stat_people_note")}
        />
        <BigStat
          label={t("colombia-h.fig.missing")}
          value={<Traced cite={cite} value={report?.figures.missing} display={num(report?.figures.missing)} year={2026} />}
          note={t("colombia-h.pitch.stat_missing_note")}
        />
        <BigStat
          label={t("colombia-h.fig.homes_destroyed")}
          value={<Traced cite={cite} value={report?.figures.homes_destroyed} display={num(report?.figures.homes_destroyed)} year={2026} />}
          note={t("colombia-h.pitch.stat_homes_note")}
        />
      </div>
      <p className="text-base text-[var(--ink-2)] leading-relaxed mt-4">{t("colombia-h.pitch.problema.body")}</p>
      <p className="text-base text-[var(--ink-2)] leading-relaxed mt-3">{t("colombia-h.pitch.problema.body2")}</p>
    </Section>
  );

  const modulos = (
    <Section id="modulos" kicker={t("colombia-h.pitch.modulos.kicker")} title={t("colombia-h.pitch.modulos.title")}>
      <p className="text-base text-[var(--ink-2)] leading-relaxed mb-4">{t("colombia-h.pitch.modulos.body")}</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {SUITE_MODULES.map((m) => {
          const s = moduleStat(m);
          return (
            <Link
              key={m.id}
              to={m.route}
              className="block bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm text-[var(--ink)]">{t(`colombia-h.mod.${m.id}.name`)}</div>
                  <div className="kicker mt-0.5 text-[var(--ink-3)] truncate">{m.route}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-sm text-[var(--ink)] tabular-nums">{s.value}</div>
                  <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                    {s.real ? t("colombia-h.pitch.stat_real") : t("colombia-h.pitch.stat_demo")}
                  </div>
                </div>
              </div>
              <p className="text-xs text-[var(--ink-2)] leading-relaxed border-t border-[var(--hairline-2)] pt-2 mt-2">
                {t(`colombia-h.mod.${m.id}.pitch`)}
              </p>
            </Link>
          );
        })}
      </div>
      <p className="text-xs text-[var(--ink-3)] leading-relaxed mt-3">{t("colombia-h.pitch.modulos.note")}</p>
    </Section>
  );

  const referentes = (
    <Section
      id="referentes"
      kicker={t("colombia-h.pitch.referentes.kicker")}
      title={t("colombia-h.pitch.referentes.title")}
    >
      <ReferentesSection />
    </Section>
  );

  const pilares = (
    <Section id="pilares" kicker={t("colombia-h.pitch.pilares.kicker")} title={t("colombia-h.pitch.pilares.title")}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {PILLARS.map((p, i) => (
          <div key={p} className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3">
            <div className="kicker text-[var(--accent)]">P{i + 1}</div>
            <div className="text-sm text-[var(--ink)] mt-0.5">{t(`colombia-h.pillar.${p}.name`)}</div>
            <p className="text-xs text-[var(--ink-2)] leading-relaxed border-t border-[var(--hairline-2)] pt-2 mt-2">
              {t(`colombia-h.pillar.${p}.body`)}
            </p>
          </div>
        ))}
      </div>
    </Section>
  );

  const despliegue = (
    <Section id="despliegue" kicker={t("colombia-h.pitch.despliegue.kicker")} title={t("colombia-h.pitch.despliegue.title")}>
      <ol className="space-y-2">
        {["week1", "week2", "integraciones"].map((step) => (
          <li key={step} className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]">
            <div className="kicker text-[var(--ink-3)]">{t(`colombia-h.pitch.deploy.${step}.when`)}</div>
            <div className="text-sm text-[var(--ink)] mt-0.5">{t(`colombia-h.pitch.deploy.${step}.what`)}</div>
            <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-1">
              {t(`colombia-h.pitch.deploy.${step}.detail`)}
            </p>
          </li>
        ))}
      </ol>
      <p className="text-xs text-[var(--ink-3)] leading-relaxed mt-3">{t("colombia-h.pitch.despliegue.note")}</p>
    </Section>
  );

  const peticion = (
    <Section id="peticion" kicker={t("colombia-h.pitch.peticion.kicker")} title={t("colombia-h.pitch.peticion.title")}>
      <ul className="space-y-2">
        {["datos", "piloto", "patrocinio"].map((ask) => (
          <li key={ask} className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]">
            <div className="text-sm text-[var(--ink)]">{t(`colombia-h.pitch.ask.${ask}.what`)}</div>
            <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-1">
              {t(`colombia-h.pitch.ask.${ask}.detail`)}
            </p>
          </li>
        ))}
      </ul>
      <div className="border-t border-[var(--hairline)] pt-3 mt-4">
        <div className="kicker text-[var(--ink-3)]">{t("colombia-h.pitch.contact")}</div>
        <a
          href={`mailto:${CONTACT}`}
          className="font-mono text-sm text-[var(--accent)] hover:underline mt-1 inline-block"
        >
          {CONTACT}
        </a>
      </div>
      <p className="text-xs text-[var(--ink-3)] leading-relaxed mt-4">{t("colombia-h.pitch.honesty")}</p>
    </Section>
  );

  const sections: Record<PitchSection, React.ReactNode> = {
    problema,
    modulos,
    referentes,
    pilares,
    despliegue,
    peticion,
  };

  return (
    <PageShell crumb={t("colombia-h.pitch.crumb")} width="narrow">
      {/* presenter rail */}
      <div className="flex items-center justify-between gap-3 mb-6">
        <div className="kicker text-[var(--ink-3)]">{t("colombia-h.pitch.deck_label")}</div>
        {presenter ? (
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1" role="progressbar" aria-valuenow={slide + 1} aria-valuemin={1} aria-valuemax={PITCH_SECTIONS.length}>
              {PITCH_SECTIONS.map((s, i) => (
                <button
                  key={s}
                  onClick={() => setSlide(i)}
                  aria-label={t(`colombia-h.pitch.${s}.kicker`)}
                  className={`w-6 h-px ${i === slide ? "bg-[var(--accent)]" : "bg-[var(--hairline)]"}`}
                />
              ))}
            </div>
            <button
              onClick={exitPresenter}
              className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
            >
              {t("colombia-h.pitch.presenter_exit")}
            </button>
          </div>
        ) : (
          <Link
            to="/colombia/propuesta"
            search={{ presenter: "1" }}
            className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
          >
            {t("colombia-h.pitch.presenter_enter")}
          </Link>
        )}
      </div>

      <header className={presenter ? "hidden" : "mb-8"}>
        <h1 className="text-xl text-[var(--ink)] tracking-[-0.02em]">{t("colombia-h.pitch.title")}</h1>
        <p className="text-base text-[var(--ink-2)] leading-relaxed mt-2 max-w-[68ch]">
          {t("colombia-h.pitch.lede")}
        </p>
      </header>

      {PITCH_SECTIONS.filter(visible).map((s) => (
        <div key={s}>{sections[s]}</div>
      ))}

      {presenter && (
        <p className="kicker text-[var(--ink-3)] mt-8">{t("colombia-h.pitch.presenter_hint")}</p>
      )}
    </PageShell>
  );
}

/* ── local primitives ─────────────────────────────────────────────────── */

function Section({
  id,
  kicker,
  title,
  children,
}: {
  id: string;
  kicker: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="border-t border-[var(--hairline)] pt-4 mt-8 first:mt-0">
      <div className="kicker">{kicker}</div>
      <h2 className="text-lg text-[var(--ink)] tracking-[-0.02em] mt-1 mb-3">{title}</h2>
      {children}
    </section>
  );
}

function BigStat({ label, value, note }: { label: string; value: React.ReactNode; note: string }) {
  return (
    <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-3 bg-[var(--paper)]">
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</div>
      <div className="text-lg font-mono tabular-nums text-[var(--ink)] mt-1">{value}</div>
      <p className="text-xs text-[var(--ink-2)] leading-relaxed border-t border-[var(--hairline-2)] pt-2 mt-2">
        {note}
      </p>
    </div>
  );
}
