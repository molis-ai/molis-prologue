import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

type ModuleReference = Readonly<{
  specifier: string;
  syntax: "dynamic-import" | "export-from" | "import" | "import-equals" | "require";
}>;

const SDK_SOURCE = fileURLToPath(new URL("../../src/", import.meta.url));
const SDK_TEST = fileURLToPath(new URL("../", import.meta.url));
const FUNCTION_SOURCE = path.join(SDK_SOURCE, "function");
const CORE = path.join(FUNCTION_SOURCE, "core");
const CORE_INDEX = path.join(CORE, "index.ts");

const CATALOG_CORE_SOURCES = Object.freeze([
  "domain/contract-direction.ts",
  "domain/contract.ts",
  "domain/product-function.ts",
  "domain/prompt-builder.ts",
  "domain/schema-validation.ts",
  "application/compiled-schema-validation.ts",
  "application/contract-admin.ts",
  "application/function-admin.ts",
  "application/prompt-builder-attachments.ts",
  "application/validator-attachments.ts",
  "ports/contract-repository.ts",
  "ports/function-repository.ts",
  "ports/prompt-builder-registry.ts",
  "ports/validator-registry.ts",
].map((relative) => path.join(CORE, relative)));
const PREPARE_CORE_SOURCES = Object.freeze([
  ...readdirSync(path.join(CORE, "domain"))
    .filter((name) => name.startsWith("prepare-") && name.endsWith(".ts"))
    .map((name) => path.join(CORE, "domain", name)),
  ...readdirSync(path.join(CORE, "application"))
    .filter((name) => name.startsWith("prepare-") && name.endsWith(".ts"))
    .map((name) => path.join(CORE, "application", name)),
  ...readdirSync(path.join(CORE, "ports"))
    .filter((name) => name.startsWith("prepare-") && name.endsWith(".ts"))
    .map((name) => path.join(CORE, "ports", name)),
]);
const PROMPT_CORE_SOURCES = Object.freeze([
  path.join(CORE, "domain/prompt-intent-receipt.ts"),
  ...readdirSync(path.join(CORE, "application"))
    .filter((name) => name.startsWith("run-product-function-prompt") && name.endsWith(".ts"))
    .map((name) => path.join(CORE, "application", name)),
  path.join(CORE, "ports/run-prompt-dependencies.ts"),
]);
const PREPARED_ATTEMPT_CORE_SOURCES = Object.freeze([
  ...readdirSync(path.join(CORE, "application"))
    .filter((name) => name.startsWith("run-product-function-prepared-attempt-") && name.endsWith(".ts"))
    .map((name) => path.join(CORE, "application", name)),
  path.join(CORE, "ports/run-prepared-attempt-dependencies.ts"),
]);
const RUN_CORE_SOURCES = Object.freeze([
  path.join(CORE, "application/run-function.ts"),
  path.join(CORE, "application/run-product-function-begin.ts"),
  path.join(CORE, "application/run-product-function-fence.ts"),
  path.join(CORE, "domain/function-run.ts"),
  path.join(CORE, "ports/run-function.ts"),
  path.join(CORE, "ports/run-function-dependencies.ts"),
]);
const CORE_SOURCES = Object.freeze([
  ...CATALOG_CORE_SOURCES,
  ...PREPARE_CORE_SOURCES,
  ...PROMPT_CORE_SOURCES,
  ...PREPARED_ATTEMPT_CORE_SOURCES,
  ...RUN_CORE_SOURCES,
]);

const ADAPTERS = Object.freeze([
  path.join(FUNCTION_SOURCE, "adapters/contract-admin-repository.ts"),
  path.join(FUNCTION_SOURCE, "adapters/prompt-builder-admin-registry.ts"),
  path.join(FUNCTION_SOURCE, "adapters/validator-admin-registry.ts"),
]);
const TARGETS = Object.freeze([...CORE_SOURCES, ...ADAPTERS]);
const TARGET_SET = new Set(TARGETS);

const LEGACY_RELATIVE = Object.freeze([
  "domain/contract-direction.ts",
  "domain/contract.ts",
  "domain/product-function.ts",
  "domain/prompt-builder.ts",
  "domain/schema-validation.ts",
  "domain/compiled-schema-validation.ts",
  "application/compiled-schema-validation.ts",
  "application/contract-compile.ts",
  "application/contract-admin.ts",
  "application/function-admin.ts",
  "application/prompt-builder-attachments.ts",
  "application/validator-attachments.ts",
  "ports/contract-repository.ts",
  "ports/function-repository.ts",
  "ports/prompt-builder-registry.ts",
  "ports/validator-registry.ts",
]);
const LEGACY_FILES = LEGACY_RELATIVE.map((relative) => path.join(FUNCTION_SOURCE, relative));
const LEGACY_SUFFIXES = LEGACY_RELATIVE.map((relative) =>
  `/function/${relative.replace(/\.ts$/, "")}`
);

const PRODUCTION_CONSUMERS = Object.freeze([
  "core/domain/prepare-binding-bundle-refs.ts",
  "core/domain/prepare-binding-claimed-digests.ts",
  "core/domain/prepare-binding-fingerprints.ts",
  "core/domain/prepare-binding-freeze-entries.ts",
  "core/domain/prepare-binding-function-contract-refs.ts",
  "core/domain/prepare-binding-model-resolution.ts",
  "core/domain/prepare-binding-output-validator.ts",
  "core/domain/prepare-binding-prompt-builder.ts",
  "core/domain/prepare-binding-schema-kind.ts",
  "public/contract.ts",
  "public/compiled-schema-validation.ts",
].map((relative) => path.join(FUNCTION_SOURCE, relative)));

const DIRECT_TESTS = Object.freeze([
  "item-05/contract-schema.test.ts",
  "item-05/schema-validation.test.ts",
  "item-05/compiled-schema-validation.test.ts",
  "item-05/compiled-schema.test.ts",
  "item-05/semantic-validator-descriptor.test.ts",
  "item-05/contract-direction.test.ts",
  "item-05/contract-admin.test.ts",
  "item-05/function-admin.test.ts",
  "item-05/prompt-builder.test.ts",
  "item-05/validator-attachment.test.ts",
  "item-03/provider-contract.test.ts",
  "item-03/anthropic-adapter.test.ts",
  "item-14/p0/tool-broker-prepare.test.ts",
].map((relative) => path.join(SDK_TEST, relative)));

const RESOLUTION_OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
};

function sourceFile(file: string, source = readFileSync(file, "utf8")): ts.SourceFile {
  return ts.createSourceFile(file, source, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
}

function moduleReferences(file: string, source = readFileSync(file, "utf8")): readonly ModuleReference[] {
  const result: ModuleReference[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      result.push({ specifier: node.moduleSpecifier.text, syntax: "import" });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)) {
      result.push({ specifier: node.moduleSpecifier.text, syntax: "export-from" });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression && ts.isStringLiteralLike(node.moduleReference.expression)) {
      result.push({ specifier: node.moduleReference.expression.text, syntax: "import-equals" });
    } else if (ts.isCallExpression(node) && node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0]!)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        result.push({ specifier: node.arguments[0].text, syntax: "dynamic-import" });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === "require") {
        result.push({ specifier: node.arguments[0].text, syntax: "require" });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile(file, source));
  return result;
}

function resolveReference(fromFile: string, specifier: string): string | undefined {
  return ts.resolveModuleName(specifier, fromFile, RESOLUTION_OPTIONS, ts.sys)
    .resolvedModule?.resolvedFileName;
}

function allTypeScriptFiles(root: string): readonly string[] {
  const output: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else if (entry.isFile() && absolute.endsWith(".ts")) output.push(absolute);
    }
  };
  visit(root);
  return output.sort();
}

function exportedNames(file: string, source = readFileSync(file, "utf8")): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of sourceFile(file, source).statements) {
    if (ts.isExportDeclaration(statement)) {
      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) names.add(element.name.text);
      }
      continue;
    }
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    if (!modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
      }
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) ||
      ts.isEnumDeclaration(statement)) && statement.name) {
      names.add(statement.name.text);
    }
  }
  return names;
}

function hasLegacyReference(file: string, source = readFileSync(file, "utf8")): boolean {
  return moduleReferences(file, source).some(({ specifier }) => {
    const normalized = specifier.replace(/\.js$/, "");
    const resolved = resolveReference(file, specifier);
    if (resolved !== undefined && TARGET_SET.has(resolved)) return false;
    if (normalized.includes("/core/") || normalized.includes("/adapters/")) return false;
    return LEGACY_SUFFIXES.some((suffix) => normalized.endsWith(suffix) ||
      normalized.endsWith(suffix.replace(/^\/function/, "")));
  });
}

function coreBoundaryViolations(file: string, source = readFileSync(file, "utf8")): readonly string[] {
  const violations: string[] = [];
  for (const reference of moduleReferences(file, source)) {
    const specifier = reference.specifier;
    if (/function\/(?:adapters|public|testing|composition)\//.test(specifier) ||
      /\.\.\/(?:adapters|public|testing|composition)\//.test(specifier) ||
      /(?:^|\/)host\//.test(specifier) || /kernel\/admin\//.test(specifier)) {
      violations.push(specifier);
    }
    if (file.includes(`${path.sep}ports${path.sep}`) &&
      /(?:^|\/)application\//.test(specifier)) {
      violations.push(specifier);
    }
  }
  return violations;
}

function exactRefBoundaryViolations(source: string, functionAdmin = false): readonly string[] {
  const violations: string[] = [];
  for (const forbidden of ["admin/core/domain/exact-ref", "validateExactRef", "canonicalExactRefBytes", "REF_KEYS"]) {
    if (source.includes(forbidden)) violations.push(forbidden);
  }
  if (!source.includes("decodeExactRefV1")) violations.push("decodeExactRefV1");
  if (functionAdmin && /function readRef[\s\S]{0,500}(?:Object|safe)IsFrozen/.test(source)) {
    violations.push("expanded-nested-frozen-gate");
  }
  return violations;
}

function assertAcyclicTargetGraph(): void {
  const graph = new Map<string, readonly string[]>();
  for (const file of TARGETS) {
    const edges = moduleReferences(file)
      .map(({ specifier }) => resolveReference(file, specifier))
      .filter((resolved): resolved is string => resolved !== undefined && TARGET_SET.has(resolved));
    graph.set(file, edges);
  }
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
  for (const file of TARGETS) visit(file);
}

describe("ITEM-05 Function catalog core topology revision 1", () => {
  it("keeps catalog, prepare, prompt, and prepared-attempt owners in Function core", () => {
    expect(LEGACY_FILES.filter(existsSync)).toEqual([]);
    expect(TARGETS.filter((file) => !existsSync(file))).toEqual([]);
    expect(existsSync(CORE_INDEX)).toBe(true);
    for (const file of [...allTypeScriptFiles(SDK_SOURCE), ...DIRECT_TESTS]) {
      expect(hasLegacyReference(file), file).toBe(false);
    }
    expect(() => assertAcyclicTargetGraph()).not.toThrow();
  });

  it("keeps the exact 35 core edges in the 11 declared production consumers", () => {
    const coreSet = new Set([...CORE_SOURCES, CORE_INDEX]);
    const counts = PRODUCTION_CONSUMERS.map((file) => moduleReferences(file)
      .filter(({ specifier }) => {
        const resolved = resolveReference(file, specifier);
        return resolved !== undefined && coreSet.has(resolved);
      }).length);
    expect(counts.every((count) => count > 0)).toBe(true);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(35);
    for (const publicFacade of [
      path.join(FUNCTION_SOURCE, "public/contract.ts"),
      path.join(FUNCTION_SOURCE, "public/compiled-schema-validation.ts"),
    ]) {
      const references = moduleReferences(publicFacade);
      expect(references.length, publicFacade).toBeGreaterThan(0);
      expect(references.every(({ specifier }) =>
        resolveReference(publicFacade, specifier) === CORE_INDEX
      ), publicFacade).toBe(true);
    }
    for (const test of DIRECT_TESTS) {
      expect(moduleReferences(test).some(({ specifier }) => {
        const resolved = resolveReference(test, specifier);
        return resolved !== undefined && (coreSet.has(resolved) || ADAPTERS.includes(resolved));
      }), test).toBe(true);
    }
    const governance = readFileSync(path.join(SDK_TEST, "governance/function-p0-surface.test.ts"), "utf8");
    expect(governance).not.toContain("/function/core/");
    expect(governance).toContain("../../src/function-p0.js");
  });

  it("enforces core direction, owner uniqueness, adapter-only factories, and thin public facades", () => {
    for (const file of CORE_SOURCES) {
      expect(coreBoundaryViolations(file), file).toEqual([]);
    }
    const functionFiles = allTypeScriptFiles(FUNCTION_SOURCE);
    const owners = (symbol: string): readonly string[] => functionFiles.filter((file) =>
      file !== CORE_INDEX && exportedNames(file).has(symbol)
    );
    expect(owners("ContractSnapshot")).toEqual([path.join(CORE, "domain/contract.ts")]);
    expect(owners("ProductFunctionSnapshot")).toEqual([path.join(CORE, "domain/product-function.ts")]);
    expect(owners("DefinitionMutationReceipt")).toEqual([path.join(CORE, "application/contract-admin.ts")]);
    expect(owners("FunctionRepositoryPageV1")).toEqual([path.join(CORE, "ports/contract-repository.ts")]);
    expect(owners("createPromptBuilderRegistryPortV1")).toEqual([ADAPTERS[1]]);
    expect(owners("createValidatorRegistryPortV1")).toEqual([ADAPTERS[2]]);
    for (const file of [
      path.join(FUNCTION_SOURCE, "public/contract.ts"),
      path.join(FUNCTION_SOURCE, "public/compiled-schema-validation.ts"),
    ]) {
      expect(sourceFile(file).statements.every(ts.isExportDeclaration), file).toBe(true);
    }
  });

  it("projects every declaration from all Function core sources and no adapter/private symbol", () => {
    const expected = new Set<string>();
    for (const file of CORE_SOURCES) for (const name of exportedNames(file)) expected.add(name);
    const actual = exportedNames(CORE_INDEX);
    expect([...actual].sort()).toEqual([...expected].sort());
    const indexSource = readFileSync(CORE_INDEX, "utf8");
    expect(indexSource).not.toMatch(/export\s+\*/);
    for (const forbidden of [
      "contractType",
      "ContractReferenceTruthPortV1",
      "createPromptBuilderRegistryPortV1",
      "createValidatorRegistryPortV1",
    ]) expect(actual.has(forbidden)).toBe(false);
  });

  it("has no foreign production deep importer or cross-module Application dependency", () => {
    const foreignEdges: string[] = [];
    for (const file of allTypeScriptFiles(SDK_SOURCE)) {
      if (file.startsWith(FUNCTION_SOURCE + path.sep)) continue;
      for (const reference of moduleReferences(file)) {
        const resolved = resolveReference(file, reference.specifier);
        if (resolved && CORE_SOURCES.includes(resolved)) foreignEdges.push(`${file}:${reference.specifier}`);
      }
    }
    expect(foreignEdges).toEqual([]);
    for (const file of CORE_SOURCES) {
      for (const reference of moduleReferences(file)) {
        const resolved = resolveReference(file, reference.specifier);
        if (!resolved || resolved.startsWith(FUNCTION_SOURCE + path.sep)) continue;
        expect(resolved).not.toMatch(/[\\/]application[\\/]/);
      }
    }
  });

  it("keeps repository revision 5-callable and registry implementation adapter-only", () => {
    const functionRepository = readFileSync(path.join(CORE, "ports/function-repository.ts"), "utf8");
    const functionAdmin = readFileSync(path.join(CORE, "application/function-admin.ts"), "utf8");
    expect(functionRepository).not.toContain("extends ContractReferenceTruthPortV1");
    for (const method of ["create", "update", "delete", "get", "list"]) {
      expect(functionAdmin).toContain(`typeof repository.${method} !== \"function\"`);
    }
    expect(functionAdmin).not.toContain("typeof repository.inspect");
    expect(functionAdmin).not.toContain("typeof repository.commitTombstone");
    for (const port of [
      path.join(CORE, "ports/prompt-builder-registry.ts"),
      path.join(CORE, "ports/validator-registry.ts"),
    ]) {
      const source = readFileSync(port, "utf8");
      expect(source).not.toContain("ExecutableAttachmentRegistry");
      expect(source).not.toContain("createAdminError");
      expect(source).not.toContain("export function create");
    }
  });

  it("centralizes all eight ExactRef sites without changing Function Admin nested frozen policy", () => {
    const sites = [
      path.join(CORE, "domain/product-function.ts"),
      path.join(CORE, "application/contract-admin.ts"),
      path.join(CORE, "application/function-admin.ts"),
      path.join(CORE, "application/prompt-builder-attachments.ts"),
      path.join(CORE, "application/validator-attachments.ts"),
      ...ADAPTERS,
    ];
    for (const file of sites) {
      expect(exactRefBoundaryViolations(readFileSync(file, "utf8"),
        file.endsWith("function-admin.ts")), file).toEqual([]);
    }
    for (const adapter of ADAPTERS) {
      expect(readFileSync(adapter, "utf8")).toContain("Object.isFrozen");
    }
  });

  it("kills topology, factory, projector, wrapper, and ExactRef regression mutants", () => {
    const legacy = "/function/domain/contract.js";
    for (const [syntax, source] of [
      ["static", `import { x } from \"..${legacy}\";`],
      ["export", `export { x } from \"..${legacy}\";`],
      ["import-equals", `import x = require(\"..${legacy}\");`],
      ["dynamic", `void import(\"..${legacy}\");`],
      ["require", `require(\"..${legacy}\");`],
    ] as const) expect(hasLegacyReference(`mutant-${syntax}.ts`, source), syntax).toBe(true);

    expect(coreBoundaryViolations(path.join(CORE, "domain/x.ts"),
      'import "../../adapters/x.js"; import "../../../host/contract.js"; import "../../../admin/core/domain/errors.js";'))
      .toHaveLength(3);
    expect(coreBoundaryViolations(path.join(CORE, "ports/x.ts"),
      'import "../application/x.js";')).toHaveLength(1);

    const baselineIndex = readFileSync(CORE_INDEX, "utf8");
    expect(exportedNames(CORE_INDEX, baselineIndex.replace("ContractSnapshot,", ""))
      .has("ContractSnapshot")).toBe(false);
    expect(exportedNames(CORE_INDEX, baselineIndex +
      '\nexport type { ContractReferenceTruthPortV1 } from "./ports/contract-repository.js";')
      .has("ContractReferenceTruthPortV1")).toBe(true);

    const repository = readFileSync(path.join(CORE, "application/function-admin.ts"), "utf8");
    for (const method of ["create", "update", "delete", "get", "list"]) {
      expect(repository.replace(`typeof repository.${method} !== \"function\"`, ""))
        .not.toContain(`typeof repository.${method} !== \"function\"`);
    }
    expect((readFileSync(path.join(CORE, "ports/function-repository.ts"), "utf8") +
      "\ninterface Mutant extends ContractReferenceTruthPortV1 {}"))
      .toContain("extends ContractReferenceTruthPortV1");
    expect((readFileSync(path.join(CORE, "ports/validator-registry.ts"), "utf8") +
      "\nexport function createValidatorRegistryPortV1() {}"))
      .toContain("export function createValidatorRegistryPortV1");

    const exact = readFileSync(path.join(CORE, "application/function-admin.ts"), "utf8");
    for (const mutant of [
      exact.replace("decodeExactRefV1", "validateExactRef"),
      exact + '\nimport { validateExactRef } from "../../../admin/core/domain/exact-ref.js";',
      exact + '\nconst REF_KEYS = ["kind", "id", "revision"] as const;',
      exact.replace(
        "function readRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {",
        "function readRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {\n  if (safeIsFrozen(input as object)) return undefined;",
      ),
    ]) expect(exactRefBoundaryViolations(mutant, true).length).toBeGreaterThan(0);
  });
});
