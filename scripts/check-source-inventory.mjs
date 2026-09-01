#!/usr/bin/env node
// Enumerate production .ts/.rs under packages and crates src trees
// (or Archive/ after the source move) and assert every path appears in
// docs/product/end-to-end-source-map.md with a human-language 作用.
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
    if (!markdown.includes("### `" + pkg + "`")) {
      errors.push(`package heading missing for ${pkg}`);
    }
  }
  if (!/Public facade/.test(markdown) || !/Domain/.test(markdown) || !/Application/.test(markdown)) {
    errors.push("inventory missing architecture layer names");
  }
  if (!/`R-01`/.test(markdown) && !/R-01/.test(markdown)) {
    errors.push("inventory never cites R-01");
  }
  let sampled = 0;
  for (const rel of files) {
    if (!SAMPLE_NEEDLES.some((needle) => rel.includes(needle))) continue;
    sampled += 1;
    const heading = `#### 文件 \`${rel}\``;
    const start = markdown.indexOf(heading);
    if (start < 0) {
      errors.push(`sampled file missing heading: ${rel}`);
      continue;
    }
    const next = markdown.indexOf("\n#### 文件 `", start + heading.length);
    const block = markdown.slice(start, next < 0 ? start + 4000 : next);
    const talk = /^- 作用：(.+)$/m.exec(block)?.[1]?.trim() ?? "";
    const layer = /^- 架构层：(.+)$/m.exec(block)?.[1]?.trim() ?? "";
    const req = /^- 需求：(.+)$/m.exec(block)?.[1]?.trim() ?? "";
    const stem = rel.split("/").pop()?.replace(/\.(ts|rs)$/, "") ?? "";
    if (!talk) errors.push(`sampled file missing 作用: ${rel}`);
    else if (talk === stem || talk === rel || /^`[^`]+`$/.test(talk)) {
      errors.push(`sampled file 作用 is only a symbol name: ${rel}`);
    }
    if (!LAYERS.includes(layer)) errors.push(`sampled file bad layer '${layer}': ${rel}`);
    if (!req) errors.push(`sampled file missing 需求: ${rel}`);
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
