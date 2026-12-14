import { expect, test } from "bun:test";
import { CONSENSO_TARGET, displayNameFor, parseCivicEdit, parseCivicWrite, publicCivicRow, summaryFromTally, votesFromTally } from "./civic.js";
import type { CivicRow, CivicTallyRow } from "./types.js";

const ana = { id: "u1", name: "Ana Pérez" };
const anon = { id: "u2", name: null };

test("displayNameFor falls back to Participante and never leaks the email", () => {
  expect(displayNameFor(ana)).toBe("Ana Pérez");
  expect(displayNameFor(anon)).toBe("Participante");
  expect(displayNameFor({ id: "u3", name: "   " })).toBe("Participante");
});

test("proposal votes accept support/concern/oppose only", () => {
  expect(parseCivicWrite({ kind: "vote", target: "proposal:p1", payload: { value: "support" } }, ana)).toEqual({
    ok: true, kind: "vote", target: "proposal:p1", payload: { value: "support" },
  });
  expect(parseCivicWrite({ kind: "vote", target: "proposal:p1", payload: { value: "endorse" } }, ana).ok).toBe(false);
  expect(parseCivicWrite({ kind: "vote", target: "amendment:cv_1", payload: { value: "endorse" } }, ana).ok).toBe(true);
  expect(parseCivicWrite({ kind: "vote", target: "amendment:cv_1", payload: { value: "support" } }, ana).ok).toBe(false);
});

test("qvote is +1 on a pilot target; consensus is a 12-char a|d|p vector on the fixed target", () => {
  expect(parseCivicWrite({ kind: "qvote", target: "pilot:abc", payload: { value: 1 } }, ana).ok).toBe(true);
  expect(parseCivicWrite({ kind: "qvote", target: "proposal:abc", payload: { value: 1 } }, ana).ok).toBe(false);
  expect(parseCivicWrite({ kind: "consensus", target: CONSENSO_TARGET, payload: { votes: "aadpaadpaadp" } }, ana).ok).toBe(true);
  expect(parseCivicWrite({ kind: "consensus", target: CONSENSO_TARGET, payload: { votes: "aadp" } }, ana).ok).toBe(false);
  expect(parseCivicWrite({ kind: "consensus", target: "consenso:other", payload: { votes: "aadpaadpaadp" } }, ana).ok).toBe(false);
});

test("amendments and comments get a server-assigned display_name, 3–2000 chars, trimmed", () => {
  const r = parseCivicWrite({ kind: "amendment", target: "proposal:p1", payload: { text: "  Propongo X  ", display_name: "spoof" } }, ana);
  expect(r).toEqual({ ok: true, kind: "amendment", target: "proposal:p1", payload: { text: "Propongo X", display_name: "Ana Pérez" } });
  expect(parseCivicWrite({ kind: "comment", target: "proposal:p1", payload: { text: "ok" } }, ana).ok).toBe(false);
  expect(parseCivicWrite({ kind: "comment", target: "proposal:p1", payload: { text: "x".repeat(2001) } }, ana).ok).toBe(false);
  const c = parseCivicWrite({ kind: "comment", target: "proposal:p1", payload: { text: "Buen punto" } }, anon);
  expect(c.ok && c.payload).toEqual({ text: "Buen punto", display_name: "Participante", org_name: null });
});

test("targets outside the namespaces are refused", () => {
  expect(parseCivicWrite({ kind: "vote", target: "user:u9", payload: { value: "support" } }, ana).ok).toBe(false);
  expect(parseCivicWrite({ kind: "vote", target: "proposal:" + "x".repeat(121), payload: { value: "support" } }, ana).ok).toBe(false);
});

test("edits only change text", () => {
  expect(parseCivicEdit({ id: "cv_1", payload: { text: " nuevo texto ", display_name: "x" } })).toEqual({ ok: true, id: "cv_1", text: "nuevo texto" });
  expect(parseCivicEdit({ id: "cv_1", payload: { text: "" } }).ok).toBe(false);
  expect(parseCivicEdit({ payload: { text: "abc" } }).ok).toBe(false);
});

const row = (over: Partial<CivicRow>): CivicRow => ({
  id: "cv", user_id: "u", kind: "vote", target_id: "proposal:p1", payload: { value: "support" }, created_at: "2026-10-14T00:00:00.000Z", revoked_at: null, ...over,
});

test("tallies fold into vote counts and per-target summaries", () => {
  const rows: CivicTallyRow[] = [
    { target_id: "proposal:p1", value: "support", n: 1 },
    { target_id: "proposal:p1", value: "oppose", n: 1 },
    { target_id: "proposal:p2", value: "concern", n: 1 },
  ];
  expect(votesFromTally(rows.filter((r) => r.target_id === "proposal:p1"))).toEqual({ support: 1, concern: 0, oppose: 1 });
  expect(summaryFromTally(rows)).toEqual({
    "proposal:p1": { support: 1, concern: 0, oppose: 1, count: 2 },
    "proposal:p2": { support: 0, concern: 1, oppose: 0, count: 1 },
  });
  expect(summaryFromTally([{ target_id: "proposal:p3", value: null, n: 4 }])["proposal:p3"].count).toBe(4);
});

test("publicCivicRow strips user_id and marks mine", () => {
  const p = publicCivicRow(row({ user_id: "me" }), "me");
  expect(p).toEqual({ id: "cv", kind: "vote", target: "proposal:p1", payload: { value: "support" }, created_at: "2026-10-14T00:00:00.000Z", mine: true });
  expect("user_id" in p).toBe(false);
});
