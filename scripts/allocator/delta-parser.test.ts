/**
 * Pins the regulatory-instrument delta parser (allocator panel) against real
 * fixtures captured from official sources on 2026-09-01:
 * - BCB "exibenormativo" API for Resolução CMN nº 4.966/2021 (amendment log)
 *   and Resolução CMN nº 5.244/2025 (amending act with quoted new wording);
 * - the DOF text layer of Banxico Circular 11/2026 (amends Circular 3/2012).
 *
 * The regression this file pins: a delta must come out of the authority's own
 * text (provision refs, effective dates, signatories), never be invented. No
 * network, no key. Run with `bun test`.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  atomizeArticleRefs,
  atomizeBanxicoAdditions,
  htmlToText,
  parseBanxicoResolutive,
  parseBcbAmendingAct,
  parseBcbAtualizacoes,
  parseBrDate,
  parseLongDate,
} from "./delta-parser";

const FIX = join(import.meta.dir, "fixtures");
const load = (f: string) => readFileSync(join(FIX, f), "utf8");

const bcb4966 = JSON.parse(load("bcb-res-cmn-4966.json")).conteudo[0];
const bcb5244 = JSON.parse(load("bcb-res-cmn-5244.json")).conteudo[0];
const banxicoC11 = load("banxico-circular-11-2026.txt");

describe("date helpers", () => {
  test("parses Brazilian slash dates incl. ordinal day", () => {
    expect(parseBrDate("1º/9/2025")).toBe("2025-09-01");
    expect(parseBrDate("29/11/2021")).toBe("2021-11-29");
    expect(parseBrDate("sin fecha")).toBeUndefined();
  });
  test("parses long-form pt/es dates", () => {
    expect(parseLongDate("1º de setembro de 2025")).toBe("2025-09-01");
    expect(parseLongDate("17 de junio de 2026")).toBe("2026-06-17");
    expect(parseLongDate("un día cualquiera")).toBeUndefined();
  });
});

describe("BCB Atualizacoes amendment log (Res. CMN 4.966/2021)", () => {
  const events = parseBcbAtualizacoes(bcb4966.Atualizacoes as string);

  test("finds the four amending acts in order", () => {
    expect(events.map((e) => e.amending_act)).toEqual([
      "Resolução CMN nº 5.019/2022",
      "Resolução CMN nº 5.100/2023",
      "Resolução CMN nº 5.146/2024",
      "Resolução CMN nº 5.244/2025",
    ]);
  });

  test("5.244/2025: effective date and provision-level changes", () => {
    const e = events[3];
    expect(e.effective).toBe("2025-09-01");
    const amended = e.changes.filter((c) => c.kind === "amended").map((c) => c.provision);
    const added = e.changes.filter((c) => c.kind === "added").map((c) => c.provision);
    expect(amended).toEqual(["art. 49, § 2º"]);
    expect(added).toContain("art. 3º, § 6º");
    expect(added.join(" ")).toContain("art. 49, § 2º");
  });

  test("5.100/2023 carries all three change kinds incl. revocations", () => {
    const e = events[1];
    expect(e.effective).toBe("2023-10-01");
    const kinds = new Set(e.changes.map((c) => c.kind));
    expect(kinds).toEqual(new Set(["amended", "added", "repealed"]));
    const repealed = e.changes.filter((c) => c.kind === "repealed").map((c) => c.provision);
    expect(repealed).toContain("art. 13, parágrafo único");
  });

  test("an empty log yields no events (honest no-delta input)", () => {
    expect(parseBcbAtualizacoes("")).toEqual([]);
  });
});

describe("BCB amending act body (Res. CMN 5.244/2025)", () => {
  const act = parseBcbAmendingAct(bcb5244.Texto as string);

  test("effective date parsed from 'entra em vigor'", () => {
    expect(act.effective).toBe("2025-09-01");
  });

  test("signatory is the BCB president, from the primary text", () => {
    expect(act.signatory?.name).toBe("GABRIEL MURICCA GALÍPOLO");
    expect(act.signatory?.title).toStartWith("Presidente do Banco Central do Brasil");
  });

  test("quoted (NR) blocks yield new wording for arts. 3º and 49", () => {
    const provisions = act.new_wording.map((w) => w.provision);
    expect(provisions).toContain("Art. 3º");
    expect(provisions).toContain("Art. 49");
    const art49 = act.new_wording.find((w) => w.provision === "Art. 49");
    expect(art49?.excerpt).toContain("100% (cem por cento)");
    // dotted continuation fillers must not leak into excerpts
    expect(art49?.excerpt).not.toMatch(/\.{4,}/);
  });
});

describe("Banxico resolutive sentence (Circular 11/2026 -> Circular 3/2012)", () => {
  const res = parseBanxicoResolutive(banxicoC11);

  test("DOF date and asunto from the gazette header", () => {
    expect(res.dof_date).toBe("2026-06-17");
    expect(res.asunto).toContain("MODIFICACIONES A LA CIRCULAR");
    expect(res.asunto).toContain("3/2012");
  });

  test("modified articles are atomized per article, qualifiers attached", () => {
    expect(res.modified).toContain("4");
    expect(res.modified).toContain("8");
    expect(res.modified).toContain("14, párrafos primero y último");
    expect(res.modified).toContain("76, párrafo sexto");
    // "17 Ter" must not be split away from its fracciones
    expect(res.modified.some((p) => p.startsWith("17 Ter"))).toBe(true);
  });

  test("additions and derogations resolve to article 14", () => {
    expect(res.added.join(" | ")).toContain("art");
    expect(res.added.join(" | ")).toContain("14");
    expect(res.repealed.length).toBeGreaterThan(0);
    expect(res.repealed.join(" | ")).toContain("14");
  });

  test("signatories with office titles come from the DOF text", () => {
    expect(res.signatories.length).toBeGreaterThanOrEqual(2);
    const names = res.signatories.map((s) => s.name);
    expect(names).toContain("Othón Martino Moreno González");
    const titles = res.signatories.map((s) => s.title).join(" ");
    expect(titles).toContain("Director General");
  });
});

describe("provision atomizer edge cases", () => {
  test("plain enumeration", () => {
    expect(atomizeArticleRefs("los artículos 4, 5, 8")).toEqual(["4", "5", "8"]);
  });
  test("Bis/Ter articles keep their qualifier chains", () => {
    expect(
      atomizeArticleRefs("24 Bis, fracción III, párrafo primero, y 76, párrafo sexto"),
    ).toEqual(["24 Bis, fracción III, párrafo primero", "76, párrafo sexto"]);
  });
  test("additions inherit the target article of the trailing clause", () => {
    const out = atomizeBanxicoAdditions(
      "el párrafo segundo a la fracción II, y la fracción II Bis al artículo 14",
    );
    expect(out.length).toBe(2);
    expect(out[0]).toContain("(art. 14)");
    expect(out[1]).toContain("artículo 14");
  });
});

describe("htmlToText", () => {
  test("strips tags/entities and collapses whitespace", () => {
    expect(htmlToText("<p>a&nbsp;&amp;&nbsp;b</p><div>c</div>")).toBe("a & b\nc");
  });
});
