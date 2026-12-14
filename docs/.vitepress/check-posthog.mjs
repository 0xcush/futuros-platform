// Guard: docs HTML ships the PostHog init on every locale, and the outreach
// token helper persists `via` / `utm_id` as a person + super property.
// Run: bun run check:posthog (from docs/)
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  POSTHOG_API_HOST,
  POSTHOG_INLINE_SCRIPT,
  POSTHOG_PROJECT_KEY,
  isProductionHost,
  outreachTokenFromSearch,
  persistOutreachToken,
} from "./posthog-snippet.ts";

const problems = [];

function assert(cond, msg) {
  if (!cond) problems.push(msg);
}

assert(isProductionHost("docs.futuros.xyz"), "docs.futuros.xyz must be treated as production");
assert(isProductionHost("futuros.xyz"), "apex futuros.xyz must be treated as production");
assert(!isProductionHost("localhost"), "localhost must not emit");
assert(!isProductionHost("127.0.0.1"), "loopback must not emit");
assert(!isProductionHost("futuros-docs.vercel.app"), "Vercel preview must not emit");

assert(outreachTokenFromSearch("?via=abc") === "abc", "via= must become the outreach token");
assert(outreachTokenFromSearch("?utm_id=tok_9") === "tok_9", "utm_id= must become the outreach token");
assert(outreachTokenFromSearch("?o=hop_token") === "hop_token", "o= must become the outreach token");
assert(outreachTokenFromSearch("?via=first&utm_id=second") === "first", "via wins over utm_id");
assert(outreachTokenFromSearch("?utm_source=nl") === null, "plain UTM must not invent an outreach token");
assert(outreachTokenFromSearch("") === null, "empty search must not invent a token");

const registered = [];
const person = [];
const identified = [];
const token = persistOutreachToken(
  {
    register_once: (props) => registered.push(props),
    setPersonProperties: (props) => person.push(props),
    identify: (id) => identified.push(id),
  },
  "?via=opaque_gtm_token",
);
assert(token === "opaque_gtm_token", "persistOutreachToken must return the token");
assert(registered[0]?.outreach_token === "opaque_gtm_token", "token must be a super property");
assert(person[0]?.outreach_token === "opaque_gtm_token", "token must be a person property");
assert(identified[0] === "opaque_gtm_token", "opaque via must identify the person");

const hopIdentified = [];
assert(
  persistOutreachToken(
    {
      register_once: () => {},
      setPersonProperties: () => {},
      identify: (id) => hopIdentified.push(id),
    },
    "?o=hop_token_01",
  ) === "hop_token_01",
  "?o= must persist as the outreach token",
);
assert(hopIdentified[0] === "hop_token_01", "opaque o= must identify the person");

assert(!POSTHOG_INLINE_SCRIPT.includes("VITE_POSTHOG_KEY"), "snippet must not read VITE_POSTHOG_KEY");
assert(POSTHOG_INLINE_SCRIPT.includes(POSTHOG_PROJECT_KEY), "snippet must hardcode the live project key");
assert(POSTHOG_INLINE_SCRIPT.includes(POSTHOG_API_HOST), "snippet must use US Cloud ingest");
assert(POSTHOG_INLINE_SCRIPT.includes('capture_pageview:"history_change"'), "SPA pageviews via history_change");
assert(POSTHOG_INLINE_SCRIPT.includes("capture_pageleave:true"), "$pageleave must be on");
assert(POSTHOG_INLINE_SCRIPT.includes('person_profiles:"identified_only"'), "person_profiles must match the product");
assert(POSTHOG_INLINE_SCRIPT.includes('persistence:"localStorage+cookie"'), "persistence must match the product default");
assert(POSTHOG_INLINE_SCRIPT.includes("cross_subdomain_cookie:true"), "cookie must join *.futuros.xyz");
assert(POSTHOG_INLINE_SCRIPT.includes('"via"') && POSTHOG_INLINE_SCRIPT.includes('"utm_id"') && POSTHOG_INLINE_SCRIPT.includes('"o"'), "via + utm_id + o campaign params");
assert(POSTHOG_INLINE_SCRIPT.includes("capture_exceptions:true"), "docs must capture exceptions");
assert(POSTHOG_INLINE_SCRIPT.includes("capture_dead_clicks:true"), "docs must capture dead clicks");
assert(POSTHOG_INLINE_SCRIPT.includes("capture_performance:true"), "docs must capture web vitals");
assert(POSTHOG_INLINE_SCRIPT.includes("identify_reason"), "docs hop must mark client_session");

assert(POSTHOG_INLINE_SCRIPT.includes(".futuros.xyz"), "prod host gate must be in the snippet");
assert(POSTHOG_INLINE_SCRIPT.includes("__futurosPosthogInit"), "double-init guard must be present");

// Runtime: execute the real snippet in happy-dom (localhost no-op, prod init + persist).
{
  const { Window } = await import("happy-dom");

  function runSnippet(url, seed) {
    const w = new Window({ url });
    w.document.head.appendChild(w.document.createElement("script"));
    if (seed) Object.assign(w, seed);
    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    globalThis.window = w;
    globalThis.document = w.document;
    Object.defineProperty(globalThis, "location", { configurable: true, get: () => w.location });
    delete globalThis.posthog;
    delete globalThis.__futurosPosthogInit;
    // happy-dom Window has no eval under Bun on Vercel/Linux. new Function
    // runs against the same globals the snippet already targets (window /
    // document / location). Bare `posthog` in the official loader is
    // window.posthog in a browser; mirror that here because globalThis !== w.
    Object.defineProperty(globalThis, "posthog", {
      configurable: true,
      get: () => w.posthog,
      set: (value) => {
        w.posthog = value;
      },
    });
    new Function(POSTHOG_INLINE_SCRIPT)();
    const ph = w.posthog;
    const queued = ph && ph._i && ph._i[0];
    delete globalThis.posthog;
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    return { w, ph, queued };
  }

  const local = runSnippet("http://localhost:5173/plataforma/fuentes?via=nope");
  assert(!local.ph, "localhost must not define window.posthog");
  assert(!local.w.__futurosPosthogInit, "localhost must not init");

  const preview = runSnippet("https://futuros-docs.vercel.app/plataforma/fuentes?via=nope");
  assert(!preview.ph, "Vercel preview must not define window.posthog");

  const prod = runSnippet(
    "https://docs.futuros.xyz/plataforma/fuentes?via=opaque_gtm_token&utm_source=nl&utm_medium=email&utm_campaign=gtm&utm_content=fuentes&utm_id=also",
  );
  assert(prod.queued && prod.queued[0] === POSTHOG_PROJECT_KEY, "prod must queue init with the hardcoded key");
  const cfg = prod.queued && prod.queued[1];
  assert(cfg?.api_host === POSTHOG_API_HOST, "prod init must use US Cloud ingest");
  assert(cfg?.capture_pageview === "history_change", "prod init must capture SPA pageviews");
  assert(cfg?.capture_pageleave === true, "prod init must capture pageleave");
  assert(cfg?.person_profiles === "identified_only", "prod init must use identified_only");
  assert(cfg?.persistence === "localStorage+cookie" && cfg?.cross_subdomain_cookie === true, "prod init must share cookies on *.futuros.xyz");
  assert(Array.isArray(cfg?.custom_campaign_params) && cfg.custom_campaign_params.includes("via") && cfg.custom_campaign_params.includes("utm_id") && cfg.custom_campaign_params.includes("o"), "prod init must capture via + utm_id + o");
  assert(cfg?.capture_exceptions === true, "prod init must capture exceptions");
  assert(cfg?.capture_dead_clicks === true, "prod init must capture dead clicks");
  assert(cfg?.capture_performance === true, "prod init must capture performance");

  const registered = [];
  const person = [];
  cfg.loaded({
    register_once: (props) => registered.push(props),
    setPersonProperties: (props) => person.push(props),
  });
  assert(registered[0]?.outreach_token === "opaque_gtm_token", "loaded() must persist via as super property");
  assert(person[0]?.outreach_token === "opaque_gtm_token", "loaded() must persist via as person property");

  const already = runSnippet("https://docs.futuros.xyz/en/plataforma/fuentes?utm_id=token_from_utm", {
    posthog: {
      __loaded: true,
      register_once(props) {
        this._reg = props;
      },
      setPersonProperties(props) {
        this._person = props;
      },
    },
  });
  assert(!already.w.__futurosPosthogInit, "already-loaded SDK must not re-init");
  assert(already.w.posthog._reg?.outreach_token === "token_from_utm", "already-loaded path must still persist utm_id");
  assert(already.w.posthog._person?.outreach_token === "token_from_utm", "already-loaded path must set the person property");
}

function htmlFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) {
      if (e === "assets" || e === "404") continue;
      out.push(...htmlFiles(p));
    } else if (e.endsWith(".html")) out.push(p);
  }
  return out;
}

const dist = join(import.meta.dir, "dist");
const checkDist = process.argv.includes("--dist") || existsSync(join(dist, "index.html"));

if (checkDist) {
  const required = [
    join(dist, "index.html"),
    join(dist, "plataforma", "fuentes.html"),
    join(dist, "en", "index.html"),
    join(dist, "en", "plataforma", "fuentes.html"),
    join(dist, "pt", "index.html"),
    join(dist, "pt", "plataforma", "fuentes.html"),
  ];
  for (const f of required) {
    assert(existsSync(f), `built HTML missing: ${f}`);
    if (!existsSync(f)) continue;
    const html = readFileSync(f, "utf8");
    assert(html.includes("posthog.init"), `${f} must include posthog.init`);
    assert(html.includes(POSTHOG_API_HOST), `${f} must include the US Cloud host`);
    assert(html.includes(POSTHOG_PROJECT_KEY), `${f} must include the hardcoded project key`);
    assert(html.includes("history_change"), `${f} must enable SPA $pageview`);
    assert(html.includes("capture_pageleave"), `${f} must enable $pageleave`);
    assert(html.includes("outreach_token"), `${f} must persist the outreach token`);
    assert(html.includes("identified_only"), `${f} must set person_profiles`);
  }

  const all = htmlFiles(dist);
  const missing = all.filter((f) => !readFileSync(f, "utf8").includes("posthog.init"));
  assert(missing.length === 0, `every locale HTML must include the snippet; missing in: ${missing.slice(0, 8).join(", ")}`);
} else if (process.argv.includes("--dist")) {
  problems.push("docs/.vitepress/dist is empty — run the VitePress build first");
}

if (problems.length) {
  for (const p of problems) console.error(`✗ check-posthog: ${p}`);
  console.error(`✗ check-posthog: ${problems.length} problem(s)`);
  process.exit(1);
}

console.log(
  `✓ check-posthog: snippet + outreach token helpers OK` +
    (checkDist ? `; built HTML on ES/EN/PT includes init` : " (source only; pass --dist after build)"),
);
