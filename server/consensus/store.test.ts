// Tests for the (read-only) consensus store + the handler's degraded/unconfigured split.
// Pure unit tests — no network: the store's `exec` is stubbed with an in-memory
// hash, and the handler is driven through its injectable `ConsensusStore`.
// Run with `bun test`.

import { test, expect } from "bun:test";
import { readAll, validVotes, EXPECTED_LEN, type Exec } from "./store.js";
import * as store from "./store.js";
import { handleConsensus, type ConsensusStore } from "./handler.js";

const VEC = "a".repeat(EXPECTED_LEN); // a valid vote vector

/** In-memory Redis-hash stub covering the commands the store issues. */
function fakeExec(): { exec: Exec; hash: Map<string, string> } {
  const hash = new Map<string, string>();
  const exec: Exec = async (args) => {
    const [op, , field, value] = args as [string, string, string, string];
    switch (op) {
      case "HSET":
        hash.set(field, value);
        return 1;
      case "HVALS":
        return [...hash.values()];
      default:
        return null;
    }
  };
  return { exec, hash };
}

test("readAll filters invalid vectors and caps the result", async () => {
  const { exec, hash } = fakeExec();
  hash.set("a", VEC);
  hash.set("b", "not-a-valid-vector");
  hash.set("c", "d".repeat(EXPECTED_LEN));
  const out = await readAll(20000, exec);
  expect(out.sort()).toEqual([VEC, "d".repeat(EXPECTED_LEN)].sort());
  const capped = await readAll(1, exec);
  expect(capped.length).toBe(1);
});

test("validVotes rejects the obvious junk", () => {
  expect(validVotes(VEC)).toBe(true);
  expect(validVotes("xyz")).toBe(false);
});

test("the store exposes no write path (frozen anonymous baseline)", () => {
  expect(Object.keys(store).sort()).toEqual(["EXPECTED_LEN", "isConfigured", "readAll", "validVotes"]);
});

// ---- degraded !== unconfigured -------------------------------------------------

const okStore: ConsensusStore = {
  isConfigured: () => true,
  readAll: async () => [VEC, VEC, VEC],
};

test("unconfigured store → { configured:false }, no degraded flag", async () => {
  const res = await handleConsensus({ ...okStore, isConfigured: () => false });
  expect(res.configured).toBe(false);
  expect(res.degraded).toBeUndefined();
  expect(res.n).toBe(0);
});

test("configured + working store → { configured:true }, no degraded flag", async () => {
  const res = await handleConsensus(okStore);
  expect(res.configured).toBe(true);
  expect(res.degraded).toBeUndefined();
  expect(res.n).toBe(3);
});

test("configured but store throws → degraded (configured:true, degraded:true), NOT unconfigured", async () => {
  const res = await handleConsensus({
    ...okStore,
    readAll: async () => {
      throw new Error("upstash 503");
    },
  });
  expect(res.configured).toBe(true); // distinguishes from unconfigured
  expect(res.degraded).toBe(true);
  expect(res.n).toBe(0);
});
