import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

import type {
  ExactRef as HostExactRef,
  OwnerScope as HostOwnerScope,
} from "../../src/host/contract.js";
import type {
  ExactRef as KernelExactRef,
  OwnerScope as KernelOwnerScope,
} from "../../src/kernel/identity.js";
import type { SecretIngress as KernelSecretIngress } from "../../src/kernel/core/index.js";
import type { SecureContentHostPort } from "../../src/host/contract.js";

type SymbolName = "ExactRef" | "OwnerScope";
type FieldType = "K" | "string" | "number";
type FixtureField = Readonly<{
  name: string;
  type: FieldType;
  readonly: boolean;
  optional: boolean;
}>;
type FixtureSymbol = Readonly<{
  name: SymbolName;
  kind: "type-alias";
  genericParameter: string | null;
  fields: readonly FixtureField[];
  compatibilityExport: boolean;
}>;
type TypeOwnerFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-012";
  sourceOwner: string;
  compatibilitySource: string;
  symbols: readonly FixtureSymbol[];
  forbiddenDependencyPrefixes: readonly string[];
}>;
type SourceRecord = Readonly<{
  path: string;
  text: string;
  sourceFile: ts.SourceFile;
}>;
type RelevantDeclarationNode =
  | ts.TypeAliasDeclaration
  | ts.InterfaceDeclaration
  | ts.ClassDeclaration
  | ts.EnumDeclaration;
type RelevantDeclaration = Readonly<{
  path: string;
  name: SymbolName;
  node: RelevantDeclarationNode;
}>;
type ValueBinding = Readonly<{
  path: string;
  name: SymbolName;
}>;
type Replacement = Readonly<{
  start: number;
  end: number;
  text: string;
}>;
type RuntimeProjection = Readonly<{
  imports: readonly string[];
  exports: readonly string[];
}>;
type SourceProjection = Readonly<{
  path: string;
  declarations: readonly string[];
  valueBindings: readonly string[];
}>;

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SDK_SOURCE_ROOT = join(ROOT, "packages/sdk/src");
const SOURCE_PREFIX = "packages/sdk/src";
const FIXTURE_PATH = "packages/sdk/test/fixtures/item-02/shared-kernel-type-owner-v1.json";
const SOURCE_OWNER = "packages/sdk/src/kernel/identity.ts";
const COMPATIBILITY_SOURCE = "packages/sdk/src/host/contract.ts";
const SECRET_INGRESS_OWNER = "packages/sdk/src/kernel/core/domain/secret-ingress.ts";
const KERNEL_CORE_INDEX = "packages/sdk/src/kernel/core/index.ts";
const FIXTURE_URL = new URL("../fixtures/item-02/shared-kernel-type-owner-v1.json", import.meta.url);
const TEMP_PREFIX = join(tmpdir(), "prologue-shared-kernel-type-owner-");
const TEMPORARY_ROOTS = new Set<string>();
const SYMBOL_NAMES: readonly SymbolName[] = ["ExactRef", "OwnerScope"];
const TOP_LEVEL_KEYS = [
  "schemaVersion",
  "fixtureId",
  "sourceOwner",
  "compatibilitySource",
  "symbols",
  "forbiddenDependencyPrefixes",
] as const;
const SYMBOL_KEYS = [
  "name",
  "kind",
  "genericParameter",
  "fields",
  "compatibilityExport",
] as const;
const FIELD_KEYS = ["name", "type", "readonly", "optional"] as const;
const EXPECTED_SYMBOLS = [
  {
    name: "ExactRef",
    kind: "type-alias",
    genericParameter: "K extends string",
    fields: [
      { name: "kind", type: "K", readonly: true, optional: false },
      { name: "id", type: "string", readonly: true, optional: false },
      { name: "revision", type: "number", readonly: true, optional: false },
    ],
    compatibilityExport: true,
  },
  {
    name: "OwnerScope",
    kind: "type-alias",
    genericParameter: null,
    fields: [
      { name: "appId", type: "string", readonly: true, optional: false },
      { name: "ownerSubjectId", type: "string", readonly: true, optional: false },
    ],
    compatibilityExport: true,
  },
] as const;
const EXPECTED_FORBIDDEN_PREFIXES = [
  "../host/",
  "../storage/",
  "../session/",
  "../adapters/",
] as const;

const KERNEL_REF: KernelExactRef<"owner-oracle"> = {
  kind: "owner-oracle",
  id: "ref",
  revision: 1,
};
const HOST_REF: HostExactRef<"owner-oracle"> = KERNEL_REF;
const KERNEL_REF_ROUND_TRIP: KernelExactRef<"owner-oracle"> = HOST_REF;
const KERNEL_SCOPE: KernelOwnerScope = {
  appId: "app",
  ownerSubjectId: "owner",
};
const HOST_SCOPE: HostOwnerScope = KERNEL_SCOPE;
const KERNEL_SCOPE_ROUND_TRIP: KernelOwnerScope = HOST_SCOPE;
void KERNEL_REF_ROUND_TRIP;
void KERNEL_SCOPE_ROUND_TRIP;

type HostSecretIngress = Parameters<SecureContentHostPort["write"]>[0]["secret"];
const KERNEL_SECRET: KernelSecretIngress = { plaintext: new Uint8Array([1]) };
const HOST_SECRET: HostSecretIngress = KERNEL_SECRET;
const KERNEL_SECRET_ROUND_TRIP: KernelSecretIngress = HOST_SECRET;
void KERNEL_SECRET_ROUND_TRIP;

// @ts-expect-error ExactRef kind remains constrained by K.
const INVALID_KIND: KernelExactRef<"owner-oracle"> = { kind: "other", id: "ref", revision: 1 };
// @ts-expect-error ExactRef id remains a string.
const INVALID_ID: KernelExactRef<"owner-oracle"> = { kind: "owner-oracle", id: 1, revision: 1 };
// @ts-expect-error ExactRef revision remains a number.
const INVALID_REVISION: KernelExactRef<"owner-oracle"> = { kind: "owner-oracle", id: "ref", revision: "1" };
// @ts-expect-error OwnerScope ownerSubjectId remains a string.
const INVALID_OWNER: KernelOwnerScope = { appId: "app", ownerSubjectId: 1 };
void INVALID_KIND;
void INVALID_ID;
void INVALID_REVISION;
void INVALID_OWNER;

class OracleFailure extends Error {
  readonly path: string;
  readonly symbol: string;
  readonly reason: string;

  constructor(path: string, symbol: string, reason: string) {
    super(path + "|" + symbol + "|" + reason);
    this.name = "OracleFailure";
    this.path = path;
    this.symbol = symbol;
    this.reason = reason;
    Object.defineProperty(this, "stack", {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    });
    Object.freeze(this);
  }
}

function fail(path: string, symbol: string, reason: string): never {
  throw new OracleFailure(path, symbol, reason);
}

function requireOracle(condition: unknown, path: string, symbol: string, reason: string): asserts condition {
  if (!condition) {
    fail(path, symbol, reason);
  }
}

function fixtureFailure(reason: string): never {
  return fail(FIXTURE_PATH, "fixture", reason);
}

function sameStrings(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length &&
    actual.every((value, index) => value === expected[index]);
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isSymbolName(value: string): value is SymbolName {
  return value === "ExactRef" || value === "OwnerScope";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

function decodeFixture(bytes: Uint8Array): string {
  if (
    bytes.length === 0 ||
    (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
    bytes.includes(0x0d) ||
    bytes.includes(0x00) ||
    bytes[bytes.length - 1] !== 0x0a
  ) {
    return fixtureFailure("framing");
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fixtureFailure("encoding");
  }
}

function fixtureObject(
  value: unknown,
  node: ts.Expression,
  expectedKeys: readonly string[],
  location: string,
): Readonly<{ record: Record<string, unknown>; nodes: readonly ts.Expression[] }> {
  if (!isPlainRecord(value) || !ts.isObjectLiteralExpression(node)) {
    return fixtureFailure("object-" + location);
  }

  const ownKeys = Reflect.ownKeys(value);
  if (
    ownKeys.length !== expectedKeys.length ||
    !ownKeys.every((key, index) => typeof key === "string" && key === expectedKeys[index]) ||
    node.properties.length !== expectedKeys.length
  ) {
    return fixtureFailure("keys-" + location);
  }

  const nodes: ts.Expression[] = [];
  for (let index = 0; index < expectedKeys.length; index += 1) {
    const property = node.properties[index];
    const key = expectedKeys[index];
    if (
      property === undefined ||
      key === undefined ||
      !ts.isPropertyAssignment(property) ||
      !ts.isStringLiteral(property.name) ||
      property.name.text !== key ||
      !Object.prototype.hasOwnProperty.call(value, key)
    ) {
      return fixtureFailure("keys-" + location);
    }
    nodes.push(property.initializer);
  }
  return { record: value, nodes };
}

function fixtureArray(
  value: unknown,
  node: ts.Expression,
  location: string,
): Readonly<{ values: readonly unknown[]; nodes: readonly ts.Expression[] }> {
  if (!Array.isArray(value) || !ts.isArrayLiteralExpression(node) || value.length !== node.elements.length) {
    return fixtureFailure("array-" + location);
  }

  const nodes: ts.Expression[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const element = node.elements[index];
    if (element === undefined || ts.isOmittedExpression(element) || ts.isSpreadElement(element)) {
      return fixtureFailure("array-" + location);
    }
    nodes.push(element);
  }
  return { values: value, nodes };
}

function fixtureString(value: unknown, node: ts.Expression, location: string): string {
  if (typeof value !== "string" || !ts.isStringLiteral(node)) {
    return fixtureFailure("string-" + location);
  }
  return value;
}

function fixtureInteger(value: unknown, node: ts.Expression, location: string): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    !ts.isNumericLiteral(node)
  ) {
    return fixtureFailure("integer-" + location);
  }
  return value;
}

function fixtureBoolean(value: unknown, node: ts.Expression, location: string): boolean {
  if (
    typeof value !== "boolean" ||
    (value && node.kind !== ts.SyntaxKind.TrueKeyword) ||
    (!value && node.kind !== ts.SyntaxKind.FalseKeyword)
  ) {
    return fixtureFailure("boolean-" + location);
  }
  return value;
}

function fixtureNullableString(value: unknown, node: ts.Expression, location: string): string | null {
  if (value === null && node.kind === ts.SyntaxKind.NullKeyword) {
    return null;
  }
  return fixtureString(value, node, location);
}

function parseFixtureSymbol(
  value: unknown,
  node: ts.Expression,
  index: number,
): FixtureSymbol {
  const expected = EXPECTED_SYMBOLS[index];
  if (expected === undefined) {
    return fixtureFailure("symbol-count");
  }
  const object = fixtureObject(value, node, SYMBOL_KEYS, "symbol-" + index);
  const name = fixtureString(object.record.name, object.nodes[0]!, "symbol-name-" + index);
  const kind = fixtureString(object.record.kind, object.nodes[1]!, "symbol-kind-" + index);
  const genericParameter = fixtureNullableString(
    object.record.genericParameter,
    object.nodes[2]!,
    "symbol-generic-" + index,
  );
  const fields = fixtureArray(object.record.fields, object.nodes[3]!, "symbol-fields-" + index);
  const compatibilityExport = fixtureBoolean(
    object.record.compatibilityExport,
    object.nodes[4]!,
    "symbol-export-" + index,
  );
  if (
    name !== expected.name ||
    kind !== expected.kind ||
    genericParameter !== expected.genericParameter ||
    compatibilityExport !== expected.compatibilityExport ||
    !isSymbolName(name) ||
    fields.values.length !== expected.fields.length
  ) {
    return fixtureFailure("symbol-facts-" + index);
  }

  const parsedFields: FixtureField[] = [];
  for (let fieldIndex = 0; fieldIndex < expected.fields.length; fieldIndex += 1) {
    const expectedField = expected.fields[fieldIndex];
    const fieldValue = fields.values[fieldIndex];
    const fieldNode = fields.nodes[fieldIndex];
    if (expectedField === undefined || fieldNode === undefined) {
      return fixtureFailure("field-count-" + index);
    }
    const field = fixtureObject(fieldValue, fieldNode, FIELD_KEYS, "field-" + index + "-" + fieldIndex);
    const fieldName = fixtureString(field.record.name, field.nodes[0]!, "field-name-" + index + "-" + fieldIndex);
    const fieldType = fixtureString(field.record.type, field.nodes[1]!, "field-type-" + index + "-" + fieldIndex);
    const fieldReadonly = fixtureBoolean(
      field.record.readonly,
      field.nodes[2]!,
      "field-readonly-" + index + "-" + fieldIndex,
    );
    const fieldOptional = fixtureBoolean(
      field.record.optional,
      field.nodes[3]!,
      "field-optional-" + index + "-" + fieldIndex,
    );
    if (
      fieldName !== expectedField.name ||
      fieldType !== expectedField.type ||
      fieldReadonly !== expectedField.readonly ||
      fieldOptional !== expectedField.optional ||
      (fieldType !== "K" && fieldType !== "string" && fieldType !== "number")
    ) {
      return fixtureFailure("field-facts-" + index + "-" + fieldIndex);
    }
    parsedFields.push({
      name: fieldName,
      type: fieldType,
      readonly: fieldReadonly,
      optional: fieldOptional,
    });
  }

  return {
    name,
    kind: "type-alias",
    genericParameter,
    fields: parsedFields,
    compatibilityExport,
  };
}

function parseFixtureBytes(bytes: Uint8Array): TypeOwnerFixture {
  const text = decodeFixture(bytes);
  const sourceFile = ts.parseJsonText(FIXTURE_PATH, text);
  const parseDiagnostics = (sourceFile as unknown as {
    readonly parseDiagnostics?: readonly ts.Diagnostic[];
  }).parseDiagnostics ?? [];
  if (
    parseDiagnostics.length !== 0 ||
    sourceFile.statements.length !== 1 ||
    !ts.isExpressionStatement(sourceFile.statements[0]!) ||
    !ts.isObjectLiteralExpression(sourceFile.statements[0]!.expression)
  ) {
    return fixtureFailure("parse");
  }

  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return fixtureFailure("parse");
  }
  const root = fixtureObject(value, sourceFile.statements[0]!.expression, TOP_LEVEL_KEYS, "root");
  const schemaVersion = fixtureInteger(root.record.schemaVersion, root.nodes[0]!, "schema-version");
  const fixtureId = fixtureString(root.record.fixtureId, root.nodes[1]!, "fixture-id");
  const sourceOwner = fixtureString(root.record.sourceOwner, root.nodes[2]!, "source-owner");
  const compatibilitySource = fixtureString(
    root.record.compatibilitySource,
    root.nodes[3]!,
    "compatibility-source",
  );
  const symbols = fixtureArray(root.record.symbols, root.nodes[4]!, "symbols");
  const forbiddenPrefixes = fixtureArray(
    root.record.forbiddenDependencyPrefixes,
    root.nodes[5]!,
    "forbidden-prefixes",
  );

  if (
    schemaVersion !== 1 ||
    fixtureId !== "FX-ITEM-02-012" ||
    sourceOwner !== SOURCE_OWNER ||
    compatibilitySource !== COMPATIBILITY_SOURCE ||
    symbols.values.length !== EXPECTED_SYMBOLS.length ||
    forbiddenPrefixes.values.length !== EXPECTED_FORBIDDEN_PREFIXES.length
  ) {
    return fixtureFailure("root-facts");
  }

  const parsedSymbols = symbols.values.map((entry, index) => {
    const entryNode = symbols.nodes[index];
    if (entryNode === undefined) {
      return fixtureFailure("symbol-count");
    }
    return parseFixtureSymbol(entry, entryNode, index);
  });
  const parsedPrefixes = forbiddenPrefixes.values.map((entry, index) => {
    const entryNode = forbiddenPrefixes.nodes[index];
    const expected = EXPECTED_FORBIDDEN_PREFIXES[index];
    if (entryNode === undefined || expected === undefined) {
      return fixtureFailure("forbidden-count");
    }
    const prefix = fixtureString(entry, entryNode, "forbidden-" + index);
    if (prefix !== expected) {
      return fixtureFailure("forbidden-facts-" + index);
    }
    return prefix;
  });

  if (
    !sameStrings(parsedSymbols.map((entry) => entry.name), SYMBOL_NAMES) ||
    !sameStrings(parsedPrefixes, EXPECTED_FORBIDDEN_PREFIXES)
  ) {
    return fixtureFailure("ordering");
  }

  return {
    schemaVersion: 1,
    fixtureId: "FX-ITEM-02-012",
    sourceOwner,
    compatibilitySource,
    symbols: parsedSymbols,
    forbiddenDependencyPrefixes: parsedPrefixes,
  };
}

async function loadFixture(): Promise<TypeOwnerFixture> {
  return parseFixtureBytes(await readFile(FIXTURE_URL));
}

function decodeTypeScript(path: string, bytes: Uint8Array): string {
  if (
    (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
    bytes.includes(0x0d) ||
    bytes.includes(0x00)
  ) {
    return fail(path, "source", "framing");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail(path, "source", "encoding");
  }
}

function parseTypeScript(path: string, bytes: Uint8Array): SourceRecord {
  const text = decodeTypeScript(path, bytes);
  const sourceFile = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  const parseDiagnostics = (sourceFile as unknown as {
    readonly parseDiagnostics?: readonly ts.Diagnostic[];
  }).parseDiagnostics ?? [];
  if (parseDiagnostics.length !== 0) {
    return fail(path, "source", "parse");
  }
  return { path, text, sourceFile };
}

async function scanSourceTree(sourceRoot: string): Promise<readonly SourceRecord[]> {
  const records: SourceRecord[] = [];
  async function visit(directory: string, suffix: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => compareCodeUnits(left.name, right.name));
    for (const entry of entries) {
      const absolutePath = join(directory, entry.name);
      const status = await lstat(absolutePath);
      const relativePath = suffix === "" ? entry.name : suffix + "/" + entry.name;
      if (status.isDirectory()) {
        await visit(absolutePath, relativePath);
      } else if (status.isFile() && entry.name.endsWith(".ts")) {
        records.push(parseTypeScript(
          SOURCE_PREFIX + "/" + relativePath,
          await readFile(absolutePath),
        ));
      }
    }
  }

  try {
    await visit(sourceRoot, "");
  } catch (error) {
    if (error instanceof OracleFailure) {
      throw error;
    }
    return fail(SOURCE_PREFIX, "source", "read");
  }
  records.sort((left, right) => compareCodeUnits(left.path, right.path));
  return records;
}

function sourceAt(records: readonly SourceRecord[], path: string): SourceRecord {
  const source = records.find((candidate) => candidate.path === path);
  if (source === undefined) {
    return fail(path, "source", "missing");
  }
  return source;
}

function relevantDeclarationName(node: ts.Node): SymbolName | undefined {
  let name: ts.Identifier | undefined;
  if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node)) {
    name = node.name;
  } else if (ts.isClassDeclaration(node)) {
    name = node.name;
  }
  return name !== undefined && isSymbolName(name.text) ? name.text : undefined;
}

function relevantDeclarationNode(node: ts.Node): node is RelevantDeclarationNode {
  return ts.isTypeAliasDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isEnumDeclaration(node);
}

function addBindingName(
  path: string,
  name: ts.BindingName | ts.Identifier | undefined,
  bindings: ValueBinding[],
): void {
  if (name === undefined) {
    return;
  }
  if (ts.isIdentifier(name)) {
    if (isSymbolName(name.text)) {
      bindings.push({ path, name: name.text });
    }
    return;
  }
  for (const element of name.elements) {
    if (ts.isBindingElement(element)) {
      addBindingName(path, element.name, bindings);
    }
  }
}

function collectRelevant(records: readonly SourceRecord[]): Readonly<{
  declarations: readonly RelevantDeclaration[];
  valueBindings: readonly ValueBinding[];
}> {
  const declarations: RelevantDeclaration[] = [];
  const valueBindings: ValueBinding[] = [];

  for (const record of records) {
    const visit = (node: ts.Node): void => {
      if (relevantDeclarationNode(node)) {
        const name = relevantDeclarationName(node);
        if (name !== undefined) {
          declarations.push({ path: record.path, name, node });
        }
      }
      if (ts.isVariableDeclaration(node) || ts.isParameter(node)) {
        addBindingName(record.path, node.name, valueBindings);
      } else if (
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isClassDeclaration(node) ||
        ts.isClassExpression(node) ||
        ts.isEnumDeclaration(node) ||
        ts.isImportEqualsDeclaration(node)
      ) {
        addBindingName(record.path, node.name, valueBindings);
      } else if (ts.isModuleDeclaration(node) && ts.isIdentifier(node.name)) {
        addBindingName(record.path, node.name, valueBindings);
      } else if (ts.isImportDeclaration(node)) {
        const clause = node.importClause;
        if (clause !== undefined && !clause.isTypeOnly) {
          addBindingName(record.path, clause.name, valueBindings);
          if (clause.namedBindings !== undefined) {
            if (ts.isNamespaceImport(clause.namedBindings)) {
              addBindingName(record.path, clause.namedBindings.name, valueBindings);
            } else {
              for (const element of clause.namedBindings.elements) {
                if (!element.isTypeOnly) {
                  addBindingName(record.path, element.name, valueBindings);
                }
              }
            }
          }
        }
      } else if (
        ts.isExportDeclaration(node) &&
        !node.isTypeOnly &&
        node.exportClause !== undefined &&
        ts.isNamedExports(node.exportClause)
      ) {
        for (const element of node.exportClause.elements) {
          if (!element.isTypeOnly && ts.isIdentifier(element.name) && isSymbolName(element.name.text)) {
            valueBindings.push({ path: record.path, name: element.name.text });
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(record.sourceFile);
  }
  return { declarations, valueBindings };
}

function importSpecifier(path: string, declaration: ts.ImportDeclaration): string {
  if (!ts.isStringLiteral(declaration.moduleSpecifier)) {
    return fail(path, "import", "module-specifier");
  }
  return declaration.moduleSpecifier.text;
}

function exportSpecifier(path: string, declaration: ts.ExportDeclaration): string {
  const moduleSpecifier = declaration.moduleSpecifier;
  if (moduleSpecifier === undefined || !ts.isStringLiteral(moduleSpecifier)) {
    return fail(path, "export", "module-specifier");
  }
  return moduleSpecifier.text;
}

function modifiersOf(node: ts.Node): readonly ts.Node[] {
  return (node as unknown as { readonly modifiers?: readonly ts.Node[] }).modifiers ?? [];
}

function hasExactExportModifier(node: ts.Node): boolean {
  const modifiers = modifiersOf(node);
  return modifiers.length === 1 && modifiers[0]!.kind === ts.SyntaxKind.ExportKeyword;
}

function hasExactReadonlyModifier(node: ts.Node): boolean {
  const modifiers = modifiersOf(node);
  return modifiers.length === 1 && modifiers[0]!.kind === ts.SyntaxKind.ReadonlyKeyword;
}

function assertSoleOwners(records: readonly SourceRecord[], fixture: TypeOwnerFixture): void {
  const relevant = collectRelevant(records);
  for (const symbol of SYMBOL_NAMES) {
    const declarations = relevant.declarations.filter((candidate) => candidate.name === symbol);
    if (declarations.length !== 1 || declarations[0] === undefined) {
      fail(fixture.sourceOwner, symbol, "declaration-count");
    }
    const declaration = declarations[0];
    if (
      declaration.path !== fixture.sourceOwner ||
      !ts.isTypeAliasDeclaration(declaration.node) ||
      declaration.node.parent !== sourceAt(records, fixture.sourceOwner).sourceFile
    ) {
      fail(declaration.path, symbol, "declaration-owner");
    }
    const binding = relevant.valueBindings.find((candidate) => candidate.name === symbol);
    if (binding !== undefined) {
      fail(binding.path, symbol, "value-binding");
    }
  }
}

function typeKeywordMatches(node: ts.TypeNode, expected: FieldType): boolean {
  if (expected === "K") {
    return ts.isTypeReferenceNode(node) &&
      ts.isIdentifier(node.typeName) &&
      node.typeName.text === "K" &&
      (node.typeArguments === undefined || node.typeArguments.length === 0);
  }
  return (expected === "string" && node.kind === ts.SyntaxKind.StringKeyword) ||
    (expected === "number" && node.kind === ts.SyntaxKind.NumberKeyword);
}

function assertAliasShape(
  source: SourceRecord,
  declaration: ts.TypeAliasDeclaration,
  expected: FixtureSymbol,
): void {
  if (!hasExactExportModifier(declaration)) {
    fail(source.path, expected.name, "export-modifier");
  }
  if (expected.genericParameter === null) {
    if (declaration.typeParameters !== undefined && declaration.typeParameters.length !== 0) {
      fail(source.path, expected.name, "generic-parameter");
    }
  } else {
    const parameter = declaration.typeParameters?.[0];
    if (
      declaration.typeParameters?.length !== 1 ||
      parameter === undefined ||
      parameter.name.text !== "K" ||
      parameter.default !== undefined ||
      parameter.constraint === undefined ||
      parameter.constraint.kind !== ts.SyntaxKind.StringKeyword
    ) {
      fail(source.path, expected.name, "generic-parameter");
    }
  }

  if (
    !ts.isTypeReferenceNode(declaration.type) ||
    !ts.isIdentifier(declaration.type.typeName) ||
    declaration.type.typeName.text !== "Readonly" ||
    declaration.type.typeArguments?.length !== 1
  ) {
    fail(source.path, expected.name, "readonly-wrapper");
  }
  const objectType = declaration.type.typeArguments[0];
  if (objectType === undefined || !ts.isTypeLiteralNode(objectType) || objectType.members.length !== expected.fields.length) {
    fail(source.path, expected.name, "field-count");
  }

  for (let index = 0; index < expected.fields.length; index += 1) {
    const field = expected.fields[index];
    const member = objectType.members[index];
    if (
      field === undefined ||
      member === undefined ||
      !ts.isPropertySignature(member) ||
      !ts.isIdentifier(member.name) ||
      member.name.text !== field.name ||
      member.questionToken !== undefined ||
      member.type === undefined ||
      !hasExactReadonlyModifier(member) ||
      !typeKeywordMatches(member.type, field.type)
    ) {
      fail(source.path, expected.name, "field-shape");
    }
    if (field.optional !== false || field.readonly !== true) {
      fail(source.path, expected.name, "fixture-field");
    }
  }
}

function findTopLevelAlias(source: SourceRecord, name: SymbolName): Readonly<{
  declaration: ts.TypeAliasDeclaration;
  index: number;
}> {
  const index = source.sourceFile.statements.findIndex((statement) =>
    ts.isTypeAliasDeclaration(statement) && statement.name.text === name
  );
  const statement = source.sourceFile.statements[index];
  if (index < 0 || statement === undefined || !ts.isTypeAliasDeclaration(statement)) {
    return fail(source.path, name, "top-level-declaration");
  }
  return { declaration: statement, index };
}

function assertIdentityModule(records: readonly SourceRecord[], fixture: TypeOwnerFixture): void {
  const source = sourceAt(records, fixture.sourceOwner);
  const imports = source.sourceFile.statements.filter(ts.isImportDeclaration);
  for (const declaration of imports) {
    const specifier = importSpecifier(source.path, declaration);
    if (
      fixture.forbiddenDependencyPrefixes.some((prefix) => specifier.startsWith(prefix)) ||
      specifier.startsWith("../adapter/") ||
      specifier.startsWith("../provider/") ||
      specifier.startsWith("../providers/")
    ) {
      fail(source.path, "identity", "forbidden-dependency");
    }
  }
  if (
    imports.length !== 1 ||
    imports[0] === undefined ||
    imports[0].importClause === undefined ||
    imports[0].importClause.isTypeOnly ||
    importSpecifier(source.path, imports[0]) !== "./sha256.js"
  ) {
    fail(source.path, "identity", "import-boundary");
  }

  const exactRef = findTopLevelAlias(source, "ExactRef");
  const ownerScope = findTopLevelAlias(source, "OwnerScope");
  const appIdentityIndex = source.sourceFile.statements.findIndex((statement) =>
    ts.isInterfaceDeclaration(statement) && statement.name.text === "AppIdentity"
  );
  const lastImportIndex = source.sourceFile.statements.reduce(
    (last, statement, index) => ts.isImportDeclaration(statement) ? index : last,
    -1,
  );
  if (
    appIdentityIndex < 0 ||
    exactRef.index <= lastImportIndex ||
    ownerScope.index <= exactRef.index ||
    ownerScope.index >= appIdentityIndex
  ) {
    fail(source.path, "identity", "declaration-order");
  }

  for (const expected of fixture.symbols) {
    const alias = findTopLevelAlias(source, expected.name);
    assertAliasShape(source, alias.declaration, expected);
  }
}

function assertNamedBindings(
  path: string,
  bindings: ts.NamedImportBindings | ts.NamedExportBindings | undefined,
  expected: readonly string[],
  symbol: string,
): void {
  if (
    bindings === undefined ||
    !ts.isNamedImports(bindings) && !ts.isNamedExports(bindings) ||
    bindings.elements.length !== expected.length
  ) {
    fail(path, symbol, "named-bindings");
  }
  for (let index = 0; index < expected.length; index += 1) {
    const element = bindings.elements[index];
    const name = expected[index];
    if (
      element === undefined ||
      name === undefined ||
      element.name.text !== name ||
      element.propertyName !== undefined ||
      element.isTypeOnly
    ) {
      fail(path, symbol, "named-bindings");
    }
  }
}

const HOST_PORT_IMPORTS = Object.freeze({
  "../agent/ports/authorized-root-port.js": Object.freeze(["AuthorizedRootPort"]),
  "../agent/ports/authorization-grant-port.js": Object.freeze(["AuthorizationGrantPort"]),
  "../agent/ports/command-port.js": Object.freeze(["CommandPort"]),
  "../agent/ports/dispatch-fence-port.js": Object.freeze(["DispatchFencePort"]),
  "../agent/ports/file-port.js": Object.freeze(["FileWritePort"]),
  "../policy/core/index.js": Object.freeze(["HostSandboxPort", "PolicyReceiptPort"]),
  "../model/core/index.js": Object.freeze(["ModelNetworkHostPort"]),
  "../kernel/core/index.js": Object.freeze(["SecretIngress"]),
} as const);

function assertSecretIngressOwner(records: readonly SourceRecord[]): void {
  const declarations: Readonly<{ path: string; node: ts.DeclarationStatement }>[] = [];
  for (const record of records) {
    const visit = (node: ts.Node): void => {
      if (
        (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) ||
          ts.isClassDeclaration(node) || ts.isEnumDeclaration(node)) &&
        node.name?.text === "SecretIngress"
      ) {
        declarations.push({ path: record.path, node });
      }
      ts.forEachChild(node, visit);
    };
    visit(record.sourceFile);
  }

  if (declarations.length !== 1 || declarations[0]?.path !== SECRET_INGRESS_OWNER) {
    fail(SECRET_INGRESS_OWNER, "SecretIngress", "declaration-count");
  }
  const declaration = declarations[0].node;
  if (
    !ts.isInterfaceDeclaration(declaration) ||
    declaration.parent !== sourceAt(records, SECRET_INGRESS_OWNER).sourceFile ||
    !hasExactExportModifier(declaration) ||
    declaration.typeParameters !== undefined ||
    declaration.heritageClauses !== undefined ||
    declaration.members.length !== 1
  ) {
    fail(SECRET_INGRESS_OWNER, "SecretIngress", "declaration-shape");
  }
  const member = declaration.members[0];
  if (
    member === undefined ||
    !ts.isPropertySignature(member) ||
    !ts.isIdentifier(member.name) ||
    member.name.text !== "plaintext" ||
    member.questionToken !== undefined ||
    !hasExactReadonlyModifier(member) ||
    member.type === undefined ||
    !ts.isTypeReferenceNode(member.type) ||
    !ts.isIdentifier(member.type.typeName) ||
    member.type.typeName.text !== "Uint8Array" ||
    member.type.typeArguments !== undefined
  ) {
    fail(SECRET_INGRESS_OWNER, "SecretIngress", "field-shape");
  }

  const owner = sourceAt(records, SECRET_INGRESS_OWNER);
  if (owner.sourceFile.statements.length !== 1 || owner.sourceFile.statements[0] !== declaration) {
    fail(SECRET_INGRESS_OWNER, "SecretIngress", "owner-surface");
  }
  const index = sourceAt(records, KERNEL_CORE_INDEX);
  const typeExports = index.sourceFile.statements.filter((statement): statement is ts.ExportDeclaration =>
    ts.isExportDeclaration(statement) &&
    statement.isTypeOnly &&
    statement.moduleSpecifier !== undefined &&
    ts.isStringLiteral(statement.moduleSpecifier) &&
    statement.moduleSpecifier.text === "./domain/secret-ingress.js"
  );
  if (typeExports.length !== 1 || typeExports[0]?.exportClause === undefined) {
    fail(KERNEL_CORE_INDEX, "SecretIngress", "index-export");
  }
  assertNamedBindings(
    KERNEL_CORE_INDEX,
    typeExports[0].exportClause,
    ["SecretIngress"],
    "index-export",
  );

  const host = sourceAt(records, COMPATIBILITY_SOURCE);
  for (const declaration of host.sourceFile.statements.filter(ts.isExportDeclaration)) {
    if (
      declaration.exportClause !== undefined &&
      ts.isNamedExports(declaration.exportClause) &&
      declaration.exportClause.elements.some((element) =>
        (element.propertyName?.text ?? element.name.text) === "SecretIngress"
      )
    ) {
      fail(COMPATIBILITY_SOURCE, "SecretIngress", "host-re-export");
    }
  }

  const ownerProjection = emittedProjection(
    SECRET_INGRESS_OWNER,
    transpile(SECRET_INGRESS_OWNER, owner.text),
  );
  const indexProjection = emittedProjection(
    KERNEL_CORE_INDEX,
    transpile(KERNEL_CORE_INDEX, index.text),
  );
  if (
    ownerProjection.imports.length !== 0 ||
    ownerProjection.exports.length !== 0 ||
    indexProjection.imports.includes("./domain/secret-ingress.js") ||
    indexProjection.exports.includes("SecretIngress")
  ) {
    fail(SECRET_INGRESS_OWNER, "SecretIngress", "runtime-erasure");
  }
}

function assertHostCompatibility(records: readonly SourceRecord[], fixture: TypeOwnerFixture): void {
  const source = sourceAt(records, fixture.compatibilitySource);
  const relevant = collectRelevant([source]);
  const localDeclaration = relevant.declarations.find((declaration) => isSymbolName(declaration.name));
  if (localDeclaration !== undefined) {
    fail(source.path, localDeclaration.name, "host-local-declaration");
  }

  const imports = source.sourceFile.statements.filter(ts.isImportDeclaration);
  const identityImports = imports.filter(
    (declaration) => importSpecifier(source.path, declaration) === "../kernel/identity.js",
  );
  if (identityImports.length !== 1 || identityImports[0] === undefined) {
    fail(source.path, "host", "type-import");
  }
  const identityImport = identityImports[0];
  if (
    identityImport.importClause === undefined ||
    !identityImport.importClause.isTypeOnly ||
    identityImport.importClause.name !== undefined
  ) {
    fail(source.path, "host", "type-import");
  }
  assertNamedBindings(
    source.path,
    identityImport.importClause.namedBindings,
    ["AppIdentity", "ExactRef", "OwnerScope"],
    "host-import",
  );

  const seenPorts = new Set<string>();
  for (const declaration of imports) {
    const specifier = importSpecifier(source.path, declaration);
    if (specifier === "../kernel/identity.js") continue;
    const expected = HOST_PORT_IMPORTS[specifier as keyof typeof HOST_PORT_IMPORTS];
    if (
      expected === undefined ||
      seenPorts.has(specifier) ||
      declaration.importClause === undefined ||
      !declaration.importClause.isTypeOnly ||
      declaration.importClause.name !== undefined
    ) {
      fail(source.path, "host", "type-import");
    }
    seenPorts.add(specifier);
    assertNamedBindings(source.path, declaration.importClause.namedBindings, expected, "host-import");
  }

  const exports = source.sourceFile.statements.filter(ts.isExportDeclaration);
  const identityExports = exports.filter((declaration) => {
    return declaration.moduleSpecifier !== undefined &&
      exportSpecifier(source.path, declaration) === "../kernel/identity.js";
  });
  if (identityExports.length !== 1 || identityExports[0] === undefined) {
    fail(source.path, "host", "type-export");
  }
  const identityExport = identityExports[0];
  if (!identityExport.isTypeOnly || identityExport.exportClause === undefined) {
    fail(source.path, "host", "type-export");
  }
  assertNamedBindings(source.path, identityExport.exportClause, ["ExactRef", "OwnerScope"], "host-export");

  for (const declaration of exports) {
    if (declaration === identityExport) continue;
    if (!declaration.isTypeOnly || declaration.exportClause === undefined) {
      fail(source.path, "host", "type-export");
    }
    if (!ts.isNamedExports(declaration.exportClause)) {
      fail(source.path, "host", "type-export");
    }
    for (const element of declaration.exportClause.elements) {
      if (isSymbolName(element.name.text)) {
        fail(source.path, "host", "type-export");
      }
    }
  }

  if (
    imports.some((declaration) => declaration.importClause === undefined || !declaration.importClause.isTypeOnly) ||
    exports.some((declaration) => !declaration.isTypeOnly)
  ) {
    fail(source.path, "host", "runtime-import-export");
  }
}

function replaceRanges(path: string, source: string, replacements: readonly Replacement[]): string {
  let output = source;
  let previousStart = source.length + 1;
  const descending = [...replacements].sort((left, right) => right.start - left.start);
  for (const replacement of descending) {
    if (
      replacement.start < 0 ||
      replacement.end < replacement.start ||
      replacement.end > source.length ||
      replacement.end > previousStart
    ) {
      fail(path, "runtime", "replacement");
    }
    output = output.slice(0, replacement.start) + replacement.text + output.slice(replacement.end);
    previousStart = replacement.start;
  }
  return output;
}

function transpile(path: string, source: string): string {
  const result = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2024,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      isolatedModules: true,
      newLine: ts.NewLineKind.LineFeed,
      verbatimModuleSyntax: true,
    },
    fileName: path,
    reportDiagnostics: true,
  });
  if (result.diagnostics?.some((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)) {
    return fail(path, "runtime", "transpile");
  }
  return result.outputText;
}

function bindingIdentifiers(name: ts.BindingName): readonly string[] {
  if (ts.isIdentifier(name)) {
    return [name.text];
  }
  return name.elements.flatMap((element) => ts.isBindingElement(element) ? bindingIdentifiers(element.name) : []);
}

function emittedProjection(path: string, output: string): RuntimeProjection {
  const sourceFile = ts.createSourceFile(path, output, ts.ScriptTarget.ES2024, true, ts.ScriptKind.JS);
  const parseDiagnostics = (sourceFile as unknown as {
    readonly parseDiagnostics?: readonly ts.Diagnostic[];
  }).parseDiagnostics ?? [];
  if (parseDiagnostics.length !== 0) {
    return fail(path, "runtime", "emit-parse");
  }

  const imports: string[] = [];
  const exports: string[] = [];
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      imports.push(statement.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(statement)) {
      if (statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          exports.push(element.name.text);
        }
      } else if (statement.exportClause !== undefined && ts.isNamespaceExport(statement.exportClause)) {
        exports.push("*");
      }
    } else if (ts.isExportAssignment(statement)) {
      exports.push("default");
    } else if (hasExactExportModifier(statement)) {
      if (
        (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
        statement.name !== undefined
      ) {
        exports.push(statement.name.text);
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          exports.push(...bindingIdentifiers(declaration.name));
        }
      }
    }
  }
  imports.sort(compareCodeUnits);
  exports.sort(compareCodeUnits);
  return { imports, exports };
}

function assertRuntimeErasure(records: readonly SourceRecord[], fixture: TypeOwnerFixture): void {
  const identity = sourceAt(records, fixture.sourceOwner);
  const host = sourceAt(records, fixture.compatibilitySource);
  const exactRef = findTopLevelAlias(identity, "ExactRef").declaration;
  const ownerScope = findTopLevelAlias(identity, "OwnerScope").declaration;
  const identityBefore = replaceRanges(identity.path, identity.text, [
    {
      start: exactRef.getStart(identity.sourceFile),
      end: exactRef.end,
      text: "",
    },
    {
      start: ownerScope.getStart(identity.sourceFile),
      end: ownerScope.end,
      text: "",
    },
  ]);

  const hostImport = host.sourceFile.statements.find((statement) => {
    return ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === "../kernel/identity.js";
  });
  const hostExport = host.sourceFile.statements.find((statement) => {
    return ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier !== undefined &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === "../kernel/identity.js";
  });
  if (
    hostImport === undefined ||
    !ts.isImportDeclaration(hostImport) ||
    hostExport === undefined ||
    !ts.isExportDeclaration(hostExport)
  ) {
    fail(host.path, "host", "runtime-baseline");
  }
  const hostBefore = replaceRanges(host.path, host.text, [
    {
      start: hostImport.getStart(host.sourceFile),
      end: hostImport.end,
      text: 'import type { AppIdentity } from "../kernel/identity.js";',
    },
    {
      start: hostExport.getStart(host.sourceFile),
      end: hostExport.end,
      text: "",
    },
  ]);

  const identityAfterOutput = transpile(identity.path, identity.text);
  const identityBeforeOutput = transpile(identity.path, identityBefore);
  const hostAfterOutput = transpile(host.path, host.text);
  const hostBeforeOutput = transpile(host.path, hostBefore);
  if (identityAfterOutput !== identityBeforeOutput) {
    fail(identity.path, "ExactRef", "runtime-erasure");
  }
  if (hostAfterOutput !== hostBeforeOutput) {
    fail(host.path, "host", "runtime-erasure");
  }

  const identityAfter = emittedProjection(identity.path, identityAfterOutput);
  const identityBeforeProjection = emittedProjection(identity.path, identityBeforeOutput);
  const hostAfter = emittedProjection(host.path, hostAfterOutput);
  const hostBeforeProjection = emittedProjection(host.path, hostBeforeOutput);
  if (
    !sameStrings(identityAfter.exports, identityBeforeProjection.exports) ||
    !sameStrings(hostAfter.exports, hostBeforeProjection.exports) ||
    !sameStrings(identityAfter.imports, ["./sha256.js"]) ||
    !sameStrings(hostAfter.imports, []) ||
    !sameStrings(hostAfter.exports, [])
  ) {
    fail(host.path, "host", "runtime-projection");
  }
}

function assertCompleteMigration(records: readonly SourceRecord[], fixture: TypeOwnerFixture): void {
  assertSoleOwners(records, fixture);
  assertIdentityModule(records, fixture);
  assertHostCompatibility(records, fixture);
  assertRuntimeErasure(records, fixture);
  assertSecretIngressOwner(records);
}

function projection(records: readonly SourceRecord[]): readonly SourceProjection[] {
  const relevant = collectRelevant(records);
  return records.map((record) => ({
    path: record.path,
    declarations: relevant.declarations
      .filter((declaration) => declaration.path === record.path)
      .map((declaration) => declaration.name + ":" + declaration.node.kind)
      .sort(compareCodeUnits),
    valueBindings: relevant.valueBindings
      .filter((binding) => binding.path === record.path)
      .map((binding) => binding.name)
      .sort(compareCodeUnits),
  }));
}

function sameProjection(left: readonly SourceProjection[], right: readonly SourceProjection[]): boolean {
  return left.length === right.length && left.every((entry, index) => {
    const candidate = right[index];
    return candidate !== undefined &&
      entry.path === candidate.path &&
      sameStrings(entry.declarations, candidate.declarations) &&
      sameStrings(entry.valueBindings, candidate.valueBindings);
  });
}

function assertSameProjection(
  baseline: readonly SourceRecord[],
  candidate: readonly SourceRecord[],
  reason: "scan-determinism" | "scan-concurrency",
): void {
  if (!sameProjection(projection(baseline), projection(candidate))) {
    fail(SOURCE_PREFIX, "scan", reason);
  }
}

function canonicalIdentity(): string {
  return [
    'import { sha256Digest } from "./sha256.js";',
    "",
    "export type ExactRef<K extends string> = Readonly<{",
    "  readonly kind: K;",
    "  readonly id: string;",
    "  readonly revision: number;",
    "}>;",
    "",
    "export type OwnerScope = Readonly<{",
    "  readonly appId: string;",
    "  readonly ownerSubjectId: string;",
    "}>;",
    "",
    "export interface AppIdentity {",
    "  readonly appId: string;",
    "}",
    "",
    "void sha256Digest;",
    "",
  ].join("\n");
}

function canonicalContract(): string {
  return [
    "import type {",
    "  AppIdentity,",
    "  ExactRef,",
    "  OwnerScope,",
    '} from "../kernel/identity.js";',
    'import type { SecretIngress } from "../kernel/core/index.js";',
    "",
    'export type { ExactRef, OwnerScope } from "../kernel/identity.js";',
    "",
    "export interface HostHandshakeRequest {",
    "  readonly app: AppIdentity;",
    "  readonly secret?: SecretIngress;",
    "}",
    "",
  ].join("\n");
}

function baseSyntheticFiles(): Record<string, string> {
  return {
    "kernel/identity.ts": canonicalIdentity(),
    "kernel/core/domain/secret-ingress.ts": [
      "export interface SecretIngress {",
      "  readonly plaintext: Uint8Array;",
      "}",
      "",
    ].join("\n"),
    "kernel/core/index.ts": [
      'export type { SecretIngress } from "./domain/secret-ingress.js";',
      "",
    ].join("\n"),
    "host/contract.ts": canonicalContract(),
  };
}

async function disposeTemporaryRoot(root: string): Promise<void> {
  if (!root.startsWith(TEMP_PREFIX)) {
    throw new Error("unsafe-temporary-root");
  }
  await rm(root, { force: true, recursive: true });
  TEMPORARY_ROOTS.delete(root);
}

async function withSyntheticSources<T>(
  files: Readonly<Record<string, string>>,
  operation: (sourceRoot: string) => Promise<T> | T,
): Promise<T> {
  const root = await mkdtemp(TEMP_PREFIX);
  TEMPORARY_ROOTS.add(root);
  const sourceRoot = join(root, "packages/sdk/src");
  try {
    for (const [relativePath, text] of Object.entries(files)) {
      if (
        relativePath.startsWith("/") ||
        relativePath.includes("\\") ||
        relativePath.split("/").some((part) => part === ".." || part === "")
      ) {
        fail(FIXTURE_PATH, "synthetic", "path");
      }
      const destination = join(sourceRoot, relativePath);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, text, "utf8");
    }
    return await operation(sourceRoot);
  } finally {
    await disposeTemporaryRoot(root);
  }
}

async function expectOracleFailure(
  operation: () => Promise<unknown> | unknown,
  expectedReason: string,
): Promise<void> {
  let caught: unknown;
  try {
    await operation();
  } catch (error) {
    caught = error;
  }
  if (!(caught instanceof OracleFailure)) {
    throw new Error("unexpected-oracle-error");
  }
  expect(caught.reason).toBe(expectedReason);
  expect(caught.stack).toBeUndefined();
  expect(caught.message).toBe(caught.path + "|" + caught.symbol + "|" + caught.reason);
  expect(caught.path.startsWith("/")).toBe(false);
  expect(caught.message).not.toContain(ROOT);
}

afterEach(async () => {
  await Promise.all([...TEMPORARY_ROOTS].map(disposeTemporaryRoot));
});

describe("CTR-ITEM-02-001/002 shared kernel ref and owner type source", () => {
  it("[CASE-01] parses FX-ITEM-02-012 as an ordered, closed schema", async () => {
    const fixture = await loadFixture();
    expect(fixture).toEqual({
      schemaVersion: 1,
      fixtureId: "FX-ITEM-02-012",
      sourceOwner: SOURCE_OWNER,
      compatibilitySource: COMPATIBILITY_SOURCE,
      symbols: EXPECTED_SYMBOLS,
      forbiddenDependencyPrefixes: EXPECTED_FORBIDDEN_PREFIXES,
    });

    const text = await readFile(FIXTURE_URL, "utf8");
    const value = JSON.parse(text) as Record<string, unknown>;
    const extra = JSON.stringify({ ...value, extra: true }, null, 2) + "\n";
    const missing = JSON.stringify({
      schemaVersion: value.schemaVersion,
      fixtureId: value.fixtureId,
      sourceOwner: value.sourceOwner,
      compatibilitySource: value.compatibilitySource,
      symbols: value.symbols,
    }, null, 2) + "\n";
    const reordered = JSON.stringify({
      fixtureId: value.fixtureId,
      schemaVersion: value.schemaVersion,
      sourceOwner: value.sourceOwner,
      compatibilitySource: value.compatibilitySource,
      symbols: value.symbols,
      forbiddenDependencyPrefixes: value.forbiddenDependencyPrefixes,
    }, null, 2) + "\n";
    const wrongType = JSON.stringify({ ...value, schemaVersion: "1" }, null, 2) + "\n";
    const duplicate = text.replace(
      '"schemaVersion": 1',
      '"schemaVersion": 1,\n  "schemaVersion": 1',
    );
    for (const [invalid, reason] of [
      [extra, "keys-root"],
      [missing, "keys-root"],
      [reordered, "keys-root"],
      [wrongType, "integer-schema-version"],
      [duplicate, "keys-root"],
    ] as const) {
      await expectOracleFailure(() => parseFixtureBytes(new TextEncoder().encode(invalid)), reason);
    }
  });

  it("[CASE-02] accepts a single kernel owner, exact Host compatibility, and erased runtime graph", async () => {
    const fixture = await loadFixture();
    const accepted = await scanSourceTree(SDK_SOURCE_ROOT);
    assertCompleteMigration(accepted, fixture);

    await withSyntheticSources(baseSyntheticFiles(), async (sourceRoot) => {
      const baseline = await scanSourceTree(sourceRoot);
      const repeated = await scanSourceTree(sourceRoot);
      const concurrent = await Promise.all([
        scanSourceTree(sourceRoot),
        scanSourceTree(sourceRoot),
      ]);
      for (const records of [baseline, repeated, ...concurrent]) {
        assertCompleteMigration(records, fixture);
      }
      assertSameProjection(baseline, repeated, "scan-determinism");
      assertSameProjection(baseline, concurrent[0], "scan-concurrency");
      assertSameProjection(baseline, concurrent[1], "scan-concurrency");

      await expectOracleFailure(
        () => assertSameProjection(baseline, [...repeated].reverse(), "scan-determinism"),
        "scan-determinism",
      );
      await expectOracleFailure(
        () => assertSameProjection(baseline, concurrent[1].slice(0, -1), "scan-concurrency"),
        "scan-concurrency",
      );
    });
  }, 30000);

  it("[CASE-03] fails closed for duplicate, shadow, dependency, shape, and parse mutations", async () => {
    const fixture = await loadFixture();
    const duplicateKinds: readonly Readonly<{ name: string; source: string }>[] = [
      {
        name: "alias",
        source: 'export type ExactRef<K extends string> = Readonly<{ readonly kind: K; readonly id: string; readonly revision: number; }>;\n',
      },
      {
        name: "interface",
        source: "export interface ExactRef { readonly id: string; }\n",
      },
      {
        name: "class",
        source: "export class ExactRef {}\n",
      },
      {
        name: "enum",
        source: "export enum ExactRef { Value }\n",
      },
    ];
    for (const mutation of duplicateKinds) {
      const files = baseSyntheticFiles();
      files["storage/" + mutation.name + ".ts"] = mutation.source;
      await expectOracleFailure(async () => {
        await withSyntheticSources(files, async (sourceRoot) => {
          assertSoleOwners(await scanSourceTree(sourceRoot), fixture);
        });
      }, "declaration-count");
    }

    const valueShadow = baseSyntheticFiles();
    valueShadow["storage/value-shadow.ts"] = "const ExactRef = 1;\n";
    await expectOracleFailure(async () => {
      await withSyntheticSources(valueShadow, async (sourceRoot) => {
        assertSoleOwners(await scanSourceTree(sourceRoot), fixture);
      });
    }, "value-binding");

    const hostLocal = baseSyntheticFiles();
    hostLocal["host/contract.ts"] = [
      "export type ExactRef<K extends string> = Readonly<{",
      "  readonly kind: K;",
      "  readonly id: string;",
      "  readonly revision: number;",
      "}>;",
      "",
    ].join("\n");
    await expectOracleFailure(async () => {
      await withSyntheticSources(hostLocal, async (sourceRoot) => {
        assertHostCompatibility(await scanSourceTree(sourceRoot), fixture);
      });
    }, "host-local-declaration");

    const unknownImport = baseSyntheticFiles();
    unknownImport["host/contract.ts"] = [
      canonicalContract().trimEnd(),
      'import type { UnknownPort } from "../agent/ports/unknown-port.js";',
      "",
    ].join("\n");
    await expectOracleFailure(async () => {
      await withSyntheticSources(unknownImport, async (sourceRoot) => {
        assertHostCompatibility(await scanSourceTree(sourceRoot), fixture);
      });
    }, "type-import");

    const runtimeReExport = baseSyntheticFiles();
    runtimeReExport["host/contract.ts"] = canonicalContract().replace(
      'export type { ExactRef, OwnerScope } from "../kernel/identity.js";',
      'export { ExactRef, OwnerScope } from "../kernel/identity.js";',
    );
    await expectOracleFailure(async () => {
      await withSyntheticSources(runtimeReExport, async (sourceRoot) => {
        assertHostCompatibility(await scanSourceTree(sourceRoot), fixture);
      });
    }, "type-export");

    const wrongField = baseSyntheticFiles();
    wrongField["kernel/identity.ts"] = canonicalIdentity().replace("readonly id: string;", "readonly refId: string;");
    await expectOracleFailure(async () => {
      await withSyntheticSources(wrongField, async (sourceRoot) => {
        assertIdentityModule(await scanSourceTree(sourceRoot), fixture);
      });
    }, "field-shape");

    const optionalField = baseSyntheticFiles();
    optionalField["kernel/identity.ts"] = canonicalIdentity().replace("readonly id: string;", "readonly id?: string;");
    await expectOracleFailure(async () => {
      await withSyntheticSources(optionalField, async (sourceRoot) => {
        assertIdentityModule(await scanSourceTree(sourceRoot), fixture);
      });
    }, "field-shape");

    const wrongGeneric = baseSyntheticFiles();
    wrongGeneric["kernel/identity.ts"] = canonicalIdentity().replace(
      "ExactRef<K extends string>",
      "ExactRef<K extends number>",
    );
    await expectOracleFailure(async () => {
      await withSyntheticSources(wrongGeneric, async (sourceRoot) => {
        assertIdentityModule(await scanSourceTree(sourceRoot), fixture);
      });
    }, "generic-parameter");

    const kernelToHost = baseSyntheticFiles();
    kernelToHost["kernel/identity.ts"] = canonicalIdentity().replace(
      'import { sha256Digest } from "./sha256.js";',
      'import type { OwnerScope as HostOwnerScope } from "../host/contract.js";\nimport { sha256Digest } from "./sha256.js";\nvoid HostOwnerScope;',
    );
    await expectOracleFailure(async () => {
      await withSyntheticSources(kernelToHost, async (sourceRoot) => {
        assertIdentityModule(await scanSourceTree(sourceRoot), fixture);
      });
    }, "forbidden-dependency");

    const onlyReferences = baseSyntheticFiles();
    onlyReferences["storage/references.ts"] = [
      'type UseRef = ExactRef<"reference">;',
      "interface Names { ExactRef: string; OwnerScope: string; }",
      'const label = "ExactRef OwnerScope";',
      "// ExactRef OwnerScope",
      "",
    ].join("\n");
    await withSyntheticSources(onlyReferences, async (sourceRoot) => {
      assertSoleOwners(await scanSourceTree(sourceRoot), fixture);
    });

    for (const mutation of [
      canonicalIdentity().replace("\n", "\r\n"),
      "\ufeff" + canonicalIdentity(),
      "export type ExactRef< =\n",
    ]) {
      const malformed = baseSyntheticFiles();
      malformed["kernel/identity.ts"] = mutation;
      await expectOracleFailure(async () => {
        await withSyntheticSources(malformed, async (sourceRoot) => {
          await scanSourceTree(sourceRoot);
        });
      }, mutation.includes("\r") || mutation.startsWith("\ufeff") ? "framing" : "parse");
    }

    const partialMigration = baseSyntheticFiles();
    partialMigration["host/contract.ts"] = [
      "export type ExactRef<K extends string> = Readonly<{",
      "  readonly kind: K;",
      "  readonly id: string;",
      "  readonly revision: number;",
      "}>;",
      "",
      "export type OwnerScope = Readonly<{",
      "  readonly appId: string;",
      "  readonly ownerSubjectId: string;",
      "}>;",
      "",
    ].join("\n");
    await expectOracleFailure(async () => {
      await withSyntheticSources(partialMigration, async (sourceRoot) => {
        assertCompleteMigration(await scanSourceTree(sourceRoot), fixture);
      });
    }, "declaration-count");
  });
});
