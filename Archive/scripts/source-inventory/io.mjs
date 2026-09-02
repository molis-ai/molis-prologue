import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export function loadAuthored(authoredDir) {
  const bag = {};
  if (!authoredDir || !existsSync(authoredDir)) return bag;
  const names = readdirSync(authoredDir)
    .filter((name) => name.endsWith(".json"))
    .sort();
  for (const name of names) {
    Object.assign(bag, JSON.parse(readFileSync(join(authoredDir, name), "utf8")));
  }
  return bag;
}

export function resolveReexport(fromRel, spec) {
  if (!spec) return "";
  const path = spec.replace(/\.js$/, ".ts");
  const dir = dirname(fromRel).replaceAll("\\", "/");
  const parts = `${dir}/${path}`.split("/");
  const stack = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

function sharedPrefix(a, b) {
  const left = a.split("/");
  const right = b.split("/");
  let n = 0;
  while (n < left.length && n < right.length && left[n] === right[n]) n += 1;
  return n;
}

export function findDefiningAuthored(fromRel, spec, name, facts, authored, depth = 0) {
  if (!name || depth > 8) return null;
  const targetRel = resolveReexport(fromRel, spec);
  const key = `${targetRel}#${name}`;
  const file = facts.find((f) => f.rel === targetRel);
  const exp = file?.exports.find((e) => e.name === name);
  if (exp && !exp.reexport && authored[key]?.talk) return authored[key];
  if (exp?.reexport) {
    const nested = findDefiningAuthored(targetRel, exp.reexport, name, facts, authored, depth + 1);
    if (nested) return nested;
  }
  const hits = [];
  for (const fact of facts) {
    const found = fact.exports.find((e) => e.name === name && !e.reexport);
    if (!found) continue;
    const hit = authored[`${fact.rel}#${name}`];
    if (hit?.talk) hits.push({ rel: fact.rel, val: hit });
  }
  if (!hits.length) return authored[key] ?? null;
  if (hits.length === 1) return hits[0].val;
  hits.sort((a, b) => sharedPrefix(fromRel, b.rel) - sharedPrefix(fromRel, a.rel));
  return hits[0].val;
}
