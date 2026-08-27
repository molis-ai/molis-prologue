import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));
const SESSION = `${SRC}/session`;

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

function isHostSpecifier(specifier: string): boolean {
  return (
    specifier.includes("/host/")
    || specifier.endsWith("/host")
    || specifier.endsWith("/host.js")
  );
}

describe("WO-ITEM-04-029 Session production Host-contract detach", () => {
  it("keeps Session production free of host/ specifiers", () => {
    const offenders: string[] = [];
    for (const path of sourceFiles(SESSION)) {
      if (path.includes("/testing/")) continue;
      for (const specifier of parsedSpecifiers(path)) {
        if (isHostSpecifier(specifier)) {
          offenders.push(`${path.slice(SRC.length + 1)}: ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
