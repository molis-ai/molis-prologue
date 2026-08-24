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
const PROVIDER_REGISTRY_ADAPTER = path.join(MODEL_SOURCE, "adapters/provider-adapter-registry.ts");
const CREDENTIAL_REGISTRATION = path.join(MODEL_SOURCE, "admin-registration.ts");
const KERNEL_CORE = path.join(SDK_SOURCE, "kernel/core");
const KERNEL_IDENTITY = path.join(SDK_SOURCE, "kernel/identity.ts");
const KERNEL_SHA256 = path.join(SDK_SOURCE, "kernel/sha256.ts");
const KERNEL_CONTRACT_SCHEMA = path.join(SDK_SOURCE, "kernel/contract-schema.ts");
const ATTACHMENT_REGISTRY = path.join(SDK_SOURCE, "kernel/admin/attachment-registry.ts");
const PROVIDER_CANONICAL = path.join(MODEL_CORE, "domain/canonical-model.ts");
const PROVIDER_ADAPTER_PORT = path.join(MODEL_CORE, "ports/provider-adapter.ts");
const PROVIDER_REGISTRY_PORT = path.join(MODEL_CORE, "ports/provider-adapter-registry.ts");
const PROVIDER_CORE_TARGETS = Object.freeze([
  PROVIDER_CANONICAL,
  PROVIDER_ADAPTER_PORT,
  PROVIDER_REGISTRY_PORT,
]);
const ITEM_TEST_SOURCE = fileURLToPath(new URL("./", import.meta.url));
const DIRECT_TESTS = [
  "model-core-boundary.test.ts",
  "provider-contract.test.ts",
  "openai-adapter.test.ts",
  "anthropic-adapter.test.ts",
  "openai-compatible-adapter.test.ts",
  "model-resolution.test.ts",
  "model-resolution-p0-api.test.ts",
  "prepared-attempt-request-prepare.test.ts",
  "prepared-attempt-intent-network-prepare.test.ts",
  "prepared-attempt-intent-profile-prepare.test.ts",
  "prepared-attempt-network-host-prepare.test.ts",
].map((relative) => path.join(ITEM_TEST_SOURCE, relative));
const LEGACY_FILES = [
  "model/domain/model.ts",
  "model/domain/provider.ts",
  "model/application/model-admin.ts",
  "model/ports/model-admin.ts",
  "model/domain/canonical-model.ts",
  "model/ports/provider-adapter.ts",
  "model/application/provider-adapter-registry.ts",
].map((relative) => path.join(SDK_SOURCE, relative));
const PROVIDER_LEGACY_SPECIFIER_SUFFIXES = Object.freeze([
  "/domain/canonical-model",
  "/ports/provider-adapter",
  "/application/provider-adapter-registry",
]);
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
    file === KERNEL_IDENTITY || file === KERNEL_SHA256 || file === KERNEL_CONTRACT_SCHEMA;
}

function coreDependencyViolations(overrides: ReadonlyMap<string, string> = new Map()): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(MODEL_CORE), overrides).filter((edge) =>
    edge.resolvedFile === null || !allowedCoreTarget(edge.resolvedFile),
  );
}

function isLegacyProviderSpecifier(specifier: string | null): boolean {
  if (specifier === null) return false;
  const normalized = specifier.replace(/\\/g, "/").replace(/\.(?:[cm]?js|tsx?)$/, "");
  return PROVIDER_LEGACY_SPECIFIER_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

function scopedProviderDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const files = [...sourceFiles(MODEL_SOURCE), ...DIRECT_TESTS];
  return resolvedEdges(files, overrides).filter((edge) =>
    (edge.resolvedFile === null && (
      isInside(edge.fromFile, MODEL_SOURCE) ||
      isLegacyProviderSpecifier(edge.specifier) ||
      edge.specifier?.startsWith(".") === true
    )) ||
    (edge.resolvedFile !== null && LEGACY_FILES.includes(edge.resolvedFile)),
  );
}

function providerCoreDeepImportViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const consumers = sourceFiles(MODEL_SOURCE).filter((file) => !isInside(file, MODEL_CORE));
  return resolvedEdges(consumers, overrides).filter((edge) =>
    edge.resolvedFile !== null && PROVIDER_CORE_TARGETS.includes(edge.resolvedFile),
  );
}

function declarationLocations(
  name: string,
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const locations: string[] = [];
  for (const file of sourceFiles(MODEL_SOURCE)) {
    const source = parse(file, overrides.get(file));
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

function identifierCallCount(file: string, name: string, override?: string): number {
  let count = 0;
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      if (
        (ts.isIdentifier(expression) && expression.text === name) ||
        (ts.isPropertyAccessExpression(expression) && expression.name.text === name) ||
        (ts.isElementAccessExpression(expression) && expression.argumentExpression !== undefined &&
          ts.isStringLiteralLike(expression.argumentExpression) && expression.argumentExpression.text === name)
      ) count += 1;
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(file, override), visit);
  return count;
}

function modelIdentifierCallCount(
  name: string,
  overrides: ReadonlyMap<string, string> = new Map(),
): number {
  return sourceFiles(MODEL_SOURCE).reduce(
    (count, file) => count + identifierCallCount(file, name, overrides.get(file)),
    0,
  );
}

function runtimeExportedNames(file: string, override?: string): readonly string[] {
  const names: string[] = [];
  for (const statement of parse(file, override).statements) {
    if (ts.isExportAssignment(statement)) {
      names.push(statement.isExportEquals ? "export=" : "default");
      continue;
    }
    if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      if (!statement.exportClause) {
        names.push("*");
      } else if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          if (!element.isTypeOnly) names.push(element.name.text);
        }
      } else {
        names.push(statement.exportClause.name.text);
      }
      continue;
    }
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    const exported = modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
    if (!exported) continue;
    const isDefault = modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword) === true;
    if (isDefault) {
      names.push("default");
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
      names.push(statement.name.text);
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
      }
    }
  }
  return names;
}

function attachmentRegistryImportShape(override?: string): readonly string[] {
  const shapes: string[] = [];
  const source = parse(PROVIDER_REGISTRY_ADAPTER, override);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      PROVIDER_REGISTRY_ADAPTER,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    if (resolved === undefined || path.resolve(resolved) !== ATTACHMENT_REGISTRY) continue;
    const clause = statement.importClause;
    if (!clause || !clause.isTypeOnly || clause.name || !clause.namedBindings ||
      !ts.isNamedImports(clause.namedBindings)) {
      shapes.push("runtime-or-non-named");
      continue;
    }
    for (const element of clause.namedBindings.elements) {
      if (element.propertyName || element.isTypeOnly) {
        shapes.push("aliased-or-nested-type");
      } else {
        shapes.push(element.name.text);
      }
    }
  }
  return shapes.sort();
}

function directIndexExports(target: string): readonly string[] {
  const names: string[] = [];
  const source = parse(MODEL_CORE_INDEX);
  for (const statement of source.statements) {
    if (
      !ts.isExportDeclaration(statement) || !statement.moduleSpecifier ||
      !ts.isStringLiteralLike(statement.moduleSpecifier) || !statement.exportClause ||
      !ts.isNamedExports(statement.exportClause)
    ) continue;
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      MODEL_CORE_INDEX,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    if (resolved !== undefined && path.resolve(resolved) === target) {
      names.push(...statement.exportClause.elements.map((element) => element.name.text));
    }
  }
  return names.sort();
}

function forbiddenRegistryStateConstructors(override?: string): readonly string[] {
  const names = new Set<string>();
  const allowedConstructors = new Set(["Array", "TextEncoder"]);
  function visit(node: ts.Node): void {
    if (
      ts.isIdentifier(node) &&
      /^(?:Map|WeakMap|Set|WeakSet|Store|ledger|cache|mutex|state)$/i.test(node.text)
    ) names.add(node.text);
    if (ts.isNewExpression(node)) {
      if (!ts.isIdentifier(node.expression) || !allowedConstructors.has(node.expression.text)) {
        names.add(node.expression.getText());
      }
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(PROVIDER_REGISTRY_ADAPTER, override), visit);
  return [...names].sort();
}

describe("WO-ITEM-03-026 Model Provider core topology", () => {
  it("has an explicit core barrel, no legacy owners, and only the closed dependency allow set", () => {
    expect(LEGACY_FILES.filter(existsSync)).toEqual([]);
    expect(coreDependencyViolations()).toEqual([]);
    expect(scopedProviderDependencyViolations()).toEqual([]);

    const index = parse(MODEL_CORE_INDEX);
    const exports = index.statements.filter(ts.isExportDeclaration);
    expect(exports.length).toBeGreaterThan(0);
    for (const statement of exports) {
      expect(statement.exportClause && ts.isNamedExports(statement.exportClause)).toBe(true);
      expect(statement.moduleSpecifier && ts.isStringLiteralLike(statement.moduleSpecifier)).toBe(true);
      const specifier = (statement.moduleSpecifier as ts.StringLiteralLike).text;
      expect(specifier).toMatch(/^\.\/(?:domain|application|ports)\//);
      expect(specifier).not.toMatch(/^\.\/(?:adapters?|public|testing|extensions?)\//);
    }
  });

  it("exports the three Provider core targets only through the explicit core index", () => {
    expect(providerCoreDeepImportViolations()).toEqual([]);
    expect(directIndexExports(PROVIDER_CANONICAL)).toEqual([
      "CanonicalModelEvent",
      "CanonicalModelRequest",
      "CanonicalModelResult",
      "ProviderCancellationReason",
      "ProviderFailure",
      "ProviderMessage",
      "ProviderMessagePart",
      "ProviderRequestOptions",
      "ProviderStructuredOutput",
      "ProviderToolChoice",
      "ProviderToolDefinition",
      "ProviderWireFrame",
      "ProviderWireRequest",
      "validateCanonicalModelEvents",
      "validateCanonicalModelRequest",
      "validateProviderFailure",
      "validateProviderWireFrame",
      "validateProviderWireRequest",
    ].sort());
    expect(directIndexExports(PROVIDER_ADAPTER_PORT)).toEqual([
      "PreparedProviderCall",
      "ProviderAdapter",
      "ProviderStreamState",
      "ProviderTransition",
    ].sort());
    expect(directIndexExports(PROVIDER_REGISTRY_PORT)).toEqual([
      "ProviderAdapterRegistry",
      "ProviderAdapterUseLease",
    ].sort());
  });

  it("keeps registry declarations, exported factory, attachment importer, and state owner exact", () => {
    expect(declarationLocations("ProviderAdapterRegistry")).toEqual([PROVIDER_REGISTRY_PORT]);
    expect(declarationLocations("ProviderAdapterUseLease")).toEqual([PROVIDER_REGISTRY_PORT]);
    expect(declarationLocations("createProviderAdapterRegistry")).toEqual([PROVIDER_REGISTRY_ADAPTER]);
    expect(runtimeExportedNames(PROVIDER_REGISTRY_ADAPTER)).toEqual(["createProviderAdapterRegistry"]);
    const attachmentImporters = resolvedEdges(sourceFiles(MODEL_SOURCE))
      .filter((edge) => edge.resolvedFile === ATTACHMENT_REGISTRY)
      .map((edge) => edge.fromFile);
    expect(attachmentImporters).toEqual([PROVIDER_REGISTRY_ADAPTER]);
    expect(attachmentRegistryImportShape()).toEqual([
      "ExecutableAttachmentDescriptor",
      "ExecutableAttachmentRegistry",
    ]);
    expect(modelIdentifierCallCount("createExecutableAttachmentRegistry")).toBe(0);
    expect(forbiddenRegistryStateConstructors()).toEqual([]);
  });

  it("rejects a same-module direct Provider core import mutant", () => {
    const mutant = path.join(MODEL_SOURCE, "application/resolve-model.ts");
    const violations = providerCoreDeepImportViolations(new Map([
      [mutant, `import "../core/domain/canonical-model.js";`],
    ]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, resolvedFile: PROVIDER_CANONICAL });
  });

  it.each([
    ["production", path.join(MODEL_SOURCE, "application/resolve-model.ts"), `import "../domain/canonical-model.js";`],
    ["test", path.join(ITEM_TEST_SOURCE, "provider-contract.test.ts"), `import "../../src/model/ports/provider-adapter.js";`],
  ] as const)("rejects the old %s Provider import mutant", (_label, mutant, source) => {
    const violations = scopedProviderDependencyViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, resolvedFile: null });
    expect(isLegacyProviderSpecifier(violations[0]!.specifier)).toBe(true);
  });

  it("rejects duplicate and differently named exported registry factories", () => {
    const source = readFileSync(PROVIDER_REGISTRY_ADAPTER, "utf8");
    const duplicate = `${source}\nexport function createProviderAdapterRegistry(): never { throw new Error(); }\n`;
    const alias = `${source}\nexport { createProviderAdapterRegistry as createAlternateRegistry };\n`;
    expect(runtimeExportedNames(PROVIDER_REGISTRY_ADAPTER, duplicate)).toEqual([
      "createProviderAdapterRegistry",
      "createProviderAdapterRegistry",
    ]);
    expect(runtimeExportedNames(PROVIDER_REGISTRY_ADAPTER, alias)).toEqual([
      "createProviderAdapterRegistry",
      "createAlternateRegistry",
    ]);
  });

  it("rejects runtime factory alias, second registry state, and factory call mutants", () => {
    const source = readFileSync(PROVIDER_REGISTRY_ADAPTER, "utf8");
    const runtimeAlias = source.replace(
      `import type {\n  ExecutableAttachmentDescriptor,\n  ExecutableAttachmentRegistry,\n} from "../../kernel/admin/attachment-registry.js";`,
      `import { createExecutableAttachmentRegistry as makeOwner } from "../../kernel/admin/attachment-registry.js";`,
    );
    const secondState = `${source}\nconst shadowState = new Set();\n`;
    const secondFactory = `${source}\ncreateExecutableAttachmentRegistry({});\n`;
    expect(attachmentRegistryImportShape(runtimeAlias)).toEqual(["runtime-or-non-named"]);
    expect(forbiddenRegistryStateConstructors(secondState)).toEqual(["Set"]);
    expect(identifierCallCount(
      PROVIDER_REGISTRY_ADAPTER,
      "createExecutableAttachmentRegistry",
      secondFactory,
    )).toBe(1);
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
