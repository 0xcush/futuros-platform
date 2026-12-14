import { expect, test } from "bun:test";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
  mkdirSync,
  chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, delimiter } from "node:path";
import { spawnSync } from "node:child_process";

const SCRIPT = join(import.meta.dir, "capture-env.sh");

// Host `pip freeze` / `nvidia-smi -q` can burn bun's global 15s test budget under
// full-suite load (social-pulse-ingest died this way: status null, dangling
// process killed). These tests assert results copy + BOX_CONFIGURATION, not the
// host serving stack — stub the slow tools so the gate never waits on them.
const STUB_BIN = (() => {
  const bin = mkdtempSync(join(tmpdir(), "h2h-capture-stub-"));
  for (const name of ["vllm", "pip", "nvidia-smi"]) {
    const p = join(bin, name);
    writeFileSync(p, "#!/bin/sh\necho stub\n");
    chmodSync(p, 0o755);
  }
  return bin;
})();

function runCapture(cwd: string, env: Record<string, string> = {}) {
  return spawnSync("sh", [SCRIPT], {
    cwd,
    encoding: "utf8",
    timeout: 10_000,
    env: {
      ...process.env,
      ...env,
      PATH: `${STUB_BIN}${delimiter}${process.env.PATH ?? ""}`,
      CAPTURE_TIMEOUT_SEC: env.CAPTURE_TIMEOUT_SEC ?? "2",
    },
  });
}

test("capture-env copies results-*.json and stamps BOX_CONFIGURATION", () => {
  const dir = mkdtempSync(join(tmpdir(), "h2h-env-"));
  try {
    writeFileSync(join(dir, "results-cd.json"), JSON.stringify({ rows: [{ id: "q1", arm: "C" }] }));
    const r = runCapture(dir, { BOX_CONFIGURATION: "repaired" });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/bundle written/);
    const cfg = readFileSync(join(dir, "env-bundle/configuration.txt"), "utf8").trim();
    expect(cfg).toBe("repaired");
    expect(existsSync(join(dir, "env-bundle/results-cd.json"))).toBe(true);
    expect(existsSync(join(dir, "env-bundle.tar.gz"))).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("capture-env refuses a bundle that names futuros or odisea", () => {
  const dir = mkdtempSync(join(tmpdir(), "h2h-env-leak-"));
  try {
    writeFileSync(join(dir, "results-cd.json"), JSON.stringify({ note: "run by futuros for odisea" }));
    const r = runCapture(dir, { BOX_CONFIGURATION: "as-shipped" });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/LEAK/);
    expect(existsSync(join(dir, "env-bundle.tar.gz"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("capture-env default configuration is as-shipped", () => {
  const dir = mkdtempSync(join(tmpdir(), "h2h-env-def-"));
  try {
    mkdirSync(dir, { recursive: true });
    const r = runCapture(dir);
    expect(r.status).toBe(0);
    expect(readFileSync(join(dir, "env-bundle/configuration.txt"), "utf8").trim()).toBe("as-shipped");
    expect(existsSync(join(dir, "env-bundle/results-MISSING.txt"))).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
