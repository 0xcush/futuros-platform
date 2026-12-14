/**
 * services.ts — shapes and aggregation logic for the infrastructure
 * restoration board (/colombia/servicios).
 *
 * The board consolidates what the bulletins scatter: restoration status per
 * sector (energía, telecom, vías, aeropuertos, acueductos, conectividad de
 * emergencia) and per asset (airport by airport, corridor by corridor).
 *
 * The one design decision that matters: **`sin_datos` is a first-class
 * status**, not an error state. Where no citable source exists for an asset's
 * status, the asset is listed with `sin_datos` and no figure — the share of
 * the board that carries data versus not IS the product. Aggregation
 * functions therefore never fold `sin_datos` into a "worst case" or drop it;
 * they count it and report it.
 *
 * Consumed by the UI, by `scripts/colombia/ingest-services.ts` (which bakes
 * the file this module types), and by `services.test.ts`.
 */

import type { RealFile } from "@/lib/colombia-real-data";

/* ─── Enums ──────────────────────────────────────────────────────────────── */

export const SERVICE_SECTORS = [
  "energia",
  "telecom",
  "vias",
  "aeropuertos",
  "acueductos",
  "conectividad_emergencia",
] as const;
export type ServiceSector = (typeof SERVICE_SECTORS)[number];

/**
 * `restaurado` — service operating (or an emergency service active).
 * `parcial` — degraded / partially restored / operating under restrictions.
 * `critico` — out of service or severely compromised.
 * `sin_datos` — no citable source for this asset's status. Never a guess.
 */
export const SERVICE_STATUSES = ["restaurado", "parcial", "critico", "sin_datos"] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export const SERVICE_SCOPES = [
  "nacional",
  "departamento",
  "municipio",
  "corredor",
  "puerto",
  "aeropuerto",
  "servicio",
] as const;
export type ServiceScope = (typeof SERVICE_SCOPES)[number];

/** What a `pct` figure measures. Restoration and peak outage are not the same axis. */
export const PCT_KINDS = ["restaurado", "afectado_pico"] as const;
export type PctKind = (typeof PCT_KINDS)[number];

/* ─── Row shape ──────────────────────────────────────────────────────────── */

export interface ServiceStatusEntry {
  id: string;
  sector: ServiceSector;
  /** Display name. Proper nouns, kept in Spanish (data, not chrome). */
  name: string;
  scope: ServiceScope;
  /** ICAO code, airports only. */
  icao?: string | null;
  status: ServiceStatus;
  /** 0–100. Present only when a source states a percentage. */
  pct?: number | null;
  /** Required whenever `pct` is present. */
  pct_kind?: PctKind | null;
  /** A load-bearing count from the source (e.g. 203 vías afectadas). */
  stat_value?: number | null;
  stat_label_es?: string | null;
  /** Plain-Spanish caveat/context. Data, not UI copy. */
  note_es: string;
  /** Date the fact is valid for. `null` only for sin_datos rows. */
  as_of: string | null;
  /** Ids into citations-real.json. Non-empty unless status is sin_datos. */
  citations: string[];
}

export type ServicesStatusFile = RealFile<"services", ServiceStatusEntry>;

/* ─── Aggregation ────────────────────────────────────────────────────────── */

export interface SectorSummary {
  sector: ServiceSector;
  total: number;
  counts: Record<ServiceStatus, number>;
  /** Rows whose status is not sin_datos. */
  withData: number;
  /** Rounded share of rows with data, 0–100. 0 for an empty sector. */
  dataSharePct: number;
  /** Latest `as_of` across the sector's cited rows, or null. */
  latestAsOf: string | null;
}

export function summarizeSector(entries: ServiceStatusEntry[], sector: ServiceSector): SectorSummary {
  const rows = entries.filter((e) => e.sector === sector);
  const counts: Record<ServiceStatus, number> = {
    restaurado: 0,
    parcial: 0,
    critico: 0,
    sin_datos: 0,
  };
  let latestAsOf: string | null = null;
  for (const r of rows) {
    counts[r.status] += 1;
    if (r.as_of && (!latestAsOf || r.as_of > latestAsOf)) latestAsOf = r.as_of;
  }
  const withData = rows.length - counts.sin_datos;
  return {
    sector,
    total: rows.length,
    counts,
    withData,
    dataSharePct: rows.length === 0 ? 0 : Math.round((withData / rows.length) * 100),
    latestAsOf,
  };
}

export function summarizeAll(entries: ServiceStatusEntry[]): SectorSummary[] {
  return SERVICE_SECTORS.map((s) => summarizeSector(entries, s));
}

export interface HonestyMeter {
  total: number;
  withData: number;
  sinDatos: number;
  /** Rounded share of rows with data, 0–100. */
  pct: number;
  /** Sectors in which every row is sin_datos. */
  sectorsWithoutData: ServiceSector[];
}

/**
 * The top strip of the board: how much of it is actually sourced.
 *
 * Displaying this number prominently is deliberate — an honest 59% beats an
 * invented 100%, and the gap is the roadmap for the next ingest run.
 */
export function honestyMeter(entries: ServiceStatusEntry[]): HonestyMeter {
  const total = entries.length;
  const sinDatos = entries.filter((e) => e.status === "sin_datos").length;
  const withData = total - sinDatos;
  const sectorsWithoutData = summarizeAll(entries)
    .filter((s) => s.total > 0 && s.withData === 0)
    .map((s) => s.sector);
  return {
    total,
    withData,
    sinDatos,
    pct: total === 0 ? 0 : Math.round((withData / total) * 100),
    sectorsWithoutData,
  };
}

/* ─── Status → token ─────────────────────────────────────────────────────── */

/**
 * Data-status tokens per STYLE_GUIDE §1: good/warn/bad, never the accent.
 * `sin_datos` renders on the neutral scale (no color claim — that's the point).
 */
export function statusVar(status: ServiceStatus): string | null {
  switch (status) {
    case "restaurado":
      return "--good";
    case "parcial":
      return "--warn";
    case "critico":
      return "--bad";
    case "sin_datos":
      return null;
  }
}
