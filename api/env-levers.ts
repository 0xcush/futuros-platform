// GET /api/env-levers — public posture of the fail-closed production levers.
// Never returns secret values — only which levers are set (boolean) + metadata.

import { leverStatus } from "../server/http/env-levers.js";

export const config = { maxDuration: 10 };

export async function GET(): Promise<Response> {
  const levers = leverStatus().map(({ id, env, opens, probe, set }) => ({
    id,
    env,
    opens,
    probe,
    set,
  }));
  return new Response(
    JSON.stringify({
      ok: true,
      service: "env-levers",
      fail_closed: true,
      note: "Unset = shut. Empty .env is correct.",
      levers,
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}
