// Rendered slide images live in deck-slides/ at the repo root (not under
// public/, so the CDN never serves them without the gate). Vercel includes
// that directory in the deck-slide function via vercel.json `includeFiles`.
// English is deck-slides/NN.webp. Spanish is deck-slides/es/NN.webp.
// Any lang other than "es" falls back to English.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DECK_SLIDE_COUNT } from "./session.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export type DeckLang = "en" | "es";

export function normalizeDeckLang(lang: string | null | undefined): DeckLang {
  return lang === "es" ? "es" : "en";
}

export function slidesDir(): string {
  const candidates = [
    path.join(process.cwd(), "deck-slides"),
    path.resolve(here, "../../deck-slides"),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return candidates[0];
}

export function slideFileName(n: number): string | null {
  if (!Number.isInteger(n) || n < 1 || n > DECK_SLIDE_COUNT) return null;
  return `${String(n).padStart(2, "0")}.webp`;
}

function dirFor(lang: string | null | undefined): string {
  const root = slidesDir();
  return normalizeDeckLang(lang) === "es" ? path.join(root, "es") : root;
}

export function readSlide(n: number, lang: string | null = "en"): Buffer | null {
  const name = slideFileName(n);
  if (!name) return null;
  const file = path.join(dirFor(lang), name);
  if (!existsSync(file)) return null;
  return readFileSync(file);
}

export function slidesOnDisk(lang: string | null = "en"): number {
  const dir = dirFor(lang);
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter((f) => /^\d+\.webp$/.test(f)).length;
}
