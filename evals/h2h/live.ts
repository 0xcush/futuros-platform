/** Shared spend-gate and artifact IO for the paid pilots.
 *  This module never calls a model. */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { FsDataSource } from "../../server/chat/data-fs.js";
import { chatApiKey } from "../../server/chat/provider.js";

export function assertSpendAllowed(cmd: string): void {
  if (process.env.H2H_ALLOW_SPEND !== "1") {
    throw new Error(`${cmd} --live refused: set H2H_ALLOW_SPEND=1 after the human spend gate`);
  }
}

export function resolveLiveApiKey(): string {
  const key = chatApiKey();
  if (!key) {
    throw new Error("live run refused: set OPENROUTER_API_KEY or ANTHROPIC_API_KEY");
  }
  return key;
}

export function flagValue(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  if (i === -1 || i === argv.length - 1) return undefined;
  return argv[i + 1];
}

export async function writeArtifact(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function defaultData(): FsDataSource {
  return new FsDataSource("public/data");
}
