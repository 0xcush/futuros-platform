/**
 * Minimal unit checks for Wayback helpers (no network).
 */
import { test, expect } from "bun:test";
import { resolveWaybackUrl } from "./wayback";

test("wayback skips when FUTUROS_WAYBACK is off", async () => {
  delete process.env.FUTUROS_WAYBACK;
  const r = await resolveWaybackUrl("https://example.com/data.csv");
  expect(r.status).toBe("skip");
  expect(r.archive_url).toBeNull();
});

test("wayback recognizes an already-archived URL", async () => {
  process.env.FUTUROS_WAYBACK = "1";
  const archived =
    "https://web.archive.org/web/20260101000000/https://example.com/x.csv";
  const r = await resolveWaybackUrl(archived);
  expect(r.status).toBe("hit");
  expect(r.archive_url).toBe(archived);
  delete process.env.FUTUROS_WAYBACK;
});

test("wayback skips non-http urls", async () => {
  process.env.FUTUROS_WAYBACK = "1";
  const r = await resolveWaybackUrl("ftp://example.com/x");
  expect(r.status).toBe("skip");
  delete process.env.FUTUROS_WAYBACK;
});
