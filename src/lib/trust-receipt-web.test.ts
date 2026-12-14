// Parity: the browser receipt port (/como-funciona live lab) must produce the SAME
// digests as the server's makeReceipt(). If ledger.ts changes its canonical body,
// scoring or license gate, this fails and the public demo cannot quietly drift.

import { test, expect } from "bun:test";
import {
  makeReceipt,
  scoreContribution as serverScore,
  contributorId as serverContributorId,
  saltVersion as serverSaltVersion,
  stableStringify as serverStable,
  type ValidContribution,
} from "../../server/trust/ledger";
import {
  makeReceiptWeb,
  contributorId,
  saltVersion,
  stableStringify,
  verifyReceiptJson,
  PUBLIC_DEMO_SALT,
  type PledgeInput,
} from "./trust-receipt-web";

const PLEDGES: PledgeInput[] = [
  {
    email: "Data@INE.gov ",
    tier: "institution",
    dataset_title: "Encuesta de hogares 2025",
    dataset_description: "Microdatos agregados de la encuesta continua de hogares.",
    geographies: ["CRI", "MEX"],
    pillars: ["salud", "educacion"],
    license: "cc-by",
    privacy: "aggregates_only",
    indigenous_data: true,
  },
  {
    email: "ops@coop.example",
    tier: "private_sector",
    dataset_title: "Pagos móviles por municipio — 2024",
    dataset_description: "Conteos agregados de transacciones, sin datos personales.",
    geographies: [],
    pillars: [],
    license: "cite-only",
    privacy: "clean_room",
    indigenous_data: false,
  },
];

function asValid(p: PledgeInput): ValidContribution {
  return { ...p, contributor_name: "X", contributor_org: null, consent: true, lang: "es" } as ValidContribution;
}

const ISSUED = "2026-09-29T12:00:00.000Z";
const NONCE = "00000000-0000-4000-8000-000000000000";

test("stableStringify matches the server encoding", () => {
  const v = { b: [3, { z: 1, a: null }], a: "ñ—\"", c: true };
  expect(stableStringify(v)).toBe(serverStable(v));
});

test("contributor_id and salt_version match the server", async () => {
  for (const salt of [PUBLIC_DEMO_SALT, "a-secret-rotated-salt"]) {
    expect(await contributorId("  Someone@Example.org ", salt)).toBe(serverContributorId("  Someone@Example.org ", salt));
    expect(await saltVersion(salt)).toBe(serverSaltVersion(salt));
  }
});

test("v1 receipts are byte-identical to makeReceipt()", async () => {
  for (const p of PLEDGES) {
    const server = makeReceipt(asValid(p), serverScore(asValid(p)), ISSUED, NONCE, PUBLIC_DEMO_SALT);
    const web = await makeReceiptWeb(p, ISSUED, NONCE, PUBLIC_DEMO_SALT);
    expect(serverStable(web)).toBe(serverStable(server));
  }
});

test("v2 (issuer HMAC) receipts are byte-identical to makeReceipt()", async () => {
  const p = PLEDGES[0]!;
  const server = makeReceipt(asValid(p), serverScore(asValid(p)), ISSUED, NONCE, "s3cret-salt", "hmac-demo-key");
  const web = await makeReceiptWeb(p, ISSUED, NONCE, "s3cret-salt", "hmac-demo-key");
  expect(web.version).toBe(2);
  expect(serverStable(web)).toBe(serverStable(server));
});

test("verifyReceiptJson accepts a real server receipt and rejects a one-field tamper", async () => {
  const p = PLEDGES[1]!;
  const server = makeReceipt(asValid(p), serverScore(asValid(p)), ISSUED, NONCE, PUBLIC_DEMO_SALT, "k");
  const ok = await verifyReceiptJson(JSON.stringify(server, null, 2));
  expect(ok.ok).toBe(true);
  const bad = await verifyReceiptJson(JSON.stringify({ ...server, points: server.points + 1 }));
  expect(bad.ok).toBe(false);
  if (!bad.ok) expect(bad.reason).toBe("mismatch");
  expect((await verifyReceiptJson("{not json")).ok).toBe(false);
});
