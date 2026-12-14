import { describe, expect, test } from "bun:test";
import { renderInvitationEmail } from "./invitation-email.js";

const input = {
  orgName: "Ministerio <script>alert(1)</script> & Co.",
  inviterName: "Ana Pérez",
  url: "https://futuros.xyz/invite/inv_123",
  role: "admin",
  expiresDays: 7,
};

describe("renderInvitationEmail", () => {
  test("renders all three locales with the link, wordmark, kicker, heading; no 'undefined'", () => {
    const kickers = { es: "Organización", en: "Organization", pt: "Organização" } as const;
    for (const lang of ["es", "en", "pt"] as const) {
      const out = renderInvitationEmail(lang, input);
      expect(out.subject.length).toBeGreaterThan(10);
      expect(out.html).toContain(">FUTUROS<");
      expect(out.html).toContain(kickers[lang]);
      expect(out.html).toContain(input.inviterName);
      expect(out.html).toContain(input.url);
      expect(out.text).toContain(input.url);
      expect(out.html + out.text + out.subject).not.toContain("undefined");
      expect(out.html + out.text + out.subject).not.toContain("—");
      expect(out.text).toContain("7");
    }
  });

  test("escapes the organization name in html, keeps it verbatim in text and subject", () => {
    const out = renderInvitationEmail("es", input);
    expect(out.html).not.toContain("<script>");
    expect(out.html).toContain("&lt;script&gt;");
    expect(out.html).toContain("&amp; Co.");
    expect(out.text).toContain("<script>alert(1)</script> & Co.");
    expect(out.subject).toContain("& Co.");
  });

  test("copy differs per language; role labels are localised; unknown roles read as member", () => {
    const s = (l: "es" | "en" | "pt") => renderInvitationEmail(l, input).subject;
    expect(new Set([s("es"), s("en"), s("pt")]).size).toBe(3);
    expect(renderInvitationEmail("en", { ...input, role: "owner" }).text).toContain("owner");
    expect(renderInvitationEmail("es", { ...input, role: "weird" }).text).toContain("miembro");
  });

  test("a hostile inviter name cannot inject markup either", () => {
    const out = renderInvitationEmail("en", { ...input, inviterName: '"><img src=x onerror=alert(1)>' });
    expect(out.html).not.toContain("<img");
  });
});
