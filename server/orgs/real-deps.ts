// Production wiring for the organization handlers (see handlers.ts).
import { realAccountHttpDeps } from "../auth/account-http.js";
import { createResendSender } from "../auth/email.js";
import type { Env } from "../auth/env.js";
import type { OrgsDeps } from "./handlers.js";
import { drizzleSavedShareStore } from "./saved-share-db.js";
import type { SavedShareDeps } from "./saved-share.js";
import { drizzleOrgStore } from "./store-drizzle.js";

export async function realOrgsDeps(env: Env = process.env): Promise<OrgsDeps> {
  const { getDb } = await import("../db/client.js");
  return { ...realAccountHttpDeps(env), store: drizzleOrgStore(getDb(env)), sendEmail: createResendSender(env) };
}

export async function realSavedShareDeps(env: Env = process.env): Promise<SavedShareDeps> {
  const { getDb } = await import("../db/client.js");
  return { ...realAccountHttpDeps(env), store: drizzleSavedShareStore(getDb(env)) };
}
