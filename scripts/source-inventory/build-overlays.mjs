#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyLayer, HELPERS, moduleOf, pickFactToken, reqsFor, WHO } from "./catalog.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const facts = JSON.parse(readFileSync(join(ROOT, "scripts/source-inventory/facts.json"), "utf8"));
const authored = JSON.parse(readFileSync(join(ROOT, "scripts/source-inventory/authored.json"), "utf8"));

function whoOf(rel) {
  return WHO[moduleOf(rel)] || "SDK 内部模块互相调用时";
}

function isEnglishOnly(text) {
  if (!text) return false;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  return cjk === 0 && latin > 12;
}

function layerJob(rel) {
  const layer = classifyLayer(rel);
  if (layer === "composition") return "只装配，不当数据写手";
  if (layer === "Domain") return "只放规则，不发网不写盘";
  if (layer === "Application") return "编排一次用例";
  if (layer === "Port") return "规定外部必须提供什么";
  if (layer === "Adapter/Host") return "对接真实外部系统，密钥不回 App";
  if (layer === "testing") return "测试替身，不能证明真电脑安全";
  if (layer === "Public facade") return "给 App 的公开入口";
  return "落地本层能力";
}

function composeTalk(rel, symbol) {
  const who = whoOf(rel);
  const file = facts.find((f) => f.rel === rel);
  if (!file) return "";
  if (!symbol) {
    const token = pickFactToken(file.bodyIds, [], "");
    const comment = isEnglishOnly(file.comment) ? "" : file.comment;
    const loc = rel.split("/").slice(-2).join("/");
    const first = file.exports[0]?.name;
    if (comment && token && first) return `${who}，${comment} ${loc} 这份源码用到 ${token}，公开出口是 ${first}。`;
    if (comment && token) return `${who}，${comment} ${loc} 这份源码用到 ${token}。`;
    if (token && first) return `${who}，${loc} 这份源码用到 ${token}，公开出口是 ${first}。`;
    if (token) return `${who}，${loc} 这份源码用到 ${token}。`;
    if (comment) return `${who}，${comment}`;
    return first ? `${who}，公开出口从 ${first} 开始。` : `${who}，把同目录实现收口。`;
  }
  const fact = file.exports.find((e) => e.name === symbol.name);
  if (!fact) return "";
  const token = pickFactToken(fact.bodyIds, fact.fields, fact.reexport) || pickFactToken(file.bodyIds, [], "");
  const prefix = fact.prefix;
  const comment = isEnglishOnly(fact.comment) ? "" : fact.comment;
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
  if (prefix === "create" && token) {
    return `${who}，${symbol.name} 做出 ${token} 能用的入口。`;
  }
  if (prefix === "validate" && token) {
    return `${who}，${symbol.name} 检查输入合不合法，用 ${token} 判定。`;
  }
  if (fact.reexport) {
    return `${who}，调用方从这里拿到 ${symbol.name}，实现写在 ${fact.reexport}。`;
  }
  const useful = fact.fields.filter((field) => !HELPERS.has(field) && !field.startsWith("_") && field.length > 2);
  if (useful.length) {
    return `${who}，${symbol.name} 规定 ${useful.slice(0, 5).join("、")} 这些字段怎么填。`;
  }
  if (comment && token) return `${who}，${symbol.name}：${comment} 源码用到 ${token}。`;
  if (token) return `${who}，${symbol.name} 按源码里的 ${token} 往下走。`;
  return `${who}，${symbol.name} 把这次调用交给同目录实现。`;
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
