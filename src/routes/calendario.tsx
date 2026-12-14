import { useMemo, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { COUNTRIES } from "@/data/geographies";
import { useLang, useT } from "@/i18n/I18nProvider";
import { downloadFile } from "@/lib/chat-export";
import { countryName } from "@/lib/localize-geo";
import { useElectionsIndex } from "@/lib/queries";

/**
 * /calendario — forward events calendar (SOW Phase 5.3).
 *
 * The Bloomberg ECO/EVTS analog: dated political events across the 25 economies
 * (elections + runoffs, from public/data/elections), as scheduled reasons to
 * return. Filter by country/type, see what's next, and export your watch to
 * iCal/Google Calendar — engagement that follows the user off-platform. No new
 * data; every event links to its official electoral-authority source.
 */

interface Ev { date: string; iso3: string; title: string; level: string; status?: string; url?: string; runoff?: boolean; notes?: string }

// Maps data-level keys → i18n key suffixes (labels live in routes-calendario JSON).
const LEVEL_KEY: Record<string, string> = {
  "national-presidential": "level_presidential",
  "national-legislative": "level_legislative",
  "constitutional-referendum": "level_referendum",
  "subnational-governor": "level_governor",
  "subnational-mayoral": "level_mayoral",
  subnational: "level_subnational",
  primary: "level_primary",
  "regional-summit": "level_summit",
  general: "level_general",
};
const LEVEL_COLOR: Record<string, string> = {
  "national-presidential": "#1baf7a", "national-legislative": "#3471ba",
  "constitutional-referendum": "#eb6834", "subnational-governor": "#4a3aa7",
  "subnational-mayoral": "#4a3aa7", subnational: "#4a3aa7",
  primary: "#c98500", "regional-summit": "#199e70", general: "#199e70",
};
const STATUS_KEY: Record<string, string> = {
  scheduled: "status_scheduled",
  tentative: "status_tentative",
  completed: "status_completed",
  annulled: "status_annulled",
};

function isoDate(d: string) { return (d || "").slice(0, 10); }
function daysBetween(a: Date, b: Date) { return Math.round((b.getTime() - a.getTime()) / 86400000); }

export function CalendarioPage() {
  const { lang } = useLang();
  const t = useT();
  const levelLabel = (l: string) => (LEVEL_KEY[l] ? t(`routes-calendario.${LEVEL_KEY[l]}`) : l);
  const statusLabel = (s: string) => (STATUS_KEY[s] ? t(`routes-calendario.${STATUS_KEY[s]}`) : s);
  const { data: idx } = useElectionsIndex();
  const [country, setCountry] = useState("");
  const [level, setLevel] = useState("");
  const [showPast, setShowPast] = useState(false);

  const todayStr = new Date().toISOString().slice(0, 10);

  const events: Ev[] = useMemo(() => {
    if (!idx) return [];
    const evs: Ev[] = [];
    for (const e of idx.entries) {
      if (e.date) evs.push({ date: isoDate(e.date), iso3: e.iso3, title: e.title, level: e.level, status: e.status, url: e.official_url, notes: e.notes });
      if (e.runoff_date) evs.push({ date: isoDate(e.runoff_date), iso3: e.iso3, title: e.title, level: e.level, status: e.status, url: e.official_url, runoff: true });
    }
    return evs.sort((a, b) => a.date.localeCompare(b.date));
  }, [idx]);

  const filtered = useMemo(() => events.filter((e) =>
    (!country || e.iso3 === country) && (!level || e.level === level) && (showPast || e.date >= todayStr)
  ), [events, country, level, showPast, todayStr]);

  const byYear = useMemo(() => {
    const m = new Map<string, Ev[]>();
    for (const e of filtered) { const y = e.date.slice(0, 4); if (!m.has(y)) m.set(y, []); m.get(y)!.push(e); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  const exportIcal = () => {
    const pad = (n: number) => String(n).padStart(2, "0");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Futuros//Calendario//ES", "CALSCALE:GREGORIAN"];
    for (const e of filtered) {
      const d = e.date.replace(/-/g, "");
      const sum = `${countryName(e.iso3, lang)}: ${e.title}${e.runoff ? ` (${t("routes-calendario.runoff")})` : ""}`;
      lines.push("BEGIN:VEVENT", `UID:${e.iso3}-${e.date}-${e.runoff ? "r" : "m"}@futuros.xyz`,
        `DTSTART;VALUE=DATE:${d}`, `SUMMARY:${sum.replace(/[,;]/g, " ")}`,
        ...(e.url ? [`URL:${e.url}`] : []), `DESCRIPTION:${levelLabel(e.level)}`, "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    downloadFile("futuros-calendario.ics", lines.join("\r\n"), "text/calendar;charset=utf-8");
  };

  if (!idx) return <PageShell crumb={t("routes-calendario.crumb")} title={t("routes-calendario.title")} width="wide"><p className="kicker opacity-70">…</p></PageShell>;
  const now = new Date();
  const levels = [...new Set(events.map((e) => e.level))];

  return (
    <PageShell crumb={t("routes-calendario.crumb")} title={t("routes-calendario.title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-4">{t("routes-calendario.intro")}</p>

      <div className="flex flex-wrap items-center gap-2 mb-5 pb-3 border-b border-[var(--hairline)]">
        <select value={country} onChange={(e) => setCountry(e.target.value)} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1.5 text-sm">
          <option value="">{t("routes-calendario.all_countries")}</option>
          {[...COUNTRIES].sort((a, b) => countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang))).map((c) => <option key={c.iso3} value={c.iso3}>{countryName(c.iso3, lang)}</option>)}
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value)} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1.5 text-sm">
          <option value="">{t("routes-calendario.all_types")}</option>
          {levels.map((l) => <option key={l} value={l}>{levelLabel(l)}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-xs kicker cursor-pointer">
          <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> {t("routes-calendario.show_past")}
        </label>
        <button onClick={exportIcal} className="text-xs px-2.5 py-1 rounded border border-[var(--hairline)] opacity-80 hover:opacity-100 ml-auto">↓ {t("routes-calendario.ical")}</button>
      </div>

      {filtered.length === 0 ? <p className="kicker opacity-60 py-8">{t("routes-calendario.none")}</p> : (
        <div className="space-y-6">
          {byYear.map(([year, evs]) => (
            <div key={year}>
              <div className="kicker text-sm font-semibold mb-2 text-[var(--color-accent)]">{year}</div>
              <div className="space-y-1.5">
                {evs.map((e, i) => {
                  const d = new Date(e.date + "T00:00:00");
                  const delta = daysBetween(now, d);
                  const past = e.date < todayStr;
                  return (
                    <div key={i} className={`flex items-start gap-3 border-b border-[var(--hairline)]/30 py-2 ${past ? "opacity-50" : ""}`}>
                      <div className="w-24 shrink-0 font-mono text-xs tabular-nums pt-0.5">{e.date}</div>
                      <div className="w-1.5 self-stretch rounded" style={{ background: LEVEL_COLOR[e.level] ?? "#1baf7a" }} />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium">
                          {countryName(e.iso3, lang)} <span className="opacity-50">·</span> {e.title}
                          {e.runoff && <span className="ml-2 text-[10px] uppercase kicker text-[var(--bad)]">{t("routes-calendario.runoff")}</span>}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                          <span className="text-[10px] kicker px-1.5 py-0.5 rounded" style={{ background: `${LEVEL_COLOR[e.level] ?? "#1baf7a"}22`, color: LEVEL_COLOR[e.level] ?? "#1baf7a" }}>{levelLabel(e.level)}</span>
                          {e.status && <span className="text-[10px] kicker opacity-55">{statusLabel(e.status)}</span>}
                          {!past && delta >= 0 && <span className="text-[10px] kicker opacity-55">{delta === 0 ? t("routes-calendario.today") : t("routes-calendario.in_days", { count: delta })}</span>}
                          {e.url && <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-[10px] text-[var(--color-accent)] hover:underline">{t("routes-calendario.official")}</a>}
                        </div>
                        {e.notes && <div className="text-xs opacity-60 mt-0.5">{e.notes}</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </PageShell>
  );
}
