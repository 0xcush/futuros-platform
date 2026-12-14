// Deployment fail-safe for contributor pseudonymization: on a real deployment
// (VERCEL set at request time) POST /api/contribute must REFUSE to issue receipts
// when TRUST_ID_SALT is unset — the committed public fallback salt would make every
// contributor_id an offline-dictionary-testable hash of the email. The gate lives at
// the request boundary (NOT in the pure ledger module) so the test suite stays
// deterministic during Vercel builds, where VERCEL=1 is set and prebuild runs tests.

import { test, expect, beforeEach, afterEach } from "bun:test";
import { POST } from "../../api/contribute.js";
import { saltVersion } from "./ledger.js";
import { resetDefaultLimiter } from "../http/rate-limit.js";

const ENV_KEYS = ["VERCEL", "TRUST_ID_SALT", "TRUST_RECEIPT_HMAC_KEY"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  delete process.env.VERCEL;
  delete process.env.TRUST_ID_SALT;
  delete process.env.TRUST_RECEIPT_HMAC_KEY;
  resetDefaultLimiter();
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k]!;
  }
  resetDefaultLimiter();
});

const GOOD = {
  contributor_name: "Instituto Nacional",
  email: "data@ine.gov",
  tier: "institution",
  dataset_title: "Encuesta continua",
  dataset_description: "a long enough description of the dataset",
  geographies: ["CRI"],
  pillars: ["salud"],
  license: "open",
  privacy: "open",
  consent: true,
  lang: "es",
};

const post = () =>
  POST(
    new Request("https://futuros.xyz/api/contribute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(GOOD),
    }),
  );

test("on VERCEL with no TRUST_ID_SALT → explicit 500, no receipt is issued", async () => {
  process.env.VERCEL = "1";
  const res = await post();
  expect(res.status).toBe(500);
  const body = (await res.json()) as { ok: boolean; error: string };
  expect(body.ok).toBe(false);
  expect(body.error).toContain("TRUST_ID_SALT");
});

test("on VERCEL with TRUST_ID_SALT set → receipt issued under THAT salt (never the public fallback)", async () => {
  process.env.VERCEL = "1";
  process.env.TRUST_ID_SALT = "prod-salt";
  const res = await post();
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: boolean; receipt: { salt_version: string } };
  expect(body.ok).toBe(true);
  expect(body.receipt.salt_version).toBe(saltVersion("prod-salt"));
  expect(body.receipt.salt_version).not.toBe(saltVersion()); // not the committed default
});

test("local dev (no VERCEL, no salt) keeps the out-of-the-box default-salt behavior", async () => {
  const res = await post();
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: boolean; receipt: { salt_version: string } };
  expect(body.ok).toBe(true);
  expect(body.receipt.salt_version).toBe(saltVersion()); // committed default — fine off-deployment
});
