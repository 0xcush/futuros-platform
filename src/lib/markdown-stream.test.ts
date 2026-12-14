import { describe, expect, test } from "bun:test";
import { closeDanglingBold } from "./markdown-stream.ts";

describe("closeDanglingBold", () => {
  test("closes the opener of a lede that is still arriving", () => {
    // Answers open with a bold lede, so the raw `**` was on screen for the
    // first second of practically every answer.
    expect(closeDanglingBold("**Solo dos países tienen una ley de IA")).toBe(
      "**Solo dos países tienen una ley de IA**",
    );
  });

  test("leaves a complete pair untouched", () => {
    expect(closeDanglingBold("**Perú y El Salvador.** El resto está en trámite.")).toBe(
      "**Perú y El Salvador.** El resto está en trámite.",
    );
  });

  test("leaves text with no emphasis untouched", () => {
    expect(closeDanglingBold("Dos países, sin negrita.")).toBe("Dos países, sin negrita.");
  });

  test("only the paragraph still streaming is closed", () => {
    // An earlier, complete paragraph must not make the tail look balanced.
    const src = "**Perú y El Salvador.**\n\n**Argentina y Brasil";
    expect(closeDanglingBold(src)).toBe("**Perú y El Salvador.**\n\n**Argentina y Brasil**");
  });

  test("a balanced tail after an earlier paragraph is left alone", () => {
    const src = "**Perú.**\n\n**Brasil:** en trámite.";
    expect(closeDanglingBold(src)).toBe(src);
  });

  test("bare opener with nothing after it yet", () => {
    expect(closeDanglingBold("Contexto.\n\n**")).toBe("Contexto.\n\n****");
  });

  test("empty source", () => {
    expect(closeDanglingBold("")).toBe("");
  });
});
