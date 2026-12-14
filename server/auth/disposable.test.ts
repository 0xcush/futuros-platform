import { expect, test } from "bun:test";
import { DISPOSABLE_DOMAINS } from "./disposable-domains.js";
import { isDisposableEmail } from "./disposable.js";

test("list is lowercase, sorted, unique, no whitespace", () => {
  expect(DISPOSABLE_DOMAINS.length).toBeGreaterThan(50);
  const sorted = [...DISPOSABLE_DOMAINS].sort();
  expect(DISPOSABLE_DOMAINS).toEqual(sorted);
  expect(new Set(DISPOSABLE_DOMAINS).size).toBe(DISPOSABLE_DOMAINS.length);
  for (const d of DISPOSABLE_DOMAINS) expect(d).toMatch(/^[a-z0-9.-]+\.[a-z]{2,}$/);
});

test("blocks listed domains and their subdomains, case-insensitively", () => {
  expect(isDisposableEmail("x@mailinator.com")).toBe(true);
  expect(isDisposableEmail("x@MAILINATOR.com")).toBe(true);
  expect(isDisposableEmail("x@sub.mailinator.com")).toBe(true);
  expect(isDisposableEmail("  x@yopmail.com  ")).toBe(true);
});

test("does not block look-alikes or real domains", () => {
  expect(isDisposableEmail("x@mailinator.com.example.org")).toBe(false);
  expect(isDisposableEmail("x@notmailinator.com")).toBe(false);
  expect(isDisposableEmail("ana@cepal.org")).toBe(false);
  expect(isDisposableEmail("no-at-sign")).toBe(false);
  expect(isDisposableEmail("")).toBe(false);
});
