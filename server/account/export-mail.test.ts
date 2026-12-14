import { describe, expect, test } from "bun:test";
import { exportReadyEmail } from "./export-mail.js";

const EXPIRES = "2026-11-01T12:00:00.000Z";
const ONE = ["https://futuros.xyz/api/account/export/part-1?t=abc"];
const THREE = [
  "https://futuros.xyz/api/account/export/part-1?t=a",
  "https://futuros.xyz/api/account/export/part-2?t=b",
  "https://futuros.xyz/api/account/export/part-3?t=c",
];

describe("exportReadyEmail", () => {
  test("ES subject, wordmark, kicker, heading; no em dash", () => {
    const m = exportReadyEmail("es", { links: ONE, expiresAt: EXPIRES });
    expect(m.subject).toBe("Tu exportación de Futuros está lista");
    expect(m.html).toContain(">FUTUROS<");
    expect(m.html).toContain("Cuenta");
    expect(m.html).toContain("Tu exportación está lista");
    expect(m.html + m.text + m.subject).not.toContain("—");
    expect(m.html).toContain("Descargar");
    expect(m.html).toContain(ONE[0]!);
  });

  test("multi-part uses the parts lead and a link list", () => {
    const m = exportReadyEmail("es", { links: THREE, expiresAt: EXPIRES });
    expect(m.html).toContain("varias partes");
    expect(m.html).toContain("Descargar 1");
    expect(m.html).toContain("Descargar 3");
    expect(m.text).toContain(THREE[2]!);
  });

  test("EN and PT switch copy", () => {
    expect(exportReadyEmail("en", { links: ONE, expiresAt: EXPIRES }).subject).toBe("Your Futuros export is ready");
    const pt = exportReadyEmail("pt", { links: ONE, expiresAt: EXPIRES });
    expect(pt.subject).toBe("Sua exportação do Futuros está pronta");
    expect(pt.html).toContain("Conta");
    expect(pt.html).toContain("Baixar");
  });

  test("ignore lives in the footer, not as a body paragraph before the rule", () => {
    const m = exportReadyEmail("en", { links: ONE, expiresAt: EXPIRES });
    expect(m.html).toContain("Didn&#39;t ask for this?");
    expect(m.text).toContain("Didn't ask for this?");
  });
});
