import { createHmac } from "node:crypto";
import { authSecret, type Env } from "../auth/env.js";

/** Stable pseudonym for a user id (audit `target`, anonymisation, PostHog
 *  distinct id). HMAC keyed on the auth secret so the public cannot
 *  rainbow-table user ids. Fails closed: with no secret there is no hash and
 *  callers record `null`, never the raw id. */
export function hashUserId(userId: string, env: Env = process.env): string {
  const secret = authSecret(env);
  if (!secret) return "";
  return createHmac("sha256", secret).update(`futuros-user:${userId}`).digest("hex").slice(0, 32);
}
