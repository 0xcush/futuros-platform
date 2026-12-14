import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ONS_LOAD_SOURCE,
  ONS_LOAD_VERSION,
  aggregateOnsSin,
  onsBalancoUrl,
  onsYearsToFetch,
  parseOnsBalancoCsv,
  parseOnsSinHours,
} from "./ons-load";

const AVAILABLE = "2026-09-30T00:00:00.000Z";
const FIXTURE = readFileSync(join(import.meta.dir, "fixtures/ons-balanco-sin-2026-09-27_28.csv"), "utf8");
const HEADER =
  "id_subsistema;nom_subsistema;din_instante;val_gerhidraulica;val_gertermica;val_gereolica;val_gersolar;val_carga;val_intercambio";

test("ONS URL is the exact yearly S3 CSV, not the dataset landing", () => {
  expect(onsBalancoUrl(2026)).toBe(
    "https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/balanco_energia_subsistema_ho/BALANCO_ENERGIA_SUBSISTEMA_2026.csv",
  );
});

test("ONS parser keeps only SIN (trailing-space ids) and dedupes hours", () => {
  const hours = parseOnsSinHours(FIXTURE);
  expect(hours.length).toBe(48);
  expect(hours[0].hour).toBe("2026-09-27 00");
  expect(hours[47].hour).toBe("2026-09-28 23");
  expect(parseOnsSinHours("")).toEqual([]);
  expect(parseOnsSinHours(null)).toEqual([]);
  expect(parseOnsSinHours("foo;bar\n1;2")).toEqual([]);
});

test("ONS fixture → two complete BRA days; real 2026-09-28 values (no month: incomplete)", () => {
  const url = onsBalancoUrl(2026);
  const obs = parseOnsBalancoCsv(FIXTURE, url, AVAILABLE);
  expect(obs.map((o) => o.period)).toEqual(["2026-09-27", "2026-09-28"]);
  const d28 = obs[1];
  expect(d28.iso3).toBe("BRA");
  expect(d28.source).toBe(ONS_LOAD_SOURCE);
  expect(d28.version).toBe(ONS_LOAD_VERSION);
  expect(d28.source_url).toBe(url);
  expect(d28.observation_ts).toBe("2026-09-28T00:00:00.000Z");
  expect(d28.ons_load_mwavg).toBeCloseTo(88914, -1);
  expect(d28.ons_hydro_share_pct).toBeCloseTo(54.0, 0);
  expect(d28.ons_solar_central_share_pct).toBeCloseTo(18.6, 0);
  const sum =
    d28.ons_hydro_share_pct! + d28.ons_thermal_share_pct! + d28.ons_wind_share_pct! + d28.ons_solar_central_share_pct!;
  expect(sum).toBeCloseTo(100, 1);
  expect(d28.ons_wind_solar_share_pct).toBeCloseTo(d28.ons_wind_share_pct! + d28.ons_solar_central_share_pct!, 1);
  expect(obs[0].ons_load_mwavg).toBeCloseTo(76213, -1);
});

test("ONS drops a partial day and a day with a blank value · never extrapolates", () => {
  const lines = FIXTURE.split("\n").filter((l) => l.startsWith("SIN") && l.includes("2026-09-28"));
  const partial = [HEADER, ...lines.slice(0, 23)].join("\n");
  expect(parseOnsBalancoCsv(partial, "u", AVAILABLE)).toEqual([]);
  const blanked = lines.map((l, i) => (i === 5 ? l.replace(/;[^;]*;([^;]*)$/, ";;$1") : l));
  expect(parseOnsBalancoCsv([HEADER, ...blanked].join("\n"), "u", AVAILABLE)).toEqual([]);
});

test("ONS emits a monthly row only when every day of the month is complete", () => {
  const mk = (days: number) => {
    const hours = [];
    for (let d = 1; d <= days; d++) {
      for (let h = 0; h < 24; h++) {
        hours.push({
          hour: `2026-02-${String(d).padStart(2, "0")} ${String(h).padStart(2, "0")}`,
          hydro: 50,
          thermal: 10,
          wind: 20,
          solar: 20,
          load: 100,
        });
      }
    }
    return hours;
  };
  const full = aggregateOnsSin(mk(28), "u", AVAILABLE);
  const month = full.find((o) => o.period === "2026-02");
  expect(month).toBeDefined();
  expect(month!.ons_load_mwavg).toBe(100);
  expect(month!.ons_hydro_share_pct).toBe(50);
  expect(month!.observation_ts).toBe("2026-02-01T00:00:00.000Z");
  const short = aggregateOnsSin(mk(27), "u", AVAILABLE);
  expect(short.some((o) => o.period === "2026-02")).toBe(false);
  expect(short.length).toBe(27);
});

test("ONS fetches the prior year only during Jan–Mar", () => {
  expect(onsYearsToFetch(new Date("2026-02-10T00:00:00Z"))).toEqual([2025, 2026]);
  expect(onsYearsToFetch(new Date("2026-09-30T00:00:00Z"))).toEqual([2026]);
});
