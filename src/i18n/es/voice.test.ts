// Voice guard for the Spanish UI. Product decision (2026-11-01): the Spanish UI
// addresses the reader as «tú» everywhere — no voseo («tocá», «podés», «vos»)
// and no usted («Toque», «Seleccione», «su posición»). check-i18n enforces key
// parity and placeholders; this enforces the form of address so it cannot
// drift back as new copy lands.
//
// When it fails on a legitimate word (a new future-tense verb, a proper name,
// an adverb ending in -ás/-és/-ís), add the word to NOT_VOSEO with a comment.

import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { CHAT_STRINGS } from "@/components/chat/strings";

const DIR = import.meta.dir;

function loadEs(): Array<{ where: string; text: string }> {
  const out: Array<{ where: string; text: string }> = [];
  for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith(".json")).sort()) {
    const dict = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) as Record<string, unknown>;
    for (const [k, v] of Object.entries(dict)) if (typeof v === "string") out.push({ where: `${f} ${k}`, text: v });
  }
  const walk = (v: unknown, where: string) => {
    if (typeof v === "string") out.push({ where, text: v });
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${where}.${k}`);
  };
  walk(CHAT_STRINGS.es, "chat/strings.ts es");
  return out;
}

const STRINGS = loadEs();

/** Words ending in an accented -á/-é/-í or -ás/-és/-ís that are NOT voseo. */
const NOT_VOSEO = new Set(
  [
    // interrogatives, adverbs, nouns, demonyms
    "qué", "porqué", "así", "sí", "aquí", "allí", "ahí", "allá", "acá", "más", "jamás", "demás", "además",
    "atrás", "detrás", "después", "través", "país", "interés", "inglés", "portugués", "francés", "arnés",
    "estrés", "caché", "josé", "panamá", "haití", "bogotá", "sé",
    // tú forms of estar (identical in tú and voseo) and estar 3rd person
    "está", "esté", "estás",
    // future tense (tú / 3rd person) — not voseo
    "será", "habrá", "verá", "aparecerá", "volverá", "señalará", "quedará", "retirará", "llevará",
    "mostrará", "podrás", "pasarás", "podrá", "verás",
    // 1st-person preterite quoted in a data label («lo sentí»)
    "sentí",
  ],
);

/** Accent-less voseo imperatives with an enclitic (tú form is accented). */
const VOSEO_ENCLITIC =
  /(?<!\p{L})(escribinos|contanos|decinos|avisanos|notificanos|reportalo|reportala|pedila|pedilo|guardalo|guardala|envialo|enviala|agregalos|agregalas|compartilo|compartila|copialo|copiala|fijate|acordate|decime|contame)(?!\p{L})/iu;

/** Usted anywhere: the pronoun and phrases that only address the reader. */
const USTED_ANY =
  /(?<!\p{L})(usted|ustedes|haga clic|pase el cursor|no ha confirmado|no ha descartado|lo que escriba|lo que capture)(?!\p{L})/iu;

/** Usted imperatives at the start of a clause («Toque un país», «Seleccione un corte»).
 *  Mid-clause they are usually third-person subjunctives («que responda»), so only clause
 *  starts are flagged. */
const USTED_START = new RegExp(
  String.raw`(?:^|[.:;!?¿¡—(«]\s*)(toque|seleccione|elija|escriba|pruebe|recargue|haga|pase|vote|responda|comparta|reordene|ponga|adivine|quite|déjelo|úsela|trátela|confirme|verifique|ejecute|descríbalo|consulte|revise|descargue|intente|inténtelo|vuelva|ingrese|presione|pulse)(?!\p{L})`,
  "iu",
);

/** «cite la fuente» anywhere in a clause («Al reutilizar, cite…»). Skips the license token
 *  «cite-only» and third-person subjunctives after «que»/«se» («que cite», «se cite»). */
const USTED_CITE = /(?<!(?:que|se)\s)(?<![\p{L}-])(cite|citen)(?=\s)/iu;

function ustedHit(text: string): string | null {
  return (
    text.match(USTED_ANY)?.[0] ?? text.match(USTED_START)?.[1] ?? text.match(USTED_CITE)?.[1] ?? null
  );
}

function voseoHits(text: string): string[] {
  const hits: string[] = [];
  for (const m of text.matchAll(/(?<!\p{L})(vos|sos|\p{L}+(?:á|é|í|ás|és|ís))(?!\p{L})/giu)) {
    const w = m[0];
    const lw = w.toLowerCase();
    if (lw === "vos" || lw === "sos") {
      if (w !== "SOS") hits.push(w); // «SOS» is the acronym, not the verb
    } else if (!NOT_VOSEO.has(lw)) {
      hits.push(w);
    }
  }
  const enc = text.match(VOSEO_ENCLITIC);
  if (enc) hits.push(enc[0]);
  return hits;
}

describe("Spanish UI uses tú", () => {
  test("loads the es dictionaries and chat strings", () => {
    expect(STRINGS.length).toBeGreaterThan(1000);
  });

  test("no voseo (tocá, podés, vos, escribinos…)", () => {
    const bad = STRINGS.flatMap(({ where, text }) => voseoHits(text).map((w) => `${where}: «${w}»`));
    expect(bad).toEqual([]);
  });

  test("no usted (usted, Toque, Seleccione, haga clic…)", () => {
    const bad = STRINGS.flatMap(({ where, text }) => {
      const m = ustedHit(text);
      return m ? [`${where}: «${m}»`] : [];
    });
    expect(bad).toEqual([]);
  });

  test("the guard itself catches each form", () => {
    expect(voseoHits("Tocá un país")).toEqual(["Tocá"]);
    expect(voseoHits("si querés, escribinos")).toEqual(["querés", "escribinos"]);
    expect(voseoHits("Vos sos responsable")).toEqual(["Vos", "sos"]);
    expect(voseoHits("Toca un país; podrás verlo después, está aquí.")).toEqual([]);
    expect(ustedHit("Toque un departamento")).toBe("Toque");
    expect(ustedHit("Listo. Seleccione un municipio")).toBe("Seleccione");
    expect(ustedHit("¿Dónde se ubica usted?")).toBe("usted");
    expect(ustedHit("Toca un departamento y elige tu posición")).toBeNull();
    expect(ustedHit("Es probable que {name} responda favorablemente")).toBeNull();
    expect(ustedHit("Al reutilizar, cite la fuente primaria")).toBe("cite");
    expect(ustedHit("Datos abiertos; cite la fuente primaria")).toBe("cite");
    expect(ustedHit("Al reutilizar, cita la fuente primaria")).toBeNull();
    expect(ustedHit("material cite-only o redistribute:false")).toBeNull();
    expect(ustedHit("exige que cite la fuente")).toBeNull();
  });
});
