// The embed-token logic is covered in server/auth/embed-tokens-handler.test.ts and
// the wall tests; this pins the one shape the public API of the endpoint promises.
import { expect, test } from "bun:test";
import { publicToken } from "../server/auth/embed-tokens-handler.js";
import { hashEmbedToken, mintEmbedToken } from "../server/auth/embed-tokens.js";

test("a listed token never carries its hash or any secret material", () => {
  const plaintext = mintEmbedToken();
  const hash = hashEmbedToken(plaintext, { EMBED_TOKEN_PEPPER: "pepper-pepper-pepper-pepper-0001" });
  const out = publicToken({
    id: "00000000-0000-4000-8000-000000000001",
    ownerUserId: "u_1",
    organizationId: null,
    tokenHash: hash,
    label: "Diario",
    scope: ["/embed/stat"],
    expiresAt: new Date(Date.UTC(2027, 0, 1)),
    revokedAt: null,
    createdAt: new Date(Date.UTC(2026, 9, 14)),
  });
  expect(Object.keys(out).sort()).toEqual(["created_at", "expires_at", "id", "label", "revoked_at", "scope"]);
  expect(JSON.stringify(out)).not.toContain(hash);
  expect(JSON.stringify(out)).not.toContain(plaintext);
});
