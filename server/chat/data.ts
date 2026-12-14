// Data access for the chat tools. The corpus is the same static JSON the SPA
// ships under public/data/ — the chat must never answer from anywhere else.
//
// FetchDataSource (here) reads from the deployment origin — the right source
// for the serverless function, since Vercel functions don't bundle public/.
// The filesystem source (data-fs.ts, node builtins) is used only by the Vite
// dev middleware; keeping it in a separate module keeps this one portable.

import { internalFetchHeaders } from "../scrape/internal.js";
import { authInternalHeaders } from "../auth/internal-secret.js";

export interface DataSource {
  /** Read a JSON file relative to public/data/. Returns null on 404/missing. */
  readJson<T>(relPath: string): Promise<T | null>;
}

const MAX_CACHE_ENTRIES = 200;

export function lruCache() {
  const cache = new Map<string, unknown>();
  return {
    get(key: string): unknown {
      if (!cache.has(key)) return undefined;
      const v = cache.get(key);
      cache.delete(key);
      cache.set(key, v);
      return v;
    },
    set(key: string, value: unknown) {
      cache.set(key, value);
      if (cache.size > MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
    },
  };
}

/** Reject path traversal; tools only ever build paths from validated slugs,
 *  this is defense in depth. */
export function safeRelPath(relPath: string): string | null {
  if (relPath.includes("..") || relPath.startsWith("/") || relPath.includes("\\")) return null;
  return relPath;
}

export class FetchDataSource implements DataSource {
  private cache = lruCache();
  constructor(private origin: string) {}

  async readJson<T>(relPath: string): Promise<T | null> {
    const safe = safeRelPath(relPath);
    if (!safe) return null;
    const hit = this.cache.get(safe);
    if (hit !== undefined) return hit as T;
    try {
      // Tagged as own-traffic so the scrape-observation middleware doesn't
      // count our grounding fetches as a harvest (server/scrape/internal.ts).
      const res = await fetch(`${this.origin}/data/${safe}`, {
        headers: { ...internalFetchHeaders(), ...authInternalHeaders() },
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403 || res.status === 302) {
          console.warn(`[chat] corpus fetch refused ${res.status} path=${safe}`);
        }
        return null;
      }
      const json = (await res.json()) as T;
      this.cache.set(safe, json);
      return json;
    } catch {
      return null;
    }
  }
}
