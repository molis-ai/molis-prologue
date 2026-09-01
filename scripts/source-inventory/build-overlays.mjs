#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyLayer, HELPERS, moduleOf, pickFactToken, reqsFor, WHO } from "./catalog.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const facts = JSON.parse(readFileSync(join(ROOT, "scripts/source-inventory/facts.json"), "utf8"));
const authored = JSON.parse(readFileSync(join(ROOT, "scripts/source-inventory/authored.json"), "utf8"));

function whoOf(rel) {
  return WHO[moduleOf(rel)] || "SDK 内部协作时";
}

function composeTalk(rel, symbol) {
  const who = whoOf(rel);
  const file = facts.find((f) => f.rel === rel);
  if (!file) return "";
  if (!symbol) {
    const token = pickFactToken(file.bodyIds, [], "");
    if (file.comment && token) return `${who}，${file.comment} 源码标识 ${token}。`;
    if (token) return `${who}，文件 ${rel.split("/").pop()} 源码通过 ${token} 完成主路径。`;
    if (file.comment) return `${who}，${file.comment}`;
    const first = file.exports[0]?.name;
    return first
      ? `${who}，这个文件把 ${first} 等能力收口再交出去。`
      : `${who}，这个文件把同目录已经写好的能力收口再交出去。`;
  }
  const fact = file.exports.find((e) => e.name === symbol.name);
  if (!fact) return "";
  const token = pickFactToken(fact.bodyIds, fact.fields, fact.reexport) || pickFactToken(file.bodyIds, [], "");
  const prefix = fact.prefix;
  if (prefix === "invalidate" || prefix === "revoke") {
    return token
      ? `${who}，${symbol.name} 让已经生效的能力失效。源码用 ${token} 从可用集合里拿掉。`
      : `${who}，${symbol.name} 让已经生效的能力失效。`;
  }
  if (prefix === "delete" || prefix === "purge" || prefix === "destroy") {
    return token ? `${who}，${symbol.name} 删掉这份东西。源码用 ${token} 落地。` : `${who}，${symbol.name} 删掉这份东西。`;
  }
  if (prefix === "cancel") {
    return token ? `${who}，${symbol.name} 取消这次动作。源码用 ${token} 落地。` : `${who}，${symbol.name} 取消这次动作。`;
  }
  if (fact.fields.length) {
    const useful = fact.fields.filter((field) => !HELPERS.has(field) && !field.startsWith("_") && field.length > 2);
    if (useful.length) {
      return `${who}，${symbol.name} 这份数据要带 ${useful.slice(0, 5).join("、")}。`;
    }
  }
  if (fact.reexport) {
    return `${who}，把 ${symbol.name} 从 ${fact.reexport} 再交出去。`;
  }
  if (fact.comment && token) return `${who}，${fact.comment} 源码标识 ${token}。`;
  if (prefix === "create" && token) return `${who}，${symbol.name} 装配入口，源码接到 ${token}。`;
  if (prefix === "validate" && token) return `${who}，${symbol.name} 检查输入合不合法。源码用 ${token} 判定。`;
  if (token) return `${who}，${symbol.name} 源码通过 ${token} 完成这一步。`;
  if (symbol?.name) return `${who}，把 ${symbol.name} 交给同目录实现，这里只做转发。`;
  return `${who}，把公开出口交给同目录实现，这里只做转发。`;
}

function entry(rel, symbolName, symbol) {
  const key = symbolName ? `${rel}#${symbolName}` : rel;
  if (authored[key]) return authored[key];
  const talk = composeTalk(rel, symbol);
  const layer = classifyLayer(rel);
  const req = reqsFor(rel);
  return { talk, layer, req };
}

const byModule = new Map();
for (const file of facts) {
  const mod = moduleOf(file.rel);
  if (!byModule.has(mod)) byModule.set(mod, {});
  const bag = byModule.get(mod);
  bag[file.rel] = entry(file.rel, "", null);
  for (const exp of file.exports) {
    bag[`${file.rel}#${exp.name}`] = entry(file.rel, exp.name, exp);
  }
}

const outDir = join(ROOT, "scripts/source-inventory/overlays");
mkdirSync(outDir, { recursive: true });
let keys = 0;
let empty = 0;
for (const [mod, bag] of byModule) {
  writeFileSync(join(outDir, `${mod}.json`), JSON.stringify(bag));
  keys += Object.keys(bag).length;
  empty += Object.values(bag).filter((v) => !v.talk).length;
}
process.stdout.write(`overlays modules=${byModule.size} keys=${keys} emptyTalk=${empty}\n`);
