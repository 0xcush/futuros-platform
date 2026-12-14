import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES, parseCsv } from "../../lib";
import {
  PREFIXES,
  SOURCES,
} from "./glottolog-languages.meta";
import {
  GLOTTOLOG_LANGUAGES_CSV,
  GLOTTOLOG_VALUES_CSV,
  GLOTTOLOG_VINTAGE_YEAR,
  adapterGlottologLanguages,
  aesByLanguage,
  countsByCountry,
  glottologCountryUrl,
  indicatorsFromGlottolog,
  metricValue,
} from "./glottolog-languages";

// Verbatim rows from glottolog-cldf v5.3 (BZ/DO languages, one GT bookkeeping
// languoid, one family row, one PNG language, and a multi-line aes comment).
const FIX = path.join(import.meta.dir, "fixtures");
const LANG_ROWS = parseCsv(readFileSync(path.join(FIX, "glottolog-languages.csv"), "utf8"));
const VAL_ROWS = parseCsv(readFileSync(path.join(FIX, "glottolog-values.csv"), "utf8"));

test("endpoints are pinned to a release tag, never master", () => {
  for (const u of [GLOTTOLOG_LANGUAGES_CSV, GLOTTOLOG_VALUES_CSV]) {
    expect(u).toContain("/glottolog-cldf/v5.3/cldf/");
    expect(u).not.toContain("master");
  }
  expect(GLOTTOLOG_VINTAGE_YEAR).toBe(2026);
});

test("aes map survives quoted multi-line comments and ignores other parameters", () => {
  const aes = aesByLanguage(VAL_ROWS);
  expect(aes.get("mose1249")).toBe(2); // the multi-line comment row
  expect(aes.get("beli1260")).toBe(3); // row right after it still parses
  expect(aes.get("alag1249")).toBeUndefined(); // only a `level` value, no aes
  expect(aes.get("stan1288")).toBe(1);
});

test("counts: language level only, bookkeeping dropped, LAC only, no imputation", () => {
  const counts = countsByCountry(LANG_ROWS, aesByLanguage(VAL_ROWS));
  // BZ: Mopan 2, Q'eqchi' 2, Yucatec 1, Garifuna 1, English 1, Spanish 1, Kriol 3
  const bz = counts.get("BLZ")!;
  expect(bz.languoids).toBe(7);
  expect(bz.assessed).toBe(7);
  expect(metricValue(bz, "living")).toBe(7);
  expect(metricValue(bz, "endangered")).toBe(3);
  expect(metricValue(bz, "extinct")).toBe(0);
  expect(metricValue(bz, "endangered_share")).toBe(42.9);
  // DO: Dominican Sign, English, Spanish, Haitian, all AES 1
  const dom = counts.get("DOM")!;
  expect(metricValue(dom, "living")).toBe(4);
  expect(metricValue(dom, "endangered_share")).toBe(0);
  // GT: Alaguilac is bookkeeping (book1242) and must not count.
  expect(counts.get("GTM")!.languoids).toBe(6);
  // PNG (Fasu) is out of scope; family rows never count.
  expect([...counts.keys()].every((k) => ISO3_COUNTRIES.includes(k))).toBe(true);
});

test("unassessed languages are never guessed into a category", () => {
  const rows = [{ ID: "xxxx1234", Level: "language", Countries: "BO", Family_ID: "" }];
  const c = countsByCountry(rows, new Map())!.get("BOL")!;
  expect(c.languoids).toBe(1);
  expect(c.assessed).toBe(0);
  expect(metricValue(c, "living")).toBeNull();
  expect(metricValue(c, "endangered_share")).toBeNull();
});

test("8-country floor: under 8 geos yields nothing at the default floor", () => {
  // English + Spanish alone reach >= 8 LAC geos; without them (and Yucatec,
  // which adds MEX) the fixture covers 7 geos: BZ GT SV HN NI DO HT.
  const drop = new Set(["stan1293", "stan1288", "yuca1254"]);
  const few = LANG_ROWS.filter((r) => !drop.has(r.ID));
  expect(indicatorsFromGlottolog(few, VAL_ROWS)).toEqual([]);
  expect(indicatorsFromGlottolog(LANG_ROWS, VAL_ROWS).length).toBe(4);
  const low = indicatorsFromGlottolog(LANG_ROWS, VAL_ROWS, 1);
  expect(low.map((d) => d.spec.id).sort()).toEqual([
    "glottolog_languages_endangered",
    "glottolog_languages_endangered_share",
    "glottolog_languages_extinct",
    "glottolog_languages_living",
  ]);
  for (const d of low) {
    expect(d.spec.minPoints).toBe(1);
    expect(d.spec.pillars).toEqual(["cohesion-social-inclusion"]);
    for (const s of d.byCountry.values()) {
      expect(s).toEqual([{ year: 2026, value: s[0].value }]);
    }
  }
  const share = low.find((d) => d.spec.id === "glottolog_languages_endangered_share")!;
  expect(share.spec.good_direction).toBe("down");
  expect(share.byCountry.get("BLZ")).toEqual([{ year: 2026, value: 42.9 }]);
});

test("registry metadata + prefixes cover every citation prefix", () => {
  const meta = SOURCES.GLOTTOLOG;
  expect(meta.key).toBe("GLOTTOLOG");
  expect(meta.license).toBe("cc-by");
  expect(meta.url_root.length).toBeGreaterThan(10);
  expect(meta.methodology.length).toBeGreaterThan(80);
  expect(meta.methodology_en.length).toBeGreaterThan(80);
  expect(meta.methodology_pt.length).toBeGreaterThan(80);
  for (const s of [meta.methodology, meta.methodology_en, meta.methodology_pt, meta.full]) {
    expect(s.includes("—")).toBe(false);
  }
  const pfx = new Set(PREFIXES.map(([p]) => p));
  const low = indicatorsFromGlottolog(LANG_ROWS, VAL_ROWS, 1);
  for (const d of low) {
    expect(pfx.has(`${d.spec.citation_prefix}-`)).toBe(true);
    expect(d.spec.source_key).toBe("GLOTTOLOG");
    for (const s of [d.spec.label_es, d.spec.label_en, d.spec.source_name]) {
      expect(s.includes("—")).toBe(false);
    }
  }
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("GLOTTOLOG");
  }
  expect(adapterGlottologLanguages.name).toBe("Glottolog languages + AES endangerment");
});

test("per-country deep link is more specific than url_root for every ISO3", () => {
  const root = SOURCES.GLOTTOLOG.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = glottologCountryUrl(iso);
    expect(u).not.toBe(root);
    expect(u).not.toBe(root.replace(/\/$/, ""));
    expect(u).toMatch(/language\.map\.html\?country=[A-Z]{2}$/);
  }
  expect(glottologCountryUrl("MEX")).toBe(
    "https://glottolog.org/glottolog/language.map.html?country=MX",
  );
});
