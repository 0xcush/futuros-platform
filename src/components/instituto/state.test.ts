import { describe, expect, test } from "bun:test";
import {
  gateMessageFor,
  initialInstState,
  instReducer,
  intakeFromStored,
  markedThemes,
  toggleInterest,
  type InstState,
  type RingPhase,
} from "./state";
import { emptyFormState, type FormState } from "@server/research-intake/ia-research-intake";

const gate: InstState = { ...initialInstState, view: "gate" };

describe("ceremony reducer", () => {
  test("a full unlock starts on the accepted beat and advances in order", () => {
    let s = instReducer(gate, { type: "submit" });
    expect(s.busy).toBe(true);
    s = instReducer(s, { type: "unlocked", reduced: false });
    expect(s).toMatchObject({ view: "ceremony", phase: "accepted", mode: "full", busy: false });
    s = instReducer(s, { type: "advance", phase: "open" });
    expect(s.phase).toBe("open");
    s = instReducer(s, { type: "advance", phase: "welcome" });
    expect(s.phase).toBe("welcome");
    s = instReducer(s, { type: "end" });
    expect(s).toMatchObject({ view: "page", phase: "welcome" });
  });

  test("reduced motion goes straight to welcome", () => {
    const s = instReducer(gate, { type: "unlocked", reduced: true });
    expect(s).toMatchObject({ view: "page", phase: "welcome", mode: "reduced" });
    const r = instReducer(initialInstState, { type: "access", unlocked: true, available: true, seen: false, reduced: true });
    expect(r).toMatchObject({ view: "page", phase: "welcome", mode: "reduced" });
  });

  test("a return visit with the seen flag plays the short version", () => {
    const s = instReducer(initialInstState, { type: "access", unlocked: true, available: true, seen: true, reduced: false });
    expect(s).toMatchObject({ view: "ceremony", mode: "short", phase: "open" });
    const first = instReducer(initialInstState, { type: "access", unlocked: true, available: true, seen: false, reduced: false });
    expect(first.mode).toBe("full");
    const locked = instReducer(initialInstState, { type: "access", unlocked: false, available: false, seen: true, reduced: false });
    expect(locked).toMatchObject({ view: "gate", phase: "closed", available: false });
  });

  test("skip from any phase reaches welcome", () => {
    const phases: RingPhase[] = ["closed", "accepted", "open", "welcome", "whole"];
    for (const phase of phases) {
      const s = instReducer({ ...initialInstState, view: "ceremony", phase }, { type: "skip" });
      expect(s.phase).toBe("welcome");
      expect(s.view).toBe("page");
    }
    // nothing to skip on the gate: the ring stays closed
    expect(instReducer(gate, { type: "skip" })).toBe(gate);
  });

  test("stale timers never move the ring backwards", () => {
    const page: InstState = { ...initialInstState, view: "page", phase: "welcome" };
    expect(instReducer(page, { type: "advance", phase: "open" })).toBe(page);
    expect(instReducer(page, { type: "end" })).toBe(page);
    const welcome: InstState = { ...initialInstState, view: "ceremony", phase: "welcome" };
    expect(instReducer(welcome, { type: "advance", phase: "open" })).toBe(welcome);
  });

  test("content 401 returns to the gate with the expired message", () => {
    let s: InstState = { ...initialInstState, view: "page", phase: "welcome", content: "ready" };
    s = instReducer(s, { type: "contentLocked" });
    expect(s).toMatchObject({ view: "gate", phase: "closed", message: "expired", content: "idle" });
  });

  test("late content holds, then offers a retry; never loops back", () => {
    let s = instReducer({ ...initialInstState, view: "page" }, { type: "contentLoading" });
    expect(s.content).toBe("loading");
    s = instReducer(s, { type: "contentLate" });
    expect(s.content).toBe("late");
    s = instReducer(s, { type: "contentReady" });
    expect(s.content).toBe("ready");
    expect(instReducer(s, { type: "contentLate" }).content).toBe("ready");
    expect(instReducer(s, { type: "contentFailed" }).content).toBe("ready");
  });

  test("a join closes the ring", () => {
    const s = instReducer({ ...initialInstState, view: "page", phase: "welcome" }, {
      type: "joined",
      receipt: { date: "2026-11-06", themes: [2, 5] },
    });
    expect(s.phase).toBe("whole");
    expect(s.receipt?.themes).toEqual([2, 5]);
  });

  test("gate statuses map to their messages", () => {
    expect(gateMessageFor(401)).toBe("wrong");
    expect(gateMessageFor(429)).toBe("rate");
    expect(gateMessageFor(503)).toBe("unavailable");
    expect(gateMessageFor(500)).toBe("network");
    expect(instReducer(gate, { type: "unlockFailed", message: "wrong" })).toMatchObject({ view: "gate", message: "wrong", busy: false });
  });
});

const empty = emptyFormState();
const rank = (f: FormState) => [f.vertical_choice_1, f.vertical_choice_2, f.vertical_choice_3];

describe("section III toggles prefill the intake ranking", () => {
  test("marked themes fill 1ª..3ª in the order marked, the rest go to other_verticals", () => {
    let f = empty;
    for (const n of [7, 2, 9, 4, 10]) f = toggleInterest(f, n);
    expect(rank(f)).toEqual([7, 2, 9]);
    expect(f.other_verticals).toEqual([4, 10]);
    expect(markedThemes(f)).toEqual([7, 2, 9, 4, 10]);
  });

  test("unmarking a ranked theme closes the gap and promotes the earliest other theme", () => {
    let f = empty;
    for (const n of [7, 2, 9, 4, 10]) f = toggleInterest(f, n);
    f = toggleInterest(f, 2);
    expect(rank(f)).toEqual([7, 9, 4]);
    expect(f.other_verticals).toEqual([10]);
    f = toggleInterest(f, 10);
    expect(f.other_verticals).toEqual([]);
    f = toggleInterest(f, 7);
    expect(rank(f)).toEqual([9, 4, null]);
  });

  test("the form's own edits are respected: a theme picked in a select counts as marked", () => {
    const f = { ...empty, vertical_choice_1: 5 };
    expect(markedThemes(f)).toEqual([5]);
    const g = toggleInterest(f, 3);
    expect(rank(g)).toEqual([5, 3, null]);
    // a gap the user left in slot 2 is the first free slot
    const h = toggleInterest({ ...empty, vertical_choice_1: 1, vertical_choice_3: 6 }, 8);
    expect(rank(h)).toEqual([1, 8, 6]);
    expect(toggleInterest(f, 11)).toBe(f);
  });

  test("other fields are never touched", () => {
    const f = { ...empty, email: "a@b.org", invitees: "x" };
    expect(toggleInterest(f, 1)).toMatchObject({ email: "a@b.org", invitees: "x" });
  });
});

describe("the stored draft is sanitised", () => {
  test("known keys of the right type survive, everything else is dropped", () => {
    const f = intakeFromStored({
      email: "ana@example.org",
      full_name: "Ana",
      vertical_choice_1: 3,
      vertical_choice_2: 42,
      vertical_choice_3: "4",
      other_verticals: [1, 1, 11, "2"],
      availability: "2to5_week",
      rate_basis: "bogus",
      institutional_restrictions: ["irb", "nope", "irb"],
      extra: "x",
      __proto__: { polluted: true },
    });
    expect(f.email).toBe("ana@example.org");
    expect(f.full_name).toBe("Ana");
    expect(rank(f)).toEqual([3, null, null]);
    expect(f.other_verticals).toEqual([1]);
    expect(f.availability).toBe("2to5_week");
    expect(f.rate_basis).toBe("");
    expect(f.institutional_restrictions).toEqual(["irb"]);
    expect(Object.keys(f).sort()).toEqual(Object.keys(empty).sort());
  });

  test("garbage gives the empty form; text is capped a little above the field limits", () => {
    expect(intakeFromStored(null)).toEqual(empty);
    expect(intakeFromStored([1, 2])).toEqual(empty);
    expect(intakeFromStored("x")).toEqual(empty);
    expect(intakeFromStored({ invitees: "x".repeat(10_000) }).invitees.length).toBe(3200);
  });

  test("the former join draft shape yields an empty intake (no field shares a key and type)", () => {
    const old = { name: "Ana", themes: [1, 2], involvement: "lead", availability: "3-5", note: "n" };
    expect(intakeFromStored(old)).toEqual(empty);
  });
});
