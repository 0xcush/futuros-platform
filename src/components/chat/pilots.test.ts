// Tests for the proactive-pilots spec parser. Run with `bun test`.

import { test, expect } from "bun:test";
import { parsePilots } from "./ChatPilots";

test("parses a valid spec with lead + pilots", () => {
  const spec = parsePilots(
    '{"lead":"Para mover este indicador:","pilots":[{"slug":"ai-tutor-mex-eeduc","why":"ataca la brecha de lectura"}]}',
  );
  expect(spec).not.toBeNull();
  expect(spec!.lead).toBe("Para mover este indicador:");
  expect(spec!.pilots).toEqual([{ slug: "ai-tutor-mex-eeduc", why: "ataca la brecha de lectura" }]);
});

test("lead and why are optional", () => {
  const spec = parsePilots('{"pilots":[{"slug":"deforest-radar-bra"}]}');
  expect(spec).not.toBeNull();
  expect(spec!.lead).toBeUndefined();
  expect(spec!.pilots[0]).toEqual({ slug: "deforest-radar-bra", why: undefined });
});

test("caps at 3 pilots and dedupes slugs", () => {
  const spec = parsePilots(
    '{"pilots":[{"slug":"a-1"},{"slug":"a-1"},{"slug":"b-2"},{"slug":"c-3"},{"slug":"d-4"}]}',
  );
  expect(spec!.pilots.map((p) => p.slug)).toEqual(["a-1", "b-2", "c-3"]);
});

test("rejects malformed slugs and empty specs", () => {
  expect(parsePilots('{"pilots":[{"slug":"../etc/passwd"}]}')).toBeNull();
  expect(parsePilots('{"pilots":[{"slug":"Not A Slug"}]}')).toBeNull();
  expect(parsePilots('{"pilots":[]}')).toBeNull();
  expect(parsePilots('{"lead":"x"}')).toBeNull();
});

test("drops invalid entries but keeps valid ones", () => {
  const spec = parsePilots('{"pilots":[{"slug":"UPPER"},{"slug":"ok-pilot"},"junk",{"why":"no slug"}]}');
  expect(spec!.pilots.map((p) => p.slug)).toEqual(["ok-pilot"]);
});

test("blank why is treated as absent; text is trimmed", () => {
  const spec = parsePilots('{"lead":"  x  ","pilots":[{"slug":" ok-pilot ","why":"  "}]}');
  expect(spec!.lead).toBe("x");
  expect(spec!.pilots[0]).toEqual({ slug: "ok-pilot", why: undefined });
});

test("malformed JSON → null (never throws)", () => {
  expect(parsePilots("not json")).toBeNull();
  expect(parsePilots("")).toBeNull();
  expect(parsePilots('{"pilots":"ai-tutor"}')).toBeNull();
});
