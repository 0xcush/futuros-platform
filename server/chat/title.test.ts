import { expect, test } from "bun:test";
import { cleanTitle, generateTitle, titleSystemPrompt, type TitleClientLike } from "./title.js";

function clientReturning(text: string | null, delayMs = 0): TitleClientLike {
  return {
    messages: {
      async create() {
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
        return { content: text === null ? [] : [{ type: "text", text }] };
      },
    },
  };
}

test("titleSystemPrompt names the fallback language and forbids dashes", () => {
  expect(titleSystemPrompt("pt")).toContain("Portuguese");
  expect(titleSystemPrompt("es")).toMatch(/dash/i);
});

test("cleanTitle trims, strips quotes and trailing period, sanitizes dashes, caps at 60 at a word boundary", () => {
  expect(cleanTitle('  "Educación en Paraguay — brecha rural."  ')).toBe("Educación en Paraguay, brecha rural");
  expect(cleanTitle("Comparación de la tasa de finalización de primaria entre Paraguay, Bolivia y Honduras")?.length).toBeLessThanOrEqual(60);
  expect(cleanTitle("ab")).toBeNull();
  expect(cleanTitle(42)).toBeNull();
});

test("generateTitle returns the cleaned JSON title", async () => {
  const t = await generateTitle({ apiKey: "k", question: "¿Cómo va la educación en Paraguay?", answer: "Respuesta larga.", lang: "es", client: clientReturning('{"title":"Educación en Paraguay"}') });
  expect(t).toBe("Educación en Paraguay");
});

test("generateTitle returns null on invalid JSON, empty content, empty answer and a deadline miss", async () => {
  expect(await generateTitle({ apiKey: "k", question: "q", answer: "a", lang: "es", client: clientReturning("not json") })).toBeNull();
  expect(await generateTitle({ apiKey: "k", question: "q", answer: "a", lang: "es", client: clientReturning(null) })).toBeNull();
  expect(await generateTitle({ apiKey: "k", question: "q", answer: "   ", lang: "es", client: clientReturning('{"title":"x y z"}') })).toBeNull();
  expect(await generateTitle({ apiKey: "k", question: "q", answer: "a", lang: "es", client: clientReturning('{"title":"Tarde"}', 60), deadlineMs: 10 })).toBeNull();
});