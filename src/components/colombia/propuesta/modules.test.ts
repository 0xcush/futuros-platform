// Tests for the pitch's module map and, more usefully, for the i18n keys the
// two propuesta surfaces build at runtime. Run with `bun test`.
//
// `scripts/check-i18n.mjs` validates every translation call whose key is a
// string literal, but it reports 227 dynamic sites it cannot verify, and these
// two pages are made of them: the key is built from a figure name, a module id,
// a pillar or a section id. A missing key there does not fail the build, it
// renders the raw key string to whoever is reading the brief. So the key
// families are enumerated here and checked against all three locale files.
//
// (The comment above deliberately avoids writing a quoted translation call:
// the gate greps source text, comments included, and would read it as a real
// call site with an unresolvable key.)

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIGURE_ORDER } from "../briefing/compose";
import { PILLARS, PITCH_SECTIONS, SUITE_MODULES } from "./modules";
import { APPLIED_LESSONS, NEXT_CAPABILITIES } from "./referentes";

const I18N = join(import.meta.dir, "..", "..", "..", "i18n");
const LANGS = ["es", "en", "pt"] as const;

const dicts = Object.fromEntries(
  LANGS.map((l) => [
    l,
    JSON.parse(readFileSync(join(I18N, l, "routes-colombia-h.json"), "utf8")) as Record<string, string>,
  ]),
) as Record<(typeof LANGS)[number], Record<string, string>>;

/** Every i18n key the two surfaces compose at runtime rather than write out. */
function dynamicKeys(): string[] {
  const keys: string[] = [];
  for (const f of FIGURE_ORDER) keys.push(`colombia-h.fig.${f}`);
  for (const s of ["anunciado", "en_diseno", "decretado", "operativo", "cumplido"]) {
    keys.push(`colombia-h.status.${s}`);
  }
  for (const c of [
    "emergencia",
    "alivios",
    "fondo",
    "reconstruccion",
    "reactivacion",
    "busqueda",
    "humanitario",
    "institucional",
  ]) {
    keys.push(`colombia-h.cat.${c}`);
  }
  for (const s of ["info", "warn", "critical"]) keys.push(`colombia-h.sev.${s}`);
  for (const m of SUITE_MODULES) keys.push(`colombia-h.mod.${m.id}.name`, `colombia-h.mod.${m.id}.pitch`);
  for (const p of PILLARS) keys.push(`colombia-h.pillar.${p}.name`, `colombia-h.pillar.${p}.body`);
  for (const s of PITCH_SECTIONS) keys.push(`colombia-h.pitch.${s}.kicker`);
  for (const step of ["week1", "week2", "integraciones"]) {
    keys.push(
      `colombia-h.pitch.deploy.${step}.when`,
      `colombia-h.pitch.deploy.${step}.what`,
      `colombia-h.pitch.deploy.${step}.detail`,
    );
  }
  for (const ask of ["datos", "piloto", "patrocinio"]) {
    keys.push(`colombia-h.pitch.ask.${ask}.what`, `colombia-h.pitch.ask.${ask}.detail`);
  }
  for (const l of APPLIED_LESSONS) {
    keys.push(`colombia-h.ref.lesson.${l.id}.insight`, `colombia-h.ref.lesson.${l.id}.feature`);
  }
  for (const c of NEXT_CAPABILITIES) {
    keys.push(`colombia-h.ref.next.${c.id}.title`, `colombia-h.ref.next.${c.id}.detail`);
  }
  return keys;
}

test("every runtime-composed i18n key exists in all three locales", () => {
  const missing: string[] = [];
  for (const key of dynamicKeys()) {
    for (const lang of LANGS) {
      const v = dicts[lang][key];
      if (typeof v !== "string" || !v.trim()) missing.push(`${lang}: ${key}`);
    }
  }
  expect(missing).toEqual([]);
});

test("the module map covers all eleven surfaces of the suite", () => {
  expect(SUITE_MODULES).toHaveLength(11);
  expect(SUITE_MODULES.map((m) => m.id)).toEqual([
    "sala",
    "fondo",
    "verificar",
    "registro",
    "desaparecidos",
    "albergues",
    "logistica",
    "reconstruccion",
    "servicios",
    "briefing",
    "reloj",
  ]);
});

test("every module route is absolute, unique and under /colombia", () => {
  const routes = SUITE_MODULES.map((m) => m.route);
  expect(new Set(routes).size).toBe(routes.length);
  for (const r of routes) expect(r.startsWith("/colombia")).toBe(true);
});

test("all four pillars are represented across the module map", () => {
  const used = new Set(SUITE_MODULES.map((m) => m.pillar));
  for (const p of PILLARS) expect(used.has(p)).toBe(true);
});

/* ── referentes globales ─────────────────────────────────────────────────── */

const initiatives = (
  JSON.parse(
    readFileSync(
      join(import.meta.dir, "..", "..", "..", "..", "public", "data", "colombia", "real", "global-initiatives.json"),
      "utf8",
    ),
  ) as { initiatives: Array<{ id: string; applies_to: string[]; citations: string[] }> }
).initiatives;

test("every module a referente claims to validate is a real suite surface", () => {
  const slugs = new Set(SUITE_MODULES.map((m) => m.id));
  for (const ini of initiatives) {
    expect(ini.applies_to.length).toBeGreaterThan(0);
    expect(ini.citations.length).toBeGreaterThan(0);
    for (const slug of ini.applies_to) expect(slugs.has(slug)).toBe(true);
  }
});

test("applied lessons and next capabilities point at initiatives that exist", () => {
  const ids = new Set(initiatives.map((i) => i.id));
  const slugs = new Set(SUITE_MODULES.map((m) => m.id));
  for (const lesson of APPLIED_LESSONS) {
    expect(lesson.referentes.length).toBeGreaterThan(0);
    for (const ref of lesson.referentes) expect(ids.has(ref)).toBe(true);
    for (const slug of lesson.modules) expect(slugs.has(slug)).toBe(true);
  }
  // Capped at four on purpose: a longer list of things we have not built reads
  // as a roadmap, and the pitch does not promise a roadmap.
  expect(NEXT_CAPABILITIES.length).toBeLessThanOrEqual(4);
  for (const cap of NEXT_CAPABILITIES) expect(ids.has(cap.referente)).toBe(true);
});

test("figure-backed module stats name a real SituationFigures key", () => {
  for (const m of SUITE_MODULES) {
    if (m.stat.kind !== "figure") continue;
    expect(FIGURE_ORDER).toContain(m.stat.key as (typeof FIGURE_ORDER)[number]);
  }
});
