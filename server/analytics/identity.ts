// Analytics identity forwarded from the browser on /api/chat.
//
// The client sends the current PostHog distinct_id (outreach token or hashed
// gate id) and session id. Both are opaque. Email-shaped values are dropped
// so a hostile client cannot mint a person keyed on PII.

export interface AnalyticsIdentity {
  distinctId?: string;
  sessionId?: string;
}

const SAFE_ID = /^[A-Za-z0-9._:-]{8,128}$/;

export function isSafeAnalyticsId(value: string): boolean {
  if (!SAFE_ID.test(value)) return false;
  if (value.includes("@")) return false;
  return true;
}

export function parseAnalyticsIdentity(
  getHeader: (name: string) => string | undefined,
): AnalyticsIdentity {
  const distinct = (getHeader("x-futuros-distinct-id") ?? "").trim();
  const session = (getHeader("x-futuros-session-id") ?? "").trim();
  return {
    ...(isSafeAnalyticsId(distinct) ? { distinctId: distinct } : {}),
    ...(isSafeAnalyticsId(session) ? { sessionId: session } : {}),
  };
}

export function headerFromNode(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
  const raw = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}
