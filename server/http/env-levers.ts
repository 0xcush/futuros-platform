/**
 * Production env levers — the 22 flags (incl. the gate and the accounts levers)
 * that must fail CLOSED when unset. Empty `.env` remains correct: every lever
 * below defaults to shut.
 *
 * Listed on /confianza so operators and journalists can audit the posture.
 */

import { readRedisRestEnv } from "./redis-env.js";
import { authEmailConfigured } from "../auth/env.js";

export interface EnvLever {
  id: string;
  env: string[];
  /** What opens when the lever is set. */
  opens: string;
  /** Public probe hint. */
  probe: string;
}

/** Canonical list — keep in sync with state/PROD_ENV_CHECKLIST.md. */
export const ENV_LEVERS: readonly EnvLever[] = [
  { id: "trust_salt", env: ["TRUST_ID_SALT"], opens: "pseudonymous contributor ids", probe: "receipt.salt_version ≠ default" },
  { id: "trust_salt_prev", env: ["TRUST_ID_SALT_PREVIOUS"], opens: "revoke pre-rotation pledges", probe: "revoke old test pledge" },
  { id: "trust_hmac", env: ["TRUST_RECEIPT_HMAC_KEY"], opens: "v2 signed receipts", probe: "receipt.version === 2" },
  {
    id: "upstash",
    env: ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
    opens: "ledger + shared rate limits (either KV_* or UPSTASH_* pair)",
    probe: "GET /api/contribute configured:true",
  },
  { id: "cron", env: ["CRON_SECRET"], opens: "alerts digest cron", probe: "scheduled webhook delivery" },
  { id: "alerts_webhooks", env: ["ALERTS_WEBHOOKS"], opens: "digest fan-out", probe: "dispatched > 0" },
  { id: "mailgun", env: ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAILGUN_FROM"], opens: "alert + intake email", probe: "GET /api/alerts-subscribe configured:true" },
  { id: "voyage", env: ["VOYAGE_API_KEY"], opens: "semantic search + rerank", probe: "search_corpus semantic path" },
  { id: "exa", env: ["EXA_API_KEY"], opens: "chat web fallback + news ingest", probe: "refresh-meta doc:exa" },
  { id: "sovereign", env: ["SOVEREIGN_INFERENCE_URL", "SOVEREIGN_INFERENCE_KEY"], opens: "sovereign inference path", probe: "GET /api/chat provider.sovereign" },
  { id: "llm", env: ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY"], opens: "managed LLM (when CHAT_ENABLED)", probe: "GET /api/chat ok when enabled" },
  { id: "perplexity", env: ["PERPLEXITY_API_KEY"], opens: "Sonar research tool", probe: "tool available only when set" },
  { id: "chat_flag", env: ["CHAT_ENABLED"], opens: "public /api/chat (also needs key + Upstash rate-limit)", probe: "POST /api/chat → 403 when unset" },
  { id: "mcp_flag", env: ["MCP_ENABLED"], opens: "public /api/mcp (also needs Upstash rate-limit)", probe: "POST /api/mcp → 403 when unset" },
  {
    id: "access_gate",
    env: ["ACCESS_ENABLED", "ACCESS_KEY_PEPPER", "STRIPE_SECRET_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
    opens: "paid API keys for MCP + programmatic chat (/acceso)",
    probe: "GET /api/access-checkout configured:true; MCP without Bearer → 401",
  },
  { id: "scrape_write", env: ["SCRAPE_WRITE_ENABLED"], opens: "scrape write path (observe-only otherwise)", probe: "writes rejected unless true" },
  { id: "auth_db", env: ["DATABASE_URL"], opens: "accounts: Neon Postgres (users, sessions, history)", probe: "GET /api/auth/ok → 200 (503 auth_not_configured when unset)" },
  { id: "auth_secret", env: ["BETTER_AUTH_SECRET"], opens: "accounts: session + token signing (≥32 chars)", probe: "GET /api/auth/ok → 200 (503 when unset)" },
  { id: "auth_email", env: ["AGENTMAIL_API_KEY", "RESEND_API_KEY"], opens: "accounts: OTP + magic-link email (AgentMail, or Resend as the alternative; either key)", probe: "POST /api/auth/email-otp/send-verification-otp delivers mail" },
  { id: "google_oauth", env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], opens: "accounts: Continue with Google (production only)", probe: "GET /api/auth/sign-in/social?provider=google → 302 to accounts.google.com" },
  {
    id: "auth_internal",
    env: ["AUTH_INTERNAL_SECRET"],
    opens: "machine credentials at the wall: account API keys on /api/v1, /api/mcp, /api/chat and embed tokens on /embed/* (middleware to /api/machine-verify)",
    probe: "GET /api/v1/index.json with Authorization: Bearer ft_live_… → 200; without → 401; POST /api/machine-verify without the secret → 401",
  },
  {
    id: "embed_tokens",
    env: ["EMBED_TOKEN_PEPPER"],
    opens: "embed tokens for /embed/* iframes (/cuenta/embeds)",
    probe: "GET /embed/stat?et=… → 200; without et → 401; POST /api/embed-tokens → 503 when unset",
  },
  {
    // The /investigacion gate (Futuros Institute landing). Fails closed: on Vercel
    // any of the four unset → unlock and content answer 503 (server/investigacion/env.ts).
    id: "investigacion",
    env: ["INVESTIGACION_PASSWORD", "INVESTIGACION_SESSION_SECRET", "INVESTIGACION_ADMIN_SECRET", "INVESTIGACION_NOTIFY_EMAIL"],
    opens: "password-gated /investigacion landing: unlock cookie, program content, join form + team notify, Bearer applicant list",
    probe: "GET /api/investigacion/access available:true; GET /api/investigacion/content without cookie → 401",
  },
] as const;

/** Client-safe summary: never includes secret values. */
export function leverStatus(env: NodeJS.ProcessEnv = process.env): Array<EnvLever & { set: boolean }> {
  return ENV_LEVERS.map((l) => ({
    ...l,
    // upstash accepts either the Vercel-KV pair or the native Upstash pair
    // (same resolver as the rate limiter / trust ledger / consensus store).
    // auth_email is either provider (AgentMail or Resend), not both.
    set:
      l.id === "upstash"
        ? readRedisRestEnv(env) !== null
        : l.id === "auth_email"
          ? authEmailConfigured(env)
          : l.env.every((k) => Boolean(env[k]?.trim())),
  }));
}

/** Chat opens only when the explicit flag is true AND a provider key exists. */
export function chatEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CHAT_ENABLED === "true";
}

export function mcpEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.MCP_ENABLED === "true";
}

export function scrapeWriteEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.SCRAPE_WRITE_ENABLED === "true";
}

/** Machine credentials (API keys + embed tokens) verify only when the auth stack
 *  exists AND the middleware-to-function secret is set; otherwise every machine
 *  request is refused 503 (never passed). */
export function machineAccessEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const secret = env.AUTH_INTERNAL_SECRET?.trim();
  return !!secret && secret.length >= 16 && !!env.DATABASE_URL?.trim() && !!env.BETTER_AUTH_SECRET?.trim();
}

/** Embed tokens additionally need the hashing pepper. */
export function embedTokensEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return machineAccessEnabled(env) && !!env.EMBED_TOKEN_PEPPER?.trim();
}
