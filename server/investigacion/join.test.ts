// /api/investigacion/join: research intake flow (v3), exactly-once storage,
// heads-up notify, admin list/patch, CSV, store. No network, no database.
import { expect, test } from "bun:test";
import { FORM_COPY, SCHEMA_VERSION } from "../research-intake/ia-research-intake.js";
import { handleAccess, handleJoin, JOIN_BODY_MAX, rankedThemeTitles } from "./handler.js";
import { CSV_COLUMNS, csvCell, intakeCsv } from "./csv.js";
import { createSqlStore, type IntakeRecord } from "./store.js";
import { FULL_ANSWERS_LINE, notifySubject, renderNotify } from "./notify.js";
import { splitEnvelope, validatePatch } from "./validate.js";
import { cookieFrom, ENV, fakes, FULL_STATE, intakeBody, NOW, PASSWORD, req, SUBMISSION_ID } from "./test-fixtures.js";

const ADMIN = `Bearer ${ENV.INVESTIGACION_ADMIN_SECRET}`;
const NOW_ISO = new Date(NOW).toISOString();

async function cookie(f: ReturnType<typeof fakes>): Promise<string> {
  return cookieFrom(await handleAccess(req("/api/investigacion/access", { method: "POST", body: { password: PASSWORD } }), ENV, f.deps));
}
const join = (body: unknown, c: string, extra: Parameters<typeof req>[1] = {}) =>
  req("/api/investigacion/join", { method: "POST", body, cookie: c, ...extra });

// ── envelope ────────────────────────────────────────────────────────────────

test("envelope: website and lang are split off; everything else reaches the strict validator", () => {
  const e = splitEnvelope({ ...intakeBody(), lang: "pt" });
  expect(e.ok).toBe(true);
  if (!e.ok) return;
  expect(e.honeypot).toBe(false);
  expect(e.lang).toBe("pt");
  expect("website" in e.payload || "lang" in e.payload).toBe(false);
  expect(e.payload.schema_version).toBe(SCHEMA_VERSION);
  // a JSON "__proto__" key survives as an own key, so validateSubmission still rejects it
  const proto = splitEnvelope(JSON.parse(`{"__proto__":"x","website":""}`));
  expect(proto.ok && Object.prototype.hasOwnProperty.call(proto.payload, "__proto__")).toBe(true);
  expect(splitEnvelope({ ...intakeBody(), lang: "fr" })).toEqual({ ok: false, fields: { lang: "invalid" } });
  expect(splitEnvelope(null).ok).toBe(false);
  expect(splitEnvelope([1]).ok).toBe(false);
  const noLang = splitEnvelope({ ...intakeBody(), lang: undefined });
  expect(noLang.ok && noLang.lang).toBe("es");
});

// ── POST flow ───────────────────────────────────────────────────────────────

test("success: stores once, answers 200 persisted:true duplicate:false, then a heads-up", async () => {
  const f = fakes();
  const res = await handleJoin(join(intakeBody({ lang: "en" }), await cookie(f)), ENV, f.deps);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, persisted: true, duplicate: false, submittedAt: NOW_ISO });
  expect(f.saves).toHaveLength(1);
  const saved = f.saves[0]!;
  expect(saved.record.submission_id).toBe(SUBMISSION_ID);
  expect(saved.record.email).toBe("ana.perez@example.org");
  expect(saved.record.whatsapp).toBe("+525512345678");
  expect(saved.record.submitted_at).toBe(NOW_ISO);
  expect(saved.meta).toEqual({ lang: "en", ipHash: "iphash", uaClass: "desktop" });
  expect(f.sent).toHaveLength(1);
  expect(f.sent[0]!.to).toBe("equipo@futuros.xyz");
  expect(f.sent[0]!.subject).toBe("[Instituto] Nueva postulación: Ana Pérez (MX)");
  expect(f.rlKeys).toContain("inv-join:unknown");
  expect(f.rlKeys).toContain("inv-notify:global");
});

test("a retry with the same submission_id is a duplicate: one row, original timestamp, no second mail", async () => {
  const f = fakes();
  const c = await cookie(f);
  const first = (await (await handleJoin(join(intakeBody(), c), ENV, f.deps)).json()) as { submittedAt: string };
  f.clock.now = NOW + 60_000;
  const res = await handleJoin(join(intakeBody(), c), ENV, f.deps);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, persisted: true, duplicate: true, submittedAt: first.submittedAt });
  expect(f.rows.size).toBe(1);
  expect(f.saves).toHaveLength(2);
  expect(f.sent).toHaveLength(1);
});

test("honeypot: 200 ok persisted:false, nothing stored, nothing sent", async () => {
  const f = fakes();
  const res = await handleJoin(join(intakeBody({ website: "http://spam.example" }), await cookie(f)), ENV, f.deps);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, persisted: false });
  expect(f.saves).toHaveLength(0);
  expect(f.sent).toHaveLength(0);
});

test("without the unlock cookie → 401 locked", async () => {
  const f = fakes();
  const res = await handleJoin(join(intakeBody(), ""), ENV, f.deps);
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ ok: false, error: "locked" });
  expect(f.saves).toHaveLength(0);
});

test("invalid → 400 with the validator's field map; v2 body and unknown keys rejected", async () => {
  const f = fakes();
  const c = await cookie(f);
  const bad = await handleJoin(join(intakeBody({ email: "x" }), c), ENV, f.deps);
  expect(bad.status).toBe(400);
  expect(await bad.json()).toEqual({ ok: false, error: "invalid", fields: { email: FORM_COPY.errors.emailInvalid } });
  const v2 = await handleJoin(join(intakeBody({ schema_version: "ia-research-intake-v2" }), c), ENV, f.deps);
  expect(v2.status).toBe(400);
  const extra = await handleJoin(join(intakeBody({ involvement: "lead" }), c), ENV, f.deps);
  expect(((await extra.json()) as { fields: Record<string, string> }).fields).toEqual({ involvement: FORM_COPY.errors.unknownKey });
  const notObject = await handleJoin(join([1, 2], c), ENV, f.deps);
  expect(notObject.status).toBe(400);
  expect(f.saves).toHaveLength(0);
});

test("bad origin → 403; oversized → 413; rate limited → 429", async () => {
  const f = fakes();
  const c = await cookie(f);
  expect((await handleJoin(join(intakeBody(), c, { origin: "https://evil.example" }), ENV, f.deps)).status).toBe(403);
  expect((await handleJoin(join(intakeBody({ invitees: "x".repeat(JOIN_BODY_MAX) }), c), ENV, f.deps)).status).toBe(413);
  f.limit.add("inv-join:");
  const rl = await handleJoin(join(intakeBody(), c), ENV, f.deps);
  expect(rl.status).toBe(429);
  expect(rl.headers.get("retry-after")).toBe("42");
});

test("the 16 KB cap fits a form with every text field at its limit", async () => {
  const f = fakes();
  const max = intakeBody({
    full_name: "n".repeat(150),
    institution: "i".repeat(160),
    role: "r".repeat(120),
    availability_other: "a".repeat(300),
    unavailable_dates: "d".repeat(2000),
    invitees: "v".repeat(3000),
    networks: "w".repeat(2000),
    data_sources: "s".repeat(2000),
    restriction_details: "x".repeat(2000),
  });
  expect(JSON.stringify(max).length).toBeLessThan(JOIN_BODY_MAX);
  const res = await handleJoin(join(max, await cookie(f)), ENV, f.deps);
  expect(res.status).toBe(200);
});

test("DB failure → 503 not_stored, nothing sent (the client retries with the same id)", async () => {
  const f = fakes();
  f.setStore({
    saveOnce: async () => {
      throw new Error("investigacion intake store: database error");
    },
  });
  const res = await handleJoin(join(intakeBody(), await cookie(f)), ENV, f.deps);
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ ok: false, error: "not_stored" });
  expect(f.sent).toHaveLength(0);
});

test("a hung store times out as 503 not_stored", async () => {
  const f = fakes();
  f.setStore({ saveOnce: () => new Promise(() => {}) });
  const res = await handleJoin(join(intakeBody(), await cookie(f)), ENV, { ...f.deps, storeBudgetMs: 20 });
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ ok: false, error: "not_stored" });
  expect(f.sent).toHaveLength(0);
});

test("a notify failure or the global ceiling never changes the 200", async () => {
  const f = fakes();
  const c = await cookie(f);
  f.setSend(false);
  const down = await handleJoin(join(intakeBody(), c), ENV, f.deps);
  expect(down.status).toBe(200);
  expect(((await down.json()) as { persisted: boolean }).persisted).toBe(true);

  const g = fakes();
  const c2 = await cookie(g);
  g.limit.add("inv-notify:global");
  const shed = await handleJoin(join(intakeBody(), c2), ENV, g.deps);
  expect(await shed.json()).toEqual({ ok: true, persisted: true, duplicate: false, submittedAt: NOW_ISO });
  expect(g.sent).toHaveLength(0);
  expect(g.rows.size).toBe(1);

  const h = fakes();
  const c3 = await cookie(h);
  h.deps.sender = async () => {
    throw new Error("transport exploded");
  };
  expect((await handleJoin(join(intakeBody(), c3), ENV, h.deps)).status).toBe(200);
});

test("late commit: the first attempt commits then times out (503), the retry is a duplicate and sends exactly one heads-up", async () => {
  const f = fakes();
  const c = await cookie(f);
  const base = f.deps.store.saveOnce;
  let hang = true;
  f.setStore({
    saveOnce: async (record, meta) => {
      const out = await base(record, meta); // the row is committed...
      if (hang) await new Promise((r) => setTimeout(r, 60)); // ...but the answer arrives after the budget
      return out;
    },
  });
  const deps = { ...f.deps, storeBudgetMs: 20 };
  const first = await handleJoin(join(intakeBody(), c), ENV, deps);
  expect(first.status).toBe(503);
  expect(await first.json()).toEqual({ ok: false, error: "not_stored" });
  expect(f.rows.size).toBe(1);
  expect(f.sent).toHaveLength(0);
  expect(f.notified.has(SUBMISSION_ID)).toBe(false);
  await new Promise((r) => setTimeout(r, 80)); // let the late save settle

  hang = false;
  const retry = await handleJoin(join(intakeBody(), c), ENV, deps);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({ ok: true, persisted: true, duplicate: true, submittedAt: NOW_ISO });
  expect(f.sent).toHaveLength(1);
  expect(f.sent[0]!.text).toContain(SUBMISSION_ID);
  expect(f.notified.has(SUBMISSION_ID)).toBe(true);

  // a third attempt finds notified_at set: still 200, no second heads-up
  const again = await handleJoin(join(intakeBody(), c), ENV, deps);
  expect(((await again.json()) as { duplicate: boolean }).duplicate).toBe(true);
  expect(f.sent).toHaveLength(1);
  expect(f.rows.size).toBe(1);
});

test("a heads-up that could not be sent releases its claim, so the next duplicate sends it once", async () => {
  const f = fakes();
  const c = await cookie(f);
  f.setSend(false);
  expect((await handleJoin(join(intakeBody(), c), ENV, f.deps)).status).toBe(200);
  expect(f.notified.has(SUBMISSION_ID)).toBe(false);
  f.setSend(true);
  const sentBefore = f.sent.length;
  expect((await handleJoin(join(intakeBody(), c), ENV, f.deps)).status).toBe(200);
  expect(f.sent.length - sentBefore).toBe(1);
  expect(f.notified.has(SUBMISSION_ID)).toBe(true);
  await handleJoin(join(intakeBody(), c), ENV, f.deps);
  expect(f.sent.length - sentBefore).toBe(1);
});

test("a claim that throws never changes the 200 and sends nothing", async () => {
  const f = fakes();
  f.setStore({
    claimNotify: async () => {
      throw new Error("investigacion intake store: database error");
    },
  });
  const res = await handleJoin(join(intakeBody(), await cookie(f)), ENV, f.deps);
  expect(res.status).toBe(200);
  expect(f.sent).toHaveLength(0);
});

// ── heads-up content ────────────────────────────────────────────────────────

test("heads-up carries id, timestamp, name, country and top-3 theme titles, and nothing sensitive", async () => {
  const f = fakes();
  await handleJoin(join(intakeBody(), await cookie(f)), ENV, f.deps);
  const mail = f.sent[0]! as { subject: string; text: string; html?: string };
  const all = `${mail.subject}\n${mail.text}\n${mail.html ?? ""}`;
  const titles = rankedThemeTitles([3, 1, 9]);
  for (const s of [SUBMISSION_ID, NOW_ISO, "Ana Pérez", "MX", ...titles, FULL_ANSWERS_LINE]) expect(mail.text).toContain(s);
  // contact details and every other answer stay out
  for (const s of [
    "ana.perez@example.org",
    "Ana.Perez@Example.org",
    "525512345678",
    "1234-5678",
    "987",
    "CHF",
    "Universidad Nacional",
    "Investigadora",
    "MARK-",
    "irb",
  ]) {
    expect({ needle: s, hit: all.includes(s) }).toEqual({ needle: s, hit: false });
  }
});

test("ranked theme titles come from the landing content, the intake's short labels are the fallback", () => {
  const titles = rankedThemeTitles([3, 1, 9]);
  expect(titles).toHaveLength(3);
  expect(titles[0]).not.toBe("Gobernanza");
  expect(rankedThemeTitles([1, 2, 3, 4])).toHaveLength(3);
});

test("notify subject is one sanitized line", () => {
  const m = renderNotify({
    to: "t@x.org",
    submissionId: SUBMISSION_ID,
    submittedAt: NOW_ISO,
    name: "Ana\r\nBcc: x@y.z",
    country: "other",
    countryOther: "Islas\nX",
    topThemes: ["A", "B"],
  });
  expect(m.subject).toBe("[Instituto] Nueva postulación: Ana Bcc: x@y.z (Islas X)");
  expect(m.subject).not.toMatch(/[\r\n]/);
  expect(notifySubject({ name: "Ana", country: "AR", countryOther: null })).toBe("[Instituto] Nueva postulación: Ana (AR)");
  expect(m.html).toContain("<!doctype html>");
});

// ── admin ───────────────────────────────────────────────────────────────────

const RECORD: IntakeRecord = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  submissionId: SUBMISSION_ID,
  schemaVersion: SCHEMA_VERSION,
  name: "=HYPERLINK(\"http://x\")",
  email: "a@b.org",
  whatsapp: "+525512345678",
  country: "MX",
  countryOther: null,
  institution: "+Uni",
  role: "-rol",
  answers: {
    vertical_choices: [3, 1],
    other_verticals: [5, 6],
    availability: "2to5_week",
    rate_basis: "hourly",
    rate_amount: "25.50",
    rate_currency: "USD",
    publication_format: "both",
    invitees: "@persona, con coma",
    institutional_restrictions: ["irb", "other"],
    restriction_details: "comité",
  },
  lang: "es",
  status: "new",
  teamNotes: "\tx",
  createdAt: "2026-11-06T00:00:00.000Z",
};

test("admin GET without the Bearer → 401 unauthorized (cookie does not count)", async () => {
  const f = fakes();
  const c = await cookie(f);
  for (const auth of [undefined, "Bearer wrong", `Basic ${ENV.INVESTIGACION_ADMIN_SECRET}`]) {
    const res = await handleJoin(req("/api/investigacion/join", { cookie: c, auth }), ENV, f.deps);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  }
  const patch = await handleJoin(req("/api/investigacion/join", { method: "PATCH", body: { id: RECORD.id, status: "contacted" } }), ENV, f.deps);
  expect(patch.status).toBe(401);
});

test("admin GET lists intake items, filters by status, rejects a bad status", async () => {
  const f = fakes();
  const seen: unknown[] = [];
  f.setStore({ list: async (o) => (seen.push(o.status), { ok: true, items: [RECORD] }) });
  const res = await handleJoin(req("/api/investigacion/join?status=contacted", { auth: ADMIN, origin: null }), ENV, f.deps);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { items: IntakeRecord[] };
  expect(body.items).toHaveLength(1);
  expect(body.items[0]!.answers.vertical_choices).toEqual([3, 1]);
  expect(seen).toEqual(["contacted"]);
  expect((await handleJoin(req("/api/investigacion/join?status=bogus", { auth: ADMIN }), ENV, f.deps)).status).toBe(400);
  f.setStore({ list: async () => ({ ok: false, items: [] }) });
  expect((await handleJoin(req("/api/investigacion/join", { auth: ADMIN }), ENV, f.deps)).status).toBe(503);
});

test("admin CSV: attachment, answers flattened into columns, formula guard on = + - @ tab", async () => {
  const f = fakes();
  f.setStore({ list: async () => ({ ok: true, items: [RECORD] }) });
  const res = await handleJoin(req("/api/investigacion/join?format=csv", { auth: ADMIN }), ENV, f.deps);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/csv");
  expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="investigacion-intake-\d{4}-\d{2}-\d{2}\.csv"$/);
  const csv = await res.text();
  const [header, row] = csv.split("\r\n");
  const cols = header!.split(",");
  expect(cols).toEqual([...CSV_COLUMNS]);
  for (const c of ["vertical_choice_1", "vertical_choice_2", "vertical_choice_3", "other_verticals", "rate_amount", "networks", "restriction_details"]) {
    expect(cols).toContain(c);
  }
  expect(cols).not.toContain("answers");
  expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
  expect(csv).toContain(",'+Uni,");
  expect(csv).toContain(",'-rol,");
  expect(csv).toContain(`"'@persona, con coma"`);
  expect(csv).toContain("'\tx");
  expect(row).toContain(",3,1,,5 6,");
  expect(row).toContain(",irb other,");
});

test("csvCell guards every formula lead character, leaves plain text alone", () => {
  expect(csvCell("=1+1")).toBe("'=1+1");
  expect(csvCell("+1")).toBe("'+1");
  expect(csvCell("-1")).toBe("'-1");
  expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  expect(csvCell("\t=1")).toBe("'\t=1");
  expect(csvCell("\r=1")).toBe(`"'\r=1"`);
  expect(csvCell("Ana")).toBe("Ana");
  expect(csvCell(null)).toBe("");
  expect(csvCell(["=a", "b"])).toBe("'=a b");
  expect(intakeCsv([]).split("\r\n")[0]).toContain("id,submission_id,created_at");
});

test("admin PATCH: 200, 400, 404; Bearer is exempt from the origin check", async () => {
  const f = fakes();
  const patch = (body: unknown) => req("/api/investigacion/join", { method: "PATCH", body, auth: ADMIN, origin: "https://elsewhere.example" });
  expect((await handleJoin(patch({ id: RECORD.id, status: "confirmed", teamNotes: "ok" }), ENV, f.deps)).status).toBe(200);
  expect((await handleJoin(patch({ id: "nope", status: "confirmed" }), ENV, f.deps)).status).toBe(400);
  expect((await handleJoin(patch({ id: RECORD.id, status: "bogus" }), ENV, f.deps)).status).toBe(400);
  expect((await handleJoin(patch({ id: RECORD.id, teamNotes: "x".repeat(4001) }), ENV, f.deps)).status).toBe(400);
  expect((await handleJoin(patch({ id: RECORD.id }), ENV, f.deps)).status).toBe(400);
  f.setStore({ patch: async () => ({ ok: true, found: false }) });
  expect((await handleJoin(patch({ id: RECORD.id, status: "declined" }), ENV, f.deps)).status).toBe(404);
  expect(validatePatch({ id: RECORD.id, teamNotes: "" }).ok).toBe(true);
});

// ── store (fake SQL executor; no database) ─────────────────────────────────

const STORED = { ...(() => {
  const b = intakeBody();
  delete b.website;
  delete b.lang;
  return b;
})(), submitted_at: NOW_ISO } as unknown as Parameters<ReturnType<typeof createSqlStore>["saveOnce"]>[0];

test("store saveOnce: INSERT ... ON CONFLICT (submission_id) DO NOTHING; a row back is saved", async () => {
  const texts: string[] = [];
  const store = createSqlStore(async (q) => {
    texts.push(JSON.stringify(q));
    return [{ created_at: new Date(NOW) }];
  });
  expect(await store.saveOnce(STORED, { lang: "es", ipHash: "h", uaClass: "desktop" })).toEqual({ status: "saved", submitted_at: NOW_ISO });
  expect(texts).toHaveLength(1);
  expect(texts[0]).toContain("INSERT INTO investigacion_intake");
  expect(texts[0]).toContain("ON CONFLICT (submission_id) DO NOTHING");
  expect(texts[0]).toContain("::jsonb");
  // answers carry the intake part only
  expect(texts[0]).toContain("MARK-networks");
  expect(texts[0]).not.toContain("investigacion_applicant");
});

test("store saveOnce: a conflict reads the original created_at back (duplicate)", async () => {
  let call = 0;
  const store = createSqlStore(async (q) => {
    call += 1;
    if (call === 1) return [];
    expect(JSON.stringify(q)).toContain("SELECT created_at FROM investigacion_intake");
    return [{ created_at: "2026-11-01 10:00:00+00" }];
  });
  expect(await store.saveOnce(STORED)).toEqual({ status: "duplicate", submitted_at: "2026-11-01T10:00:00.000Z" });
});

test("store claimNotify: one conditional UPDATE on notified_at IS NULL; true only when a row comes back", async () => {
  const texts: string[] = [];
  let rows: Array<Record<string, unknown>> = [{ id: RECORD.id }];
  const store = createSqlStore(async (q) => {
    texts.push(JSON.stringify(q));
    return rows;
  });
  expect(await store.claimNotify(SUBMISSION_ID)).toBe(true);
  expect(texts[0]).toContain("SET notified_at = now()");
  expect(texts[0]).toContain("notified_at IS NULL");
  rows = [];
  expect(await store.claimNotify(SUBMISSION_ID)).toBe(false);
  await store.releaseNotify(SUBMISSION_ID);
  expect(texts[2]).toContain("SET notified_at = NULL");
  const broken = createSqlStore(async () => {
    throw new Error("boom");
  });
  await expect(broken.claimNotify(SUBMISSION_ID)).rejects.toThrow("investigacion intake store: database error");
  expect(await broken.releaseNotify(SUBMISSION_ID)).toBeUndefined();
});

test("store saveOnce throws fixed text (never record data) on a DB error or a conflict without a row", async () => {
  const broken = createSqlStore(async () => {
    throw new Error(`relation "investigacion_intake" does not exist; params: ${FULL_STATE.invitees}`);
  });
  const err = await broken.saveOnce(STORED).catch((e: Error) => e);
  expect(err).toBeInstanceOf(Error);
  expect((err as Error).message).toBe("investigacion intake store: database error");
  const ghost = createSqlStore(async () => []);
  await expect(ghost.saveOnce(STORED)).rejects.toThrow("conflict without a stored row");
  expect(await broken.list({})).toEqual({ ok: false, items: [] });
  expect(await broken.patch({ id: RECORD.id, status: "new" })).toEqual({ ok: false, found: false });
  const { pgStore } = await import("./store.js");
  await expect(pgStore({}).saveOnce(STORED)).rejects.toThrow("investigacion intake store: database error");
});

test("store list maps snake_case rows and a jsonb answers string", async () => {
  const store = createSqlStore(async () => [
    { id: RECORD.id, submission_id: SUBMISSION_ID, schema_version: SCHEMA_VERSION, name: "Ana", email: "a@b.org", whatsapp: "+52",
      country: "MX", country_other: null, institution: "U", role: "R", answers: '{"vertical_choices":[1,4]}', lang: "pt",
      status: "contacted", team_notes: "n", created_at: new Date("2026-11-06T00:00:00Z") },
  ]);
  const { items } = await store.list({ status: "contacted" });
  expect(items[0]).toMatchObject({ answers: { vertical_choices: [1, 4] }, status: "contacted", teamNotes: "n", createdAt: "2026-11-06T00:00:00.000Z", lang: "pt" });
});
