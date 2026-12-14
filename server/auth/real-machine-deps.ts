// Production wiring for the keys / embed-token / machine-verify handlers. The
// only module that turns DATABASE_URL + the auth instance into stores; handlers
// and their tests never see it. Everything heavy is behind a dynamic import, so
// importing an api/*.ts wrapper stays cheap and an unconfigured deployment can
// answer 503 before anything is constructed.

import type { Db } from "../db/client.js";
import { realAccountHttpDeps } from "./account-http.js";
import { drizzleApiKeyStore, betterAuthKeyMinter, betterAuthVerifier, drizzleEmbedTokenRepo } from "./machine-db.js";
import type { Env } from "./env.js";
import type { EmbedTokensDeps } from "./embed-tokens-handler.js";
import type { KeysDeps } from "./keys-handler.js";
import type { MachineVerifyDeps } from "./machine-verify-handler.js";

async function db(env: Env): Promise<Db> {
  return (await import("../db/client.js")).getDb(env);
}

async function authApi(env: Env) {
  return (await import("./auth.js")).getAuth(env).api as unknown as {
    createApiKey: (a: unknown) => Promise<unknown>;
    verifyApiKey: (a: unknown) => Promise<unknown>;
  };
}

export async function realKeysDeps(env: Env = process.env): Promise<KeysDeps> {
  const d = await db(env);
  return {
    ...realAccountHttpDeps(env),
    store: drizzleApiKeyStore(d),
    minter: betterAuthKeyMinter(d, () => authApi(env)),
  };
}

export async function realEmbedTokensDeps(env: Env = process.env): Promise<EmbedTokensDeps> {
  return { ...realAccountHttpDeps(env), repo: drizzleEmbedTokenRepo(await db(env)) };
}

export async function realMachineVerifyDeps(env: Env = process.env): Promise<MachineVerifyDeps> {
  const d = await db(env);
  return {
    env,
    verifier: betterAuthVerifier(() => authApi(env)),
    keys: drizzleApiKeyStore(d),
    embeds: drizzleEmbedTokenRepo(d),
    now: () => new Date(),
  };
}

/** Verifier + owner lookup for the in-function key gate (api/mcp, api/chat). */
export async function realKeyAuth(env: Env = process.env): Promise<import("./key-gate.js").KeyAuth> {
  return { verifier: betterAuthVerifier(() => authApi(env)), store: drizzleApiKeyStore(await db(env)) };
}
