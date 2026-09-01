#!/usr/bin/env node
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyLayer, moduleOf, reqsFor } from "./catalog.mjs";
import { findDefiningAuthored, loadAuthored } from "./io.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const facts = JSON.parse(readFileSync(join(ROOT, "scripts/source-inventory/facts.json"), "utf8"));
const authored = loadAuthored(join(ROOT, "scripts/source-inventory/authored"));

function reqOf(rel, val) {
  if (val && Object.prototype.hasOwnProperty.call(val, "req")) return val.req ?? [];
  return reqsFor(rel);
}

const overlay = {};
for (const [key, val] of Object.entries(authored)) {
  if (!val?.talk) continue;
  const rel = key.split("#")[0];
  overlay[key] = {
    talk: val.talk,
    layer: val.layer || classifyLayer(rel),
    req: reqOf(rel, val),
  };
}

let derived = 0;
let skipped = 0;
for (const file of facts) {
  for (const exp of file.exports) {
    if (!exp.reexport) continue;
    const key = `${file.rel}#${exp.name}`;
    if (overlay[key]) continue;
    const defining = findDefiningAuthored(file.rel, exp.reexport, exp.name, facts, overlay);
    if (!defining?.talk) {
      skipped += 1;
      continue;
    }
    overlay[key] = {
      talk: `从 ${exp.reexport} 再导出：${defining.talk}`,
      layer: classifyLayer(file.rel),
      req: defining.req ?? [],
    };
    derived += 1;
  }
}

const byModule = new Map();
for (const [key, val] of Object.entries(overlay)) {
  const rel = key.split("#")[0];
  const mod = moduleOf(rel);
  if (!byModule.has(mod)) byModule.set(mod, {});
  byModule.get(mod)[key] = val;
}

const outDir = join(ROOT, "scripts/source-inventory/overlays");
mkdirSync(outDir, { recursive: true });
for (const name of readdirSync(outDir).filter((n) => n.endsWith(".json"))) {
  unlinkSync(join(outDir, name));
}
let keys = 0;
for (const [mod, bag] of byModule) {
  writeFileSync(join(outDir, `${mod}.json`), JSON.stringify(bag));
  keys += Object.keys(bag).length;
}
process.stdout.write(
  `overlays modules=${byModule.size} keys=${keys} authored=${Object.keys(authored).length} reexportDerived=${derived} reexportSkipped=${skipped}\n`,
);
