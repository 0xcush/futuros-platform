// Shared fakes for the /investigacion handler tests. No network, no database.
import type { RateLimitOptions, RateLimitResult } from "../http/rate-limit.js";
import type { InvDeps } from "./handler.js";
import { buildPayload, emptyFormState, type FormState, type IaResearchIntakeRecord } from "../research-intake/ia-research-intake.js";
import type { SaveMeta } from "../research-intake/sink.js";
import type { IntakeRecord, InvStore } from "./store.js";

export const ORIGIN = "https://futuros.xyz";
export const PASSWORD = "test-password-not-real";
export const NOW = Date.UTC(2026, 10, 6, 12, 0, 0);

export const ENV: Record<string, string> = {
  INVESTIGACION_PASSWORD: PASSWORD,
  INVESTIGACION_SESSION_SECRET: "x".repeat(40),
  INVESTIGACION_ADMIN_SECRET: "a".repeat(40),
  INVESTIGACION_NOTIFY_EMAIL: "equipo@futuros.xyz",
};

export interface Fakes {
  deps: InvDeps;
  rlKeys: string[];
  limit: Set<string>;
  /** Every record handed to saveOnce (including duplicates), with its meta. */
  saves: Array<{ record: IaResearchIntakeRecord; meta: SaveMeta | undefined }>;
  /** Stored rows by submission_id (exactly once). */
  rows: Map<string, IaResearchIntakeRecord>;
  /** submission_ids whose notified_at is set. */
  notified: Set<string>;
  sent: Array<{ to: string; subject: string; text: string }>;
  setStore: (s: Partial<InvStore>) => void;
  setSend: (ok: boolean) => void;
  clock: { now: number };
}

export function fakes(): Fakes {
  const rlKeys: string[] = [];
  const limit = new Set<string>();
  const saves: Fakes["saves"] = [];
  const rows = new Map<string, IaResearchIntakeRecord>();
  const notified = new Set<string>();
  const sent: Array<{ to: string; subject: string; text: string }> = [];
  const clock = { now: NOW };
  let sendOk = true;
  let store: InvStore = {
    saveOnce: async (record, meta) => {
      saves.push({ record, meta });
      const existing = rows.get(record.submission_id);
      if (existing) return { status: "duplicate", submitted_at: existing.submitted_at };
      rows.set(record.submission_id, record);
      return { status: "saved", submitted_at: record.submitted_at };
    },
    claimNotify: async (id) => {
      if (!rows.has(id) || notified.has(id)) return false;
      notified.add(id);
      return true;
    },
    releaseNotify: async (id) => {
      notified.delete(id);
    },
    list: async () => ({ ok: true, items: [] as IntakeRecord[] }),
    patch: async () => ({ ok: true, found: true }),
  };
  const deps: InvDeps = {
    get store() {
      return store;
    },
    sender: async (msg) => {
      sent.push(msg);
      return sendOk ? { ok: true, id: "m1" } : { ok: false, error: "down" };
    },
    fetchImpl: async () => ({ ok: false, status: 500 }),
    rateLimit: async (key: string, _opts: RateLimitOptions): Promise<RateLimitResult> => {
      rlKeys.push(key);
      const hit = [...limit].some((k) => key.startsWith(k));
      return hit ? { limited: true, retryAfter: 42 } : { limited: false, retryAfter: 0 };
    },
    now: () => clock.now,
    hashIp: async () => "iphash",
    classifyUa: () => "desktop",
  };
  return {
    deps,
    rlKeys,
    limit,
    saves,
    rows,
    notified,
    sent,
    clock,
    setStore: (s) => {
      store = { ...store, ...s };
    },
    setSend: (ok) => {
      sendOk = ok;
    },
  };
}

export function req(path: string, init: { method?: string; body?: unknown; cookie?: string; origin?: string | null; auth?: string } = {}): Request {
  const headers: Record<string, string> = {};
  if (init.origin !== null) headers.origin = init.origin ?? ORIGIN;
  if (init.cookie) headers.cookie = init.cookie;
  if (init.auth) headers.authorization = init.auth;
  let body: string | undefined;
  if (init.body !== undefined) {
    body = typeof init.body === "string" ? init.body : JSON.stringify(init.body);
    headers["content-type"] = "application/json";
  }
  return new Request(`${ORIGIN}${path}`, { method: init.method ?? "GET", headers, body });
}

/** `futuros_inv=<token>` from a Set-Cookie header. */
export function cookieFrom(res: Response): string {
  const sc = res.headers.get("set-cookie") ?? "";
  return sc.split(";")[0]!;
}

export const SUBMISSION_ID = "3f2b8c1e-9a4d-4e7f-8b2a-1c5d6e7f8a9b";

/** A complete intake form, with a distinct marker in every sensitive field. */
export const FULL_STATE: FormState = {
  ...emptyFormState(),
  email: "Ana.Perez@Example.org",
  whatsapp: "+52 (55) 1234-5678",
  country: "MX",
  institution: "Universidad Nacional",
  role: "Investigadora",
  full_name: "Ana Pérez",
  vertical_choice_1: 3,
  vertical_choice_2: 1,
  vertical_choice_3: 9,
  other_verticals: [5],
  availability: "other",
  availability_other: "MARK-availability-other",
  unavailable_dates: "MARK-unavailable-dates",
  rate_basis: "hourly",
  rate_amount: "987,65",
  rate_currency: "CHF",
  publication_format: "both",
  invitees: "MARK-invitees",
  networks: "MARK-networks",
  data_sources: "MARK-data-sources",
  institutional_restrictions: ["irb", "other"],
  restriction_details: "MARK-restriction-details",
};

/** POST body as the landing sends it: the v3 payload plus the envelope (honeypot, lang). */
export function intakeBody(over: Record<string, unknown> = {}, state: FormState = FULL_STATE): Record<string, unknown> {
  return { ...buildPayload(state, SUBMISSION_ID), website: "", lang: "es", ...over };
}
