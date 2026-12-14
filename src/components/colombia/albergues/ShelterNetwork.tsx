import { useMemo, useState } from "react";
import type { AffectedZone, DamnificadoHousehold, Shelter } from "@/types/colombia";
import { useT } from "@/i18n/I18nProvider";
import { Sparkline } from "@/components/charts/Sparkline";
import { MobileSheet } from "@/components/ui/MobileSheet";
import { Bar, FilterPill, StatTile, useNum } from "@/components/colombia/personas/atoms";
import { RevealGroup } from "@/components/colombia/shared/motion";
import {
  OCCUPANCY_CRITICAL_PCT,
  OCCUPANCY_WARN_PCT,
  byDepartment,
  householdsByShelter,
  networkStats,
  occupancyPct,
  occupancyTone,
  type OccupancyTone,
} from "./capacity";
import { EXPECTED_SERVICES, missingServices, occupancySeries } from "./occupancy";

/**
 * The shelter network: how full it is, where, and what each shelter has.
 *
 * The table is grouped by municipality rather than sorted flat, because that is
 * the unit a response is actually commanded in — a coordinator moves people
 * between shelters in the same town, not between departments. Occupancy is the
 * only thing colored, and it is colored on the platform's status tokens
 * (`--warn` from 85%, `--bad` past 100%), never on the accent.
 */

const OCCUPANCY_TONE_CLASS = {
  ok: "text-[var(--ink)]",
  warn: "text-[var(--warn)]",
  bad: "text-[var(--bad)]",
} as const;

/** `ok` is the absence of a status, and the shared atoms call that `neutral`. */
function paint(tone: OccupancyTone): "neutral" | "warn" | "bad" {
  return tone === "ok" ? "neutral" : tone;
}

function OccupancyCell({ shelter }: { shelter: Shelter }) {
  const pct = occupancyPct(shelter);
  const tone = occupancyTone(pct);
  return (
    <div className="min-w-[120px]">
      <div className="flex items-baseline justify-between gap-2">
        <span className={`font-mono text-xs tabular-nums ${OCCUPANCY_TONE_CLASS[tone]}`}>
          {pct.toFixed(0)}%
        </span>
        <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
          {shelter.occupancy}/{shelter.capacity}
        </span>
      </div>
      <Bar pct={pct} tone={paint(tone)} className="mt-1" />
    </div>
  );
}

function ServiceChips({ services }: { services: string[] }) {
  const t = useT();
  return (
    <ul className="flex flex-wrap gap-1">
      {services.map((s) => (
        <li
          key={s}
          className="border border-[var(--hairline)] rounded-[2px] px-1.5 py-0.5 font-mono text-[9px] text-[var(--ink-2)]"
        >
          {t(`colombia.d.service.${s}`)}
        </li>
      ))}
    </ul>
  );
}

/** Detail drawer: the trend the table cannot show, and the gaps against what was promised. */
function ShelterDrawer({
  shelter,
  linked,
  onClose,
}: {
  shelter: Shelter | null;
  linked: { households: number; people: number } | undefined;
  onClose: () => void;
}) {
  const t = useT();
  const series = useMemo(() => (shelter ? occupancySeries(shelter) : []), [shelter]);
  const missing = useMemo(() => (shelter ? missingServices(shelter) : []), [shelter]);
  if (!shelter) return null;
  const pct = occupancyPct(shelter);
  const tone = occupancyTone(pct);

  return (
    <MobileSheet open={Boolean(shelter)} onClose={onClose} side="right" title={shelter.shelter_id}>
      <h2 className="text-sm text-[var(--ink)]">{shelter.name}</h2>
      <div className="kicker text-[var(--ink-3)] mt-0.5">
        {shelter.municipality} · {shelter.manager_org}
      </div>

      <div className="grid grid-cols-3 gap-3 mt-4">
        <StatTile label={t("colombia.d.alb.drawer.capacity")} value={shelter.capacity} />
        <StatTile
          label={t("colombia.d.alb.drawer.occupancy")}
          value={shelter.occupancy}
          tone={paint(tone)}
          sub={`${pct.toFixed(0)}%`}
        />
        <StatTile
          label={t("colombia.d.alb.drawer.free")}
          value={Math.max(0, shelter.capacity - shelter.occupancy)}
        />
      </div>

      <section className="mt-5 border-t border-[var(--hairline-2)] pt-3">
        <div className="kicker">{t("colombia.d.alb.drawer.series")}</div>
        <div className="mt-2">
          <Sparkline
            data={series.map((p) => ({ year: p.day, value: p.occupancy }))}
            width={280}
            height={60}
            color="var(--seq-9)"
          />
        </div>
        <ul className="flex flex-wrap gap-2 mt-1.5">
          {series.map((p) => (
            <li key={p.date} className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums">
              {p.date.slice(5)} · {p.occupancy}
            </li>
          ))}
        </ul>
        <p className="text-xs text-[var(--ink-2)] mt-2 leading-relaxed">
          {t("colombia.d.shelter.series_note")}
        </p>
      </section>

      <section className="mt-5 border-t border-[var(--hairline-2)] pt-3">
        <div className="kicker">{t("colombia.d.alb.drawer.services")}</div>
        <div className="mt-2">
          <ServiceChips services={shelter.services} />
        </div>
        <div className="kicker text-[var(--ink-3)] mt-3">{t("colombia.d.alb.drawer.missing")}</div>
        {missing.length === 0 ? (
          <p className="text-xs text-[var(--good)] mt-1">{t("colombia.d.alb.drawer.none_missing")}</p>
        ) : (
          <>
            <ul className="flex flex-wrap gap-1 mt-1">
              {missing.map((s) => (
                <li
                  key={s}
                  className="border border-[var(--warn)]/40 rounded-[2px] px-1.5 py-0.5 font-mono text-[9px] text-[var(--warn)]"
                >
                  {t(`colombia.d.service.${s}`)}
                </li>
              ))}
            </ul>
            <p className="text-xs text-[var(--ink-2)] mt-2 leading-relaxed">
              {t("colombia.d.alb.drawer.missing_note")}
            </p>
          </>
        )}
      </section>

      <section className="mt-5 border-t border-[var(--hairline-2)] pt-3">
        <div className="kicker">{t("colombia.d.alb.drawer.linked")}</div>
        <p className="font-mono text-sm text-[var(--ink)] mt-1 tabular-nums">
          {linked
            ? t("colombia.d.alb.drawer.linked_value", {
                households: linked.households,
                people: linked.people,
              })
            : t("colombia.d.alb.drawer.linked_none")}
        </p>
      </section>
    </MobileSheet>
  );
}

export function ShelterNetwork({
  shelters,
  zones,
  households,
}: {
  shelters: Shelter[];
  zones: AffectedZone[];
  households: DamnificadoHousehold[];
}) {
  const t = useT();
  const num = useNum();
  const [dept, setDept] = useState<string>("todos");
  const [service, setService] = useState<string>("todos");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Shelter | null>(null);

  const stats = useMemo(() => networkStats(shelters), [shelters]);
  const depts = useMemo(() => byDepartment(shelters, zones), [shelters, zones]);
  const linked = useMemo(() => householdsByShelter(households), [households]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return shelters.filter((s) => {
      if (dept !== "todos" && s.dept_code !== dept) return false;
      if (service !== "todos" && !s.services.includes(service)) return false;
      if (!needle) return true;
      return (
        s.name.toLowerCase().includes(needle) ||
        s.municipality.toLowerCase().includes(needle) ||
        s.shelter_id.toLowerCase().includes(needle) ||
        s.manager_org.toLowerCase().includes(needle)
      );
    });
  }, [shelters, dept, service, q]);

  // Grouped by municipality: the unit a coordinator actually commands.
  const groups = useMemo(() => {
    const acc = new Map<string, Shelter[]>();
    for (const s of [...filtered].sort((a, b) => a.municipality.localeCompare(b.municipality, "es"))) {
      const list = acc.get(s.municipality) ?? [];
      list.push(s);
      acc.set(s.municipality, list);
    }
    return [...acc.entries()];
  }, [filtered]);

  const networkTone = occupancyTone(stats.occupancy_pct);

  return (
    <section className="grid gap-4 min-w-0">
      <RevealGroup className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <StatTile label={t("colombia.d.alb.stat.shelters")} value={stats.shelters} primary />
        <StatTile label={t("colombia.d.alb.stat.capacity")} value={num(stats.capacity)} />
        <StatTile
          label={t("colombia.d.alb.stat.occupancy")}
          value={`${stats.occupancy_pct.toFixed(1)}%`}
          sub={t("colombia.d.alb.stat.occupancy_sub", {
            occupancy: num(stats.occupancy),
          })}
          tone={paint(networkTone)}
        />
        <StatTile label={t("colombia.d.alb.stat.free")} value={num(stats.free_places)} />
        <StatTile
          label={t("colombia.d.alb.stat.over")}
          value={stats.over_capacity}
          tone="bad"
          sub={t("colombia.d.alb.stat.crowded_sub", { n: stats.crowded })}
        />
      </RevealGroup>

      <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="kicker">{t("colombia.d.alb.dept.title")}</span>
          <span className="font-mono text-[9px] text-[var(--ink-3)]">
            {t("colombia.d.alb.dept.legend", { warn: OCCUPANCY_WARN_PCT, bad: OCCUPANCY_CRITICAL_PCT })}
          </span>
        </div>
        <ul className="grid gap-2 mt-3">
          {depts.map((d) => {
            const tone = occupancyTone(d.occupancy_pct);
            return (
              <li key={d.dept_code} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-center">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13px] text-[var(--ink)]">{d.dept_name}</span>
                    <span className={`font-mono text-[10px] tabular-nums ${OCCUPANCY_TONE_CLASS[tone]}`}>
                      {d.occupancy_pct.toFixed(0)}%
                    </span>
                  </div>
                  <Bar pct={d.occupancy_pct} tone={paint(tone)} className="mt-1" />
                </div>
                <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums whitespace-nowrap">
                  {num(d.occupancy)} · {d.shelters} {t("colombia.d.alb.dept.shelters")}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("colombia.d.alb.search_placeholder")}
          aria-label={t("colombia.d.alb.search_placeholder")}
          className="flex-1 min-w-[200px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] outline-none"
        />
        <FilterPill active={dept === "todos"} onClick={() => setDept("todos")}>
          {t("colombia.d.alb.filter.all_depts")}
        </FilterPill>
        {depts.map((d) => (
          <FilterPill key={d.dept_code} active={dept === d.dept_code} onClick={() => setDept(d.dept_code)}>
            {d.dept_name}
          </FilterPill>
        ))}
        <select
          value={service}
          onChange={(e) => setService(e.target.value)}
          aria-label={t("colombia.d.alb.filter.service")}
          className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-[11px] font-mono text-[var(--ink-2)] focus:border-[var(--accent)] outline-none"
        >
          <option value="todos">{t("colombia.d.alb.filter.service")}</option>
          {EXPECTED_SERVICES.map((s) => (
            <option key={s} value={s}>
              {t(`colombia.d.service.${s}`)}
            </option>
          ))}
        </select>
        <span className="kicker text-[var(--ink-3)]">
          {t("colombia.d.alb.results", { n: filtered.length, total: shelters.length })}
        </span>
      </div>

      {groups.length === 0 ? (
        <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-8 text-center">
          <div className="kicker text-[var(--ink-3)]">{t("colombia.d.alb.empty_kicker")}</div>
          <p className="text-xs text-[var(--ink-3)] mt-1.5">{t("colombia.d.alb.empty")}</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {groups.map(([municipality, list]) => (
            <div key={municipality} className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)]">
              <div className="flex items-baseline justify-between gap-2 px-4 py-2 border-b border-[var(--hairline-2)]">
                <span className="text-[13px] text-[var(--ink)]">{municipality}</span>
                <span className="font-mono text-[10px] text-[var(--ink-3)]">
                  {t("colombia.d.alb.group_count", { n: list.length })}
                </span>
              </div>
              <ul>
                {list.map((s) => {
                  const link = linked.get(s.shelter_id);
                  return (
                    <li key={s.shelter_id} className="border-t border-[var(--hairline-2)] first:border-t-0">
                      <button
                        type="button"
                        onClick={() => setOpen(s)}
                        className="w-full text-left px-4 py-2.5 grid md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)_auto] gap-3 items-center hover:bg-[var(--paper-2)] transition-colors group"
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
                            {s.name}
                          </div>
                          <div className="kicker text-[var(--ink-3)] truncate">
                            {s.shelter_id} · {s.manager_org}
                          </div>
                        </div>
                        <OccupancyCell shelter={s} />
                        <ServiceChips services={s.services} />
                        <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums whitespace-nowrap">
                          {link ? t("colombia.d.alb.linked_short", { n: link.households }) : "—"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      <ShelterDrawer
        shelter={open}
        linked={open ? linked.get(open.shelter_id) : undefined}
        onClose={() => setOpen(null)}
      />
    </section>
  );
}
