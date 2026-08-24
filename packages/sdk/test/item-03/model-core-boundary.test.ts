import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

type ModuleReference = Readonly<{
  specifier: string | null;
  syntax: "dynamic-import" | "export-from" | "import" | "import-equals" | "require" | "require-alias";
}>;

type ResolvedEdge = ModuleReference & Readonly<{ fromFile: string; resolvedFile: string | null }>;

const SDK_SOURCE = fileURLToPath(new URL("../../src/", import.meta.url));
const MODEL_SOURCE = path.join(SDK_SOURCE, "model");
const MODEL_CORE = path.join(MODEL_SOURCE, "core");
const MODEL_CORE_INDEX = path.join(MODEL_CORE, "index.ts");
const MODEL_CATALOG_ADAPTER = path.join(MODEL_SOURCE, "adapters/model-catalog-admin-registration.ts");
const CREDENTIAL_REGISTRATION = path.join(MODEL_SOURCE, "admin-registration.ts");
const KERNEL_CORE = path.join(SDK_SOURCE, "kernel/core");
const KERNEL_IDENTITY = path.join(SDK_SOURCE, "kernel/identity.ts");
const KERNEL_SHA256 = path.join(SDK_SOURCE, "kernel/sha256.ts");
const LEGACY_FILES = [
  "model/domain/model.ts",
  "model/domain/provider.ts",
  "model/application/model-admin.ts",
  "model/ports/model-admin.ts",
].map((relative) => path.join(SDK_SOURCE, relative));
const RESOLUTION_OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
};

function isInside(file: string, directory: string): boolean {
  const relative = path.relative(directory, file);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

function sourceFiles(directory: string): readonly string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

function parse(file: string, override?: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    override ?? readFileSync(file, "utf8"),
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
}

function moduleReferences(sourceFile: ts.SourceFile): readonly ModuleReference[] {
  const references: ModuleReference[] = [];
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "import" });
    } else if (
      ts.isExportDeclaration(statement) && statement.moduleSpecifier &&
      ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "export-from" });
    } else if (
      ts.isImportEqualsDeclaration(statement) &&
      ts.isExternalModuleReference(statement.moduleReference) &&
      statement.moduleReference.expression && ts.isStringLiteralLike(statement.moduleReference.expression)
    ) {
      references.push({ specifier: statement.moduleReference.expression.text, syntax: "import-equals" });
    }
  }
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      references.push({
        specifier: node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0]!)
          ? node.arguments[0].text
          : null,
        syntax: "dynamic-import",
      });
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
      references.push({
        specifier: node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0]!)
          ? node.arguments[0].text
          : null,
        syntax: "require",
      });
    } else if (
      ts.isIdentifier(node) && node.text === "require" &&
      !(ts.isCallExpression(node.parent) && node.parent.expression === node)
    ) {
      references.push({ specifier: null, syntax: "require-alias" });
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(sourceFile, visit);
  return references;
}

function resolvedEdges(
  files: readonly string[],
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const edges: ResolvedEdge[] = [];
  for (const fromFile of files) {
    for (const reference of moduleReferences(parse(fromFile, overrides.get(fromFile)))) {
      const resolved = reference.specifier === null
        ? undefined
        : ts.resolveModuleName(
            reference.specifier,
            fromFile,
            RESOLUTION_OPTIONS,
            ts.sys,
          ).resolvedModule?.resolvedFileName;
      edges.push({
        ...reference,
        fromFile,
        resolvedFile: resolved === undefined ? null : path.resolve(resolved),
      });
    }
  }
  return edges;
}

function allowedCoreTarget(file: string): boolean {
  return isInside(file, MODEL_CORE) || isInside(file, KERNEL_CORE) ||
    file === KERNEL_IDENTITY || file === KERNEL_SHA256;
}

function coreDependencyViolations(overrides: ReadonlyMap<string, string> = new Map()): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(MODEL_CORE), overrides).filter((edge) =>
    edge.resolvedFile === null || !allowedCoreTarget(edge.resolvedFile),
  );
}

function unresolvedModelDependencyViolations(): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(MODEL_SOURCE)).filter((edge) => edge.resolvedFile === null);
}

function declarationLocations(name: string): readonly string[] {
  const locations: string[] = [];
  for (const file of sourceFiles(MODEL_SOURCE)) {
    const source = parse(file);
    function visit(node: ts.Node): void {
      if (
        ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) && node.name?.text === name) ||
        (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name)
      ) locations.push(file);
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(source, visit);
  }
  return locations;
}

function identifierCallCount(file: string, name: string): number {
  let count = 0;
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) count += 1;
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(file), visit);
  return count;
}

describe("WO-ITEM-03-025 Model core topology", () => {
  it("has an explicit core barrel, no legacy owners, and only the closed dependency allow set", () => {
    expect(LEGACY_FILES.filter(existsSync)).toEqual([]);
    expect(coreDependencyViolations()).toEqual([]);
    expect(unresolvedModelDependencyViolations()).toEqual([]);

    const index = parse(MODEL_CORE_INDEX);
    const exports = index.statements.filter(ts.isExportDeclaration);
    expect(exports.length).toBeGreaterThan(0);
    for (const statement of exports) {
      expect(statement.exportClause && ts.isNamedExports(statement.exportClause)).toBe(true);
      expect(statement.moduleSpecifier && ts.isStringLiteralLike(statement.moduleSpecifier)).toBe(true);
      const specifier = (statement.moduleSpecifier as ts.StringLiteralLike).text;
      expect(specifier).toMatch(/^\.\/(?:domain|application|ports)\//);
      expect(specifier).not.toMatch(/adapter|public|testing|extension/);
    }
  });

  it.each([
    ["static import", `import "../../../host/contract.js";`, "import"],
    ["export-from", `export { createRuntimeHostError } from "../../../kernel/runtime-error.js";`, "export-from"],
    ["import equals", `import host = require("../../../host/contract.js");`, "import-equals"],
    ["dynamic import", `void import("../../../storage/atomic-store.js");`, "dynamic-import"],
    ["require", `const host = require("../../../kernel/admin/errors.js");`, "require"],
  ] as const)("rejects the %s dependency mutant by resolved target", (_label, source, syntax) => {
    const mutant = path.join(MODEL_CORE, "domain/model.ts");
    const violations = coreDependencyViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, syntax });
    const resolvedFile = violations[0]!.resolvedFile;
    expect(resolvedFile).not.toBeNull();
    if (resolvedFile === null) throw new Error("expected resolved forbidden target");
    expect(allowedCoreTarget(resolvedFile)).toBe(false);
  });

  it.each([
    ["computed dynamic import", `const target = "../../../host/contract.js"; void import(target);`, "dynamic-import"],
    ["two-argument dynamic import", `void import("../../../host/contract.js", { with: { type: "json" } });`, "dynamic-import"],
    ["require alias", `const load = require; void load("../../../host/contract.js");`, "require-alias"],
    ["unresolved specifier", `import "../../../host/not-a-real-module.js";`, "import"],
  ] as const)("rejects the %s dependency mutant before target admission", (_label, source, syntax) => {
    const mutant = path.join(MODEL_CORE, "domain/model.ts");
    const violations = coreDependencyViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, syntax, resolvedFile: null });
  });

  it("denies every foreign production deep import of Model core internals", () => {
    const deepDirectories = ["domain", "application", "ports"].map((part) => path.join(MODEL_CORE, part));
    const consumers = sourceFiles(SDK_SOURCE).filter((file) => !isInside(file, MODEL_SOURCE));
    const violations = resolvedEdges(consumers).filter((edge) =>
      edge.specifier === null ||
      (edge.resolvedFile !== null && deepDirectories.some((directory) => isInside(edge.resolvedFile!, directory))),
    );
    expect(violations).toEqual([]);
  });

  it("keeps one catalog registration, decoder owner, write owner, store and ledger", () => {
    expect(declarationLocations("createModelAdminRegistration")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("MODEL_NO_ACTIVE_REFERENCE_DECLARATION")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("acceptedModelAdminErrorCode")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("acceptedModelRuntimeErrorCode")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(identifierCallCount(MODEL_CATALOG_ADAPTER, "createAdminMutationLedger")).toBe(1);
    expect(identifierCallCount(MODEL_CATALOG_ADAPTER, "createAdminMutationService")).toBe(1);
    expect(identifierCallCount(MODEL_CATALOG_ADAPTER, "createAdminQueryService")).toBe(1);
    expect(identifierCallCount(MODEL_CATALOG_ADAPTER, "createAdminDeleteService")).toBe(1);
    expect(resolvedEdges([MODEL_CATALOG_ADAPTER]).some((edge) =>
      edge.resolvedFile !== null && isInside(edge.resolvedFile, path.join(SDK_SOURCE, "storage")),
    )).toBe(false);

    const credentialIdentifiers = new Set<string>();
    function visit(node: ts.Node): void {
      if (ts.isIdentifier(node)) credentialIdentifiers.add(node.text);
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(CREDENTIAL_REGISTRATION), visit);
    expect(credentialIdentifiers.has("createModelAdminRegistration")).toBe(false);
    expect(credentialIdentifiers.has("MODEL_NO_ACTIVE_REFERENCE_DECLARATION")).toBe(false);
  });
});
