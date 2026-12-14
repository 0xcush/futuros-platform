// Headless visual verification: render every docs page that carries mermaid
// diagrams (all locales) in real Chrome and measure clipping — content outside
// the SVG viewBox, node labels overflowing their shape, or foreignObject
// scroll overflow. Run with the preview server up: bun .vitepress/diagcheck.mjs
import puppeteer from "puppeteer-core";

const BASE = "http://localhost:4173";
const FILES = ["", "pilares/", "pilares/fideicomiso-de-datos", "pilares/modelo-soberano",
  "pilares/gobernanza-y-democracia", "pilares/inteligencia-de-frontera",
  "plataforma/pipeline-de-datos", "plataforma/procedencia", "plataforma/procedencia-avanzada",
  "plataforma/asistente", "plataforma/indice-futuros", "plataforma/metodologia",
  "dev/public-api", "dev/mcp", "dev/embeds", "dev/self-hosting"];
const PAGES = [];
for (const loc of ["", "en/", "pt/"]) for (const f of FILES) PAGES.push(`/${loc}${f}`);

const browser = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: "new",
  args: ["--no-first-run", "--disable-extensions"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 1000 });

const results = [];
for (const p of PAGES) {
  await page.goto(BASE + p, { waitUntil: "networkidle0", timeout: 30000 });
  // wait for every .mermaid container to have rendered an svg (or time out)
  await page.waitForFunction(() => {
    const cs = [...document.querySelectorAll(".mermaid")];
    return cs.length === 0 || cs.every(c => c.querySelector("svg"));
  }, { timeout: 15000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 600)); // font settle
  const res = await page.evaluate(() => {
    // All comparisons in SCREEN space (getBoundingClientRect) — valid across
    // SVG transforms and foreignObject coordinate systems.
    const issues = [];
    const svgs = [...document.querySelectorAll(".mermaid svg, svg[id^='mermaid']")];
    svgs.forEach((svg, s) => {
      const svgRect = svg.getBoundingClientRect();
      for (const node of svg.querySelectorAll("g.node")) {
        const shape = node.querySelector("rect, polygon, circle, path");
        const label = node.querySelector("foreignObject div, foreignObject span, .label, text");
        if (!shape || !label) continue;
        const sb = shape.getBoundingClientRect();
        const lb = label.getBoundingClientRect();
        if (lb.width === 0 && lb.height === 0) continue;
        const tol = 2.5;
        if (lb.left < sb.left - tol || lb.top < sb.top - tol ||
          lb.right > sb.right + tol || lb.bottom > sb.bottom + tol) {
          issues.push(`svg#${s} label overflows box by ` +
            `L${Math.max(0, sb.left - lb.left).toFixed(1)}/T${Math.max(0, sb.top - lb.top).toFixed(1)}/` +
            `R${Math.max(0, lb.right - sb.right).toFixed(1)}/B${Math.max(0, lb.bottom - sb.bottom).toFixed(1)}px: ` +
            `"${(label.textContent || "").trim().slice(0, 45)}"`);
        }
      }
      // any drawn element escaping the svg's own screen box = clipped by canvas
      for (const el of svg.querySelectorAll("g.node, g.edgeLabel")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        const tol = 3;
        if (r.left < svgRect.left - tol || r.right > svgRect.right + tol ||
          r.top < svgRect.top - tol || r.bottom > svgRect.bottom + tol) {
          issues.push(`svg#${s} element outside svg canvas: "${(el.textContent || "").trim().slice(0, 45)}"`);
        }
      }
    });
    return { svgs: svgs.length, issues };
  });
  results.push({ page: p, ...res });
  if (res.issues.length) console.log(`✗ ${p} (${res.svgs} svg): ${res.issues.join(" | ")}`);
}
await browser.close();
const totalSvgs = results.reduce((a, r) => a + r.svgs, 0);
const bad = results.filter(r => r.issues.length);
console.log(`checked ${results.length} pages, ${totalSvgs} rendered diagrams, ${bad.length} pages with clipping issues`);
process.exit(bad.length ? 1 : 0);
