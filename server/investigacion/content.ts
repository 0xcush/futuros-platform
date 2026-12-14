// Program text for /investigacion, served only by the cookie-gated
// GET /api/investigacion/content. Imported statically so the Vercel function
// bundle carries the JSON and nothing under src/ or public/ (both public) ever
// holds it.

import type { InstitutoContent, InstitutoLang } from "../../src/lib/instituto-content.js";
import en from "./content/en.json" with { type: "json" };
import es from "./content/es.json" with { type: "json" };
import pt from "./content/pt.json" with { type: "json" };

const CONTENT: Record<InstitutoLang, InstitutoContent> = {
  es: es as InstitutoContent,
  en: en as InstitutoContent,
  pt: pt as InstitutoContent,
};

/** es | en | pt; anything else falls back to es. */
export function normalizeInvLang(lang: string | null | undefined): InstitutoLang {
  return lang === "en" || lang === "pt" || lang === "es" ? lang : "es";
}

export function loadContent(lang: string | null | undefined): InstitutoContent {
  return CONTENT[normalizeInvLang(lang)];
}
