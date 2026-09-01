import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));
const OBS = `${SRC}/observability`;
const CORE = `${OBS}/core`;
const ADAPTERS = `${OBS}/adapters`;
const KERNEL_ADMIN = resolve(SRC, "kernel/admin");
const RESOLUTION_OPTIONS: ts.CompilerOptions = Object.freeze({
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
});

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

function parsedImports(file: string): readonly Readonly<{
  readonly specifier: string;
  readonly typeOnly: boolean;
}>[] {
  const parsed = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2024, true);
  const output: Array<{ specifier: string; typeOnly: boolean }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      output.push({
        specifier: node.moduleSpecifier.text,
        typeOnly: node.importClause?.isTypeOnly === true,
      });
    } else if (
      ts.isExportDeclaration(node)
      && node.moduleSpecifier
      && ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      output.push({
        specifier: node.moduleSpecifier.text,
        typeOnly: node.isTypeOnly,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return Object.freeze(output);
}

function resolveSpecifier(file: string, specifier: string): string | undefined {
  return ts.resolveModuleName(specifier, file, RESOLUTION_OPTIONS, ts.sys).resolvedModule
    ?.resolvedFileName;
}

describe("WO-ITEM-24-014 Observability module-local core topology", () => {
  it("has core and adapter directories and no flat leftovers", () => {
    for (const path of [
      `${CORE}/domain`,
      `${CORE}/application/redaction-service.ts`,
      `${CORE}/ports/audit-sink.ts`,
      `${CORE}/index.ts`,
      `${ADAPTERS}/memory-audit-sink.ts`,
      `${ADAPTERS}/memory-telemetry-sink.ts`,
      `${ADAPTERS}/memory-observability-module.ts`,
    ]) {
      expect(existsSync(path), path).toBe(true);
    }
    for (const path of [
      `${OBS}/domain`,
      `${OBS}/application`,
      `${OBS}/ports`,
      `${OBS}/public`,
    ]) {
      expect(existsSync(path), path).toBe(false);
    }
  });

  it("keeps core free of kernel/admin, Host, Storage, adapters, and Admin ExactRef helpers", () => {
    const joined = sourceFiles(CORE).map((path) => readFileSync(path, "utf8")).join("\n");
    expect(joined).not.toContain("validateExactRef");
    expect(joined).not.toContain("canonicalExactRefBytes");
    expect(joined).not.toContain("/kernel/admin/");
    expect(readFileSync(`${CORE}/index.ts`, "utf8")).not.toMatch(/export\s+\*/u);
    const offenders: string[] = [];
    for (const path of sourceFiles(CORE)) {
      for (const entry of parsedImports(path)) {
        if (!entry.specifier.startsWith(".")) continue;
        const target = resolveSpecifier(path, entry.specifier);
        if (target === undefined) continue;
        if (
          target.startsWith(`${KERNEL_ADMIN}/`)
          || target.startsWith(`${ADAPTERS}/`)
          || target.includes("/host/")
          || target.includes("/storage/")
          || target.includes("/admin/")
        ) {
          offenders.push(`${path.slice(SRC.length + 1)}: ${entry.specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps core relative imports on Kernel or the same module core", () => {
    const offenders: string[] = [];
    for (const path of sourceFiles(CORE)) {
      for (const entry of parsedImports(path)) {
        if (!entry.specifier.startsWith(".")) continue;
        const target = resolveSpecifier(path, entry.specifier);
        if (target === undefined) {
          offenders.push(`${path.slice(SRC.length + 1)}: unresolved ${entry.specifier}`);
          continue;
        }
        const relative = target.slice(SRC.length + 1);
        if (relative.startsWith("kernel/") || relative.startsWith("observability/core/")) continue;
        offenders.push(`${path.slice(SRC.length + 1)}: ${entry.specifier} -> ${relative}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
