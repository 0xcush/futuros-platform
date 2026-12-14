// Server-render smoke test: every kit component renders with the placeholder
// fixture. A .ts file (tsconfig excludes **/*.test.ts), so createElement, not JSX.
import { test, expect } from "bun:test";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import fixture from "./__fixtures__/content.es.json";
import type { InstitutoContent } from "@/lib/instituto-content";
import { CeremonyRing } from "./CeremonyRing";
import { GateForm } from "./GateForm";
import { GapGauge } from "./GapGauge";
import { ThemeList, ThemeRing } from "./ThemeRing";
import { Flywheel, FlywheelRing } from "./FlywheelRing";
import { CycleStrip } from "./CycleStrip";
import { TimelineAxis } from "./TimelineAxis";
import { IntakeForm, verticalLabels } from "./IntakeForm";
import { GridField } from "./GridField";
import { createSubmitter } from "./intake-submit";
import { emptyFormState, FORM_COPY, VERTICALS } from "@server/research-intake/ia-research-intake";

const c = fixture as unknown as InstitutoContent;
const noop = () => {};
const submitter = createSubmitter({
  fetch: async () => {
    throw new Error("no network in tests");
  },
  submissionId: "3f2b8c1e-9a4d-4e7f-8b2a-1c5d6e7f8a9b",
});
const intake = (lang: "es" | "en" | "pt", over: Partial<ReturnType<typeof emptyFormState>> = {}) =>
  h(IntakeForm, {
    themes: c.themes.items,
    form: { ...emptyFormState(), vertical_choice_1: 2, country: "other", ...over },
    setForm: noop,
    lang,
    submitter,
    reauth: async () => null,
    onSaved: noop,
  });
const form = intake("es");

test("every kit component server-renders with the fixture", () => {
  const parts: ReactElement[] = [
    h(CeremonyRing, { phase: "whole", selected: [1, 3], missing: 9, youLabel: "TÚ" }),
    h(CeremonyRing, { phase: "closed" }),
    h(GateForm, { onSubmit: noop, busy: false, message: "x" }),
    h(GapGauge, { gap: c.gap, lang: "es" }),
    h(GapGauge, { gap: { ...c.gap, source: { label: "S", url: "https://example.org" } }, lang: "pt" }),
    h(ThemeRing, { themes: c.themes, selected: [2], active: 3 }),
    h(ThemeList, { themes: c.themes, selected: [2], onToggle: noop, onActive: noop }),
    h(Flywheel, { flywheel: c.flywheel, reduced: true }),
    h(FlywheelRing, { count: 5, active: 2, verb: "v", reduced: false }),
    h(CycleStrip, { cycle: c.cycle }),
    h(TimelineAxis, { timeline: c.timeline, lang: "en" }),
    form,
    h(GridField, {}),
  ];
  for (const p of parts) expect(renderToString(p).length).toBeGreaterThan(10);

  const tl = renderToString(h(TimelineAxis, { timeline: c.timeline, lang: "en" }));
  expect((tl.match(/inst-axis-paper/g) || []).length).toBe(10);
  // the largest range (12-16 in the fixture) becomes a ring of its midpoint: 14 seats
  const cy = renderToString(h(CycleStrip, { cycle: c.cycle }));
  expect((cy.match(/inst-seat/g) || []).length).toBe(14);
  // no source chip without a URL
  expect(renderToString(h(GapGauge, { gap: c.gap, lang: "es" })).includes("inst-chip")).toBe(false);

  const jf = renderToString(form);
  // 10 other-vertical boxes + 6 restriction boxes
  expect((jf.match(/type="checkbox"/g) || []).length).toBe(16);
  expect(/name="website"[^>]*tabindex="-1"|tabindex="-1"[^>]*name="website"/i.test(jf)).toBe(true);
  expect(jf.includes('name="country_other"')).toBe(true);
  for (const name of ["email", "whatsapp", "country", "institution", "role", "full_name", "vertical_choice_1"]) {
    expect(jf.includes(`name="${name}"`)).toBe(true);
  }
  expect(jf.includes("ph-no-capture")).toBe(true);
  for (const p of FORM_COPY.intro) expect(jf.includes(p.slice(0, 40))).toBe(true);
  // the whole intake sits on the light card, with real section headings
  expect(/<div class="inst-join inst-intake-card" data-theme="light">/.test(jf)).toBe(true);
  expect((jf.match(/<h3 [^>]*class="inst-form-title"/g) || []).length).toBe(5);
  // Contacto comes first, before Sobre ti
  expect(jf.indexOf(FORM_COPY.sections.contact)).toBeLessThan(jf.indexOf(FORM_COPY.sections.about));
});

test("intake: ranking and checkbox labels use the landing theme titles, short labels as fallback", () => {
  const labels = verticalLabels(c.themes.items);
  for (const it of c.themes.items) expect(labels.get(it.n)).toBe(`${it.n}. ${it.title}`);
  const fallback = verticalLabels([]);
  for (const v of VERTICALS) expect(fallback.get(v.id)).toBe(`${v.id}. ${v.label}`);
  const html = renderToString(form);
  const first = c.themes.items[0]!;
  expect(html.includes(`${first.n}. ${first.title}`)).toBe(true);
});

test("intake: the Spanish-only note shows only when the page language is not es", () => {
  const es = renderToString(intake("es"));
  const en = renderToString(intake("en"));
  const pt = renderToString(intake("pt"));
  const note = /<p class="kicker inst-accent mb-4" lang="(en|pt)">/;
  expect(note.test(es)).toBe(false);
  expect(note.exec(en)?.[1]).toBe("en");
  expect(note.exec(pt)?.[1]).toBe("pt");
});
