// Wiring-level tests importing the real repo-root middleware: routing decisions,
// the tripwire 404, the internal-fetch exemption, and an end-to-end simulated
// scrape asserting flags come out the other side (console path — tests never
// run with VERCEL_ENV=production, so nothing leaves the process).

import { test, expect, beforeAll, afterAll } from "bun:test";
import middleware, { config } from "../../middleware.js";
import { INTERNAL_HEADER } from "./internal.js";

const savedEnv: Record<string, string | undefined> = {};
const ENV_KEYS = ["VERCEL", "VERCEL_ENV", "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "SCRAPE_OBS_DISABLED", "SCRAPE_INTERNAL_TOKEN", "SCRAPE_DATA_HARVEST", "AUTH_WALL_DISABLED"];

beforeAll(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  // Trust x-real-ip (per-test IPs) + force the in-memory store + non-prod delivery.
  process.env.VERCEL = "1";
  delete process.env.VERCEL_ENV;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.SCRAPE_OBS_DISABLED;
  delete process.env.SCRAPE_INTERNAL_TOKEN;
  delete process.env.SCRAPE_DATA_HARVEST;
  // These tests exercise scrape observation; the login wall (server/auth/wall.test.ts)
  // is switched off here and switched on only in the two wall-interaction tests below.
  process.env.AUTH_WALL_DISABLED = "1";
});

afterAll(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

interface Ctx {
  waitUntil: (p: Promise<unknown>) => void;
  pending: Promise<unknown>[];
}
function ctx(): Ctx {
  const pending: Promise<unknown>[] = [];
  return { pending, waitUntil: (p) => pending.push(p) };
}

function req(path: string, opts: { ip?: string; ua?: string; method?: string; headers?: Record<string, string> } = {}): Request {
  return new Request(`https://futuros.xyz${path}`, {
    method: opts.method ?? "GET",
    headers: {
      "x-real-ip": opts.ip ?? "203.0.113.99",
      ...(opts.ua !== undefined ? { "user-agent": opts.ua } : {}),
      ...(opts.headers ?? {}),
    },
  });
}

/** Run one request through the middleware and drain its background work. */
async function run(request: Request): Promise<Response | undefined> {
  const c = ctx();
  const res = await middleware(request, c);
  await Promise.all(c.pending);
  return res;
}

/** Capture [scrape] console lines for the duration of fn. */
async function withLogSpy(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const orig = console.log;
  console.log = (...args: unknown[]) => {
    const line = args.map(String).join(" ");
    if (line.startsWith("[scrape]")) lines.push(line);
    else orig(...args);
  };
  try {
    await fn();
  } finally {
    console.log = orig;
  }
  return lines;
}

test("matcher config exists and covers the machine surfaces and every /api function", () => {
  expect(config.runtime).toBe("nodejs");
  expect(Array.isArray(config.matcher)).toBe(true);
  expect(config.matcher).toContain("/api/v1/:path*");
  expect(config.matcher).toContain("/api/mcp");
  expect(config.matcher).toContain("/api/:path*");
  expect(config.matcher).toContain("/research/:path*");
  expect(config.matcher).toContain("/geo/:path*");
  expect(config.matcher).toContain("/personas/:path*");
  expect(config.matcher).toContain("/presentation.html");
});

test("ordinary requests pass through untouched (undefined = continue)", async () => {
  expect(await run(req("/atlas", { ua: "Mozilla/5.0 Chrome/126.0", headers: { "accept-language": "es", "sec-fetch-mode": "navigate" } }))).toBeUndefined();
  expect(await run(req("/api/v1/index.json", { ua: "curl/8.6.0" }))).toBeUndefined();
});

test("assets and non-observed api functions schedule no work", async () => {
  const c = ctx();
  expect(await middleware(req("/assets/index-abc.js"), c)).toBeUndefined();
  expect(await middleware(req("/api/chat", { method: "POST" }), c)).toBeUndefined();
  expect(c.pending).toHaveLength(0);
});

test("the tripwire path returns a plain 404 and flags", async () => {
  const lines = await withLogSpy(async () => {
    const res = await run(req("/datos-internos/export.csv", { ip: "198.51.100.1", ua: "curl/8.6.0" }));
    expect(res).toBeInstanceOf(Response);
    expect(res!.status).toBe(404);
  });
  expect(lines.some((l) => l.includes("tripwire"))).toBe(true);
});

test("OPTIONS preflight to /api/mcp is not counted", async () => {
  const c = ctx();
  expect(await middleware(req("/api/mcp", { method: "OPTIONS" }), c)).toBeUndefined();
  expect(c.pending).toHaveLength(0);
});

test("own corpus fetches with the internal header are exempt", async () => {
  const c = ctx();
  const r = req("/data/atlas/col.json", { headers: { [INTERNAL_HEADER]: "1" } });
  expect(await middleware(r, c)).toBeUndefined();
  expect(c.pending).toHaveLength(0);

  // With a token configured, a bare header no longer exempts.
  process.env.SCRAPE_INTERNAL_TOKEN = "s3cret";
  try {
    const c2 = ctx();
    await middleware(req("/data/atlas/col.json", { headers: { [INTERNAL_HEADER]: "1" } }), c2);
    expect(c2.pending).toHaveLength(1);
    const c3 = ctx();
    await middleware(req("/data/atlas/col.json", { headers: { [INTERNAL_HEADER]: "s3cret" } }), c3);
    expect(c3.pending).toHaveLength(0);
  } finally {
    delete process.env.SCRAPE_INTERNAL_TOKEN;
  }
});

test("kill switch turns the middleware into a pass-through", async () => {
  process.env.SCRAPE_OBS_DISABLED = "1";
  try {
    const c = ctx();
    expect(await middleware(req("/datos-internos/x"), c)).toBeUndefined(); // not even the 404
    expect(c.pending).toHaveLength(0);
  } finally {
    delete process.env.SCRAPE_OBS_DISABLED;
  }
});

test("simulated route-tree walk fires page_harvest once", async () => {
  const ip = "198.51.100.30";
  const lines = await withLogSpy(async () => {
    for (let i = 0; i < 35; i++) {
      await run(req(`/ruta-${i}`, { ip, ua: "python-requests/2.32.0" }));
    }
  });
  const harvest = lines.filter((l) => l.includes("page_harvest"));
  expect(harvest).toHaveLength(1); // edge-triggered: once per window, not per request
  expect(harvest[0]).toContain(ip);
});

test("simulated AI copy session: page sweep + MCP dump → ai_copy", async () => {
  const ip = "198.51.100.77";
  const lines = await withLogSpy(async () => {
    for (let i = 0; i < 20; i++) {
      await run(req(`/pagina-${i}`, { ip, ua: "Mozilla/5.0 HeadlessChrome/126.0" }));
    }
    for (let i = 0; i < 12; i++) {
      await run(req("/api/mcp", { ip, method: "POST", ua: "python-httpx/0.27" }));
    }
  });
  expect(lines.some((l) => l.includes("agent_seen"))).toBe(true); // headless UA noted
  expect(lines.filter((l) => l.includes("ai_copy"))).toHaveLength(1);
});

test("a known AI crawler is noted on its first request of the window", async () => {
  const lines = await withLogSpy(async () => {
    await run(req("/metodologia", { ip: "198.51.100.88", ua: "Mozilla/5.0 (compatible; GPTBot/1.2)" }));
  });
  expect(lines.some((l) => l.includes("agent_seen") && l.includes("GPTBot"))).toBe(true);
});

test("the tripwire bypasses the method filter AND the internal-header exemption", async () => {
  // A spoofed (even CORRECT) internal token must not suppress the trap, and a
  // POST must not slip past the read-method filter into the 200 SPA shell.
  process.env.SCRAPE_INTERNAL_TOKEN = "s3cret";
  try {
    const ip = "198.51.100.40";
    const first = await withLogSpy(async () => {
      const res = await run(req("/datos-internos/x", { ip, ua: "curl/8.6.0", method: "POST", headers: { [INTERNAL_HEADER]: "s3cret" } }));
      expect(res).toBeInstanceOf(Response);
      expect(res!.status).toBe(404);
    });
    expect(first.some((l) => l.includes("tripwire"))).toBe(true);

    // Edge-triggered: the 404 answers every hit, the flag fires once per window.
    const second = await withLogSpy(async () => {
      const res = await run(req("/datos-internos/x", { ip, ua: "curl/8.6.0", method: "POST", headers: { [INTERNAL_HEADER]: "s3cret" } }));
      expect(res).toBeInstanceOf(Response);
      expect(res!.status).toBe(404);
    });
    expect(second.filter((l) => l.includes("tripwire"))).toHaveLength(0);
  } finally {
    delete process.env.SCRAPE_INTERNAL_TOKEN;
  }
});

test("browser /data fetches with Sec-Fetch are not counted; machine shapes are", async () => {
  // The SPA's own /data fan-out (browser UA + Sec-Fetch-*) must stay out of the
  // counters entirely; mirrors and browser-suited HTTP stacks still count.
  process.env.SCRAPE_DATA_HARVEST = "3";
  const browserUa = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0";
  try {
    const spa = await withLogSpy(async () => {
      for (let i = 0; i < 5; i++) {
        await run(req(`/data/t${i}.json`, { ip: "198.51.100.41", ua: browserUa, headers: { "sec-fetch-mode": "cors" } }));
      }
    });
    expect(spa.filter((l) => l.includes("data_harvest"))).toHaveLength(0);

    const mirror = await withLogSpy(async () => {
      for (let i = 0; i < 5; i++) {
        await run(req(`/data/t${i}.json`, { ip: "198.51.100.42", ua: "curl/8.6.0" }));
      }
    });
    expect(mirror.filter((l) => l.includes("data_harvest"))).toHaveLength(1); // edge-triggered at the 3rd distinct file

    // A "Chrome" UA WITHOUT Sec-Fetch is a non-browser HTTP stack wearing a
    // browser suit — still counted.
    const suited = await withLogSpy(async () => {
      for (let i = 0; i < 5; i++) {
        await run(req(`/data/t${i}.json`, { ip: "198.51.100.43", ua: browserUa }));
      }
    });
    expect(suited.filter((l) => l.includes("data_harvest"))).toHaveLength(1);
  } finally {
    delete process.env.SCRAPE_DATA_HARVEST;
  }
});

test("bulk dump: a browser download is intended use, a tool pull flags info", async () => {
  const browserUa = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0";
  // A human clicking the datos-abiertos download link never increments bulk.
  const clicked = await withLogSpy(async () => {
    await run(req("/api/v1/observations.csv", { ip: "198.51.100.44", ua: browserUa }));
  });
  expect(clicked.filter((l) => l.includes("bulk_dump"))).toHaveLength(0);

  const pulled = await withLogSpy(async () => {
    await run(req("/api/v1/observations.csv", { ip: "198.51.100.45", ua: "curl/8.6.0" }));
  });
  const dumps = pulled.filter((l) => l.includes("bulk_dump"));
  expect(dumps).toHaveLength(1);
  expect(dumps[0]).toContain("info"); // one dump is legitimate open-data use
});

test("the login wall is independent of the scrape kill switch", async () => {
  process.env.SCRAPE_OBS_DISABLED = "1";
  delete process.env.AUTH_WALL_DISABLED;
  try {
    const res = await run(req("/atlas", { headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } }));
    expect(res?.status).toBe(302);
    expect(res?.headers.get("location")).toBe("/login?next=%2Fatlas");
    const api = await run(req("/api/v1/index.json", { ua: "curl/8.6.0" }));
    expect(api?.status).toBe(401);
    expect(await run(req("/login", { headers: { "sec-fetch-mode": "navigate" } }))).toBeUndefined();
  } finally {
    delete process.env.SCRAPE_OBS_DISABLED;
    process.env.AUTH_WALL_DISABLED = "1";
  }
});

test("/investigacion is rewritten to the SPA shell, not served as the library index.json", async () => {
  delete process.env.AUTH_WALL_DISABLED;
  try {
    for (const p of ["/investigacion", "/investigacion/"]) {
      const res = await run(req(p, { headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } }));
      expect(res?.status).toBe(200);
      expect(res?.headers.get("x-middleware-rewrite")).toBe("https://futuros.xyz/shells/investigacion.html");
    }
    // Everything below the landing stays behind the wall.
    for (const p of ["/investigacion/index.json", "/investigacion/biblioteca", "/investigacion/papers/x.json"]) {
      const res = await run(req(p, { ua: "curl/8.6.0" }));
      expect(res?.headers.get("x-middleware-rewrite")).toBeNull();
      expect([302, 401]).toContain(res?.status ?? 0);
    }
  } finally {
    process.env.AUTH_WALL_DISABLED = "1";
  }
});

test("with the wall on, the tripwire 404 still wins and observation still schedules work", async () => {
  delete process.env.AUTH_WALL_DISABLED;
  try {
    const c = ctx();
    const res = await middleware(req("/datos-internos/x", { ua: "curl/8.6.0" }), c);
    expect(res?.status).toBe(404);
    expect(c.pending).toHaveLength(1);
    await Promise.all(c.pending);
  } finally {
    process.env.AUTH_WALL_DISABLED = "1";
  }
});
