import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";
import { HeaderStrip } from "@/components/colombia/reloj/HeaderStrip";
import { Timeline } from "@/components/colombia/reloj/Timeline";
import {
  useRegisterRelojCitations,
  useTechPromises,
} from "@/components/colombia/reloj/useTechPromises";

/**
 * /colombia/reloj — the technology-promise clock.
 *
 * The government published a 100-day technology clock (día 30 ≈ 6 sep, día 60
 * ≈ 6 oct, día 100 ≈ 15 nov) and an anti-corruption package, but almost none
 * of it has an instrument, an owner or a date behind it. This page tracks each
 * published commitment against its own announced date: verbatim quote, owner
 * (or the fact that none was assigned), citation, and a countdown computed at
 * render time. All data is real and cited (real data, `manual_cited`); the
 * page adds no judgment beyond those facts.
 */
export function ColombiaRelojPage() {
  const t = useT();
  const promisesQ = useTechPromises();
  useRegisterRelojCitations();

  // Client-side clock, sampled once per render: days-remaining shifts at local
  // midnight, and an undelivered promise past its date renders as vencido
  // without a data re-bake.
  const now = new Date();

  const promises = promisesQ.data?.promises ?? [];

  return (
    <PageShell crumb={t("colombia-k.reloj.crumb")} width="wide">
      <header className="mb-5">
        <div className="kicker">{t("colombia-k.reloj.kicker")}</div>
        <h1 className="text-xl text-[var(--ink)] tracking-[-0.02em] mt-1">
          {t("colombia-k.reloj.title")}
        </h1>
        <p className="text-sm text-[var(--ink-2)] mt-2 max-w-[72ch] leading-relaxed">
          {t("colombia-k.reloj.lede")}
        </p>
        <nav className="flex flex-wrap items-center gap-2 mt-3">
          <Link
            to="/colombia"
            className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
          >
            ← {t("colombia-k.nav.sala")}
          </Link>
        </nav>
      </header>

      {promisesQ.isLoading && (
        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-3)]">
          {t("colombia-k.reloj.loading")}
        </p>
      )}
      {promisesQ.isError && (
        <p className="text-xs text-[var(--bad)]">{t("colombia-k.reloj.error")}</p>
      )}

      {promises.length > 0 && (
        <>
          <HeaderStrip promises={promises} now={now} />
          <div className="mt-5">
            <div className="kicker mb-2">{t("colombia-k.timeline.kicker")}</div>
            <Timeline promises={promises} now={now} />
          </div>
        </>
      )}
    </PageShell>
  );
}
