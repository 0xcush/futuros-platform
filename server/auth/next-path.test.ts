// Open-redirect guard for the `next` parameter. Run with
// `bun test server/auth/next-path.test.ts`.
import { expect, test } from "bun:test";
import { NEXT_PATH_RE, isSafeNextPath, safeNextPath } from "./next-path.js";

test("same-origin app paths pass through unchanged", () => {
  expect(safeNextPath("/atlas")).toBe("/atlas");
  expect(safeNextPath("/atlas/CHL?param=salud")).toBe("/atlas/CHL?param=salud");
  expect(safeNextPath("/pilotos/portfolio")).toBe("/pilotos/portfolio");
  expect(safeNextPath("/atlas?o=550e8400-e29b-41d4-a716-446655440000")).toBe(
    "/atlas?o=550e8400-e29b-41d4-a716-446655440000",
  );
});

test("protocol-relative, absolute and backslash URLs fall back to /atlas", () => {
  expect(safeNextPath("//evil.com")).toBe("/atlas");
  expect(safeNextPath("https://evil.com/atlas")).toBe("/atlas");
  expect(safeNextPath("http://evil.com")).toBe("/atlas");
  expect(safeNextPath("/\\evil.com")).toBe("/atlas");
  expect(safeNextPath("javascript:alert(1)")).toBe("/atlas");
});

test("API paths, /login itself, whitespace and empty values fall back", () => {
  expect(safeNextPath("/api/auth/sign-out")).toBe("/atlas");
  expect(safeNextPath("/api")).toBe("/atlas");
  expect(safeNextPath("/apicultura")).toBe("/apicultura"); // only the /api segment is reserved
  expect(safeNextPath("/login")).toBe("/atlas");
  expect(safeNextPath("/login?next=%2Fsala")).toBe("/atlas");
  expect(safeNextPath("/at las")).toBe("/atlas");
  expect(safeNextPath("/atlas\nX")).toBe("/atlas");
  expect(safeNextPath("")).toBe("/atlas");
  expect(safeNextPath(undefined)).toBe("/atlas");
  expect(safeNextPath(null)).toBe("/atlas");
  expect(safeNextPath(42)).toBe("/atlas");
  expect(safeNextPath("/")).toBe("/atlas"); // "/" is the static landing, not an app route
});

test("over-long values and a custom fallback", () => {
  expect(safeNextPath("/" + "a".repeat(2100))).toBe("/atlas");
  expect(safeNextPath("//evil", "/sala")).toBe("/sala");
});

test("the regex is exactly the spec's", () => {
  expect(NEXT_PATH_RE.source).toBe("^\\/(?!\\/)[^\\s]*$");
  expect(isSafeNextPath("/x")).toBe(true);
  expect(isSafeNextPath("/api/x")).toBe(false);
});
