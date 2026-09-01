#!/usr/bin/env node
// Coverage gates for the source map: path coverage, overlay keys, source facts,
// prefix-verb invert, uniqueness padding, and repeated sentence frames.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WHO, moduleOf } from "./source-inventory/catalog.mjs";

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

const VP1 = ["/composition/", "/src/model/", "/src/function/", "/src/session/", "/src/host/", "crates/prologue-host-tauri/"];
const LAYERS = ["Public facade", "Domain", "Application", "Port", "Adapter/Host", "composition", "testing"];
const NEGATE = /^(invalidate|revoke|delete|cancel)/i;
const NEGATE_TALK = /作废|取消|删|收回|失效/;
const FRAME_LIMIT = 20;
const BANNED_PHRASES = [
  "完成主路径",
  "装配入口，源码接到",
  "这份数据要带",
  "再交出去",
  "关键标识",
  "创建可用对象，闭包抓住",
  "用来描述这份形状",
  "完成自己的步骤",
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

function loadOverlays(overlayDir) {
  const bag = {};
  if (!overlayDir || !existsSync(overlayDir)) return bag;
  for (const name of readdirSync(overlayDir).filter((n) => n.endsWith(".json"))) {
    Object.assign(bag, JSON.parse(readFileSync(join(overlayDir, name), "utf8")));
  }
  return bag;
}

function loadFacts(factsPath) {
  if (!factsPath || !existsSync(factsPath)) return [];
  return JSON.parse(readFileSync(factsPath, "utf8"));
}

function stemTokens(rel) {
  const stem = rel.split("/").pop().replace(/\.(ts|rs)$/, "");
  return new Set(stem.split(/[-_.]/).filter(Boolean).map((t) => t.toLowerCase()));
}

function stripFrame(talk, rel, _symbolName) {
  let s = talk;
  const who = WHO[moduleOf(rel)];
  if (who) s = s.split(who).join("");
  return s.replace(/\s+/g, " ").trim();
}

export function inspectInventory(input = {}) {
  const root = input.root ?? ROOT;
  const inventoryPath = input.inventoryPath ?? join(root, INVENTORY_REL);
  const overlayDir = input.overlayDir ?? join(root, "scripts/source-inventory/overlays");
  const factsPath = input.factsPath ?? join(root, "scripts/source-inventory/facts.json");
  const errors = [];
  if (!existsSync(inventoryPath)) {
    return { ok: false, files: [], missing: [], errors: [`missing inventory ${INVENTORY_REL}`], sampled: 0 };
  }
  const markdown = readFileSync(inventoryPath, "utf8");
  const files = collectProductionSourceFiles(root);
  const missing = files.filter((rel) => !markdown.includes("`" + rel + "`"));
  for (const pkg of ["packages/sdk", "packages/adeptify-compat", "crates/prologue-host-contract", "crates/prologue-host-tauri", "crates/prologue-storage"]) {
    if (!markdown.includes("### `" + pkg + "`")) errors.push(`package heading missing for ${pkg}`);
  }
  if (!/Public facade/.test(markdown) || !/Domain/.test(markdown)) errors.push("inventory missing architecture layer names");
  if (!/R-01/.test(markdown)) errors.push("inventory never cites R-01");

  const overlays = loadOverlays(overlayDir);
  const facts = loadFacts(factsPath);
  const factByRel = new Map(facts.map((f) => [f.rel, f]));
  const sections = parseInventorySections(markdown);
  const byRel = new Map(sections.map((s) => [s.rel, s]));
  const frames = new Map();
  let sampled = 0;

  if (markdown.includes("同文件里第")) errors.push("uniqueness padding 同文件里第 still present");

  for (const rel of files) {
    if (!overlays[rel]) errors.push(`overlay miss file ${rel}`);
    const section = byRel.get(rel);
    if (!section) continue;
    const vp1 = VP1.some((n) => rel.includes(n));
    if (vp1) sampled += 1;
    if (!LAYERS.includes(section.layer)) errors.push(`file bad layer ${rel}`);
    if (!section.talk) errors.push(`file missing 作用 ${rel}`);
    if (section.talk.includes("同文件里第")) errors.push(`uniqueness padding ${rel}`);
    for (const phrase of BANNED_PHRASES) {
      if (section.talk.includes(phrase)) errors.push(`banned phrase ${JSON.stringify(phrase)} in file ${rel}`);
    }
    if (isEnglishCommentOnly(section.talk)) errors.push(`English-comment-only 作用 file ${rel}`);
    const siblingTalks = new Map();
    const fileFact = factByRel.get(rel);
    if (vp1 && fileFact) {
      const tokens = fileFact.bodyIds.filter((id) => !stemTokens(rel).has(id.toLowerCase()));
      if (tokens.length && !tokens.some((id) => section.talk.includes(id))) {
        errors.push(`source-fact miss file ${rel}`);
      }
    }
    const fileFrame = stripFrame(section.talk, rel, "");
    frames.set(fileFrame, (frames.get(fileFrame) ?? 0) + 1);
    for (const symbol of section.symbols) {
      const key = `${rel}#${symbol.name}`;
      if (!overlays[key]) errors.push(`overlay miss symbol ${key}`);
      if (!symbol.talk) errors.push(`symbol missing 作用 ${key}`);
      if (symbol.talk.includes("同文件里第")) errors.push(`uniqueness padding ${key}`);
      for (const phrase of BANNED_PHRASES) {
        if (symbol.talk.includes(phrase)) errors.push(`banned phrase ${JSON.stringify(phrase)} in ${key}`);
      }
      if (isEnglishCommentOnly(symbol.talk)) errors.push(`English-comment-only 作用 ${key}`);
      const prev = siblingTalks.get(symbol.talk);
      if (prev) errors.push(`identical sibling 作用: ${rel} ${prev} vs ${symbol.name}`);
      else siblingTalks.set(symbol.talk, symbol.name);
      if (NEGATE.test(symbol.name)) {
        if (!NEGATE_TALK.test(symbol.talk)) errors.push(`prefix-verb invert ${key}`);
        if (/绑到这次调用/.test(symbol.talk) || (/绑/.test(symbol.talk) && /invalidate/i.test(symbol.name) && !NEGATE_TALK.test(symbol.talk))) {
          errors.push(`suffix-template invert ${key}`);
        }
      }
      if (vp1 && fileFact) {
        const exp = fileFact.exports.find((e) => e.name === symbol.name);
        const tokens = [...(exp?.bodyIds ?? []), ...(exp?.fields ?? []), exp?.reexport, ...fileFact.bodyIds]
          .filter(Boolean)
          .filter((id) => !stemTokens(rel).has(String(id).toLowerCase()));
        if (tokens.length && !tokens.some((id) => symbol.talk.includes(id))) {
          errors.push(`source-fact miss symbol ${key}`);
        }
      }
      const frame = stripFrame(symbol.talk, rel, symbol.name);
      frames.set(frame, (frames.get(frame) ?? 0) + 1);
    }
  }

  for (const [frame, count] of frames) {
    if (count >= FRAME_LIMIT && frame.length > 8) {
      errors.push(`frame cluster x${count}: ${frame.slice(0, 80)}`);
    }
  }

  if (relHasDispatchFence(files, byRel, errors)) {
    // helper below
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

function isEnglishCommentOnly(talk) {
  const cjk = (talk.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latin = (talk.match(/[A-Za-z]/g) ?? []).length;
  return cjk < 8 && latin > 24;
}

function relHasDispatchFence(files, byRel, errors) {
  const rel = files.find((f) => f.endsWith("dispatch_fence.rs"));
  if (!rel) return false;
  const section = byRel.get(rel);
  if (section && section.req.includes("H-03")) errors.push(`substring-false ID: ${rel} tagged H-03`);
  if (section && section.req !== "未对应" && !section.req.includes("A-12")) {
    errors.push(`dispatch_fence must map to A-12, got ${section.req}`);
  }
  return true;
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
  for (const err of result.errors.slice(0, 80)) lines.push(`ERROR ${err}`);
  if (result.errors.length > 80) lines.push(`ERROR … ${result.errors.length - 80} more`);
  return lines.join("\n") + "\n";
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = inspectInventory();
  process.stdout.write(formatInventoryReport(result));
  if (!result.ok) process.exit(1);
}
