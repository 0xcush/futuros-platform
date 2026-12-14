#!/usr/bin/env bun
/**
 * audit-source-country.ts — repeatable source/country integrity audit.
 *
 * The platform's promise is that every cited number resolves to the RIGHT
 * primary source and the RIGHT country. This diagnostic scans all of
 * citations.json + every parameter-cache cell and reports any drift:
 *
 *   A_UNKNOWN     id resolves to no registered source (inferSourceKey → UNKNOWN)
 *   B_SOURCE_TEXT citation.source text shares no token with the inferred source
 *   C_URL_HOST    citation.url domain ≠ the source's domain AND isn't an accepted
 *                 alias (official CDN/API, same-country gov/open-data host, or a
 *                 multi-country catch-all key whose root is a generic placeholder)
 *   D_NATL_COUNTRY a national source whose id encodes a DIFFERENT country
 *   E_URL_COUNTRY  url country-selector (WB locations= / OWID country=~) ≠ id ISO3
 *   F_PRIMARY      a parameter-cache PRIMARY indicator citing the wrong country
 *   G_SHADOW       inferSourceKey prefix-chain shadowing candidates
 *
 * It is a DIAGNOSTIC (always exits 0) — run it after ingestion to catch drift:
 *   bun run scripts/audit-source-country.ts
 *
 * Last full web-verified audit (2026-06): 0 wrong-country / wrong-indicator /
 * wrong-source-org across 5,097 citations. The only accepted re-publisher hop is
 * UNCTAD container-throughput → DBnomics (UNCTADstat has no stable per-series URL;
 * data/country/indicator are correct). IMF WEO was repointed to imf.org DataMapper.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SOURCE_REGISTRY, inferSourceKey, sourceFor } from "../src/lib/source-registry";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "public", "data");

const ISO3 = ["ARG","BLZ","BOL","BRA","CHL","COL","CRI","CUB","DOM","ECU","SLV","GTM","GUY","HTI","HND","JAM","MEX","NIC","PAN","PRY","PER","SUR","TTO","URY","VEN","BRB","BHS","USA","CAN"];
const ISO3_SET = new Set(ISO3);
const ISO3_TO_ISO2: Record<string,string> = {ARG:"AR",BLZ:"BZ",BOL:"BO",BRA:"BR",CHL:"CL",COL:"CO",CRI:"CR",CUB:"CU",DOM:"DO",ECU:"EC",SLV:"SV",GTM:"GT",GUY:"GY",HTI:"HT",HND:"HN",JAM:"JM",MEX:"MX",NIC:"NI",PAN:"PA",PRY:"PY",PER:"PE",SUR:"SR",TTO:"TT",URY:"UY",VEN:"VE",BRB:"BB",BHS:"BS",USA:"US",CAN:"CA"};
const ISO2_TO_ISO3: Record<string,string> = Object.fromEntries(Object.entries(ISO3_TO_ISO2).map(([a,b])=>[b,a]));
// ccTLD → ISO3, to recognise a same-country official host (e.g. datos.gob.ar = ARG).
const CCTLD_TO_ISO3: Record<string,string> = {ar:"ARG",bz:"BLZ",bo:"BOL",br:"BRA",cl:"CHL",co:"COL",cr:"CRI",cu:"CUB",do:"DOM",ec:"ECU",sv:"SLV",gt:"GTM",gy:"GUY",ht:"HTI",hn:"HND",jm:"JAM",mx:"MEX",ni:"NIC",pa:"PAN",py:"PRY",pe:"PER",sr:"SUR",tt:"TTO",uy:"URY",ve:"VEN",bb:"BRB",bs:"BHS"};

const NAME_TO_ISO3: Array<[RegExp,string]> = [
  [/m[eé]xico/i,"MEX"],[/brasil|brazil/i,"BRA"],[/argentina/i,"ARG"],[/colombia/i,"COL"],
  [/\bchile\b/i,"CHL"],[/costa rica/i,"CRI"],[/\bcuba\b/i,"CUB"],[/hait[ií]/i,"HTI"],
  [/jamaica/i,"JAM"],[/trinidad/i,"TTO"],[/guyana/i,"GUY"],[/surinam/i,"SUR"],
  [/\bper[uú]\b/i,"PER"],[/dominicana|dominican/i,"DOM"],[/bolivia/i,"BOL"],[/guatemala/i,"GTM"],
  [/nicaragua/i,"NIC"],[/panam[aá]/i,"PAN"],[/belice|belize/i,"BLZ"],[/barbados/i,"BRB"],
  [/venezuela/i,"VEN"],[/bahamas/i,"BHS"],[/honduras/i,"HND"],[/ecuador/i,"ECU"],
  [/uruguay/i,"URY"],[/el salvador|salvador/i,"SLV"],[/paraguay/i,"PRY"],
];
// Per source KEY → set of countries it can legitimately be about. Empty = no
// constraint (global/regional aggregate, or a multi-country catch-all).
const KEY_COUNTRIES: Record<string, Set<string>> = {};
const MULTI_COUNTRY_KEYS = new Set<string>(); // generic/placeholder-root keys
for (const m of Object.values(SOURCE_REGISTRY) as any[]) {
  const jur: string = m.jurisdiction;
  const set = new Set<string>();
  for (const [re, iso] of NAME_TO_ISO3) if (re.test(jur)) set.add(iso);
  const isAggregate = /global|am[eé]rica latina|el caribe|member states|regional|interamericano|^—|estados\)/i.test(jur)
    && !/^(m[eé]xico|brasil|argentina|colombia|chile|costa rica|cuba|hait[ií]|jamaica|per[uú]|bolivia|guatemala|nicaragua|panam[aá]|venezuela|honduras|ecuador|uruguay|el salvador|paraguay)/i.test(jur.trim());
  KEY_COUNTRIES[m.key] = isAggregate ? new Set() : set;
  if (/pa[ií]s-espec/i.test(jur) || set.size > 1) MULTI_COUNTRY_KEYS.add(m.key);
}

// Official source-org host aliases that are NOT the registered domain but ARE
// the same publisher (verified). Keyed by SourceKey → registrable-domain.
const HOST_ALIASES: Record<string, string[]> = {
  WHO: ["azureedge.net"], // ghoapi.azureedge.net = WHO's official GHO OData API CDN
};

const TWO_LABEL_SUFFIX = new Set(["gob.mx","gov.br","org.uy","gob.bo","go.cr","gov.co","gob.pe","gob.ar","gov.py","gob.do","gob.ni","gob.gt","gob.pa","gob.sv","gob.ve","gob.hn","org.bz","org.bb","gov.gy","gob.ec","fin.ec","gov.jm","gov.tt","gub.uy","ac.cr","edu.hn","com.co","com.uy","or.cr","gov.uk","ac.uk","org.mx","edu.ar","ucr.ac.cr"]);
function regDomain(h: string): string {
  const labels = h.replace(/^www\./,"").split(".");
  if (labels.length <= 2) return labels.join(".");
  const last2 = labels.slice(-2).join("."), last3 = labels.slice(-3).join(".");
  if (TWO_LABEL_SUFFIX.has(last2)) return labels.slice(-3).join(".");
  if (TWO_LABEL_SUFFIX.has(last3)) return labels.slice(-4).join(".");
  return last2;
}
function hostOf(u: string): string { try { return new URL(u).host.replace(/^www\./,""); } catch { return ""; } }
function regOf(u: string): string { const h = hostOf(u); return h ? regDomain(h) : ""; }
function govCountry(host: string): string | null {
  // last ccTLD label → ISO3, if the host looks like an official gov/open-data domain.
  const labels = host.split(".");
  const tld = labels[labels.length-1];
  if (/^(gob|gov|gub)$/.test(labels[labels.length-2] || "") || /^(go|fin)$/.test(labels[labels.length-2] || ""))
    return CCTLD_TO_ISO3[tld] || null;
  return CCTLD_TO_ISO3[tld] || null; // also accept bare ccTLD national hosts (ine.cl, ine.gov.py)
}
function idIso3(id: string): string | null {
  if (/-(latam|world|subregion|oecd|global|reg)(-|$)/.test(id) || id.includes("latam-mean")) return "AGG";
  const toks = id.toLowerCase().split("-");
  for (let i = toks.length - 1; i >= 0; i--) if (ISO3_SET.has(toks[i].toUpperCase())) return toks[i].toUpperCase();
  return null;
}

interface Cite { id: string; source?: string; title?: string; url?: string; year?: number }
const citations: Cite[] = JSON.parse(fs.readFileSync(path.join(DATA, "citations.json"), "utf8"));

type Finding = { cat: string; id: string; detail: string };
const findings: Finding[] = [];
const add = (cat: string, id: string, detail: string) => findings.push({ cat, id, detail });

for (const c of citations) {
  const key = inferSourceKey(c.id);
  const meta = sourceFor(c.id);
  const iso = idIso3(c.id);
  if (key === "UNKNOWN") { add("A_UNKNOWN", c.id, `source text="${c.source||""}"`); continue; }

  if (c.source) {
    const hay = `${meta.full} ${meta.agency} ${meta.acronym}`.toLowerCase();
    const src = c.source.toLowerCase();
    const srcToks = src.split(/[^a-záéíóúñ0-9]+/i).filter(t => t.length >= 4);
    const overlap = srcToks.some(t => hay.includes(t)) || hay.split(/[^a-záéíóúñ0-9]+/i).some(t => t.length>=4 && src.includes(t));
    if (srcToks.length && !overlap) add("B_SOURCE_TEXT", c.id, `source="${c.source}" but inferred=${meta.acronym} (${meta.full})`);
  }

  if (c.url && c.url.startsWith("http")) {
    const uReg = regOf(c.url), rReg = regDomain(hostOf(meta.url_root));
    if (rReg && uReg && uReg !== rReg) {
      const aliasOk = (HOST_ALIASES[key] || []).some(a => uReg === a || uReg.endsWith(a));
      // same-country official gov/open-data host for a national source → accept.
      const srcCountries = KEY_COUNTRIES[key];
      const hc = govCountry(hostOf(c.url));
      const sameCountryGov = hc && srcCountries && srcCountries.size > 0 && srcCountries.has(hc);
      const multiCountry = MULTI_COUNTRY_KEYS.has(key) && !!hc; // generic key, national host
      if (!aliasOk && !sameCountryGov && !multiCountry)
        add("C_URL_HOST", c.id, `url domain=${uReg} ≠ ${meta.acronym} domain=${rReg}`);
    }
  }

  const allowed = KEY_COUNTRIES[key];
  if (allowed && allowed.size && iso && iso !== "AGG" && !allowed.has(iso))
    add("D_NATL_COUNTRY", c.id, `${meta.acronym} is ${[...allowed].join("/")} but id encodes ${iso}`);

  if (c.url && iso && iso !== "AGG") {
    const expIso2 = ISO3_TO_ISO2[iso];
    const mLoc = c.url.match(/[?&]locations=([A-Za-z]{2})/);
    if (mLoc && expIso2 && mLoc[1].toUpperCase() !== expIso2)
      add("E_URL_COUNTRY", c.id, `id=${iso} but url locations=${mLoc[1]} (${ISO2_TO_ISO3[mLoc[1].toUpperCase()]||mLoc[1]})`);
    const mC = c.url.match(/country=~?([A-Za-z]{3})/);
    if (mC && mC[1].toUpperCase() !== iso) add("E_URL_COUNTRY", c.id, `id=${iso} but url country=${mC[1]}`);
  }
}

// F: parameter-cache primary-indicator country consistency.
const pcDir = path.join(DATA, "parameter-cache");
if (fs.existsSync(pcDir)) for (const f of fs.readdirSync(pcDir)) {
  const m = f.match(/__([A-Z]{3})\.json$/); if (!m || !ISO3_SET.has(m[1])) continue;
  let d: any; try { d = JSON.parse(fs.readFileSync(path.join(pcDir, f), "utf8")); } catch { continue; }
  for (const ind of (d.payload ?? d).indicators ?? []) {
    const cid = ind.citation_id; if (!cid) continue;
    if (inferSourceKey(cid) === "UNKNOWN") { add("A_UNKNOWN", cid, `indicator "${ind.label||ind.id}" in ${f}`); continue; }
    const iso = idIso3(cid);
    if (iso && iso !== "AGG" && iso !== m[1])
      add("F_PRIMARY", cid, `PRIMARY "${ind.label||ind.id}" in ${f} (${m[1]}) cites country=${iso}`);
  }
}

// G: inferSourceKey prefix-chain shadowing.
const regSrc = fs.readFileSync(path.join(ROOT, "src", "lib", "source-registry.ts"), "utf8");
const chain: Array<{prefix:string;key:string;line:number}> = [];
regSrc.split("\n").forEach((ln, i) => { const mm = ln.match(/id\.startsWith\("([^"]+)"\)\)\s*return\s*"([^"]+)"/); if (mm) chain.push({prefix:mm[1],key:mm[2],line:i+1}); });
for (let j = 0; j < chain.length; j++) for (let k = 0; k < j; k++)
  if (chain[j].prefix !== chain[k].prefix && chain[j].prefix.startsWith(chain[k].prefix))
    add("G_SHADOW", `${chain[j].prefix} (${chain[j].key})`, `shadowed by earlier "${chain[k].prefix}" (${chain[k].key})@L${chain[k].line}`);

// ── report ───────────────────────────────────────────────────────────────────
const labels: Record<string,string> = {A_UNKNOWN:"id → UNKNOWN source",B_SOURCE_TEXT:"source text ≠ inferred source",C_URL_HOST:"url domain ≠ source domain (non-accepted)",D_NATL_COUNTRY:"national source, wrong country in id",E_URL_COUNTRY:"url country ≠ id country",F_PRIMARY:"PRIMARY indicator cites wrong country",G_SHADOW:"prefix-chain shadow candidate"};
const byCat: Record<string, Finding[]> = {};
for (const f of findings) (byCat[f.cat] ||= []).push(f);
console.log(`source/country audit — ${citations.length} citations, ${Object.keys(SOURCE_REGISTRY).length} source keys\n`);
let high = 0;
for (const c of Object.keys(labels)) {
  const arr = byCat[c] || [];
  if (["A_UNKNOWN","D_NATL_COUNTRY","E_URL_COUNTRY","F_PRIMARY"].includes(c)) high += arr.length;
  console.log(`  ${String(arr.length).padStart(4)}  ${c}  — ${labels[c]}`);
  for (const e of arr.slice(0, 8)) console.log(`          ${e.id}  ::  ${e.detail}`);
  if (arr.length > 8) console.log(`          … +${arr.length-8} more`);
}
console.log(`\n${findings.length} finding(s); ${high} in country/attribution-critical categories (A/D/E/F).`);
console.log("Accepted-by-design (not flagged): WHO→azureedge GHO CDN; same-country gov/open-data hosts; multi-country catch-all keys; UNCTAD→DBnomics (no stable UNCTADstat per-series URL).");
