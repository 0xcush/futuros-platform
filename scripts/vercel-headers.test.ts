// The Content-Security-Policy is ENFORCED (it began life as Report-Only under
// hardening item D10; the observation window is over). These tests pin the three
// things that make it worth having:
//
//  1. It stays enforcing. A silent revert to Content-Security-Policy-Report-Only
//     would leave the site looking hardened while blocking nothing.
//  2. Every path gets a *whole* policy. `/embed/*` is not a static subtree —
//     there is no public/embed/ directory, so the SPA catch-all rewrite resolves
//     /embed/anything to spa.html and the entire application is served under the
//     /embed header block. That block previously carried `frame-ancestors *` and
//     nothing else, and because the main-app source `/((?!embed/).*)` excludes
//     those paths by negative lookahead, no other rule filled the gap: the whole
//     app ran with no script-src, no object-src and no base-uri. So the embed
//     block must restate the full policy, differing only in frame-ancestors.
//  3. Every origin the app really loads from stays allowed — verified against the
//     source files that use them, not a hand-maintained list — and origins it no
//     longer loads from stay out, so the allowlist cannot quietly rot wider than
//     the app. Run with `bun test`.

import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

const vercel = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as {
  installCommand: string;
  headers: HeaderRule[];
};

/** The catch-all rule for the main app (everything except /embed/). */
function mainAppRule(): HeaderRule {
  const rule = vercel.headers.find((r) => r.source === "/((?!embed/).*)");
  if (!rule) throw new Error("main-app header rule missing from vercel.json");
  return rule;
}

/** The rule for /embed/*, which the main-app rule deliberately excludes. */
function embedRule(): HeaderRule {
  const rule = vercel.headers.find((r) => r.source === "/embed/(.*)");
  if (!rule) throw new Error("embed header rule missing from vercel.json");
  return rule;
}

function headerValue(rule: HeaderRule, key: string): string | undefined {
  return rule.headers.find((h) => h.key === key)?.value;
}

/** Parse a CSP string into { directive: "sources ..." }. */
function parseCsp(policy: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of policy.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [directive, ...sources] = trimmed.split(/\s+/);
    out[directive] = sources.join(" ");
  }
  return out;
}

test("vercel.json is valid JSON with the expected headers shape", () => {
  expect(Array.isArray(vercel.headers)).toBe(true);
  for (const rule of vercel.headers) {
    expect(typeof rule.source).toBe("string");
    expect(Array.isArray(rule.headers)).toBe(true);
    for (const h of rule.headers) {
      expect(typeof h.key).toBe("string");
      expect(typeof h.value).toBe("string");
    }
  }
});

test("the install command is lockfile-frozen", () => {
  // Without --frozen-lockfile a production deploy may resolve a dependency tree
  // that bun.lock does not pin — i.e. ship code nobody reviewed, from a build
  // that still looks green. This is the supply-chain half of the hardening.
  expect(vercel.installCommand).toContain("--frozen-lockfile");
});

test("the app ships an ENFORCING CSP, never Report-Only", () => {
  const rule = mainAppRule();
  expect(headerValue(rule, "Content-Security-Policy")).toBeDefined();
  // Report-Only observes and blocks nothing. Its presence anywhere would mean
  // someone reverted enforcement, or split the policy across two headers where
  // only the weaker one actually applies.
  for (const other of vercel.headers) {
    expect(headerValue(other, "Content-Security-Policy-Report-Only")).toBeUndefined();
  }
});

test("the main app policy restricts framing, forms and base-uri", () => {
  const csp = parseCsp(headerValue(mainAppRule(), "Content-Security-Policy")!);
  // frame-ancestors is the CSP-level successor to X-Frame-Options (which stays
  // for old agents); form-action stops an injected <form> exfiltrating a POST to
  // an attacker origin — neither is covered by default-src, so both are explicit.
  expect(csp["frame-ancestors"]).toBe("'self'");
  expect(csp["form-action"]).toBe("'self'");
  expect(csp["object-src"]).toBe("'none'");
  expect(csp["base-uri"]).toBe("'self'");
});

test("the main app sets COOP that still allows the PDF-export popup", () => {
  // Plain `same-origin` severs window.opener, which breaks the print-to-PDF flow
  // (it opens an about:blank popup and drives it from the opener). The
  // allow-popups variant keeps cross-origin pages from reaching into us while
  // leaving our own popups usable.
  expect(headerValue(mainAppRule(), "Cross-Origin-Opener-Policy")).toBe(
    "same-origin-allow-popups",
  );
});

test("/embed carries the full policy, opened up only at frame-ancestors", () => {
  const main = headerValue(mainAppRule(), "Content-Security-Policy")!;
  const embed = headerValue(embedRule(), "Content-Security-Policy")!;
  const embedCsp = parseCsp(embed);

  // Third-party embedding is the whole point of /embed, so this one directive
  // is deliberately wide open.
  expect(embedCsp["frame-ancestors"]).toBe("*");

  // Everything else must match the main app byte for byte. /embed/* resolves to
  // the same SPA bundle, so any directive weaker here is weaker for the entire
  // application, not just for a widget.
  expect(embed.replace("frame-ancestors *", "frame-ancestors 'self'")).toBe(main);

  // The non-CSP hardening headers stay on the embed block too — the main-app
  // rule's negative lookahead means nothing else supplies them for these paths.
  for (const key of [
    "X-Content-Type-Options",
    "Referrer-Policy",
    "Permissions-Policy",
    "Strict-Transport-Security",
  ]) {
    expect(headerValue(embedRule(), key)).toBe(headerValue(mainAppRule(), key));
  }
});

test("HSTS meets every preload-list requirement", () => {
  // The header now carries `preload`, at the owner's explicit instruction. The
  // preconditions were verified against live DNS before adding it, and this test
  // pins the header half so a future edit cannot quietly drop a requirement:
  //   · max-age >= 31536000 (we send 2 years) and includeSubDomains, both required;
  //   · every subdomain that RESOLVES is HTTPS on Vercel (futuros.xyz, www, docs
  //     all answer 200 over TLS). v2/mg/email have no A or CNAME record at all,
  //     so there is no mail-tracking or legacy host for includeSubDomains to break.
  // Note the header alone does not enroll the domain: submission at
  // hstspreload.org is a separate, deliberately manual step, and it is that
  // submission (not this string) which is the hard-to-reverse act.
  const hsts = headerValue(mainAppRule(), "Strict-Transport-Security")!;
  const maxAge = Number(/max-age=(\d+)/.exec(hsts)?.[1]);
  expect(maxAge).toBeGreaterThanOrEqual(31536000);
  expect(hsts).toContain("includeSubDomains");
  expect(hsts).toContain("preload");
});

test("policy allows every origin the app actually loads from", () => {
  const csp = parseCsp(headerValue(mainAppRule(), "Content-Security-Policy")!);

  // PostHog: the SPA (src/lib/analytics.ts) and the landing snippet both use
  // the US Cloud ingest host; posthog-js lazy-loads its recorder script from
  // the matching assets host.
  const analytics = readFileSync(join(ROOT, "src", "lib", "analytics.ts"), "utf8");
  const posthogHost = analytics.match(/"(https:\/\/[a-z-]+\.i\.posthog\.com)"/)?.[1];
  expect(posthogHost).toBeDefined();
  const posthogAssets = posthogHost!.replace(".i.posthog.com", "-assets.i.posthog.com");
  expect(csp["connect-src"]).toContain(posthogHost!);
  expect(csp["connect-src"]).toContain(posthogAssets);
  expect(csp["script-src"]).toContain(posthogAssets);

  // DuckDB-wasm (src/components/SqlView.tsx): jsDelivr bundle fetched over
  // connect-src, importScripts inside a blob worker checked against
  // script-src, wasm compile needs wasm-unsafe-eval, worker itself is a blob.
  const sqlView = readFileSync(join(ROOT, "src", "components", "SqlView.tsx"), "utf8");
  expect(sqlView).toContain("getJsDelivrBundles");
  expect(csp["script-src"]).toContain("https://cdn.jsdelivr.net");
  expect(csp["script-src"]).toContain("'wasm-unsafe-eval'");
  expect(csp["connect-src"]).toContain("https://cdn.jsdelivr.net");
  expect(csp["worker-src"]).toContain("blob:");

  // Google Fonts: stylesheet from index.html, font files from gstatic, and the
  // service worker (vite.config.ts runtimeCaching) refetches both origins.
  const indexHtml = readFileSync(join(ROOT, "index.html"), "utf8");
  expect(indexHtml).toContain("https://fonts.googleapis.com");
  expect(csp["style-src"]).toContain("https://fonts.googleapis.com");
  expect(csp["font-src"]).toContain("https://fonts.gstatic.com");
  expect(csp["connect-src"]).toContain("https://fonts.googleapis.com");
  expect(csp["connect-src"]).toContain("https://fonts.gstatic.com");

  // Inline usage the app genuinely has today: Tailwind runtime styles, the
  // landing PostHog snippet and the index.html font-preload onload handler.
  // A static CDN deploy cannot mint a per-request nonce and the inline event
  // handlers (onload rel-swap, onclick="window.print()" in the PDF popups)
  // would need 'unsafe-hashes' anyway — so this stays, and the enforced origin
  // allowlist is what stops the common payload, an injected external <script src>.
  expect(csp["style-src"]).toContain("'unsafe-inline'");
  expect(csp["script-src"]).toContain("'unsafe-inline'");

  // Charts and map canvases export/paint via data: and blob: images; the
  // /incrustar preview iframes stay same-origin.
  expect(csp["img-src"]).toContain("data:");
  expect(csp["img-src"]).toContain("blob:");
  expect(csp["frame-src"]).toBe("'self'");

  expect(csp["default-src"]).toBe("'self'");
});

test("the policy allows no origin the app has stopped using", () => {
  // MapPane.tsx is pure offline SVG ("No Mapbox, no Maplibre, no token, no
  // tiles"), so api.mapbox.com / events.mapbox.com were allowlisted for a
  // network dependency that no longer exists. An allowlist that only ever grows
  // stops being an allowlist; every entry must trace to live code.
  for (const rule of vercel.headers) {
    const csp = headerValue(rule, "Content-Security-Policy");
    if (!csp) continue;
    expect(csp).not.toContain("mapbox.com");
  }
  const mapPane = readFileSync(join(ROOT, "src", "components", "MapPane.tsx"), "utf8");
  expect(mapPane).toContain("No Mapbox");
});
