import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { deepLinkFor, inferSourceKey, sourceFor } from "./source-registry";
import {
  OGDILAC_ISO3,
  activeBidProjects,
  citationsFor,
  enablerEvidenceId,
  evidenceCitations,
  hasOgdilac,
  indexCitationId,
  printIndex,
  subindexColumns,
  subindexLabel,
  summarizeEnablers,
  type OgdilacCatalog,
  type OgdilacSheet,
} from "./ogdilac-country";

const DIR = join(import.meta.dir, "../../public/data/ogdilac");

function sheet(iso: string): OgdilacSheet {
  return JSON.parse(readFileSync(join(DIR, `${iso}.json`), "utf8")) as OgdilacSheet;
}

describe("OGDILAC country extract", () => {
  test("covers the 24 shared atlas countries and not Cuba", () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "_catalog.json").sort();
    expect(files).toEqual([...OGDILAC_ISO3].sort().map((iso) => `${iso}.json`));
    expect(hasOgdilac("CUB")).toBe(false);
    expect(hasOgdilac("URY")).toBe(true);
  });

  test("Uruguay matches the figures printed on the OGDILAC sheet", () => {
    const uy = sheet("URY");
    const idx = Object.fromEntries(uy.indices.map((i) => [i.code, i]));
    expect(printIndex(idx.ONU.latest.value)).toBe("0.901");
    expect(idx.ONU.latest.year).toBe(2024);
    expect(idx.ONU.latest.world_rank).toBe(25);
    expect(idx.ONU.latest.alc_rank).toBe(1);
    expect(idx.ONU.series.map((p) => p.year)).toEqual([
      2003, 2004, 2005, 2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024,
    ]);
    expect(printIndex(idx.BM.latest.value)).toBe("0.908");
    expect(idx.BM.latest.world_rank).toBe(23);
    expect(idx.BM.latest.alc_rank).toBe(3);
    expect(printIndex(idx.UIT.latest.value)).toBe("0.947");
    expect(idx.UIT.latest.world_rank).toBe(47);
    expect(printIndex(idx.GAIR.latest.value)).toBe("0.585");
    expect(printIndex(idx.NRI.latest.value)).toBe("0.540");
    expect(printIndex(idx.ILIA.latest.value)).toBe("0.623");
    expect(idx.ILIA.latest.world_rank).toBeNull();
    expect(idx.ILIA.latest.alc_rank).toBe(3);
    expect(printIndex(idx.OCDE.latest.value)).toBe("0.676");
    expect(idx.OCDE.latest.edition_rank).toBe(2);
    expect(idx.OCDE.latest.world_rank).toBeNull();

    const en = summarizeEnablers(uy.enablers);
    expect(en).toMatchObject({ total: 44, yes: 36, developing: 3, no: 5, other: 0, linked: 39, updated: "2026-10-01" });
    const agenda = uy.enablers.find((c) => c.id === 1);
    expect(agenda?.link).toBe(
      "https://www.gub.uy/uruguay-digital/comunicacion/publicaciones/agenda-uruguay-digital-2025-sociedad-digital-resiliente/agenda-uruguay",
    );
    expect(uy.projects).toHaveLength(113);
    expect(uy.lotl.map((r) => r.name)).toEqual(["Agesic"]);
    expect(uy.governance).toHaveLength(1);
    expect(uy.regulation).toHaveLength(9);
    expect(uy.systems).toHaveLength(35);
  });

  test("Colombia leads the DGI edition and Haiti is last on EGDI", () => {
    const col = sheet("COL").indices.find((i) => i.code === "OCDE");
    expect(printIndex(col!.latest.value)).toBe("0.736");
    expect(col!.latest.edition_rank).toBe(1);
    const hti = sheet("HTI").indices.find((i) => i.code === "ONU");
    expect(printIndex(hti!.latest.value)).toBe("0.212");
    expect(hti!.latest.world_rank).toBe(186);
    expect(hti!.latest.alc_rank).toBe(26);
    expect(sheet("SLV").indices.some((i) => i.code === "OCDE")).toBe(false);
    expect(sheet("NIC").indices.some((i) => i.code === "OCDE")).toBe(false);
  });

  test("every cell is sourced and every subindex has a label", () => {
    const catalog = JSON.parse(readFileSync(join(DIR, "_catalog.json"), "utf8")) as OgdilacCatalog;
    const columns = new Set(subindexColumns());
    for (const sub of catalog.subindices) expect(columns.has(sub.column)).toBe(true);
    expect(subindexLabel("hci_human_capital_index", "es")).toBe("Capital humano");

    let lotl = 0;
    let projects = 0;
    for (const iso of OGDILAC_ISO3) {
      const s = sheet(iso);
      expect(s.retrieved_at).toBe("2026-10-02");
      expect(s.ficha).toBe(`https://ogdilac.org/datos/fichaPais?country=${s.iso2}`);
      expect(s.enablers).toHaveLength(44);
      expect(summarizeEnablers(s.enablers).other).toBe(0);
      for (const cell of s.enablers) {
        if (cell.link) expect(cell.link.startsWith("http")).toBe(true);
      }
      for (const index of s.indices) {
        expect(Number.isFinite(index.latest.value)).toBe(true);
        expect(index.series.length).toBeGreaterThan(0);
        if (index.code === "OCDE") expect(index.latest.world_rank).toBeNull();
      }
      for (const row of [...s.governance, ...s.regulation]) {
        if (row.link) expect(row.link.startsWith("http")).toBe(true);
      }
      for (const project of s.projects) {
        if (project.url) expect(project.url.startsWith("https://www.iadb.org/")).toBe(true);
      }
      lotl += s.lotl.length;
      projects += s.projects.length;
    }
    expect(lotl).toBe(37);
    expect(projects).toBe(2847);
  });

  test("citations resolve to OGDILAC and a page deeper than the landing", () => {
    const uy = sheet("URY");
    const cites = citationsFor(uy);
    const egdi = indexCitationId("ONU", "URY", 2024);
    expect(cites.some((c) => c.id === egdi && c.url === uy.ficha)).toBe(true);
    expect(inferSourceKey(egdi)).toBe("OGDILAC");
    expect(sourceFor(egdi).acronym).toBe("OGDILAC");
    expect(deepLinkFor(egdi)).toBe("https://ogdilac.org/datos/fichaPais?country=UY");
    expect(deepLinkFor(egdi)).not.toBe(sourceFor(egdi).url_root);
    for (const id of [
      "ogdilac-dgi-ury-2023",
      "ogdilac-gci-ury-2024",
      "ogdilac-nri-ury-2025",
      "ogdilac-habilitadores-ury-2026",
    ]) {
      expect(inferSourceKey(id)).toBe("OGDILAC");
      expect(deepLinkFor(id)).toBe("https://ogdilac.org/datos/fichaPais?country=UY");
    }
    expect(deepLinkFor("ogdilac-dgi-latam-2023")).toBe(
      "https://ogdilac.org/datos/indices-internacionales",
    );
    expect(deepLinkFor("ogdilac-hab-inst-ury-2026")).toBe(
      "https://ogdilac.org/datos/fichaPais?country=UY",
    );
    // Sub-score ids carry a column of variable length; the iso sits before the year.
    for (const id of [
      "ogdilac-sub-gci-technical-measures-ury-2024",
      "ogdilac-sub-ilia-investigacion-desarrollo-adopcion-ury-2025",
      "ogdilac-sub-nri-people-ury-2025",
    ]) {
      expect(inferSourceKey(id)).toBe("OGDILAC");
      expect(deepLinkFor(id)).toBe("https://ogdilac.org/datos/fichaPais?country=UY");
    }
    expect(deepLinkFor("ogdilac-sub-dgi-user-driven-latam-2023")).toBe(
      "https://ogdilac.org/datos/indices-internacionales",
    );
    const catalog = JSON.parse(readFileSync(join(DIR, "_catalog.json"), "utf8")) as OgdilacCatalog;
    const evidence = evidenceCitations(uy, catalog);
    expect(evidence).toHaveLength(39);
    const agenda = evidence.find((c) => c.id === enablerEvidenceId("URY", 1));
    expect(agenda?.url).toBe(
      "https://www.gub.uy/uruguay-digital/comunicacion/publicaciones/agenda-uruguay-digital-2025-sociedad-digital-resiliente/agenda-uruguay",
    );
    expect(agenda?.url).not.toBe("https://ogdilac.org/");
    const open = activeBidProjects(uy.projects);
    expect(open.filter((p) => p.status === "Implementación")).toHaveLength(20);
    expect(open.filter((p) => p.status === "Preparación")).toHaveLength(2);
    expect(open.some((p) => p.status === "Cerrado")).toBe(false);
    const agesic = uy.projects.find((p) => p.id === "TC0010036");
    expect(agesic?.url).toBe("https://www.iadb.org/es/proyecto/TC0010036");
  });
});
