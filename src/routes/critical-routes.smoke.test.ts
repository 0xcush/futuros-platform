/**
 * Route smoke — mount critical route modules without a full browser.
 * Catches missing files / broken imports before Vercel.
 */
import { describe, expect, test } from "bun:test";

const CRITICAL_ROUTES = [
  "./atlas.tsx",
  "./metodologia.tsx",
  "./datos-abiertos.tsx",
  "./explorar.tsx",
  "./mercados.tsx",
  "./contribuir.tsx",
  "./como-funciona.tsx",
  "./briefing.tsx",
  "./calendario.tsx",
  "./consenso.tsx",
  "./confianza.tsx",
  "./investigacion-biblioteca.tsx",
  "./_investigacion-routes.ts",
] as const;

describe("critical route modules load", () => {
  for (const rel of CRITICAL_ROUTES) {
    test(`imports ${rel.replace("./", "")}`, async () => {
      const mod = await import(rel);
      expect(mod).toBeTruthy();
      expect(Object.keys(mod).length).toBeGreaterThan(0);
    });
  }
});
