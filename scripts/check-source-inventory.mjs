#!/usr/bin/env node
// Enumerate production .ts/.rs under packages and crates src trees
// (or Archive/ after the source move) and assert every path appears in
// docs/product/end-to-end-source-map.md with per-file and per-symbol 人话.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
export const INVENTORY_REL = "docs/product/end-to-end-source-map.md";
export const INVENTORY_PATH = join(ROOT, INVENTORY_REL);

const LIVE_ROOTS = [
  "packages/sdk/src",
  "packages/adeptify-compat/src",
  "crates/prologue-host-contract/src",
  "crates/prologue-host-tauri/src",
  "crates/prologue-storage/src",
];

const SAMPLE_NEEDLES = [
  "/composition/",
  "/src/model/",
  "/src/function/",
  "/src/session/",
  "/src/host/",
  "crates/prologue-host-tauri/",
];

const LAYERS = [
  "Public facade",
  "Domain",
  "Application",
  "Port",
  "Adapter/Host",
  "composition",
  "testing",
];

const ALLOWED_LATIN = new Set([
  "app", "sdk", "runtime", "host", "openai", "anthropic", "tauri", "sqlite", "mcp",
  "function", "agent", "skill", "tool", "session", "json", "http", "sql", "api",
  "claude", "cas", "ttl", "item04", "product", "sha", "sha256", "dns", "tls",
  "chat", "completions", "messages",
]);

const BANNED_LATIN = /\b(repository|validation|wire)\b/i;

const SPRAY_SETS = [
  ["M-01", "M-02", "M-03", "M-04", "M-05", "M-06", "M-07", "M-08"],
  ["S-01", "S-02", "S-03", "S-04", "S-05", "S-06", "S-07", "S-08"],
  ["R-02", "R-03", "R-04", "H-01", "H-04", "H-07"],
  ["ADM-01", "ADM-02", "ADM-03", "ADM-04", "ADM-05", "ADM-06", "ADM-07", "ADM-08", "ADM-09", "ADM-10"],
];

const KIND_TEMPLATES = [
  "形状说明。它规定数据或接口长什么样，自己不干活。",
  "工厂。调用方用它把零件装成能用的对象，而不是自己去拼内部结构。",
  "函数。调用它才会发生对应行为。",
  "相对这个文件的职责：",
  "它只描述形状，不发网、不写盘",
  "自己不实现新逻辑",
  "不直接 new 内部结构",
  "用这个文件",
];

function walkFiles(absDir, acc) {
  if (!existsSync(absDir)) return;
  for (const name of readdirSync(absDir)) {
    if (name === "node_modules") continue;
    const target = join(absDir, name);
    const st = statSync(target);
    if (st.isDirectory()) walkFiles(target, acc);
    else if (st.isFile() && (name.endsWith(".ts") || name.endsWith(".rs"))) acc.push(target);
  }
}

function originalPath(abs, root) {
  const rel = relative(root, abs).replaceAll("\\", "/");
  return rel.startsWith("Archive/") ? rel.slice("Archive/".length) : rel;
}

export function collectProductionSourceFiles(root = ROOT) {
  const files = new Set();
  for (const prefix of ["", "Archive/"]) {
    for (const live of LIVE_ROOTS) {
      const found = [];
      walkFiles(join(root, prefix + live), found);
      for (const abs of found) files.add(originalPath(abs, root));
    }
  }
  return [...files].sort();
}

function filenameTokens(rel) {
  const stem = rel.split("/").pop()?.replace(/\.(ts|rs)$/, "") ?? "";
  return stem.split(/[-_.]/).filter((token) => token && !["v1", "m2", "m3", "ts", "rs", "js"].includes(token.toLowerCase()));
}

function leftoverLatin(talk) {
  if (BANNED_LATIN.test(talk)) return true;
  if (/「[a-z0-9]{1,16}」/i.test(talk)) return true;
  return false;
}

function isFilenameDictionary(rel, talk) {
  if (talk.includes("这个文件负责「")) return true;
  if (talk.includes("用这个文件")) return true;
  const tokens = filenameTokens(rel);
  if (tokens.length === 0) return false;
  const latin = tokens.filter(
    (token) => token.length >= 4 && /^[A-Za-z]+$/.test(token) && !ALLOWED_LATIN.has(token.toLowerCase()),
  );
  const hits = latin.filter((token) => talk.toLowerCase().includes(token.toLowerCase()));
  if (latin.length >= 2 && hits.length === latin.length) return true;
  return false;
}

function parseReqIds(req) {
  if (!req || req === "未对应") return [];
  return req.split("、").map((id) => id.trim()).filter(Boolean);
}

function isSpray(ids) {
  if (ids.length >= 5) return true;
  const set = new Set(ids);
  return SPRAY_SETS.some((spray) => spray.filter((id) => set.has(id)).length >= 5);
}

export function parseInventorySections(markdown) {
  const parts = markdown.split(/^#### 文件 `/m).slice(1);
  return parts.map((part) => {
    const tick = part.indexOf("`");
    const rel = part.slice(0, tick);
    const rest = part.slice(tick + 1);
    const header = rest.split(/^##### /m)[0];
    const talk = /^- 作用：(.+)$/m.exec(header)?.[1]?.trim() ?? "";
    const layer = /^- 架构层：(.+)$/m.exec(header)?.[1]?.trim() ?? "";
    const req = /^- 需求：(.+)$/m.exec(header)?.[1]?.trim() ?? "";
    const symbols = rest.split(/^##### 符号 `/m).slice(1).map((chunk) => {
      const name = chunk.slice(0, chunk.indexOf("`"));
      const symbolTalk = /^- 作用：(.+)$/m.exec(chunk)?.[1]?.trim() ?? "";
      return { name, talk: symbolTalk };
    });
    return { rel, talk, layer, req, symbols };
  });
}

export function inspectInventory(input) {
  const root = input?.root ?? ROOT;
  const inventoryPath = input?.inventoryPath ?? join(root, INVENTORY_REL);
  const errors = [];
  if (!existsSync(inventoryPath)) {
    return { ok: false, files: [], missing: [], errors: [`missing inventory ${INVENTORY_REL}`], sampled: 0 };
  }
  const markdown = readFileSync(inventoryPath, "utf8");
  const files = collectProductionSourceFiles(root);
  const missing = files.filter((rel) => !markdown.includes("`" + rel + "`"));
  const packages = [
    "packages/sdk",
    "packages/adeptify-compat",
    "crates/prologue-host-contract",
    "crates/prologue-host-tauri",
    "crates/prologue-storage",
  ];
  for (const pkg of packages) {
    if (!markdown.includes("### `" + pkg + "`")) errors.push(`package heading missing for ${pkg}`);
  }
  if (!/Public facade/.test(markdown) || !/Domain/.test(markdown) || !/Application/.test(markdown)) {
    errors.push("inventory missing architecture layer names");
  }
  if (!/R-01/.test(markdown)) errors.push("inventory never cites R-01");
  if (!markdown.includes("- 需求：未对应")) errors.push("zero 未对应; mapping looks like module spray");

  const sections = parseInventorySections(markdown);
  const byRel = new Map(sections.map((section) => [section.rel, section]));
  let sampled = 0;

  for (const rel of files) {
    const section = byRel.get(rel);
    if (!section) continue;
    const sampledFile = SAMPLE_NEEDLES.some((needle) => rel.includes(needle));
    if (sampledFile) sampled += 1;
    if (!section.talk) errors.push(`file missing 作用: ${rel}`);
    else {
      const stem = rel.split("/").pop()?.replace(/\.(ts|rs)$/, "") ?? "";
      if (section.talk === stem || section.talk === rel) errors.push(`file 作用 is only a symbol name: ${rel}`);
      if (isFilenameDictionary(rel, section.talk)) errors.push(`file 作用 is filename-token dictionary: ${rel}`);
      if (leftoverLatin(section.talk)) errors.push(`file 作用 has leftover English stem: ${rel}`);
      if (sampledFile && section.talk.length < 20) errors.push(`sampled file 作用 too thin: ${rel}`);
      if (KIND_TEMPLATES.some((template) => section.talk.includes(template))) {
        errors.push(`file 作用 is kind-template: ${rel}`);
      }
      if (sampledFile && section.talk.includes("靠它")) {
        errors.push(`sampled file 作用 still uses 靠它+stem template: ${rel}`);
      }
    }
    if (!LAYERS.includes(section.layer)) errors.push(`file bad layer '${section.layer}': ${rel}`);
    if (!section.req) errors.push(`file missing 需求: ${rel}`);
    else if (isSpray(parseReqIds(section.req))) errors.push(`file 需求 is whole-module spray: ${rel} -> ${section.req}`);
    if (rel.endsWith("dispatch_fence.rs") && parseReqIds(section.req).includes("H-03")) {
      errors.push(`substring-false ID: ${rel} tagged H-03 from patch_ inside dispatch_fence`);
    }
    if (rel.endsWith("dispatch_fence.rs") && section.req !== "未对应" && !parseReqIds(section.req).includes("A-12")) {
      errors.push(`dispatch_fence must map to A-12 or 未对应, got ${section.req}`);
    }
    const seen = new Map();
    for (const symbol of section.symbols) {
      if (!symbol.talk) errors.push(`symbol missing 作用: ${rel} ${symbol.name}`);
      if (KIND_TEMPLATES.some((template) => symbol.talk.includes(template))) {
        errors.push(`symbol 作用 is kind-template: ${rel} ${symbol.name}`);
      }
      if (symbol.talk === section.talk) errors.push(`symbol 作用 copies file 作用: ${rel} ${symbol.name}`);
      if (leftoverLatin(symbol.talk)) errors.push(`symbol 作用 has leftover English stem: ${rel} ${symbol.name}`);
      const previous = seen.get(symbol.talk);
      if (previous) errors.push(`identical sibling 作用: ${rel} ${previous} vs ${symbol.name}`);
      else seen.set(symbol.talk, symbol.name);
    }
  }

  return {
    ok: missing.length === 0 && errors.length === 0 && files.length > 0,
    files,
    missing,
    errors,
    sampled,
    inventoryBytes: markdown.length,
  };
}

export function formatInventoryReport(result) {
  const lines = [
    `inventory=${INVENTORY_REL}`,
    `files=${result.files.length}`,
    `missing=${result.missing.length}`,
    `sampled=${result.sampled}`,
    `errors=${result.errors.length}`,
    `ok=${result.ok}`,
  ];
  for (const rel of result.missing) lines.push(`MISSING ${rel}`);
  for (const err of result.errors) lines.push(`ERROR ${err}`);
  return lines.join("\n") + "\n";
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = inspectInventory();
  process.stdout.write(formatInventoryReport(result));
  if (!result.ok) process.exit(1);
}
