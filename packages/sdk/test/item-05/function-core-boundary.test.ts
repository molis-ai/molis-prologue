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
const OUTPUT_CONTRACT_SCHEMA_RESOLVER = path.join(
  CORE,
  "application/resolve-output-contract-schema.ts",
);

const CATALOG_CORE_SOURCES = Object.freeze([
  "domain/contract-direction.ts",
  "domain/contract.ts",
  "domain/product-function.ts",
  "domain/prompt-builder.ts",
  "domain/schema-validation.ts",
  "application/compiled-schema-validation.ts",
  "application/contract-admin.ts",
  "application/resolve-output-contract-schema.ts",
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
const M2_FUNCTION_CORE_SOURCES = Object.freeze([
  path.join(CORE, "domain/m2-function.ts"),
  path.join(CORE, "application/m2-function.ts"),
  path.join(CORE, "ports/m2-function.ts"),
]);
const CORE_SOURCES = Object.freeze([
  ...CATALOG_CORE_SOURCES,
  ...PREPARE_CORE_SOURCES,
  ...PROMPT_CORE_SOURCES,
  ...PREPARED_ATTEMPT_CORE_SOURCES,
  ...RUN_CORE_SOURCES,
  ...M2_FUNCTION_CORE_SOURCES,
]);

const REGISTRY_ADAPTERS = Object.freeze([
  path.join(FUNCTION_SOURCE, "adapters/contract-admin-repository.ts"),
  path.join(FUNCTION_SOURCE, "adapters/product-function-admin-repository.ts"),
  path.join(FUNCTION_SOURCE, "adapters/prompt-builder-admin-registry.ts"),
  path.join(FUNCTION_SOURCE, "adapters/validator-admin-registry.ts"),
]);
const WIRE_VALIDATOR_ADAPTER = path.join(
  FUNCTION_SOURCE,
  "adapters/provider-wire-request-validation.ts",
);
const M2_FUNCTION_SOURCE_ADAPTER = path.join(
  FUNCTION_SOURCE,
  "adapters/m2-function-source.ts",
);
const ADAPTERS = Object.freeze([
  ...REGISTRY_ADAPTERS,
  WIRE_VALIDATOR_ADAPTER,
  M2_FUNCTION_SOURCE_ADAPTER,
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

function ownersFor(symbol: string): readonly string[] {
  return allTypeScriptFiles(FUNCTION_SOURCE).filter((file) =>
    file !== CORE_INDEX && exportedNames(file).has(symbol)
  );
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
      /(?:^|\/)host\//.test(specifier) || /kernel\/admin\//.test(specifier) ||
      /\/(?!kernel\/)[^/]+\/core\//.test(specifier)) {
      violations.push(specifier);
    }
    if (file.includes(`${path.sep}ports${path.sep}`) &&
      /(?:^|\/)application\//.test(specifier)) {
      violations.push(specifier);
    }
  }
  return violations;
}

function exactNamedImport(
  node: ts.Statement | undefined,
  moduleName: string,
  typeOnly: boolean,
  expectedNames: readonly string[],
): boolean {
  if (!node || !ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier) ||
    node.moduleSpecifier.text !== moduleName || !node.importClause ||
    node.importClause.isTypeOnly !== typeOnly || node.importClause.name ||
    !node.importClause.namedBindings || !ts.isNamedImports(node.importClause.namedBindings) ||
    node.attributes || node.assertClause) return false;
  const elements = node.importClause.namedBindings.elements;
  return elements.length === expectedNames.length && elements.every((element, index) =>
    !element.isTypeOnly && !element.propertyName && element.name.text === expectedNames[index]);
}

function tinyWireAdapterViolations(sourceText: string): readonly string[] {
  const violations: string[] = [];
  const source = sourceFile(WIRE_VALIDATOR_ADAPTER, sourceText);
  if (source.statements.length !== 4) return ["statement-count"];
  const ownerImport = source.statements[0];
  const portImport = source.statements[1];
  const validateFunction = source.statements[2];
  const factory = source.statements[3];
  if (!exactNamedImport(ownerImport, "../../model/core/index.js", false, [
    "validateProviderWireRequest",
  ])) violations.push("owner-import");
  if (!exactNamedImport(portImport, "../core/ports/run-prepared-attempt-dependencies.js", true, [
    "RunPreparedAttemptProviderWireRequestValidationResultV1",
    "RunPreparedAttemptProviderWireRequestValidationDependencyPort",
  ])) violations.push("port-import");

  let importType = false;
  let nestedDeclaration = false;
  let dynamicDependency = false;
  const visit = (node: ts.Node): void => {
    if (ts.isImportTypeNode(node)) importType = true;
    if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
      node !== validateFunction && node !== factory) nestedDeclaration = true;
    if (ts.isImportEqualsDeclaration(node) ||
      (ts.isCallExpression(node) && (
        node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && ["require", "createRequire", "eval"].includes(node.expression.text))
      )) || (ts.isIdentifier(node) && node.text === "arguments")) dynamicDependency = true;
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (importType) violations.push("import-type");
  if (nestedDeclaration) violations.push("nested-declaration");
  if (dynamicDependency) violations.push("dynamic-dependency");

  const exactOwnerReturnType = (node: ts.TypeNode | undefined): boolean => {
    if (!node || !ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName) ||
      node.typeName.text !== "ReturnType" || node.typeArguments?.length !== 1) return false;
    const argument = node.typeArguments[0];
    return !!argument && ts.isTypeQueryNode(argument) && ts.isIdentifier(argument.exprName) &&
      argument.exprName.text === "validateProviderWireRequest" && !argument.typeArguments;
  };
  const exactCarrier = (node: ts.TypeNode | undefined, name: string): boolean =>
    !!node && ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) &&
    node.typeName.text === name && node.typeArguments?.length === 1 &&
    exactOwnerReturnType(node.typeArguments[0]);
  if (!validateFunction || !ts.isFunctionDeclaration(validateFunction) ||
    validateFunction.modifiers?.length || validateFunction.typeParameters?.length ||
    validateFunction.asteriskToken || !validateFunction.name || validateFunction.name.text !== "validate" ||
    validateFunction.parameters.length !== 1 || !validateFunction.body ||
    !exactCarrier(validateFunction.type, "RunPreparedAttemptProviderWireRequestValidationResultV1")) {
    violations.push("validate-signature");
  } else {
    const parameter = validateFunction.parameters[0];
    if (!parameter || !ts.isIdentifier(parameter.name) || parameter.name.text !== "input" ||
      parameter.dotDotDotToken || parameter.questionToken || parameter.initializer || !parameter.type ||
      parameter.type.kind !== ts.SyntaxKind.UnknownKeyword) violations.push("validate-parameter");
    const statement = validateFunction.body.statements[0];
    if (validateFunction.body.statements.length !== 1 || !statement || !ts.isTryStatement(statement) ||
      !statement.catchClause || statement.catchClause.variableDeclaration || statement.finallyBlock ||
      statement.tryBlock.statements.length !== 2 || statement.catchClause.block.statements.length !== 1) {
      violations.push("validate-body");
    } else {
      const declarationStatement = statement.tryBlock.statements[0];
      const successReturn = statement.tryBlock.statements[1];
      if (!declarationStatement || !ts.isVariableStatement(declarationStatement) ||
        (declarationStatement.declarationList.flags & ts.NodeFlags.Const) === 0 ||
        declarationStatement.declarationList.declarations.length !== 1) {
        violations.push("owner-call-declaration");
      } else {
        const declaration = declarationStatement.declarationList.declarations[0];
        if (!declaration || !ts.isIdentifier(declaration.name) || declaration.name.text !== "value" ||
          declaration.type || !declaration.initializer || !ts.isCallExpression(declaration.initializer) ||
          declaration.initializer.questionDotToken || declaration.initializer.typeArguments?.length ||
          !ts.isIdentifier(declaration.initializer.expression) ||
          declaration.initializer.expression.text !== "validateProviderWireRequest" ||
          declaration.initializer.arguments.length !== 1 ||
          !ts.isIdentifier(declaration.initializer.arguments[0]) ||
          declaration.initializer.arguments[0].text !== "input") violations.push("owner-call");
      }
      const frozenReturn = (
        candidate: ts.Statement | undefined,
        keys: readonly string[],
      ): readonly ts.ObjectLiteralElementLike[] | undefined => {
        if (!candidate || !ts.isReturnStatement(candidate) || !candidate.expression ||
          !ts.isCallExpression(candidate.expression)) return undefined;
        const call = candidate.expression;
        if (call.questionDotToken || call.typeArguments?.length ||
          !ts.isPropertyAccessExpression(call.expression) || call.expression.questionDotToken ||
          !ts.isIdentifier(call.expression.expression) || call.expression.expression.text !== "Object" ||
          call.expression.name.text !== "freeze" || call.arguments.length !== 1 ||
          !ts.isObjectLiteralExpression(call.arguments[0])) return undefined;
        const properties = call.arguments[0].properties;
        const actual = properties.map((property) => ts.isShorthandPropertyAssignment(property)
          ? property.name.text
          : ts.isPropertyAssignment(property) && ts.isIdentifier(property.name)
            ? property.name.text
            : undefined);
        return actual.length === keys.length && actual.every((key, index) => key === keys[index])
          ? properties
          : undefined;
      };
      const constStatus = (property: ts.ObjectLiteralElementLike | undefined, expected: string): boolean =>
        !!property && ts.isPropertyAssignment(property) && ts.isAsExpression(property.initializer) &&
        ts.isStringLiteral(property.initializer.expression) &&
        property.initializer.expression.text === expected && property.initializer.type.getText(source) === "const";
      const success = frozenReturn(successReturn, ["status", "value", "bodyDigest"]);
      if (!success || !constStatus(success[0], "ok") ||
        !success[1] || !ts.isShorthandPropertyAssignment(success[1]) || success[1].name.text !== "value" ||
        !success[2] || !ts.isPropertyAssignment(success[2]) ||
        success[2].initializer.getText(source) !== "value.bodyDigest") violations.push("success-return");
      const failure = frozenReturn(statement.catchClause.block.statements[0], ["status"]);
      if (!failure || !constStatus(failure[0], "error")) violations.push("failure-return");
    }
  }
  if (!factory || !ts.isFunctionDeclaration(factory) || factory.typeParameters?.length ||
    factory.asteriskToken || !factory.name ||
    factory.name.text !== "createProviderWireRequestValidationAdapterV1" ||
    factory.parameters.length !== 0 || !factory.body || factory.body.statements.length !== 1 ||
    !exactCarrier(factory.type, "RunPreparedAttemptProviderWireRequestValidationDependencyPort") ||
    !factory.modifiers || factory.modifiers.length !== 1 ||
    factory.modifiers[0]?.kind !== ts.SyntaxKind.ExportKeyword) {
    violations.push("factory-signature");
  } else {
    const statement = factory.body.statements[0];
    if (!statement || !ts.isReturnStatement(statement) || !statement.expression ||
      !ts.isCallExpression(statement.expression) || statement.expression.questionDotToken ||
      statement.expression.typeArguments?.length ||
      !ts.isPropertyAccessExpression(statement.expression.expression) ||
      statement.expression.expression.questionDotToken ||
      !ts.isIdentifier(statement.expression.expression.expression) ||
      statement.expression.expression.expression.text !== "Object" ||
      statement.expression.expression.name.text !== "freeze" ||
      statement.expression.arguments.length !== 1 ||
      !ts.isObjectLiteralExpression(statement.expression.arguments[0]) ||
      statement.expression.arguments[0].properties.length !== 1 ||
      !ts.isShorthandPropertyAssignment(statement.expression.arguments[0].properties[0]) ||
      statement.expression.arguments[0].properties[0].name.text !== "validate") {
      violations.push("factory-return");
    }
  }
  return violations;
}

function directStrictDiagnostics(sourceText: string): readonly ts.Diagnostic[] {
  const options: ts.CompilerOptions = {
    noEmit: true,
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    useUnknownInCatchVariables: true,
    verbatimModuleSyntax: true,
    isolatedModules: true,
    noEmitOnError: true,
    forceConsistentCasingInFileNames: true,
    skipLibCheck: false,
    target: ts.ScriptTarget.ES2024,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    lib: ["lib.es2024.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types: ["node", "vitest"],
  };
  const host = ts.createCompilerHost(options);
  const originalGetSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) =>
    path.resolve(fileName) === path.resolve(WIRE_VALIDATOR_ADAPTER)
      ? ts.createSourceFile(fileName, sourceText, languageVersion, true, ts.ScriptKind.TS)
      : originalGetSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);
  return ts.getPreEmitDiagnostics(ts.createProgram([WIRE_VALIDATOR_ADAPTER], options, host));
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

function outputContractCompilerViolations(sourceText: string): readonly string[] {
  const violations: string[] = [];
  const secondValidator = "validateCompiledJsonSchema" + "OutputV1";
  const parsed = sourceFile(OUTPUT_CONTRACT_SCHEMA_RESOLVER, sourceText);
  const compilerImports = parsed.statements.filter((statement): statement is ts.ImportDeclaration =>
    ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) &&
    statement.moduleSpecifier.text === "../domain/contract.js");
  const ownerImport = compilerImports[0]?.importClause?.namedBindings;
  if (compilerImports.length !== 1 || !ownerImport || !ts.isNamedImports(ownerImport)) {
    violations.push("compiler-import");
  } else {
    const compiler = ownerImport.elements.filter((element) =>
      element.name.text === "compileContractDefinitionV1");
    if (compiler.length !== 1 || compiler[0]?.propertyName || compiler[0]?.isTypeOnly) {
      violations.push("compiler-import");
    }
  }
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
      node.expression.text === "compileContractDefinitionV1") calls.push(node);
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  if (calls.length !== 1) violations.push("compiler-call-count");
  const directionGate = sourceText.indexOf('snapshot.definition.direction !== "output"');
  if (directionGate < 0 || calls[0] === undefined || calls[0].getStart() <= directionGate) {
    violations.push("direction-before-compiler");
  }
  for (const forbidden of [
    secondValidator,
    "canonicalize",
    "latest",
    "repository",
    "callback",
    "provenance",
    "../../model/",
    "compiler:",
  ]) {
    if (sourceText.includes(forbidden)) violations.push(forbidden);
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
    for (const symbol of [
      "createOutputContractSchemaResolverV1",
      "OutputContractSchemaResolutionErrorCodeV1",
      "OutputContractSchemaResolutionErrorV1",
      "OutputContractSchemaResolutionInputV1",
      "OutputContractSchemaResolutionV1",
      "OutputContractSchemaResolverV1",
    ]) {
      expect(owners(symbol), symbol).toEqual([OUTPUT_CONTRACT_SCHEMA_RESOLVER]);
    }
    expect(owners("FunctionRepositoryPageV1")).toEqual([path.join(CORE, "ports/contract-repository.ts")]);
    expect(owners("createProductFunctionRepositoryAdapterV1")).toEqual([REGISTRY_ADAPTERS[1]]);
    expect(owners("createPromptBuilderRegistryPortV1")).toEqual([REGISTRY_ADAPTERS[2]]);
    expect(owners("createValidatorRegistryPortV1")).toEqual([REGISTRY_ADAPTERS[3]]);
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
    expect(indexSource).toMatch(
      /export\s*\{\s*compileProductFunctionPreparationBindingV1,\s*verifyCompiledProductFunctionPreparationBindingV1,\s*\}\s*from "\.\/domain\/prepare-binding-compile\.js";/,
    );
    expect(indexSource).toMatch(
      /export\s*\{\s*createOutputContractSchemaResolverV1,\s*\}\s*from "\.\/application\/resolve-output-contract-schema\.js";/,
    );
    expect(indexSource).toMatch(
      /export type\s*\{\s*OutputContractSchemaResolutionErrorCodeV1,\s*OutputContractSchemaResolutionErrorV1,\s*OutputContractSchemaResolutionInputV1,\s*OutputContractSchemaResolutionV1,\s*OutputContractSchemaResolverV1,\s*\}\s*from "\.\/application\/resolve-output-contract-schema\.js";/,
    );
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

  it("keeps the Output Contract resolver owner-only, compiler-direct, and privately projected", () => {
    const source = readFileSync(OUTPUT_CONTRACT_SCHEMA_RESOLVER, "utf8");
    expect(moduleReferences(OUTPUT_CONTRACT_SCHEMA_RESOLVER)).toEqual([
      { specifier: "../../../kernel/core/index.js", syntax: "import" },
      { specifier: "../../../kernel/identity.js", syntax: "import" },
      { specifier: "./contract-admin.js", syntax: "import" },
      { specifier: "../domain/contract.js", syntax: "import" },
    ]);
    expect(coreBoundaryViolations(OUTPUT_CONTRACT_SCHEMA_RESOLVER)).toEqual([]);
    expect([...exportedNames(OUTPUT_CONTRACT_SCHEMA_RESOLVER)].sort()).toEqual([
      "OutputContractSchemaResolutionErrorCodeV1",
      "OutputContractSchemaResolutionErrorV1",
      "OutputContractSchemaResolutionInputV1",
      "OutputContractSchemaResolutionV1",
      "OutputContractSchemaResolverV1",
      "createOutputContractSchemaResolverV1",
    ]);

    expect(outputContractCompilerViolations(source)).toEqual([]);
    const gateThenCompile = [
      'if (snapshot.definition.direction !== "output") {',
      "        return relationMismatch();",
      "      }",
      "      const compiled = compileContractDefinitionV1(snapshot.definition);",
    ].join("\n");
    const compilerMutants = Object.freeze([
      source.replace(
        "const compiled = compileContractDefinitionV1(snapshot.definition);",
        "compileContractDefinitionV1(snapshot.definition);\n      " +
          "const compiled = compileContractDefinitionV1(snapshot.definition);",
      ),
      source.replace(gateThenCompile, [
        "const compiled = compileContractDefinitionV1(snapshot.definition);",
        '      if (snapshot.definition.direction !== "output") {',
        "        return relationMismatch();",
        "      }",
      ].join("\n")),
      source
        .replace("compileContractDefinitionV1,", "compileContractDefinitionV1 as compileOutputContract,")
        .replace("compileContractDefinitionV1(snapshot.definition)",
          "compileOutputContract(snapshot.definition)"),
      source.replace("contracts: ContractAdminServiceV1;", [
        "contracts: ContractAdminServiceV1;",
        "  compiler: typeof compileContractDefinitionV1;",
      ].join("\n")),
      source + `\nvoid ${"validateCompiledJsonSchema" + "OutputV1"};\n`,
      source + "\nconst provenanceValidator = true;\n",
    ]);
    for (const mutant of compilerMutants) {
      expect(mutant).not.toBe(source);
      expect(outputContractCompilerViolations(mutant)).not.toEqual([]);
    }

    const targetEdges = moduleReferences(OUTPUT_CONTRACT_SCHEMA_RESOLVER)
      .map(({ specifier }) => resolveReference(OUTPUT_CONTRACT_SCHEMA_RESOLVER, specifier))
      .filter((resolved): resolved is string => resolved !== undefined && TARGET_SET.has(resolved))
      .sort();
    expect(targetEdges).toEqual([
      path.join(CORE, "application/contract-admin.ts"),
      path.join(CORE, "domain/contract.ts"),
    ].sort());
    const targetIncoming = TARGETS.filter((file) => file !== OUTPUT_CONTRACT_SCHEMA_RESOLVER &&
      moduleReferences(file).some(({ specifier }) =>
        resolveReference(file, specifier) === OUTPUT_CONTRACT_SCHEMA_RESOLVER));
    expect(targetIncoming).toEqual([]);
    expect(() => assertAcyclicTargetGraph()).not.toThrow();

    const internalNames = exportedNames(OUTPUT_CONTRACT_SCHEMA_RESOLVER);
    const foreignProjections = allTypeScriptFiles(SDK_SOURCE).filter((file) =>
      file !== OUTPUT_CONTRACT_SCHEMA_RESOLVER &&
      file !== CORE_INDEX &&
      [...internalNames].some((name) => exportedNames(file).has(name))
    );
    expect(foreignProjections).toEqual([]);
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
      ...REGISTRY_ADAPTERS,
    ];
    for (const file of sites) {
      expect(exactRefBoundaryViolations(readFileSync(file, "utf8"),
        file.endsWith("function-admin.ts")), file).toEqual([]);
    }
    for (const adapter of REGISTRY_ADAPTERS) {
      expect(readFileSync(adapter, "utf8")).toContain("Object.isFrozen");
    }
  });

  it("keeps Model wire validation adapter-only and rejects every typed structural mutant", () => {
    const canonical = readFileSync(WIRE_VALIDATOR_ADAPTER, "utf8");
    expect(tinyWireAdapterViolations(canonical)).toEqual([]);
    expect(directStrictDiagnostics(canonical)).toEqual([]);
    const coreModelEdges = CORE_SOURCES.flatMap((file) => moduleReferences(file)
      .filter(({ specifier }) => specifier.includes("model/core"))
      .map(({ specifier }) => `${file}:${specifier}`));
    expect(coreModelEdges).toEqual([]);
    expect(moduleReferences(WIRE_VALIDATOR_ADAPTER)).toEqual([
      { specifier: "../../model/core/index.js", syntax: "import" },
      { specifier: "../core/ports/run-prepared-attempt-dependencies.js", syntax: "import" },
    ]);

    const successFreeze = 'Object.freeze({ status: "ok" as const, value, bodyDigest: value.bodyDigest })';
    const errorFreeze = 'Object.freeze({ status: "error" as const })';
    const factoryFreeze = "Object.freeze({ validate })";
    const mutants = Object.freeze([
      ["owner-optional", canonical.replace("validateProviderWireRequest(input)", "validateProviderWireRequest?.(input)")],
      ["success-freeze-optional", canonical.replace(successFreeze, successFreeze.replace("Object.freeze", "Object.freeze?."))],
      ["error-freeze-optional", canonical.replace(errorFreeze, errorFreeze.replace("Object.freeze", "Object.freeze?."))],
      ["factory-freeze-optional", canonical.replace(factoryFreeze, factoryFreeze.replace("Object.freeze", "Object.freeze?."))],
      ["validate-generic", canonical.replace("function validate(", "function validate<Value>(")],
      ["factory-generic", canonical.replace("createProviderWireRequestValidationAdapterV1()", "createProviderWireRequestValidationAdapterV1<Value>()")],
      ["success-freeze-type-argument", canonical.replace(
        successFreeze,
        successFreeze.replace("Object.freeze(", "Object.freeze<RunPreparedAttemptProviderWireRequestValidationResultV1<ReturnType<typeof validateProviderWireRequest>>>("),
      )],
      ["error-freeze-type-argument", canonical.replace(
        errorFreeze,
        errorFreeze.replace("Object.freeze(", "Object.freeze<RunPreparedAttemptProviderWireRequestValidationResultV1<ReturnType<typeof validateProviderWireRequest>>>("),
      )],
      ["factory-freeze-type-argument", canonical.replace(
        factoryFreeze,
        factoryFreeze.replace("Object.freeze(", "Object.freeze<{ validate: typeof validate }>("),
      )],
      ["owner-import-attributes", canonical.replace(
        'from "../../model/core/index.js";',
        'from "../../model/core/index.js" with { type: "javascript" };',
      )],
      ["import-type", canonical.replace(
        "ReturnType<typeof validateProviderWireRequest>",
        'ReturnType<typeof import("../../model/core/index.js").validateProviderWireRequest>',
      )],
      ["alias", canonical
        .replace("{ validateProviderWireRequest }", "{ validateProviderWireRequest as ownerValidate }")
        .replaceAll("validateProviderWireRequest>", "ownerValidate>")
        .replace("validateProviderWireRequest(input)", "ownerValidate(input)")],
      ["nested-function", canonical.replace(
        "try {\n    const value",
        "try {\n    function nested() {}\n    const value",
      )],
      ["nested-class", canonical.replace(
        "try {\n    const value",
        "try {\n    class Nested {}\n    const value",
      )],
      ["conditional-owner-call", canonical.replace(
        "const value = validateProviderWireRequest(input);",
        "const value = true ? validateProviderWireRequest(input) : validateProviderWireRequest(input);",
      )],
      ["early-return", canonical.replace(
        "try {\n    const value",
        `if (false) return ${errorFreeze};\n  try {\n    const value`,
      )],
      ["extra-import", `import { createHash } from "node:crypto";\n${canonical}`],
      ["export-from", `${canonical}\nexport { validateProviderWireRequest } from "../../model/core/index.js";`],
      ["import-equals", `import fs = require("node:fs");\n${canonical}`],
      ["dynamic-import", canonical.replace(
        "try {\n    const value",
        'try {\n    void import("../../model/core/index.js");\n    const value',
      )],
      ["require", canonical.replace(
        "try {\n    const value",
        'try {\n    void require("../../model/core/index.js");\n    const value',
      )],
      ["create-require", `import { createRequire } from "node:module";\n${canonical.replace(
        "try {\n    const value",
        "try {\n    void createRequire(import.meta.url);\n    const value",
      )}`],
      ["arguments", canonical.replace(
        "try {\n    const value",
        "try {\n    void arguments;\n    const value",
      )],
      ["eval", canonical.replace(
        "try {\n    const value",
        'try {\n    void eval("input");\n    const value',
      )],
    ]);
    for (const [name, mutant] of mutants) {
      expect(mutant, name).not.toBe(canonical);
      expect(tinyWireAdapterViolations(mutant), name).not.toEqual([]);
      expect(directStrictDiagnostics(mutant), name).toEqual([]);
    }
  }, 60_000);

  it("registers the M2 Product Function source without relaxing the wire adapter predicate", () => {
    expect(M2_FUNCTION_CORE_SOURCES.every((file) => existsSync(file))).toBe(true);
    expect(existsSync(M2_FUNCTION_SOURCE_ADAPTER)).toBe(true);
    const coreModelEdges = CORE_SOURCES.flatMap((file) => moduleReferences(file)
      .filter(({ specifier }) => specifier.includes("model/"))
      .map(({ specifier }) => `${file}:${specifier}`));
    expect(coreModelEdges).toEqual([]);
    const adapterModelIndexImports = ADAPTERS.filter((file) => moduleReferences(file)
      .some(({ specifier }) => specifier === "../../model/core/index.js"));
    expect(adapterModelIndexImports).toEqual([WIRE_VALIDATOR_ADAPTER, M2_FUNCTION_SOURCE_ADAPTER]);
    const adapterSource = readFileSync(M2_FUNCTION_SOURCE_ADAPTER, "utf8");
    expect(adapterSource).not.toContain("createM2ModelCallSourceV1");
    expect(adapterSource).not.toContain("M2ModelCallStartInputV1");
    expect(adapterSource).not.toMatch(/model\.start\s*\(/);
    expect(adapterSource).not.toContain("function/public");
    expect(adapterSource).not.toContain("model/adapters");
    expect(adapterSource).not.toContain("model/core/application");
    expect(exportedNames(M2_FUNCTION_SOURCE_ADAPTER).has("createM2ProductFunctionSourceV1")).toBe(true);
    expect(exportedNames(CORE_INDEX).has("createM2ProductFunctionSourceV1")).toBe(false);
    expect(ownersFor("createM2ProductFunctionRuntimeV1")).toEqual([
      path.join(CORE, "application/m2-function.ts"),
    ]);
    const incoming = TARGETS.filter((file) => file !== M2_FUNCTION_SOURCE_ADAPTER &&
      moduleReferences(file).some(({ specifier }) =>
        resolveReference(file, specifier) === M2_FUNCTION_SOURCE_ADAPTER));
    expect(incoming).toEqual([]);
    expect(() => assertAcyclicTargetGraph()).not.toThrow();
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
