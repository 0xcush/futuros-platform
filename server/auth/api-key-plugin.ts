// @better-auth/api-key configured for Futuros. The single registration point:
// auth.ts calls this and nothing else configures apiKey (no inline
// configuration remains). Keys keep the public shape ft_live_<48 hex> (server/access/keys.ts
// owns generator and shape regex), stored hashed by the plugin; `start` keeps
// the first 12 characters for display ("ft_live_ab12").
//
// The plugin's rate limiter is OFF on purpose. It only runs when a key is
// verified, and the wall caches positive verdicts for 60 s, so it would count
// cache misses, not requests. The 600/min ceiling is charged at the wall on
// every machine request instead (machine-credentials.ts, API_KEY_MAX_PER_MINUTE).

import { apiKey } from "@better-auth/api-key";
import { mintPlaintextKey } from "../access/keys.js";

export const API_KEY_MAX_DAYS = 365;

export const API_KEY_PLUGIN_OPTIONS = {
  defaultPrefix: "ft_live_",
  startingCharactersConfig: { shouldStore: true, charactersLength: 12 },
  requireName: true,
  // The plugin defaults to 32; api/keys accepts 60 (parseCreateKeyBody), so match it.
  maximumNameLength: 60,
  enableMetadata: false,
  keyExpiration: { defaultExpiresIn: null, disableCustomExpiresTime: false, minExpiresIn: 1, maxExpiresIn: API_KEY_MAX_DAYS },
  rateLimit: { enabled: false },
} as const;

export function futurosApiKeyPlugin() {
  return apiKey({ ...API_KEY_PLUGIN_OPTIONS, customKeyGenerator: () => mintPlaintextKey() });
}
