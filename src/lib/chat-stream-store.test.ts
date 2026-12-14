// Integration tests: scripted SSE bytes → the real streamChat parser → the real
// chatStore reducer. The server suite (chat-loop.test.ts) replays these
// sequences against a hand-written client stand-in whose wipe semantics are
// DESTRUCTIVE; the shipped reducer is not — reset_text/revising move the draft
// into `shadow` so the user never sees answer → dots → answer. These tests pin
// the shipped semantics at the real seam, so a divergence between what the
// server emits and what the user sees becomes a failing test here, not a
// production incident (the #305/#314/#316 bug class). Run with `bun test`.

import { afterEach, beforeEach, expect, test } from "bun:test";
import type { ChatCitation } from "@server/chat/types";
import { useChatStore, type ChatTurn } from "@/store/chatStore";

const realFetch = globalThis.fetch;
const enc = new TextEncoder();
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const DONE = { usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0 } };
/** Let the client's read loop and the zustand set() it triggers settle. */
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Scripted transport: every fetch call captures its request body and hands back
 *  a fresh stream the test feeds via push/close. An abort on the request signal
 *  rejects the in-flight read with AbortError, exactly like a real fetch. */
function scriptedFetch() {
  const bodies: string[] = [];
  let ctrl: ReadableStreamDefaultController<Uint8Array> | null = null;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    bodies.push(String(init?.body ?? ""));
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        ctrl = c;
      },
    });
    init?.signal?.addEventListener("abort", () => {
      try {
        ctrl?.error(new DOMException("The user aborted a request.", "AbortError"));
      } catch {
        /* already closed */
      }
    });
    return new Response(stream);
  }) as unknown as typeof fetch;
  return {
    bodies,
    push: (s: string) => ctrl!.enqueue(enc.encode(s)),
    close: () => ctrl!.close(),
  };
}

const st = () => useChatStore.getState();
const lastTurn = (): ChatTurn => {
  const turns = st().turns;
  return turns[turns.length - 1];
};
const noCites = (_c: ChatCitation[]) => {};

beforeEach(() => {
  st().reset();
});
afterEach(() => {
  st().reset();
  globalThis.fetch = realFetch;
});

test("reset_text discards interstitial narration without keeping a shadow", async () => {
  const s = scriptedFetch();
  const p = st().send("¿Cómo va la educación?", "es", noCites);
  await tick();

  s.push(sse("text", { d: "Consultando los datos de educación." }));
  await tick();
  expect(lastTurn().content).toBe("Consultando los datos de educación.");

  s.push(sse("reset_text", {}));
  await tick();
  expect(lastTurn().content).toBe("");
  expect(lastTurn().shadow).toBeUndefined();

  s.push(sse("text", { d: "Paraguay avanzó en cobertura." }));
  await tick();
  expect(lastTurn().content).toBe("Paraguay avanzó en cobertura.");
  expect(lastTurn().shadow).toBeUndefined();

  s.push(sse("done", DONE));
  s.close();
  await p;
  expect(lastTurn().content).toBe("Paraguay avanzó en cobertura.");
  expect(lastTurn().truncated).toBeFalsy();
  expect(st().streaming).toBe(false);
});

test("revising keeps the prior draft visible, flags the turn revised, and swaps in the corrected answer", async () => {
  const s = scriptedFetch();
  const p = st().send("¿Cuál es el Gini?", "es", noCites);
  await tick();

  s.push(sse("text", { d: "El Gini es 43,5 [[cite:wb-falso]]." }));
  s.push(sse("verify", { claims: 1, traceable: 0, sources: 0, unverified_ids: ["wb-falso"], uncited_figures: 0, contradictions: 0 }));
  await tick();

  s.push(sse("revising", { unverified_ids: ["wb-falso"] }));
  await tick();
  const mid = lastTurn();
  // Non-destructive: draft stays on screen (dimmed) while the re-check runs, and
  // the stale verification/followups from the first draft are cleared.
  expect(mid.revising).toBe(true);
  expect(mid.shadow).toBe("El Gini es 43,5 [[cite:wb-falso]].");
  expect(mid.content).toBe("");
  expect(mid.revised).toBe(true);
  expect(mid.verification).toBeUndefined();

  s.push(sse("text", { d: "El Gini es 45,1 [[cite:wb-gini-pry]]." }));
  s.push(sse("done", DONE));
  s.close();
  await p;
  expect(lastTurn().content).toBe("El Gini es 45,1 [[cite:wb-gini-pry]].");
  expect(lastTurn().shadow).toBeUndefined();
  expect(lastTurn().revising).toBe(false);
  expect(lastTurn().revised).toBe(true);
});

test("a revision that produces nothing restores the shadowed draft on done — a turn never ends blank", async () => {
  const s = scriptedFetch();
  const p = st().send("¿Cuál es el Gini?", "es", noCites);
  await tick();

  s.push(sse("text", { d: "Borrador con cifras." }));
  s.push(sse("revising", { unverified_ids: ["wb-x"] }));
  s.push(sse("done", DONE));
  s.close();
  await p;
  expect(lastTurn().content).toBe("Borrador con cifras.");
  expect(lastTurn().shadow).toBeUndefined();
  expect(lastTurn().revising).toBe(false);
});

test("done.truncated flags the turn and keeps the partial", async () => {
  const s = scriptedFetch();
  const p = st().send("Resume la región", "es", noCites);
  await tick();

  s.push(sse("text", { d: "La región muestra" }));
  s.push(sse("done", { ...DONE, truncated: true }));
  s.close();
  await p;
  expect(lastTurn().content).toBe("La región muestra");
  expect(lastTurn().truncated).toBe(true);
  expect(lastTurn().stopped).toBeFalsy();
});

test("a done-less EOF (severed stream) flags the turn truncated, not errored", async () => {
  const s = scriptedFetch();
  const p = st().send("Resume la región", "es", noCites);
  await tick();

  s.push(sse("text", { d: "Respuesta cortada a mitad" }));
  s.close();
  await p;
  expect(lastTurn().content).toBe("Respuesta cortada a mitad");
  expect(lastTurn().truncated).toBe(true);
  expect(lastTurn().error).toBeUndefined();
});

test("citations arriving before any text register in the store (deduped) and reach the page callback", async () => {
  const s = scriptedFetch();
  const seen: ChatCitation[][] = [];
  const p = st().send("¿Fuentes del Gini?", "es", (c) => seen.push(c));
  await tick();

  const cite: ChatCitation = { id: "wb-gini-pry", source: "World Bank", title: "Gini — Paraguay", url: "https://x", year: 2024 };
  s.push(sse("citations", { items: [cite] }));
  await tick();
  expect(st().citations.map((c) => c.id)).toEqual(["wb-gini-pry"]);
  expect(seen.length).toBe(1);

  // A re-emit of the same id (later tool round) must not duplicate the registry.
  s.push(sse("citations", { items: [cite] }));
  s.push(sse("text", { d: "El Gini es 43,5 [[cite:wb-gini-pry]]." }));
  s.push(sse("done", DONE));
  s.close();
  await p;
  expect(st().citations.filter((c) => c.id === "wb-gini-pry").length).toBe(1);
});

test("an upstream error keeps the partial, records the cause, and retryLast re-asks the same question", async () => {
  const s = scriptedFetch();
  const p = st().send("¿Cómo va la salud?", "es", noCites);
  await tick();

  s.push(sse("text", { d: "Respuesta parcial." }));
  s.push(sse("error", { code: "upstream", message: "http_500", reason: "unavailable", status: 500 }));
  s.close();
  await p;
  const errored = lastTurn();
  expect(errored.error).toBe("upstream");
  expect(errored.errorReason).toBe("unavailable");
  expect(errored.errorStatus).toBe(500);
  // The streamed partial is never wiped by the error.
  expect(errored.content).toBe("Respuesta parcial.");

  // Retry drops the failed assistant turn and re-sends the SAME user question.
  const p2 = st().retryLast("es", noCites);
  await tick();
  expect(s.bodies.length).toBe(2);
  expect(JSON.parse(s.bodies[1]).messages.at(-1)).toEqual({ role: "user", content: "¿Cómo va la salud?" });

  s.push(sse("text", { d: "Ahora sí: cobertura al alza." }));
  s.push(sse("done", DONE));
  s.close();
  await p2;
  expect(st().turns.length).toBe(2);
  expect(lastTurn().content).toBe("Ahora sí: cobertura al alza.");
  expect(lastTurn().error).toBeUndefined();
});

test("stop() mid-revision restores the shadowed draft and marks the turn stopped", async () => {
  const s = scriptedFetch();
  const p = st().send("¿Y la infraestructura?", "es", noCites);
  await tick();

  s.push(sse("text", { d: "Primer borrador visible." }));
  s.push(sse("revising", { unverified_ids: ["wb-x"] }));
  await tick();
  expect(lastTurn().shadow).toBe("Primer borrador visible.");

  st().stop();
  await p;
  const t = lastTurn();
  expect(t.stopped).toBe(true);
  expect(t.content).toBe("Primer borrador visible.");
  expect(t.shadow).toBeUndefined();
  expect(t.error).toBeUndefined();
  expect(st().streaming).toBe(false);
});
