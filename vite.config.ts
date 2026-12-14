import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import path from "node:path";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chatDevApiPlugin, conversationsDevApiPlugin } from "./server/chat/dev-middleware";
import { deckDevApiPlugin } from "./server/deck/dev-middleware";
import { investigacionDevApiPlugin } from "./server/investigacion/dev-middleware";
import { prensaDevApiPlugin } from "./server/prensa/dev-middleware";
import { PRENSA_SHELL_PATH, prensaShell } from "./server/prensa/shell";
import { consensusDevApiPlugin } from "./server/consensus/dev-middleware";
import { authDevApiPlugin } from "./server/auth/dev-middleware";
import { copyDuckDbVendor } from "./scripts/vendor-duckdb";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Self-host DuckDB-WASM: mirror the wasm + worker bundles out of node_modules
// into public/vendor/duckdb/ (gitignored) so the /explorar SQL console boots
// same-origin in dev, build, and on Vercel instead of from the jsDelivr CDN.
// Idempotent and cheap when already mirrored. See scripts/vendor-duckdb.ts.
copyDuckDbVendor(__dirname);

// Bump on every build so the app-shell precache entry (/spa.html) is refreshed
// on each deploy — the shell is renamed from index.html→spa.html in `postbuild`,
// so Workbox's glob can't fingerprint it; we register it as an explicit
// manifest entry with a per-build revision instead.
const BUILD_ID = String(Date.now());

// The /prensa/$slug link-preview shell: the built SPA shell with a neutral
// "Futuros · Documento confidencial" card and a robots noindex. Written next to
// the build output (dist/shells/prensa.html, before postbuild renames
// index.html → spa.html); vercel.json rewrites /prensa/:slug to it. Fails the
// build if the shell lost a tag it rewrites. See server/prensa/shell.ts.
function prensaShellPlugin(): Plugin {
  let outDir = "dist";
  return {
    name: "futuros-prensa-shell",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const out = path.join(outDir, PRENSA_SHELL_PATH);
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out, prensaShell(readFileSync(path.join(outDir, "index.html"), "utf8")));
    },
  };
}

// Pure SPA for static data. Server surfaces live in api/* (chat, outreach hop,
// …). Chat is served in dev by chatDevApiPlugin and in prod by Vercel.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    chatDevApiPlugin(),
    conversationsDevApiPlugin(),
    deckDevApiPlugin(),
    investigacionDevApiPlugin(),
    prensaDevApiPlugin(),
    prensaShellPlugin(),
    consensusDevApiPlugin(),
    authDevApiPlugin(),
    // PWA: offline-first, installable, auto-versioned cache. Replaces the old
    // hand-rolled public/sw.js. We register the SW manually (SPA-only, PROD-only)
    // in src/main.tsx, so injectRegister is disabled here.
    VitePWA({
      strategies: "generateSW",
      registerType: "autoUpdate",
      injectRegister: null,
      filename: "sw.js",
      // Keep the existing, already-linked public/manifest.webmanifest.
      manifest: false,
      workbox: {
        // Precache app code (hashed → auto-versioned). NOT html: index.html is
        // the marketing landing and spa.html is the SPA shell post-rename, so we
        // handle navigations via navigateFallback + an explicit shell entry.
        globPatterns: [
          "assets/**/*.{js,css}",
          "favicon.svg",
          "manifest.webmanifest",
          "icons/icon-*.png",
        ],
        // The SPA shell. Vercel rewrites every app route → /spa.html, so a single
        // precached shell serves all routes offline (fixes the old SW that only
        // cached /atlas). Per-build revision busts it on every deploy.
        additionalManifestEntries: [{ url: "/spa.html", revision: BUILD_ID }],
        navigateFallback: "/spa.html",
        navigateFallbackDenylist: [
          /^\/$/, // root "/" is the marketing landing (dist/index.html), not the SPA shell
          /^\/roles(\/|$)/, // standalone public role pages incl. /roles board (static HTML, outside the gated SPA)
          /^\/api\//,
          /^\/o(\/|$)/, // outreach hop is a server 302, never the SPA shell
          /^\/data\//,
          /^\/research\//,
          // NOT /^\/atlas\// — /atlas/<ISO3> is an app route and must get the
          // shell offline too. Every real file under public/atlas carries an
          // extension, so the trailing rule below already excludes them
          // (pinned by scripts/vercel-rewrites.test.ts).
          /^\/geo\//,
          /^\/assets\//,
          /^\/embed\//,
          /\.[^/]+$/, // anything with a file extension
        ],
        // v-charts (recharts+d3) can exceed the 2 MiB default.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // NOTE: this cleans up outdated *precaches* only. The runtimeCaching
        // buckets below keep their contents across deploys — see the data-cache
        // comment for why that is a correctness problem and how it's handled.
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            // Cited dataset JSON — network-first, cache as the offline copy.
            //
            // This was StaleWhileRevalidate, which serves the cached copy first
            // and refreshes in the background. On this platform that is a data-
            // integrity defect, not a perf win: when we correct or *retract* a
            // figure, every returning visitor renders the withdrawn number once
            // before the background revalidate lands, and they may screenshot,
            // quote or cite it from that render. The whole promise here is that
            // a published number is traceable and correctable; a cache that
            // re-serves a retracted one breaks that promise at the last hop.
            //
            // NetworkFirst inverts it: online readers always get the current
            // figure (corrections propagate on the very next load), and the
            // cache is used only when the network fails or exceeds the timeout —
            // i.e. offline, which is exactly what the cache is here for. The
            // 14-day maxAge is therefore the *offline* budget, not a staleness
            // budget; shortening it would not have fixed the stale render (under
            // SWR, Workbox refreshes an entry's timestamp on every read, so an
            // active reader's entry never ages out) and would instead shorten
            // how long the PWA works with no connection.
            //
            // The cacheName deliberately stays constant across deploys. Making
            // it build-scoped would also guarantee freshness, but Workbox never
            // deletes runtime caches it doesn't know about (cleanupOutdatedCaches
            // covers the precache only), so every deploy a reader visited would
            // strand another 400-entry cache on their disk — trading a one-render
            // staleness bug for unbounded disk growth.
            urlPattern: ({ url }) =>
              url.origin === self.location.origin &&
              (url.pathname.startsWith("/data/") || url.pathname.startsWith("/research/")) &&
              url.pathname.endsWith(".json"),
            handler: "NetworkFirst",
            options: {
              cacheName: "futuros-data",
              // Fall back to the offline copy rather than hanging on a dead or
              // captive-portal connection.
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 14 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Pre-projected SVG country shapes (~190 KB) — immutable, offline-critical.
            urlPattern: ({ url }) =>
              url.origin === self.location.origin &&
              (url.pathname === "/atlas/shapes.js" ||
                url.pathname.startsWith("/geo/")),
            handler: "CacheFirst",
            options: {
              cacheName: "futuros-geo",
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Persona portraits & other public images — cache on demand.
            urlPattern: ({ url }) =>
              url.origin === self.location.origin &&
              /\.(?:png|jpg|jpeg|webp|avif|gif)$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "futuros-images",
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Google Fonts stylesheet + font files.
            urlPattern: ({ url }) =>
              url.origin === "https://fonts.googleapis.com" ||
              url.origin === "https://fonts.gstatic.com",
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts",
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: {
        // Keep the SW off in `vite dev` — it only registers in PROD anyway.
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@server": path.resolve(__dirname, "server"),
      "@futuros/shared": path.resolve(__dirname, "src/shared/index.ts"),
    },
  },
  server: {
    port: 5173,
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Function form so we only emit chunks for modules that are actually
        // present in the import graph — avoids the "empty chunk" warning
        // when Vite has already inlined react/react-dom elsewhere.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("@tanstack/react-router") || id.includes("@tanstack/react-query")) return "v-router";
          if (id.includes("recharts") || id.includes("/d3-") || id.endsWith("/d3/index.js")) return "v-charts";
          if (id.includes("framer-motion")) return "v-motion";
          if (id.includes("/react-dom/") || id.includes("/react/")) return "v-react";
        },
      },
    },
  },
});
