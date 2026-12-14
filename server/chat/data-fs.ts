// Filesystem DataSource for the Vite dev middleware only. Kept out of data.ts
// so the Edge function's import graph never references node builtins. Imported
// exclusively by server/chat/dev-middleware.ts.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type DataSource, lruCache, safeRelPath } from "./data.js";

export class FsDataSource implements DataSource {
  private cache = lruCache();
  constructor(private dataDir: string) {}

  async readJson<T>(relPath: string): Promise<T | null> {
    const safe = safeRelPath(relPath);
    if (!safe) return null;
    const hit = this.cache.get(safe);
    if (hit !== undefined) return hit as T;
    try {
      const raw = await readFile(join(this.dataDir, safe), "utf8");
      const json = JSON.parse(raw) as T;
      this.cache.set(safe, json);
      return json;
    } catch {
      return null;
    }
  }
}
