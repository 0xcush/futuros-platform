import { afterEach, beforeEach, expect, test } from "bun:test";
import { GET, POST } from "../../api/account-purge.js";

const prevSecret = process.env.CRON_SECRET;
const prevDb = process.env.DATABASE_URL;

beforeEach(() => {
  process.env.CRON_SECRET = "s3cret-for-test";
  delete process.env.DATABASE_URL; // an unconfigured deploy must still 401, not crash
  delete process.env.DATABASE_URL_UNPOOLED;
});
afterEach(() => {
  if (prevSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = prevSecret;
  if (prevDb !== undefined) process.env.DATABASE_URL = prevDb;
});

const req = (method: string, auth?: string) =>
  new Request("https://futuros.xyz/api/account-purge", { method, headers: auth ? { authorization: auth } : {} });

test("returns 401 without Authorization: Bearer $CRON_SECRET (GET and POST)", async () => {
  expect((await GET(req("GET"))).status).toBe(401);
  expect((await POST(req("POST"))).status).toBe(401);
  expect((await GET(req("GET", "Bearer wrong"))).status).toBe(401);
});

test("the right bearer passes the gate (503 here only because no database is configured)", async () => {
  const res = await GET(req("GET", "Bearer s3cret-for-test"));
  expect(res.status).not.toBe(401);
});

test("with CRON_SECRET unset nothing is authorised", async () => {
  delete process.env.CRON_SECRET;
  expect((await GET(req("GET", "Bearer "))).status).toBe(401);
});

test("vercel.json schedules the purge", async () => {
  const cfg = JSON.parse(await Bun.file(new URL("../../vercel.json", import.meta.url)).text()) as { crons: Array<{ path: string; schedule: string }> };
  expect(cfg.crons).toContainEqual({ path: "/api/account-purge", schedule: "20 4 * * *" });
});
