import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { digitRuns, normalizeId, normalizeName, verify } from "../matcher";
import type { DonationChannelsFile } from "../types";

/**
 * The matcher runs against the REAL registry file, not a mock: this verifier's
 * whole value is that what a citizen pastes resolves against the published
 * channels exactly as baked. If the file and the matcher drift, these fail.
 */

const ROOT = new URL("../../../../..", import.meta.url).pathname;
const file = JSON.parse(
  readFileSync(join(ROOT, "public/data/colombia/real/donation-channels.json"), "utf8"),
) as DonationChannelsFile;
const channels = file.channels;

describe("normalization", () => {
  test("normalizeId strips dots, dashes and spaces", () => {
    expect(normalizeId("860.010.371-0")).toBe("8600103710");
    expect(normalizeId(" 125 128 462 ")).toBe("125128462");
    expect(normalizeId("0560-4550-6999-6490")).toBe("0560455069996490");
  });

  test("normalizeName lowercases, drops accents and #", () => {
    expect(normalizeName("Fundación Colombia Luz y Sonrisas")).toBe(
      "fundacion colombia luz y sonrisas",
    );
    expect(normalizeName("#TodosPorColombia")).toBe("todosporcolombia");
  });

  test("digitRuns extracts NIT-sized runs out of surrounding text", () => {
    expect(digitRuns("NIT 900326456-1 cuenta 15264342372")).toEqual([
      "9003264561",
      "15264342372",
    ]);
  });
});

describe("VERIFICADA: every published identifier resolves, with separator variants", () => {
  const cases: Array<[string, string]> = [
    // Fundación Colombia Luz y Sonrisas
    ["9020850963", "col-canal-luz-y-sonrisas"],
    ["902.085.0963", "col-canal-luz-y-sonrisas"],
    ["125128462", "col-canal-luz-y-sonrisas"],
    ["125.128.462", "col-canal-luz-y-sonrisas"],
    ["125-128-462", "col-canal-luz-y-sonrisas"],
    ["125 128 462", "col-canal-luz-y-sonrisas"],
    // Corporación Organización El Minuto de Dios
    ["860.010.371-0", "col-canal-minuto-de-dios"],
    ["8600103710", "col-canal-minuto-de-dios"],
    ["860 010 371 0", "col-canal-minuto-de-dios"],
    ["004000240970", "col-canal-minuto-de-dios"],
    ["004-000-240-970", "col-canal-minuto-de-dios"],
    // ABACO
    ["900326456-1", "col-canal-abaco"],
    ["900.326.456-1", "col-canal-abaco"],
    ["9003264561", "col-canal-abaco"],
    ["15264342372", "col-canal-abaco"],
    ["15.264.342.372", "col-canal-abaco"],
    ["0090989753", "col-canal-abaco"], // llave Bre-B
    // Cruz Roja Colombiana
    ["899999025-3", "col-canal-cruz-roja"],
    ["8999990253", "col-canal-cruz-roja"],
    ["0560455069996490", "col-canal-cruz-roja"],
    ["0560 4550 6999 6490", "col-canal-cruz-roja"],
    // Fundación Bancolombia
    ["24542391932", "col-canal-fundacion-bancolombia"],
    ["24.542.391.932", "col-canal-fundacion-bancolombia"],
  ];

  for (const [input, expectedId] of cases) {
    test(`"${input}" → VERIFICADA (${expectedId})`, () => {
      const v = verify(input, channels);
      expect(v.kind).toBe("verificada");
      expect(v.channel?.id).toBe(expectedId);
    });
  }

  test("entity names resolve too, accents optional", () => {
    expect(verify("Cruz Roja Colombiana", channels).channel?.id).toBe("col-canal-cruz-roja");
    expect(verify("minuto de dios", channels).channel?.id).toBe("col-canal-minuto-de-dios");
    expect(verify("ABACO", channels).channel?.id).toBe("col-canal-abaco");
    expect(verify("Fundacion Colombia Luz y Sonrisas", channels).kind).toBe("verificada");
    expect(verify("#TodosPorColombia", channels).channel?.id).toBe("col-canal-cruz-roja");
  });
});

describe("ALERTA: negative-registry hits", () => {
  test("ICBF alerts, in any casing", () => {
    for (const q of ["ICBF", "icbf", "Instituto Colombiano de Bienestar Familiar"]) {
      const v = verify(q, channels);
      expect(v.kind).toBe("alerta");
      expect(v.channel?.id).toBe("col-neg-icbf");
    }
  });

  test("Cuerpo de Bomberos de Pereira alerts", () => {
    const v = verify("Bomberos de Pereira", channels);
    expect(v.kind).toBe("alerta");
    expect(v.channel?.id).toBe("col-neg-bomberos-pereira");
  });

  test("a claimed UNGRD earthquake account alerts", () => {
    const v = verify("cuenta UNGRD terremoto", channels);
    expect(v.kind).toBe("alerta");
    expect(v.channel?.id).toBe("col-neg-ungrd-estado");
  });

  test("a misused name alerts even next to an authorized account number", () => {
    const v = verify("ICBF cuenta 125128462", channels);
    expect(v.kind).toBe("alerta");
  });
});

describe("NO REGISTRADA: unknown input", () => {
  test("an unknown account number is not registered", () => {
    expect(verify("999888777666", channels).kind).toBe("no_registrada");
  });

  test("an unknown entity name is not registered", () => {
    expect(verify("Fundación Ayuda Ya Colombia", channels).kind).toBe("no_registrada");
  });

  test("empty and too-short input never verifies", () => {
    expect(verify("", channels).kind).toBe("no_registrada");
    expect(verify("ab", channels).kind).toBe("no_registrada");
    expect(verify("123", channels).kind).toBe("no_registrada");
  });

  test("a near-miss digit (one wrong character) does NOT verify", () => {
    // Luz y Sonrisas account is 125128462; 125128463 must not pass.
    expect(verify("125128463", channels).kind).toBe("no_registrada");
    // ABACO Bre-B is 0090989753; 0090989754 must not pass.
    expect(verify("0090989754", channels).kind).toBe("no_registrada");
  });
});
