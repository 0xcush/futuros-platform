import { Traced } from "@/components/Traced";
import { useLang, useT } from "@/i18n/I18nProvider";
import { numLocale } from "@/routes/movimientos";
import { groupBySource, type FeedEntry, type FeedSource } from "./feeds";
import {
  useExternalTrackers,
  useFeeds,
  useGdacs,
  useIfrcAppeal,
  useRegisterColombiaRealCitations,
} from "./useFuentesData";
import "./fuentes-print.css";

/**
 * FuentesEnVivo — the situational-feed panel on /colombia/briefing.
 *
 * Everything in this panel is the real data: IFRC GO's emergency record and
 * appeal, the GDACS alert, the (currently empty, honestly so) ReliefWeb feed,
 * and the citizen missing-persons tracker. Every figure wears `<Traced/>`
 * against `citations-real.json`, and the citizen platform is labelled for what
 * it is — "plataforma ciudadana, no oficial" — because its open cases run ~15×
 * the official missing count and that gap only means something if the reader
 * knows which registry they are looking at.
 *
 * In print the panel collapses to a plain source list (`fuentes-print.css`):
 * a printed brief needs its sources named, not a feed UI reproduced.
 */

const CITE_IFRC = "col-ifrc-go-emergencia";
const CITE_GDACS = "col-gdacs-eq-2026";
const CITE_TRACKER = "col-colombiatebusca";

export function FuentesEnVivo() {
  const t = useT();
  const { lang } = useLang();
  useRegisterColombiaRealCitations();

  const feeds = useFeeds();
  const appeal = useIfrcAppeal();
  const gdacs = useGdacs();
  const trackers = useExternalTrackers();

  const num = (n: number | null | undefined) =>
    n == null || !Number.isFinite(n) ? "—" : n.toLocaleString(numLocale(lang));

  if (feeds.isPending || appeal.isPending || gdacs.isPending || trackers.isPending) {
    return (
      <Frame title={t("colombia-m.fuentes.title")}>
        <p className="kicker text-[var(--ink-3)]">{t("colombia-m.fuentes.loading")}</p>
      </Frame>
    );
  }

  const entries = feeds.data?.entries ?? [];
  const groups = groupBySource(entries);
  const firstAppeal = appeal.data?.appeals[0];
  const alert = gdacs.data?.events[0];
  const tracker = trackers.data?.trackers[0];
  const retrievedAt = feeds.data?.ingest.retrieved_at.slice(0, 10);

  if (entries.length === 0 && !firstAppeal && !alert && !tracker) {
    return (
      <Frame title={t("colombia-m.fuentes.title")}>
        <p className="text-xs text-[var(--ink-3)]">{t("colombia-m.fuentes.unavailable")}</p>
      </Frame>
    );
  }

  return (
    <Frame title={t("colombia-m.fuentes.title")} note={t("colombia-m.fuentes.note")} stamp={retrievedAt ? `${t("colombia-m.fuentes.retrieved")} ${retrievedAt}` : undefined}>
      {/* ── screen: headline figures + grouped feed ──────────────────── */}
      <div className="col-fuentes-screen">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* IFRC appeal */}
          {firstAppeal && (
            <div className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]">
              <div className="flex items-center justify-between gap-1">
                <span className="kicker">{t("colombia-m.fuentes.appeal.kicker")}</span>
                <span className="font-mono text-[10px] text-[var(--ink-3)]">{firstAppeal.code}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-1.5">
                <MiniStat
                  label={`${t("colombia-m.fuentes.appeal.requested")} ${firstAppeal.currency}`}
                  value={<Traced cite={CITE_IFRC} value={firstAppeal.amount_requested} display={num(firstAppeal.amount_requested)} year={2026} />}
                />
                <MiniStat
                  label={`${t("colombia-m.fuentes.appeal.funded")} ${firstAppeal.currency}`}
                  value={<Traced cite={CITE_IFRC} value={firstAppeal.amount_funded} display={num(firstAppeal.amount_funded)} year={2026} />}
                  tone={firstAppeal.amount_funded === 0 ? "text-[var(--warn)]" : undefined}
                />
                <MiniStat
                  label={t("colombia-m.fuentes.appeal.targeted")}
                  value={<Traced cite={CITE_IFRC} value={firstAppeal.people_targeted} display={num(firstAppeal.people_targeted)} year={2026} />}
                />
              </div>
            </div>
          )}

          {/* GDACS alert */}
          {alert && (
            <div className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]">
              <div className="flex items-center justify-between gap-1">
                <span className="kicker">{t("colombia-m.fuentes.gdacs.kicker")}</span>
                <span className="font-mono text-[10px] text-[var(--ink-3)]">{alert.glide}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-1.5">
                <MiniStat
                  label={t("colombia-m.fuentes.gdacs.level")}
                  value={
                    <Traced
                      cite={CITE_GDACS}
                      display={
                        <span className={alert.alert_level === "Red" ? "text-[var(--bad)]" : undefined}>
                          {alert.alert_level}
                        </span>
                      }
                      year={2026}
                    />
                  }
                />
                <MiniStat
                  label={t("colombia-m.fuentes.gdacs.score")}
                  value={<Traced cite={CITE_GDACS} value={alert.alert_score} display={num(alert.alert_score)} year={2026} />}
                />
                <MiniStat
                  label={t("colombia-m.fuentes.gdacs.exposed")}
                  value={
                    <Traced
                      cite={CITE_GDACS}
                      value={alert.exposed_population_shakemap}
                      display={num(alert.exposed_population_shakemap)}
                      year={2026}
                    />
                  }
                />
              </div>
              <p className="text-[10px] text-[var(--ink-3)] leading-relaxed mt-1.5">
                {t("colombia-m.fuentes.gdacs.model_note")}
              </p>
            </div>
          )}

          {/* Citizen tracker */}
          {tracker && (
            <div className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 bg-[var(--paper)]">
              <div className="flex items-center justify-between gap-1">
                <span className="kicker">{t("colombia-m.fuentes.tracker.kicker")}</span>
                <a
                  href={tracker.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-[10px] text-[var(--accent)] hover:underline truncate"
                >
                  {tracker.name} ↗
                </a>
              </div>
              <div className="kicker mt-0.5 text-[var(--warn)]">{t("colombia-m.fuentes.tracker.unofficial")}</div>
              <div className="grid grid-cols-3 gap-2 mt-1.5">
                <MiniStat
                  label={t("colombia-m.fuentes.tracker.registered")}
                  value={<Traced cite={CITE_TRACKER} value={tracker.registered} display={num(tracker.registered)} year={2026} />}
                />
                <MiniStat
                  label={t("colombia-m.fuentes.tracker.missing")}
                  value={<Traced cite={CITE_TRACKER} value={tracker.missing} display={num(tracker.missing)} year={2026} />}
                  tone="text-[var(--bad)]"
                />
                <MiniStat
                  label={t("colombia-m.fuentes.tracker.located")}
                  value={<Traced cite={CITE_TRACKER} value={tracker.located} display={num(tracker.located)} year={2026} />}
                  tone="text-[var(--good)]"
                />
              </div>
              <p className="text-[10px] text-[var(--ink-3)] leading-relaxed mt-1.5">
                {t("colombia-m.fuentes.tracker.note")}
                {tracker.site_updated_text
                  ? ` ${t("colombia-m.fuentes.tracker.updated")} ${tracker.site_updated_text}.`
                  : ""}
              </p>
            </div>
          )}
        </div>

        {/* Grouped feed list */}
        <div className="mt-3 space-y-3">
          {groups.map((group) => (
            <div key={group.source}>
              <div className="flex items-baseline gap-2">
                <span className="kicker">{t(`colombia-m.fuentes.src.${group.source}`)}</span>
                <span className="font-mono text-[10px] text-[var(--ink-3)]">{group.entries.length}</span>
              </div>
              <ul className="mt-1 space-y-1">
                {group.entries.map((entry) => (
                  <FeedRow key={entry.id} entry={entry} />
                ))}
              </ul>
            </div>
          ))}
          {!groups.some((g) => g.source === "reliefweb") && (
            <div>
              <div className="flex items-baseline gap-2">
                <span className="kicker">{t("colombia-m.fuentes.src.reliefweb")}</span>
                <span className="font-mono text-[10px] text-[var(--warn)]">0</span>
              </div>
              <p className="text-[10px] text-[var(--ink-3)] leading-relaxed mt-1">
                {t("colombia-m.fuentes.reliefweb_gap")}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ── print: the panel collapses to a source list ──────────────── */}
      <div className="col-fuentes-print">
        <div className="kicker">{t("colombia-m.fuentes.print_title")}</div>
        <ul>
          {tracker && (
            <li>
              {tracker.name} ({t("colombia-m.fuentes.tracker.unofficial")}) — {num(tracker.registered)}{" "}
              {t("colombia-m.fuentes.tracker.registered")} · {num(tracker.missing)}{" "}
              {t("colombia-m.fuentes.tracker.missing")} · {num(tracker.located)}{" "}
              {t("colombia-m.fuentes.tracker.located")}
            </li>
          )}
          {entries.map((entry) => (
            <li key={entry.id}>
              {entry.org} — {entry.title} ({entry.date})
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}

/* ── local primitives ─────────────────────────────────────────────────── */

function Frame({
  title,
  note,
  stamp,
  children,
}: {
  title: string;
  note?: string;
  stamp?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="col-fuentes col-brief-section border-t border-[var(--hairline)] pt-3 mt-5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="kicker">{title}</div>
        {stamp && <span className="font-mono text-[10px] text-[var(--ink-3)] col-fuentes-screen">{stamp}</span>}
      </div>
      {note && <p className="text-xs text-[var(--ink-3)] leading-relaxed mt-1 mb-2 col-fuentes-screen">{note}</p>}
      <div>{children}</div>
    </section>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono truncate">{label}</div>
      <div className={`text-xs font-mono tabular-nums mt-0.5 ${tone ?? "text-[var(--ink)]"}`}>{value}</div>
    </div>
  );
}

const SOURCE_PILL: Record<FeedSource, string> = {
  ifrc: "IFRC",
  gdacs: "GDACS",
  reliefweb: "RW",
};

function FeedRow({ entry }: { entry: FeedEntry }) {
  return (
    <li className="border border-[var(--hairline)] hover:border-[var(--accent)]/60 transition-colors rounded-[2px] px-2.5 py-1.5">
      <a
        href={entry.url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-baseline gap-2 min-w-0 group"
      >
        <span className="shrink-0 px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-wider rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)]">
          {SOURCE_PILL[entry.source]}
        </span>
        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{entry.date}</span>
        <span className="text-xs text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
          {entry.title}
        </span>
        <span className="kicker text-[var(--ink-3)] shrink-0 hidden sm:inline truncate max-w-[14rem]">
          {entry.org}
        </span>
      </a>
    </li>
  );
}
