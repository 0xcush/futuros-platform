// Client submit rules for the /investigacion research intake: double click →
// one request, retries reuse the same submission_id, failures keep the form
// values, 401 asks for the password again, and the confirmation is reached only
// on a 200 with persisted === true. fetch is a stub; nothing touches the network.

import { describe, expect, test } from "bun:test";
import {
  bodyBytes,
  createSubmitter,
  ENDPOINT,
  intakeRequest,
  liveErrors,
  orderedErrors,
  serverFieldErrors,
  type FetchLike,
} from "./intake-submit";
import { splitEnvelope } from "@server/investigacion/validate";
import {
  emptyFormState,
  FORM_COPY,
  INTAKE_BODY_MAX_BYTES,
  LIMITS,
  isUuid,
  validateSubmission,
  type FormState,
} from "@server/research-intake/ia-research-intake";

const ID = "6f1c2b9e-3a4d-4e5f-8a6b-7c8d9e0f1a2b";
const AT = "2026-11-06T10:00:00.000Z";

function validState(): FormState {
  return {
    ...emptyFormState(),
    email: "ana@example.org",
    whatsapp: "+52 55 1234 5678",
    country: "MX",
    institution: "Universidad Nacional",
    role: "Investigadora",
    full_name: "Ana Pérez",
    vertical_choice_1: 3,
    availability: "2to5_week",
    rate_basis: "discuss",
    publication_format: "both",
    institutional_restrictions: ["none"],
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const OK = (duplicate = false) => json(200, { ok: true, persisted: true, duplicate, submittedAt: AT });

interface Call {
  url: string;
  init?: RequestInit;
  body: Record<string, unknown>;
}

/** Stub fetch that records calls and answers from a queue (or a deferred promise). */
function stub(responses: (Response | Error | Promise<Response>)[]) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init, body: init?.body ? JSON.parse(String(init.body)) : {} });
    const r = responses.shift();
    if (r === undefined) throw new Error("unexpected extra request");
    if (r instanceof Error) throw r;
    return r;
  };
  return { fetch, calls };
}

describe("createSubmitter", () => {
  test("a valid state POSTs payload + envelope once and resolves saved", async () => {
    const { fetch, calls } = stub([OK()]);
    const s = createSubmitter({ fetch, submissionId: ID });
    const out = await s.submit(validState(), "pt");
    expect(out).toEqual({ kind: "saved", submission_id: ID, submitted_at: AT, duplicate: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(ENDPOINT);
    expect(ENDPOINT).toBe("/api/investigacion/join");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(calls[0]!.init?.credentials).toBe("same-origin");
    expect(calls[0]!.body.website).toBe("");
    expect(calls[0]!.body.lang).toBe("pt");
    // Once the server splits off the envelope, the rest passes the strict validator.
    const env = splitEnvelope(calls[0]!.body);
    expect(env.ok).toBe(true);
    if (env.ok) expect(validateSubmission(env.payload).ok).toBe(true);
    expect(calls[0]!.body.submission_id).toBe(ID);
    expect(calls[0]!.body.vertical_choices).toEqual([3]);
  });

  test("double click → one request; the second submit is refused as busy", async () => {
    let release!: (r: Response) => void;
    const pending = new Promise<Response>((r) => (release = r));
    const { fetch, calls } = stub([pending]);
    const s = createSubmitter({ fetch, submissionId: ID });
    const first = s.submit(validState(), "es");
    const second = await s.submit(validState(), "es");
    expect(second).toEqual({ kind: "busy" });
    expect(s.inFlight).toBe(true);
    release(OK());
    expect((await first).kind).toBe("saved");
    expect(calls).toHaveLength(1);
    expect(s.inFlight).toBe(false);
  });

  test("ten rapid clicks in the same tick still send one request", async () => {
    const { fetch, calls } = stub([OK()]);
    const s = createSubmitter({ fetch, submissionId: ID });
    const outs = await Promise.all(Array.from({ length: 10 }, () => s.submit(validState(), "es")));
    expect(calls).toHaveLength(1);
    expect(outs.filter((o) => o.kind === "saved")).toHaveLength(1);
    expect(outs.filter((o) => o.kind === "busy")).toHaveLength(9);
  });

  test("retry after a 503 not_stored or a network error reuses the same submission_id", async () => {
    const queue: (Response | Error)[] = [json(503, { ok: false, error: "not_stored" }), new Error("offline"), OK(true)];
    const { fetch, calls } = stub(queue);
    const s = createSubmitter({ fetch });
    const id = s.submissionId;
    expect(isUuid(id)).toBe(true);
    expect((await s.submit(validState(), "es")).kind).toBe("failed");
    expect((await s.submit(validState(), "es")).kind).toBe("failed");
    const third = await s.submit(validState(), "es");
    expect(third.kind).toBe("saved");
    if (third.kind === "saved") expect(third.duplicate).toBe(true);
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((c) => c.body.submission_id))).toEqual(new Set([id]));
    // saved: that id is spent, the next intake gets a fresh one
    expect(s.submissionId).not.toBe(id);
  });

  test("401 → locked (relock prompt), then the same id on the resend", async () => {
    const { fetch, calls } = stub([json(401, { ok: false, error: "locked" }), OK()]);
    const s = createSubmitter({ fetch, submissionId: ID });
    expect(await s.submit(validState(), "es")).toEqual({ kind: "locked" });
    expect((await s.submit(validState(), "es")).kind).toBe("saved");
    expect(calls.map((c) => c.body.submission_id)).toEqual([ID, ID]);
  });

  test("a 400 maps the server's field messages onto form fields", async () => {
    const { fetch } = stub([
      json(400, { ok: false, error: "invalid", fields: { email: "m1", vertical_choices: "m2", schema_version: "m3" } }),
    ]);
    const out = await createSubmitter({ fetch, submissionId: ID }).submit(validState(), "es");
    expect(out).toEqual({ kind: "invalid", errors: { email: "m1", vertical_choice_1: "m2" } });
  });

  test("a 400 with nothing mappable is a plain failure", async () => {
    const { fetch } = stub([json(400, { ok: false, error: "invalid", fields: { schema_version: "x" } })]);
    expect(await createSubmitter({ fetch, submissionId: ID }).submit(validState(), "es")).toEqual({ kind: "failed" });
  });

  test("a failure leaves the caller's state untouched", async () => {
    const { fetch } = stub([json(500, {})]);
    const s = createSubmitter({ fetch, submissionId: ID });
    const state = { ...validState(), unavailable_dates: "  del 20 de diciembre  ", other_verticals: [9, 1] };
    const before = structuredClone(state);
    expect((await s.submit(state, "es")).kind).toBe("failed");
    expect(state).toEqual(before);
  });

  test("two submitters (two page sessions) get different ids", () => {
    const { fetch } = stub([]);
    expect(createSubmitter({ fetch }).submissionId).not.toBe(createSubmitter({ fetch }).submissionId);
  });

  test("an invalid state sends nothing and returns the field errors", async () => {
    const { fetch, calls } = stub([]);
    const s = createSubmitter({ fetch, submissionId: ID });
    const out = await s.submit({ ...validState(), email: "", full_name: "   ", vertical_choice_3: 5 }, "es");
    expect(out.kind).toBe("invalid");
    if (out.kind === "invalid") {
      expect(out.errors.email).toBe(FORM_COPY.errors.emailRequired);
      expect(out.errors.full_name).toBe(FORM_COPY.errors.fullNameRequired);
      expect(out.errors.vertical_choice_2).toBe(FORM_COPY.errors.secondFirst);
    }
    expect(calls).toHaveLength(0);
  });

  describe("confirmation only after a stored row", () => {
    const notSaved: [string, Response | Error][] = [
      ["503 not_stored", json(503, { ok: false, error: "not_stored" })],
      ["503 misconfigured", json(503, { ok: false, error: "server_misconfigured" })],
      ["429 rate limited", json(429, { ok: false })],
      ["403 bad origin", json(403, { ok: false, error: "bad_origin" })],
      ["200 persisted:false", json(200, { ok: true, persisted: false })],
      ["200 persisted missing", json(200, { ok: true })],
      ["200 ok:false", json(200, { ok: false, persisted: true })],
      ["200 persisted:'true' (string)", json(200, { ok: true, persisted: "true" })],
      ["200 not JSON", new Response("<html>login</html>", { status: 200 })],
      ["network error", new Error("Failed to fetch")],
    ];
    for (const [name, res] of notSaved) {
      test(`${name} → failed`, async () => {
        const { fetch } = stub([res]);
        const out = await createSubmitter({ fetch, submissionId: ID }).submit(validState(), "es");
        expect(out).toEqual({ kind: "failed" });
      });
    }

    test("200 persisted:true duplicate counts as saved", async () => {
      const { fetch } = stub([OK(true)]);
      const out = await createSubmitter({ fetch, submissionId: ID }).submit(validState(), "es");
      expect(out.kind).toBe("saved");
      if (out.kind === "saved") expect(out.duplicate).toBe(true);
    });
  });
});

describe("one id per intake: discarded after a save", () => {
  test("two different successful intakes in one page session send two different ids", async () => {
    const { fetch, calls } = stub([OK(), OK()]);
    const s = createSubmitter({ fetch }); // real crypto.randomUUID ids
    const first = await s.submit(validState(), "es");
    const second = await s.submit({ ...validState(), full_name: "Luis Gómez", email: "luis@example.org" }, "es");
    expect(first.kind).toBe("saved");
    expect(second.kind).toBe("saved");
    const ids = calls.map((c) => c.body.submission_id as string);
    expect(ids).toHaveLength(2);
    expect(ids.every(isUuid)).toBe(true);
    expect(ids[0]).not.toBe(ids[1]);
    if (first.kind === "saved" && second.kind === "saved") {
      expect(first.submission_id).toBe(ids[0]!);
      expect(second.submission_id).toBe(ids[1]!);
    }
  });

  test("the id rotates on a saved duplicate too, and only then", async () => {
    const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
    const { fetch, calls } = stub([json(503, { ok: false, error: "not_stored" }), json(401, { ok: false, error: "locked" }), OK(true), OK()]);
    const s = createSubmitter({ fetch, newId: () => ids.shift()! });
    expect((await s.submit(validState(), "es")).kind).toBe("failed");
    expect((await s.submit(validState(), "es")).kind).toBe("locked");
    expect((await s.submit(validState(), "es")).kind).toBe("saved");
    expect(s.submissionId).toBe("22222222-2222-4222-8222-222222222222");
    expect((await s.submit(validState(), "es")).kind).toBe("saved");
    expect(calls.map((c) => c.body.submission_id)).toEqual([
      "11111111-1111-4111-8111-111111111111",
      "11111111-1111-4111-8111-111111111111",
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ]);
  });
});

describe("honeypot", () => {
  test("a filled honeypot reaches the server as website, as typed", async () => {
    const { fetch, calls } = stub([json(200, { ok: true, persisted: false })]);
    const out = await createSubmitter({ fetch, submissionId: ID }).submit(validState(), "es", "http://spam.example");
    expect(calls[0]!.body.website).toBe("http://spam.example");
    const env = splitEnvelope(calls[0]!.body);
    expect(env.ok && env.honeypot).toBe(true);
    // the server's honeypot answer is not a save
    expect(out).toEqual({ kind: "failed" });
  });

  test("an empty honeypot is sent empty", async () => {
    const { fetch, calls } = stub([OK()]);
    await createSubmitter({ fetch, submissionId: ID }).submit(validState(), "es", "");
    expect(calls[0]!.body.website).toBe("");
  });
});

describe("body size", () => {
  test("the client cap is the server's 16 KB, counted in UTF-8 bytes", () => {
    expect(INTAKE_BODY_MAX_BYTES).toBe(16 * 1024);
    expect(bodyBytes("a")).toBe(1);
    expect(bodyBytes("ñ")).toBe(2);
    expect(bodyBytes("€")).toBe(3);
    expect(bodyBytes("\u{1F600}")).toBe(4);
  });

  test("a body over the cap is refused before any request, with no id spent", async () => {
    const { fetch, calls } = stub([]);
    const s = createSubmitter({ fetch, submissionId: ID });
    // within every character LIMIT, but 3 bytes per character pushes it past 16 KB
    const big = { ...validState(), invitees: "€".repeat(LIMITS.invitees), networks: "€".repeat(LIMITS.networks), data_sources: "€".repeat(LIMITS.data_sources) };
    expect(await s.submit(big, "es")).toEqual({ kind: "too_large" });
    expect(calls).toHaveLength(0);
    expect(s.submissionId).toBe(ID);
    expect(s.inFlight).toBe(false);
  });

  test("a body just under the cap is sent", async () => {
    const { fetch, calls } = stub([OK()]);
    const s = createSubmitter({ fetch, submissionId: ID, maxBytes: 4000 });
    const out = await s.submit({ ...validState(), invitees: "a".repeat(2000) }, "es");
    expect(out.kind).toBe("saved");
    expect(bodyBytes(String(calls[0]!.init?.body))).toBeLessThanOrEqual(4000);
  });

  test("a 413 maps to too_large, not the generic retry", async () => {
    const { fetch } = stub([json(413, { ok: false, error: "body_too_large" })]);
    expect(await createSubmitter({ fetch, submissionId: ID }).submit(validState(), "es")).toEqual({ kind: "too_large" });
    const bare = stub([new Response("Payload Too Large", { status: 413 })]);
    expect(await createSubmitter({ fetch: bare.fetch, submissionId: ID }).submit(validState(), "es")).toEqual({ kind: "too_large" });
  });

  test("the too-large message is the agreed copy", () => {
    expect(FORM_COPY.tooLarge).toBe("Tus respuestas son demasiado largas. Acorta los textos más extensos e intenta de nuevo.");
  });
});

test("intakeRequest is the v3 payload plus an empty honeypot and the page language", () => {
  const r = intakeRequest(validState(), ID, "en");
  expect(r.website).toBe("");
  expect(r.lang).toBe("en");
  expect(r.schema_version).toBe("ia-research-intake-v3");
  expect(r.email).toBe("ana@example.org");
  expect(r.whatsapp).toBe("+525512345678");
});

test("serverFieldErrors ignores junk", () => {
  expect(serverFieldErrors(null)).toEqual({});
  expect(serverFieldErrors(["x"])).toEqual({});
  expect(serverFieldErrors({ email: 3, role: "" })).toEqual({});
  expect(serverFieldErrors({ __proto__: "x", role: "r" })).toEqual({ role: "r" });
});

describe("liveErrors (shown while editing, before submit)", () => {
  const E = FORM_COPY.errors;

  test("empty form shows nothing (required messages wait for submit)", () => {
    expect(liveErrors(emptyFormState())).toEqual({});
  });

  test("duplicate in a later slot is flagged on that slot, choices kept", () => {
    const s = { ...emptyFormState(), vertical_choice_1: 4, vertical_choice_2: 4 };
    expect(liveErrors(s)).toEqual({ vertical_choice_2: E.duplicateVertical });
    expect(s.vertical_choice_2).toBe(4);
  });

  test("3ª without 2ª asks for the 2ª", () => {
    const s = { ...emptyFormState(), vertical_choice_1: 1, vertical_choice_3: 2 };
    expect(liveErrors(s)).toEqual({ vertical_choice_2: E.secondFirst });
  });

  test("an other-interest that is also ranked stays checked and is flagged", () => {
    const s = { ...emptyFormState(), vertical_choice_1: 6, other_verticals: [6, 7] };
    expect(liveErrors(s)).toEqual({ other_verticals: E.otherOverlapsRanking });
  });

  test("Ninguna with another restriction is flagged, nothing unchecked", () => {
    const s = { ...emptyFormState(), institutional_restrictions: ["none", "irb"] as FormState["institutional_restrictions"] };
    expect(liveErrors(s)).toEqual({ institutional_restrictions: E.noneExclusive });
    expect(s.institutional_restrictions).toEqual(["none", "irb"]);
  });
});

test("orderedErrors follows the on-page field order (Contacto first)", () => {
  const out = orderedErrors({ institutional_restrictions: "c", full_name: "a", availability: "b", whatsapp: "w", email: "e" });
  expect(out.map((e) => e.key)).toEqual(["email", "whatsapp", "full_name", "availability", "institutional_restrictions"]);
});
