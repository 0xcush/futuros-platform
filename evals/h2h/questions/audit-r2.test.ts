import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { loadQuestionSet } from "./load.js";
import { r2Violations } from "./audit-r2.js";
import type { JobTask } from "../types.js";

function task(over: Partial<JobTask> & { question: string }): JobTask {
  return {
    id: over.id ?? "t1",
    dimension: "D3",
    audience: "regulator",
    lang: "es",
    category: "regulation",
    homeTurfSlice: false,
    expectedValues: [],
    mustMention: [],
    expectAbstention: false,
    rubric: [],
    ...over,
  };
}

test("R2 fires on a Futuros-internal name and on a citation id", () => {
  const v = r2Violations(
    [
      task({ id: "a", question: "Según futuros, ¿cuál es el índice?" }),
      task({ id: "b", question: "Mira icr-BRA-2024 en el corpus" }),
    ],
    ["icr-BRA-2024"],
  );
  expect(v.map((x) => x.id).sort()).toEqual(["a", "b"]);
});

test("the authored seed has no R2 hits against the live citation ids", async () => {
  const { set } = await loadQuestionSet("evals/h2h/questions/seed.json", "public/data/citations.json");
  const raw = JSON.parse(await readFile("public/data/citations.json", "utf8")) as unknown;
  const ids = Array.isArray(raw)
    ? (raw as { id: string }[]).map((r) => r.id)
    : Object.keys(raw as Record<string, unknown>);
  expect(r2Violations(set.jobTasks, ids)).toEqual([]);
});
