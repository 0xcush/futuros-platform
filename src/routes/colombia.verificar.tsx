import { useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";
import { ChannelsTable } from "@/components/colombia/verificar/ChannelsTable";
import { FraudPatterns } from "@/components/colombia/verificar/FraudPatterns";
import { ReportPanel } from "@/components/colombia/verificar/ReportPanel";
import { VerifierPanel } from "@/components/colombia/verificar/VerifierPanel";
import {
  useDonationChannels,
  useVerificarCitations,
} from "@/components/colombia/verificar/useDonationChannels";
import type { Verdict } from "@/components/colombia/verificar/types";

interface VerificarSearch {
  q?: string;
}

/**
 * /colombia/verificar — the donation-channel verifier.
 *
 * Donation fraud is active (fake accounts, fraudulent QR codes, impersonation
 * of ICBF and the Pereira Fire Department) and no authoritative "is this
 * account real?" surface exists anywhere. This page IS that surface: a cited
 * registry of every published official channel, one input to check anything
 * against it, the negative registry of entities that do NOT collect money, and
 * the four documented scam patterns.
 *
 * The registry is REAL data (public/data/colombia/real/donation-channels.json),
 * every NIT and account number cited. Only the report-intake panel is a demo
 * and wears the banner.
 */
export function ColombiaVerificarPage() {
  const t = useT();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as VerificarSearch;

  const channelsQuery = useDonationChannels();
  useVerificarCitations();

  const [reportPrefill, setReportPrefill] = useState<{ value: string; verdict: string }>();

  const file = channelsQuery.data;
  const channels = file?.channels ?? [];
  const verified = channels.filter((c) => c.kind === "verificada");
  const negative = channels.filter((c) => c.kind === "no_recauda");
  const sources = new Set(channels.flatMap((c) => c.citations)).size;

  function handleReport(value: string, verdict: Verdict) {
    setReportPrefill({ value, verdict: verdict.kind });
    document.getElementById("reportar")?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <PageShell crumb={t("colombia-i.crumb")} width="wide">
      <header className="mb-6">
        <div className="kicker">{t("colombia-i.kicker")}</div>
        <h1 className="text-3xl sm:text-4xl font-medium tracking-tight mt-1">
          {t("colombia-i.title")}
        </h1>
        <p className="text-sm text-[var(--ink-2)] mt-2 max-w-[68ch] leading-relaxed">
          {t("colombia-i.lede")}
        </p>
      </header>

      {channelsQuery.isError && (
        <div className="border border-[var(--bad)]/40 rounded-[2px] px-4 py-3 mb-6">
          <div className="kicker" style={{ color: "var(--bad)" }}>
            {t("colombia-i.error.kicker")}
          </div>
          <p className="text-xs text-[var(--ink-2)] mt-1">{t("colombia-i.error.body")}</p>
        </div>
      )}

      {channelsQuery.isLoading ? (
        <div className="kicker text-[var(--ink-3)]">{t("colombia-i.loading")}</div>
      ) : (
        channels.length > 0 && (
          <>
            <div className="flex flex-wrap gap-x-8 gap-y-2 mb-4">
              <Stat label={t("colombia-i.stats.verified")} value={verified.length} token="var(--good)" />
              <Stat label={t("colombia-i.stats.negative")} value={negative.length} token="var(--bad)" />
              <Stat label={t("colombia-i.stats.sources")} value={sources} />
            </div>

            <VerifierPanel
              channels={channels}
              initialQuery={search.q}
              onQueryChange={(q) =>
                navigate({
                  to: "/colombia/verificar",
                  search: q ? { q } : {},
                  replace: true,
                })
              }
              onReport={handleReport}
            />

            <ChannelsTable channels={channels} />
            <FraudPatterns />
            <ReportPanel prefill={reportPrefill} />
          </>
        )
      )}
    </PageShell>
  );
}

function Stat({ label, value, token }: { label: string; value: number; token?: string }) {
  return (
    <div className="flex items-baseline gap-2">
      {token && <span className="w-1.5 h-1.5 rounded-full" style={{ background: token }} aria-hidden />}
      <span className="text-[var(--ink)] text-xs font-mono">{value}</span>
      <span className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</span>
    </div>
  );
}
