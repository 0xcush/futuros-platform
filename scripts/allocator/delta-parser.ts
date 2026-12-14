/**
 * Pure parsers that turn official regulatory records into provision-level
 * instrument deltas (allocator panel, /asignadores).
 *
 * Sources parsed (all public, all fetched by fetch-allocator-sources.ts):
 * - BCB "exibenormativo" API JSON: the `Atualizacoes` field is the authority's
 *   own amendment log ("Resolução CMN nº 5.244/2025 - Alteração a partir de
 *   1º/9/2025 - Nova redação: art. 49, § 2º. Inclusão: ..."), and an amending
 *   act's `Texto` quotes the new wording of each provision, ending "(NR)".
 * - Banxico amending circulars as reprinted in the DOF (text layer of the
 *   official PDF): one resolutive sentence enumerates modified/added/repealed
 *   articles of Circular 3/2012.
 *
 * Everything here is deterministic and offline: no fetch, no Date.now. The
 * fetch step and the bake step live in separate scripts so unit tests run on
 * committed fixtures only.
 */

import type {
  AmendmentEvent,
  ProvisionChange,
} from "../../src/types/allocator";

/* ------------------------------------------------------------------ */
/* shared helpers                                                      */
/* ------------------------------------------------------------------ */

/** "1º/9/2025" | "29/11/2021" -> "2025-09-01" (returns undefined on no-parse). */
export function parseBrDate(raw: string): string | undefined {
  const m = raw.match(/(\d{1,2})º?\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/);
  if (!m) return undefined;
  const [, d, mo, y] = m;
  return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

const PT_ES_MONTHS: Record<string, number> = {
  janeiro: 1, fevereiro: 2, marco: 3, março: 3, abril: 4, maio: 5, junho: 6,
  julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
  enero: 1, febrero: 2, marzo: 3, mayo: 5, junio: 6, julio: 7,
  septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

/** "1º de setembro de 2025" / "17 de junio de 2026" -> ISO date. */
export function parseLongDate(raw: string): string | undefined {
  const m = raw.match(/(\d{1,2})º?\s+de\s+([a-zA-Záéíóúçã]+)\s+de\s+(\d{4})/i);
  if (!m) return undefined;
  const month = PT_ES_MONTHS[m[2].toLowerCase()];
  if (!month) return undefined;
  return `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

/** Strip HTML tags and entities down to plain text with collapsed whitespace. */
export function htmlToText(html: string): string {
  const noTags = html
    .replace(/<\s*(?:br|p|div|li|tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  const unescaped = noTags
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\u200b|\u00ad/g, "");
  return unescaped.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

/* ------------------------------------------------------------------ */
/* BCB: Atualizacoes amendment log                                     */
/* ------------------------------------------------------------------ */

/**
 * One entry of the BCB amendment log looks like:
 *   "Resolução CMN nº 5.100/2023 - Alteração, a partir de 1º/10/2023 -
 *    Nova redação: art. 23; art. 74, caput. Inclusão: art. 13, §§ 1º a 4º.
 *    Revogação: art. 13, parágrafo único."
 * Kinds map: Nova redação -> amended, Inclusão -> added, Revogação -> repealed.
 */
const BCB_KIND_MARKERS: Array<[RegExp, ProvisionChange["kind"]]> = [
  [/Nova redação:/i, "amended"],
  [/Inclus[aã]o:/i, "added"],
  [/Revoga[cç][aã]o:/i, "repealed"],
];

/** Split a BCB provision enumeration on ";" boundaries that start a new "art.". */
function splitBcbProvisions(segment: string): string[] {
  return segment
    .split(/;\s*(?:e\s+)?(?=art)/i)
    .map((p) => p.replace(/[.;\s]+$/g, "").replace(/^e\s+/i, "").trim())
    .filter((p) => p.length > 0);
}

export function parseBcbAtualizacoes(atualizacoes: string): AmendmentEvent[] {
  const entries = atualizacoes
    .split(";#")
    .map((e) => e.trim())
    .filter((e) => e.length > 0);

  const events: AmendmentEvent[] = [];
  for (const entry of entries) {
    // "ACT - [Alteração(, )a partir de DATE - ]REST"
    const m = entry.match(
      /^(?<act>.+?\d{4})\s*-\s*(?:Altera[cç][aã]o[,]?\s*a partir de\s*(?<eff>[^-]+?)\s*-\s*)?(?<rest>.*)$/s,
    );
    if (!m || !m.groups) continue;
    const act = m.groups.act.trim();
    const effective = m.groups.eff ? parseBrDate(m.groups.eff) : undefined;
    const rest = m.groups.rest ?? "";

    // Locate each kind marker and take the text until the next marker.
    const found: Array<{ kind: ProvisionChange["kind"]; start: number; end: number }> = [];
    for (const [marker, kind] of BCB_KIND_MARKERS) {
      const hit = rest.match(marker);
      if (hit && hit.index !== undefined) {
        found.push({ kind, start: hit.index, end: hit.index + hit[0].length });
      }
    }
    found.sort((a, b) => a.start - b.start);

    const changes: ProvisionChange[] = [];
    for (let i = 0; i < found.length; i++) {
      const segEnd = i + 1 < found.length ? found[i + 1].start : rest.length;
      const segment = rest.slice(found[i].end, segEnd);
      for (const provision of splitBcbProvisions(segment)) {
        changes.push({ kind: found[i].kind, provision });
      }
    }

    events.push({ amending_act: act, effective, changes });
  }
  return events;
}

/* ------------------------------------------------------------------ */
/* BCB: amending-act body (new wording per provision)                  */
/* ------------------------------------------------------------------ */

export interface BcbAmendingAct {
  /** ISO date from "entra em vigor em ..." when stated */
  effective?: string;
  /** signatory as printed at the foot of the act */
  signatory?: { name: string; title: string };
  /** new wording blocks: provision head -> substantive excerpt (dots stripped) */
  new_wording: Array<{ provision: string; excerpt: string }>;
}

const MAX_EXCERPT = 800;

export function parseBcbAmendingAct(textoHtml: string): BcbAmendingAct {
  const text = htmlToText(textoHtml);
  const flat = text.replace(/\n/g, " ");

  let effective: string | undefined;
  const eff = flat.match(/entra em vigor em\s+([^.]+)\./i);
  if (eff) effective = parseLongDate(eff[1]) ?? parseBrDate(eff[1]);

  let signatory: BcbAmendingAct["signatory"];
  // e.g. "GABRIEL MURICCA GALÍPOLO Presidente do Banco Central do Brasil"
  const sig = flat.match(
    /([A-ZÁÉÍÓÚÂÊÔÃÕÇ]{2,}(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ]{2,}){1,4})\s+(Presidente do Banco Central do Brasil[^.]*)\s*$/,
  );
  if (sig) signatory = { name: sig[1].trim(), title: sig[2].trim() };

  // Quoted blocks: “Art. 49. ..... § 2º ... ” (NR)
  const new_wording: BcbAmendingAct["new_wording"] = [];
  const blockRe = /[“"](Art\.\s*\d+[^”]*?)[”"]\s*\(NR\)/g;
  let hit: RegExpExecArray | null;
  while ((hit = blockRe.exec(flat)) !== null) {
    const block = hit[1];
    const head = block.match(/^Art\.\s*\d+º?(?:-[A-Z])?/);
    if (!head) continue;
    // Drop the "....." continuation fillers, keep substantive sentences.
    const substantive = block
      .replace(/\.{4,}/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    new_wording.push({
      provision: head[0],
      excerpt:
        substantive.length > MAX_EXCERPT
          ? `${substantive.slice(0, MAX_EXCERPT).trimEnd()} [...]`
          : substantive,
    });
  }

  return { effective, signatory, new_wording };
}

/* ------------------------------------------------------------------ */
/* Banxico: DOF resolutive sentence of an amending circular            */
/* ------------------------------------------------------------------ */

export interface BanxicoSignatory {
  title: string;
  name: string;
}

export interface BanxicoResolutive {
  /** DOF publication date (ISO) from the page header, when present */
  dof_date?: string;
  /** the ASUNTO line, e.g. "MODIFICACIONES A LA CIRCULAR 3/2012 (...)" */
  asunto?: string;
  modified: string[];
  added: string[];
  repealed: string[];
  signatories: BanxicoSignatory[];
}

/**
 * Atomize "los artículos 4, 5, 8, 14, párrafos primero y último, 15, fracción
 * II, 17 Ter, fracciones I y III, ..." into per-article provision strings. A
 * comma-token starting with a number opens a new provision; qualifier tokens
 * (párrafo/fracción/inciso...) attach to the current one.
 */
export function atomizeArticleRefs(enumeration: string): string[] {
  const cleaned = enumeration
    .replace(/\blos art[íi]culos\b/gi, "")
    .replace(/\bel art[íi]culo\b/gi, "")
    .trim();
  const tokens = cleaned.split(/,\s*/);
  const out: string[] = [];
  let current = "";
  for (let token of tokens) {
    token = token.replace(/^y\s+/i, "").trim();
    if (!token) continue;
    if (/^\d+(\s+(Bis|Ter|Qu[áa]ter|Quinquies))*$/i.test(token)) {
      if (current) out.push(current);
      current = token;
    } else if (current) {
      current += `, ${token}`;
    }
  }
  if (current) out.push(current);
  return out.map((p) => p.replace(/[.;\s]+$/g, ""));
}

export function parseBanxicoResolutive(pdfText: string): BanxicoResolutive {
  const flat = pdfText.replace(/\s+/g, " ").trim();

  let dof_date: string | undefined;
  const dof = flat.match(
    /(?:Lunes|Martes|Mi[ée]rcoles|Jueves|Viernes|S[áa]bado|Domingo)\s+(\d{1,2}\s+de\s+\w+\s+de\s+\d{4})\s+DIARIO OFICIAL/i,
  );
  if (dof) dof_date = parseLongDate(dof[1]);

  let asunto: string | undefined;
  const asuntoM = flat.match(/ASUNTO:\s*(.+?)(?=\s+El Banco de M[ée]xico)/);
  if (asuntoM) asunto = asuntoM[1].replace(/\s+/g, " ").trim();

  // Resolutive: "ha resuelto modificar los artículos ...; adicionar ...(;| así como) derogar ... de las “Disposiciones"
  const res = flat.match(/ha resuelto (modificar .*?) de las\s+[“"]/);
  const modified: string[] = [];
  const added: string[] = [];
  const repealed: string[] = [];
  if (res) {
    const body = res[1];
    const modM = body.match(/modificar\s+(.*?)(?=;\s*(?:adicionar|derogar)|$)/);
    const addM = body.match(/adicionar\s+(.*?)(?=[,;]?\s*as[íi] como derogar|;\s*derogar|$)/);
    const derM = body.match(/derogar\s+(.*)$/);
    if (modM) modified.push(...atomizeArticleRefs(modM[1]));
    if (addM) added.push(...atomizeBanxicoAdditions(addM[1]));
    if (derM) repealed.push(...atomizeBanxicoAdditions(derM[1]));
  }

  // "Director General de X, Nombre Apellido.- Rúbrica."
  const signatories: BanxicoSignatory[] = [];
  const sigRe = /(Director[a]?\s+General[^,]*),\s+([^.]+?)\.-\s*R[úu]brica/g;
  let s: RegExpExecArray | null;
  while ((s = sigRe.exec(flat)) !== null) {
    signatories.push({ title: s[1].trim(), name: s[2].trim() });
  }

  return { dof_date, asunto, modified, added, repealed, signatories };
}

/**
 * Additions/derogations reference target articles inside prose, e.g. "el
 * párrafo segundo a la fracción II, y la fracción II Bis al artículo 14" or
 * "el párrafo tercero del artículo 14". Keep each clause tied to its article.
 */
export function atomizeBanxicoAdditions(prose: string): string[] {
  const cleaned = prose.replace(/\s+/g, " ").trim().replace(/[.;\s]+$/g, "");
  // Split on ", y " / " y " only when followed by "el/la/las/los" clause heads.
  const clauses = cleaned
    .split(/,?\s+(?:y|as[íi] como)\s+(?=(?:el|la|los|las)\b)/i)
    .map((c) => c.trim())
    .filter(Boolean);
  // Clauses like "la fracción II Bis al artículo 14" stand alone; clauses that
  // omit the article ("el párrafo segundo a la fracción II") inherit the next
  // clause's article when one follows.
  const out: string[] = [];
  let pending: string[] = [];
  for (const clause of clauses) {
    const art = clause.match(/(?:al|del)\s+art[íi]culo\s+(\d+(?:\s+(?:Bis|Ter|Qu[áa]ter))?)/i);
    if (art) {
      for (const p of pending) out.push(`${p} (art. ${art[1]})`);
      pending = [];
      out.push(clause);
    } else {
      pending.push(clause);
    }
  }
  out.push(...pending);
  return out;
}
