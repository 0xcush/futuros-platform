import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FondoLedgerFile } from "@/types/colombia";
import { canonical, entryHash, GENESIS, sha256Hex, shortHash, verifyChain } from "../chain";

/**
 * The verifier is the page's central claim (a public ledger only means
 * something if a silent edit is detectable), so it is tested against the real
 * fixture and against deliberate tampering — including the two ways a forger
 * would try to cover their tracks.
 */

const ROOT = new URL("../../../../..", import.meta.url).pathname;
const ledger = JSON.parse(
  readFileSync(join(ROOT, "public/data/colombia/fixtures/fondo-ledger.json"), "utf8"),
) as FondoLedgerFile;

const clone = () => JSON.parse(JSON.stringify(ledger.entries)) as FondoLedgerFile["entries"];

describe("canonical", () => {
  test("is key-order independent", () => {
    expect(canonical({ b: 1, a: 2 })).toBe(canonical({ a: 2, b: 1 }));
  });

  test("keeps array order, which is meaningful", () => {
    expect(canonical([1, 2])).not.toBe(canonical([2, 1]));
  });

  test("drops undefined values but keeps null", () => {
    expect(canonical({ a: undefined, b: null })).toBe('{"b":null}');
  });
});

describe("sha256Hex", () => {
  test("matches the known digest of the empty string", () => {
    expect(sha256Hex("")).resolves.toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });
});

describe("verifyChain over the shipped fixture", () => {
  test("the chain is intact and the head is the last entry's hash", async () => {
    const r = await verifyChain(ledger.entries);
    expect(r.ok).toBe(true);
    expect(r.checked).toBe(ledger.entries.length);
    expect(r.broken_index).toBeNull();
    expect(r.head).toBe(ledger.entries[ledger.entries.length - 1].hash);
  });

  test("the genesis entry starts from 64 zeros", () => {
    expect(ledger.entries[0].prev_hash).toBe(GENESIS);
  });

  test("this implementation agrees with the build script's rule, entry by entry", async () => {
    let prev = GENESIS;
    for (const e of ledger.entries) {
      expect(await entryHash(e as unknown as Record<string, unknown>, prev)).toBe(e.hash);
      prev = e.hash;
    }
  });
});

describe("tampering is detected", () => {
  test("changing an amount breaks the entry's own hash", async () => {
    const entries = clone();
    entries[12].amount_cop += 1_000_000;
    const r = await verifyChain(entries);
    expect(r.ok).toBe(false);
    expect(r.broken_index).toBe(12);
    expect(r.broken_id).toBe(entries[12].id);
    expect(r.broken_reason).toBe("hash");
  });

  test("changing a counterparty is caught just the same", async () => {
    const entries = clone();
    entries[3].counterparty = "Otro aportante";
    const r = await verifyChain(entries);
    expect(r.ok).toBe(false);
    expect(r.broken_index).toBe(3);
  });

  test("re-hashing the edited row still breaks the NEXT row's link", async () => {
    // The forger's obvious next move: recompute the tampered entry's own hash.
    const entries = clone();
    entries[5].amount_cop = 1;
    entries[5].hash = await entryHash(
      entries[5] as unknown as Record<string, unknown>,
      entries[5].prev_hash,
    );
    const r = await verifyChain(entries);
    expect(r.ok).toBe(false);
    expect(r.broken_index).toBe(6);
    expect(r.broken_reason).toBe("prev_hash");
  });

  test("deleting a row breaks the chain at the splice", async () => {
    const entries = clone();
    entries.splice(20, 1);
    const r = await verifyChain(entries);
    expect(r.ok).toBe(false);
    expect(r.broken_index).toBe(20);
    expect(r.broken_reason).toBe("prev_hash");
  });

  test("reordering two rows is detected", async () => {
    const entries = clone();
    [entries[8], entries[9]] = [entries[9], entries[8]];
    const r = await verifyChain(entries);
    expect(r.ok).toBe(false);
    expect(r.broken_index).toBe(8);
  });

  test("an empty ledger verifies with no head", async () => {
    const r = await verifyChain([]);
    expect(r.ok).toBe(true);
    expect(r.head).toBeNull();
  });
});

describe("shortHash", () => {
  test("keeps both ends so two hashes are comparable by eye", () => {
    expect(shortHash("a".repeat(64))).toBe("aaaaaaaa…aaaa");
    expect(shortHash("abc")).toBe("abc");
  });
});
