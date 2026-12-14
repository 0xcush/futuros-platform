/**
 * dump-specs.ts — print {id, label_es, label_en, unit} for the given wave-E
 * modules. The trilingual overlay (scripts/metrics-i18n.json) must be written
 * against the labels that actually shipped, not against the ones we remember
 * writing, so this reads them back out of the live adapters.
 *
 *   bun run scripts/sources/gap/wave-e/dump-specs.ts who-ghed.ts who-hidr.ts
 */
import path from "node:path";
import type { Adapter } from "../../lib";

const out: Array<Record<string, string>> = [];
for (const target of process.argv.slice(2).filter((a) => !a.startsWith("-"))) {
  const mod: Record<string, unknown> = await import(
    path.resolve(target.startsWith(".") || path.isAbsolute(target) ? target : path.join(import.meta.dir, target))
  );
  for (const v of Object.values(mod)) {
    const a = v as Adapter;
    if (!a || typeof a !== "object" || typeof a.name !== "string" || typeof a.run !== "function") continue;
    for (const d of await a.run()) {
      out.push({
        id: d.spec.id, label_es: d.spec.label_es, label_en: d.spec.label_en,
        unit: d.spec.unit, adapter: a.name,
      });
    }
  }
}
console.log(JSON.stringify(out, null, 1));
