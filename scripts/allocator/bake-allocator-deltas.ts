/**
 * Deterministic bake: public/data/allocator/raw/ (committed official
 * snapshots) -> public/data/allocator/instrument-deltas/*.json + _index.json.
 *
 *   bun run scripts/allocator/bake-allocator-deltas.ts [--check]
 *
 * Offline and reproducible: no fetch, no Date.now — generated_at is the max
 * retrieved_at across inputs (sticky, byte-identical rebuilds, same discipline
 * as build-positions-index.ts). Every doc passes the citation validator before
 * being written; a validation failure aborts the bake (exit 1) rather than
 * shipping a dishonest record. --check verifies the committed outputs match a
 * fresh in-memory bake byte for byte. Also validates rolodex.json.
 *
 * --check gates prebuild (and is pinned by bake-check.test.ts), so a raw
 * snapshot edited without re-baking, or a hand-edited output, fails the build.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AllocatorCitation,
  AllocatorDeltaIndex,
  AllocatorRolodex,
  AmendmentEvent,
  InstrumentDeltaDoc,
} from "../../src/types/allocator";
import {
  validateDeltaDoc,
  validateRolodexEntry,
} from "./citation-validator";
import {
  parseBanxicoResolutive,
  parseBcbAmendingAct,
  parseBcbAtualizacoes,
} from "./delta-parser";

const ALLOC_DIR = join(import.meta.dir, "../../public/data/allocator");
const RAW = join(ALLOC_DIR, "raw");
const OUT = join(ALLOC_DIR, "instrument-deltas");

const readJson = <T = any>(p: string): T => JSON.parse(readFileSync(p, "utf8"));
const fileSha256 = (p: string): string =>
  createHash("sha256").update(readFileSync(p)).digest("hex");

const BCB_NORM_URL = (numero: number) =>
  `https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o%20CMN&numero=${numero}`;

/** "Resolução CMN nº 5.244/2025" -> 5244 */
function actNumero(act: string): number | undefined {
  const m = act.match(/n[ºo°]?\s*([\d.]+)\/\d{4}/);
  return m ? Number(m[1].replace(/\./g, "")) : undefined;
}

function bakeBrazil(meta: { retrieved_at: string }): InstrumentDeltaDoc {
  const consolidated = readJson(join(RAW, "BCB__res-cmn-4966.json")).conteudo[0];
  const amending = readJson(join(RAW, "BCB__res-cmn-5244.json")).conteudo[0];

  const history: AmendmentEvent[] = parseBcbAtualizacoes(
    consolidated.Atualizacoes as string,
  ).map((e) => {
    const numero = actNumero(e.amending_act);
    return numero ? { ...e, amending_act_url: BCB_NORM_URL(numero) } : e;
  });
  if (history.length === 0) {
    throw new Error("BCB 4966: empty amendment log; expected a delta");
  }

  const latest = history[history.length - 1];
  const prior = history.length > 1 ? history[history.length - 2] : undefined;

  // Attach the amending act's quoted new wording to the matching provisions.
  const act = parseBcbAmendingAct(amending.Texto as string);
  for (const change of latest.changes) {
    const artNum = change.provision.match(/art\.\s*(\d+º?)/i)?.[1];
    if (!artNum) continue;
    const wording = act.new_wording.find((w) => w.provision === `Art. ${artNum}`);
    if (wording) change.new_text_excerpt = wording.excerpt;
  }

  const citations: AllocatorCitation[] = [
    {
      id: "alloc-bcb-res-cmn-4966-consolidada",
      source: "Banco Central do Brasil",
      title: `${consolidated.Titulo} (texto consolidado, ${consolidated.DOU})`,
      url: BCB_NORM_URL(4966),
      retrieved_at: meta.retrieved_at,
      year: 2021,
      kind: "central-bank",
    },
    {
      id: "alloc-bcb-res-cmn-5244-2025",
      source: "Banco Central do Brasil",
      title: `${amending.Titulo}, de 28/8/2025 (${amending.DOU})`,
      url: BCB_NORM_URL(5244),
      retrieved_at: meta.retrieved_at,
      year: 2025,
      kind: "central-bank",
    },
  ];

  const gems = readJson(join(RAW, "GEMS__publications-2025.json"));
  for (const pub of gems.publications as Array<{ title: string; url: string; year: number }>) {
    citations.push({
      id: `alloc-gems-${pub.url.includes("private") ? "private" : "public"}-lending-${pub.year}`,
      source: "GEMs Risk Database Consortium",
      title: `${pub.title}. Contexto de riesgo de crédito en mercados emergentes; no se reproducen cifras (PDF sin capa de texto).`,
      url: pub.url,
      retrieved_at: gems.retrieved_at,
      year: pub.year,
      kind: "gems",
    });
  }

  return {
    id: "delta-bra-cmn-res-4966",
    iso3: "BRA",
    axis: "regulacion-financiera",
    instrument: "Resolução CMN nº 4.966/2021",
    authority: "Conselho Monetário Nacional / Banco Central do Brasil",
    subject_es:
      "Criterios contables para instrumentos financieros y pérdida crediticia esperada (régimen tipo IFRS 9) de las instituciones supervisadas por el BCB.",
    status: "delta",
    version_before: {
      label: prior
        ? `Redacción anterior: texto con las modificaciones hasta la ${prior.amending_act}`
        : "Redacción anterior",
      date: prior?.effective,
      url: prior?.amending_act_url ?? BCB_NORM_URL(4966),
    },
    version_after: {
      label: `Texto consolidado vigente (versión ${consolidated.VersaoNormativo}, incluye la ${latest.amending_act})`,
      date: latest.effective ?? act.effective,
      url: BCB_NORM_URL(4966),
      gazette_ref: String(amending.DOU),
    },
    latest_delta: latest,
    history,
    citations,
    retrieved_at: meta.retrieved_at,
    source_snapshot_sha256: fileSha256(join(RAW, "BCB__res-cmn-4966.json")),
  };
}

function bakeMexico(meta: { retrieved_at: string }): InstrumentDeltaDoc {
  const index = readJson(join(RAW, "BANXICO__circular-3-2012-index.json"));
  const text = readFileSync(join(RAW, "BANXICO__circular-11-2026.txt"), "utf8");
  const res = parseBanxicoResolutive(text);

  const doc = (label: string) =>
    (index.documents as Array<{ label: string; url: string }>).find((d) => d.label === label);
  const c11 = doc("Circular 11/2026");
  const c10 = doc("Circular 10/2026");
  const base = doc("Circular 3/2012");
  if (!c11 || !base) throw new Error("Banxico index: missing Circular 11/2026 or base document");

  const changes = [
    ...res.modified.map((p) => ({ kind: "amended" as const, provision: `art. ${p}` })),
    ...res.added.map((p) => ({ kind: "added" as const, provision: p })),
    ...res.repealed.map((p) => ({ kind: "repealed" as const, provision: p })),
  ];
  if (changes.length === 0) {
    throw new Error("Banxico C11/2026: resolutive sentence parsed to zero changes");
  }

  const signatories = res.signatories
    .map((s) => `${s.name} (${s.title})`)
    .join("; ");

  const latestDelta: AmendmentEvent = {
    amending_act: "Circular 11/2026",
    amending_act_url: c11.url,
    effective: undefined,
    summary: `${res.asunto ?? "Modificaciones a la Circular 3/2012"}. Entra en vigor el día hábil bancario siguiente a su publicación en el DOF. Firmantes: ${signatories}.`,
    changes,
  };

  // The authority's own index IS the amendment chain, so carry ALL of it,
  // oldest first. It was previously capped at the 8 most recent, which the
  // panel then reported as "{n} modificaciones registradas": a hard count,
  // stated as fact, that understated a 38-amendment instrument by 30. A cap
  // is invisible to the reader, so the chain is either complete or it lies.
  // The entry for the act we actually parsed carries its provision-level
  // changes (as the BCB chain does), so a stub never stands in for it.
  const history: AmendmentEvent[] = (index.documents as Array<{ label: string; url: string }>)
    .filter((d) => d.label !== "Circular 3/2012")
    .reverse()
    .map((d) =>
      d.label === latestDelta.amending_act
        ? latestDelta
        : {
            amending_act: d.label,
            amending_act_url: d.url,
            changes: [],
            summary: "Circular modificatoria registrada en el índice oficial de Banxico (detalle en el PDF oficial).",
          },
    );

  return {
    id: "delta-mex-banxico-circular-3-2012",
    iso3: "MEX",
    axis: "sistemas-de-pago",
    instrument: "Circular 3/2012 (Banco de México)",
    authority: "Banco de México",
    subject_es:
      "Disposiciones aplicables a las operaciones de las instituciones de crédito; la Circular 11/2026 amplía los niveles de operación de las cuentas de depósito a la vista en moneda nacional.",
    status: "delta",
    version_before: {
      label: c10
        ? "Redacción anterior: texto con las modificaciones hasta la Circular 10/2026"
        : "Redacción anterior (ver índice oficial de modificaciones)",
      url: c10?.url ?? index.url,
    },
    version_after: {
      label: "Texto vigente: redacción dada por la Circular 11/2026",
      date: res.dof_date,
      url: c11.url,
      gazette_ref: res.dof_date
        ? `DOF ${res.dof_date} (reimpresión oficial en el PDF de Banxico)`
        : undefined,
    },
    latest_delta: latestDelta,
    history,
    citations: [
      {
        id: "alloc-banxico-circular-11-2026",
        source: "Banco de México",
        title: "Circular 11/2026, modificaciones a la Circular 3/2012 (niveles de operación de cuentas de depósito a la vista), DOF 17/06/2026",
        url: c11.url,
        retrieved_at: meta.retrieved_at,
        year: 2026,
        kind: "central-bank",
      },
      {
        id: "alloc-banxico-circular-3-2012-indice",
        source: "Banco de México",
        title: "Índice oficial de la Circular 3/2012 y sus circulares modificatorias",
        url: index.url,
        retrieved_at: String(index.retrieved_at),
        year: 2026,
        kind: "central-bank",
      },
    ],
    retrieved_at: meta.retrieved_at,
    source_snapshot_sha256: fileSha256(join(RAW, "BANXICO__circular-11-2026.txt")),
  };
}

function bakeColombia(meta: { retrieved_at: string }): InstrumentDeltaDoc {
  const sfc = readJson(join(RAW, "SFC__ce-001-2026.json"));
  return {
    id: "delta-col-sfc-circular-basica-juridica",
    iso3: "COL",
    axis: "finanzas-abiertas",
    instrument: String(sfc.instrument),
    authority: "Superintendencia Financiera de Colombia",
    subject_es:
      "Instrucciones generales aplicables a las entidades vigiladas; la Circular Externa 001 de 2026 modifica el régimen de finanzas abiertas de la Circular Básica Jurídica.",
    status: "blocked",
    blocked_reason_es: String(sfc.blocked_reason_es),
    history: [
      {
        amending_act: String(sfc.amending_act),
        amending_act_url: String(sfc.amending_act_url),
        changes: [],
        summary:
          "Evento de modificación registrado con permalink oficial; el detalle por instrucción no se reproduce (ver blocked_reason_es).",
      },
    ],
    citations: [
      {
        id: "alloc-sfc-ce-001-2026",
        source: "Superintendencia Financiera de Colombia",
        title: "Circular Externa 001 de 2026 (3 de febrero), PDF oficial (documento escaneado)",
        url: String(sfc.amending_act_url),
        retrieved_at: String(sfc.retrieved_at),
        year: 2026,
        kind: "regulator",
      },
      {
        id: "alloc-sfc-circulares-externas-2026",
        source: "Superintendencia Financiera de Colombia",
        title: "Listado oficial de Circulares Externas 2026",
        url: String(sfc.listing_url),
        retrieved_at: String(sfc.retrieved_at),
        year: 2026,
        kind: "regulator",
      },
    ],
    retrieved_at: String(sfc.retrieved_at),
  };
}

function bake(): { docs: InstrumentDeltaDoc[]; index: AllocatorDeltaIndex } {
  const meta = readJson(join(RAW, "_meta.json"));
  const docs = [
    bakeBrazil(meta),
    bakeMexico(meta),
    bakeColombia(meta),
  ];

  const issues: string[] = [];
  for (const doc of docs) issues.push(...validateDeltaDoc(doc));

  const rolodexPath = join(ALLOC_DIR, "rolodex.json");
  if (existsSync(rolodexPath)) {
    const rolodex = readJson<AllocatorRolodex>(rolodexPath);
    for (const entry of rolodex.entries) issues.push(...validateRolodexEntry(entry));
    for (const entry of rolodex.entries) {
      if (!rolodex.axes[entry.axis]) {
        issues.push(`rolodex ${entry.id}: axis "${entry.axis}" has no label in axes`);
      }
      if (entry.linked_persona) {
        const personaPath = join(
          import.meta.dir,
          "../../public/data/personas",
          `${entry.linked_persona}.json`,
        );
        if (!existsSync(personaPath)) {
          issues.push(`rolodex ${entry.id}: linked_persona "${entry.linked_persona}" does not exist`);
        }
      }
    }
  }

  if (issues.length > 0) {
    console.error(`bake-allocator-deltas: ${issues.length} validation issue(s):`);
    for (const issue of issues) console.error(`  - ${issue}`);
    process.exit(1);
  }

  const generated_at = docs
    .map((d) => d.retrieved_at)
    .sort()
    .at(-1)!;
  const index: AllocatorDeltaIndex = {
    generated_at,
    docs: docs.map((d) => ({
      id: d.id,
      iso3: d.iso3,
      axis: d.axis,
      instrument: d.instrument,
      authority: d.authority,
      subject_es: d.subject_es,
      status: d.status,
      latest_change: d.latest_delta?.amending_act ?? d.history?.at(-1)?.amending_act,
      effective: d.latest_delta?.effective ?? d.version_after?.date,
      retrieved_at: d.retrieved_at,
    })),
  };
  return { docs, index };
}

function main(): void {
  const check = process.argv.includes("--check");
  const { docs, index } = bake();
  const outputs: Array<[string, string]> = [
    ...docs.map((d): [string, string] => [
      join(OUT, `${d.id}.json`),
      JSON.stringify(d, null, 1),
    ]),
    [join(OUT, "_index.json"), JSON.stringify(index, null, 1)],
  ];

  if (check) {
    const stale = outputs.filter(
      ([p, body]) => !existsSync(p) || readFileSync(p, "utf8") !== body,
    );
    if (stale.length > 0) {
      console.error(
        `bake-allocator-deltas --check: ${stale.length} output(s) out of date: ${stale
          .map(([p]) => p)
          .join(", ")}. Re-run bun run scripts/allocator/bake-allocator-deltas.ts`,
      );
      process.exit(1);
    }
    console.log("bake-allocator-deltas --check: outputs up to date");
    return;
  }

  mkdirSync(OUT, { recursive: true });
  for (const [p, body] of outputs) writeFileSync(p, body);
  console.log(
    `bake-allocator-deltas: wrote ${outputs.length} files (${docs.length} docs + index), generated_at ${index.generated_at}`,
  );
}

main();
