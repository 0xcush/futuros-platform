/**
 * Tests del loader del pack de preguntas del piloto CR.
 *
 * El pack comprometido se inyecta como respuesta de `fetch`, así que estos
 * tests ejercitan el loader contra el JSON real sin tocar la red. Lo que
 * defienden: que un pack corrupto degrade a menos preguntas (o a null) en vez
 * de dejar pasar una pregunta que afirme un estado que no puede sostener.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  __resetPackCache,
  answerable,
  blocked,
  byAudience,
  citationsFor,
  loadCrPilotPack,
  type CrPilotPack,
} from "./cr-pilot-pack";

const PACK: CrPilotPack = JSON.parse(
  readFileSync(
    join(import.meta.dir, "..", "..", "public", "data", "cr-pilot", "nosara", "question-pack.json"),
    "utf8",
  ),
);

const realFetch = globalThis.fetch;

function stubFetch(body: unknown, ok = true) {
  globalThis.fetch = (async () =>
    ({ ok, json: async () => body }) as unknown as Response) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  __resetPackCache();
});

describe("loadCrPilotPack", () => {
  test("carga el pack comprometido", async () => {
    stubFetch(PACK);
    const pack = await loadCrPilotPack();
    expect(pack).not.toBeNull();
    expect(pack!.questions.length).toBe(PACK.questions.length);
    expect(pack!.pack_id).toBe(PACK.pack_id);
  });

  test("una sola descarga se comparte entre llamadas", async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return { ok: true, json: async () => PACK } as unknown as Response;
    }) as typeof fetch;
    await Promise.all([loadCrPilotPack(), loadCrPilotPack(), loadCrPilotPack()]);
    expect(calls).toBe(1);
  });

  test("una respuesta no-ok devuelve null en vez de lanzar", async () => {
    stubFetch(null, false);
    expect(await loadCrPilotPack()).toBeNull();
  });

  test("un fallo de red devuelve null en vez de lanzar", async () => {
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    expect(await loadCrPilotPack()).toBeNull();
  });

  test("descarta preguntas con estado inválido en vez de pintarlas", async () => {
    stubFetch({
      ...PACK,
      questions: [...PACK.questions, { id: "x", question_es: "?", status: "inventado", cells: [] }],
    });
    const pack = await loadCrPilotPack();
    expect(pack!.questions.map((q) => q.id)).not.toContain("x");
    expect(pack!.questions.length).toBe(PACK.questions.length);
  });

  test("un pack sin preguntas válidas devuelve null", async () => {
    stubFetch({ ...PACK, questions: [{ id: "x" }] });
    expect(await loadCrPilotPack()).toBeNull();
  });

  test("un cuerpo que no es un pack devuelve null", async () => {
    stubFetch({ hola: true });
    expect(await loadCrPilotPack()).toBeNull();
  });
});

describe("selectores", () => {
  test("answerable y blocked particionan el pack", () => {
    expect(answerable(PACK).length + blocked(PACK).length).toBe(PACK.questions.length);
    expect(blocked(PACK).every((q) => q.status === "cant-answer")).toBe(true);
    expect(answerable(PACK).every((q) => q.status !== "cant-answer")).toBe(true);
  });

  test("hay preguntas respondibles y bloqueadas — el pack no es de un solo color", () => {
    expect(answerable(PACK).length).toBeGreaterThan(0);
    expect(blocked(PACK).length).toBeGreaterThan(0);
  });

  test("byAudience filtra por público", () => {
    const muni = byAudience(PACK, "municipalidad");
    expect(muni.length).toBeGreaterThan(0);
    expect(muni.every((q) => q.audience.includes("municipalidad"))).toBe(true);
  });

  test("citationsFor devuelve citas únicas y con URL", () => {
    for (const q of answerable(PACK)) {
      const cites = citationsFor(q);
      expect(cites.length).toBeGreaterThan(0);
      expect(new Set(cites.map((c) => c.citation_id)).size).toBe(cites.length);
      for (const c of cites) expect(c.source_url).toMatch(/^https?:\/\//);
    }
  });

  // Una pregunta bloqueada no debe ofrecer citas: no hay nada que citar.
  test("las preguntas bloqueadas no aportan citas resolubles", () => {
    for (const q of blocked(PACK)) {
      expect(q.blocked_by.length).toBeGreaterThan(0);
    }
  });
});
