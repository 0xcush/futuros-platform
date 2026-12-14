import { describe, expect, test } from "bun:test";
import {
  TURNS_KEY,
  buildTurnEntry,
  recordTurn,
  readTurns,
  resetMemoryTurns,
  memoryTurns,
} from "./turns.ts";
import { QUESTIONS_KEY } from "./questions.ts";

describe("buildTurnEntry", () => {
  test("requires a question", () => {
    expect(buildTurnEntry({ question: "  ", lang: "es", status: "ok" })).toBeNull();
  });

  test("keeps Q+A, model, tools, verify — not unbounded", () => {
    const entry = buildTurnEntry({
      question: "¿Cómo está Brasil en educación?",
      answer: "Brasil tiene… [[cite:unesco-bra]]",
      lang: "es",
      country: "BRA",
      pillar: "educacion",
      mode: "full",
      generation_id: "g-1",
      model: "anthropic/claude-sonnet-5",
      provider: "openrouter",
      tools: [
        { name: "search_corpus", detail: "educacion BRA", found: "8 resultados" },
        { name: "web_search", detail: "x", found: "fail", is_error: true },
      ],
      citation_ids: ["unesco-bra", "unesco-bra", "wb-bra"],
      verify: { claims: 2, verified: 2, uncited_figures: 0, contradictions: 0 },
      followups: ["¿Y Chile?"],
      status: "ok",
      usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 5 },
    });
    expect(entry).not.toBeNull();
    expect(entry!.id).toBe("g-1");
    expect(entry!.answer).toContain("unesco-bra");
    expect(entry!.model).toBe("anthropic/claude-sonnet-5");
    expect(entry!.tools).toHaveLength(2);
    expect(entry!.tools![1].is_error).toBe(true);
    expect(entry!.citation_ids).toEqual(["unesco-bra", "wb-bra"]);
    expect(entry!.verify?.verified).toBe(2);
    expect(entry!.status).toBe("ok");
  });

  test("caps a pathological answer", () => {
    const entry = buildTurnEntry({
      question: "hola",
      answer: "x".repeat(60_000),
      lang: "es",
      status: "ok",
    });
    expect(entry!.answer!.length).toBe(48_000);
  });
});

describe("recordTurn / readTurns", () => {
  test("uses a different Redis key from the question log", () => {
    expect(TURNS_KEY).toBe("chat:turns:v1");
    expect(TURNS_KEY).not.toBe(QUESTIONS_KEY);
  });

  test("unconfigured store is honest and holds an in-memory ring", async () => {
    resetMemoryTurns();
    const res = await recordTurn(
      { question: "¿qué pasa con la IA?", answer: "Depende…", lang: "es", status: "ok" },
      {},
    );
    expect(res.persisted).toBe(false);
    expect(res.reason).toBe("store_not_configured");
    expect(memoryTurns()[0].question).toContain("IA");
    const { configured, turns } = await readTurns(10, {});
    expect(configured).toBe(false);
    expect(turns[0].answer).toContain("Depende");
  });

  test("persists to the turns key via Upstash", async () => {
    resetMemoryTurns();
    const commands: unknown[] = [];
    const impl: typeof fetch = async (_url, init) => {
      commands.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ result: 1 }), { status: 200 });
    };
    const res = await recordTurn(
      {
        question: "piloto en México",
        answer: "Hay tres…",
        lang: "es",
        status: "ok",
        generation_id: "gen-9",
      },
      { UPSTASH_REDIS_REST_URL: "https://example.upstash.io", UPSTASH_REDIS_REST_TOKEN: "tok" },
      impl,
    );
    expect(res.persisted).toBe(true);
    expect(commands[0]).toEqual(["RPUSH", TURNS_KEY, expect.stringContaining("piloto")]);
    expect(commands[1]).toEqual(["LTRIM", TURNS_KEY, -10_000, -1]);
  });
});
