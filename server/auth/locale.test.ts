import { expect, test } from "bun:test";
import { isAuthLocale, pickLocale } from "./locale.js";

test("pickLocale honours q-values and region tags", () => {
  expect(pickLocale("pt-BR,pt;q=0.9,en;q=0.8")).toBe("pt");
  expect(pickLocale("en-US,en;q=0.9,es;q=0.8")).toBe("en");
  expect(pickLocale("es-MX")).toBe("es");
  expect(pickLocale("fr-FR,fr;q=0.9,en;q=0.3")).toBe("en");
});

test("pickLocale falls back to Spanish on nothing usable", () => {
  expect(pickLocale(null)).toBe("es");
  expect(pickLocale(undefined)).toBe("es");
  expect(pickLocale("")).toBe("es");
  expect(pickLocale("*")).toBe("es");
  expect(pickLocale("de-DE,fr;q=0.5")).toBe("es");
  expect(pickLocale(";;;,,,q=")).toBe("es");
});

test("pickLocale ignores q=0 entries", () => {
  expect(pickLocale("en;q=0,pt;q=0.5")).toBe("pt");
});

test("isAuthLocale", () => {
  expect(isAuthLocale("pt")).toBe(true);
  expect(isAuthLocale("PT")).toBe(false);
  expect(isAuthLocale(3)).toBe(false);
});
