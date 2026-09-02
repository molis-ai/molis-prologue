#!/usr/bin/env node
// Walk Archive production src and record per-file / per-export source facts.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const ARCHIVE_ROOTS = [
  "Archive/packages/sdk/src",
  "Archive/packages/adeptify-compat/src",
  "Archive/crates/prologue-host-contract/src",
  "Archive/crates/prologue-host-tauri/src",
  "Archive/crates/prologue-storage/src",
];

const TS_FN = /^export\s+(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const TS_CLASS = /^export\s+(?:abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const TS_TYPE = /^export\s+type\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const TS_IFACE = /^export\s+interface\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const TS_ENUM = /^export\s+enum\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const TS_CONST = /^export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const TS_BRACE = /^export\s+(?:type\s+)?\{([^}]+)\}/gm;
const TS_STAR = /^export\s+\*\s+from\s+["']([^"']+)["']/gm;
const RS_FN = /^pub\s+(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const RS_STRUCT = /^pub\s+struct\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const RS_ENUM = /^pub\s+enum\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const RS_TRAIT = /^pub\s+trait\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const RS_TYPE = /^pub\s+type\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const RS_CONST = /^pub\s+const\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
const RS_STATIC = /^pub\s+static\s+([A-Za-z_][A-Za-z0-9_]*)/gm;

const PREFIXES = [
  "invalidate", "revoke", "delete", "cancel", "destroy", "purge",
  "create", "validate", "decode", "encode", "prepare", "execute",
  "inspect", "persist", "commit", "bind", "attach", "register",
  "project", "freeze", "issue", "authorize", "recover", "reconcile",
  "settle", "compile", "assert", "reduce", "parse", "classify",
];

function walk(abs, acc) {
  if (!existsSync(abs)) return;
  for (const name of readdirSync(abs)) {
    if (name === "node_modules") continue;
    const target = join(abs, name);
    const st = statSync(target);
    if (st.isDirectory()) walk(target, acc);
    else if (st.isFile() && (name.endsWith(".ts") || name.endsWith(".rs"))) acc.push(target);
  }
}

function originalRel(abs) {
  const rel = relative(ROOT, abs).replaceAll("\\", "/");
  return rel.startsWith("Archive/") ? rel.slice("Archive/".length) : rel;
}

function filenameStemTokens(rel) {
  const stem = rel.split("/").pop().replace(/\.(ts|rs)$/, "");
  return new Set(stem.split(/[-_.]/).filter(Boolean).map((t) => t.toLowerCase()));
}

function leadingComment(text) {
  const jsdoc = text.match(/^\s*\/\*\*([\s\S]*?)\*\//);
  if (jsdoc) {
    const line = jsdoc[1].split("\n").map((l) => l.replace(/^\s*\*\s?/, "").trim()).find((l) => l && !l.startsWith("@"));
    if (line) return line.slice(0, 180);
  }
  const rust = [...text.matchAll(/^\s*\/\/[/!]+\s*(.+)$/gm)].map((m) => m[1].trim()).filter(Boolean);
  if (rust[0]) return rust[0].slice(0, 180);
  const line = text.match(/^\s*\/\/\s+(.+)$/m);
  return line ? line[1].slice(0, 180) : "";
}

function parseBrace(inner) {
  const out = [];
  for (const raw of inner.split(",")) {
    let item = raw.trim().replace(/,$/, "");
    if (!item || item === "...") continue;
    item = item.replace(/^type\s+/, "").replace(/^default\s+/, "");
    if (item.includes(" as ")) item = item.split(" as ").pop().trim();
    const name = item.split(/\s+/).pop()?.replace(/[{}]/g, "");
    if (name && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) out.push(name);
  }
  return out;
}

function extractExports(text, ext) {
  const found = [];
  const add = (name, kind) => {
    if (!found.some((x) => x.name === name && x.kind === kind)) found.push({ name, kind });
  };
  if (ext === ".ts") {
    for (const m of text.matchAll(TS_FN)) add(m[1], "function");
    for (const m of text.matchAll(TS_CLASS)) add(m[1], "class");
    for (const m of text.matchAll(TS_TYPE)) add(m[1], "type");
    for (const m of text.matchAll(TS_IFACE)) add(m[1], "interface");
    for (const m of text.matchAll(TS_ENUM)) add(m[1], "enum");
    for (const m of text.matchAll(TS_CONST)) add(m[1], "const");
    for (const m of text.matchAll(TS_BRACE)) for (const n of parseBrace(m[1])) add(n, "reexport");
    for (const m of text.matchAll(TS_STAR)) add("*", "reexport");
  } else {
    for (const m of text.matchAll(RS_FN)) add(m[1], "function");
    for (const m of text.matchAll(RS_STRUCT)) add(m[1], "class");
    for (const m of text.matchAll(RS_ENUM)) add(m[1], "enum");
    for (const m of text.matchAll(RS_TRAIT)) add(m[1], "interface");
    for (const m of text.matchAll(RS_TYPE)) add(m[1], "type");
    for (const m of text.matchAll(RS_CONST)) add(m[1], "const");
    for (const m of text.matchAll(RS_STATIC)) add(m[1], "const");
  }
  return found;
}

function prefixOf(name) {
  const lower = name.replace(/^(create|get|set)/, (s) => s); // keep create
  const hit = PREFIXES.find((p) => name.toLowerCase().startsWith(p) || name.split(/(?=[A-Z])/).some((part) => part.toLowerCase() === p));
  if (name.toLowerCase().startsWith("invalidate")) return "invalidate";
  if (name.toLowerCase().startsWith("revoke")) return "revoke";
  if (name.toLowerCase().startsWith("delete")) return "delete";
  if (name.toLowerCase().startsWith("cancel")) return "cancel";
  if (name.toLowerCase().startsWith("destroy")) return "destroy";
  if (name.toLowerCase().startsWith("purge")) return "purge";
  if (name.toLowerCase().startsWith("create")) return "create";
  if (name.toLowerCase().startsWith("validate")) return "validate";
  if (name.toLowerCase().startsWith("decode")) return "decode";
  if (name.toLowerCase().startsWith("encode")) return "encode";
  if (name.toLowerCase().startsWith("prepare")) return "prepare";
  if (name.toLowerCase().startsWith("execute")) return "execute";
  return PREFIXES.find((p) => name.toLowerCase().startsWith(p)) ?? "";
}

function sliceForSymbol(text, name) {
  const idx = text.indexOf(name);
  if (idx < 0) return text.slice(0, 4000);
  return text.slice(idx, idx + 2500);
}

function bodyIds(slice, name, stemTokens) {
  const ids = [];
  const seen = new Set();
  const skip = new Set([name.toLowerCase(), ...stemTokens]);
  const patterns = [
    /\b[A-Z][A-Za-z0-9_]{5,}\b/g,
    /\b[A-Z][A-Z0-9_]{4,}\b/g,
    /\b[a-z][a-z0-9_]{7,}\b/g,
  ];
  for (const re of patterns) {
    for (const m of slice.matchAll(re)) {
      const id = m[0];
      const low = id.toLowerCase();
      if (seen.has(id) || skip.has(low)) continue;
      if (stemTokens.has(id.replace(/V1$/, "").toLowerCase())) continue;
      if (["Object", "String", "Number", "Boolean", "Array", "Promise", "Error", "Readonly", "Partial", "Record", "Uint8Array", "TextEncoder", "Map", "Set", "WeakMap"].includes(id)) continue;
      seen.add(id);
      ids.push(id);
      if (ids.length >= 6) return ids;
    }
  }
  return ids;
}

function typeFields(slice) {
  const fields = [];
  for (const m of slice.matchAll(/(?:readonly\s+)?([A-Za-z_][A-Za-z0-9_]*)\??\s*:/g)) {
    if (["readonly", "export", "type", "interface", "extends", "implements"].includes(m[1])) continue;
    if (!fields.includes(m[1])) fields.push(m[1]);
    if (fields.length >= 8) break;
  }
  return fields;
}

function reexportTarget(text, name) {
  const star = text.match(/export\s+\*\s+from\s+["']([^"']+)["']/);
  if (name === "*" && star) return star[1];
  const line = [...text.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g)];
  for (const m of line) {
    if (m[1].includes(name)) return m[2];
  }
  return "";
}

export function extractAllFacts(root = ROOT) {
  const files = [];
  for (const relRoot of ARCHIVE_ROOTS) walk(join(root, relRoot), files);
  const out = [];
  for (const abs of files.sort()) {
    const rel = originalRel(abs);
    const text = readFileSync(abs, "utf8");
    const ext = abs.endsWith(".rs") ? ".rs" : ".ts";
    const stemTokens = filenameStemTokens(rel);
    const comment = leadingComment(text);
    const exports = extractExports(text, ext);
    const fileIds = bodyIds(text.slice(0, 8000), "", stemTokens);
    const symbols = exports.map((exp) => {
      const slice = sliceForSymbol(text, exp.name);
      return {
        name: exp.name,
        kind: exp.kind,
        prefix: prefixOf(exp.name),
        comment: leadingComment(slice) || comment,
        fields: exp.kind === "type" || exp.kind === "interface" || exp.kind === "class" ? typeFields(slice) : [],
        bodyIds: bodyIds(slice, exp.name, stemTokens),
        reexport: exp.kind === "reexport" ? reexportTarget(text, exp.name) : "",
      };
    });
    out.push({
      rel,
      comment,
      bodyIds: fileIds,
      exports: symbols,
    });
  }
  return out;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const facts = extractAllFacts();
  const dir = join(ROOT, "scripts/source-inventory");
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, "facts.json");
  writeFileSync(dest, JSON.stringify(facts, null, 0));
  const withIds = facts.filter((f) => f.bodyIds.length > 0).length;
  const symWithIds = facts.reduce((n, f) => n + f.exports.filter((s) => s.bodyIds.length > 0 || s.fields.length > 0 || s.reexport || s.comment).length, 0);
  const symTotal = facts.reduce((n, f) => n + f.exports.length, 0);
  process.stdout.write(`facts files=${facts.length} withBody=${withIds} symbols=${symTotal} symbolsWithFact=${symWithIds}\n`);
}
