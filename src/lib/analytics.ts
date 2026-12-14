// PostHog analytics — interaction tracking for the Futuros SPA.
//
// Captures every interaction (autocapture), where visitors look (heatmaps),
// and how long they stay (session replay + pageleave) — viewable in the
// PostHog dashboard. US Cloud region.
//
// Privacy-safe defaults for our EU/LatAm institutional audience:
//   - session replay masks ALL input values and any element tagged
//     `data-ph-mask` (set this on anything that echoes back submitted values),
//   - the chat transcript is FULLY excluded from replay via `ph-no-capture`
//     (ChatPanel.tsx). Client `chat_query` stays shape-only. The question text
//     is sent server-side on `chat_generation` / `$ai_generation`.
//   - autocapture records *that* an element was used, never input contents,
//   - person profiles are created only for identified users (`identified_only`),
//   - a lead's email is identified by a client-side sha-256 pseudonym
//     (`hashedAnalyticsId`) as the distinct_id; the address itself is a person
//     property when the visitor typed it at the gate.
//
// Only emits on the live production domain — dev (localhost) and preview
// deploys (*.vercel.app) stay no-op, so we never pollute the project with
// non-visitor traffic and don't require any build-time env var.
//
// The SDK (~250 KB raw) is loaded with a dynamic import so it never sits in the
// entry chunk that every mobile visitor parses before first paint. Calls made
// before it lands are queued in order and replayed once it has initialised.
// Outreach identity is read synchronously at boot (so the ?o= strip and the
// cookie write never wait on the network) and its identify calls are queued
// like everything else.

import type { PostHog } from "posthog-js";
import { consumeOutreachFromWindow, type OutreachAnalytics } from "./outreach";

// PostHog *project* key — a public client key by design (it ships in every
// browser bundle and is sent on every request). Hardcoded, NOT read from a
// build-time env var: the Vercel `VITE_POSTHOG_KEY` env var holds a stale key
// from a deleted project, so reading it would silently send data into the
// void. The code is the single source of truth. To rotate: create a new
// project, replace this string, ship.
const KEY = "phc_YOUR_POSTHOG_PROJECT_KEY";
const HOST = import.meta.env.VITE_POSTHOG_HOST ?? "https://us.i.posthog.com";

let enabled = false;
let posthog: PostHog | null = null;
const pending: Array<(ph: PostHog) => void> = [];

/** Run now when the SDK is loaded, else queue for replay in call order. */
function withPosthog(fn: (ph: PostHog) => void): void {
  if (!enabled) return;
  if (posthog) fn(posthog);
  else pending.push(fn);
}

/** True only on the canonical production domain (apex or any *.futuros.xyz). */
function isProductionHost(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.hostname === "futuros.xyz" ||
    window.location.hostname.endsWith(".futuros.xyz");
}

/** Initialise PostHog once, at app boot. No-ops off the production domain. */
export function initAnalytics(): void {
  if (enabled || !KEY || !isProductionHost()) return;
  enabled = true;
  const boot: Record<string, string> = { app: "spa" };
  try {
    const lang = localStorage.getItem("futuros_lang");
    if (lang === "es" || lang === "en" || lang === "pt") boot.lang = lang;
  } catch {
    /* private mode */
  }
  pending.push((ph) => ph.register(boot));
  // Re-identify an outreach hop (cookie and/or ?o= stripped after read).
  // Token only — the roster never reaches the client. Runs now so the URL
  // strip happens before the router can navigate; the identify is queued.
  const outreach: OutreachAnalytics = {
    identify: (id) => pending.push((ph) => ph.identify(id)),
    register_once: (props) => pending.push((ph) => ph.register_once(props)),
    setPersonProperties: (props) => pending.push((ph) => ph.setPersonProperties(props)),
  };
  consumeOutreachFromWindow(outreach);
  // Start the download immediately (it is off the critical path, not deferred).
  void import("posthog-js")
    .then(({ default: ph }) => {
      ph.init(KEY, {
        api_host: HOST,
        // SPA: we drive pageviews from the router (see capturePageview); capture
        // pageleave so dwell time / session length is measured accurately.
        capture_pageview: false,
        capture_pageleave: true,
        autocapture: true,
        capture_exceptions: true,
        capture_dead_clicks: true,
        // Real-user Core Web Vitals ($web_vitals: LCP/INP/CLS/FCP) — the mobile
        // performance baseline. Explicit so it does not depend on remote config.
        capture_performance: { network_timing: true, web_vitals: true },
        person_profiles: "identified_only",
        custom_campaign_params: ["via", "utm_id", "o"],
        // Heatmaps: where visitors click / move / scroll.
        enable_heatmaps: true,
        // Session replay, masked for privacy.
        disable_session_recording: false,
        session_recording: {
          maskAllInputs: true,
          maskTextSelector: "[data-ph-mask]",
        },
      });
      posthog = ph;
      for (const fn of pending.splice(0)) fn(ph);
    })
    .catch(() => {
      // Blocked by an ad blocker or offline: analytics stays a no-op.
      enabled = false;
      pending.length = 0;
    });
}

/** Super properties attached to every subsequent event (including autocapture). */
export function registerAnalytics(props: Record<string, string | number | boolean>): void {
  withPosthog((ph) => ph.register(props));
}

/** Record a virtual pageview on client-side navigation. */
export function capturePageview(pathname: string): void {
  const url = window.location.origin + pathname;
  withPosthog((ph) => {
    ph.register({ route: pathname });
    ph.capture("$pageview", { $current_url: url });
  });
}

/**
 * Record a named, semantic interaction (e.g. which metric was explored, which
 * entity was opened). Autocapture already logs raw DOM clicks; these add the
 * *meaning* — the high-signal events worth building dashboards/funnels on.
 * No-op without a key. Never pass PII in props.
 */
export function track(event: string, props?: Record<string, unknown>): void {
  withPosthog((ph) => ph.capture(event, props));
}

/**
 * Associate this visitor with an opaque distinct_id (outreach token or hashed
 * gate id — never a raw email). Person properties may include a voluntarily
 * submitted email, name, or institution. This is the *only* path that creates
 * a person profile (`person_profiles: 'identified_only'`), so anonymous
 * home/landing visitors stay anonymous.
 */
export function identifyLead(distinctId: string, props?: Record<string, unknown>): void {
  if (!distinctId) return;
  withPosthog((ph) => ph.identify(distinctId, props));
}

/** Headers the chat API uses to stitch a generation to this browser person. */
export function analyticsIdentityHeaders(): Record<string, string> {
  if (!enabled || !posthog) return {};
  const headers: Record<string, string> = {};
  try {
    const id = posthog.get_distinct_id?.();
    if (id && !String(id).includes("@")) headers["x-futuros-distinct-id"] = String(id).slice(0, 128);
    const session = posthog.get_session_id?.();
    if (session) headers["x-futuros-session-id"] = String(session).slice(0, 128);
  } catch {
    /* SDK stub / tests */
  }
  return headers;
}

export function captureException(err: unknown, props?: Record<string, unknown>): void {
  withPosthog((ph) => ph.captureException(err, props));
}

/** sha-256 hex via Web Crypto; null when unavailable (never fall back to raw input). */
async function sha256Hex(input: string): Promise<string | null> {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

/**
 * Pseudonymous analytics id from an email — used as distinct_id so the
 * identity key is not the raw address. The address itself may still be written
 * as a person property when the visitor typed it at the gate. Returns null
 * when Web Crypto is unavailable (callers must then skip identify, never fall
 * back to the raw input). Shared by every lead-capture surface.
 */
export async function hashedAnalyticsId(email: string): Promise<string | null> {
  const h = await sha256Hex(email.trim().toLowerCase());
  return h ? `c_${h.slice(0, 24)}` : null;
}
