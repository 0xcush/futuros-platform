import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildOnsObservations,
  earUrl,
  enaUrl,
  normalizeSubsystem,
  onsVersion,
  ONS_SOURCE,
  parseEarCsv,
  parseEnaCsv,
  sinEar,
  sinEna,
  windowYears,
} from "./ons-reservoirs";
import { observationKey } from "./types";

// Verbatim excerpts of the live 2026 files (fetched 2026-09-30), no network.
const EAR = readFileSync(join(import.meta.dir, "fixtures/ons-ear-2026-excerpt.csv"), "utf8");
const ENA = readFileSync(join(import.meta.dir, "fixtures/ons-ena-2026-excerpt.csv"), "utf8");
const TS = "2026-09-30T00:00:00.000Z";

test("ons: subsystem ids are trimmed; unknown codes dropped", () => {
  expect(normalizeSubsystem("S ")).toBe("S");
  expect(normalizeSubsystem("N ")).toBe("N");
  expect(normalizeSubsystem("SE")).toBe("SE");
  expect(normalizeSubsystem("SIN")).toBeNull();
  expect(normalizeSubsystem("")).toBeNull();
});

test("ons: EAR parser reads the fixture verbatim", () => {
  const rows = parseEarCsv(EAR);
  expect(rows.length).toBe(8);
  const se = rows.find((r) => r.subsystem === "SE" && r.date === "2026-09-29")!;
  expect(se.ear_pct).toBe(56.6573);
  expect(se.ear_mwmes).toBe(115929.553);
  expect(se.ear_max).toBe(204615.328);
  expect(rows.find((r) => r.subsystem === "S" && r.date === "2026-09-29")!.ear_pct).toBe(84.103);
});

test("ons: ENA parser reads the fixture verbatim", () => {
  const rows = parseEnaCsv(ENA);
  expect(rows.length).toBe(8);
  const s = rows.find((r) => r.subsystem === "S" && r.date === "2026-09-29")!;
  expect(s.ena_mwmed).toBe(40723.238);
  expect(s.ena_pct_mlt).toBe(348.7368);
});

test("ons: parsers drop blank values, bad dates and unknown subsystems (no imputation)", () => {
  const ear = [
    "id_subsistema;nom_subsistema;ear_data;ear_max_subsistema;ear_verif_subsistema_mwmes;ear_verif_subsistema_percentual",
    "SE;SUDESTE;2026-09-29;204615.328;;",
    "XX;FOO;2026-09-29;1;1;100",
    "NE;NORDESTE;not-a-date;1;1;100",
    "NE;NORDESTE;2026-09-29;0;0;0",
  ].join("\n");
  expect(parseEarCsv(ear)).toEqual([]);
  expect(parseEarCsv("")).toEqual([]);
  expect(parseEnaCsv("id_subsistema;ena_data\n")).toEqual([]);
});

test("ons: SIN EAR = Σ verified / Σ max (matches the probe's 61.53% on 2026-09-29)", () => {
  const day = parseEarCsv(EAR).filter((r) => r.date === "2026-09-29");
  const sin = sinEar(day)!;
  expect(sin.ear_pct).toBe(61.53);
  expect(sin.ear_mwmes).toBe(179720.1);
  expect(sin.ear_max_mwmes).toBe(292068.2);
});

test("ons: SIN ENA %MLT is MLT-weighted, not a mean of percentages", () => {
  const day = parseEnaCsv(ENA).filter((r) => r.date === "2026-09-29");
  const sin = sinEna(day)!;
  const mlt = day.reduce((a, r) => a + r.ena_mwmed / (r.ena_pct_mlt / 100), 0);
  const ena = day.reduce((a, r) => a + r.ena_mwmed, 0);
  expect(sin.ena_pct_mlt).toBeCloseTo((ena / mlt) * 100, 2);
  const naiveMean = day.reduce((a, r) => a + r.ena_pct_mlt, 0) / 4;
  expect(Math.abs(sin.ena_pct_mlt - naiveMean)).toBeGreaterThan(1);
});

test("ons: no SIN aggregate when a subsystem is missing", () => {
  const partialEar = parseEarCsv(EAR).filter((r) => r.date === "2026-09-29" && r.subsystem !== "N");
  const partialEna = parseEnaCsv(ENA).filter((r) => r.date === "2026-09-29" && r.subsystem !== "NE");
  expect(sinEar(partialEar)).toBeNull();
  expect(sinEna(partialEna)).toBeNull();
  const obs = buildOnsObservations(partialEar, partialEna, { availableTs: TS });
  expect(obs.some((o) => o.subsystem === "SIN")).toBe(false);
  expect(obs.length).toBe(6); // 3 EAR + 3 ENA subsystem rows, nothing invented
});

test("ons: observations are BRA-only, keys unique, each row cites one exact yearly CSV", () => {
  const obs = buildOnsObservations(parseEarCsv(EAR), parseEnaCsv(ENA), { availableTs: TS });
  expect(obs.length).toBe(2 * (4 + 4 + 2)); // per day: 4 EAR + 4 ENA + SIN EAR + SIN ENA
  expect(new Set(obs.map((o) => o.iso3))).toEqual(new Set(["BRA"]));
  expect(obs.every((o) => o.source === ONS_SOURCE)).toBe(true);
  expect(new Set(obs.map(observationKey)).size).toBe(obs.length);
  for (const o of obs) {
    if (o.version.startsWith("ons-ear-")) {
      expect(o.source_url).toBe(earUrl(2026));
      expect(o.ena_pct_mlt).toBeUndefined();
    } else {
      expect(o.source_url).toBe(enaUrl(2026));
      expect(o.ear_pct).toBeUndefined();
    }
  }
  const sin = obs.find((o) => o.period === "2026-09-29" && o.version === onsVersion("ear", "SIN"))!;
  expect(sin.ear_pct).toBe(61.53);
  expect(sin.observation_ts).toBe("2026-09-29T00:00:00.000Z");
});

test("ons: since filter drops older days", () => {
  const obs = buildOnsObservations(parseEarCsv(EAR), parseEnaCsv(ENA), { availableTs: TS, since: "2026-09-29" });
  expect(new Set(obs.map((o) => o.period))).toEqual(new Set(["2026-09-29"]));
});

test("ons: URL builders point at the yearly S3 files; window spans a year boundary", () => {
  expect(earUrl(2026)).toBe(
    "https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/ear_subsistema_di/EAR_DIARIO_SUBSISTEMA_2026.csv",
  );
  expect(enaUrl(2025)).toBe(
    "https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/ena_subsistema_di/ENA_DIARIO_SUBSISTEMA_2025.csv",
  );
  expect(windowYears(new Date("2026-09-30T00:00:00Z"))).toEqual([2026]);
  expect(windowYears(new Date("2026-02-01T00:00:00Z"))).toEqual([2025, 2026]);
});
