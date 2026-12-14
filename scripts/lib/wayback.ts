/**
 * Wayback Machine helpers for the citation pipeline (captura-máxima Phase B).
 *
 * Soft-fail by design: archive.org rate-limits aggressively (429). Never block
 * an ingest on archival. Opt-in via `FUTUROS_WAYBACK=1`.
 *
 * Flow: availability API → existing snapshot URL, else SPN save → deep link.
 * Callers store the result as optional `archive_url` on CitationRec.
 */
const AVAIL = "https://archive.org/wayback/available";
const SAVE = "https://web.archive.org/save/";

export type WaybackResult = {
  archive_url: string | null;
  status: "hit" | "saved" | "skip" | "error";
  detail?: string;
};

function enabled(): boolean {
  return process.env.FUTUROS_WAYBACK === "1" || process.env.FUTUROS_WAYBACK === "true";
}

/** Look up or request a Wayback snapshot for `url`. Soft-fails on any error. */
export async function resolveWaybackUrl(
  url: string | undefined | null,
  opts: { timeoutMs?: number; saveIfMissing?: boolean } = {},
): Promise<WaybackResult> {
  if (!enabled()) return { archive_url: null, status: "skip", detail: "FUTUROS_WAYBACK off" };
  if (!url || !/^https?:\/\//i.test(url)) {
    return { archive_url: null, status: "skip", detail: "no http(s) url" };
  }
  // Already archived — keep the existing deep link.
  if (/web\.archive\.org\/web\//i.test(url)) {
    return { archive_url: url, status: "hit" };
  }

  const timeoutMs = opts.timeoutMs ?? 12_000;
  const saveIfMissing = opts.saveIfMissing !== false;

  try {
    const availRes = await fetch(`${AVAIL}?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "FuturosWayback/1.0 (+https://futuros.xyz)" },
    });
    if (availRes.ok) {
      const j = (await availRes.json()) as {
        archived_snapshots?: { closest?: { available?: boolean; url?: string } };
      };
      const closest = j.archived_snapshots?.closest;
      if (closest?.available && closest.url) {
        return { archive_url: closest.url, status: "hit" };
      }
    } else if (availRes.status === 429) {
      return { archive_url: null, status: "error", detail: "availability 429" };
    }
  } catch (e) {
    return { archive_url: null, status: "error", detail: `availability: ${(e as Error).message}` };
  }

  if (!saveIfMissing) {
    return { archive_url: null, status: "skip", detail: "no snapshot; save disabled" };
  }

  try {
    const saveRes = await fetch(`${SAVE}${url}`, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(Math.max(timeoutMs, 45_000)),
      headers: { "User-Agent": "FuturosWayback/1.0 (+https://futuros.xyz)" },
    });
    // SPN returns the snapshot URL in Content-Location or final redirect URL.
    const loc =
      saveRes.headers.get("content-location") ||
      saveRes.headers.get("location") ||
      saveRes.url;
    if (loc && /web\.archive\.org\/web\//i.test(loc)) {
      return { archive_url: loc, status: "saved" };
    }
    // Some responses only echo the original URL after save — construct a
    // "latest" deep link (IA resolves * to newest).
    if (saveRes.ok || saveRes.status === 200) {
      return {
        archive_url: `https://web.archive.org/web/${url}`,
        status: "saved",
        detail: "constructed latest link after SPN",
      };
    }
    return {
      archive_url: null,
      status: "error",
      detail: `save HTTP ${saveRes.status}`,
    };
  } catch (e) {
    return { archive_url: null, status: "error", detail: `save: ${(e as Error).message}` };
  }
}

/** Serialize Wayback lookups with a small delay to reduce 429s. */
export async function resolveWaybackBatch(
  urls: string[],
  opts: { delayMs?: number; limit?: number } = {},
): Promise<Map<string, WaybackResult>> {
  const out = new Map<string, WaybackResult>();
  if (!enabled()) return out;
  const delayMs = opts.delayMs ?? 800;
  const limit = opts.limit ?? 40;
  const uniq = [...new Set(urls.filter(Boolean))].slice(0, limit);
  for (const u of uniq) {
    out.set(u, await resolveWaybackUrl(u));
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
  }
  return out;
}
