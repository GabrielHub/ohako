// Runs before `convex dev`, which pushes this folder's code to whatever backend it finds
// configured. A deploy key or deployment name left in the shell beats this project's own
// settings, so without this check `pnpm dev` can overwrite another app's production backend.
import { existsSync, readFileSync } from "node:fs";
import process from "node:process";
import { parseEnv } from "node:util";

const NAMES = ["CONVEX_DEPLOY_KEY", "CONVEX_DEPLOYMENT"];
const problems = [];

// A key's secret follows the "|", so only the part before it is ever printed.
const target = (value) => (value.includes("|") ? value.split("|")[0] : value.split(" ")[0]);

for (const name of NAMES) {
  const value = process.env[name];
  if (value) problems.push(`${name} is set in your shell (${target(value)}).`);
}

for (const file of [".env.local", ".env"]) {
  if (!existsSync(file)) continue;
  const settings = parseEnv(readFileSync(file, "utf8"));
  for (const name of NAMES) {
    const value = settings[name];
    if (value?.startsWith("prod:")) {
      problems.push(`${name} in ${file} points at production (${target(value)}).`);
    }
  }
}

if (problems.length > 0) {
  console.error("Stopped before touching Convex: this could overwrite the wrong backend.\n");
  for (const problem of problems) console.error(`  ${problem}`);
  console.error("\nUnset it, or remove it from the file, then run pnpm dev again.");
  process.exit(1);
}
