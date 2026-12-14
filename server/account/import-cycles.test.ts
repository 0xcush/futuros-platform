// Import guard: the account stack must stay acyclic. The bug it prevents is the
// plan-D shape `auth.ts -> store -> guard -> auth.ts`; a direct-import check
// misses that, so this walks the transitive STATIC import graph (dynamic
// `import()` is the deliberate cycle breaker and is ignored) from every file in
// server/account, server/auth and the api/ entries and fails on any cycle.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, test } from "bun:test";

const ROOT = join(import.meta.dir, "..", "..");

export function staticImports(src: string): string[] {
  const out: string[] = [];
  const re = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["'](\.[^"']+)["']/g;
  for (const m of src.matchAll(re)) out.push(m[1]);
  return out;
}

function resolveImport(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  const candidates = [base.replace(/\.js$/, ".ts"), base.replace(/\.js$/, ".tsx"), `${base}.ts`, join(base, "index.ts")];
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

export function findCycle(graph: Map<string, string[]>): string[] | null {
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (n: string): string[] | null => {
    state.set(n, 1);
    stack.push(n);
    for (const next of graph.get(n) ?? []) {
      if (state.get(next) === 1) return [...stack.slice(stack.indexOf(next)), next];
      if (!state.has(next)) {
        const c = visit(next);
        if (c) return c;
      }
    }
    stack.pop();
    state.set(n, 2);
    return null;
  };
  for (const n of graph.keys()) if (!state.has(n)) {
    const c = visit(n);
    if (c) return c;
  }
  return null;
}

function buildGraph(entries: string[]): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop()!;
    if (graph.has(file)) continue;
    const deps = staticImports(readFileSync(file, "utf8"))
      .map((s) => resolveImport(file, s))
      .filter((p): p is string => !!p && !p.endsWith(".test.ts"));
    graph.set(file, deps);
    queue.push(...deps);
  }
  return graph;
}

function tsFiles(dir: string): string[] {
  return readdirSync(dir)
    .map((n) => join(dir, n))
    .filter((p) => statSync(p).isFile() && p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.endsWith(".cli.ts"));
}

describe("findCycle (the detector itself)", () => {
  test("catches a transitive three-file cycle, ignores a diamond", () => {
    const cyc = new Map([["auth", ["store"]], ["store", ["guard"]], ["guard", ["auth"]]]);
    expect(findCycle(cyc)).toEqual(["auth", "store", "guard", "auth"]);
    const diamond = new Map([["a", ["b", "c"]], ["b", ["d"]], ["c", ["d"]], ["d", []]]);
    expect(findCycle(diamond)).toBeNull();
  });
  test("staticImports skips type-only and dynamic imports", () => {
    const src = `import { a } from "./a.js";\nimport type { T } from "./t.js";\nconst m = await import("./lazy.js");\nexport * from "./re.js";`;
    expect(staticImports(src)).toEqual(["./a.js", "./re.js"]);
  });
});

describe("the account stack has no static import cycles", () => {
  test("server/account, server/auth and api/ entries", () => {
    const entries = [
      ...tsFiles(join(ROOT, "server", "account")),
      ...tsFiles(join(ROOT, "server", "auth")),
      ...tsFiles(join(ROOT, "api")),
    ];
    const cycle = findCycle(buildGraph(entries));
    expect(cycle ? cycle.map((f) => relative(ROOT, f)) : null).toBeNull();
  });

  test("auth.ts does not (transitively) import the account store or handlers", () => {
    const graph = buildGraph([join(ROOT, "server", "auth", "auth.ts")]);
    const reached = [...graph.keys()].map((f) => relative(ROOT, f));
    expect(reached.filter((f) => f.startsWith("server/account/"))).toEqual([]);
  });
});
