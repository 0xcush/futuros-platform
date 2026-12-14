import { authenticate, json, readWorkspaceBody, requireWrite, type WorkspaceDeps } from "./deps.js";
import { validatePreferenceEntries } from "./preferences.js";

export async function handlePreferencesGet(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await authenticate(req, deps);
  if ("response" in a) return a.response;
  return json({ ok: true, preferences: await deps.store.getPreferences(a.user.id) });
}

/** POST { entries: [{ key, value }], if_absent?: boolean }. `if_absent` is the
 *  one-time local-state migration: existing server keys win, so a fresh
 *  device's local state never overwrites what the account already holds. */
export async function handlePreferencesPost(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await requireWrite(req, deps, "ws-prefs");
  if ("response" in a) return a.response;
  const body = await readWorkspaceBody(req, 64_000);
  if (body instanceof Response) return body;
  const { accepted, rejected } = validatePreferenceEntries(body.entries);
  if (accepted.length) await deps.store.setPreferences(a.user.id, accepted, deps.now(), { ifAbsent: body.if_absent === true });
  return json({ ok: true, accepted: accepted.map((e) => e.key), rejected });
}
