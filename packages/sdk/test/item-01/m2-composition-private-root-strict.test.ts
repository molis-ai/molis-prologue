import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  parseRfProductionOwnership,
  scanMutationAuthority,
} from "../../../../scripts/check-write-owners.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const M2_PATH = fileURLToPath(new URL("../../src/composition/m2-runtime.ts", import.meta.url));
const ITEM04_PATH = fileURLToPath(new URL(
  "../../src/composition/item04-result-resource-application.ts",
  import.meta.url,
));
const CAPABILITY_PRESETS_PATH = fileURLToPath(new URL(
  "../../src/composition/capability-presets.ts",
  import.meta.url,
));
const ARCHITECTURE_PATH = resolve(ROOT, "docs/product/architecture.md");
const M2_SOURCE = readFileSync(M2_PATH, "utf8");
const ITEM04_SOURCE = readFileSync(ITEM04_PATH, "utf8");
const ARCHITECTURE_SOURCE = readFileSync(ARCHITECTURE_PATH, "utf8");

const STRICT_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2024,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  useUnknownInCatchVariables: true,
  verbatimModuleSyntax: true,
  isolatedModules: true,
  types: [],
  lib: ["lib.es2024.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  skipLibCheck: false,
  noEmit: true,
};

type SourceOverrides = ReadonlyMap<string, string>;

function createPrivateRootProgram(overrides: SourceOverrides = new Map()): ts.Program {
  const host = ts.createCompilerHost(STRICT_OPTIONS, true);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
    const replacement = overrides.get(fileName);
    return replacement === undefined
      ? getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile)
      : ts.createSourceFile(fileName, replacement, languageVersion, true, ts.ScriptKind.TS);
  };
  return ts.createProgram({
    rootNames: [M2_PATH],
    options: STRICT_OPTIONS,
    host,
  });
}

function sourceOrThrow(program: ts.Program, path: string): ts.SourceFile {
  const source = program.getSourceFile(path);
  if (!source) throw new Error(`missing source ${path}`);
  return source;
}

function diagnostics(program: ts.Program): readonly ts.Diagnostic[] {
  return Object.freeze([
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ]);
}

function formatDiagnostics(rows: readonly ts.Diagnostic[]): readonly string[] {
  return rows.map((row) => {
    const location = row.file && row.start !== undefined
      ? row.file.getLineAndCharacterOfPosition(row.start)
      : undefined;
    return `${row.file?.fileName ?? "<global>"}:${location ? location.line + 1 : 0}:` +
      `${location ? location.character + 1 : 0} TS${row.code} ` +
      ts.flattenDiagnosticMessageText(row.messageText, " ");
  });
}

function walk(node: ts.Node, visit: (candidate: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

function resolveAlias(checker: ts.TypeChecker, symbol: ts.Symbol | undefined): ts.Symbol | undefined {
  return symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0
    ? checker.getAliasedSymbol(symbol)
    : symbol;
}

function symbolAt(checker: ts.TypeChecker, node: ts.Node): ts.Symbol | undefined {
  return resolveAlias(checker, checker.getSymbolAtLocation(node));
}

function importedTarget(
  checker: ts.TypeChecker,
  source: ts.SourceFile,
  name: string,
): ts.Symbol | undefined {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const specifier = bindings.elements.find((candidate) => candidate.name.text === name);
    if (specifier) return symbolAt(checker, specifier.name);
  }
  return undefined;
}

function topLevelTypeAlias(source: ts.SourceFile, name: string): ts.TypeAliasDeclaration | undefined {
  return source.statements.find((statement): statement is ts.TypeAliasDeclaration =>
    ts.isTypeAliasDeclaration(statement) && statement.name.text === name
  );
}

function readonlyLiteral(node: ts.TypeNode): ts.TypeLiteralNode | undefined {
  if (
    !ts.isTypeReferenceNode(node) ||
    !ts.isIdentifier(node.typeName) ||
    node.typeName.text !== "Readonly" ||
    node.typeArguments?.length !== 1
  ) {
    return undefined;
  }
  const inner = node.typeArguments[0];
  return inner && ts.isTypeLiteralNode(inner) ? inner : undefined;
}

function memberName(member: ts.TypeElement): string | undefined {
  const name = member.name;
  return name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined;
}

function propertySignature(literal: ts.TypeLiteralNode, name: string): ts.PropertySignature | undefined {
  return literal.members.find((member): member is ts.PropertySignature =>
    ts.isPropertySignature(member) && memberName(member) === name
  );
}

function stringLiteralUnion(node: ts.TypeNode): readonly string[] | undefined {
  const nodes = ts.isUnionTypeNode(node) ? node.types : [node];
  const values: string[] = [];
  for (const candidate of nodes) {
    if (!ts.isLiteralTypeNode(candidate) || !ts.isStringLiteral(candidate.literal)) return undefined;
    values.push(candidate.literal.text);
  }
  return Object.freeze(values);
}

function indexedPath(node: ts.TypeNode): Readonly<{
  root: ts.TypeReferenceNode;
  keys: readonly string[];
}> | undefined {
  if (ts.isTypeReferenceNode(node)) return Object.freeze({ root: node, keys: Object.freeze([]) });
  if (!ts.isIndexedAccessTypeNode(node)) return undefined;
  const parent = indexedPath(node.objectType);
  if (!parent || !ts.isLiteralTypeNode(node.indexType) || !ts.isStringLiteral(node.indexType.literal)) {
    return undefined;
  }
  return Object.freeze({
    root: parent.root,
    keys: Object.freeze([...parent.keys, node.indexType.literal.text]),
  });
}

function returnTypeFactorySymbol(checker: ts.TypeChecker, node: ts.TypeNode): ts.Symbol | undefined {
  if (
    !ts.isTypeReferenceNode(node) ||
    !ts.isIdentifier(node.typeName) ||
    node.typeName.text !== "ReturnType" ||
    node.typeArguments?.length !== 1
  ) {
    return undefined;
  }
  const query = node.typeArguments[0];
  return query && ts.isTypeQueryNode(query) && ts.isIdentifier(query.exprName)
    ? symbolAt(checker, query.exprName)
    : undefined;
}

function propertyChain(node: ts.Expression): readonly string[] | undefined {
  if (ts.isIdentifier(node)) return Object.freeze([node.text]);
  if (!ts.isPropertyAccessExpression(node) || node.questionDotToken) return undefined;
  const left = propertyChain(node.expression);
  return left ? Object.freeze([...left, node.name.text]) : undefined;
}

function rootIdentifier(node: ts.Expression): ts.Identifier | undefined {
  if (ts.isIdentifier(node)) return node;
  return ts.isPropertyAccessExpression(node) ? rootIdentifier(node.expression) : undefined;
}

function ancestorWhere<T extends ts.Node>(
  node: ts.Node,
  predicate: (candidate: ts.Node) => candidate is T,
): T | undefined {
  let current = node.parent;
  while (current) {
    if (predicate(current)) return current;
    current = current.parent;
  }
  return undefined;
}

function unwrapExpression(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) || ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) || ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function frozenObjectLiteral(node: ts.Expression | undefined): ts.ObjectLiteralExpression | undefined {
  if (
    !node ||
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression) ||
    !ts.isIdentifier(node.expression.expression) ||
    node.expression.expression.text !== "Object" ||
    node.expression.name.text !== "freeze" ||
    node.arguments.length !== 1
  ) {
    return undefined;
  }
  const value = node.arguments[0];
  return value && ts.isObjectLiteralExpression(value) ? value : undefined;
}

function containsSymbol(checker: ts.TypeChecker, node: ts.Node, expected: ts.Symbol): boolean {
  let found = false;
  walk(node, (candidate) => {
    if (ts.isIdentifier(candidate) && symbolAt(checker, candidate) === expected) found = true;
  });
  return found;
}

function forbiddenSyntax(node: ts.Node): readonly string[] {
  const violations: string[] = [];
  walk(node, (candidate) => {
    if (ts.isAsExpression(candidate) || ts.isTypeAssertionExpression(candidate)) {
      violations.push("assertion");
    }
    if (ts.isNonNullExpression(candidate)) violations.push("non-null");
    if (candidate.kind === ts.SyntaxKind.AnyKeyword) violations.push("explicit-any");
  });
  const text = node.getFullText();
  if (/@ts-(?:ignore|expect-error)/.test(text)) violations.push("ignore-directive");
  return Object.freeze(violations);
}

function methodSymbolFromImportedOwner(
  checker: ts.TypeChecker,
  source: ts.SourceFile,
  importName: string,
  path: readonly string[],
  ownerKind: "type" | "factory",
): ts.Symbol | undefined {
  const owner = importedTarget(checker, source, importName);
  if (!owner) return undefined;
  let current: ts.Type;
  if (ownerKind === "factory") {
    const factoryType = checker.getTypeOfSymbolAtLocation(owner, owner.valueDeclaration ?? source);
    const signature = checker.getSignaturesOfType(factoryType, ts.SignatureKind.Call)[0];
    if (!signature) return undefined;
    current = checker.getReturnTypeOfSignature(signature);
  } else {
    current = checker.getDeclaredTypeOfSymbol(owner);
  }
  let property: ts.Symbol | undefined;
  for (const segment of path) {
    property = checker.getPropertyOfType(current, segment);
    if (!property) return undefined;
    current = checker.getTypeOfSymbolAtLocation(property, property.valueDeclaration ?? source);
  }
  return resolveAlias(checker, property);
}

type ForwarderSpec = Readonly<{
  source: "item04" | "m2";
  chain: readonly string[];
  count: number;
  ownerImport: string;
  ownerPath: readonly string[];
  ownerKind: "type" | "factory";
  directArgument: boolean;
}>;

const FORWARDERS: readonly ForwarderSpec[] = Object.freeze([
  Object.freeze({ source: "item04", chain: ["secureContent", "provisionKeyScope"], count: 1, ownerImport: "PrologueHost", ownerPath: ["secureContent", "provisionKeyScope"], ownerKind: "type", directArgument: false }),
  Object.freeze({ source: "item04", chain: ["resultResourceService", "get"], count: 1, ownerImport: "createResultResourceApplicationService", ownerPath: ["get"], ownerKind: "factory", directArgument: true }),
  Object.freeze({ source: "item04", chain: ["resultResourceService", "read"], count: 1, ownerImport: "createResultResourceApplicationService", ownerPath: ["read"], ownerKind: "factory", directArgument: true }),
  Object.freeze({ source: "item04", chain: ["sessionRepository", "getSession"], count: 1, ownerImport: "createAtomicSessionRepository", ownerPath: ["getSession"], ownerKind: "factory", directArgument: true }),
  Object.freeze({ source: "item04", chain: ["operationRepository", "list"], count: 1, ownerImport: "createOperationRepository", ownerPath: ["list"], ownerKind: "factory", directArgument: true }),
  Object.freeze({ source: "item04", chain: ["eventStore", "inspect"], count: 1, ownerImport: "createEventJournalStore", ownerPath: ["inspect"], ownerKind: "factory", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "recoveryDeps", "getSession"], count: 1, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["recoveryDeps", "getSession"], ownerKind: "type", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "recoveryDeps", "list"], count: 1, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["recoveryDeps", "list"], ownerKind: "type", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "recoveryDeps", "inspect"], count: 1, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["recoveryDeps", "inspect"], ownerKind: "type", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "sessions", "create"], count: 1, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["sessions", "create"], ownerKind: "type", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "sessions", "get"], count: 2, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["sessions", "get"], ownerKind: "type", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "operations", "prepare"], count: 2, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["operations", "prepare"], ownerKind: "type", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "operations", "get"], count: 1, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["operations", "get"], ownerKind: "type", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "events", "read"], count: 1, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["events", "read"], ownerKind: "type", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "resultResources", "get"], count: 1, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["resultResources", "get"], ownerKind: "type", directArgument: true }),
  Object.freeze({ source: "m2", chain: ["kit", "resultResources", "read"], count: 1, ownerImport: "Item04SessionOperationEventResourceV1", ownerPath: ["resultResources", "read"], ownerKind: "type", directArgument: true }),
]);

function auditPrivateRoot(program: ts.Program): readonly string[] {
  const checker = program.getTypeChecker();
  const item04 = sourceOrThrow(program, ITEM04_PATH);
  const m2 = sourceOrThrow(program, M2_PATH);
  const violations: string[] = [];
  const fail = (condition: boolean, label: string): void => {
    if (!condition) violations.push(label);
  };

  const kitAlias = topLevelTypeAlias(item04, "Item04SessionOperationEventResourceV1");
  const kitLiteral = kitAlias ? readonlyLiteral(kitAlias.type) : undefined;
  fail(Boolean(kitAlias && kitLiteral), "kit:readonly-owner-literal");

  const assertFactoryPick = (propertyName: string, factoryName: string, keys: readonly string[]): void => {
    const property = kitLiteral && propertySignature(kitLiteral, propertyName);
    const node = property?.type;
    const validReference = node && ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) &&
      node.typeName.text === "Pick" && node.typeArguments?.length === 2;
    fail(Boolean(validReference), `kit.${propertyName}:pick`);
    if (!validReference || !node || !ts.isTypeReferenceNode(node)) return;
    const ownerNode = node.typeArguments?.[0];
    const keyNode = node.typeArguments?.[1];
    const owner = ownerNode ? returnTypeFactorySymbol(checker, ownerNode) : undefined;
    fail(owner === importedTarget(checker, item04, factoryName), `kit.${propertyName}:factory-owner-symbol`);
    const actualKeys = keyNode ? stringLiteralUnion(keyNode) : undefined;
    fail(
      Boolean(actualKeys && actualKeys.length === keys.length && keys.every((key) => actualKeys.includes(key))),
      `kit.${propertyName}:owner-keys`,
    );
  };
  assertFactoryPick("sessions", "createSessionApplicationService", ["create", "get"]);
  assertFactoryPick("operations", "createOperationApplicationService", [
    "prepare", "prepareAttempt", "get", "markDispatched", "settleAttempt",
    "markAttemptUnknown", "cancel", "replayTerminal",
    "failAttemptPreparation", "inspectRetryableAttemptFailure",
  ]);
  assertFactoryPick("events", "createCanonicalEventJournal", ["read"]);
  assertFactoryPick("resultResources", "createResultResourceApplicationService", ["get", "read"]);

  const recoveryProperty = kitLiteral && propertySignature(kitLiteral, "recoveryDeps");
  const recoveryLiteral = recoveryProperty?.type ? readonlyLiteral(recoveryProperty.type) : undefined;
  fail(Boolean(recoveryLiteral), "kit.recoveryDeps:readonly-owner-literal");
  for (const [name, factoryName] of [
    ["getSession", "createAtomicSessionRepository"],
    ["list", "createOperationRepository"],
    ["inspect", "createEventJournalStore"],
  ] as const) {
    const property = recoveryLiteral && propertySignature(recoveryLiteral, name);
    const indexed = property?.type ? indexedPath(property.type) : undefined;
    const owner = indexed ? returnTypeFactorySymbol(checker, indexed.root) : undefined;
    fail(
      Boolean(indexed && indexed.keys.length === 1 && indexed.keys[0] === name &&
        owner === importedTarget(checker, item04, factoryName)),
      `kit.recoveryDeps.${name}:factory-owner-indexed-access`,
    );
  }

  if (kitAlias) {
    const kitType = checker.getTypeAtLocation(kitAlias.name);
    for (const path of [
      ["sessions", "create"], ["sessions", "get"],
      ["operations", "prepare"], ["operations", "prepareAttempt"], ["operations", "get"],
      ["operations", "markDispatched"], ["operations", "settleAttempt"],
      ["operations", "markAttemptUnknown"], ["operations", "cancel"], ["operations", "replayTerminal"],
      ["operations", "failAttemptPreparation"], ["operations", "inspectRetryableAttemptFailure"],
      ["events", "read"], ["resultResources", "get"], ["resultResources", "read"],
      ["recoveryDeps", "getSession"], ["recoveryDeps", "list"], ["recoveryDeps", "inspect"],
    ] as const) {
      let current = kitType;
      let owner: ts.Symbol | undefined;
      for (const segment of path) {
        owner = checker.getPropertyOfType(current, segment);
        if (!owner) break;
        current = checker.getTypeOfSymbolAtLocation(owner, owner.valueDeclaration ?? kitAlias);
      }
      const signatures = owner ? checker.getSignaturesOfType(current, ts.SignatureKind.Call) : [];
      fail(signatures.length === 1, `kit.${path.join(".")}:exact-signature`);
      const signature = signatures[0];
      if (!signature) continue;
      fail(signature.parameters.length === 1, `kit.${path.join(".")}:single-parameter`);
      const parameter = signature.parameters[0];
      const parameterType = parameter
        ? checker.getTypeOfSymbolAtLocation(parameter, parameter.valueDeclaration ?? kitAlias)
        : undefined;
      const returnType = checker.getReturnTypeOfSignature(signature);
      const broad = ts.TypeFlags.Any | ts.TypeFlags.Never | ts.TypeFlags.Unknown;
      fail(Boolean(parameterType && (parameterType.flags & broad) === 0), `kit.${path.join(".")}:parameter-not-broad`);
      fail((returnType.flags & broad) === 0, `kit.${path.join(".")}:return-not-broad`);
    }
  }

  const scopeAlias = topLevelTypeAlias(m2, "AttachmentScope");
  const scopeLiteral = scopeAlias && ts.isTypeLiteralNode(scopeAlias.type) ? scopeAlias.type : undefined;
  fail(Boolean(scopeLiteral), "scope:type-literal");
  for (const [propertyName, keys] of [
    ["operations", ["operations"]],
    ["sessionGet", ["sessions", "get"]],
    ["operationsPrepare", ["operations", "prepare"]],
  ] as const) {
    const property = scopeLiteral && propertySignature(scopeLiteral, propertyName);
    const indexed = property?.type ? indexedPath(property.type) : undefined;
    const rootName = indexed?.root.typeName;
    const root = rootName && ts.isIdentifier(rootName) ? symbolAt(checker, rootName) : undefined;
    fail(
      Boolean(indexed && indexed.keys.length === keys.length &&
        keys.every((key, index) => indexed.keys[index] === key) &&
        root === importedTarget(checker, m2, "Item04SessionOperationEventResourceV1")),
      `scope.${propertyName}:kit-indexed-access`,
    );
    if (property) fail(forbiddenSyntax(property).length === 0, `scope.${propertyName}:no-cast`);
  }

  const scopeAssignments = new Map<string, ts.BinaryExpression[]>();
  walk(m2, (node) => {
    if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return;
    const chain = propertyChain(node.left);
    if (!chain || chain.length !== 2 || chain[0] !== "scope") return;
    const rows = scopeAssignments.get(chain[1]!) ?? [];
    rows.push(node);
    scopeAssignments.set(chain[1]!, rows);
  });
  for (const name of ["item04", "identity", "operations", "sessionGet", "operationsPrepare"] as const) {
    const rows = scopeAssignments.get(name) ?? [];
    fail(rows.length === 1, `scope.${name}:single-assignment`);
    for (const row of rows) fail(forbiddenSyntax(row.right).length === 0, `scope.${name}:assignment-no-cast`);
  }
  const operationAssignment = scopeAssignments.get("operations")?.[0];
  fail(
    Boolean(operationAssignment && propertyChain(operationAssignment.right)?.join(".") === "kit.operations"),
    "scope.operations:direct-kit-assignment",
  );

  const item04ScopeProperty = scopeLiteral && propertySignature(scopeLiteral, "item04");
  const item04ScopeType = item04ScopeProperty?.type;
  fail(
    Boolean(item04ScopeType && ts.isTypeReferenceNode(item04ScopeType) &&
      ts.isIdentifier(item04ScopeType.typeName) &&
      symbolAt(checker, item04ScopeType.typeName) === importedTarget(checker, m2, "Item04SessionOperationEventResourceV1")),
    "scope.item04:exact-kit-type",
  );
  const identityScopeProperty = scopeLiteral && propertySignature(scopeLiteral, "identity");
  const identityScopeType = identityScopeProperty?.type;
  fail(
    Boolean(identityScopeType && ts.isTypeReferenceNode(identityScopeType) &&
      ts.isIdentifier(identityScopeType.typeName) &&
      symbolAt(checker, identityScopeType.typeName) === importedTarget(checker, m2, "RuntimeIdentity")),
    "scope.identity:exact-owner-type",
  );

  const composeTarget = importedTarget(checker, m2, "composeItem04SessionOperationEventResourceV1");
  const composeCalls: ts.CallExpression[] = [];
  const kitDeclarations: ts.VariableDeclaration[] = [];
  walk(m2, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
      symbolAt(checker, node.expression) === composeTarget) composeCalls.push(node);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "kit") {
      kitDeclarations.push(node);
    }
  });
  fail(composeCalls.length === 1, "kit-cache:single-compose-call");
  fail(kitDeclarations.length === 3, "kit-cache:model-session-and-m3-kit-bindings");
  const composeCall = composeCalls[0];
  const modelKit = kitDeclarations.find((row) => row.initializer === composeCall);
  const sessionKit = kitDeclarations.find((row) =>
    row.initializer !== undefined && propertyChain(row.initializer)?.join(".") === "scope.item04" &&
    ancestorWhere(row, (node): node is ts.MethodDeclaration =>
      ts.isMethodDeclaration(node) && memberName(node) === "attach"
    ) !== undefined
  );
  const m3Kit = kitDeclarations.find((row) =>
    row.initializer !== undefined && propertyChain(row.initializer)?.join(".") === "scope.item04" &&
    ancestorWhere(row, ts.isFunctionDeclaration)?.name?.text === "createRuntime"
  );
  fail(Boolean(modelKit), "kit-cache:model-attach-constructs");
  fail(Boolean(sessionKit), "kit-cache:session-reads-scope");
  fail(Boolean(m3Kit), "kit-cache:m3-reads-scope");
  if (composeCall) {
    const branch = ancestorWhere(composeCall, ts.isIfStatement);
    fail(Boolean(branch?.expression.getText(m2).includes('module === "model"')), "kit-cache:model-branch-only");
  }
  if (sessionKit) {
    const branch = ancestorWhere(sessionKit, ts.isIfStatement);
    fail(Boolean(branch?.expression.getText(m2).includes('module === "session"')), "kit-cache:session-branch-only");
  }
  const exactKitTarget = importedTarget(checker, m2, "Item04SessionOperationEventResourceV1");
  const moduleKitCaches = m2.statements.flatMap((statement) => {
    if (!ts.isVariableStatement(statement)) return [];
    return statement.declarationList.declarations.filter((declaration) => {
      return Boolean(declaration.type && exactKitTarget && containsSymbol(checker, declaration.type, exactKitTarget));
    });
  });
  fail(moduleKitCaches.length === 0, "kit-cache:no-module-global-cache");
  const item04Assignment = scopeAssignments.get("item04")?.[0];
  const identityAssignment = scopeAssignments.get("identity")?.[0];
  const modelKitSymbol = modelKit && ts.isIdentifier(modelKit.name) ? symbolAt(checker, modelKit.name) : undefined;
  fail(
    Boolean(item04Assignment && ts.isIdentifier(item04Assignment.right) &&
      symbolAt(checker, item04Assignment.right) === modelKitSymbol),
    "kit-cache:assigned-to-runtime-scope",
  );
  fail(
    Boolean(identityAssignment && ts.isIdentifier(identityAssignment.right) && identityAssignment.right.text === "identity"),
    "kit-cache:identity-assigned-with-kit",
  );

  const identityChecks: ts.CallExpression[] = [];
  walk(m2, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "sameRuntimeIdentity") {
      identityChecks.push(node);
    }
  });
  fail(identityChecks.length === 1, "kit-cache:single-session-identity-check");
  const identityCheck = identityChecks[0];
  fail(
    Boolean(identityCheck && identityCheck.arguments.length === 2 &&
      propertyChain(identityCheck.arguments[0]!)?.join(".") === "scope.identity" &&
      propertyChain(identityCheck.arguments[1]!)?.join(".") === "identity"),
    "kit-cache:session-identity-operands",
  );

  const modelGuard = composeCall && ancestorWhere(composeCall, (node): node is ts.Block =>
    ts.isBlock(node) && ts.isMethodDeclaration(node.parent) && memberName(node.parent) === "attach"
  )?.statements.find((statement): statement is ts.IfStatement =>
    ts.isIfStatement(statement) && statement.end < composeCall.pos
  );
  const modelGuardText = modelGuard?.getText(m2) ?? "";
  for (const signal of [
    "!scope.live", "scope.item04 !== undefined", "scope.identity !== undefined",
    "scope.operations !== undefined", "scope.sessionGet !== undefined",
    "scope.operationsPrepare !== undefined", "scope.model !== undefined", "scope.binding !== undefined",
  ]) {
    fail(modelGuardText.includes(signal), `kit-cache:model-duplicate-guard:${signal}`);
  }
  fail(modelGuardText.includes("rejectOptions"), "kit-cache:model-guard-rejects");

  const sessionAttach = sessionKit && ancestorWhere(sessionKit, (node): node is ts.MethodDeclaration =>
    ts.isMethodDeclaration(node) && memberName(node) === "attach"
  );
  const sessionGuard = sessionAttach?.body?.statements.find((statement): statement is ts.IfStatement =>
    ts.isIfStatement(statement)
  );
  const sessionGuardText = sessionGuard?.getText(m2) ?? "";
  for (const signal of [
    "!scope.live", "!kit", "!scope.identity", "sameRuntimeIdentity(scope.identity, identity)",
    "scope.session !== undefined", "scope.operations !== kit.operations", "!scope.sessionGet",
    "!scope.operationsPrepare",
  ]) {
    fail(sessionGuardText.includes(signal), `kit-cache:session-guard:${signal}`);
  }
  fail(sessionGuardText.includes("rejectOptions"), "kit-cache:session-guard-rejects");

  const modelOperationDelegations: ts.PropertyAssignment[] = [];
  const m3SessionDelegations: ts.PropertyAssignment[] = [];
  const m3PrepareDelegations: ts.PropertyAssignment[] = [];
  const mutationDelegates = new Set([
    "prepareAttempt", "markDispatched", "settleAttempt", "markAttemptUnknown",
    "failAttemptPreparation", "inspectRetryableAttemptFailure",
  ]);
  const operationInitializerTarget = (
    initializer: ts.Expression,
    name: string,
  ): ts.PropertyAccessExpression | undefined => {
    if (name === "replayTerminal") {
      if (!ts.isArrowFunction(initializer) || initializer.parameters.length !== 1) return undefined;
      if (!ts.isCallExpression(initializer.body) || initializer.body.arguments.length !== 1) return undefined;
      const callee = initializer.body.expression;
      if (!ts.isPropertyAccessExpression(callee) ||
        propertyChain(callee)?.join(".") !== "kit.operations.replayTerminal") return undefined;
      const projected = unwrapExpression(initializer.body.arguments[0]!);
      if (!ts.isCallExpression(projected) || projected.arguments.length !== 1) return undefined;
      if (!ts.isIdentifier(projected.expression) ||
        projected.expression.text !== "projectM2ModelReplayTerminalRefV1") return undefined;
      return callee;
    }
    if (!mutationDelegates.has(name)) {
      return ts.isPropertyAccessExpression(initializer) &&
        propertyChain(initializer)?.join(".") === `kit.operations.${name}`
        ? initializer
        : undefined;
    }
    if (!ts.isCallExpression(initializer) || initializer.arguments.length !== 1 ||
      !ts.isPropertyAccessExpression(initializer.expression) || initializer.expression.name.text !== "bind") {
      return undefined;
    }
    const target = initializer.expression.expression;
    return ts.isPropertyAccessExpression(target) &&
      propertyChain(target)?.join(".") === `kit.operations.${name}` &&
      propertyChain(initializer.arguments[0]!)?.join(".") === "kit.operations"
      ? target
      : undefined;
  };
  walk(m2, (node) => {
    if (!ts.isPropertyAssignment(node) ||
      (!ts.isIdentifier(node.name) && !ts.isStringLiteral(node.name))) return;
    const chain = propertyChain(node.initializer);
    if (node.name.text === "operations") {
      const literal = frozenObjectLiteral(node.initializer);
      const members = literal?.properties.flatMap((property) =>
        ts.isPropertyAssignment(property) &&
        (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
        operationInitializerTarget(property.initializer, property.name.text)
          ? [property]
          : []
      );
      const expected = [
        "prepare", "prepareAttempt", "markDispatched", "settleAttempt",
        "markAttemptUnknown", "cancel", "replayTerminal",
        "failAttemptPreparation", "inspectRetryableAttemptFailure",
      ];
      if (members?.length === expected.length && expected.every((name) =>
        members.some((member) => member.name.getText(m2) === name)
      )) {
        modelOperationDelegations.push(node);
      }
    }
    if (node.name.text === "sessionGet" && chain?.join(".") === "scope.sessionGet") {
      m3SessionDelegations.push(node);
    }
    if (node.name.text === "operationsPrepare" && chain?.join(".") === "scope.operationsPrepare") {
      m3PrepareDelegations.push(node);
    }
  });
  fail(modelOperationDelegations.length === 1, "kit-cache:model-consumes-kit-operations-once");
  const modelOperationsLiteral = modelOperationDelegations[0]
    ? frozenObjectLiteral(modelOperationDelegations[0].initializer)
    : undefined;
  for (const name of [
    "prepare", "prepareAttempt", "markDispatched", "settleAttempt",
    "markAttemptUnknown", "cancel", "replayTerminal",
    "failAttemptPreparation", "inspectRetryableAttemptFailure",
  ] as const) {
    const member = modelOperationsLiteral?.properties.find((property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text === name
    );
    const expected = methodSymbolFromImportedOwner(
      checker,
      m2,
      "Item04SessionOperationEventResourceV1",
      ["operations", name],
      "type",
    );
    const target = member ? operationInitializerTarget(member.initializer, name) : undefined;
    const actual = target ? symbolAt(checker, target.name) : undefined;
    fail(Boolean(member && expected && actual === expected), `kit-cache:model-operation-owner:${name}`);
  }
  fail(m3SessionDelegations.length === 1, "kit-cache:m3-consumes-scope-session-callable");
  fail(m3PrepareDelegations.length === 1, "kit-cache:m3-consumes-scope-operation-callable");
  for (const node of [...modelOperationDelegations, ...m3SessionDelegations, ...m3PrepareDelegations]) {
    fail(forbiddenSyntax(node).length === 0, "kit-cache:delegation-no-cast");
  }

  const forbiddenMutationMethods = ["prepareAttempt", "markDispatched", "settleAttempt", "markAttemptUnknown"] as const;
  let computedOperationDispatch = false;
  walk(m2, (node) => {
    if (ts.isElementAccessExpression(node) &&
      ["kit.operations", "scope.operations"].includes(node.expression.getText(m2))) {
      computedOperationDispatch = true;
    }
  });
  fail(!computedOperationDispatch, "mutation-delegation:no-computed-dispatch");
  for (const name of forbiddenMutationMethods) {
    const expected = methodSymbolFromImportedOwner(
      checker,
      m2,
      "Item04SessionOperationEventResourceV1",
      ["operations", name],
      "type",
    );
    const directCalls: ts.CallExpression[] = [];
    walk(m2, (node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        symbolAt(checker, node.expression.name) === expected) directCalls.push(node);
    });
    fail(directCalls.length === 0, `mutation-direct-call:${name}:zero`);
  }
  const secureDestroy = methodSymbolFromImportedOwner(
    checker,
    item04,
    "PrologueHost",
    ["secureContent", "destroy"],
    "type",
  );
  const secureDestroyDirectCalls: ts.CallExpression[] = [];
  const secureDestroyBinds: ts.CallExpression[] = [];
  walk(item04, (node) => {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    if (symbolAt(checker, node.expression.name) === secureDestroy) secureDestroyDirectCalls.push(node);
    const chain = propertyChain(node.expression);
    if (chain?.join(".") !== "secureContent.destroy.bind" || node.arguments.length !== 1) return;
    const target = node.expression.expression;
    const argument = node.arguments[0];
    if (ts.isPropertyAccessExpression(target) && symbolAt(checker, target.name) === secureDestroy &&
      propertyChain(argument)?.join(".") === "secureContent") secureDestroyBinds.push(node);
  });
  fail(secureDestroyDirectCalls.length === 0, "secure-destroy:direct-call-zero");
  fail(secureDestroyBinds.length === 1, "secure-destroy:single-exact-bound-delegate");
  if (secureDestroyBinds[0]) fail(forbiddenSyntax(secureDestroyBinds[0]).length === 0, "secure-destroy:no-cast");

  const shutdownDeclarations: ts.VariableDeclaration[] = [];
  walk(m2, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "shutdown") {
      shutdownDeclarations.push(node);
    }
  });
  fail(shutdownDeclarations.length === 1, "shutdown:single-runtime-gate");
  const shutdownText = shutdownDeclarations[0]?.getText(m2) ?? "";
  fail(shutdownText.includes("scope.live = false"), "shutdown:invalidates-live-before-inner");
  fail(
    shutdownText.includes("invalidateM2AcceptedModelRuntimeBindingV1(scope.binding)"),
    "shutdown:invalidates-model-binding-before-inner",
  );
  fail(shutdownText.indexOf("scope.live = false") < shutdownText.indexOf("inner.shutdown(input)"), "shutdown:live-order");
  fail(
    shutdownText.indexOf("invalidateM2AcceptedModelRuntimeBindingV1(scope.binding)") <
      shutdownText.indexOf("inner.shutdown(input)"),
    "shutdown:binding-order",
  );

  const guardCalls: ts.CallExpression[] = [];
  walk(m2, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "guardM3Facades") {
      guardCalls.push(node);
    }
  });
  fail(guardCalls.length === 1, "shutdown:m3-facades-guarded-once");

  const capabilityPresets = sourceOrThrow(program, CAPABILITY_PRESETS_PATH);
  let canonicalOrder: readonly string[] | undefined;
  for (const statement of capabilityPresets.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== "MODULE_ORDER" || !declaration.initializer) continue;
      const initializer = unwrapExpression(declaration.initializer);
      if (!ts.isCallExpression(initializer) || initializer.expression.getText(capabilityPresets) !== "Object.freeze") continue;
      const argument = initializer.arguments[0] && unwrapExpression(initializer.arguments[0]);
      if (!argument || !ts.isArrayLiteralExpression(argument)) continue;
      canonicalOrder = Object.freeze(argument.elements.flatMap((element) =>
        ts.isStringLiteral(element) ? [element.text] : []
      ));
    }
  }
  fail(Boolean(canonicalOrder), "module-order:literal-array");
  fail(
    Boolean(canonicalOrder && canonicalOrder.indexOf("model") >= 0 &&
      canonicalOrder.indexOf("model") < canonicalOrder.indexOf("session")),
    "module-order:model-before-session",
  );

  for (const spec of FORWARDERS) {
    const source = spec.source === "item04" ? item04 : m2;
    const matches: Readonly<{ arrow: ts.ArrowFunction; call: ts.CallExpression }>[] = [];
    walk(source, (node) => {
      if (!ts.isArrowFunction(node)) return;
      const candidate = ts.isCallExpression(node.body)
        ? node.body
        : ts.isBlock(node.body) ? node.body.statements.flatMap((statement) =>
          ts.isReturnStatement(statement) && statement.expression && ts.isCallExpression(statement.expression)
            ? [statement.expression]
            : []
        )[0] : undefined;
      if (!candidate) return;
      const chain = propertyChain(candidate.expression);
      if (chain?.join(".") === spec.chain.join(".")) {
        matches.push(Object.freeze({ arrow: node, call: candidate }));
      }
    });
    const label = `${spec.source}:${spec.chain.join(".")}`;
    fail(matches.length === spec.count, `${label}:direct-forwarder-count`);
    const expectedMethod = methodSymbolFromImportedOwner(
      checker,
      source,
      spec.ownerImport,
      spec.ownerPath,
      spec.ownerKind,
    );
    fail(Boolean(expectedMethod), `${label}:expected-owner-method`);
    for (const match of matches) {
      fail(match.arrow.parameters.length === 1, `${label}:single-parameter`);
      fail(match.call.arguments.length === 1 && !match.call.arguments.some(ts.isSpreadElement), `${label}:single-argument`);
      fail(forbiddenSyntax(match.arrow).length === 0, `${label}:no-cast`);
      const parameter = match.arrow.parameters[0];
      const parameterSymbol = parameter && ts.isIdentifier(parameter.name)
        ? symbolAt(checker, parameter.name)
        : undefined;
      const argument = match.call.arguments[0];
      fail(Boolean(parameterSymbol && argument && containsSymbol(checker, argument, parameterSymbol)), `${label}:parameter-forwarded`);
      if (spec.directArgument) {
        fail(
          Boolean(argument && ts.isIdentifier(argument) && symbolAt(checker, argument) === parameterSymbol),
          `${label}:direct-parameter`,
        );
      }
      const root = rootIdentifier(match.call.expression);
      const currentReceiver = root ? symbolAt(checker, root) : undefined;
      fail(Boolean(currentReceiver), `${label}:receiver-symbol`);
      const method = ts.isPropertyAccessExpression(match.call.expression)
        ? symbolAt(checker, match.call.expression.name)
        : undefined;
      fail(Boolean(method && expectedMethod && method === expectedMethod), `${label}:owner-method-symbol`);
    }
  }

  const resultResourceAssignments: ts.BinaryExpression[] = [];
  walk(item04, (node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left) &&
      node.left.text === "resultResources"
    ) {
      resultResourceAssignments.push(node);
    }
  });
  fail(resultResourceAssignments.length === 2, "resultResources:available-and-unavailable-assignments");
  for (const assignment of resultResourceAssignments) {
    fail(forbiddenSyntax(assignment.right).length === 0, "resultResources.get:no-cast");
  }

  const registryTarget = importedTarget(checker, m2, "createExecutableAttachmentRegistry");
  const registryCalls: ts.CallExpression[] = [];
  walk(m2, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      symbolAt(checker, node.expression) === registryTarget
    ) {
      registryCalls.push(node);
    }
  });
  fail(registryCalls.length === 3, "registry:three-calls");
  const registryExpectations = [
    ["product-function", "PromptBuilderCallableV1"],
    ["contract", "SemanticValidatorCallableV1"],
    ["app-data-collection", "AppDataCollectionCallbackV1"],
  ] as const;
  registryCalls.forEach((call, index) => {
    const expected = registryExpectations[index];
    const args = call.typeArguments;
    const kind = args?.[0];
    const callback = args?.[1];
    fail(Boolean(args && args.length === 2), `registry.${index}:exact-type-tuple`);
    fail(
      Boolean(kind && ts.isLiteralTypeNode(kind) && ts.isStringLiteral(kind.literal) && kind.literal.text === expected?.[0]),
      `registry.${index}:kind-type`,
    );
    const callbackSymbol = callback && ts.isTypeReferenceNode(callback) && ts.isIdentifier(callback.typeName)
      ? symbolAt(checker, callback.typeName)
      : undefined;
    fail(
      Boolean(expected && callbackSymbol === importedTarget(checker, m2, expected[1])),
      `registry.${index}:callback-owner-symbol`,
    );
    const declaration = ts.isVariableDeclaration(call.parent) ? call.parent : undefined;
    fail(Boolean(declaration), `registry.${index}:direct-declaration`);
    if (declaration) fail(forbiddenSyntax(declaration).length === 0, `registry.${index}:ancestry-no-cast`);
  });

  for (const source of [item04, m2]) {
    fail(!/@ts-(?:ignore|expect-error)/.test(source.text), `${source.fileName}:no-ignore-directive`);
  }
  return Object.freeze(violations);
}

function replaceExactly(source: string, before: string, after: string): string {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`expected one mutation target: ${before}`);
  }
  return `${source.slice(0, first)}${after}${source.slice(first + before.length)}`;
}

function removeFirstRegistryTuple(source: string): string {
  const pattern = /createExecutableAttachmentRegistry<\s*"product-function",\s*PromptBuilderCallableV1\s*>/;
  const match = source.match(pattern);
  if (!match || match.index === undefined) throw new Error("missing registry tuple mutation target");
  return `${source.slice(0, match.index)}createExecutableAttachmentRegistry` +
    source.slice(match.index + match[0].length);
}

function ownershipProjectionViolations(source: string): readonly string[] {
  const projection = parseRfProductionOwnership(source);
  const violations: string[] = [];
  const secure = projection.mutationFamilies.find((row) => row.family === "secure-content-host");
  const session = projection.mutationFamilies.find((row) => row.family === "session-state-event-resource");
  const same = (actual: readonly string[] | undefined, expected: readonly string[]): boolean =>
    Boolean(actual && actual.length === expected.length && expected.every((value, index) => actual[index] === value));
  if (!same(secure?.writerBoundaries, ["packages/sdk/src/host/**"])) {
    violations.push("ownership:secure-writer-boundaries-unchanged");
  }
  if (!same(secure?.adapterImplementationBoundaries, [])) {
    violations.push("ownership:secure-adapter-boundaries-unchanged");
  }
  if (!same(secure?.delegationBoundaries, [
    "packages/sdk/src/composition/item04-result-resource-application.ts",
  ])) {
    violations.push("ownership:secure-exact-literal-delegation");
  }
  if (!same(session?.writerBoundaries, [
    "packages/sdk/src/session/adapters/**",
    "packages/sdk/src/session/core/application/**",
  ])) {
    violations.push("ownership:session-writer-boundaries-unchanged");
  }
  if (!same(session?.adapterImplementationBoundaries, [
    "packages/sdk/src/host/tauri/item04-result-resource.ts",
  ])) {
    violations.push("ownership:session-adapter-boundaries-unchanged");
  }
  if (!same(session?.delegationBoundaries, [
    "packages/sdk/src/composition/item04-result-resource-application.ts",
    "packages/sdk/src/composition/m2-runtime.ts",
  ])) {
    violations.push("ownership:session-exact-literal-delegation");
  }
  for (const path of [secure?.delegationBoundaries.at(-1), session?.delegationBoundaries.at(-1)]) {
    if (path?.includes("*")) violations.push("ownership:new-delegation-must-be-literal");
  }
  return Object.freeze(violations);
}

function scanOwnership(source: string): ReturnType<typeof scanMutationAuthority> {
  return scanMutationAuthority({
    scanRoot: resolve(ROOT, "packages/sdk/src"),
    projection: parseRfProductionOwnership(source),
    tsconfigPath: resolve(ROOT, "tsconfig.typecheck.json"),
  });
}

describe("WO-ITEM-01-110 real M2 private-root strict gate", () => {
  it("compiles the complete source graph with zero diagnostics and preserves exact composition owners", () => {
    const program = createPrivateRootProgram();
    const graphFiles = new Set(program.getSourceFiles().map((source) => source.fileName));
    expect(graphFiles.has(M2_PATH)).toBe(true);
    expect(graphFiles.has(ITEM04_PATH)).toBe(true);

    const rows = diagnostics(program);
    const compositionRows = rows.filter((row) =>
      row.file?.fileName === M2_PATH || row.file?.fileName === ITEM04_PATH
    );
    expect(formatDiagnostics(compositionRows)).toEqual([]);
    expect(formatDiagnostics(rows)).toEqual([]);
    expect(auditPrivateRoot(program)).toEqual([]);
  }, 60_000);

  it("keeps two literal composition delegation seams and zero composition mutation calls", () => {
    expect(ownershipProjectionViolations(ARCHITECTURE_SOURCE)).toEqual([]);
    const ownership = scanOwnership(ARCHITECTURE_SOURCE);
    expect(ownership.findings).toEqual([]);
    const compositionSources = new Set([
      "packages/sdk/src/composition/item04-result-resource-application.ts",
      "packages/sdk/src/composition/m2-runtime.ts",
    ]);
    const guardedSinks = new Set([
      "packages/sdk/src/host/contract.ts#SecureContentHostPort.destroy",
      "packages/sdk/src/session/core/application/operation-service.ts#OperationCommandPort.prepareAttempt",
      "packages/sdk/src/session/core/application/operation-service.ts#OperationCommandPort.markDispatched",
      "packages/sdk/src/session/core/application/operation-service.ts#OperationCommandPort.settleAttempt",
      "packages/sdk/src/session/core/application/operation-service.ts#OperationCommandPort.markAttemptUnknown",
    ]);
    expect(ownership.edges.filter((edge) =>
      compositionSources.has(edge.sourceRef) && guardedSinks.has(edge.sinkSymbol) && edge.mode !== "delegate"
    )).toEqual([]);
    expect(ownership.assignments.filter((edge) =>
      edge.sourceRef === "packages/sdk/src/composition/item04-result-resource-application.ts" &&
      edge.sinkSymbol === "packages/sdk/src/host/contract.ts#SecureContentHostPort.destroy"
    )).toEqual([
      expect.objectContaining({ family: "secure-content-host", mode: "delegate", ownerItem: "ITEM-02" }),
    ]);
    const operationDelegations = ownership.assignments.filter((edge) =>
      edge.sourceRef === "packages/sdk/src/composition/m2-runtime.ts" &&
      edge.sinkSymbol.startsWith("packages/sdk/src/session/core/application/operation-service.ts#OperationCommandPort.")
    );
    expect(operationDelegations).toHaveLength(4);
    for (const name of ["prepareAttempt", "markDispatched", "settleAttempt", "markAttemptUnknown"] as const) {
      expect(operationDelegations.filter((edge) =>
        edge.sinkSymbol.endsWith(`#OperationCommandPort.${name}`)
      )).toEqual([
        expect.objectContaining({ family: "session-state-event-resource", mode: "delegate", ownerItem: "ITEM-04" }),
      ]);
    }
  }, 60_000);

  it.each([
    Object.freeze({
      label: "missing SecureContent delegation",
      source: replaceExactly(
        ARCHITECTURE_SOURCE,
        '"delegationBoundaries": ["packages/sdk/src/composition/item04-result-resource-application.ts"], "delegationRef": null }',
        '"delegationBoundaries": [], "delegationRef": null }',
      ),
      sourceRef: "packages/sdk/src/composition/item04-result-resource-application.ts",
    }),
    Object.freeze({
      label: "missing M2 Session delegation",
      source: replaceExactly(
        ARCHITECTURE_SOURCE,
        '"delegationBoundaries": ["packages/sdk/src/composition/item04-result-resource-application.ts", "packages/sdk/src/composition/m2-runtime.ts"], "delegationRef": null }',
        '"delegationBoundaries": ["packages/sdk/src/composition/item04-result-resource-application.ts"], "delegationRef": null }',
      ),
      sourceRef: "packages/sdk/src/composition/m2-runtime.ts",
    }),
  ])("kills the $label architecture mutant through the real ownership scan", (row) => {
    const findings = scanOwnership(row.source).findings;
    expect(findings.some((finding) => finding.includes(`edge-owner-0:${row.sourceRef}`))).toBe(true);
  }, 60_000);

  it.each([
    Object.freeze({
      label: "SecureContent glob",
      expected: "ownership:secure-exact-literal-delegation",
      source: replaceExactly(
        ARCHITECTURE_SOURCE,
        '"delegationBoundaries": ["packages/sdk/src/composition/item04-result-resource-application.ts"], "delegationRef": null }',
        '"delegationBoundaries": ["packages/sdk/src/composition/**"], "delegationRef": null }',
      ),
    }),
    Object.freeze({
      label: "Session glob",
      expected: "ownership:session-exact-literal-delegation",
      source: replaceExactly(
        ARCHITECTURE_SOURCE,
        '"delegationBoundaries": ["packages/sdk/src/composition/item04-result-resource-application.ts", "packages/sdk/src/composition/m2-runtime.ts"], "delegationRef": null }',
        '"delegationBoundaries": ["packages/sdk/src/composition/item04-result-resource-application.ts", "packages/sdk/src/composition/**"], "delegationRef": null }',
      ),
    }),
  ])("kills the $label architecture mutant without accepting wildcard authority", (row) => {
    expect(ownershipProjectionViolations(row.source)).toContain(row.expected);
    expect(ownershipProjectionViolations(row.source)).toContain("ownership:new-delegation-must-be-literal");
  });

  it.each([
    Object.freeze({
      label: "old broad kit",
      expected: "kit.sessions:pick",
      overrides: new Map([[ITEM04_PATH, replaceExactly(
        ITEM04_SOURCE,
        'sessions: Pick<ReturnType<typeof createSessionApplicationService>, "create" | "get">;',
        "sessions: Readonly<{ create: (...args: never[]) => unknown; get: (...args: never[]) => unknown; }>;",
      )]]),
    }),
    Object.freeze({
      label: "old broad scope",
      expected: "scope.operations:kit-indexed-access",
      overrides: new Map([[M2_PATH, replaceExactly(
        M2_SOURCE,
        'operations?: Item04SessionOperationEventResourceV1["operations"];',
        "operations?: Readonly<{ prepare: (...args: never[]) => unknown; get: (...args: never[]) => unknown; }>;",
      )]]),
    }),
    Object.freeze({
      label: "forwarder cast",
      expected: "resultResources.get:no-cast",
      overrides: new Map([[ITEM04_PATH, replaceExactly(
        ITEM04_SOURCE,
        "get: (ref) => resultResourceService.get(ref),",
        "get: (ref) => (resultResourceService.get as never)(ref),",
      )]]),
    }),
    Object.freeze({
      label: "computed operation dispatch",
      expected: "mutation-delegation:no-computed-dispatch",
      overrides: new Map([[M2_PATH, replaceExactly(
        M2_SOURCE,
        "kit.operations.markDispatched.bind(kit.operations)",
        'kit.operations["markDispatched"].bind(kit.operations)',
      )]]),
    }),
    Object.freeze({
      label: "operation direct call",
      expected: "mutation-direct-call:markDispatched:zero",
      overrides: new Map([[M2_PATH, replaceExactly(
        M2_SOURCE,
        "markDispatched: kit.operations.markDispatched.bind(kit.operations),",
        "markDispatched: (input) => kit.operations.markDispatched(input),",
      )]]),
    }),
    Object.freeze({
      label: "SecureContent direct call",
      expected: "secure-destroy:direct-call-zero",
      overrides: new Map([[ITEM04_PATH, replaceExactly(
        ITEM04_SOURCE,
        "const destroySessionKeyScope = secureContent.destroy.bind(secureContent);",
        "const destroySessionKeyScope = (input: Parameters<PrologueHost[\"secureContent\"][\"destroy\"]>[0]) => secureContent.destroy(input);",
      )]]),
    }),
    Object.freeze({
      label: "registry tuple omission",
      expected: "registry.0:exact-type-tuple",
      overrides: new Map([[M2_PATH, removeFirstRegistryTuple(M2_SOURCE)]]),
    }),
    Object.freeze({
      label: "missing kit cache assignment",
      expected: "scope.item04:single-assignment",
      overrides: new Map([[M2_PATH, replaceExactly(
        M2_SOURCE,
        "          scope.item04 = kit;\n",
        "",
      )]]),
    }),
    Object.freeze({
      label: "Session kit rebuild",
      expected: "kit-cache:single-compose-call",
      overrides: new Map([[M2_PATH, replaceExactly(
        M2_SOURCE,
        "          const kit = scope.item04;",
        "          const kit = composeItem04SessionOperationEventResourceV1(Object.freeze({ host, runtimeIdentity: identity }));",
      )]]),
    }),
    Object.freeze({
      label: "missing Session identity check",
      expected: "kit-cache:single-session-identity-check",
      overrides: new Map([[M2_PATH, replaceExactly(
        M2_SOURCE,
        "!scope.live || !kit || !scope.identity || !sameRuntimeIdentity(scope.identity, identity) ||",
        "!scope.live || !kit || !scope.identity ||",
      )]]),
    }),
    Object.freeze({
      label: "module-global kit cache",
      expected: "kit-cache:no-module-global-cache",
      overrides: new Map([[M2_PATH, replaceExactly(
        replaceExactly(
          replaceExactly(
            M2_SOURCE,
            "type AttachmentScope = {",
            "let item04KitCache: Item04SessionOperationEventResourceV1 | undefined;\n\ntype AttachmentScope = {",
          ),
          "const kit = composeItem04SessionOperationEventResourceV1(Object.freeze({",
          "const kit = item04KitCache ?? composeItem04SessionOperationEventResourceV1(Object.freeze({",
        ),
        "          scope.item04 = kit;",
        "          item04KitCache = kit;\n          scope.item04 = kit;",
      )]]),
    }),
    Object.freeze({
      label: "duplicate Model attach bypass",
      expected: "kit-cache:model-duplicate-guard:scope.item04 !== undefined",
      overrides: new Map([[M2_PATH, replaceExactly(
        M2_SOURCE,
        "!scope.live || scope.item04 !== undefined || scope.identity !== undefined ||",
        "!scope.live || scope.identity !== undefined ||",
      )]]),
    }),
    Object.freeze({
      label: "shutdown live bypass",
      expected: "shutdown:invalidates-live-before-inner",
      overrides: new Map([[M2_PATH, replaceExactly(
        M2_SOURCE,
        "  const shutdown: Runtime[\"shutdown\"] = async (input) => {\n    scope.live = false;",
        "  const shutdown: Runtime[\"shutdown\"] = async (input) => {",
      )]]),
    }),
    Object.freeze({
      label: "shutdown binding bypass",
      expected: "shutdown:invalidates-model-binding-before-inner",
      overrides: new Map([[M2_PATH, replaceExactly(
        M2_SOURCE,
        "  const shutdown: Runtime[\"shutdown\"] = async (input) => {\n    scope.live = false;\n    if (scope.binding) invalidateM2AcceptedModelRuntimeBindingV1(scope.binding);\n    return inner.shutdown(input);\n  };",
        "  const shutdown: Runtime[\"shutdown\"] = async (input) => {\n    scope.live = false;\n    return inner.shutdown(input);\n  };",
      )]]),
    }),
  ])("kills the $label mutant through owner/no-cast structure checks", (row) => {
    const violations = auditPrivateRoot(createPrivateRootProgram(row.overrides));
    expect(violations).toContain(row.expected);
  });
});
