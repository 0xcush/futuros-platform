import { expect, test } from "bun:test";
import { hasActiveReasoningFence, stripReasoningFenceDisplay } from "./reasoning-fence";

test("strips a closed reasoning fence", () => {
  const raw =
    "```futuros:reasoning\nDebo probar la red eléctrica, no los desarrolladores.\n```\n\n**Veredicto**";
  expect(stripReasoningFenceDisplay(raw)).toBe("**Veredicto**");
});

test("drops a dangling reasoning opener mid-stream", () => {
  const raw = "Intro.\n\n```futuros:reasoning\nAhora debería revisar";
  expect(stripReasoningFenceDisplay(raw)).toBe("Intro.");
  expect(hasActiveReasoningFence(raw)).toBe(true);
});

test("leaves normal answer text untouched", () => {
  const raw = "Argentina ocupa el puesto 8 con 72,1 puntos [[cite:wb-x]].";
  expect(stripReasoningFenceDisplay(raw)).toBe(raw);
  expect(hasActiveReasoningFence(raw)).toBe(false);
});

test("does not false-close at a following futuros:viz opener (in sync with the server strip)", () => {
  // Unterminated reasoning straight into a viz block: the viz OPENER carries an
  // info string so it can never end the reasoning; the viz's own closing line does.
  const leaked =
    "```futuros:reasoning\nscratchpad que jamás debe verse\n" +
    '```futuros:viz\n{"kind":"bar","points":[]}\n```\n\nResto del análisis.';
  const out = stripReasoningFenceDisplay(leaked);
  expect(out).not.toContain("scratchpad");
  expect(out).toBe("Resto del análisis.");
});

test("a closed reasoning fence followed by a viz block strips only the reasoning", () => {
  const raw =
    "```futuros:reasoning\npienso\n```\n\n**Veredicto** [[cite:a]]\n\n" +
    '```futuros:viz\n{"kind":"bar"}\n```';
  const out = stripReasoningFenceDisplay(raw);
  expect(out.startsWith("**Veredicto**")).toBe(true);
  expect(out).toContain('```futuros:viz\n{"kind":"bar"}\n```');
});

// The three adversarial shapes below mirror server/chat/clarify.test.ts — the
// display filter and the server strip must keep byte-identical semantics.

test("a closing fence with trailing blanks still closes", () => {
  const raw = "```futuros:reasoning\npienso\n``` \t\n\nRespuesta [[cite:x]].";
  expect(stripReasoningFenceDisplay(raw)).toBe("Respuesta [[cite:x]].");
});

test("a ``` line carrying trailing prose is NOT a close: the fence dangles and takes the rest", () => {
  const raw = "Sólido [[cite:a]].\n\n```futuros:reasoning\npensando\n``` y sigo pensando en voz alta";
  expect(stripReasoningFenceDisplay(raw)).toBe("Sólido [[cite:a]].");
});

test("TWO reasoning fences in one answer are both stripped, the prose between them survives", () => {
  const raw =
    "```futuros:reasoning\nprimer scratchpad\n```\n\nVeredicto con dato [[cite:a]].\n\n" +
    "```futuros:reasoning\nsegundo scratchpad\n```\n\nCierre [[cite:b]].";
  const out = stripReasoningFenceDisplay(raw);
  expect(out).not.toContain("scratchpad");
  expect(out).toBe("Veredicto con dato [[cite:a]].\n\nCierre [[cite:b]].");
});
