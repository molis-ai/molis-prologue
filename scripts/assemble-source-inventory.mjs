#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGES, moduleOf } from "./source-inventory/catalog.mjs";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const facts = JSON.parse(readFileSync(join(ROOT, "scripts/source-inventory/facts.json"), "utf8"));
const overlayDir = join(ROOT, "scripts/source-inventory/overlays");
const overlays = {};
for (const name of readdirSync(overlayDir).filter((n) => n.endsWith(".json"))) {
  Object.assign(overlays, JSON.parse(readFileSync(join(overlayDir, name), "utf8")));
}

function reqText(req) {
  return req && req.length ? req.join("、") : "未对应";
}

function pkgOf(rel) {
  if (rel.startsWith("packages/sdk/")) return "packages/sdk";
  if (rel.startsWith("packages/adeptify-compat/")) return "packages/adeptify-compat";
  if (rel.includes("prologue-host-contract")) return "crates/prologue-host-contract";
  if (rel.includes("prologue-host-tauri")) return "crates/prologue-host-tauri";
  return "crates/prologue-storage";
}

const lines = [
  "# 现役实现端到端梳理",
  "",
  "这份文档用人话说明：每个生产包、每个生产源文件、每个对外类型或工厂是干什么的，落在哪一层，对上哪条需求。",
  "",
  "对照源只有 `docs/product/requirements.md` 的 §5 ID，以及 `docs/product/architecture.md` 的分层。分层只用：Public facade、Domain、Application、Port、Adapter/Host、composition、testing。对不上需求就写「未对应」，不新造 ID。",
  "",
  "作用来自 Archive 源码事实（注释、字段、正文标识符、函数前缀）和 overlay。路径按原生产位置写；实现源码已在 Archive。",
  "",
  "## 每个包在干什么",
  "",
];
for (const [name, talk] of PACKAGES) {
  lines.push(`### \`${name}\``, "", talk, "");
}
lines.push("## 文件和对外符号", "");

let current = "";
let unmapped = 0;
let symbols = 0;
for (const file of facts) {
  const pkg = pkgOf(file.rel);
  if (pkg !== current) {
    current = pkg;
    lines.push(`### 包 \`${pkg}\` 的文件`, "");
  }
  const fileOv = overlays[file.rel];
  if (!fileOv || !fileOv.talk) throw new Error(`missing overlay ${file.rel}`);
  if (!fileOv.req || fileOv.req.length === 0) unmapped += 1;
  lines.push(
    `#### 文件 \`${file.rel}\``,
    "",
    `- 作用：${fileOv.talk}`,
    `- 架构层：${fileOv.layer}`,
    `- 需求：${reqText(fileOv.req)}`,
    "",
  );
  if (!file.exports.length) {
    lines.push("这个文件没有对外类型或工厂。它给同目录其它文件用。", "");
    continue;
  }
  for (const exp of file.exports) {
    symbols += 1;
    const key = `${file.rel}#${exp.name}`;
    const ov = overlays[key];
    if (!ov || !ov.talk) throw new Error(`missing overlay ${key}`);
    lines.push(
      `##### 符号 \`${exp.name}\`（${exp.kind}）`,
      "",
      `- 作用：${ov.talk}`,
      `- 架构层：${ov.layer}`,
      `- 需求：${reqText(ov.req)}`,
      "",
    );
  }
}
lines.push("## 统计", "", `- 生产源文件：${facts.length}`, `- 对外符号：${symbols}`, `- 整文件标未对应：${unmapped}`, "");
const dest = join(ROOT, "docs/product/end-to-end-source-map.md");
writeFileSync(dest, lines.join("\n") + "\n");
process.stdout.write(`assembled ${dest} files=${facts.length} symbols=${symbols}\n`);
