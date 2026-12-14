// Tests for the Perplexity Sonar tool's dormancy behavior: without a key the
// tool must not be advertised at all (a listed-but-dead tool burns a round on
// every current-events question), and any note it does emit must route the
// model to the working web_search fallback instead of "the data isn't
// available". No network: everything here exercises the keyless paths.
// Run with `bun test`.

import { test, expect } from "bun:test";
import { CHAT_TOOLS } from "./tools.js";
import { PERPLEXITY_TOOLS, executePerplexityTool, isPerplexityConfigured } from "./tools-perplexity.js";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Captured at module load, alongside the tool-list assembly it gates.
const configuredAtLoad = isPerplexityConfigured();

test("perplexity_search is advertised if and only if the key is configured", () => {
  expect(PERPLEXITY_TOOLS.length).toBe(configuredAtLoad ? 1 : 0);
  expect(CHAT_TOOLS.some((t) => t.name === "perplexity_search")).toBe(configuredAtLoad);
});

test("isPerplexityConfigured tracks the env var", () => {
  const saved = process.env.PERPLEXITY_API_KEY;
  try {
    delete process.env.PERPLEXITY_API_KEY;
    expect(isPerplexityConfigured()).toBe(false);
    process.env.PERPLEXITY_API_KEY = "  "; // whitespace-only must not count
    expect(isPerplexityConfigured()).toBe(false);
    process.env.PERPLEXITY_API_KEY = "pplx-test";
    expect(isPerplexityConfigured()).toBe(true);
  } finally {
    if (saved === undefined) delete process.env.PERPLEXITY_API_KEY;
    else process.env.PERPLEXITY_API_KEY = saved;
  }
});

test("keyless call degrades to a note that routes to web_search, not a dead end", async () => {
  const saved = process.env.PERPLEXITY_API_KEY;
  try {
    delete process.env.PERPLEXITY_API_KEY;
    const out = await executePerplexityTool("perplexity_search", { query: "latest AI regulation Brazil" }, "es");
    expect(out.isError).toBeFalsy(); // a note, never a hard error
    const note = (out.result as any).note as string;
    expect(note).toMatch(/web_search/);
    expect(note).not.toMatch(/isn't available/);
  } finally {
    if (saved === undefined) delete process.env.PERPLEXITY_API_KEY;
    else process.env.PERPLEXITY_API_KEY = saved;
  }
});
