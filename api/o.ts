// Vercel function: first-party outreach hop.
//   GET /o/{token}  (rewritten to /api/o?token=…) → 302 allowlisted destination
//   Unknown / disallowed token → 404 (same body; never enumerates the map)
//
// No mint/create endpoint. Mapping is OUTREACH_REDIRECTS only (JSON object).
// Sets a first-party `futuros_o` cookie and $identifies the token in PostHog
// before the redirect so a docs.futuros.xyz landing still creates the person.
// Roster (name, institution) lives in OUTREACH_ROSTER (Data, not this file).

import {
  lookupOutreachDestination,
  outreachSetCookie,
  resolveHopLanding,
  tokenFromRequestUrl,
} from "../server/outreach/redirects.js";
import { identifyOutreachHopTimed, shouldIdentifyOutreach } from "../server/outreach/identify.js";
import { clientIp } from "../server/http/client-ip.js";
import { rateLimit } from "../server/http/rate-limit.js";

export const config = { maxDuration: 10 };

const NOT_FOUND_BODY = "Not found";

// Analytics budget for the identify leg ONLY.
//
// Every hop fires two outbound PostHog writes against a NAMED person, and the
// token that authorizes them travels in a mailed URL — so anyone who obtains one
// leaked /o/{token} link holds a free lever to (a) burn the capture quota for the
// whole project and (b) bury that individual's real activity under thousands of
// synthetic $identify / hop_redirect rows, which is the outreach data we make
// decisions on. Two buckets, because the two abuses have different shapes: many
// tokens driven from one host (someone walking a leaked list) and one token
// driven from everywhere (a link reposted in public).
//
// Both caps sit far above honest traffic — a recipient opening the mail on phone,
// laptop and tablet, plus a mail-security scanner pre-fetching the URL, is a
// handful of hits. Exceeding them sheds the ANALYTICS WRITE and nothing else.
const IDENTIFY_LIMIT_PER_IP = { max: 20, windowMs: 60_000 };
const IDENTIFY_LIMIT_PER_TOKEN = { max: 10, windowMs: 600_000 };

// The limiter may reach a Redis REST store, and it is awaited before the 302 is
// written. Give it a hard budget so a slow store degrades into a dropped
// analytics row rather than a human staring at a spinner: navigation is the
// thing this endpoint exists to do, and a missing identify costs one row we
// already hold from an earlier hop.
const IDENTIFY_LIMIT_BUDGET_MS = 300;

/** Whether this hop is allowed to spend an analytics write. Never throws, and a
 *  false answer must only skip the identify — never the redirect. */
async function identifyAllowed(
  req: Request,
  token: string,
  env: Record<string, string | undefined>,
): Promise<boolean> {
  const decide = async (): Promise<boolean> => {
    // Charged in two calls, not one batch: an IP already over its cap must not
    // also spend the recipient's token budget on its way to being refused.
    const ip = clientIp(req, env);
    const byIp = await rateLimit(`outreach-identify-ip:${ip}`, IDENTIFY_LIMIT_PER_IP);
    if (byIp.limited) return false;
    const byToken = await rateLimit(`outreach-identify-token:${token}`, IDENTIFY_LIMIT_PER_TOKEN);
    return !byToken.limited;
  };
  return Promise.race([
    decide().catch(() => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), IDENTIFY_LIMIT_BUDGET_MS)),
  ]);
}

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

function notFound(): Response {
  return new Response(NOT_FOUND_BODY, {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function handleOutreachGet(
  req: Request,
  env: Record<string, string | undefined> = process.env,
  fetchImpl?: FetchLike,
): Promise<Response> {
  const url = new URL(req.url);
  const token = tokenFromRequestUrl(url);
  const dest = lookupOutreachDestination(token, env);
  if (!dest) return notFound();

  // Resolve the real landing first so hop_redirect records where the visitor
  // actually goes (destination_host/path), not the raw stored destination.
  const location = resolveHopLanding(dest, token);

  // Rate limiting gates the analytics write and NOTHING else. The 302 below is
  // unconditional: a legitimate recipient opening the link on three devices, or
  // a mail-security scanner pre-fetching it before delivery, must still land on
  // the destination. Shedding navigation to protect an analytics budget would
  // break the outreach it is there to measure.
  if (shouldIdentifyOutreach(env) && (await identifyAllowed(req, token, env))) {
    await identifyOutreachHopTimed(token, env, fetchImpl ?? fetch, 1500, location);
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Set-Cookie": outreachSetCookie(token),
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(req: Request): Promise<Response> {
  return handleOutreachGet(req);
}
