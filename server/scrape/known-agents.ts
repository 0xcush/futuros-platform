// Known-agent registry for scrape/AI-copy observation (server/scrape/README.md).
//
// Two DISTINCT vocabularies live here and must not be conflated:
//   • UA_PATTERNS — substrings matched (case-insensitively) against the
//     User-Agent header of live requests. Detection-side.
//   • ROBOTS_TOKENS — product tokens honored in public/robots.txt. Some tokens
//     (Google-Extended, Applebot-Extended) NEVER appear in a User-Agent string;
//     they exist only as robots.txt opt-out switches, so listing them here as UA
//     patterns would be dead code that looks like coverage. Policy-side.
//
// A User-Agent is a claim, not a proof — anything here can be spoofed in either
// direction. That is acceptable because this layer only OBSERVES and flags
// (nothing is blocked), so spoofing "Mozilla" merely moves a scraper into the
// volume/behavior detectors in signals.ts, which don't care about the UA.
//
// Sources for the AI-crawler names: the bots' own published docs (OpenAI,
// Anthropic, Google, Apple, Common Crawl, ByteDance, Perplexity, Meta, Amazon)
// as of 2026. Keep this list boring and factual; when in doubt leave a bot out —
// unknown bots still trip the behavioral detectors.

/** How we bucket a User-Agent claim. */
export type UaClass =
  | "ai_training" // crawlers that gather content for model training corpora
  | "ai_ondemand" // user-triggered AI fetchers (a human asked an assistant about us)
  | "search" // classic search-engine crawlers
  | "seo" // SEO/backlink industrial crawlers (Ahrefs, Semrush…) — noisy, not AI
  | "headless" // browser automation announcing itself
  | "tool" // generic HTTP clients/libraries
  | "browser" // claims to be a normal browser
  | "none"; // missing/empty User-Agent

interface UaPattern {
  /** Lowercase substring to look for in the lowercased User-Agent. */
  needle: string;
  /** Canonical agent name to report in events. */
  agent: string;
  cls: UaClass;
}

// Order matters: first match wins, so specific bot names come before the
// generic "mozilla → browser" fallback and headless markers come before
// browser-ish strings that contain them.
export const UA_PATTERNS: readonly UaPattern[] = [
  // — AI training-corpus crawlers —
  { needle: "gptbot", agent: "GPTBot", cls: "ai_training" },
  { needle: "claudebot", agent: "ClaudeBot", cls: "ai_training" },
  { needle: "claude-web", agent: "Claude-Web", cls: "ai_training" }, // legacy Anthropic token
  { needle: "anthropic-ai", agent: "anthropic-ai", cls: "ai_training" }, // legacy Anthropic token
  { needle: "ccbot", agent: "CCBot", cls: "ai_training" }, // Common Crawl (feeds many training sets)
  { needle: "bytespider", agent: "Bytespider", cls: "ai_training" }, // ByteDance
  { needle: "amazonbot", agent: "Amazonbot", cls: "ai_training" },
  { needle: "meta-externalagent", agent: "Meta-ExternalAgent", cls: "ai_training" },
  { needle: "facebookbot", agent: "FacebookBot", cls: "ai_training" },
  { needle: "cohere-training-data-crawler", agent: "cohere-training-data-crawler", cls: "ai_training" },
  { needle: "ai2bot", agent: "AI2Bot", cls: "ai_training" },
  { needle: "diffbot", agent: "Diffbot", cls: "ai_training" },
  { needle: "omgili", agent: "Omgilibot", cls: "ai_training" }, // webz.io
  { needle: "webzio", agent: "Webzio-Extended", cls: "ai_training" },
  { needle: "timpibot", agent: "Timpibot", cls: "ai_training" },
  { needle: "pangubot", agent: "PanguBot", cls: "ai_training" }, // Huawei
  { needle: "imagesiftbot", agent: "ImagesiftBot", cls: "ai_training" },

  // — user-triggered AI fetchers / AI search indexers —
  // A human on the other end is likely; these are info-level, never alert-level
  // on their own. (Perplexity has been reported to fetch with undeclared UAs
  // too — that case lands in the behavioral detectors, not here.)
  { needle: "oai-searchbot", agent: "OAI-SearchBot", cls: "ai_ondemand" },
  { needle: "chatgpt-user", agent: "ChatGPT-User", cls: "ai_ondemand" },
  { needle: "claude-user", agent: "Claude-User", cls: "ai_ondemand" },
  { needle: "claude-searchbot", agent: "Claude-SearchBot", cls: "ai_ondemand" },
  { needle: "perplexitybot", agent: "PerplexityBot", cls: "ai_ondemand" },
  { needle: "perplexity-user", agent: "Perplexity-User", cls: "ai_ondemand" },
  { needle: "mistralai-user", agent: "MistralAI-User", cls: "ai_ondemand" },
  { needle: "duckassistbot", agent: "DuckAssistBot", cls: "ai_ondemand" },
  { needle: "google-cloudvertexbot", agent: "Google-CloudVertexBot", cls: "ai_ondemand" },
  { needle: "cohere-ai", agent: "cohere-ai", cls: "ai_ondemand" },

  // — classic search engines (kept separate: crawling us is their job) —
  { needle: "googlebot", agent: "Googlebot", cls: "search" },
  { needle: "bingbot", agent: "Bingbot", cls: "search" },
  { needle: "duckduckbot", agent: "DuckDuckBot", cls: "search" },
  { needle: "baiduspider", agent: "Baiduspider", cls: "search" },
  { needle: "yandexbot", agent: "YandexBot", cls: "search" },
  { needle: "applebot", agent: "Applebot", cls: "search" }, // plain Applebot = Siri/Spotlight search
  { needle: "petalbot", agent: "PetalBot", cls: "search" },

  // — SEO-industry crawlers (high-volume, well-known, not an AI-copy signal) —
  { needle: "ahrefsbot", agent: "AhrefsBot", cls: "seo" },
  { needle: "semrushbot", agent: "SemrushBot", cls: "seo" },
  { needle: "mj12bot", agent: "MJ12bot", cls: "seo" },
  { needle: "dotbot", agent: "DotBot", cls: "seo" },
  { needle: "dataforseobot", agent: "DataForSeoBot", cls: "seo" },

  // — browser automation that announces itself —
  { needle: "headlesschrome", agent: "HeadlessChrome", cls: "headless" },
  { needle: "phantomjs", agent: "PhantomJS", cls: "headless" },
  { needle: "puppeteer", agent: "Puppeteer", cls: "headless" },
  { needle: "playwright", agent: "Playwright", cls: "headless" },
  { needle: "selenium", agent: "Selenium", cls: "headless" },

  // — generic HTTP tools/libraries —
  { needle: "python-requests", agent: "python-requests", cls: "tool" },
  { needle: "python-urllib", agent: "python-urllib", cls: "tool" },
  { needle: "python-httpx", agent: "python-httpx", cls: "tool" },
  { needle: "aiohttp", agent: "aiohttp", cls: "tool" },
  { needle: "scrapy", agent: "Scrapy", cls: "tool" },
  { needle: "curl/", agent: "curl", cls: "tool" },
  { needle: "wget/", agent: "wget", cls: "tool" },
  { needle: "go-http-client", agent: "Go-http-client", cls: "tool" },
  { needle: "okhttp", agent: "okhttp", cls: "tool" },
  { needle: "apache-httpclient", agent: "Apache-HttpClient", cls: "tool" },
  { needle: "java/", agent: "Java", cls: "tool" },
  { needle: "libwww-perl", agent: "libwww-perl", cls: "tool" },
  { needle: "guzzlehttp", agent: "GuzzleHttp", cls: "tool" },
  { needle: "node-fetch", agent: "node-fetch", cls: "tool" },
  { needle: "undici", agent: "undici", cls: "tool" },
  { needle: "axios", agent: "axios", cls: "tool" },
];

export interface UaVerdict {
  cls: UaClass;
  /** Canonical bot/tool name when a pattern matched, else null. */
  agent: string | null;
}

/** Classify a raw User-Agent header value. Pure; never throws. */
export function classifyUa(ua: string | null | undefined): UaVerdict {
  const raw = (ua ?? "").trim();
  if (!raw) return { cls: "none", agent: null };
  const low = raw.toLowerCase();
  for (const p of UA_PATTERNS) {
    if (low.includes(p.needle)) return { cls: p.cls, agent: p.agent };
  }
  if (low.includes("mozilla/")) return { cls: "browser", agent: null };
  return { cls: "tool", agent: null };
}

/** True for the classes whose FIRST appearance in a window is worth an
 *  info-level event on its own (AI agents + self-declared automation). */
export function isNotableUaClass(cls: UaClass): boolean {
  return cls === "ai_training" || cls === "ai_ondemand" || cls === "headless";
}

// robots.txt product tokens for AI-training opt-out. public/robots.txt is a
// hand-written static file (there is no robots bake step); if you edit this
// list, mirror the edit there. Google-Extended and Applebot-Extended are
// robots-token-ONLY switches — they never appear in a User-Agent, which is why
// they are absent from UA_PATTERNS above.
export const AI_TRAINING_ROBOTS_TOKENS: readonly string[] = [
  "GPTBot",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "CCBot",
  "Bytespider",
  "Amazonbot",
  "Meta-ExternalAgent",
  "FacebookBot",
  "Google-Extended",
  "Applebot-Extended",
  "cohere-training-data-crawler",
  "AI2Bot",
  "Diffbot",
  "Omgilibot",
  "Webzio-Extended",
  "Timpibot",
  "PanguBot",
  "ImagesiftBot",
];

// On-demand AI fetchers that document honoring robots.txt — their own robots
// group gives the README's "flip one group per bot" response lever for this
// class too. Perplexity-User is deliberately absent: Perplexity documents that
// it ignores robots.txt on user-initiated fetches, so the lever for it is the
// Vercel firewall, not this file. (Detection-side coverage for ALL of these,
// including Perplexity-User, lives in UA_PATTERNS above.)
export const AI_ONDEMAND_ROBOTS_TOKENS: readonly string[] = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "Claude-User",
  "Claude-SearchBot",
  "PerplexityBot",
  "DuckAssistBot",
];
