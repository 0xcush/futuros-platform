import { describe, expect, test } from "bun:test";
import { MAX_PREFERENCE_BYTES, PREFERENCE_KEYS, validatePreference, validatePreferenceEntries } from "./preferences.js";

describe("preference allowlist", () => {
  test("exactly the five spec keys", () => {
    expect([...PREFERENCE_KEYS].sort()).toEqual(["chat_model", "lang", "pwa_install_dismissed", "tour", "ui"]);
  });

  test("lang accepts es/en/pt only", () => {
    expect(validatePreference("lang", "pt")).toEqual({ ok: true, value: "pt" });
    expect(validatePreference("lang", "fr").ok).toBe(false);
    expect(validatePreference("lang", 1).ok).toBe(false);
  });

  test("ui strips unknown fields and rejects wrong types (Review Focus 2)", () => {
    expect(validatePreference("ui", { haptics: false, reducedMotionOverride: "on", extra: 1 })).toEqual({
      ok: true,
      value: { haptics: false, reducedMotionOverride: "on" },
    });
    expect(validatePreference("ui", { haptics: "yes" }).ok).toBe(false);
    expect(validatePreference("ui", { reducedMotionOverride: "sometimes" }).ok).toBe(false);
    expect(validatePreference("ui", "[]").ok).toBe(false);
  });

  test("chat_model is a bounded model id", () => {
    expect(validatePreference("chat_model", "anthropic/claude-sonnet-5").ok).toBe(true);
    expect(validatePreference("chat_model", "x".repeat(101)).ok).toBe(false);
    expect(validatePreference("chat_model", "has space").ok).toBe(false);
  });

  test("tour keeps only the four known fields", () => {
    const r = validatePreference("tour", { seen_version: "7", resume_at: "pilotos", soft_closed: true, coach_seen_version: "1", junk: {} });
    expect(r).toEqual({ ok: true, value: { seen_version: "7", resume_at: "pilotos", soft_closed: true, coach_seen_version: "1" } });
    expect(validatePreference("tour", { resume_at: null }).ok).toBe(true);
    expect(validatePreference("tour", { seen_version: 7 }).ok).toBe(false);
  });

  test("pwa_install_dismissed is a non-negative epoch ms integer", () => {
    expect(validatePreference("pwa_install_dismissed", 1760000000000).ok).toBe(true);
    expect(validatePreference("pwa_install_dismissed", -1).ok).toBe(false);
    expect(validatePreference("pwa_install_dismissed", 1.5).ok).toBe(false);
    expect(validatePreference("pwa_install_dismissed", "1760000000000").ok).toBe(false);
  });

  test("unknown key and oversize value are rejected", () => {
    expect(validatePreference("theme", "dark").ok).toBe(false);
    const big = { seen_version: "7", resume_at: "x".repeat(MAX_PREFERENCE_BYTES) };
    expect(validatePreference("tour", big).ok).toBe(false);
  });

  test("validatePreferenceEntries splits accepted / rejected and dedupes by key", () => {
    const out = validatePreferenceEntries([
      { key: "lang", value: "en" },
      { key: "lang", value: "pt" },
      { key: "ui", value: { haptics: "yes" } },
      { key: "nope", value: 1 },
      "garbage",
    ]);
    expect(out.accepted).toEqual([{ key: "lang", value: "pt" }]);
    expect(out.rejected.map((r) => r.key)).toEqual(["ui", "nope", "?"]);
  });
});
