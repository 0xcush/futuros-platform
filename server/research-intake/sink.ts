// Destination seam for the /investigacion research intake.
//
// POST /api/investigacion/join (server/investigacion/handler.ts) never talks to a
// table directly: it calls `saveOnce(record, meta)` on an IaResearchIntakeSink. In
// production that is the Postgres adapter in server/investigacion/store.ts
// (table investigacion_intake); tests use createMemorySink below.
//
// Contract every adapter must keep:
//   • exactly once per submission_id, atomically: two concurrent saves of the same id
//     store ONE record; the loser gets status "duplicate";
//   • a duplicate returns the ORIGINAL submitted_at (the stored one), so a client retry
//     after a lost response sees the same confirmation as the first attempt;
//   • it throws on failure, and the thrown message never carries record contents (the
//     endpoint may log it, and the record holds personal data).

import type { IaResearchIntakeRecord } from "./ia-research-intake.js";

export type { IaResearchIntakeRecord };

export type SaveStatus = "saved" | "duplicate";

export interface SaveResult {
  status: SaveStatus;
  submitted_at: string;
}

/** Request context stored next to the record. Never part of the validated payload. */
export interface SaveMeta {
  lang: "es" | "en" | "pt";
  /** server/scrape/emit.ts hashIp, never a raw IP. */
  ipHash: string | null;
  uaClass: string | null;
}

export interface IaResearchIntakeSink {
  /** Store `record` once per submission_id. Throws on failure. */
  saveOnce(record: IaResearchIntakeRecord, meta?: SaveMeta): Promise<SaveResult>;
}

// ---- In-memory sink (tests) ------------------------------------------------------

export interface MemorySink extends IaResearchIntakeSink {
  /** Stored records by submission_id (deep copies, as they were saved). */
  readonly records: ReadonlyMap<string, IaResearchIntakeRecord>;
  /** Number of saveOnce calls, including failed and duplicate ones. */
  readonly calls: number;
  /** Make every following saveOnce throw (true) or succeed again (false). */
  setFailing(failing: boolean): void;
}

/** A sink held in process memory, for tests. The check-and-set runs synchronously
 *  inside saveOnce (no await between them), so concurrent saves of one id are as
 *  atomic here as the unique constraint is in Postgres. */
export function createMemorySink(opts: { failing?: boolean } = {}): MemorySink {
  const records = new Map<string, IaResearchIntakeRecord>();
  let failing = opts.failing ?? false;
  let calls = 0;
  return {
    records,
    get calls() {
      return calls;
    },
    setFailing(f: boolean) {
      failing = f;
    },
    async saveOnce(record) {
      calls += 1;
      if (failing) throw new Error("ia-research-intake sink: memory sink failure");
      const existing = records.get(record.submission_id);
      if (existing) return { status: "duplicate", submitted_at: existing.submitted_at };
      records.set(record.submission_id, JSON.parse(JSON.stringify(record)) as IaResearchIntakeRecord);
      return { status: "saved", submitted_at: record.submitted_at };
    },
  };
}
