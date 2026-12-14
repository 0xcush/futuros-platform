/**
 * build-agi-endowment.ts — derive the data-backed endowment dimensions of the
 * /economia-agi explorer from the cited Compute-Sovereignty index, replacing the
 * prior hand-assigned ordinal bands with reproducible, source-traced values.
 *
 * Derived here (every input already cited in citations.json via the ISC):
 *   • energia    = 0.65 × clean-energy component (renewables + access) + 0.35 × scale (generation)
 *   • computo    = connectivity proxy (internet users + fixed broadband) — baseline
 *                  digital infrastructure only; does NOT include installed compute/PFLOPs
 *   • confianza  = Rule of Law (World Bank WGI), normalized across the 25
 *
 * Left as frontier-estimate until their cited datasets land (PR B):
 *   • minerales, tierra_agua, demografia, and the reshoring score.
 *
 * Run:  bun scripts/build-agi-endowment.ts
 * Idempotent: reads + rewrites public/data/agi-economy/endowment.json in place,
 * touching only the three derived dimensions + provenance; all editorial content
 * (thesis, mechanism, scenarios, posture/edge/capital_note, etc.) is preserved.
 */
import { readFileSync, writeFileSync } from "node:fs";

const ISC_PATH = "public/data/compute-sovereignty/_index.json";
const END_PATH = "public/data/agi-economy/endowment.json";

interface IscInput { key: string; normalized: number; citation_id: string }
interface IscComp { key: string; score: number | null }
interface IscRec { geography_iso: string; components: IscComp[]; inputs: IscInput[] }
interface Isc { records: IscRec[] }

const isc = JSON.parse(readFileSync(ISC_PATH, "utf8")) as Isc;
const end = JSON.parse(readFileSync(END_PATH, "utf8")) as {
  version?: number;
  derived_at?: string;
  dimensions: Array<Record<string, unknown> & { key: string }>;
  countries: Array<{ iso3: string; endowment: Record<string, number>; citations?: Record<string, string | null> }>;
};

const byIso = new Map(isc.records.map((r) => [r.geography_iso, r]));
const comp = (r: IscRec, k: string) => r.components.find((c) => c.key === k)?.score ?? null;
const input = (r: IscRec, k: string) => r.inputs.find((i) => i.key === k) ?? null;

const DERIVED: Record<
  string,
  { primary: string; formula_es: string; formula_en: string; source?: string; source_url?: string }
> = {
  energia: {
    primary: "renew_elec",
    formula_es: "0,65 × energía limpia (renovables + acceso) + 0,35 × escala eléctrica (generación), del Índice de Soberanía de Cómputo",
    formula_en: "0.65 × clean energy (renewables + access) + 0.35 × electrical scale (generation), from the Compute-Sovereignty Index",
  },
  computo: {
    primary: "internet",
    formula_es: "Proxy de conectividad (usuarios de internet + banda ancha fija) del Índice de Soberanía de Cómputo; aún NO incluye cómputo instalado (PFLOPs), datacenters ni cables — es infraestructura digital de base, no capacidad de cómputo medida",
    formula_en: "Connectivity proxy (internet users + fixed broadband) from the Compute-Sovereignty Index; does NOT yet include installed compute (PFLOPs), datacenters or cables — it is baseline digital infrastructure, not measured compute capacity",
    source: "Banco Mundial · WDI — conectividad (2024)",
    source_url: "https://data.worldbank.org/indicator/IT.NET.USER.ZS",
  },
  confianza: {
    primary: "rule_law",
    formula_es: "Estado de derecho (WGI, Banco Mundial), normalizado entre los 25 países",
    formula_en: "Rule of Law (World Bank WGI), normalized across the 25 countries",
    source: "Banco Mundial · WGI — Estado de derecho (2024)",
    source_url: "https://www.worldbank.org/en/publication/worldwide-governance-indicators",
  },
};

let updated = 0;
const missing: string[] = [];
for (const c of end.countries) {
  const r = byIso.get(c.iso3);
  if (!r) { missing.push(c.iso3); continue; }
  const energiaLimpia = comp(r, "energia_limpia");
  const escala = comp(r, "escala");
  const conect = comp(r, "conectividad");
  const ruleLaw = input(r, "rule_law");
  if (energiaLimpia != null && escala != null) c.endowment.energia = Math.round(0.65 * energiaLimpia + 0.35 * escala);
  if (conect != null) c.endowment.computo = Math.round(conect);
  if (ruleLaw != null) c.endowment.confianza = Math.round(ruleLaw.normalized);
  c.citations = {
    ...(c.citations ?? {}),
    energia: input(r, "renew_elec")?.citation_id ?? null,
    computo: input(r, "internet")?.citation_id ?? null,
    confianza: input(r, "rule_law")?.citation_id ?? null,
  };
  updated++;
}

for (const d of end.dimensions) {
  const spec = DERIVED[d.key];
  d.provenance = spec
    ? { method: "derived", source_index: "compute-sovereignty", formula_es: spec.formula_es, formula_en: spec.formula_en }
    : (d.provenance ?? { method: "frontier-estimate" });
  if (spec?.source) {
    d.source = spec.source;
    d.source_url = spec.source_url;
  }
}

end.version = (end.version ?? 1) + 1;
end.derived_at = "2026-06-14";
writeFileSync(END_PATH, JSON.stringify(end, null, 2) + "\n");
console.log(`derived energia/computo/confianza for ${updated}/${end.countries.length} countries`);
if (missing.length) console.warn("no ISC record for:", missing.join(", "));
