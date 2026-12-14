// One-time migration of per-browser localStorage into the signed-in user's
// workspace. Pure planning + injected API so bun:test covers the
// mapping with no DOM and no network.
//
// Safety properties (each pinned by migrate-local-state.test.ts):
//  - every write is insert-if-absent (`if_absent`): a fresh device's empty or
//    stale local state can never overwrite what the account already holds;
//  - a browser is migrated ONCE, by the first account that signs in on it; a
//    second account on a shared browser neither inherits nor re-pushes that
//    state, and the local copies are gone (renamed or removed) afterwards;
//  - a key the server REFUSED (tampered or oversized) is dropped, not retried
//    forever; a transient failure (network, 5xx, 401, 429) leaves the claim and
//    the key in place so the same account resumes on its next boot;
//  - keys that hold plaintext emails (comment gate, comments) are deleted, not
//    parked as `.migrated`.

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MigrationApi {
  setPreferences(entries: Array<{ key: string; value: unknown }>): Promise<{ accepted: string[]; rejected: Array<{ key: string; reason: string }> }>;
  createSaved(input: { kind: string; name: string; payload: unknown }): Promise<unknown>;
}

export interface PlannedSaved {
  kind: "watchlist" | "explore_view" | "compare_pilots" | "compare_personas" | "portfolio";
  name: string;
  payload: unknown;
  localKey: string;
}

export interface MigrationPlan {
  preferences: Array<{ key: string; value: unknown }>;
  saved: PlannedSaved[];
  /** preference key -> local keys renamed once the server accepted that key */
  renameOnSuccess: Record<string, string[]>;
  /** Boot caches: posted to the account but kept (the i18n provider, the tour
   *  and the chat model read them synchronously before any session fetch). */
  keptAsBootCache: string[];
  /** civic keys: never migrated (cannot be attributed), parked as .migrated */
  parkAlways: string[];
  /** keys that hold plaintext emails or identity leftovers: always removed */
  deleteAlways: string[];
}

export interface MigrationResult {
  preferences: number;
  saved: number;
  /** Refused by the server (permanent): dropped locally. */
  rejected: string[];
  /** Hit a transient failure: the claim stays so this account retries next boot. */
  retry: boolean;
}

/** Set once any account has completed the migration on this browser. */
export const MIGRATED_FLAG_KEY = "futuros_workspace_migrated_v2";
/** The account that claimed this browser's migration while it is unfinished. */
export const MIGRATION_OWNER_KEY = "futuros_workspace_migration_owner";
export const MIGRATED_SUFFIX = ".migrated";

const KEYS = {
  lang: "futuros_lang",
  ui: "futuros_ui_prefs",
  chatModel: "futuros_chat_model",
  tourSeen: "futuros_atlas_tour_seen",
  tourResume: "futuros_atlas_tour_resume_7",
  tourSoft: "futuros_atlas_tour_soft_7",
  coach: "futuros_atlas_mobile_coach_seen",
  pwa: "futuros-pwa-install-dismissed",
  watchlist: "futuros.mercados.watchlist",
  views: "futuros:explorar:views",
  pilotCompare: "futuros_pilot_compare",
  personaCompare: "futuros_persona_compare",
  portfolios: "futuros_pilots_portfolio_saved",
} as const;

const PARK_ALWAYS = ["futuros_votes_v1", "futuros_amendments_v1", "futuros.consenso.v1", "futuros_q_votes"];
const DELETE_ALWAYS = [
  "futuros_comments_v1",
  "futuros_comment_gate_v1",
  "futuros_gate_v1",
  "futuros_gate_identity_v1",
  "futuros.anon_id",
  "futuros.consenso.id",
];

function read(storage: StorageLike, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function readJson(storage: StorageLike, key: string): unknown {
  const raw = read(storage, key);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function strArray(v: unknown): string[] | null {
  return Array.isArray(v) && v.every((x) => typeof x === "string") ? v : null;
}

export function planMigration(storage: StorageLike): MigrationPlan {
  const preferences: MigrationPlan["preferences"] = [];
  const renameOnSuccess: Record<string, string[]> = { lang: [], ui: [], chat_model: [], tour: [], pwa_install_dismissed: [] };
  const keptAsBootCache: string[] = [];
  const saved: PlannedSaved[] = [];

  const lang = read(storage, KEYS.lang);
  if (lang === "es" || lang === "en" || lang === "pt") preferences.push({ key: "lang", value: lang });

  const ui = readJson(storage, KEYS.ui);
  if (ui && typeof ui === "object" && !Array.isArray(ui)) {
    const u = ui as Record<string, unknown>;
    const value: Record<string, unknown> = {};
    if (typeof u.haptics === "boolean") value.haptics = u.haptics;
    if (u.reducedMotionOverride === "system" || u.reducedMotionOverride === "on" || u.reducedMotionOverride === "off") value.reducedMotionOverride = u.reducedMotionOverride;
    preferences.push({ key: "ui", value });
    renameOnSuccess.ui.push(KEYS.ui);
  }

  const chatModel = read(storage, KEYS.chatModel);
  if (chatModel) preferences.push({ key: "chat_model", value: chatModel }); // boot cache: kept

  const seen = read(storage, KEYS.tourSeen);
  const resume = read(storage, KEYS.tourResume);
  const soft = read(storage, KEYS.tourSoft);
  const coach = read(storage, KEYS.coach);
  if (seen !== null || resume !== null || soft !== null || coach !== null) {
    const value: Record<string, unknown> = {};
    if (seen && /^[0-9]{1,8}$/.test(seen)) value.seen_version = seen;
    if (resume !== null) value.resume_at = resume;
    if (soft !== null) value.soft_closed = soft === "1";
    if (coach && /^[0-9]{1,8}$/.test(coach)) value.coach_seen_version = coach;
    preferences.push({ key: "tour", value });
    if (coach !== null) renameOnSuccess.tour.push(KEYS.coach);
  }

  const pwa = read(storage, KEYS.pwa);
  if (pwa !== null && /^[0-9]{1,16}$/.test(pwa)) {
    preferences.push({ key: "pwa_install_dismissed", value: Number(pwa) });
    renameOnSuccess.pwa_install_dismissed.push(KEYS.pwa);
  }

  const watch = strArray(readJson(storage, KEYS.watchlist));
  if (watch) saved.push({ kind: "watchlist", name: "", payload: { isos: watch }, localKey: KEYS.watchlist });

  const views = readJson(storage, KEYS.views);
  if (Array.isArray(views)) {
    for (const v of views) {
      if (v && typeof v === "object" && typeof (v as { name?: unknown }).name === "string") {
        const search = (v as { search?: unknown }).search;
        saved.push({ kind: "explore_view", name: (v as { name: string }).name, payload: { search: search && typeof search === "object" ? search : {} }, localKey: KEYS.views });
      }
    }
  }

  const pilots = strArray(readJson(storage, KEYS.pilotCompare));
  if (pilots) saved.push({ kind: "compare_pilots", name: "", payload: { slugs: pilots }, localKey: KEYS.pilotCompare });
  const personas = strArray(readJson(storage, KEYS.personaCompare));
  if (personas) saved.push({ kind: "compare_personas", name: "", payload: { ids: personas }, localKey: KEYS.personaCompare });

  const portfolios = readJson(storage, KEYS.portfolios);
  if (Array.isArray(portfolios)) {
    for (const p of portfolios) {
      const pf = p as { name?: unknown; ids?: unknown; saved_at?: unknown };
      const ids = strArray(pf?.ids);
      if (pf && typeof pf.name === "string" && ids) {
        saved.push({ kind: "portfolio", name: pf.name, payload: { ids, saved_at: typeof pf.saved_at === "string" ? pf.saved_at : new Date(0).toISOString() }, localKey: KEYS.portfolios });
      }
    }
  }

  // Posted but kept: read synchronously at boot, before any session fetch.
  for (const k of [KEYS.lang, KEYS.chatModel, KEYS.tourSeen, KEYS.tourResume, KEYS.tourSoft]) if (read(storage, k) !== null) keptAsBootCache.push(k);

  return { preferences, saved, renameOnSuccess, keptAsBootCache, parkAlways: [...PARK_ALWAYS], deleteAlways: [...DELETE_ALWAYS] };
}

function rename(storage: StorageLike, key: string): void {
  try {
    const v = storage.getItem(key);
    if (v === null) return;
    storage.setItem(key + MIGRATED_SUFFIX, v);
    storage.removeItem(key);
  } catch {
    /* storage unavailable: nothing to rename */
  }
}

function remove(storage: StorageLike, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/** A refusal that retrying cannot fix (validation, too large). */
export function isPermanentFailure(e: unknown): boolean {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429;
}

export async function applyMigrationPlan(plan: MigrationPlan, api: MigrationApi, storage: StorageLike): Promise<MigrationResult> {
  const rejected: string[] = [];
  let preferences = 0;
  let saved = 0;
  let retry = false;

  if (plan.preferences.length) {
    try {
      const r = await api.setPreferences(plan.preferences);
      preferences = r.accepted.length;
      for (const key of r.accepted) for (const local of plan.renameOnSuccess[key] ?? []) rename(storage, local);
      for (const rj of r.rejected) {
        rejected.push(rj.key);
        for (const local of plan.renameOnSuccess[rj.key] ?? []) remove(storage, local); // refused: drop, do not retry forever
      }
    } catch (e) {
      if (isPermanentFailure(e)) rejected.push("preferences");
      else retry = true;
    }
  }

  const failedKeys = new Set<string>(); // transient: keep for the next boot
  for (const item of plan.saved) {
    try {
      await api.createSaved({ kind: item.kind, name: item.name, payload: item.payload });
      saved++;
    } catch (e) {
      if (isPermanentFailure(e)) rejected.push(`${item.kind}:${item.name}`);
      else {
        failedKeys.add(item.localKey);
        retry = true;
      }
    }
  }
  for (const local of new Set(plan.saved.map((s) => s.localKey))) {
    if (!failedKeys.has(local)) rename(storage, local);
  }

  for (const k of plan.parkAlways) rename(storage, k);
  for (const k of plan.deleteAlways) remove(storage, k);
  return { preferences, saved, rejected, retry };
}

/** Runs at most once per browser. Returns null when this browser is already
 *  migrated or another account holds the unfinished claim. */
export async function migrateLocalState(
  userId: string,
  api: MigrationApi,
  storage: StorageLike | null = typeof localStorage === "undefined" ? null : localStorage,
  cookieDoc: { cookie: string } | null = typeof document === "undefined" ? null : document,
): Promise<MigrationResult | null> {
  if (!storage) return null;
  if (read(storage, MIGRATED_FLAG_KEY) !== null) return null;
  const owner = read(storage, MIGRATION_OWNER_KEY);
  if (owner !== null && owner !== userId) return null; // another account's unfinished migration
  try {
    storage.setItem(MIGRATION_OWNER_KEY, userId);
  } catch {
    return null; // cannot claim: do not migrate
  }

  const result = await applyMigrationPlan(planMigration(storage), api, storage);
  if (cookieDoc) {
    try {
      cookieDoc.cookie = "futuros_anon_id=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax";
    } catch {
      /* ignore */
    }
  }
  if (!result.retry) {
    try {
      storage.setItem(MIGRATED_FLAG_KEY, "1");
      storage.removeItem(MIGRATION_OWNER_KEY);
    } catch {
      /* ignore */
    }
  }
  return result;
}
