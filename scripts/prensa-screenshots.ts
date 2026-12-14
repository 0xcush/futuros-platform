#!/usr/bin/env bun
/**
 * prensa-screenshots — proof shots of /prensa/ejemplo at phone and desktop
 * width, gate and unlocked page:
 *
 *   test-results/prensa/{gate,page}-{390,1280}.png
 *
 * Starts the built app with `vite preview` (dist/ from `bun run build`; the
 * /prensa shell and the /api/prensa handlers are wired by vite.config.ts the
 * way vercel.json does it) or, when there is no build, the vite dev server.
 * The gate runs with a throwaway test password set in this process only; no
 * real secret is read or printed. Fails when a page scrolls sideways, when the
 * gate or the brief does not render, or when a tap target is under 44 px.
 *
 *   bun scripts/prensa-screenshots.ts
 *
 * Browser: Playwright's chromium. The driver is `playwright` or
 * `playwright-core` (resolvable here, or PLAYWRIGHT_CORE=/path/to/index.mjs,
 * or the copy in bun's install cache under $HOME or the passwd home, since
 * a sandboxed harness may run with an empty HOME), else a pinned playwright-core
 * that bun installs into a temp dir. The binary is the newest chromium under
 * PLAYWRIGHT_BROWSERS_PATH, ~/.cache/ms-playwright (either home) or
 * /srv/agents/shared/ms-playwright, else a system Chrome (or
 * PRENSA_CHROMIUM=/path/to/chrome).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "test-results/prensa");
const SLUG = "ejemplo";
const WIDTHS = [390, 1280] as const;
// A fixture for this local run only, never a deployed value.
const TEST_PASSWORD = "prensa-screenshot-fixture";
// The playwright-core version installed when none is resolvable (the one in bun's cache on this box). The binary is
// passed as executablePath, so an older installed chromium build works with it.
const PLAYWRIGHT_PIN = "1.65.1";

type Browser = { newContext: (o: Record<string, unknown>) => Promise<Context>; close: () => Promise<void> };
type Context = { newPage: () => Promise<Page>; close: () => Promise<void> };
type Page = {
  goto: (url: string, o?: Record<string, unknown>) => Promise<unknown>;
  waitForSelector: (sel: string, o?: Record<string, unknown>) => Promise<unknown>;
  fill: (sel: string, v: string) => Promise<void>;
  click: (sel: string) => Promise<void>;
  screenshot: (o: Record<string, unknown>) => Promise<unknown>;
  evaluate: <T>(fn: () => T) => Promise<T>;
  textContent: (sel: string) => Promise<string | null>;
  url: () => string;
  waitForTimeout: (ms: number) => Promise<void>;
};

/**
 * Home directories to search: $HOME and the account's passwd home. a sandboxed harness may run checks with an empty HOME
 * (a fresh temp dir), so $HOME alone never finds bun's install cache or ~/.cache/ms-playwright.
 */
function homes(): string[] {
  const out = new Set<string>();
  for (const h of [process.env.HOME, safe(() => homedir()), passwdHome()]) if (h) out.add(h);
  return [...out];
}

/** The account's home from /etc/passwd (bun's os.userInfo() reports $HOME, so it cannot be used for this). */
function passwdHome(): string | null {
  const uid = process.getuid?.();
  if (uid === undefined) return null;
  const line = (safe(() => readFileSync("/etc/passwd", "utf8")) ?? "").split("\n").find((l) => l.split(":")[2] === String(uid));
  return line?.split(":")[5] || null;
}

function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

/** playwright-core entry points in bun's install caches (BUN_INSTALL_CACHE_DIR, then each home's), newest first. */
function bunCacheDrivers(): string[] {
  const caches = [process.env.BUN_INSTALL_CACHE_DIR, ...homes().map((h) => join(h, ".bun/install/cache"))].filter(
    (c): c is string => !!c && existsSync(c),
  );
  const out: string[] = [];
  for (const cache of [...new Set(caches)]) {
    const dirs = safe(() => readdirSync(cache)) ?? [];
    for (const d of dirs.filter((d) => /^playwright-core@[\d.]+@@@\d+$/.test(d)).sort().reverse()) {
      const entry = join(cache, d, "index.mjs");
      if (existsSync(entry)) out.push(pathToFileURL(entry).href);
    }
  }
  return out;
}

/**
 * Last resort: install the pinned playwright-core into a throwaway dir with bun (the npm registry is reachable
 * wherever `bun install` is) and import it from there. Same effect as `bunx playwright-core@PIN`.
 */
function installPinnedDriver(): string | null {
  const dir = mkdtempSync(join(tmpdir(), "prensa-pw-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "prensa-pw", private: true, dependencies: { "playwright-core": PLAYWRIGHT_PIN } }));
  console.log(`prensa-screenshots: installing playwright-core@${PLAYWRIGHT_PIN} into ${dir}`);
  const r = spawnSync(process.execPath, ["install", "--no-save", "--silent"], { cwd: dir, stdio: "inherit", timeout: 180_000 });
  const entry = join(dir, "node_modules/playwright-core/index.mjs");
  return r.status === 0 && existsSync(entry) ? pathToFileURL(entry).href : null;
}

type Chromium = { launch: (o: Record<string, unknown>) => Promise<Browser> };

async function tryImport(spec: string): Promise<Chromium | null> {
  try {
    const mod = (await import(spec)) as { chromium?: unknown; default?: { chromium?: unknown } };
    const chromium = (mod.chromium ?? mod.default?.chromium) as Chromium | undefined;
    if (chromium) {
      console.log(`prensa-screenshots: driver ${spec}`);
      return chromium;
    }
  } catch {
    /* next */
  }
  return null;
}

async function loadChromium(): Promise<Chromium> {
  const tries: string[] = [];
  if (process.env.PLAYWRIGHT_CORE) tries.push(pathToFileURL(process.env.PLAYWRIGHT_CORE).href);
  tries.push("playwright", "playwright-core", ...bunCacheDrivers());
  for (const spec of tries) {
    const chromium = await tryImport(spec);
    if (chromium) return chromium;
  }
  const installed = installPinnedDriver();
  const chromium = installed ? await tryImport(installed) : null;
  if (chromium) return chromium;
  throw new Error(
    `prensa-screenshots: no playwright driver found (tried ${tries.length} locations and a bun install of playwright-core@${PLAYWRIGHT_PIN}; set PLAYWRIGHT_CORE=/path/to/index.mjs)`,
  );
}

/** Newest installed Playwright chromium (headless shell first), or null to let the driver pick. */
function chromiumExecutable(): string | null {
  if (process.env.PRENSA_CHROMIUM) return process.env.PRENSA_CHROMIUM;
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    ...homes().map((h) => join(h, ".cache/ms-playwright")),
    "/srv/agents/shared/ms-playwright",
  ].filter((r): r is string => !!r && existsSync(r));
  for (const root of roots) {
    const dirs = safe(() => readdirSync(root)) ?? [];
    const rev = (d: string) => Number(d.split("-").pop());
    const pick = (prefix: string, rel: string) =>
      dirs
        .filter((d) => d.startsWith(prefix))
        .sort((a, b) => rev(b) - rev(a))
        .map((d) => join(root, d, rel))
        .find((p) => existsSync(p));
    const exe =
      pick("chromium_headless_shell-", "chrome-headless-shell-linux64/chrome-headless-shell") ??
      pick("chromium_headless_shell-", "chrome-linux/headless_shell") ??
      pick("chromium-", "chrome-linux64/chrome") ??
      pick("chromium-", "chrome-linux/chrome");
    if (exe) return exe;
  }
  // A system Chrome works with the driver too when no Playwright build is installed.
  return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p)) ?? null;
}

type Server = { close: () => Promise<void>; url: string; dev: boolean };

/** PRENSA_SHOTS_PORT, else a port the OS reports free (other workers on this box run their own servers). */
async function freePort(): Promise<number> {
  if (process.env.PRENSA_SHOTS_PORT) return Number(process.env.PRENSA_SHOTS_PORT);
  const { createServer } = await import("node:net");
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.once("error", rej);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => (port ? res(port) : rej(new Error("prensa-screenshots: no free port"))));
    });
  });
}

async function startServer(): Promise<Server> {
  const PORT = await freePort();
  process.env.PRENSA_PASSWORD_EJEMPLO = TEST_PASSWORD;
  delete process.env.VERCEL;
  const vite = await import("vite");
  const built = existsSync(join(ROOT, "dist/shells/prensa.html")) && existsSync(join(ROOT, "dist/spa.html"));
  if (built) {
    const server = await vite.preview({ root: ROOT, preview: { port: PORT, strictPort: true, host: "127.0.0.1" }, logLevel: "warn" });
    console.log("prensa-screenshots: vite preview of dist/");
    return { url: `http://127.0.0.1:${PORT}`, dev: false, close: () => new Promise<void>((r) => server.httpServer.close(() => r())) };
  }
  const server = await vite.createServer({ root: ROOT, server: { port: PORT, strictPort: true, host: "127.0.0.1" }, logLevel: "warn" });
  await server.listen();
  console.log("prensa-screenshots: vite dev server (no dist/ build found)");
  return { url: `http://127.0.0.1:${PORT}`, dev: true, close: () => server.close() };
}

interface Layout {
  overflow: number;
  smallTargets: string[];
  minBodyPx: number;
}

/** Horizontal overflow, interactive elements under 44 px, and the smallest reading-text size. */
function measure(): Layout {
  const doc = document.documentElement;
  const overflow = doc.scrollWidth - doc.clientWidth;
  const smallTargets: string[] = [];
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(".pr-root a, .pr-root button, .pr-root input"))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue; // hidden (e.g. the index rail on a phone)
    if (r.height < 44 || r.width < 44) smallTargets.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  let minBodyPx = Infinity;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(".pr-root p, .pr-root li"))) {
    if (el.closest(".pr-kicker") || el.classList.contains("pr-kicker")) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    minBodyPx = Math.min(minBodyPx, parseFloat(getComputedStyle(el).fontSize));
  }
  return { overflow, smallTargets, minBodyPx };
}

function check(label: string, l: Layout): string[] {
  const errors: string[] = [];
  if (l.overflow > 0) errors.push(`${label}: horizontal scroll (${l.overflow}px)`);
  if (l.smallTargets.length) errors.push(`${label}: tap targets under 44px: ${l.smallTargets.join("; ")}`);
  if (l.minBodyPx < 16) errors.push(`${label}: reading text under 16px (${l.minBodyPx}px)`);
  console.log(`  ${label}: overflow=${l.overflow}px small-targets=${l.smallTargets.length} min-text=${l.minBodyPx}px`);
  return errors;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const chromium = await loadChromium();
  const executablePath = chromiumExecutable();
  if (executablePath) console.log(`prensa-screenshots: chromium ${executablePath}`);
  const server = await startServer();
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const errors: string[] = [];
  try {
    for (const width of WIDTHS) {
      const mobile = width < 600;
      const ctx = await browser.newContext({
        viewport: { width, height: mobile ? 844 : 900 },
        deviceScaleFactor: mobile ? 2 : 1,
        isMobile: mobile,
        hasTouch: mobile,
        locale: "es-EC",
        serviceWorkers: "block",
      });
      const page = await ctx.newPage();
      await page.goto(`${server.url}/prensa/${SLUG}`, { waitUntil: "domcontentloaded", timeout: server.dev ? 240_000 : 60_000 });
      await page.waitForSelector(".pr-gate-form input[type=password]", { timeout: 90_000 });
      const title = await page.textContent(".pr-gate-title");
      if (title?.trim() !== "Redacción de ejemplo") errors.push(`gate-${width}: title is "${title}"`);
      errors.push(...check(`gate-${width}`, await page.evaluate(measure)));
      await page.screenshot({ path: join(OUT, `gate-${width}.png`), fullPage: true });

      // A wrong password shows the error and keeps the gate.
      await page.fill(".pr-gate-form input[type=password]", "definitely-not-it");
      await page.click(".pr-gate-form button[type=submit]");
      await page.waitForSelector(".pr-error.is-shown", { timeout: 10_000 });

      await page.fill(".pr-gate-form input[type=password]", TEST_PASSWORD);
      await page.click(".pr-gate-form button[type=submit]");
      await page.waitForSelector("#pr-title", { timeout: 15_000 });
      await page.waitForSelector(".pr-card", { timeout: 5_000 });
      errors.push(...check(`page-${width}`, await page.evaluate(measure)));
      await page.screenshot({ path: join(OUT, `page-${width}.png`), fullPage: true });

      // The tab comes back an hour later: AuthProvider's focus re-check must not send
      // the reader (no Futuros account) to /login (src/lib/prensa-auth-pin.ts).
      await page.evaluate(() => {
        const real = Date.now.bind(Date);
        Date.now = () => real() + 60 * 60 * 1000;
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.waitForTimeout(2_000);
      const after = new URL(page.url()).pathname;
      if (after !== `/prensa/${SLUG}`) errors.push(`page-${width}: tab refocus navigated to ${after}`);
      else console.log(`  page-${width}: refocus after 1h stays on /prensa/${SLUG}`);
      console.log(`  wrote gate-${width}.png, page-${width}.png`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (errors.length) {
    for (const e of errors) console.error(`FAIL ${e}`);
    process.exit(1);
  }
  console.log(`prensa-screenshots: ok → ${OUT}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
