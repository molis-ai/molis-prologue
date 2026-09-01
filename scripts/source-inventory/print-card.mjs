#!/usr/bin/env node
// Print source cards for hand-authoring. Never writes talk.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyLayer, moduleOf, reqsFor } from "./catalog.mjs";

const ROOT = join(fileURLToPath(new URL("../..", import.meta.url)));
const facts = JSON.parse(readFileSync(join(ROOT, "scripts/source-inventory/facts.json"), "utf8"));
const want = process.argv.slice(2);
if (!want.length) {
  process.stderr.write("usage: node scripts/source-inventory/print-card.mjs <module|path-substr> [...]\n");
  process.exit(2);
}

function archivePath(rel) {
  return join(ROOT, "Archive", rel);
}

function firstLines(rel, n = 40) {
  const abs = archivePath(rel);
  if (!existsSync(abs)) return "(missing Archive file)";
  return readFileSync(abs, "utf8").split("\n").slice(0, n).join("\n");
}

for (const file of facts) {
  const mod = moduleOf(file.rel);
  if (!want.some((w) => file.rel.includes(w) || mod === w)) continue;
  const defs = file.exports.filter((e) => !e.reexport);
  process.stdout.write(`\n===== FILE ${file.rel} =====\n`);
  process.stdout.write(`module=${mod} layer=${classifyLayer(file.rel)} stemReq=${JSON.stringify(reqsFor(file.rel))}\n`);
  process.stdout.write(`comment=${file.comment || ""}\n`);
  process.stdout.write(`bodyIds=${(file.bodyIds || []).join(", ")}\n`);
  process.stdout.write(`defining=${defs.map((e) => e.name).join(", ") || "(none)"}\n`);
  process.stdout.write(`reexports=${file.exports.filter((e) => e.reexport).length}\n`);
  process.stdout.write("--- first 40 lines ---\n");
  process.stdout.write(firstLines(file.rel));
  process.stdout.write("\n--- defining symbols ---\n");
  for (const exp of defs) {
    process.stdout.write(
      `#${exp.name} kind=${exp.kind} prefix=${exp.prefix || ""} fields=${(exp.fields || []).join(",")} body=${(exp.bodyIds || []).join(",")}\n`,
    );
    if (exp.comment) process.stdout.write(`  comment=${exp.comment}\n`);
  }
}
