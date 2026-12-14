import type { DonationChannel, Verdict } from "./types";

/**
 * The matching core of the verifier. Pure functions, no React, fully testable.
 *
 * Priority is a safety decision, not an implementation accident:
 *
 *   1. A hit on the negative registry (name of an entity that does NOT collect
 *      money) always returns ALERTA, even if the same input also contains an
 *      authorized account number. A fraudster's favorite move is attaching a
 *      real-looking detail to a misused name, and the misused name is the
 *      finding.
 *   2. An exact match on a published NIT, account number or Bre-B key returns
 *      VERIFICADA with the channel.
 *   3. A name match against an authorized entity returns VERIFICADA.
 *   4. Everything else is NO REGISTRADA: not proven fake, but absent from every
 *      published official channel, so it must be treated as suspicious.
 */

/** Strip separators people type inside NITs and account numbers. */
export function normalizeId(s: string): string {
  return s.replace(/[.\-\s·,;:_/]/g, "");
}

/** Lowercase, accent-less, collapsed whitespace; drops # so #TodosPorColombia matches. */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[#«»"']/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Digit runs long enough to be a NIT, account number or Bre-B key. */
export function digitRuns(input: string): string[] {
  return normalizeId(input).match(/\d{6,}/g) ?? [];
}

interface NumberKey {
  key: string;
  matched_on: "nit" | "cuenta" | "bre_b";
  channel: DonationChannel;
}

function numberKeys(channels: DonationChannel[]): NumberKey[] {
  const keys: NumberKey[] = [];
  for (const c of channels) {
    if (c.kind !== "verificada") continue;
    if (c.nit) keys.push({ key: normalizeId(c.nit), matched_on: "nit", channel: c });
    for (const a of c.accounts) keys.push({ key: normalizeId(a.number), matched_on: "cuenta", channel: c });
    if (c.bre_b_key) keys.push({ key: normalizeId(c.bre_b_key), matched_on: "bre_b", channel: c });
  }
  return keys;
}

/** Minimum characters before a free-text fragment is allowed to match a name. */
const MIN_NAME_QUERY = 4;

function nameMatch(nInput: string, channel: DonationChannel): boolean {
  if (nInput.length < MIN_NAME_QUERY) return false;
  for (const alias of channel.aliases) {
    if (nInput.includes(alias)) return true;
    if (alias.includes(nInput)) return true;
  }
  return false;
}

export function verify(input: string, channels: DonationChannel[]): Verdict {
  const raw = input.trim();
  if (!raw) return { kind: "no_registrada" };

  const nInput = normalizeName(raw);

  // 1 · Negative registry first: a misused name alerts regardless of the rest.
  for (const c of channels) {
    if (c.kind === "no_recauda" && nameMatch(nInput, c)) {
      return { kind: "alerta", channel: c, matched_on: "nombre" };
    }
  }

  // 2 · Exact NIT / account / Bre-B match.
  const runs = digitRuns(raw);
  if (runs.length) {
    const keys = numberKeys(channels);
    for (const run of runs) {
      const hit = keys.find((k) => k.key === run);
      if (hit) return { kind: "verificada", channel: hit.channel, matched_on: hit.matched_on };
    }
  }

  // 3 · Authorized-entity name match.
  for (const c of channels) {
    if (c.kind === "verificada" && nameMatch(nInput, c)) {
      return { kind: "verificada", channel: c, matched_on: "nombre" };
    }
  }

  // 4 · Absent from every published channel.
  return { kind: "no_registrada" };
}
