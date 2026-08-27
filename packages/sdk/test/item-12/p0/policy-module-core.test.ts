import {
  existsSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../../src", import.meta.url));
const POLICY = `${SRC}/policy`;
const CORE = `${POLICY}/core`;

function sourceFiles(root: string): readonly string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      if (entry.isFile() && entry.name.endsWith(".ts")) files.push(path);
    }
  };
  visit(root);
  return Object.freeze(files.sort());
}

function moduleSpecifiers(source: string): readonly string[] {
  const specifiers: string[] = [];
  const pattern = /\bfrom\s+["']([^"']+)["']|\bimport\s*["']([^"']+)["']/gu;
  for (const match of source.matchAll(pattern)) {
    const value = match[1] ?? match[2];
    if (value !== undefined) specifiers.push(value);
  }
  return Object.freeze(specifiers);
}

describe("WO-ITEM-12-010 Policy module-local core topology", () => {
  it("has only real module-local core, adapter, and testing directories", () => {
    for (const path of [
      `${CORE}/domain`,
      `${CORE}/application`,
      `${CORE}/ports`,
      `${CORE}/index.ts`,
      `${POLICY}/adapters`,
      `${POLICY}/testing`,
    ]) {
      expect(existsSync(path), path).toBe(true);
    }
    for (const path of [
      `${POLICY}/domain`,
      `${POLICY}/application`,
      `${POLICY}/ports`,
      `${POLICY}/extensions`,
      `${POLICY}/public`,
      `${SRC}/testing/mock-policy.ts`,
      `${SRC}/testing/mock-sandbox-host.ts`,
      `${SRC}/testing/mock-policy-kit.ts`,
    ]) {
      expect(existsSync(path), path).toBe(false);
    }
    expect(readdirSync(POLICY).filter((entry) => entry.endsWith(".ts"))).toEqual([]);
  });

  it("keeps core dependencies inside Kernel and the Policy core", () => {
    for (const path of sourceFiles(CORE)) {
      const source = readFileSync(path, "utf8");
      for (const specifier of moduleSpecifiers(source)) {
        expect(specifier, `${path}: ${specifier}`).toMatch(/^\./u);
        const target = resolve(dirname(path), specifier);
        const allowed = target.startsWith(`${CORE}/`) || target.startsWith(`${SRC}/kernel/`);
        expect(allowed, `${path}: ${specifier} -> ${target}`).toBe(true);
      }
    }
  });

  it("routes foreign production consumers through the core index", () => {
    const offenders: string[] = [];
    for (const path of sourceFiles(SRC)) {
      if (path.startsWith(`${CORE}/`)) continue;
      const source = readFileSync(path, "utf8");
      for (const specifier of moduleSpecifiers(source)) {
        if (!specifier.startsWith(".")) continue;
        const target = resolve(dirname(path), specifier);
        if (
          target.startsWith(`${CORE}/domain/`)
          || target.startsWith(`${CORE}/application/`)
          || target.startsWith(`${CORE}/ports/`)
        ) {
          offenders.push(`${path.slice(SRC.length + 1)}: ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the core index explicit and free of adapter or testing exports", () => {
    const source = readFileSync(`${CORE}/index.ts`, "utf8");
    expect(source).toContain("evaluatePolicy");
    expect(source).toContain("PolicyReceiptPort");
    expect(source).not.toMatch(/export\s+\*/u);
    expect(source).not.toMatch(/(?:adapters|extensions|public|testing)/u);
  });

  it("has one canonical permission snapshot rule-set binding owner", () => {
    const declarations: string[] = [];
    for (const path of sourceFiles(SRC)) {
      const source = readFileSync(path, "utf8");
      if (/^(?:export\s+)?(?:interface|type)\s+PermissionSnapshotRuleSetBindingV1\b/mu.test(source)) {
        declarations.push(path.slice(SRC.length + 1));
      }
    }
    expect(declarations).toEqual([
      "policy/core/domain/permission-snapshot-content.ts",
    ]);
  });
});

const RESOLUTION_OPTIONS: ts.CompilerOptions = Object.freeze({
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
});
const ADAPTERS = `${POLICY}/adapters`;
const TESTING = `${POLICY}/testing`;
const KERNEL_ADMIN = resolve(SRC, "kernel/admin");
const FORBIDDEN_EXACT_REF = Object.freeze([
  "validateExactRef",
  "canonicalExactRefBytes",
  "/kernel/admin/",
  "prologue-exact-ref-v1",
  "createAdminError",
  "AdminSnapshot",
]);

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

describe("WO-ITEM-12-011 Policy core Admin/ExactRef/SCC topology", () => {
  it("uses Kernel ExactRef decoder/encoder and keeps Admin types off core", () => {
    const coreFiles = sourceFiles(CORE);
    const joined = coreFiles.map((path) => readFileSync(path, "utf8")).join("\n");
    expect(joined).toContain("decodeExactRefV1");
    expect(joined).toContain("encodeCanonicalExactRefV1");
    for (const token of FORBIDDEN_EXACT_REF) {
      expect(joined, token).not.toContain(token);
    }
    const exactRefSites = coreFiles.filter((path) => {
      const source = readFileSync(path, "utf8");
      return source.includes("decodeExactRefV1") || source.includes("encodeCanonicalExactRefV1");
    });
    expect(exactRefSites.length).toBeGreaterThanOrEqual(10);
    for (const path of exactRefSites) {
      const source = readFileSync(path, "utf8");
      expect(source).toContain("kernel/core/index.js");
      expect(source).not.toContain("validateExactRef");
      expect(source).not.toContain("canonicalExactRefBytes");
    }
  });

  it("has zero kernel/admin imports in Policy core and module-owned testing", () => {
    const offenders: string[] = [];
    for (const path of [...sourceFiles(CORE), ...sourceFiles(TESTING)]) {
      for (const entry of parsedImports(path)) {
        if (!entry.specifier.startsWith(".")) continue;
        const target = resolveSpecifier(path, entry.specifier);
        if (target !== undefined && target.startsWith(`${KERNEL_ADMIN}/`)) {
          offenders.push(`${path.slice(SRC.length + 1)}: ${entry.specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps core free of adapter, testing, public, and composition reverse edges", () => {
    const violations: string[] = [];
    for (const path of sourceFiles(CORE)) {
      for (const target of valueImportTargets(path)) {
        if (target.startsWith(`${ADAPTERS}/`) || target.startsWith(`${TESTING}/`)) {
          violations.push(`${path}->${target}`);
        }
        if (target.includes("/composition/") || target.includes("/public/")) {
          violations.push(`${path}->${target}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("has no Policy production multi-node SCC and no second ExactRef owner", () => {
    const production = [
      ...sourceFiles(CORE),
      ...sourceFiles(ADAPTERS),
    ];
    expect(() => assertAcyclic(production)).not.toThrow();
    expect(() => assertAcyclic(sourceFiles(CORE))).not.toThrow();
    const exactRefOwners: string[] = [];
    for (const path of production) {
      const source = readFileSync(path, "utf8");
      if (source.includes("prologue-exact-ref-v1") || /export function decodeExactRefV1\b/u.test(source)) {
        exactRefOwners.push(path.slice(SRC.length + 1));
      }
    }
    expect(exactRefOwners).toEqual([]);
  });
});
