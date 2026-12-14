// Server-side PostHog identify for the outreach hop.
//
// docs.futuros.xyz has no product SPA. The hop still runs on futuros.xyz, so we
// $identify here (before the 302) and the person exists even when the visitor
// lands on docs. The client later re-identifies from the first-party cookie
// with identify_reason=client_session.
//
// Distinct id is ALWAYS the opaque token. Roster name / institution / email
// are person properties only.

import {
  captureServerEvent,
  identifyServerPerson,
  shouldCaptureServer,
  type FetchLike,
} from "../analytics/posthog.js";
import { rosterForToken, rosterPersonProperties } from "./roster.js";

export function shouldIdentifyOutreach(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return shouldCaptureServer(env);
}

export function outreachIdentifyPayload(
  token: string,
  env: Record<string, string | undefined> = process.env,
): {
  api_key: string;
  event: string;
  distinct_id: string;
  properties: { $set: Record<string, unknown>; $set_once: Record<string, unknown> };
} {
  const roster = rosterForToken(token, env);
  const set = rosterPersonProperties(token, roster);
  return {
    api_key: "phc_YOUR_POSTHOG_PROJECT_KEY",
    event: "$identify",
    distinct_id: token,
    properties: {
      $set: set,
      $set_once: {
        outreach_token: token,
        first_identify_reason: "hop_mint",
        has_client_session: false,
      },
    },
  };
}

export function hopRedirectProperties(
  token: string,
  destination: string,
  env: Record<string, string | undefined> = process.env,
): Record<string, unknown> {
  const roster = rosterForToken(token, env);
  let host = "";
  let path = "";
  try {
    const u = new URL(destination);
    host = u.hostname;
    path = u.pathname;
  } catch {
    /* keep empty */
  }
  return {
    outreach_token: token,
    destination_host: host,
    destination_path: path,
    ...(roster?.campaign ? { campaign: roster.campaign } : {}),
    ...(roster?.institution ? { institution: roster.institution } : {}),
  };
}

/** Best-effort identify + hop_redirect. Never throws. */
export async function identifyOutreachHop(
  token: string,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch,
  destination?: string,
): Promise<void> {
  const payload = outreachIdentifyPayload(token, env);
  await Promise.all([
    identifyServerPerson(token, payload.properties.$set, payload.properties.$set_once, env, fetchImpl),
    destination
      ? captureServerEvent(
          {
            event: "hop_redirect",
            distinctId: token,
            properties: hopRedirectProperties(token, destination, env),
          },
          env,
          fetchImpl,
        )
      : Promise.resolve(),
  ]);
}

export async function identifyOutreachHopTimed(
  token: string,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 1500,
  destination?: string,
): Promise<void> {
  const work = identifyOutreachHop(token, env, fetchImpl, destination);
  await Promise.race([
    work,
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
