// POST /api/consensus no longer accepts anonymous writes (consensus answers moved
// to signed-in /api/civic): 410 pointing there. Lives here, next to the
// consensus server code, not next to api/consensus.ts.
import { expect, test } from "bun:test";
import { POST } from "../../api/consensus.js";

test("POST answers 410 consensus_writes_moved and names /api/civic", async () => {
  const res = await POST();
  expect(res.status).toBe(410);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  const body = (await res.json()) as { error: string; use: string };
  expect(body.error).toBe("consensus_writes_moved");
  expect(body.use).toBe("/api/civic");
});
