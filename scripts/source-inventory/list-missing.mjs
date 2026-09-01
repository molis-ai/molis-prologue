#!/usr/bin/env node
// List file + defining-symbol keys not yet in authored/. Does not write talk.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAuthored } from "./io.mjs";

const ROOT = join(fileURLToPath(new URL("../..", import.meta.url)));
const facts = JSON.parse(readFileSync(join(ROOT, "scripts/source-inventory/facts.json"), "utf8"));
const authored = loadAuthored(join(ROOT, "scripts/source-inventory/authored"));
const want = process.argv.slice(2);
if (!want.length) {
  process.stderr.write("usage: node scripts/source-inventory/list-missing.mjs <path-substr> [...]\n");
  process.exit(2);
}
let files = 0;
let defs = 0;
for (const file of facts) {
  if (!want.some((w) => file.rel.includes(w))) continue;
  if (!authored[file.rel]) {
    files += 1;
    process.stdout.write(`${file.rel}\n`);
  }
  for (const exp of file.exports) {
    if (exp.reexport) continue;
    const key = `${file.rel}#${exp.name}`;
    if (!authored[key]) {
      defs += 1;
      process.stdout.write(`${key}\n`);
    }
  }
}
process.stderr.write(`missing files=${files} defining=${defs}\n`);
