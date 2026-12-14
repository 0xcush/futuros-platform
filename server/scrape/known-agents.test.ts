// UA classification: the named-bot registry, precedence, and fallbacks.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  classifyUa,
  isNotableUaClass,
  UA_PATTERNS,
  AI_TRAINING_ROBOTS_TOKENS,
  AI_ONDEMAND_ROBOTS_TOKENS,
} from "./known-agents.js";
import { TRIPWIRE_PREFIX } from "./classify.js";

test("AI training crawlers classify with canonical names", () => {
  expect(classifyUa("Mozilla/5.0 AppleWebKit/537.36 (compatible; GPTBot/1.2; +https://openai.com/gptbot)")).toEqual({
    cls: "ai_training",
    agent: "GPTBot",
  });
  expect(classifyUa("Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)").agent).toBe("ClaudeBot");
  expect(classifyUa("Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)").cls).toBe("ai_training");
  expect(classifyUa("CCBot/2.0 (https://commoncrawl.org/faq/)").cls).toBe("ai_training");
});

test("user-triggered AI fetchers are a separate class (a human is likely behind them)", () => {
  expect(classifyUa("Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)").cls).toBe("ai_ondemand");
  expect(classifyUa("Mozilla/5.0 (compatible; PerplexityBot/1.0)").cls).toBe("ai_ondemand");
});

test("search engines and SEO crawlers stay out of the AI buckets", () => {
  expect(classifyUa("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)").cls).toBe("search");
  expect(classifyUa("Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)").cls).toBe("seo");
});

test("headless markers beat the mozilla-means-browser fallback", () => {
  expect(classifyUa("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/126.0 Safari/537.36").cls).toBe(
    "headless",
  );
});

test("generic tools, real browsers, and missing UAs", () => {
  expect(classifyUa("python-requests/2.32.0")).toEqual({ cls: "tool", agent: "python-requests" });
  expect(classifyUa("curl/8.6.0").agent).toBe("curl");
  expect(
    classifyUa("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0 Safari/537.36").cls,
  ).toBe("browser");
  expect(classifyUa("").cls).toBe("none");
  expect(classifyUa(null).cls).toBe("none");
  expect(classifyUa("SomethingNobodyHasHeardOf/0.1").cls).toBe("tool");
});

test("notable classes are exactly ai_* and headless", () => {
  expect(isNotableUaClass("ai_training")).toBe(true);
  expect(isNotableUaClass("ai_ondemand")).toBe(true);
  expect(isNotableUaClass("headless")).toBe(true);
  expect(isNotableUaClass("search")).toBe(false);
  expect(isNotableUaClass("browser")).toBe(false);
  expect(isNotableUaClass("tool")).toBe(false);
});

test("robots-token-only switches (Google-Extended, Applebot-Extended) are NOT UA patterns", () => {
  const needles = UA_PATTERNS.map((p) => p.needle);
  expect(needles).not.toContain("google-extended");
  expect(needles).not.toContain("applebot-extended");
  // …but they ARE robots.txt tokens.
  expect(AI_TRAINING_ROBOTS_TOKENS).toContain("Google-Extended");
  expect(AI_TRAINING_ROBOTS_TOKENS).toContain("Applebot-Extended");
});

test("every UA-pattern needle is lowercase (matching is lowercased once)", () => {
  for (const p of UA_PATTERNS) expect(p.needle).toBe(p.needle.toLowerCase());
});

test("on-demand robots tokens all have UA detection; Perplexity-User is firewall-only", () => {
  const needles = UA_PATTERNS.map((p) => p.needle);
  // Unlike the training list (Google-Extended…), every on-demand robots token
  // DOES appear in User-Agent strings, so each must have a matching pattern.
  for (const token of AI_ONDEMAND_ROBOTS_TOKENS) expect(needles).toContain(token.toLowerCase());
  // Perplexity-User documents ignoring robots.txt on user fetches — the lever
  // for it is the Vercel firewall, so it must NOT get a robots group…
  expect(AI_ONDEMAND_ROBOTS_TOKENS).not.toContain("Perplexity-User");
  // …while detection still covers it.
  expect(needles).toContain("perplexity-user");
});

test("public/robots.txt mirrors the robots-token lists and disallows the tripwire prefix", () => {
  // The comments in known-agents.ts promise a hand-maintained mirror in
  // public/robots.txt; this pins that promise.
  const robots = readFileSync(resolve(import.meta.dir, "../../public/robots.txt"), "utf8");
  const lines = robots.split("\n").map((l) => l.trim());
  for (const token of [...AI_TRAINING_ROBOTS_TOKENS, ...AI_ONDEMAND_ROBOTS_TOKENS]) {
    expect(lines).toContain(`User-agent: ${token}`);
  }
  // Every group that allows crawling must still fence off the tripwire paths —
  // a well-behaved bot hitting them means the disallow drifted, not a scraper.
  const groups = robots.split(/\n\s*\n/).filter((g) => g.split("\n").some((l) => l.trim() === "Allow: /"));
  expect(groups.length).toBeGreaterThan(0);
  for (const group of groups) {
    expect(group.split("\n").map((l) => l.trim())).toContain(`Disallow: ${TRIPWIRE_PREFIX}/`);
  }
});
