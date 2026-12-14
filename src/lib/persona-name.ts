// Deriving a "last name" sort key from an unstructured full name.
//
// The rolodex is majority Latin American, where directories alphabetize by the
// paternal (first) surname — "Gabriel Boric Font" files under B, "Andrés Manuel
// López Obrador" under L. Non-Hispanic LATAM naming traditions (Portuguese
// Brazil, Dutch Suriname, English/French Caribbean & the Guianas) instead sort
// by the final surname. Names here carry no structure, so this is a documented
// best-effort heuristic, not a parser:
//
//   • ≤2 tokens            → last token          ("Javier Milei" → milei)
//   • non-Hispanic country → last token          ("Albert Roland Ramdin" → ramdin)
//   • ≥3 tokens, Hispanic  → second-to-last token (paternal surname), extended
//                            left across surname particles ("Adrián de la Garza
//                            Santos" → "de la garza"); the last token is the
//                            maternal surname.
//
// Known limitation: a 3-token name that is two given names + one surname
// ("Adán Augusto López") is indistinguishable from given+paternal+maternal and
// will sort under its middle token. Unsolvable from tokens alone.

const SURNAME_PARTICLES = new Set([
  "de", "del", "da", "do", "dos", "das", "la", "las", "los", "van", "von",
  "der", "den", "ter", "ten", "di", "du", "le", "y", "e", "san", "santa",
  "st", "st.", "al", "bin", "ibn",
]);

// LATAM ISO3 whose naming tradition sorts by the FINAL surname, not the paternal.
const FINAL_SURNAME_ISO3 = new Set([
  "BRA", "SUR", "GUY", "BLZ", "HTI",
  "JAM", "TTO", "BHS", "BRB", "LCA", "GRD", "VCT", "ATG", "DMA", "KNA",
]);

function isParticle(token: string): boolean {
  return SURNAME_PARTICLES.has(token.toLowerCase());
}

/**
 * Best-effort family-name sort key for a persona display name. Lowercased and
 * accent-insensitive-friendly; compare with `localeCompare(other, "es", {
 * sensitivity: "base" })`.
 */
export function personaSortName(name: string, iso3?: string): string {
  const tokens = name
    .replace(/\([^)]*\)/g, " ") // drop parentheticals: "(cargo vacante)"
    .replace(/\[[^\]]*\]/g, " ") // drop brackets: "[OFICINA ABOLIDA]"
    .replace(/["'‘’“”]/g, " ") // strip nickname quotes
    .replace(/#.*$/, " ") // drop trailing institutional tags like "… #2"
    .split(/\s+/)
    .filter((tok) => /\p{L}/u.test(tok)); // keep only tokens with a letter

  if (tokens.length === 0) return name.trim().toLowerCase();
  if (tokens.length === 1) return tokens[0].toLowerCase();

  const last = tokens.length - 1;
  const useFinalSurname =
    tokens.length === 2 || (iso3 ? FINAL_SURNAME_ISO3.has(iso3) : false);

  if (useFinalSurname) {
    let start = last;
    while (start > 0 && isParticle(tokens[start - 1])) start--;
    return tokens.slice(start, last + 1).join(" ").toLowerCase();
  }

  // Hispanic: paternal surname = second-to-last token, extended left across
  // particles. If that token is itself a particle, fall back to the final one.
  const paternalEnd = last - 1;
  if (isParticle(tokens[paternalEnd])) return tokens[last].toLowerCase();
  let start = paternalEnd;
  while (start > 0 && isParticle(tokens[start - 1])) start--;
  return tokens.slice(start, paternalEnd + 1).join(" ").toLowerCase();
}

/** Comparator for sorting persona-like entries by family name (A→Z). */
export function byPersonaSortName(
  a: { name: string; iso3?: string },
  b: { name: string; iso3?: string },
): number {
  return personaSortName(a.name, a.iso3).localeCompare(
    personaSortName(b.name, b.iso3),
    "es",
    { sensitivity: "base" },
  );
}
