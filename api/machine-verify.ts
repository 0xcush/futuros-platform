// Vercel function: POST /api/machine-verify — internal verifier behind the
// middleware's machine-credential check. Refuses anything without
// AUTH_INTERNAL_SECRET (see server/auth/machine-verify-handler.ts).
import { json } from "../server/http/json.js";
import { handleMachineVerify } from "../server/auth/machine-verify-handler.js";
import { realMachineVerifyDeps } from "../server/auth/real-machine-deps.js";
import { isAuthInternalRequest } from "../server/auth/internal-secret.js";

export const config = { maxDuration: 10 };

export async function POST(req: Request): Promise<Response> {
  // Refuse before touching the database or the auth instance.
  if (!isAuthInternalRequest(req.headers, process.env)) return json({ error: "auth_required" }, 401);
  try {
    return await handleMachineVerify(req, await realMachineVerifyDeps());
  } catch (e) {
    console.error("[auth] machine-verify error", e instanceof Error ? e.message : String(e));
    return json({ ok: false, reason: "unavailable" });
  }
}
