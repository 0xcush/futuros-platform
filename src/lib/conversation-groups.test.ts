import { expect, test } from "bun:test";
import { filterByTitle, groupConversationsByDay, groupKeyFor } from "./conversation-groups";

const now = new Date("2026-10-14T15:00:00.000Z");
const at = (iso: string, title = "t") => ({ id: iso, title, last_message_at: iso });

test("groupKeyFor buckets by calendar day distance", () => {
  expect(groupKeyFor("2026-10-14T01:00:00.000Z", now)).toBe("today");
  expect(groupKeyFor("2026-10-13T23:59:00.000Z", now)).toBe("yesterday");
  expect(groupKeyFor("2026-10-09T12:00:00.000Z", now)).toBe("week");
  expect(groupKeyFor("2026-09-20T12:00:00.000Z", now)).toBe("month");
  expect(groupKeyFor("2026-08-01T12:00:00.000Z", now)).toBe("older");
  expect(groupKeyFor("not a date", now)).toBe("older");
  // A clock skew that puts a row in the future still lands in "today".
  expect(groupKeyFor("2026-10-15T01:00:00.000Z", now)).toBe("today");
});

test("groupConversationsByDay orders newest first, omits empty groups, keeps the fixed group order", () => {
  const rows = [at("2026-09-20T12:00:00.000Z", "old"), at("2026-10-14T09:00:00.000Z", "a"), at("2026-10-14T12:00:00.000Z", "b"), at("2026-10-13T08:00:00.000Z", "y")];
  const groups = groupConversationsByDay(rows, now);
  expect(groups.map((g) => g.key)).toEqual(["today", "yesterday", "month"]);
  expect(groups[0].items.map((r) => r.title)).toEqual(["b", "a"]);
});

test("filterByTitle is case- and diacritic-insensitive and trims", () => {
  const rows = [at("x", "Educación en Paraguay"), at("y", "Energía"), at("z", "Salud")];
  expect(filterByTitle(rows, "  educacion ").map((r) => r.title)).toEqual(["Educación en Paraguay"]);
  expect(filterByTitle(rows, "ENER").map((r) => r.title)).toEqual(["Energía"]);
  expect(filterByTitle(rows, "")).toEqual(rows);
});