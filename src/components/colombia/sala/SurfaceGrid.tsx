import { useMemo, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import {
  useAidShipments,
  useFondoLedger,
  useHouseholds,
  useMissingPersons,
  useReconstructionProjects,
  useShelters,
} from "@/components/colombia/shared/useColombiaData";
import { useDonationChannels } from "@/components/colombia/verificar/useDonationChannels";
import { useTechPromises } from "@/components/colombia/reloj/useTechPromises";
import { useServicesStatus } from "@/components/colombia/servicios/useServicesStatus";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { SituationReport } from "@/types/colombia";

/**
 * The rest of the suite, each card carrying one live figure from its own
 * fixture.
 *
 * The figures are computed here rather than hardcoded so a card can never
 * advertise a number its surface no longer shows. Every one of these routes is
 * a separate surface of the suite; the page links to all of them because the map
 * of the suite is part of what it is for.
 */
export function SurfaceGrid({ latest }: { latest?: SituationReport }) {
  const t = useT();
  const { lang } = useLang();
  const num = useMemo(() => new Intl.NumberFormat(lang), [lang]);

  const ledger = useFondoLedger();
  const households = useHouseholds();
  const missing = useMissingPersons();
  const shelters = useShelters();
  const shipments = useAidShipments();
  const projects = useReconstructionProjects();
  const channels = useDonationChannels();
  const techPromises = useTechPromises();
  const services = useServicesStatus();

  const raised = useMemo(
    () =>
      (ledger.data?.entries ?? [])
        .filter((e) => e.direction === "in")
        .reduce((sum, e) => sum + e.amount_cop, 0),
    [ledger.data],
  );
  const openCases = (missing.data?.cases ?? []).filter((c) => c.status === "desaparecido").length;
  const verifiedChannels = (channels.data?.channels ?? []).filter((c) => c.kind === "verificada").length;
  const trackedPromises = (techPromises.data?.promises ?? []).length;
  const trackedAssets = (services.data?.services ?? []).length;
  const activeShelters = (shelters.data?.shelters ?? []).length;
  const deliveredTons = useMemo(
    () =>
      (shipments.data?.shipments ?? [])
        .filter((s) => s.status === "entregado")
        .reduce((sum, s) => sum + (s.tons ?? 0), 0),
    [shipments.data],
  );

  const lastCut = latest
    ? new Intl.DateTimeFormat(lang, {
        day: "numeric",
        month: "short",
        timeZone: "America/Bogota",
      }).format(new Date(latest.published_at))
    : null;

  return (
    <section aria-labelledby="sala-surfaces-title">
      <h2 id="sala-surfaces-title" className="kicker text-[var(--accent)]">
        {t("colombia-a.surfaces.title")}
      </h2>
      <p className="mt-1 text-xs text-[var(--ink-3)] leading-relaxed max-w-[68ch]">
        {t("colombia-a.surfaces.lede")}
      </p>

      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        <SurfaceCard
          to="/colombia/fondo-milagro"
          name={t("colombia-a.surfaces.fondo_name")}
          pitch={t("colombia-a.surfaces.fondo_pitch")}
          statLabel={t("colombia-a.surfaces.fondo_stat")}
          stat={ledger.data ? <CopAmount cop={raised} /> : null}
        />
        <SurfaceCard
          to="/colombia/registro"
          name={t("colombia-a.surfaces.registro_name")}
          pitch={t("colombia-a.surfaces.registro_pitch")}
          statLabel={t("colombia-a.surfaces.registro_stat")}
          stat={households.data ? num.format(households.data.households.length) : null /* @traced-sim — count over synthetic fixture rows (demo data) */}
        />
        <SurfaceCard
          to="/colombia/desaparecidos"
          name={t("colombia-a.surfaces.desaparecidos_name")}
          pitch={t("colombia-a.surfaces.desaparecidos_pitch")}
          statLabel={t("colombia-a.surfaces.desaparecidos_stat")}
          stat={missing.data ? num.format(openCases) : null /* @traced-sim — count over synthetic fixture rows (demo data) */}
        />
        <SurfaceCard
          to="/colombia/albergues"
          name={t("colombia-a.surfaces.albergues_name")}
          pitch={t("colombia-a.surfaces.albergues_pitch")}
          statLabel={t("colombia-a.surfaces.albergues_stat")}
          stat={shelters.data ? num.format(activeShelters) : null /* @traced-sim — count over synthetic fixture rows (demo data) */}
        />
        <SurfaceCard
          to="/colombia/logistica"
          name={t("colombia-a.surfaces.logistica_name")}
          pitch={t("colombia-a.surfaces.logistica_pitch")}
          statLabel={t("colombia-a.surfaces.logistica_stat")}
          stat={
            shipments.data
              ? new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(deliveredTons) /* @traced-sim — count over synthetic fixture rows (demo data) */
              : null
          }
        />
        <SurfaceCard
          to="/colombia/reconstruccion"
          name={t("colombia-a.surfaces.reconstruccion_name")}
          pitch={t("colombia-a.surfaces.reconstruccion_pitch")}
          statLabel={t("colombia-a.surfaces.reconstruccion_stat")}
          stat={projects.data ? num.format(projects.data.projects.length) : null /* @traced-sim — count over synthetic fixture rows (demo data) */}
        />
        <SurfaceCard
          to="/colombia/briefing"
          name={t("colombia-a.surfaces.briefing_name")}
          pitch={t("colombia-a.surfaces.briefing_pitch")}
          statLabel={t("colombia-a.surfaces.briefing_stat")}
          stat={lastCut}
        />
        <SurfaceCard
          to="/colombia/verificar"
          name={t("colombia-a.surfaces.verificar_name")}
          pitch={t("colombia-a.surfaces.verificar_pitch")}
          statLabel={t("colombia-a.surfaces.verificar_stat")}
          stat={channels.data ? num.format(verifiedChannels) : null /* @traced-axis — derived row count of the cited real-data registry */}
        />
        <SurfaceCard
          to="/colombia/reloj"
          name={t("colombia-a.surfaces.reloj_name")}
          pitch={t("colombia-a.surfaces.reloj_pitch")}
          statLabel={t("colombia-a.surfaces.reloj_stat")}
          stat={techPromises.data ? num.format(trackedPromises) : null /* @traced-axis — derived row count of the cited real-data registry */}
        />
        <SurfaceCard
          to="/colombia/servicios"
          name={t("colombia-a.surfaces.servicios_name")}
          pitch={t("colombia-a.surfaces.servicios_pitch")}
          statLabel={t("colombia-a.surfaces.servicios_stat")}
          stat={services.data ? num.format(trackedAssets) : null /* @traced-axis — derived row count of the cited real-data registry */}
        />
      </div>

      <p className="mt-3 text-[11px] text-[var(--ink-3)] leading-relaxed max-w-[68ch]">
        {t("colombia-a.footer.note")}
      </p>
    </section>
  );
}

function SurfaceCard({
  to,
  name,
  pitch,
  statLabel,
  stat,
}: {
  to: string;
  name: string;
  pitch: string;
  statLabel: string;
  stat: ReactNode | null;
}) {
  return (
    <Link
      to={to}
      className="block bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors group"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
          {name}
        </span>
        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0" aria-hidden>
          →
        </span>
      </div>
      <p className="mt-1 text-xs text-[var(--ink-2)] leading-relaxed">{pitch}</p>
      <div className="border-t border-[var(--hairline-2)] pt-2 mt-2">
        <div className="text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)]">
          {statLabel}
        </div>
        <div className="font-mono text-xs text-[var(--ink)] tabular-nums mt-0.5">
          {stat ?? "—"}
        </div>
      </div>
    </Link>
  );
}
