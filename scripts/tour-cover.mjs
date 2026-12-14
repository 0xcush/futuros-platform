#!/usr/bin/env node
// Acceptance harness for "the tour never covers its own subject".
//
// Run by hand against a dev server; NOT part of `bun test`, because it needs a
// browser and a server. The static half of the same contract (a `vacate` whose
// CSS consumer was never written) is asserted in `src/tour/placement.test.ts`.
//
//   bun run dev            # or any port
//   node scripts/tour-cover.mjs --url http://localhost:5205
//
// What it measures, per beat and per viewport:
//   COVER = area(card ∩ subject_clipped) / area(subject_clipped)
//   READ  = area(subject_clipped ∩ spotlightCutout − card) / area(subject_clipped)
//
// Four things this script gets right that a naive version does not, each of
// which cost a measurement round:
//
//  1. It advances by CLICKING `seguir`, never by pressing ArrowRight. On the
//     chat beat focus sits in the autofocused composer and the tour's window
//     handler yields every key but Escape to a focused field
//     (`isEditableTarget`), so an arrow-driven walk silently stops advancing.
//  2. `[data-tour-card]` is `fixed inset-0` and is NOT the visible card. The
//     visible card is the `<article>` for OverlayCard and the positioned `<div>`
//     for AnchoredCard.
//  3. The subject rect is CLIPPED to the viewport before any arithmetic.
//     `parameter-block` measures up to ~19,000px tall, so an unclipped ratio
//     reports a third of the visible block as ~1%.
//  4. The gate is on the SUBJECT, not on the layout the tour happened to pick,
//     and it covers short windows and mid-beat resizes as well as the nine
//     static desktop sizes. All three of those were blind spots that let the
//     script print PASS over a measured regression — see the gate at the bottom
//     and the RESIZES / VIEWPORTS tables.

const args = process.argv.slice(2);
const argOf = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const URL_BASE = argOf("--url", "http://localhost:5205");
const ONLY = argOf("--widths", "").split(",").filter(Boolean).map(Number);

// Playwright is deliberately NOT a dependency of this repo: nothing in the build
// or in `bun test` drives a browser, and adding ~300MB of browser binaries to
// every install to serve one hand-run harness is not a trade worth making. So it
// is resolved at RUN time from wherever the operator keeps it — an install in
// this worktree, a global one, or an explicit `--playwright <specifier>`.
let chromium;
try {
  ({ chromium } = await import(argOf("--playwright", "playwright")));
} catch {
  console.error(
    "tour-cover needs Playwright, which this repo does not ship.\n" +
      "  bun add -d playwright && bunx playwright install chromium\n" +
      "or point at an existing copy: node scripts/tour-cover.mjs --playwright /path/to/playwright/index.mjs",
  );
  process.exit(2);
}

// The desktop beat order, with the SUBJECT each beat is about. The subject is
// not always `step.target`: `sovereign` has no target on the pre-fix build and
// is still a beat about the answer in the chat panel, so it is measured against
// the panel on both builds and the two numbers are comparable.
const BEATS = [
  { id: "welcome", subject: null, mobile: true },
  { id: "pillars", subject: null, mobile: true },
  { id: "map", subject: "map", mobile: false },
  { id: "country", subject: "parameter-block", mobile: true },
  { id: "chat", subject: "chat-panel", mobile: true },
  { id: "sovereign", subject: "chat-panel", mobile: true },
  { id: "pilots", subject: "pilot-hero", mobile: true },
  { id: "finish", subject: null, mobile: true },
];

// Phones are `≤ 767` (`useIsMobile`), where spec §7 degrades every beat to a
// full-screen overlay ON PURPOSE. They are measured and printed, and they are
// the only rows the gate does not apply to.
const isPhone = (vp) => vp.w <= 767;

const VIEWPORTS = [
  { w: 360, h: 844 },
  { w: 390, h: 844 },
  { w: 768, h: 900 },
  { w: 1024, h: 900 },
  { w: 1280, h: 900 },
  { w: 1440, h: 900 },
  { w: 1600, h: 900 },
  { w: 768, h: 700 },
  { w: 1024, h: 700 },
  // Short windows. These are where the harness used to print PASS while the
  // build was at its worst: `placeCard` handed the `pilots` beat back as an
  // overlay, whose `bg-black/82` sheet covered 69.8% of the hero, and the gate
  // skipped the row for not being "anchored". iPad landscape in split view, and
  // a 1366x768 laptop with a short window, are both real.
  { w: 768, h: 640 },
  { w: 768, h: 600 },
  { w: 1366, h: 680 },
].filter((v) => ONLY.length === 0 || ONLY.includes(v.w));

// Mid-beat resizes, run as a separate pass. The card recomputes on every render
// and the reserved column is published from an effect, so a build where those
// two read the viewport separately passes every static row above and still puts
// the card back on top of the panel the moment the window grows. Measured on the
// pre-fix build: 1024 -> 1440 left the column at 348px against a 440px card and
// covered 10.2% of the panel.
const RESIZES = [
  { beat: "chat", from: { w: 1024, h: 900 }, to: { w: 1440, h: 900 } },
  { beat: "chat", from: { w: 900, h: 900 }, to: { w: 1600, h: 900 } },
  { beat: "chat", from: { w: 768, h: 900 }, to: { w: 1440, h: 900 } },
  // Shrinking was always safe; it is here so it stays that way.
  { beat: "chat", from: { w: 1600, h: 900 }, to: { w: 1024, h: 900 } },
  { beat: "country", from: { w: 1024, h: 900 }, to: { w: 1440, h: 900 } },
  { beat: "pilots", from: { w: 1440, h: 900 }, to: { w: 768, h: 640 } },
];

/** Runs in the page. Returns the geometry of one beat. */
function probe(subject) {
  const rectOf = (el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, right: r.right, bottom: r.bottom };
  };
  const clip = (r) => ({
    top: Math.max(0, r.top),
    left: Math.max(0, r.left),
    right: Math.min(window.innerWidth, r.right),
    bottom: Math.min(window.innerHeight, r.bottom),
  });
  const area = (r) =>
    Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
  const inter = (a, b) => ({
    top: Math.max(a.top, b.top),
    left: Math.max(a.left, b.left),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  });

  const root = document.querySelector("[data-tour-card]");
  if (!root) return { error: "no tour card" };
  // The visible card: an <article> for OverlayCard, the positioned <div> for
  // AnchoredCard. `[data-tour-card]` itself is `fixed inset-0`.
  const article = root.querySelector("article");
  const card = article ?? root.querySelector(":scope > div:not([aria-hidden])");
  if (!card) return { error: "no visible card" };
  const layout = article ? "overlay" : "anchored";

  // The Spotlight cutout is the div carrying the 9999px-spread box-shadow. In
  // its `rect === null` full-dim form it renders no such div, and therefore
  // contributes a cutout of zero area — which is the point of the READ metric.
  let cutout = null;
  for (const el of root.querySelectorAll("div[aria-hidden]")) {
    if ((el.getAttribute("style") || "").includes("9999px")) cutout = rectOf(el);
  }

  const cardR = rectOf(card);
  const out = {
    layout,
    card: {
      w: Math.round(cardR.right - cardR.left),
      h: Math.round(cardR.bottom - cardR.top),
      x: Math.round(cardR.left),
      y: Math.round(cardR.top),
    },
    indicator:
      root.querySelector(".kicker")?.textContent?.trim() ?? "",
  };

  if (!subject) return { ...out, cover: null, read: null };
  const el = document.querySelector(`[data-tour="${subject}"]`);
  if (!el) return { ...out, cover: null, read: null, missing: subject };
  const sub = clip(rectOf(el));
  const subA = area(sub);
  if (subA === 0) return { ...out, cover: null, read: null, offscreen: true };

  const covered = area(inter(sub, cardR));
  const lit = cutout ? area(inter(sub, clip(cutout))) : 0;
  const litNotCovered = Math.max(0, lit - area(inter(inter(sub, cutout ?? sub), cardR)));
  return {
    ...out,
    subjectRect: {
      w: Math.round(sub.right - sub.left),
      h: Math.round(sub.bottom - sub.top),
      x: Math.round(sub.left),
      y: Math.round(sub.top),
    },
    cover: covered / subA,
    read: cutout ? litNotCovered / subA : 0,
  };
}

/** Sample until two consecutive probes agree, or ~6s elapse. */
async function settle(page, subject) {
  let prev = null;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    const r = await page.evaluate(probe, subject);
    const sig = JSON.stringify([r.card, r.subjectRect, r.cover, r.read]);
    if (prev && prev.sig === sig) return r;
    prev = { sig };
  }
  return page.evaluate(probe, subject);
}

async function clickNext(page) {
  return page.evaluate(() => {
    const root = document.querySelector("[data-tour-card]");
    if (!root) return false;
    const btns = Array.from(root.querySelectorAll("button"));
    // The advance control is the only one whose label ends in "→".
    const next = btns.filter((b) => (b.textContent || "").trim().endsWith("→")).pop();
    if (!next) return false;
    next.click();
    return true;
  });
}

const pct = (v) => (v === null || v === undefined ? "   —  " : `${(v * 100).toFixed(1)}%`.padStart(6));

const browser = await chromium.launch();
const results = [];

/** A fresh context at `vp`, with the gate unlocked and the tour open at beat 1. */
async function openTour(vp) {
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h },
    deviceScaleFactor: 1,
    // Deliberately NOT isMobile: that rescales the layout viewport and hides
    // the geometry this script exists to measure. The tour's own phone branch
    // keys off the store's `isMobile`, which the app sets from window width.
    isMobile: false,
  });
  const page = await ctx.newPage();
  await page.goto(`${URL_BASE}/atlas`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("futuros_gate_v1", "1");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-tour-card]", { timeout: 20000 });
  return { ctx, page };
}

for (const vp of VIEWPORTS) {
  const { ctx, page } = await openTour(vp);

  const beats = BEATS.filter((b) => !isPhone(vp) || b.mobile);
  const rows = [];
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (b.id === "pilots") {
      // Transient bound: recorded, not gated. This is the one beat whose box
      // depends on its rect, so while the hero has not mounted the card sits at
      // the top of the column and then slides into place over the card's own
      // 240ms `top` / `left` transitions. On a short window the same landing
      // also widens it into the free band, so the +100ms sample can catch a
      // full-width card still at its column `left`. The +400ms sample must be
      // clean; the +100ms one is evidence, not a gate.
      await page.waitForTimeout(100);
      rows.push({ ...b, ...(await page.evaluate(probe, b.subject)), sample: "+100ms" });
      await page.waitForTimeout(300);
      rows.push({ ...b, ...(await page.evaluate(probe, b.subject)), sample: "+400ms" });
    }
    // Settle rather than sleep. The atlas animates its pane split
    // (`.pane-transition`) and Spotlight carries `transition: all 280ms`, so a
    // fixed wait samples the spotlight mid-flight — it lagged the anchor by
    // ~140px of width on the `country` beat and read as a 14-point READ loss
    // that was not there a frame later.
    const r = await settle(page, b.subject);
    rows.push({ ...b, ...r, sample: "settled" });
    if (i < beats.length - 1) {
      const ok = await clickNext(page);
      if (!ok) rows.push({ id: `${b.id}->next`, error: "no advance control" });
    }
  }
  results.push({ vp, rows });
  await ctx.close();
}

// ── Mid-beat resizes ───────────────────────────────────────────────────────
// Walked to the named beat at `from`, resized to `to`, then re-settled. Rows
// land in the same list and go through the same gate, tagged with both sizes.
for (const rz of RESIZES) {
  const beats = BEATS.filter((b) => !isPhone(rz.from) || b.mobile);
  const at = beats.findIndex((b) => b.id === rz.beat);
  const { ctx, page } = await openTour(rz.from);
  for (let i = 0; i < at; i++) {
    await clickNext(page);
    await page.waitForTimeout(300);
  }
  const b = beats[at];
  const before = await settle(page, b.subject);
  await page.setViewportSize({ width: rz.to.w, height: rz.to.h });
  const after = await settle(page, b.subject);
  results.push({
    vp: { w: rz.to.w, h: rz.to.h, label: `${rz.from.w}→${rz.to.w} @${rz.beat}` },
    rows: [
      { ...b, ...before, id: `${b.id}·pre`, sample: "resize" },
      { ...b, ...after, sample: "settled" },
    ],
  });
  await ctx.close();
}

await browser.close();

for (const { vp, rows } of results) {
  console.log(`\n═══ ${vp.label ?? `${vp.w}×${vp.h}`} ═══`);
  for (const r of rows) {
    if (r.error) {
      console.log(`  ${r.id.padEnd(10)} ERROR ${r.error}`);
      continue;
    }
    const card = `${String(r.card.w).padStart(4)}×${String(r.card.h).padStart(3)} @${r.card.x},${r.card.y}`;
    const sub = r.subjectRect
      ? `${String(r.subjectRect.w).padStart(4)}×${String(r.subjectRect.h).padStart(4)} @${r.subjectRect.x},${r.subjectRect.y}`
      : "—";
    console.log(
      `  ${r.id.padEnd(10)} ${r.sample.padEnd(8)} ${r.layout.padEnd(8)} card ${card.padEnd(22)} subj ${sub.padEnd(22)} COVER ${pct(r.cover)} READ ${pct(r.read)}`,
    );
  }
}

// ── The gate ───────────────────────────────────────────────────────────────
// A beat with a SUBJECT is gated whatever layout it ends up rendering in. The
// previous version skipped every row whose layout was not "anchored", which made
// the gate blind to the one failure mode that matters most: a beat that falls
// back to a full-dim OverlayCard *over its own subject* was scored as "not
// applicable" and the script printed PASS. `layout` describes what the tour
// chose; the contract is about the subject, and the subject does not care.
//
// The one exemption is phones, where spec §7 degrades every beat to an overlay
// by design — a documented decision, not a regression, and the mobile surface
// is a different design problem (a peek sheet) rather than a placement bug.
let failures = 0;
for (const { vp, rows } of results) {
  if (isPhone(vp)) continue;
  for (const r of rows) {
    if (r.error || r.sample !== "settled") continue;
    const where = `${vp.label ?? `${vp.w}×${vp.h}`} ${r.id}`;
    if (r.cover !== null && r.cover > 0) {
      console.log(`FAIL ${where}: COVER ${pct(r.cover)} in layout=${r.layout} (must be 0)`);
      failures++;
    }
    if (r.cover !== null && r.read !== null && r.read < 0.99) {
      console.log(`FAIL ${where}: READ ${pct(r.read)} in layout=${r.layout} (must be ≥99%)`);
      failures++;
    }
  }
}
console.log(
  failures === 0
    ? "\nPASS — no beat covers its own subject, in any layout, at any gated viewport."
    : `\n${failures} failure(s).`,
);
process.exit(failures === 0 ? 0 : 1);
