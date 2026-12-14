// Shared server-side PostHog capture.
//
// Same hardcoded project key as src/lib/analytics.ts — do NOT read
// VITE_POSTHOG_KEY (stale, deleted project). A phc_ key is public by design.
// Production-only: preview / local never emit (same gate as the outreach hop).

export const POSTHOG_KEY = "phc_YOUR_POSTHOG_PROJECT_KEY";
export const POSTHOG_HOST = "https://us.i.posthog.com";

export type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

export function shouldCaptureServer(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.VERCEL_ENV === "production";
}

export interface ServerCapture {
  event: string;
  distinctId: string;
  properties?: Record<string, unknown>;
}

export function capturePayload(c: ServerCapture): {
  api_key: string;
  event: string;
  distinct_id: string;
  properties: Record<string, unknown>;
} {
  return {
    api_key: POSTHOG_KEY,
    event: c.event,
    distinct_id: c.distinctId,
    properties: { source: "server", ...(c.properties ?? {}) },
  };
}

export function identifyPayload(
  distinctId: string,
  set: Record<string, unknown>,
  setOnce?: Record<string, unknown>,
): {
  api_key: string;
  event: "$identify";
  distinct_id: string;
  properties: { $set: Record<string, unknown>; $set_once?: Record<string, unknown> };
} {
  return {
    api_key: POSTHOG_KEY,
    event: "$identify",
    distinct_id: distinctId,
    properties: {
      $set: set,
      ...(setOnce && Object.keys(setOnce).length ? { $set_once: setOnce } : {}),
    },
  };
}

export function exceptionPayload(
  distinctId: string,
  err: unknown,
  extra?: Record<string, unknown>,
): ReturnType<typeof capturePayload> {
  const e = err instanceof Error ? err : new Error(String(err));
  return capturePayload({
    event: "$exception",
    distinctId,
    properties: {
      $exception_list: [
        {
          type: e.name || "Error",
          value: String(e.message ?? e).slice(0, 500),
          mechanism: { handled: true, type: "generic" },
        },
      ],
      ...(extra ?? {}),
    },
  });
}

/** Best-effort capture. Never throws. */
export async function captureServerEvent(
  c: ServerCapture,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  if (!shouldCaptureServer(env)) return;
  try {
    await fetchImpl(`${POSTHOG_HOST}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(capturePayload(c)),
    });
  } catch {
    /* analytics must never fail the product path */
  }
}

/** Best-effort $identify. Never throws. */
export async function identifyServerPerson(
  distinctId: string,
  set: Record<string, unknown>,
  setOnce: Record<string, unknown> | undefined,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  if (!shouldCaptureServer(env)) return;
  try {
    await fetchImpl(`${POSTHOG_HOST}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(identifyPayload(distinctId, set, setOnce)),
    });
  } catch {
    /* hop / chat must still succeed */
  }
}

/** Best-effort $exception. Never throws. */
export async function captureServerException(
  distinctId: string,
  err: unknown,
  extra?: Record<string, unknown>,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  if (!shouldCaptureServer(env)) return;
  try {
    await fetchImpl(`${POSTHOG_HOST}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(exceptionPayload(distinctId, err, extra)),
    });
  } catch {
    /* */
  }
}
