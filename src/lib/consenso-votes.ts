// Pure helpers for /consenso now that answers live in civic_action.

export function isVector(v: unknown, expectedLen: number): v is string {
  return typeof v === "string" && v.length === expectedLen && /^[adp]+$/.test(v);
}

/** Stored answers win; a shared ?v= link only seeds an account with no answers. */
export function resolveInitialVotes(fromUrl: string | null, mine: string | null, expectedLen: number): string | null {
  if (isVector(mine, expectedLen)) return mine;
  if (isVector(fromUrl, expectedLen)) return fromUrl;
  return null;
}

/** Frozen anonymous baseline (GET /api/consensus) + identified vectors (GET /api/civic). */
export function mergeVectors(baseline: string[], identified: string[], expectedLen: number): string[] {
  return [...baseline, ...identified].filter((v) => isVector(v, expectedLen));
}
