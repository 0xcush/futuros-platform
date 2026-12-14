// Ambient Bun globals used across scripts/, so `tsc -p tsconfig.scripts.json`
// can typecheck them without pulling in the full @types/bun package.
// Scripts run under `bun run scripts/*.ts`, where `import.meta.dir` is the
// directory of the current module (Bun-specific; Node's equivalent is
// `import.meta.dirname`).

interface ImportMeta {
  /** Bun: absolute path of the directory containing this module. */
  readonly dir: string;
  /** Bun: absolute path of this module's file. */
  readonly path: string;
}
