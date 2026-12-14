// Postgres store for the /investigacion research intake (table
// investigacion_intake, migration 0003). saveOnce implements the
// exactly-once sink contract of server/research-intake/sink.ts:
//
//   INSERT ... ON CONFLICT (submission_id) DO NOTHING RETURNING created_at
//   → a row back: saved. No row: the id is already stored, so a second
//     statement reads the ORIGINAL created_at back (duplicate).
//
// The client reuses one submission_id per page session, so a retry after a
// lost response lands on the duplicate branch and gets the same confirmation.
// saveOnce throws on any failure (a missing table on a preview deploy that
// shares the production DATABASE_URL but did not migrate, an unset
// DATABASE_URL, a driver error). Its messages are fixed text: a driver error
// can echo bound parameters, which here are personal data. list/patch never
// throw (ok:false instead). investigacion_applicant (0002) is left untouched.
//
// notified_at: the team heads-up is claimed with one conditional UPDATE
// (notified_at IS NULL → now()), so exactly one request sends it per row,
// whether it is the first attempt or a retry that lands on the duplicate path.

import { sql, type SQL } from "drizzle-orm";
import { intakeAnswers, type IaResearchIntakeRecord } from "../research-intake/ia-research-intake.js";
import type { IaResearchIntakeSink, SaveMeta, SaveResult } from "../research-intake/sink.js";
import type { ApplicantPatch, ApplicantStatus } from "./validate.js";

/** One stored intake, as the admin list and the CSV see it. */
export interface IntakeRecord {
  id: string;
  submissionId: string;
  schemaVersion: string;
  name: string;
  email: string;
  whatsapp: string;
  country: string;
  countryOther: string | null;
  institution: string;
  role: string;
  /** The intake part of the payload (ANSWER_KEYS). */
  answers: Record<string, unknown>;
  lang: string;
  status: ApplicantStatus;
  teamNotes: string | null;
  createdAt: string;
}

export interface InvStore extends IaResearchIntakeSink {
  /**
   * Atomically claim the team heads-up for a stored row: sets notified_at when it
   * is still null and answers true only to the one caller that set it. Used on the
   * new AND the duplicate path, so a row committed by an attempt that then timed
   * out is announced on the retry. Throws on failure (fixed text).
   */
  claimNotify(submissionId: string): Promise<boolean>;
  /** Undo a claim whose heads-up could not be sent, so a later retry may send it. Never throws. */
  releaseNotify(submissionId: string): Promise<void>;
  list(opts: { status?: ApplicantStatus; limit?: number }): Promise<{ ok: boolean; items: IntakeRecord[] }>;
  patch(p: ApplicantPatch): Promise<{ ok: boolean; found: boolean }>;
}

/** Runs one SQL statement and returns its rows. Throws on any error. */
export type SqlExec = (q: SQL) => Promise<Array<Record<string, unknown>>>;

const iso = (d: unknown): string => {
  if (d instanceof Date) return d.toISOString();
  if (typeof d !== "string" || !d) return "";
  const t = Date.parse(d);
  return Number.isNaN(t) ? d : new Date(t).toISOString();
};
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function toAnswers(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      /* fall through */
    }
  }
  return {};
}

function rowToRecord(r: Record<string, unknown>): IntakeRecord {
  return {
    id: String(r.id),
    submissionId: String(r.submission_id ?? ""),
    schemaVersion: String(r.schema_version ?? ""),
    name: String(r.name ?? ""),
    email: String(r.email ?? ""),
    whatsapp: String(r.whatsapp ?? ""),
    country: String(r.country ?? ""),
    countryOther: strOrNull(r.country_other),
    institution: String(r.institution ?? ""),
    role: String(r.role ?? ""),
    answers: toAnswers(r.answers),
    lang: typeof r.lang === "string" && r.lang ? r.lang : "es",
    status: (r.status as ApplicantStatus) ?? "new",
    teamNotes: strOrNull(r.team_notes),
    createdAt: iso(r.created_at),
  };
}

async function run(exec: SqlExec, q: SQL): Promise<Array<Record<string, unknown>>> {
  try {
    return await exec(q);
  } catch {
    throw new Error("investigacion intake store: database error");
  }
}

export function createSqlStore(exec: SqlExec): InvStore {
  return {
    async saveOnce(record: IaResearchIntakeRecord, meta?: SaveMeta): Promise<SaveResult> {
      const answers = JSON.stringify(intakeAnswers(record));
      const inserted = await run(
        exec,
        sql`
        INSERT INTO investigacion_intake
          (submission_id, schema_version, name, email, whatsapp, country, country_other, institution, role,
           answers, lang, ip_hash, ua_class, created_at)
        VALUES
          (${record.submission_id}::uuid, ${record.schema_version}, ${record.full_name}, ${record.email},
           ${record.whatsapp}, ${record.country}, ${record.country_other}, ${record.institution}, ${record.role},
           ${answers}::jsonb, ${meta?.lang ?? "es"}, ${meta?.ipHash ?? null}, ${meta?.uaClass ?? null},
           ${record.submitted_at}::timestamptz)
        ON CONFLICT (submission_id) DO NOTHING
        RETURNING created_at`,
      );
      if (inserted[0]) return { status: "saved", submitted_at: iso(inserted[0].created_at) || record.submitted_at };

      // The id is already stored: report the original timestamp, never a new one.
      const existing = await run(
        exec,
        sql`SELECT created_at FROM investigacion_intake WHERE submission_id = ${record.submission_id}::uuid LIMIT 1`,
      );
      const at = existing[0] ? iso(existing[0].created_at) : "";
      if (!at) throw new Error("investigacion intake store: conflict without a stored row");
      return { status: "duplicate", submitted_at: at };
    },

    async claimNotify(submissionId) {
      const rows = await run(
        exec,
        sql`
        UPDATE investigacion_intake SET notified_at = now()
        WHERE submission_id = ${submissionId}::uuid AND notified_at IS NULL
        RETURNING id`,
      );
      return rows.length > 0;
    },

    async releaseNotify(submissionId) {
      try {
        await exec(sql`UPDATE investigacion_intake SET notified_at = NULL WHERE submission_id = ${submissionId}::uuid`);
      } catch {
        /* best effort: the row simply stays marked as notified */
      }
    },

    async list(opts) {
      const limit = Math.min(Math.max(Math.floor(opts.limit ?? 2000), 1), 5000);
      try {
        const where = opts.status ? sql`WHERE status = ${opts.status}::investigacion_status` : sql``;
        const rows = await exec(sql`
          SELECT id, submission_id, schema_version, name, email, whatsapp, country, country_other, institution, role,
                 answers, lang, status, team_notes, created_at
          FROM investigacion_intake ${where}
          ORDER BY created_at DESC
          LIMIT ${limit}`);
        return { ok: true, items: rows.map(rowToRecord) };
      } catch {
        return { ok: false, items: [] };
      }
    },

    async patch(p) {
      const sets: SQL[] = [];
      if (p.status !== undefined) sets.push(sql`status = ${p.status}::investigacion_status`);
      if (p.teamNotes !== undefined) sets.push(sql`team_notes = ${p.teamNotes || null}`);
      if (!sets.length) return { ok: true, found: false };
      try {
        const rows = await exec(sql`
          UPDATE investigacion_intake SET ${sql.join(sets, sql`, `)}
          WHERE id = ${p.id}::uuid
          RETURNING id`);
        return { ok: true, found: rows.length > 0 };
      } catch {
        return { ok: false, found: false };
      }
    },
  };
}

/** The production store: Neon over HTTP, loaded lazily so importing this file
 *  never needs DATABASE_URL (getDb throws when it is unset, which saveOnce
 *  turns into its fixed "database error"). */
export function pgStore(env: Record<string, string | undefined> = process.env): InvStore {
  return createSqlStore(async (q) => {
    const { getDb } = await import("../db/client.js");
    const res = (await getDb(env).execute(q)) as unknown as { rows?: Array<Record<string, unknown>> };
    return Array.isArray(res?.rows) ? res.rows : [];
  });
}
