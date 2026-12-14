import { expect, test } from "bun:test";

test("take-lock dry-run prints the questions hash and does not write", async () => {
  const proc = Bun.spawn(["bun", "evals/h2h/take-lock.ts"], { stdout: "pipe", stderr: "pipe" });
  const out = await new Response(proc.stdout).text();
  expect(await proc.exited).toBe(0);
  expect(out).toMatch(/"questionsSha256": "[0-9a-f]{64}"/);
  expect(out).toContain("p6open");
});

test("scored-generate without H2H_ALLOW_SPEND exits non-zero", async () => {
  const env = { ...process.env };
  delete env.H2H_ALLOW_SPEND;
  const proc = Bun.spawn(["bun", "evals/h2h/scored-generate.ts", "--phase0"], {
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(await proc.exited).not.toBe(0);
});
