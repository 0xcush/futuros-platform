// Locale-aware accessors for pilot fields.
// ES is the canonical fallback (project mandate); EN/PT layered on top.

import type { Lang } from "@/i18n/I18nProvider";
import type { PilotTemplate } from "@/types/pilot";
import type { PilotIndexEntry } from "@/components/pilot/PilotCard";

type LocalizedPilot = PilotTemplate | PilotIndexEntry | {
  name_es: string;
  name_en?: string;
  name_pt?: string;
  pitch_es: string;
  pitch_en?: string;
  pitch_pt?: string;
};

export function pilotName(p: LocalizedPilot, lang: Lang): string {
  if (lang === "en" && p.name_en) return p.name_en;
  if (lang === "pt" && p.name_pt) return p.name_pt;
  // name_es is the canonical field, but hand-authored data may miss it —
  // fall through to any localized name rather than return undefined.
  return p.name_es ?? p.name_en ?? p.name_pt ?? "";
}

export function pilotPitch(p: LocalizedPilot, lang: Lang): string {
  if (lang === "en" && p.pitch_en) return p.pitch_en;
  if (lang === "pt" && p.pitch_pt) return p.pitch_pt;
  return p.pitch_es ?? p.pitch_en ?? p.pitch_pt ?? "";
}

const MAX_CHIP = 90;

const CONJ: Record<Lang, RegExp> = {
  es: /\s+y\s+(?=[a-zá-ú]{4,})/u,
  en: /\s+and\s+(?=[a-z]{4,})/u,
  pt: /\s+e\s+(?=[a-zá-úâêõç]{4,})/u,
};
// The "with"-connector that introduces a spec list in a single-sentence pitch
// ("Hub ... con acceso preferencial y compromisos ...").
const WITH_WORD: Record<Lang, string> = { es: "con", en: "with", pt: "com" };

/** Split a segment into spec clauses: comma-separated, with the trailing
 *  y/e/and clause peeled off only when both halves are substantial, and any
 *  leading connector word stripped. */
function splitClauses(segment: string, used: Lang): string[] {
  const parts = segment.split(/,\s+/);
  const last = parts.pop() ?? "";
  const tail = last.split(CONJ[used]);
  return [...parts, ...(tail.every((s) => s.trim().length >= 12) ? tail : [last])]
    .map((s) => s.trim().replace(/^(?:y|e|o|con|and|with|or|com)\s+/i, ""))
    .filter(Boolean);
}

/**
 * Hero pitch decomposed for data-forward display: a one-sentence lead plus
 * short spec chips. Chips come from the sentences after the first; if none do
 * (the common single-sentence pitch), they fall back to the first sentence's
 * own clauses — split on its commas, or failing that on its "with" connector.
 * Every fallback is gated on producing real, short clauses, so pitches that
 * already chip well are never touched and a plain one-clause pitch stays
 * lead-only. The trailing clause is peeled on its conjunction only when both
 * halves are substantial ("ICMM y comunidades" stays whole).
 */
export function pilotPitchParts(
  p: LocalizedPilot,
  lang: Lang
): { lead: string; chips: string[] } {
  // Resolve text and remember which language it actually is, so the
  // conjunction split matches the text (pt request may fall back to es).
  let text = p.pitch_es ?? "";
  let used: Lang = "es";
  if (lang === "en" && p.pitch_en) { text = p.pitch_en; used = "en"; }
  else if (lang === "pt" && p.pitch_pt) { text = p.pitch_pt; used = "pt"; }
  // Canonical ES pitch missing — use any localized pitch before giving up.
  if (!text && p.pitch_en) { text = p.pitch_en; used = "en"; }
  else if (!text && p.pitch_pt) { text = p.pitch_pt; used = "pt"; }
  if (!text.trim()) return { lead: "", chips: [] }; // no pitch authored — never ".split" undefined or render a lone "."

  const sentences = text
    .split(/\.\s+(?=[A-ZÁÉÍÓÚÑ¿"'])/u)
    .map((s) => s.replace(/\.+$/, "").trim())
    .filter(Boolean);
  const [first, ...rest] = sentences;
  let lead = first ?? text;
  const chips: string[] = [];
  for (const sent of rest) {
    const all = splitClauses(sent, used);
    if (all.length === 0 || all.some((c) => c.length > MAX_CHIP)) {
      lead += `. ${sent}`;
    } else {
      chips.push(...all);
    }
  }

  // Fallback: no later sentence produced chips. Carve the spec list out of the
  // first sentence itself — try its commas, then its "with" connector. Accept
  // only a result with real, short clauses and a lead worth keeping.
  if (chips.length === 0 && first) {
    const accept = (leadCandidate: string, segment: string): boolean => {
      if (leadCandidate.length < 16) return false;
      const cl = splitClauses(segment, used);
      if (cl.length === 0 || cl.some((c) => c.length > MAX_CHIP)) return false;
      lead = [leadCandidate, ...rest].join(". ");
      chips.push(...cl);
      return true;
    };
    const commaParts = first.split(/,\s+/);
    if (commaParts.length >= 2) {
      accept(commaParts[0].trim(), commaParts.slice(1).join(", "));
    }
    if (chips.length === 0) {
      const m = first.match(new RegExp(`\\s${WITH_WORD[used]}\\s`));
      if (m && m.index != null) {
        accept(first.slice(0, m.index).trim(), first.slice(m.index + m[0].length).trim());
      }
    }
  }

  return { lead: `${lead}.`, chips };
}
