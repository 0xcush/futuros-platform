/**
 * Pins the allocator citation/delta-doc validator: the structural half of the
 * honesty contract for public/data/allocator/**. What must never regress:
 * non-official or landing-page URLs, a "delta" without both version permalinks
 * or without provision-level changes, a "blocked" without its honest reason, a
 * named rolodex incumbent without a fetched primary source, fake sha256s, and
 * ids that collide with the regulation-instrument uppercase-ISO3 namespace.
 * No network, no key. Run with `bun test`.
 */

import { describe, expect, test } from "bun:test";
import type {
  AllocatorCitation,
  InstrumentDeltaDoc,
  RolodexEntry,
} from "../../src/types/allocator";
import {
  hostIsOfficial,
  validateCitation,
  validateDeltaDoc,
  validateRolodexEntry,
} from "./citation-validator";

const goodCitation: AllocatorCitation = {
  id: "alloc-bcb-res-5244-2025",
  source: "Banco Central do Brasil",
  title: "Resolução CMN nº 5.244, de 28/8/2025",
  url: "https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o%20CMN&numero=5244",
  retrieved_at: "2026-09-01",
  year: 2025,
  kind: "central-bank",
};

function goodDoc(): InstrumentDeltaDoc {
  return {
    id: "delta-bra-cmn-res-4966",
    iso3: "BRA",
    axis: "regulacion-financiera",
    instrument: "Resolução CMN nº 4.966/2021",
    authority: "Conselho Monetário Nacional / Banco Central do Brasil",
    subject_es: "Criterios contables para instrumentos financieros",
    status: "delta",
    version_before: {
      label: "Redacción dada por la Res. CMN 5.146/2024",
      url: "https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o%20CMN&numero=5146",
    },
    version_after: {
      label: "Texto consolidado vigente (v5)",
      url: "https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o%20CMN&numero=4966",
    },
    latest_delta: {
      amending_act: "Resolução CMN nº 5.244/2025",
      effective: "2025-09-01",
      changes: [{ kind: "amended", provision: "art. 49, § 2º" }],
    },
    citations: [goodCitation],
    retrieved_at: "2026-09-01",
    source_snapshot_sha256:
      "73acd25032185fe2ceacb42c0e5d22c1a185296539d4dd0bd630af5bdf46a12c",
  };
}

describe("hostIsOfficial", () => {
  test("accepts official domains and their subdomains", () => {
    expect(hostIsOfficial("https://www.bcb.gov.br/x")).toBe(true);
    expect(hostIsOfficial("https://anterior.banxico.org.mx/x")).toBe(true);
    expect(hostIsOfficial("https://www.gemsriskdatabase.org/a.pdf")).toBe(true);
  });
  test("rejects lookalikes and non-official hosts", () => {
    expect(hostIsOfficial("https://bcb.gov.br.evil.com/x")).toBe(false);
    expect(hostIsOfficial("https://legisweb.com.br/ley")).toBe(false);
    expect(hostIsOfficial("not a url")).toBe(false);
  });
});

describe("validateCitation", () => {
  test("a real official deep link passes clean", () => {
    expect(validateCitation(goodCitation)).toEqual([]);
  });
  test("http (non-https) is rejected", () => {
    const issues = validateCitation({ ...goodCitation, url: "http://www.bcb.gov.br/x" });
    expect(issues.join(" ")).toContain("https");
  });
  test("non-allowlisted domain is rejected (no third-party summaries)", () => {
    const issues = validateCitation({ ...goodCitation, url: "https://www.pwc.com.br/resumen" });
    expect(issues.join(" ")).toContain("official domain");
  });
  test("a bare landing page is not a citation", () => {
    const issues = validateCitation({ ...goodCitation, url: "https://www.bcb.gov.br/" });
    expect(issues.join(" ")).toContain("deep link");
  });
  test("uppercase-ISO3 id prefix collides with regulation namespace", () => {
    const issues = validateCitation({ ...goodCitation, id: "BRA-alloc-x" as never });
    expect(issues.join(" ")).toContain("regulation-instrument");
  });
  test("bad retrieved_at and em-dash in title are flagged", () => {
    const issues = validateCitation({
      ...goodCitation,
      retrieved_at: "01/09/2026",
      title: "Resolução — alterada",
    });
    expect(issues.join(" ")).toContain("ISO date");
    expect(issues.join(" ")).toContain("em-dash");
  });
});

describe("validateDeltaDoc", () => {
  test("a complete honest delta passes clean", () => {
    expect(validateDeltaDoc(goodDoc())).toEqual([]);
  });

  test("status delta without both version permalinks fails", () => {
    const doc = goodDoc();
    delete doc.version_before;
    const issues = validateDeltaDoc(doc);
    expect(issues.join(" ")).toContain("BOTH versions");
  });

  test("status delta without provision-level changes fails", () => {
    const doc = goodDoc();
    doc.latest_delta = { amending_act: "x", changes: [] };
    const issues = validateDeltaDoc(doc);
    expect(issues.join(" ")).toContain("provision-level change");
  });

  test("status blocked requires the honest reason", () => {
    const doc = goodDoc();
    doc.status = "blocked";
    delete doc.latest_delta;
    const issues = validateDeltaDoc(doc);
    expect(issues.join(" ")).toContain("blocked_reason_es");
  });

  test("status no-delta must not smuggle a delta", () => {
    const doc = goodDoc();
    doc.status = "no-delta";
    const issues = validateDeltaDoc(doc);
    expect(issues.join(" ")).toContain("no-delta");
  });

  test("GEMs alone cannot carry a delta doc (needs a primary source)", () => {
    const doc = goodDoc();
    doc.citations = [
      {
        ...goodCitation,
        id: "alloc-gems-private-2025",
        source: "GEMs Risk Database Consortium",
        kind: "gems",
        url: "https://www.gemsriskdatabase.org/wp-content/uploads/2025/10/gems-private-publication-summary-october-2025.pdf",
      },
    ];
    const issues = validateDeltaDoc(doc);
    expect(issues.join(" ")).toContain("primary citation");
  });

  test("truncated sha256 is rejected", () => {
    const doc = goodDoc();
    doc.source_snapshot_sha256 = "73acd25032185fe2";
    const issues = validateDeltaDoc(doc);
    expect(issues.join(" ")).toContain("64-hex");
  });
});

describe("validateDeltaDoc amendment chain", () => {
  // `history` is contracted as the FULL chain and the panel renders its length
  // as "{n} modificaciones registradas": a hard count a reader can carry into a
  // memo. A chain capped at the N most recent still ends somewhere, so pinning
  // "the chain ends at latest_delta" is what makes a silent truncation fail.
  const chained = (): InstrumentDeltaDoc => ({
    ...goodDoc(),
    history: [
      { amending_act: "Resolução CMN nº 5.146/2024", changes: [] },
      {
        amending_act: "Resolução CMN nº 5.244/2025",
        effective: "2025-09-01",
        changes: [{ kind: "amended", provision: "art. 49, § 2º" }],
      },
    ],
  });

  test("a chain that ends at the latest delta passes", () => {
    expect(validateDeltaDoc(chained())).toEqual([]);
  });

  test("a chain truncated before the latest delta is caught", () => {
    const doc = chained();
    // Exactly what a `.slice(0, N)` on a most-recent-first index produces: the
    // newest acts silently dropped, the count left looking authoritative.
    doc.history = doc.history!.slice(0, 1);
    const issues = validateDeltaDoc(doc);
    expect(issues.join(" ")).toContain("the chain must be the full log");
  });

  test("a label-only stub cannot stand in for the parsed act", () => {
    const doc = chained();
    doc.history![1] = { amending_act: "Resolução CMN nº 5.244/2025", changes: [] };
    const issues = validateDeltaDoc(doc);
    expect(issues.join(" ")).toContain("a stub must not stand in for the parsed act");
  });

  test("a doc with no history at all is still allowed (nothing is claimed)", () => {
    const doc = goodDoc();
    expect(doc.history).toBeUndefined();
    expect(validateDeltaDoc(doc)).toEqual([]);
  });
});

describe("validateRolodexEntry", () => {
  const entry: RolodexEntry = {
    id: "rolodex-mex-pagos-banxico-dg-sistemas-de-pagos",
    iso3: "MEX",
    axis: "sistemas-de-pago",
    institution: "Banco de México",
    office_es: "Dirección General de Sistemas de Pagos e Infraestructuras de Mercados",
    incumbent: {
      name: "Othón Martino Moreno González",
      cited_from: "Firma de la Circular 11/2026, DOF 17/06/2026",
      url: "https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-3-2012/%7B411F3A34-81D1-F17A-68DC-0B6121B53480%7D.pdf",
      retrieved_at: "2026-09-01",
    },
    directory_url:
      "https://www.banxico.org.mx/marco-normativo/normativa-emitida-por-el-banco-de-mexico/circular-3-2012/operaciones-instituciones-cre.html",
  };

  test("a cited public role passes clean", () => {
    expect(validateRolodexEntry(entry)).toEqual([]);
  });

  test("a named incumbent without a primary-source citation fails", () => {
    const issues = validateRolodexEntry({
      ...entry,
      incumbent: { name: "Alguien Inventado", cited_from: "", url: "", retrieved_at: "" },
    });
    expect(issues.join(" ")).toContain("cited_from");
    expect(issues.join(" ")).toContain("official domain");
  });

  test("an institution-level entry (no incumbent) is valid, honest coverage", () => {
    const { incumbent: _omit, ...rest } = entry;
    expect(validateRolodexEntry(rest as RolodexEntry)).toEqual([]);
  });

  // Regression: an official-but-bare homepage used to satisfy the incumbent
  // check, so a fabricated person could be "vouched" by banxico.org.mx/ alone.
  // Naming a living public figure needs a source that points at the record.
  test("a named incumbent vouched only by a bare landing page fails", () => {
    const issues = validateRolodexEntry({
      ...entry,
      incumbent: {
        name: "Persona Inventada",
        cited_from: "La portada del banco central",
        url: "https://www.banxico.org.mx/",
        retrieved_at: "2026-09-01",
      },
    });
    expect(issues.join(" ")).toContain("bare landing page");
  });

  test("a directory_url that is a bare homepage fails", () => {
    const issues = validateRolodexEntry({
      ...entry,
      directory_url: "https://www.banrep.gov.co/",
    });
    expect(issues.join(" ")).toContain("bare landing page");
  });

  test("an official deep link with only a query string still vouches", () => {
    const issues = validateRolodexEntry({
      ...entry,
      incumbent: {
        ...entry.incumbent!,
        url: "https://www.bcb.gov.br/?tipo=Resolucao&numero=5244",
      },
    });
    expect(issues).toEqual([]);
  });

  test("em-dashes in incumbent strings are caught", () => {
    const issues = validateRolodexEntry({
      ...entry,
      incumbent: { ...entry.incumbent!, cited_from: "Firma de la Circular 11/2026 — DOF" },
    });
    expect(issues.join(" ")).toContain("em-dash");
  });
});
