import { useEffect, useMemo } from "react";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";
import { useCitations } from "@/components/citations/CitationDrawer";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  useAffectedZones,
  useAidShipments,
  useCollectionPoints,
  useColombiaCitations,
  useShelters,
} from "@/components/colombia/shared/useColombiaData";
import { FlowBoard } from "@/components/colombia/logistica/FlowBoard";
import { PipelineKanban } from "@/components/colombia/logistica/PipelineKanban";
import { CorridorView } from "@/components/colombia/logistica/CorridorView";
import { NeedsMatchBoard } from "@/components/colombia/logistica/NeedsMatchBoard";
import { PartnerLedger } from "@/components/colombia/logistica/PartnerLedger";
import { CollectionPointsPanel } from "@/components/colombia/logistica/CollectionPointsPanel";
import { Section, useNum } from "@/components/colombia/logistica/ui";
import { summarizeFlow } from "@/components/colombia/logistica/lib/logistics";

/**
 * /colombia/logistica — the control tower for «Colombia Un Solo Corazón».
 *
 * The humanitarian operation is real and running: 1.500+ tons moved through
 * Banco de Alimentos and Minuto de Dios, corporate partners, an air bridge on
 * Avianca and LATAM, collection points across Colombia plus Miami and New
 * Jersey, everything routed through the Cali airport hub. What does not exist
 * is a public view of it. This page is that view: what came in, what is moving,
 * what landed, and which municipality is still short.
 *
 * Announced aggregate figures are real and cited. Every individual shipment,
 * partner tonnage and per-point movement is synthetic demo data and labeled.
 */
export function ColombiaLogisticaPage() {
  const t = useT();
  const num = useNum();
  const { registerCitations } = useCitations();

  const shipmentsQ = useAidShipments();
  const pointsQ = useCollectionPoints();
  const zonesQ = useAffectedZones();
  const sheltersQ = useShelters();
  const citationsQ = useColombiaCitations();

  // The Colombia corpus keeps its own citation file; register it so every
  // <Traced/> marker on this page resolves to the real record rather than a
  // source-registry reconstruction.
  useEffect(() => {
    const records = citationsQ.data?.citations;
    if (!records?.length) return;
    registerCitations(
      records.map((c) => ({
        id: c.id,
        source: c.source,
        title: c.title,
        url: c.url,
        retrieved_at: c.retrieved_at,
        year: c.year,
        notes: c.note,
      })),
    );
  }, [citationsQ.data, registerCitations]);

  const shipments = shipmentsQ.data?.shipments;
  const points = pointsQ.data?.points;
  const zones = zonesQ.data?.zones;
  const shelters = sheltersQ.data?.shelters;

  const summary = useMemo(() => (shipments ? summarizeFlow(shipments) : null), [shipments]);

  const loading = shipmentsQ.isLoading || pointsQ.isLoading || zonesQ.isLoading || sheltersQ.isLoading;
  const failed = shipmentsQ.isError || pointsQ.isError || zonesQ.isError || sheltersQ.isError;

  return (
    <PageShell crumb={t("colombia.logistica.crumb")} width="wide">
      <header>
        <div className="kicker text-[var(--ink-3)]">{t("colombia.logistica.kicker")}</div>
        <h1 className="text-xl font-medium tracking-[-0.02em] text-[var(--ink)] mt-1">
          {t("colombia.logistica.title")}
        </h1>
        <p className="text-sm text-[var(--ink-2)] mt-2 max-w-[78ch] leading-relaxed">
          {t("colombia.logistica.lead")}
        </p>
        <p className="text-sm text-[var(--ink)] mt-2 max-w-[78ch] leading-relaxed">
          {t("colombia.logistica.thesis")}
        </p>
      </header>

      <div className="mt-5">
        <DemoBanner detail={t("colombia.logistica.demo_detail")} />
      </div>

      {failed ? (
        <div className="mt-6 border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-4 py-6">
          <div className="kicker text-[var(--warn)]">{t("colombia.logistica.error_kicker")}</div>
          <p className="text-xs text-[var(--ink-2)] mt-1.5">{t("colombia.logistica.error")}</p>
        </div>
      ) : loading || !shipments || !points || !zones || !shelters || !summary ? (
        <div className="mt-6 kicker text-[var(--ink-3)]">{t("colombia.logistica.loading")}</div>
      ) : (
        <>
          <Section
            kicker={t("colombia.logistica.flow.kicker")}
            title={t("colombia.logistica.flow.title")}
            note={t("colombia.logistica.flow.note")}
          >
            <FlowBoard summary={summary} />
          </Section>

          <Section
            kicker={t("colombia.logistica.kanban.kicker")}
            title={t("colombia.logistica.kanban.title")}
            note={t("colombia.logistica.kanban.note")}
          >
            <PipelineKanban shipments={shipments} zones={zones} />
          </Section>

          <Section
            kicker={t("colombia.logistica.corridor.kicker")}
            title={t("colombia.logistica.corridor.title")}
            note={t("colombia.logistica.corridor.note", { points: num(points.length) })}
          >
            <CorridorView shipments={shipments} points={points} zones={zones} />
          </Section>

          <Section
            kicker={t("colombia.logistica.gap.kicker")}
            title={t("colombia.logistica.gap.title")}
            note={t("colombia.logistica.gap.note")}
          >
            <NeedsMatchBoard zones={zones} shelters={shelters} shipments={shipments} />
          </Section>

          <Section
            kicker={t("colombia.logistica.partners.section_kicker")}
            title={t("colombia.logistica.partners.title")}
            note={t("colombia.logistica.partners.note")}
          >
            <PartnerLedger shipments={shipments} />
          </Section>

          <Section
            kicker={t("colombia.logistica.points.kicker")}
            title={t("colombia.logistica.points.title")}
            note={t("colombia.logistica.points.note")}
          >
            <CollectionPointsPanel points={points} shipments={shipments} />
          </Section>
        </>
      )}
    </PageShell>
  );
}
