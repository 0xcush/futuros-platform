/**
 * Local types for /colombia/reloj — the technology-promise clock.
 *
 * The file they describe, `public/data/colombia/real/promesas-tecnologicas.json`,
 * lives on the real data: every row is a commitment transcribed verbatim from a
 * published government artifact and carries citation ids into
 * `citations-real.json`. Nothing here is synthetic, so the page mounts no
 * DemoBanner — the accountability claim is only as strong as that invariant.
 */

/**
 * The five states a published commitment can be in, as facts, not judgment:
 *
 *   `cumplido`        — delivered, verifiably.
 *   `en_curso`        — something is actually running (its caveats live in the
 *                       status note, e.g. Ana IA on a vendor domain).
 *   `sin_instrumento` — announced, but no decree/contract/act orders it.
 *   `sin_fecha`       — announced with no date at all (Gobierno Vitrina).
 *   `vencido`         — the announced date passed without delivery.
 */
export type PromiseStatus =
  | "cumplido"
  | "en_curso"
  | "sin_instrumento"
  | "sin_fecha"
  | "vencido";

export interface TechPromise {
  id: string;
  /** Short label for the timeline row. Spanish official naming. */
  title_es: string;
  /** Verbatim quote where the source has one; null where it does not. */
  quote_es: string | null;
  /** Assigned owner, or the literal "sin responsable asignado". */
  owner: string;
  /** ISO date the commitment was announced (clock items anchor on 2026-08-07). */
  announced_at: string;
  /** ISO due date, or null when the government announced none. */
  due_date: string | null;
  status: PromiseStatus;
  /** The cited, editorial-free state of the commitment at the cut-off. */
  status_note_es: string;
  /** Ids into public/data/colombia/citations-real.json. Never empty. */
  citations: string[];
}

/** Envelope matching the real-data shape (`RealFileMeta` + `promises`). */
export interface TechPromisesFile {
  synthetic: false;
  generated_at: string;
  source_note: string;
  count: number;
  citations: string[];
  ingest: {
    status: string;
    endpoints: string[];
    retrieved_at: string;
    note: string;
  };
  promises: TechPromise[];
}
