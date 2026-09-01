import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const SOURCE_ROOT = resolve(ROOT, "src/function");
const CORE_ROOT = resolve(SOURCE_ROOT, "core");
const RUN_SOURCES = Object.freeze([
  "application/run-function.ts",
  "application/run-product-function-begin.ts",
  "application/run-product-function-fence.ts",
  "domain/function-run.ts",
  "ports/run-function.ts",
] as const);
const RUN_FILES = Object.freeze([
  ...RUN_SOURCES.map((source) => resolve(CORE_ROOT, source)),
  resolve(CORE_ROOT, "ports/run-function-dependencies.ts"),
]);
const RESOLUTION_OPTIONS: ts.CompilerOptions = Object.freeze({
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
});

function typescriptSources(directory: string): readonly string[] {
  const output: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) output.push(...typescriptSources(absolute));
    else if (entry.isFile() && entry.name.endsWith(".ts")) output.push(absolute);
  }
  return output.sort();
}

function moduleSpecifiers(file: string): readonly string[] {
  const parsed = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2024, true);
  const output: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      output.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      output.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0]!) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      output.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return output;
}

function resolvedImports(file: string): readonly string[] {
  return moduleSpecifiers(file).map((specifier) =>
    ts.resolveModuleName(specifier, file, RESOLUTION_OPTIONS, ts.sys).resolvedModule?.resolvedFileName
  ).filter((resolved): resolved is string => resolved !== undefined);
}

function assertAcyclic(files: readonly string[]): void {
  const fileSet = new Set(files);
  const graph = new Map(files.map((file) => [file, resolvedImports(file).filter((edge) => fileSet.has(edge))]));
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

describe("WO-ITEM-05-020 Function run core boundary", () => {
  it("owns all five run sources under Function core with no legacy source or retry classifier", () => {
    for (const source of RUN_SOURCES) {
      expect(existsSync(resolve(CORE_ROOT, source))).toBe(true);
      expect(existsSync(resolve(SOURCE_ROOT, source))).toBe(false);
    }
    expect(existsSync(resolve(CORE_ROOT, "ports/run-function-dependencies.ts"))).toBe(true);
    expect(existsSync(resolve(SOURCE_ROOT, "domain/retry-override.ts"))).toBe(false);
    expect(typescriptSources(resolve(SOURCE_ROOT, "application"))).toEqual([]);
    expect(typescriptSources(resolve(SOURCE_ROOT, "domain"))).toEqual([]);
    expect(typescriptSources(resolve(SOURCE_ROOT, "ports"))).toEqual([]);
  });

  it("uses Kernel ExactRef and four Promise-only method-specific dependency Ports", () => {
    const joined = [
      ...RUN_SOURCES.map((source) => resolve(CORE_ROOT, source)),
      resolve(CORE_ROOT, "ports/run-function-dependencies.ts"),
    ].map((file) => readFileSync(file, "utf8")).join("\n");
    expect(joined).toContain("decodeExactRefV1");
    expect(joined).not.toContain("/kernel/admin/");
    expect(joined).not.toContain("function readRef(input: unknown):");
    const ports = readFileSync(resolve(CORE_ROOT, "ports/run-function-dependencies.ts"), "utf8");
    expect([...ports.matchAll(/^export interface (Run\w+DependencyPort)/gm)]).toHaveLength(4);
    for (const method of [
      "beginProductFunctionRun",
      "releaseProductFunctionRunLease",
      "fenceProductFunctionBuilderInvocation",
      "execute",
    ]) expect(ports).toContain(`${method}(payload: unknown): Promise<Result>`);
    expect(ports).not.toContain("PromiseLike");
  });

  it("gives all three factories typed and unknown overloads and exact named projection", () => {
    const index = readFileSync(resolve(CORE_ROOT, "index.ts"), "utf8");
    for (const [source, factory] of [
      ["application/run-function.ts", "createProductFunctionRun"],
      ["application/run-product-function-begin.ts", "createProductFunctionRunBegin"],
      ["application/run-product-function-fence.ts", "createProductFunctionRunFence"],
    ] as const) {
      const text = readFileSync(resolve(CORE_ROOT, source), "utf8");
      expect(text.match(new RegExp(`export function ${factory}(?:<[\\s\\S]*?>)?\\(`, "g"))).toHaveLength(3);
      expect(text).toContain("input: unknown");
      expect(index).toContain(`./${source.replace(/\.ts$/, ".js")}`);
    }
    expect(index).toContain('./ports/run-function-dependencies.js');
    expect(index).not.toContain("export *");
  });

  it("switches all ninety-three surviving direct tests and leaves no production consumer outside core", () => {
    const runSet = new Set(RUN_FILES);
    const reverseEdges = typescriptSources(SOURCE_ROOT).flatMap((file) => {
      if (file.startsWith(`${CORE_ROOT}/`)) return [];
      return resolvedImports(file).filter((target) => runSet.has(target)).map((target) => `${file}->${target}`);
    });
    expect(reverseEdges).toEqual([]);
    const tests = ["item-03", "item-05"].flatMap((item) => typescriptSources(resolve(ROOT, `test/${item}`)))
      .filter((file) => resolvedImports(file).some((target) => runSet.has(target)));
    expect(tests).toHaveLength(93);
  });

  it("has no reverse/deep implementation edge and introduces no Function core SCC", () => {
    const violations: string[] = [];
    for (const file of RUN_FILES) {
      for (const target of resolvedImports(file)) {
        if (target.startsWith(`${SOURCE_ROOT}/`) && !target.startsWith(`${CORE_ROOT}/`)) {
          violations.push(`${file}->${target}`);
        }
        if (!target.startsWith(`${SOURCE_ROOT}/`) && /[\\/]application[\\/]/.test(target)) {
          violations.push(`${file}->${target}`);
        }
      }
    }
    expect(violations).toEqual([]);
    expect(() => assertAcyclic(typescriptSources(CORE_ROOT))).not.toThrow();
  });
});
