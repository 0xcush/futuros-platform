import { describe, expect, test } from "bun:test";
import { escapeHtml, renderBrandedEmail } from "./email-layout.js";

describe("escapeHtml", () => {
  test("escapes the five HTML specials", () => {
    expect(escapeHtml(`<script>"x"&'y'</script>`)).toBe(
      "&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;",
    );
  });
});

describe("renderBrandedEmail", () => {
  const base = {
    lang: "es" as const,
    preheader: "pre",
    kicker: "Acceso",
    heading: "Entrar a Futuros",
    blocks: [] as const,
    footer: { brand: "Futuros · Atlas", note: "footer note" },
  };

  test("escapes HTML in every interpolated field", () => {
    const html = renderBrandedEmail({
      lang: "en",
      preheader: "<prex>",
      kicker: "<kick>",
      heading: "<hdg>",
      blocks: [
        { type: "paragraph", text: "<para>" },
        { type: "muted", text: "<mut>" },
        { type: "code", text: "<cod>" },
        { type: "button", href: "https://x/?a=1&b=<2>", label: "<btn>" },
        { type: "links", items: [{ href: "https://y/?q=<z>", label: "<lnk>" }] },
      ],
      footer: { brand: "<brnd>", note: "<note>" },
    });
    for (const raw of ["<prex>", "<kick>", "<hdg>", "<para>", "<mut>", "<cod>", "<btn>", "<lnk>", "<brnd>", "<note>"]) {
      expect(html).not.toContain(raw);
      expect(html).toContain(raw.replace(/</g, "&lt;").replace(/>/g, "&gt;"));
    }
    expect(html).toContain("a=1&amp;b=&lt;2&gt;");
    expect(html).toContain("q=&lt;z&gt;");
  });

  test("button renders as a table with white text", () => {
    const html = renderBrandedEmail({
      ...base,
      blocks: [{ type: "button", href: "https://futuros.xyz/x", label: "Entrar" }],
    });
    expect(html).toContain('<table role="presentation"');
    expect(html).toMatch(/color:\s*#ffffff/i);
    expect(html).toContain('href="https://futuros.xyz/x"');
    expect(html).toContain("Entrar");
  });

  test("ships the wordmark, kicker, heading, light color-scheme, and no grey backdrop", () => {
    const html = renderBrandedEmail({ ...base, blocks: [{ type: "paragraph", text: "hola" }] });
    expect(html).toContain(">FUTUROS<");
    expect(html).toContain("Acceso");
    expect(html).toContain("Entrar a Futuros");
    expect(html).toContain('name="color-scheme" content="light"');
    expect(html).not.toContain("#f6f7f9");
    expect(html).toContain("max-width:560px");
    expect(html).toContain("fonts.googleapis.com");
  });
});
