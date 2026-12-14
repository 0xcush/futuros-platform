// Parse every ```mermaid block in the docs with the real mermaid parser.
// Broken mermaid fails silently at render time — this makes it a build-time error.
// Run: bun run check:mermaid (from docs/)
import { Window } from "happy-dom";
const w = new Window({ url: "http://localhost/" });
for (const k of ["window", "document", "navigator", "location", "DOMParser", "CustomEvent", "HTMLElement", "SVGElement", "Element", "Node"]) {
  if (!(k in globalThis) || k === "window" || k === "document" || k === "navigator" || k === "location") {
    try { globalThis[k] = k === "window" ? w : w[k]; } catch { /* read-only global */ }
  }
}
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const mermaid = (await import("mermaid")).default;
mermaid.initialize({ startOnLoad: false, securityLevel: "loose" });

function mdFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e.startsWith(".")) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...mdFiles(p));
    else if (e.endsWith(".md")) out.push(p);
  }
  return out;
}

let blocks = 0;
let failures = 0;
for (const f of mdFiles(".")) {
  const src = readFileSync(f, "utf8");
  const re = /```mermaid\n([\s\S]*?)```/g;
  let m;
  let i = 0;
  while ((m = re.exec(src))) {
    i += 1;
    blocks += 1;
    try {
      await mermaid.parse(m[1]);
    } catch (e) {
      failures += 1;
      console.error(`✗ ${f} block #${i}: ${String(e?.message ?? e).split("\n").slice(0, 3).join(" | ")}`);
    }
    // Anti-clipping gate: with SVG text labels (htmlLabels: false) a node is
    // sized from its longest line, so over-long lines make diagrams unreadably
    // wide — and with HTML labels they get CUT OFF. Cap every label line.
    const MAX_LINE = 48;
    for (const lm of m[1].matchAll(/[[{(]"([^"]+)"[\]})]/g)) {
      for (const line of lm[1].split("<br/>")) {
        if (line.length > MAX_LINE) {
          failures += 1;
          console.error(`✗ ${f} block #${i}: label line over ${MAX_LINE} chars (${line.length}): "${line.slice(0, 60)}…" — break it with <br/>`);
        }
      }
    }
  }
}
console.log(`${blocks} mermaid blocks checked, ${failures} failures`);
if (failures > 0) process.exit(1);
