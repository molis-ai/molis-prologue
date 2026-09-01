import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));
const HOST = `${SRC}/host`;
const MODEL = `${SRC}/model`;

function sourceFiles(root: string): readonly string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      if (entry.isFile() && entry.name.endsWith(".ts")) files.push(path);
    }
  };
  visit(root);
  return Object.freeze(files.sort());
}

function parsedSpecifiers(file: string): readonly string[] {
  const parsed = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2024, true);
  const output: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      output.push(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node)
      && node.moduleSpecifier
      && ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      output.push(node.moduleSpecifier.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return Object.freeze(output);
}

describe("WO-ITEM-03-036 Model Host-contract / Tauri network detach", () => {
  it("keeps Host production free of model/ specifiers", () => {
    const offenders: string[] = [];
    for (const path of sourceFiles(HOST)) {
      for (const specifier of parsedSpecifiers(path)) {
        if (specifier.includes("/model/") || specifier.endsWith("/model") || specifier.endsWith("/model.js")) {
          offenders.push(`${path.slice(SRC.length + 1)}: ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("does not take Clock/Store types from host/contract in Model production", () => {
    const offenders: string[] = [];
    for (const path of sourceFiles(MODEL)) {
      if (path.includes("/testing/")) continue;
      const text = readFileSync(path, "utf8");
      if (!text.includes("host/contract")) continue;
      if (
        text.includes("AtomicStorePort")
        || text.includes("ClockPort")
        || text.includes("CanonicalStoreCodec")
        || text.includes("StablePage")
      ) {
        if (text.includes('from "../../host/contract.js"') || text.includes("from '../../host/contract.js'")) {
          offenders.push(path.slice(SRC.length + 1));
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the Tauri model-network factory in Model adapters", () => {
    expect(existsSync(`${MODEL}/adapters/tauri-model-network.ts`)).toBe(true);
    expect(existsSync(`${HOST}/tauri/model-network.ts`)).toBe(false);
  });
});
