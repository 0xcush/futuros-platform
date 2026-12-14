/** Freeze questions.json into prereg §5 and write the lock record.
 *  Refuses while §P.6.5/§P.6.6 still say FILLED AT PILOT COMPLETION. */
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { loadQuestionSet } from "./questions/load.js";
import { lockPreregVerified } from "./prereg/lock.js";

const PREREG = "evals/h2h/prereg/PREREGISTRATION.md";
const LOCK = "evals/h2h/prereg/lock.json";
const SEED = "evals/h2h/questions/seed.json";
const CITES = "public/data/citations.json";

async function main(): Promise<void> {
  const confirm = process.argv.includes("--confirm");
  const prereg = await readFile(PREREG, "utf8");
  const p6open = prereg.includes("[FILLED AT PILOT COMPLETION, BEFORE THE LOCK]");
  const { sha256 } = await loadQuestionSet(SEED, CITES);
  console.log(JSON.stringify({ questionsSha256: sha256, p6open, confirm }, null, 2));
  if (p6open) {
    if (!confirm) {
      console.log("dry-run: §P.6.5/§P.6.6 still empty — will refuse --confirm");
      return;
    }
    throw new Error("§P.6.5/§P.6.6 still empty — fill them before locking");
  }
  if (!confirm) {
    console.log("dry-run. Re-run with --confirm to write §5 and lock.json");
    return;
  }

  const next = prereg.replace("<TO BE WRITTEN AT FREEZE>", sha256);
  if (next === prereg) throw new Error("freeze placeholder not found");
  if ((next.match(/TO BE WRITTEN AT FREEZE/g) ?? []).length !== 0) {
    throw new Error("placeholder remains after write");
  }
  await writeFile(PREREG, next);
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const lock = await lockPreregVerified(PREREG, sha256, sha);
  await writeFile(LOCK, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(JSON.stringify({ locked: true, lock }, null, 2));
}

if (import.meta.main) await main();
