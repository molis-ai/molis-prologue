import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

type ModuleReference = Readonly<{
  specifier: string | null;
  syntax: "dynamic-import" | "export-from" | "import" | "import-equals" | "require" | "require-alias";
}>;

type ResolvedEdge = ModuleReference & Readonly<{
  fromFile: string;
  resolvedFile: string | null;
}>;

const SDK_SOURCE = fileURLToPath(new URL("../../src/", import.meta.url));
const SESSION_SOURCE = path.join(SDK_SOURCE, "session");
const SESSION_CORE = path.join(SESSION_SOURCE, "core");
const SESSION_CORE_DOMAIN = path.join(SESSION_CORE, "domain");
const SESSION_CORE_INDEX = path.join(SESSION_CORE, "index.ts");
const AGGREGATE = path.join(SESSION_CORE_DOMAIN, "operation-aggregate.ts");
const OPERATION_CLASSIFICATION = path.join(SESSION_CORE_DOMAIN, "operation-classification.ts");
const OPERATION_REF = path.join(SESSION_CORE_DOMAIN, "operation-ref.ts");
const SESSION_LIFECYCLE = path.join(SESSION_CORE_DOMAIN, "session-lifecycle.ts");
const SESSION_CLASSIFICATION = path.join(SESSION_CORE_DOMAIN, "session-classification.ts");
const FLAT_DOMAIN_AGGREGATE_CONSUMERS = new Set([
  "preparation-begin-proposal.ts",
  "preparation-finalize-proposal.ts",
  "preparation-stage-proposal.ts",
].map((relative) => path.join(SESSION_SOURCE, "domain", relative)));
const FLAT_DOMAIN_CLASSIFICATION_CONSUMERS = new Set([
  "session-directory-entry.ts",
  "session-directory-query.ts",
  "session-purge-preview-digest.ts",
].map((relative) => path.join(SESSION_SOURCE, "domain", relative)));
const APPLICATION_PORT_INDEX_CONSUMERS = new Set([
  path.join(SESSION_SOURCE, "application/session-service.ts"),
  path.join(SESSION_SOURCE, "ports/session-repository.ts"),
  path.join(SESSION_SOURCE, "ports/session-directory-source.ts"),
]);
const KERNEL_CORE = path.join(SDK_SOURCE, "kernel/core");
const KERNEL_IDENTITY = path.join(SDK_SOURCE, "kernel/identity.ts");
const KERNEL_SHA256 = path.join(SDK_SOURCE, "kernel/sha256.ts");
const DIRECT_TESTS = [
  "attempt-state.test.ts",
  "attempt-usage-receipt-digests.test.ts",
  "memory-parity.test.ts",
  "operation-kind.test.ts",
  "operation-ref.test.ts",
  "operation-service.test.ts",
  "operation-state.test.ts",
  "preparation-fail-copy.test.ts",
  "preparation-fail-transition.test.ts",
  "preparation-finalize-proposal.test.ts",
  "preparation-stage-proposal.test.ts",
  "preparation-fail-cas.test.ts",
  "settle-attempt-usage-binding.test.ts",
  "settle-attempt-usage-receipt-get.test.ts",
  "session-domain.test.ts",
  "session-persistence.test.ts",
  "session-state.test.ts",
  "usage-settle-binding.test.ts",
].map((relative) => fileURLToPath(new URL(relative, import.meta.url)));
const LEGACY_FILES = [
  "attempt.ts",
  "operation.ts",
  "transitions.ts",
  "operation-ref.ts",
  "operation-kind.ts",
  "attempt-state.ts",
  "usage-settle-binding.ts",
  "session.ts",
  "session-state.ts",
  "session-persistence.ts",
].map((relative) => path.join(SESSION_SOURCE, "domain", relative));
const LEGACY_SUFFIXES = Object.freeze([
  "/session/domain/attempt",
  "/session/domain/operation",
  "/session/domain/transitions",
  "/session/domain/operation-ref",
  "/session/domain/operation-kind",
  "/session/domain/attempt-state",
  "/session/domain/usage-settle-binding",
  "/session/domain/session",
  "/session/domain/session-state",
  "/session/domain/session-persistence",
]);
const RESOLUTION_OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
};
const SESSION_LIFECYCLE_EXPORTS = Object.freeze([
  "SessionState",
  "SessionPersistence",
  "SessionSnapshot",
  "SessionCoreRecord",
  "CreateSessionCoreInput",
  "SessionKeyDestructionProof",
  "SessionKeyDisposition",
  "SessionStateCommand",
  "TransitionSessionCoreInput",
  "ProjectP0SessionSnapshotInput",
  "SessionDomainErrorCode",
  "SessionDomainResult",
  "createSessionCore",
  "transitionSessionCore",
  "projectP0SessionSnapshot",
] as const);
const SESSION_CLASSIFICATION_EXPORTS = Object.freeze([
  "SessionStateV1",
  "SessionStateValueV1",
  "SessionStateResultV1",
  "classifySessionStateV1",
  "SessionPersistenceV1",
  "SessionPersistenceValueV1",
  "SessionPersistenceResultV1",
  "classifySessionPersistenceV1",
] as const);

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

function sourceNamedExports(file: string, override?: string): readonly string[] {
  const names: string[] = [];
  for (const statement of parse(file, override).statements) {
    if (
      !(
        ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement)
      ) ||
      statement.name === undefined ||
      statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) !== true
    ) {
      continue;
    }
    names.push(statement.name.text);
  }
  return names;
}

function indexNamedExports(target: string, override?: string): readonly string[] {
  const names: string[] = [];
  for (const statement of parse(SESSION_CORE_INDEX, override).statements) {
    if (
      !ts.isExportDeclaration(statement) ||
      !statement.exportClause ||
      !ts.isNamedExports(statement.exportClause) ||
      !statement.moduleSpecifier ||
      !ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      continue;
    }
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      SESSION_CORE_INDEX,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    if (resolved === undefined || path.resolve(resolved) !== target) continue;
    for (const element of statement.exportClause.elements) {
      names.push(element.propertyName === undefined
        ? element.name.text
        : `${element.propertyName.text}:${element.name.text}`);
    }
  }
  return names.sort();
}

function moduleReferences(sourceFile: ts.SourceFile): readonly ModuleReference[] {
  const references: ModuleReference[] = [];
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "import" });
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "export-from" });
    } else if (
      ts.isImportEqualsDeclaration(statement) &&
      ts.isExternalModuleReference(statement.moduleReference) &&
      statement.moduleReference.expression &&
      ts.isStringLiteralLike(statement.moduleReference.expression)
    ) {
      references.push({ specifier: statement.moduleReference.expression.text, syntax: "import-equals" });
    }
  }
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      references.push({
        specifier: node.arguments.length >= 1 && ts.isStringLiteralLike(node.arguments[0]!)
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
  return isInside(file, SESSION_CORE) || isInside(file, KERNEL_CORE) ||
    file === KERNEL_IDENTITY || file === KERNEL_SHA256;
}

function coreDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(SESSION_CORE), overrides).filter((edge) =>
    edge.resolvedFile === null || !allowedCoreTarget(edge.resolvedFile),
  );
}

function isLegacySpecifier(specifier: string | null): boolean {
  if (specifier === null) return false;
  const normalized = specifier.replace(/\\/g, "/").replace(/\.(?:[cm]?js|tsx?)$/, "");
  return LEGACY_SUFFIXES.some((suffix) => normalized.endsWith(suffix)) ||
    /^(?:\.\.\/)+domain\/(?:attempt|operation|transitions|operation-ref|operation-kind|attempt-state|usage-settle-binding|session|session-state|session-persistence)$/.test(normalized);
}

function legacyDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges([...sourceFiles(SDK_SOURCE), ...DIRECT_TESTS], overrides).filter((edge) =>
    isLegacySpecifier(edge.specifier) ||
    (edge.resolvedFile !== null && LEGACY_FILES.includes(edge.resolvedFile)),
  );
}

function deepImportViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const consumers = sourceFiles(SDK_SOURCE).filter((file) => !isInside(file, SESSION_CORE));
  return resolvedEdges(consumers, overrides).filter((edge) =>
    edge.resolvedFile !== null &&
    isInside(edge.resolvedFile, SESSION_CORE_DOMAIN) &&
    !(edge.resolvedFile === AGGREGATE && FLAT_DOMAIN_AGGREGATE_CONSUMERS.has(edge.fromFile)) &&
    !(edge.resolvedFile === SESSION_CLASSIFICATION && FLAT_DOMAIN_CLASSIFICATION_CONSUMERS.has(edge.fromFile)),
  );
}

function flatDomainCoreIndexViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(path.join(SESSION_SOURCE, "domain")), overrides).filter((edge) =>
    edge.resolvedFile === SESSION_CORE_INDEX,
  );
}

let baseDeclarationLocations: ReadonlyMap<string, readonly string[]> | undefined;

function collectDeclarationLocations(
  overrides: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  const locations = new Map<string, string[]>();
  for (const file of sourceFiles(SESSION_SOURCE)) {
    function visit(node: ts.Node): void {
      const name =
        (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ||
          ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) ||
          ts.isEnumDeclaration(node))
          ? node.name?.text
          : ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
          ? node.name.text
          : undefined;
      if (name !== undefined) locations.set(name, [...(locations.get(name) ?? []), file]);
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, overrides.get(file)), visit);
  }
  return locations;
}

function declarationLocations(
  name: string,
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  if (overrides.size > 0) return collectDeclarationLocations(overrides).get(name) ?? [];
  baseDeclarationLocations ??= collectDeclarationLocations(overrides);
  return baseDeclarationLocations.get(name) ?? [];
}

function literalUnionLocations(
  names: ReadonlySet<string>,
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const locations: string[] = [];
  for (const file of sourceFiles(SESSION_SOURCE)) {
    function visit(node: ts.Node): void {
      if (
        ts.isTypeAliasDeclaration(node) &&
        names.has(node.name.text) &&
        ts.isUnionTypeNode(node.type) &&
        node.type.types.every((member) => ts.isLiteralTypeNode(member) && ts.isStringLiteralLike(member.literal))
      ) {
        locations.push(`${file}#${node.name.text}`);
      }
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, overrides.get(file)), visit);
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
        (ts.isPropertyAccessExpression(expression) && expression.name.text === name)
      ) {
        count += 1;
      }
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(file, override), visit);
  return count;
}

function localRefParserSignals(override?: string): readonly string[] {
  const signals = new Set<string>();
  function visit(node: ts.Node): void {
    if (
      ((ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
        node.name !== undefined && ts.isIdentifier(node.name) &&
        /(?:readExactDataValues|isOperationId|isRevision|OPERATION_ID_PATTERN|OPERATION_REF_KEYS)/.test(node.name.text))
    ) {
      signals.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(OPERATION_REF, override), visit);
  return [...signals].sort();
}

function multiNodeSccs(overrides: ReadonlyMap<string, string> = new Map()): readonly (readonly string[])[] {
  const files = sourceFiles(SESSION_SOURCE);
  const fileSet = new Set(files);
  const adjacency = new Map(files.map((file) => [
    file,
    resolvedEdges([file], overrides).flatMap((edge) =>
      edge.resolvedFile !== null && fileSet.has(edge.resolvedFile) ? [edge.resolvedFile] : []),
  ]));
  let nextIndex = 0;
  const indexByFile = new Map<string, number>();
  const lowByFile = new Map<string, number>();
  const stack: string[] = [];
  const stacked = new Set<string>();
  const groups: string[][] = [];
  function visit(file: string): void {
    indexByFile.set(file, nextIndex);
    lowByFile.set(file, nextIndex);
    nextIndex += 1;
    stack.push(file);
    stacked.add(file);
    for (const target of adjacency.get(file) ?? []) {
      if (!indexByFile.has(target)) {
        visit(target);
        lowByFile.set(file, Math.min(lowByFile.get(file)!, lowByFile.get(target)!));
      } else if (stacked.has(target)) {
        lowByFile.set(file, Math.min(lowByFile.get(file)!, indexByFile.get(target)!));
      }
    }
    if (lowByFile.get(file) !== indexByFile.get(file)) return;
    const group: string[] = [];
    while (stack.length > 0) {
      const member = stack.pop()!;
      stacked.delete(member);
      group.push(member);
      if (member === file) break;
    }
    if (group.length > 1) groups.push(group.sort());
  }
  for (const file of files) {
    if (!indexByFile.has(file)) visit(file);
  }
  return groups.sort((left, right) => left[0]!.localeCompare(right[0]!));
}

function indexTargets(override?: string): readonly string[] {
  const targets: string[] = [];
  for (const statement of parse(SESSION_CORE_INDEX, override).statements) {
    if (!ts.isExportDeclaration(statement)) continue;
    if (!statement.exportClause || !ts.isNamedExports(statement.exportClause) ||
      !statement.moduleSpecifier || !ts.isStringLiteralLike(statement.moduleSpecifier)) {
      targets.push("non-explicit");
      continue;
    }
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      SESSION_CORE_INDEX,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    targets.push(resolved === undefined ? "unresolved" : path.resolve(resolved));
  }
  return targets.sort();
}

describe("WO-ITEM-04-018 Session Operation core topology", () => {
  it("removes all legacy owners/specifiers and exposes one explicit core index", () => {
    expect(LEGACY_FILES.filter(existsSync)).toEqual([]);
    expect(legacyDependencyViolations()).toEqual([]);
    expect(indexTargets()).toEqual([
      AGGREGATE,
      AGGREGATE,
      OPERATION_CLASSIFICATION,
      OPERATION_CLASSIFICATION,
      OPERATION_REF,
      OPERATION_REF,
      SESSION_LIFECYCLE,
      SESSION_LIFECYCLE,
      SESSION_CLASSIFICATION,
      SESSION_CLASSIFICATION,
    ].sort());
  });

  it("keeps aggregate, classification, Operation ref, and Session owners exact", () => {
    for (const name of [
      "AttemptRecordV1",
      "OperationRecordV1",
      "OperationAttemptCommandV1",
      "OperationDomainResult",
      "transitionOperation",
      "createOperation",
      "retryOperationAsNew",
      "projectAttemptSnapshot",
      "projectOperationSnapshot",
      "compileUsageSettleBindingV1",
    ]) {
      expect(declarationLocations(name)).toEqual([AGGREGATE]);
    }
    for (const name of [
      "OperationKindV1",
      "AttemptStateV1",
      "classifyOperationKindV1",
      "classifyAttemptStateV1",
    ]) {
      expect(declarationLocations(name)).toEqual([OPERATION_CLASSIFICATION]);
    }
    expect(declarationLocations("OperationRefValidationResult")).toEqual([OPERATION_REF]);
    expect(declarationLocations("validateOperationRef")).toEqual([OPERATION_REF]);
    for (const name of SESSION_LIFECYCLE_EXPORTS) {
      expect(declarationLocations(name)).toEqual([SESSION_LIFECYCLE]);
    }
    for (const name of SESSION_CLASSIFICATION_EXPORTS) {
      expect(declarationLocations(name)).toEqual([SESSION_CLASSIFICATION]);
    }
    expect(sourceNamedExports(SESSION_LIFECYCLE)).toEqual(SESSION_LIFECYCLE_EXPORTS);
    expect(sourceNamedExports(SESSION_CLASSIFICATION)).toEqual(SESSION_CLASSIFICATION_EXPORTS);
    expect(indexNamedExports(SESSION_LIFECYCLE)).toEqual([...SESSION_LIFECYCLE_EXPORTS].sort());
    expect(indexNamedExports(SESSION_CLASSIFICATION)).toEqual([...SESSION_CLASSIFICATION_EXPORTS].sort());
  });

  it("closes core dependencies, consumer imports, SCCs, aliases, and ExactRef delegation", () => {
    expect(coreDependencyViolations()).toEqual([]);
    expect(deepImportViolations()).toEqual([]);
    expect(flatDomainCoreIndexViolations()).toEqual([]);
    expect(multiNodeSccs()).toEqual([]);
    expect(literalUnionLocations(new Set(["OperationKind", "OperationKindV1"]))).toEqual([
      `${AGGREGATE}#OperationKind`,
    ]);
    expect(literalUnionLocations(new Set(["AttemptState", "AttemptStateV1"]))).toEqual([
      `${AGGREGATE}#AttemptState`,
    ]);
    expect(literalUnionLocations(new Set(["SessionState", "SessionStateV1"]))).toEqual([
      `${SESSION_LIFECYCLE}#SessionState`,
    ]);
    expect(literalUnionLocations(new Set(["SessionPersistence", "SessionPersistenceV1"]))).toEqual([
      `${SESSION_LIFECYCLE}#SessionPersistence`,
    ]);
    expect(localRefParserSignals()).toEqual([]);
    expect(identifierCallCount(OPERATION_REF, "decodeExactRefV1")).toBe(1);
    for (const consumer of APPLICATION_PORT_INDEX_CONSUMERS) {
      expect(resolvedEdges([consumer]).some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(true);
    }
    for (const consumer of FLAT_DOMAIN_CLASSIFICATION_CONSUMERS) {
      expect(resolvedEdges([consumer]).some((edge) => edge.resolvedFile === SESSION_CLASSIFICATION)).toBe(true);
    }
  });

  it.each([
    ["static import", `import "../../domain/operation.js";`, "import"],
    ["export-from", `export * from "../../domain/transitions.js";`, "export-from"],
    ["import-equals", `import old = require("../../domain/attempt.js");`, "import-equals"],
    ["dynamic import", `void import("../../domain/operation-ref.js");`, "dynamic-import"],
    ["require", `const old = require("../../domain/operation-kind.js");`, "require"],
  ] as const)("rejects the old %s mutant", (_label, source, syntax) => {
    const violations = legacyDependencyViolations(new Map([[OPERATION_CLASSIFICATION, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      fromFile: OPERATION_CLASSIFICATION,
      resolvedFile: null,
      syntax,
    });
  });

  it.each([
    ["static import", `import "../../domain/session.js";`, "import"],
    ["export-from", `export * from "../../domain/session-state.js";`, "export-from"],
    ["import-equals", `import old = require("../../domain/session-persistence.js");`, "import-equals"],
    ["dynamic import", `void import("../../domain/session.js");`, "dynamic-import"],
    ["require", `const old = require("../../domain/session-state.js");`, "require"],
  ] as const)("rejects the old Session %s mutant", (_label, source, syntax) => {
    const violations = legacyDependencyViolations(new Map([[SESSION_CLASSIFICATION, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      fromFile: SESSION_CLASSIFICATION,
      resolvedFile: null,
      syntax,
    });
  });

  it.each([
    ["application", `import "../core/domain/operation-aggregate.js";`],
    ["foreign", `import "../../session/core/domain/operation-ref.js";`],
  ] as const)("rejects the %s direct core deep-import mutant", (kind, source) => {
    const mutant = kind === "application"
      ? path.join(SESSION_SOURCE, "application/operation-service.ts")
      : path.join(SDK_SOURCE, "model/domain/model-call.ts");
    const violations = deepImportViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]!.resolvedFile === AGGREGATE || violations[0]!.resolvedFile === OPERATION_REF).toBe(true);
  });

  it("allows the three frozen flat Domain aggregate imports and rejects a core-index mutant", () => {
    for (const consumer of FLAT_DOMAIN_AGGREGATE_CONSUMERS) {
      expect(resolvedEdges([consumer]).some((edge) => edge.resolvedFile === AGGREGATE)).toBe(true);
    }
    const mutant = path.join(SESSION_SOURCE, "domain/preparation-begin-proposal.ts");
    const violations = flatDomainCoreIndexViolations(new Map([
      [mutant, `import "../core/index.js";`],
    ]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      fromFile: mutant,
      resolvedFile: SESSION_CORE_INDEX,
      syntax: "import",
    });
  });

  it("allows only the three frozen flat Domain classification imports and keeps Application/Ports on index", () => {
    for (const consumer of FLAT_DOMAIN_CLASSIFICATION_CONSUMERS) {
      const edges = resolvedEdges([consumer]);
      expect(edges.some((edge) => edge.resolvedFile === SESSION_CLASSIFICATION)).toBe(true);
      expect(edges.some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(false);
    }
    for (const consumer of APPLICATION_PORT_INDEX_CONSUMERS) {
      const edges = resolvedEdges([consumer]);
      expect(edges.some((edge) => edge.resolvedFile === SESSION_CORE_INDEX)).toBe(true);
      expect(edges.some((edge) => edge.resolvedFile === SESSION_LIFECYCLE ||
        edge.resolvedFile === SESSION_CLASSIFICATION)).toBe(false);
    }
    const mutant = path.join(SESSION_SOURCE, "domain/session-directory-query.ts");
    expect(flatDomainCoreIndexViolations(new Map([
      [mutant, `import "../core/index.js";`],
    ]))).toEqual([expect.objectContaining({
      fromFile: mutant,
      resolvedFile: SESSION_CORE_INDEX,
      syntax: "import",
    })]);
    const application = path.join(SESSION_SOURCE, "application/session-service.ts");
    expect(deepImportViolations(new Map([
      [application, `import "../core/domain/session-lifecycle.js";`],
    ]))).toEqual([expect.objectContaining({
      fromFile: application,
      resolvedFile: SESSION_LIFECYCLE,
      syntax: "import",
    })]);
  });

  it("kills missing and extra Session named exports in the explicit core index", () => {
    const index = readFileSync(SESSION_CORE_INDEX, "utf8");
    const missing = index.replace("  SessionState,\n", "");
    const extra = index.replace(
      "  SessionState,\n",
      "  SessionState,\n  SessionState as LegacySessionState,\n",
    );
    expect(indexNamedExports(SESSION_LIFECYCLE, missing)).not.toEqual(
      [...SESSION_LIFECYCLE_EXPORTS].sort(),
    );
    expect(indexNamedExports(SESSION_LIFECYCLE, extra)).not.toEqual(
      [...SESSION_LIFECYCLE_EXPORTS].sort(),
    );
  });

  it.each([
    ["static", `import "../../../host/contract.js";`, "import"],
    ["export", `export * from "../../../storage/atomic-store.js";`, "export-from"],
    ["import-equals", `import raw = require("../../../host/contract.js");`, "import-equals"],
    ["dynamic", `void import("../../../session/application/operation-service.js");`, "dynamic-import"],
    ["require", `const raw = require("../../../session/ports/operation-repository.js");`, "require"],
    ["require alias", `const load = require; void load("../../../host/contract.js");`, "require-alias"],
    ["unresolved", `import "../../../host/not-a-real-module.js";`, "import"],
  ] as const)("rejects the core reverse-edge %s mutant", (_label, source, syntax) => {
    const violations = coreDependencyViolations(new Map([[AGGREGATE, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: AGGREGATE, syntax });
  });

  it("kills second owner, duplicate literal union, local parser, and SCC mutants", () => {
    const classification = readFileSync(OPERATION_CLASSIFICATION, "utf8");
    const operationRef = readFileSync(OPERATION_REF, "utf8");
    expect(declarationLocations("OperationKind", new Map([
      [OPERATION_CLASSIFICATION, `${classification}\nexport type OperationKind = "shadow";\n`],
    ]))).toEqual([AGGREGATE, OPERATION_CLASSIFICATION]);
    expect(literalUnionLocations(new Set(["AttemptState", "AttemptStateV1"]), new Map([
      [OPERATION_CLASSIFICATION, classification.replace(
        "export type AttemptStateV1 = AttemptState;",
        'export type AttemptStateV1 = "prepared" | "unknown";',
      )],
    ]))).toEqual([
      `${AGGREGATE}#AttemptState`,
      `${OPERATION_CLASSIFICATION}#AttemptStateV1`,
    ]);
    expect(localRefParserSignals(`${operationRef}\nfunction isOperationId(): boolean { return true; }\n`))
      .toEqual(["isOperationId"]);
    expect(multiNodeSccs(new Map([
      [OPERATION_CLASSIFICATION, `import "../index.js";\n${classification}`],
    ]))).not.toEqual([]);

    const sessionClassification = readFileSync(SESSION_CLASSIFICATION, "utf8");
    expect(declarationLocations("SessionState", new Map([
      [SESSION_CLASSIFICATION, `${sessionClassification}\nexport type SessionState = "shadow";\n`],
    ]))).toEqual([SESSION_CLASSIFICATION, SESSION_LIFECYCLE]);
    expect(literalUnionLocations(new Set(["SessionPersistence", "SessionPersistenceV1"]), new Map([
      [SESSION_CLASSIFICATION, sessionClassification.replace(
        "export type SessionPersistenceV1 = SessionPersistence;",
        'export type SessionPersistenceV1 = "ephemeral" | "encrypted";',
      )],
    ]))).toEqual([
      `${SESSION_CLASSIFICATION}#SessionPersistenceV1`,
      `${SESSION_LIFECYCLE}#SessionPersistence`,
    ]);
    expect(multiNodeSccs(new Map([
      [SESSION_CLASSIFICATION, `import "../index.js";\n${sessionClassification}`],
    ]))).not.toEqual([]);
  });
});
