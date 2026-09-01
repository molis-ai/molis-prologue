import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));
const APP_DATA = `${SRC}/app-data`;
const CORE = `${APP_DATA}/core`;
const ADAPTERS = `${APP_DATA}/adapters`;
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

function valueImportTargets(file: string): readonly string[] {
  return parsedImports(file)
    .filter((entry) => !entry.typeOnly)
    .map((entry) => resolveSpecifier(file, entry.specifier))
    .filter((target): target is string => target !== undefined);
}

function assertAcyclic(files: readonly string[]): void {
  const fileSet = new Set(files);
  const graph = new Map(files.map((file) => [
    file,
    valueImportTargets(file).filter((edge) => fileSet.has(edge)),
  ]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (file: string): void => {
    if (visiting.has(file)) throw new Error(`cycle:${file}`);
    if (visited.has(file)) return;
    visiting.add(file);
    for (const edge of graph.get(file) ?? []) visit(edge);
    visiting.delete(file);
    visited.add(file);
  };
  for (const file of files) visit(file);
}

describe("WO-ITEM-27-012 AppData module-local core topology", () => {
  it("has real core and adapter directories and no flat leftovers", () => {
    for (const path of [
      `${CORE}/domain`,
      `${CORE}/application`,
      `${CORE}/ports`,
      `${CORE}/index.ts`,
      `${ADAPTERS}/admin-registration.ts`,
      `${ADAPTERS}/collection-registry-service.ts`,
      `${ADAPTERS}/memory-app-data-commit-port.ts`,
      `${CORE}/ports/record-store-codec.ts`,
    ]) {
      expect(existsSync(path), path).toBe(true);
    }
    for (const path of [
      `${APP_DATA}/domain`,
      `${APP_DATA}/application`,
      `${APP_DATA}/ports`,
      `${APP_DATA}/admin-registration.ts`,
      `${APP_DATA}/extensions`,
      `${APP_DATA}/public`,
    ]) {
      expect(existsSync(path), path).toBe(false);
    }
  });

  it("keeps core free of kernel/admin, adapters, and ExactRef Admin helpers", () => {
    const offenders: string[] = [];
    const joined = sourceFiles(CORE).map((path) => readFileSync(path, "utf8")).join("\n");
    expect(joined).toContain("decodeExactRefV1");
    expect(joined).toContain("encodeCanonicalExactRefV1");
    expect(joined).not.toContain("validateExactRef");
    expect(joined).not.toContain("canonicalExactRefBytes");
    expect(joined).not.toContain("/kernel/admin/");
    expect(joined).not.toMatch(/export\s+\*/u);
    for (const path of sourceFiles(CORE)) {
      for (const entry of parsedImports(path)) {
        if (!entry.specifier.startsWith(".")) continue;
        const target = resolveSpecifier(path, entry.specifier);
        if (target === undefined) continue;
        if (target.startsWith(`${KERNEL_ADMIN}/`) || target.startsWith(`${ADAPTERS}/`)) {
          offenders.push(`${path.slice(SRC.length + 1)}: ${entry.specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps adapters as the Admin and Memory owner", () => {
    const admin = readFileSync(`${ADAPTERS}/admin-registration.ts`, "utf8");
    const memory = readFileSync(`${ADAPTERS}/memory-app-data-commit-port.ts`, "utf8");
    expect(admin).toContain("createAppDataCollectionAdminKernel");
    expect(admin).toContain("/admin/core/");
    expect(memory).toContain('hostAdapter: "unavailable"');
    expect(memory).toContain("from \"./app-data-service.js\"");
  });

  it("has no AppData production reverse core edge or multi-node SCC", () => {
    const reverse: string[] = [];
    for (const path of sourceFiles(ADAPTERS)) {
      for (const target of valueImportTargets(path)) {
        if (target.startsWith(`${CORE}/`) && /[\\/]application[\\/]/.test(path) === false) {
          continue;
        }
      }
    }
    for (const path of sourceFiles(CORE)) {
      for (const target of valueImportTargets(path)) {
        if (target.startsWith(`${ADAPTERS}/`)) reverse.push(`${path}->${target}`);
      }
    }
    expect(reverse).toEqual([]);
    expect(() => assertAcyclic([...sourceFiles(CORE), ...sourceFiles(ADAPTERS)])).not.toThrow();
  });
});
