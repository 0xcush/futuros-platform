import { expect, test } from "bun:test";
import { buildEvidencePacket, figureFirstPacket } from "./packet.js";

test("every id in the map gets a packet entry, verbatim", () => {
  const { packet, empty } = buildEvidencePacket(
    new Map([
      ["q1", { evidence: "wb-gdp: 3.1% (2024)" }],
      ["q2", { evidence: "cepal-pov: 27.3% (2023)" }],
    ]),
  );
  expect(Object.keys(packet)).toHaveLength(2);
  expect(packet.q1).toBe("wb-gdp: 3.1% (2024)");
  expect(packet.q2).toBe("cepal-pov: 27.3% (2023)");
  expect(empty).toEqual([]);
});

test("empty-evidence ids are reported in `empty` AND still present as \"\" keys (ruling F2)", () => {
  const { packet, empty } = buildEvidencePacket(
    new Map([
      ["q1", { evidence: "" }],
      ["q2", { evidence: "some evidence" }],
      ["q3", { evidence: "" }],
    ]),
  );
  // A missing entry would silently turn arm D into arm C — the id must be
  // present even when its evidence is empty.
  expect("q1" in packet).toBe(true);
  expect("q3" in packet).toBe(true);
  expect(packet.q1).toBe("");
  expect(packet.q3).toBe("");
  expect(empty).toEqual(["q1", "q3"]);
});

test("packet key order is sorted regardless of map insertion order, so the JSON hashes stably", () => {
  const { packet } = buildEvidencePacket(
    new Map([
      ["q9", { evidence: "z" }],
      ["q1", { evidence: "a" }],
      ["q5", { evidence: "m" }],
    ]),
  );
  expect(Object.keys(packet)).toEqual(["q1", "q5", "q9"]);
  expect(JSON.stringify(packet)).toBe(
    JSON.stringify({ q1: "a", q5: "m", q9: "z" }),
  );
});

test("figureFirstPacket keeps figure lines and caps length", () => {
  expect(figureFirstPacket("")).toBe("");
  const long = `${"prose without digits\n".repeat(400)}GDP was 3.1% in 2024\n`;
  const out = figureFirstPacket(long, 80);
  expect(out).toContain("3.1%");
  expect(out.length).toBeLessThanOrEqual(80);
});
