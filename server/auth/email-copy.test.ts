import { expect, test } from "bun:test";
import { EMAIL_COPY } from "./email-copy.js";

const LOCALES = ["es", "en", "pt"] as const;

test("every locale has the same keys, all non-empty strings", () => {
  const esKeys = Object.keys(EMAIL_COPY.es).sort();
  for (const l of LOCALES) {
    expect(Object.keys(EMAIL_COPY[l]).sort()).toEqual(esKeys);
    for (const [k, v] of Object.entries(EMAIL_COPY[l])) {
      expect(typeof v, `${l}.${k}`).toBe("string");
      expect(v.trim().length, `${l}.${k}`).toBeGreaterThan(0);
    }
  }
});

test("placeholders are identical across locales", () => {
  const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const k of Object.keys(EMAIL_COPY.es) as Array<keyof typeof EMAIL_COPY.es>) {
    expect(ph(EMAIL_COPY.en[k]), `en.${k}`).toEqual(ph(EMAIL_COPY.es[k]));
    expect(ph(EMAIL_COPY.pt[k]), `pt.${k}`).toEqual(ph(EMAIL_COPY.es[k]));
  }
});

test("no em dash in any user-facing string (de-AI copy rule)", () => {
  for (const l of LOCALES) for (const v of Object.values(EMAIL_COPY[l])) expect(v).not.toContain("—");
});

test("subject carries the code; preheader and expiry carry the minutes", () => {
  for (const l of LOCALES) {
    expect(EMAIL_COPY[l].subject).toContain("{otp}");
    expect(EMAIL_COPY[l].preheader).toContain("{minutes}");
    expect(EMAIL_COPY[l].expiry).toContain("{minutes}");
  }
});
