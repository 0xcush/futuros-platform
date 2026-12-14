// CSV export of research intakes for the team (GET /api/investigacion/join?format=csv,
// Bearer INVESTIGACION_ADMIN_SECRET). The `answers` jsonb is flattened into one
// column per answer key: vertical_choices becomes vertical_choice_1..3, other
// arrays are space-joined.
//
// Spreadsheet formula guard: any cell that starts with = + - @ or a tab / CR
// is prefixed with a single quote, so Excel / Sheets render it as text instead
// of evaluating applicant input (CSV injection).

import { ANSWER_KEYS } from "../research-intake/ia-research-intake.js";
import type { IntakeRecord } from "./store.js";

const ANSWER_COLUMNS: readonly string[] = ANSWER_KEYS.flatMap((k) =>
  k === "vertical_choices" ? ["vertical_choice_1", "vertical_choice_2", "vertical_choice_3"] : [k],
);

export const CSV_COLUMNS: readonly string[] = [
  "id",
  "submission_id",
  "created_at",
  "status",
  "schema_version",
  "lang",
  "name",
  "email",
  "whatsapp",
  "country",
  "country_other",
  "institution",
  "role",
  ...ANSWER_COLUMNS,
  "team_notes",
];

export function csvCell(value: unknown): string {
  let s = value == null ? "" : Array.isArray(value) ? value.join(" ") : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function answerCells(answers: Record<string, unknown>): unknown[] {
  const out: unknown[] = [];
  for (const k of ANSWER_KEYS) {
    const v = answers[k];
    if (k === "vertical_choices") {
      const arr = Array.isArray(v) ? v : [];
      out.push(arr[0] ?? null, arr[1] ?? null, arr[2] ?? null);
    } else {
      out.push(v ?? null);
    }
  }
  return out;
}

export function intakeCsv(items: IntakeRecord[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const r of items) {
    const row: unknown[] = [
      r.id,
      r.submissionId,
      r.createdAt,
      r.status,
      r.schemaVersion,
      r.lang,
      r.name,
      r.email,
      r.whatsapp,
      r.country,
      r.countryOther,
      r.institution,
      r.role,
      ...answerCells(r.answers),
      r.teamNotes,
    ];
    lines.push(row.map(csvCell).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}
