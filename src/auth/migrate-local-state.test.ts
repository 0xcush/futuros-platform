import { expect, test } from "bun:test";
import {
  applyMigrationPlan,
  isPermanentFailure,
  MIGRATED_FLAG_KEY,
  MIGRATION_OWNER_KEY,
  migrateLocalState,
  planMigration,
  type MigrationApi,
  type StorageLike,
} from "./migrate-local-state";

function memStorage(seed: Record<string, string> = {}): StorageLike & { dump(): Record<string, string> } {
  const m = new Map(Object.entries(seed));
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

const http = (status: number) => Object.assign(new Error(String(status)), { status });

function fakeApi(opts: { rejectPrefs?: string[]; failSaved?: Record<string, number>; failPrefs?: number } = {}): MigrationApi & { prefs: unknown[]; saved: Array<{ kind: string; name: string }> } {
  const prefs: unknown[] = [];
  const saved: Array<{ kind: string; name: string }> = [];
  return {
    prefs,
    saved,
    setPreferences: async (entries) => {
      if (opts.failPrefs) throw http(opts.failPrefs);
      prefs.push(...entries);
      const rejected = entries.filter((e) => (opts.rejectPrefs ?? []).includes(e.key)).map((e) => ({ key: e.key, reason: "test" }));
      return { accepted: entries.filter((e) => !rejected.some((r) => r.key === e.key)).map((e) => e.key), rejected };
    },
    createSaved: async (input) => {
      const code = (opts.failSaved ?? {})[input.name];
      if (code) throw http(code);
      saved.push({ kind: input.kind, name: input.name });
    },
  };
}

const FULL = {
  futuros_lang: "pt",
  futuros_ui_prefs: JSON.stringify({ haptics: false, reducedMotionOverride: "on" }),
  futuros_chat_model: "openai/gpt-5.6-sol",
  futuros_atlas_tour_seen: "7",
  futuros_atlas_tour_resume_7: "pilotos",
  futuros_atlas_tour_soft_7: "1",
  futuros_atlas_mobile_coach_seen: "1",
  "futuros-pwa-install-dismissed": "1760000000000",
  "futuros.mercados.watchlist": JSON.stringify(["MEX", "BRA"]),
  "futuros:explorar:views": JSON.stringify([{ name: "Energía", search: { m: "a,b", view: "trend" } }, { name: "Salud", search: {} }]),
  futuros_pilot_compare: JSON.stringify(["p-1", "p-2"]),
  futuros_persona_compare: JSON.stringify(["x1"]),
  futuros_pilots_portfolio_saved: JSON.stringify([{ id: "pf-1", name: "Mi cartera", ids: ["p-1"], saved_at: "2026-10-01T00:00:00.000Z" }]),
  futuros_chat_feedback: "[]",
  futuros_votes_v1: "{}",
  futuros_comments_v1: JSON.stringify([{ email: "a@b.c", text: "hola" }]),
  futuros_comment_gate_v1: JSON.stringify({ email: "a@b.c" }),
  futuros_gate_v1: "1",
  futuros_gate_identity_v1: JSON.stringify({ email: "a@b.c" }),
  "futuros.anon_id": "x",
  "futuros.consenso.id": "anon-x",
};

test("planMigration maps every spec key", () => {
  const plan = planMigration(memStorage(FULL));
  expect(plan.preferences).toEqual([
    { key: "lang", value: "pt" },
    { key: "ui", value: { haptics: false, reducedMotionOverride: "on" } },
    { key: "chat_model", value: "openai/gpt-5.6-sol" },
    { key: "tour", value: { seen_version: "7", resume_at: "pilotos", soft_closed: true, coach_seen_version: "1" } },
    { key: "pwa_install_dismissed", value: 1760000000000 },
  ]);
  expect(plan.saved.map((s) => [s.kind, s.name, s.payload])).toEqual([
    ["watchlist", "", { isos: ["MEX", "BRA"] }],
    ["explore_view", "Energía", { search: { m: "a,b", view: "trend" } }],
    ["explore_view", "Salud", { search: {} }],
    ["compare_pilots", "", { slugs: ["p-1", "p-2"] }],
    ["compare_personas", "", { ids: ["x1"] }],
    ["portfolio", "Mi cartera", { ids: ["p-1"], saved_at: "2026-10-01T00:00:00.000Z" }],
  ]);
  expect(plan.renameOnSuccess.ui).toEqual(["futuros_ui_prefs"]);
  expect(plan.renameOnSuccess.tour).toEqual(["futuros_atlas_mobile_coach_seen"]);
  expect(plan.keptAsBootCache.sort()).toEqual(["futuros_atlas_tour_resume_7", "futuros_atlas_tour_seen", "futuros_atlas_tour_soft_7", "futuros_chat_model", "futuros_lang"]);
  expect(plan.parkAlways).toEqual(["futuros_votes_v1", "futuros_amendments_v1", "futuros.consenso.v1", "futuros_q_votes"]);
  expect(plan.deleteAlways).toContain("futuros_comments_v1");
  expect(plan.deleteAlways).toContain("futuros_comment_gate_v1");
});

test("garbage values are skipped, not thrown", () => {
  const plan = planMigration(memStorage({ futuros_ui_prefs: "{not json", "futuros.mercados.watchlist": JSON.stringify({ nope: 1 }), "futuros-pwa-install-dismissed": "soon" }));
  expect(plan.preferences).toEqual([]);
  expect(plan.saved).toEqual([]);
});

test("applyMigrationPlan: renames accepted keys, drops refused ones, keeps boot caches, deletes email-bearing keys", async () => {
  const st = memStorage(FULL);
  const r = await applyMigrationPlan(planMigration(st), fakeApi({ rejectPrefs: ["ui"], failSaved: { Salud: 400 } }), st);
  const d = st.dump();
  expect(d["futuros_ui_prefs"]).toBeUndefined(); // refused: dropped, not retried forever
  expect(d["futuros_ui_prefs.migrated"]).toBeUndefined();
  expect(d["futuros_atlas_mobile_coach_seen.migrated"]).toBe("1");
  expect(d["futuros_lang"]).toBe("pt"); // boot caches stay
  expect(d["futuros_chat_model"]).toBe("openai/gpt-5.6-sol");
  expect(d["futuros_atlas_tour_seen"]).toBe("7");
  expect(d["futuros:explorar:views"]).toBeUndefined(); // one view refused (400): key retired, not retried
  expect(d["futuros.mercados.watchlist.migrated"]).toBeDefined();
  expect(d["futuros_votes_v1.migrated"]).toBe("{}");
  expect(d["futuros_comments_v1"]).toBeUndefined();
  expect(d["futuros_comments_v1.migrated"]).toBeUndefined(); // deleted, NOT parked
  expect(d["futuros_comment_gate_v1.migrated"]).toBeUndefined();
  expect(d["futuros_gate_v1"]).toBeUndefined();
  expect(d["futuros_chat_feedback"]).toBe("[]");
  expect(JSON.stringify(d)).not.toContain("a@b.c");
  expect(r).toEqual({ preferences: 4, saved: 5, rejected: ["ui", "explore_view:Salud"], retry: false });
});

test("a transient failure keeps the key and asks for a retry", async () => {
  const st = memStorage(FULL);
  const r = await applyMigrationPlan(planMigration(st), fakeApi({ failSaved: { Salud: 503 } }), st);
  expect(r.retry).toBe(true);
  expect(st.getItem("futuros:explorar:views")).not.toBeNull();
  expect(isPermanentFailure(http(400))).toBe(true);
  expect(isPermanentFailure(http(401))).toBe(false);
  expect(isPermanentFailure(http(429))).toBe(false);
  expect(isPermanentFailure(http(500))).toBe(false);
  expect(isPermanentFailure(new Error("network"))).toBe(false);
});

const doc = () => {
  const cookies: string[] = [];
  const d = { cookie: "" };
  Object.defineProperty(d, "cookie", { set: (v: string) => void cookies.push(v), get: () => "" });
  return { d, cookies };
};

test("migrateLocalState runs once per BROWSER and clears the anon cookie (second device / re-run)", async () => {
  const st = memStorage(FULL);
  const api = fakeApi();
  const { d, cookies } = doc();
  expect(await migrateLocalState("u1", api, st, d)).toMatchObject({ preferences: 5, saved: 6, rejected: [], retry: false });
  expect(st.getItem(MIGRATED_FLAG_KEY)).toBe("1");
  expect(st.getItem(MIGRATION_OWNER_KEY)).toBeNull();
  expect(cookies[0]).toContain("futuros_anon_id=;");
  expect(await migrateLocalState("u1", api, st, d)).toBeNull();
  expect(api.saved.length).toBe(6);
});

test("a second account on a shared browser neither inherits nor re-pushes the first account's state", async () => {
  const st = memStorage(FULL);
  const first = fakeApi();
  await migrateLocalState("u1", first, st, doc().d);
  const second = fakeApi();
  expect(await migrateLocalState("u2", second, st, doc().d)).toBeNull();
  expect(second.prefs).toEqual([]);
  expect(second.saved).toEqual([]);
  // nothing of the first account's per-user state is left in the browser to read
  const left = Object.keys(st.dump());
  for (const k of ["futuros.mercados.watchlist", "futuros:explorar:views", "futuros_pilots_portfolio_saved", "futuros_pilot_compare", "futuros_persona_compare", "futuros_comments_v1"]) {
    expect(left).not.toContain(k);
  }
});

test("an unfinished migration stays claimed by its account: another account does not take it over; the owner resumes", async () => {
  const st = memStorage(FULL);
  const flaky = fakeApi({ failSaved: { Salud: 503 } });
  const r1 = await migrateLocalState("u1", flaky, st, doc().d);
  expect(r1?.retry).toBe(true);
  expect(st.getItem(MIGRATED_FLAG_KEY)).toBeNull();
  expect(st.getItem(MIGRATION_OWNER_KEY)).toBe("u1");
  const other = fakeApi();
  expect(await migrateLocalState("u2", other, st, doc().d)).toBeNull();
  expect(other.saved).toEqual([]);
  const resumed = fakeApi();
  const r3 = await migrateLocalState("u1", resumed, st, doc().d);
  expect(r3?.retry).toBe(false);
  expect(resumed.saved.map((s) => s.name)).toEqual(["Energía", "Salud"]);
  expect(st.getItem(MIGRATED_FLAG_KEY)).toBe("1");
});

test("a network failure on preferences retries; no storage -> null", async () => {
  const st = memStorage({ futuros_lang: "en" });
  const r = await migrateLocalState("u1", fakeApi({ failPrefs: 500 }), st, null);
  expect(r?.retry).toBe(true);
  expect(await migrateLocalState("u1", fakeApi(), null, null)).toBeNull();
});
