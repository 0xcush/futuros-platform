import { expect, test } from "bun:test";
import { preflight } from "./preflight.js";

test("preflight reports the freeze line locked to a 64-hex", async () => {
  const gates = await preflight();
  const freeze = gates.find((g) => g.id === "freeze-unlocked");
  expect(freeze?.ok).toBe(true);
  expect(gates.find((g) => g.id === "lock")?.ok).toBe(true);
  expect(gates.find((g) => g.id === "p6-slots")?.ok).toBe(true);
});
