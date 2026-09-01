import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import ts from "typescript";

import { expect, test } from "vitest";

import {
  createSessionApplicationService,
} from "../../src/session/core/application/session-service.js";
import type {
  SessionApplicationService,
} from "../../src/session/core/application/session-service.js";
import {
  createAtomicSessionRepository,
} from "../../src/session/adapters/atomic-session-repository.js";
import type {
  SessionCommandEnvelope,
  SessionCommandRecord,
  SessionCommandStage,
  SessionRepository,
  SessionStoredEnvelope,
  SessionStoredRecord,
} from "../../src/session/core/ports/session-repository.js";
import type {
  SessionEffectsPort,
} from "../../src/session/core/ports/session-effects.js";
import {
  createAtomicStoreKernel,
} from "../../src/storage/atomic-store.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  ClockPort,
  ClockReading,
  SecureContentHostPort,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import type {
  ExactRef,
  RuntimeIdentity,
} from "../../src/kernel/identity.js";

type FixtureOwner = Readonly<{
  ownerId: string;
  runtimeIdentity: RuntimeIdentity;
  namespaceDigest: string;
}>;

type FixtureClock = Readonly<{
  readingId: string;
  wallTimeMs: number;
  monotonicMs: number;
  clockFingerprint: string;
}>;

type FixtureCodecOracle = Readonly<{
  oracleId: string;
  codecId: string;
  codecVersion: number;
  value: unknown;
  canonicalUtf8Hex: string;
  digest: string;
}>;

type FixtureCommandOracle = Readonly<{
  oracleId: string;
  ownerId: string;
  idempotencyKey: string;
  input: Readonly<{
    kind: string;
    persistence: string | null;
    requestedRevision: number;
    sessionId: string;
    targetState: string | null;
  }>;
  preimageUtf8Hex: string;
  commandId: string;
  commandFingerprint: string;
  hostIdempotencyKey: string | null;
}>;

type FixtureSchedule = Readonly<{
  caseId: string;
  steps: readonly FixtureScheduleStep[];
  expected: Readonly<{
    serviceResult: string;
    hostCalls: number;
    clockCalls: number;
    storeCommits: number;
    sessionState: string;
    sessionRevision: number;
    commandStage: string;
    stateDigest: string;
  }>;
}>;

type FixtureScheduleStep = Readonly<{
  actor: string;
  operation: string;
  input: unknown;
  faultPoint: string;
  outcome: string;
}>;

type ObservedSchedule = Readonly<{
  serviceResult: string;
  hostCalls: number;
  clockCalls: number;
  storeCommits: number;
  sessionState: string;
  sessionRevision: number;
  commandStage: string;
}>;

type FixtureNegative = Readonly<{
  caseId: string;
  boundary: string;
  invalidKind: string;
  value: string;
  expectedCode: string;
  zeroEffects: boolean;
}>;

type Fixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  owners: readonly FixtureOwner[];
  clockReadings: readonly FixtureClock[];
  codecOracles: readonly FixtureCodecOracle[];
  commandOracles: readonly FixtureCommandOracle[];
  schedules: readonly FixtureSchedule[];
  negativeCases: readonly FixtureNegative[];
}>;

type SecureMode =
  | "normal"
  | "throw-before"
  | "throw-after"
  | "malformed"
  | "wrong-kind"
  | "wrong-id"
  | "wrong-revision"
  | "wrong-idempotency"
  | "false";

type CommitFact = Readonly<{
  kind: string;
  id: string;
  expectedRevision: number;
  idempotencyKey: string;
  inputFingerprint: string;
  codecId: string;
  codecVersion: number;
  canonicalHex: string | null;
  value: unknown;
}>;

type RawRow = Readonly<{
  revision: number;
  value: unknown;
  canonicalHex: string | null;
}>;

type CapturedCodec = Readonly<{
  codecId: string;
  codecVersion: number;
  encode(value: Readonly<CanonicalStoreData>): Uint8Array;
  decode(bytes: Uint8Array): Readonly<CanonicalStoreData>;
}>;

type ReceiptMutant =
  | "missing"
  | "extra"
  | "accessor"
  | "ref-kind"
  | "ref-id"
  | "ref-revision"
  | "previous-revision"
  | "revision"
  | "fingerprint"
  | "digest"
  | "lease-zero"
  | "lease-positive"
  | "lease-wrong-type"
  | "lease-negative"
  | "lease-accessor";

type EnvelopeMutant =
  | "ref-kind"
  | "ref-id"
  | "ref-revision"
  | "owner-digest"
  | "codec-version"
  | "value-digest"
  | "canonical-bytes"
  | "value-relation"
  | "intrinsic-fingerprint"
  | "proposal-relation"
  | "result-relation"
  | "retained-fact";

type CommitGate = Readonly<{
  arrived: Promise<void>;
  release: () => void;
}>;

const FIXTURE_URL = new URL("../fixtures/item-04/session-service-v1.json", import.meta.url);
const SERVICE_SOURCE_URL = new URL("../../src/session/core/application/session-service.ts", import.meta.url);
const EFFECTS_SOURCE_URL = new URL("../../src/session/core/ports/session-effects.ts", import.meta.url);
const PORT_SOURCE_URL = new URL("../../src/session/core/ports/session-repository.ts", import.meta.url);
const REPOSITORY_SOURCE_URL = new URL("../../src/session/adapters/atomic-session-repository.ts", import.meta.url);
const TEST_SOURCE_URL = new URL("./session-service.test.ts", import.meta.url);

type DependencyEdge = Readonly<{
  kind: "dynamic-import" | "export" | "import" | "import-equals" | "import-type" | "reference" | "require";
  specifier: string | null;
  typeOnly: boolean;
}>;

function parseTypeScript(sourceUrl: URL, source: string): ts.SourceFile {
  return ts.createSourceFile(
    sourceUrl.pathname,
    source,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
}

function literalSpecifier(input: ts.Node | undefined): string | null {
  return input !== undefined && ts.isStringLiteral(input) ? input.text : null;
}

function dependencyEdges(sourceFile: ts.SourceFile): readonly DependencyEdge[] {
  const edges: DependencyEdge[] = sourceFile.referencedFiles.map((reference) => Object.freeze({
    kind: "reference" as const,
    specifier: reference.fileName,
    typeOnly: true,
  }));
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      edges.push(Object.freeze({
        kind: "import",
        specifier: literalSpecifier(node.moduleSpecifier),
        typeOnly: node.importClause?.isTypeOnly ?? false,
      }));
      return;
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      edges.push(Object.freeze({
        kind: "export",
        specifier: literalSpecifier(node.moduleSpecifier),
        typeOnly: node.isTypeOnly,
      }));
      return;
    }
    if (ts.isImportEqualsDeclaration(node)) {
      const expression = ts.isExternalModuleReference(node.moduleReference)
        ? node.moduleReference.expression
        : undefined;
      edges.push(Object.freeze({
        kind: "import-equals",
        specifier: literalSpecifier(expression),
        typeOnly: node.isTypeOnly,
      }));
      return;
    }
    if (ts.isImportTypeNode(node)) {
      const literal = ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
      edges.push(Object.freeze({
        kind: "import-type",
        specifier: literalSpecifier(literal),
        typeOnly: true,
      }));
      return;
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      edges.push(Object.freeze({
        kind: "dynamic-import",
        specifier: node.arguments.length === 1 ? literalSpecifier(node.arguments[0]) : null,
        typeOnly: false,
      }));
      return;
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require"
    ) {
      edges.push(Object.freeze({
        kind: "require",
        specifier: node.arguments.length === 1 ? literalSpecifier(node.arguments[0]) : null,
        typeOnly: false,
      }));
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return Object.freeze(edges);
}

function sourceRelativeSegments(specifier: string, sourceUrl: URL): readonly string[] | undefined {
  const specifierSegments = specifier.split("/");
  if (specifierSegments[0] !== "." && specifierSegments[0] !== "..") {
    return undefined;
  }
  try {
    const sourceRoot = new URL("../../src/", import.meta.url);
    const target = new URL(specifier, sourceUrl);
    if (target.protocol !== "file:" || target.search !== "" || target.hash !== "") {
      return undefined;
    }
    const rootSegments = sourceRoot.pathname.split("/").filter((segment) => segment !== "");
    const targetSegments = target.pathname.split("/").filter((segment) => segment !== "");
    if (
      targetSegments.length <= rootSegments.length ||
      rootSegments.some((segment, index) => targetSegments[index] !== segment)
    ) {
      return undefined;
    }
    return Object.freeze(targetSegments.slice(rootSegments.length));
  } catch {
    return undefined;
  }
}

function applicationDependenciesAllowed(
  sourceFile: ts.SourceFile,
  sourceUrl: URL,
): boolean {
  return dependencyEdges(sourceFile).every((edge) => {
    if (edge.specifier === null) {
      return false;
    }
    const segments = sourceRelativeSegments(edge.specifier, sourceUrl);
    if (!segments) {
      return false;
    }
    if (segments[0] === "kernel") {
      return segments.length >= 2;
    }
    return segments[0] === "session" &&
      segments.length >= 3 &&
      (segments[1] === "application" || segments[1] === "core" ||
        segments[1] === "domain" || segments[1] === "ports");
  });
}

function isExported(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false);
}

function exportedDeclarations(sourceFile: ts.SourceFile): readonly string[] {
  const declarations: string[] = [];
  for (const statement of sourceFile.statements) {
    if (!isExported(statement)) {
      continue;
    }
    if (ts.isInterfaceDeclaration(statement)) {
      declarations.push("interface:" + statement.name.text);
    } else if (ts.isTypeAliasDeclaration(statement)) {
      declarations.push("type:" + statement.name.text);
    } else if (ts.isFunctionDeclaration(statement) && statement.name) {
      declarations.push("function:" + statement.name.text);
    } else if (ts.isClassDeclaration(statement) && statement.name) {
      declarations.push("class:" + statement.name.text);
    } else if (ts.isEnumDeclaration(statement)) {
      declarations.push("enum:" + statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        declarations.push(
          ts.isIdentifier(declaration.name)
            ? "variable:" + declaration.name.text
            : "variable:<non-identifier>",
        );
      }
    } else {
      declarations.push("unsupported:" + ts.SyntaxKind[statement.kind]);
    }
  }
  return Object.freeze(declarations);
}

function declaredIdentifierNames(sourceFile: ts.SourceFile): ReadonlySet<string> {
  const identifiers = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      identifiers.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return identifiers;
}

function interfaceDeclaration(
  sourceFile: ts.SourceFile,
  name: string,
): ts.InterfaceDeclaration | undefined {
  return sourceFile.statements.find(
    (statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === name,
  );
}

function methodNames(declaration: ts.InterfaceDeclaration): readonly string[] {
  return declaration.members.map((member) =>
    ts.isMethodSignature(member) && member.name && ts.isIdentifier(member.name)
      ? member.name.text
      : "<non-method>"
  );
}

function readonlyTypeLiteralKeys(typeNode: ts.TypeNode | undefined): readonly string[] | undefined {
  if (
    !typeNode ||
    !ts.isTypeReferenceNode(typeNode) ||
    !ts.isIdentifier(typeNode.typeName) ||
    typeNode.typeName.text !== "Readonly" ||
    typeNode.typeArguments?.length !== 1
  ) {
    return undefined;
  }
  const shape = typeNode.typeArguments[0];
  if (!shape || !ts.isTypeLiteralNode(shape)) {
    return undefined;
  }
  const keys: string[] = [];
  for (const member of shape.members) {
    if (!ts.isPropertySignature(member) || !member.name || !ts.isIdentifier(member.name)) {
      return undefined;
    }
    keys.push(member.name.text);
  }
  return Object.freeze(keys);
}

function factoryClosedKeys(declaration: ts.FunctionDeclaration): readonly string[] | undefined {
  if (!declaration.body) {
    return undefined;
  }
  for (const statement of declaration.body.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const variable of statement.declarationList.declarations) {
      if (
        !ts.isIdentifier(variable.name) ||
        variable.name.text !== "factory" ||
        !variable.initializer ||
        !ts.isCallExpression(variable.initializer) ||
        !ts.isIdentifier(variable.initializer.expression) ||
        variable.initializer.expression.text !== "readExactData"
      ) {
        continue;
      }
      const keys = variable.initializer.arguments[1];
      if (!keys || !ts.isArrayLiteralExpression(keys)) {
        return undefined;
      }
      const literals: string[] = [];
      for (const element of keys.elements) {
        if (!ts.isStringLiteral(element)) {
          return undefined;
        }
        literals.push(element.text);
      }
      return Object.freeze(literals);
    }
  }
  return undefined;
}

const fixture = JSON.parse(await readFile(FIXTURE_URL, "utf8")) as Fixture;
const scheduleConsumption = new Map<string, number>();
const negativeConsumption = new Map<string, number>();
const codecConsumption = new Map<string, number>();
const commandConsumption = new Map<string, number>();

function nodeHex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function nodeDigest(value: string | Uint8Array): string {
  return "sha256:" + nodeHex(value);
}

function fixtureOwner(ownerId = "owner-a"): FixtureOwner {
  const found = fixture.owners.find((candidate) => candidate.ownerId === ownerId);
  if (!found) {
    throw new Error("missing fixture owner: " + ownerId);
  }
  return found;
}

function fixtureClock(readingId: string): ClockReading {
  const found = fixture.clockReadings.find((candidate) => candidate.readingId === readingId);
  if (!found) {
    throw new Error("missing fixture clock: " + readingId);
  }
  return Object.freeze({
    wallTimeMs: found.wallTimeMs,
    monotonicMs: found.monotonicMs,
    clockFingerprint: found.clockFingerprint,
  });
}

function canonicalJson(input: unknown): string {
  if (input === null) {
    return "null";
  }
  if (typeof input === "string") {
    return JSON.stringify(input);
  }
  if (typeof input === "boolean") {
    return input ? "true" : "false";
  }
  if (typeof input === "number") {
    if (!Number.isSafeInteger(input) || Object.is(input, -0)) {
      throw new Error("non-canonical number");
    }
    return String(input);
  }
  if (Array.isArray(input)) {
    return "[" + input.map((value) => canonicalJson(value)).join(",") + "]";
  }
  if (typeof input !== "object" || input === undefined) {
    throw new Error("non-canonical value");
  }
  if (Object.getPrototypeOf(input) !== Object.prototype || Object.getOwnPropertySymbols(input).length !== 0) {
    throw new Error("non-canonical object");
  }
  const value = input as { readonly [key: string]: unknown };
  const keys = Object.keys(value).sort();
  if (keys.length !== Reflect.ownKeys(value).length) {
    throw new Error("non-canonical object keys");
  }
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
}

function ownerDigest(owner: FixtureOwner): string {
  const runtime = owner.runtimeIdentity;
  const preimage = "prologue-owner-namespace-v1" + String.fromCharCode(0) +
    "{\"appId\":" + JSON.stringify(runtime.app.appId) +
    ",\"ownerSubjectId\":" + JSON.stringify(runtime.ownerSubjectId) + "}";
  return nodeDigest(preimage);
}

function commandPreimage(
  ownerNamespaceDigest: string,
  input: FixtureCommandOracle["input"],
): string {
  return "prologue-session-command-v1" + String.fromCharCode(0) +
    "{\"kind\":" + JSON.stringify(input.kind) +
    ",\"ownerNamespaceDigest\":" + JSON.stringify(ownerNamespaceDigest) +
    ",\"persistence\":" + (input.persistence === null ? "null" : JSON.stringify(input.persistence)) +
    ",\"requestedRevision\":" + String(input.requestedRevision) +
    ",\"sessionId\":" + JSON.stringify(input.sessionId) +
    ",\"targetState\":" + (input.targetState === null ? "null" : JSON.stringify(input.targetState)) + "}";
}

function commandId(ownerNamespaceDigest: string, idempotencyKey: string): string {
  const preimage = "prologue-session-command-id-v1" + String.fromCharCode(0) +
    ownerNamespaceDigest + String.fromCharCode(0) + idempotencyKey;
  return "session-command:" + nodeHex(preimage);
}

function hostKey(prefix: "provision" | "destroy", command: string): string {
  return "session-host-" + prefix + ":" + nodeHex(command);
}

function changedFieldsDigest(state: string, keyScopeRefCleared: boolean): string {
  const canonical = "{\"keyScopeRefCleared\":" + (keyScopeRefCleared ? "true" : "false") +
    ",\"state\":" + JSON.stringify(state) + "}";
  return nodeDigest("prologue-session-changed-fields-v1" + String.fromCharCode(0) + canonical);
}

function assertScheduleLiteral(caseId: string): FixtureSchedule {
  const schedule = fixture.schedules.find((candidate) => candidate.caseId === caseId);
  if (!schedule) {
    throw new Error("missing fixture schedule: " + caseId);
  }
  return schedule;
}

function consumeObservedSchedule(caseId: string, observed: ObservedSchedule): void {
  const schedule = assertScheduleLiteral(caseId);
  const { stateDigest, ...expected } = schedule.expected;
  expect(observed).toEqual(expected);
  expect(nodeDigest(canonicalJson(expected))).toBe(stateDigest);
  scheduleConsumption.set(caseId, (scheduleConsumption.get(caseId) ?? 0) + 1);
}

function consumeSchedule(caseId: string): void {
  const schedule = assertScheduleLiteral(caseId);
  const { stateDigest, ...expected } = schedule.expected;
  expect(nodeDigest(canonicalJson(expected))).toBe(stateDigest);
}

function consumeCodec(oracleId: string): void {
  if (!fixture.codecOracles.some((candidate) => candidate.oracleId === oracleId)) {
    throw new Error("missing fixture codec: " + oracleId);
  }
  codecConsumption.set(oracleId, (codecConsumption.get(oracleId) ?? 0) + 1);
}

function consumeCommandOracle(oracleId: string): void {
  if (!fixture.commandOracles.some((candidate) => candidate.oracleId === oracleId)) {
    throw new Error("missing fixture command oracle: " + oracleId);
  }
  commandConsumption.set(oracleId, (commandConsumption.get(oracleId) ?? 0) + 1);
}

function consumeNegative(
  negative: FixtureNegative,
  observed: Readonly<{ code: string; before: NegativeEffects; after: NegativeEffects }>,
): void {
  expect(observed.after).toEqual(observed.before);
  expect({ code: observed.code, zeroEffects: canonicalJson(observed.before) === canonicalJson(observed.after) }).toEqual({
    code: negative.expectedCode,
    zeroEffects: negative.zeroEffects,
  });
  negativeConsumption.set(negative.caseId, (negativeConsumption.get(negative.caseId) ?? 0) + 1);
}

type NegativeEffects = Readonly<{
  gets: number;
  commitAttempts: number;
  clockCalls: number;
  provisionCalls: number;
  destroyCalls: number;
}>;

function negativeEffects(harness: ReturnType<typeof makeHarness>): NegativeEffects {
  return Object.freeze({
    gets: harness.store.getCalls(),
    commitAttempts: harness.store.commits.length,
    clockCalls: harness.clock.calls(),
    provisionCalls: harness.secure.provisionCalls.length,
    destroyCalls: harness.secure.destroyCalls.length,
  });
}

function fixtureNegativeValue(
  negative: FixtureNegative,
  validRef: ExactRef<"session">,
): unknown {
  const create = (sessionId: string, persistence: unknown = "ephemeral", idempotencyKey: unknown = "negative-key") =>
    Object.freeze({ sessionId, persistence, idempotencyKey });
  if (negative.invalidKind === "missing") {
    return Object.freeze({ sessionId: negative.value, persistence: "ephemeral" });
  }
  if (negative.invalidKind === "extra") {
    return Object.freeze({ sessionId: "negative-session", persistence: "ephemeral", idempotencyKey: "negative-key", extra: negative.value });
  }
  if (negative.invalidKind === "symbol") {
    const value = { sessionId: "negative-session", persistence: "ephemeral", idempotencyKey: "negative-key" };
    Object.defineProperty(value, Symbol(negative.value), { enumerable: true, value: true });
    return Object.freeze(value);
  }
  if (negative.invalidKind === "inherited") {
    return Object.create({ sessionId: negative.value, persistence: "ephemeral", idempotencyKey: "negative-key" });
  }
  if (negative.invalidKind === "accessor") {
    const value = { persistence: "ephemeral", idempotencyKey: "negative-key" } as { sessionId?: string; persistence: string; idempotencyKey: string };
    Object.defineProperty(value, "sessionId", { enumerable: true, get: () => negative.value });
    return Object.freeze(value);
  }
  if (negative.invalidKind === "class") {
    class InvalidCreate {
      readonly sessionId = negative.value;
      readonly persistence = "ephemeral";
      readonly idempotencyKey = "negative-key";
    }
    return new InvalidCreate();
  }
  if (negative.invalidKind === "array") {
    return Object.freeze([negative.value]);
  }
  if (negative.invalidKind === "proxy") {
    return new Proxy(Object.freeze({ sessionId: negative.value, persistence: "ephemeral", idempotencyKey: "negative-key" }), {
      getPrototypeOf() {
        throw new Error("fixture-proxy:" + negative.value);
      },
    });
  }
  if (negative.invalidKind === "explicit-undefined") {
    return Object.freeze({ sessionId: negative.value, persistence: "ephemeral", idempotencyKey: undefined });
  }
  if (negative.invalidKind === "empty-id" || negative.invalidKind === "unicode-id" || negative.invalidKind === "invalid-id-prefix") {
    return create(negative.value);
  }
  if (negative.invalidKind === "invalid-persistence") {
    return create("negative-session", negative.value);
  }
  if (negative.invalidKind === "wrong-ref-kind") {
    return Object.freeze({
      ref: Object.freeze({ kind: negative.value, id: validRef.id, revision: validRef.revision }),
      expectedRevision: validRef.revision,
      targetState: "archived",
      idempotencyKey: "negative-ref",
    });
  }
  if (negative.invalidKind === "negative-zero" || negative.invalidKind === "nonfinite-revision") {
    const revision = Number(negative.value);
    return Object.freeze({
      ref: Object.freeze({ kind: "session" as const, id: validRef.id, revision }),
      expectedRevision: revision,
      targetState: "archived",
      idempotencyKey: "negative-ref",
    });
  }
  if (negative.invalidKind === "invalid-target") {
    return Object.freeze({
      ref: validRef,
      expectedRevision: validRef.revision,
      targetState: negative.value,
      idempotencyKey: "negative-ref",
    });
  }
  throw new Error("unsupported fixture negative: " + negative.caseId);
}

function expectDeepFrozen(input: unknown): void {
  if (typeof input !== "object" || input === null || input instanceof Uint8Array) {
    return;
  }
  expect(Object.isFrozen(input)).toBe(true);
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor && "value" in descriptor) {
      expectDeepFrozen(descriptor.value);
    }
  }
}

function asCursorEpoch(value: string): Parameters<typeof createAtomicStoreKernel>[0]["cursorEpoch"] {
  return nodeDigest(value) as Parameters<typeof createAtomicStoreKernel>[0]["cursorEpoch"];
}

function mutateReceipt(receipt: StoreCommitReceipt, mutant: ReceiptMutant): StoreCommitReceipt {
  if (mutant === "missing") {
    const { valueDigest: _valueDigest, ...rest } = receipt;
    return Object.freeze(rest) as never;
  }
  if (mutant === "extra") {
    return Object.freeze({ ...receipt, unexpected: true }) as never;
  }
  if (mutant === "accessor") {
    const clone = { ...receipt };
    Object.defineProperty(clone, "ref", { enumerable: true, get: () => receipt.ref });
    return Object.freeze(clone) as never;
  }
  if (mutant === "ref-kind") {
    return Object.freeze({
      ...receipt,
      ref: Object.freeze({ kind: "wrong.kind", id: receipt.ref.id, revision: receipt.ref.revision }),
    }) as never;
  }
  if (mutant === "ref-id") {
    return Object.freeze({
      ...receipt,
      ref: Object.freeze({ kind: receipt.ref.kind, id: "wrong-id", revision: receipt.ref.revision }),
    }) as never;
  }
  if (mutant === "ref-revision") {
    return Object.freeze({
      ...receipt,
      ref: Object.freeze({ kind: receipt.ref.kind, id: receipt.ref.id, revision: receipt.ref.revision + 1 }),
    }) as never;
  }
  if (mutant === "previous-revision") {
    return Object.freeze({ ...receipt, previousRevision: receipt.previousRevision + 1 }) as never;
  }
  if (mutant === "revision") {
    return Object.freeze({ ...receipt, revision: receipt.revision + 1 }) as never;
  }
  if (mutant === "fingerprint") {
    return Object.freeze({ ...receipt, inputFingerprint: "sha256:" + "f".repeat(64) }) as never;
  }
  if (mutant === "digest") {
    return Object.freeze({ ...receipt, valueDigest: "sha256:" + "e".repeat(64) }) as never;
  }
  if (mutant === "lease-wrong-type") {
    return Object.freeze({ ...receipt, leaseFence: "0" }) as never;
  }
  if (mutant === "lease-negative") {
    return Object.freeze({ ...receipt, leaseFence: -1n }) as never;
  }
  if (mutant === "lease-positive") {
    return Object.freeze({ ...receipt, leaseFence: 1n }) as never;
  }
  if (mutant === "lease-accessor") {
    const clone = { ...receipt };
    Object.defineProperty(clone, "leaseFence", { enumerable: true, get: () => 0n });
    return Object.freeze(clone) as never;
  }
  return Object.freeze({ ...receipt, leaseFence: 0n }) as never;
}

function makeClock(readingIds: readonly string[] = [
  "T01-base",
  "T03-forward",
  "T08-max",
  "T08-max",
  "T08-max",
  "T08-max",
]): Readonly<{
  port: ClockPort;
  calls: () => number;
  receiverWasCaptured: () => boolean;
}> {
  let calls = 0;
  let receiverWasCaptured = true;
  let port: ClockPort;
  port = Object.freeze({
    now() {
      calls += 1;
      if (this !== port) {
        receiverWasCaptured = false;
      }
      const selected = readingIds[Math.min(calls - 1, readingIds.length - 1)];
      return fixtureClock(selected!);
    },
  });
  return Object.freeze({
    port,
    calls: () => calls,
    receiverWasCaptured: () => receiverWasCaptured,
  });
}

function makeObservedStore(): Readonly<{
  port: AtomicStorePort;
  commits: readonly CommitFact[];
  durableCommits: readonly CommitFact[];
  durableRevisionCount: () => number;
  getCalls: () => number;
  codecFor: (codecId: string) => CapturedCodec | undefined;
  rawRow: (kind: string, id: string) => RawRow | null;
  gateCommit: (kind: string) => CommitGate;
  setLossAfterCommitKind: (kind: string | null) => void;
  setLossAfterCommitKey: (idempotencyKey: string | null) => void;
  setThrowBeforeCommitKey: (idempotencyKey: string | null) => void;
  setReceiptMutant: (mutant: ReceiptMutant | null) => void;
  setCorruptCommitKind: (kind: string | null) => void;
  setCorruptGetKind: (kind: string | null) => void;
  setEnvelopeMutant: (kind: string, mutant: EnvelopeMutant) => void;
  setGetError: (error: unknown) => void;
  receiverWasCaptured: () => boolean;
}> {
  const kernel = createAtomicStoreKernel({ cursorEpoch: asCursorEpoch("item-04-session-service-test") });
  const commits: CommitFact[] = [];
  const durableCommits: CommitFact[] = [];
  const durableRevisions = new Set<string>();
  let getCallCount = 0;
  const codecs = new Map<string, CapturedCodec>();
  const rawRows = new Map<string, RawRow>();
  let loseAfterCommitKind: string | null = null;
  let loseAfterCommitKey: string | null = null;
  let throwBeforeCommitKey: string | null = null;
  let lost = false;
  let receiptMutant: ReceiptMutant | null = null;
  let commitGate: Readonly<{
    kind: string;
    arrived: Promise<void>;
    arrive: () => void;
    released: Promise<void>;
    release: () => void;
  }> | null = null;
  let corruptCommitKind: string | null = null;
  let corruptGetKind: string | null = null;
  let envelopeMutant: Readonly<{ kind: string; mutant: EnvelopeMutant }> | null = null;
  let nextGetError: Readonly<{ error: unknown }> | null = null;
  let receiverWasCaptured = true;
  let port: AtomicStorePort;

  function valueRelationMutant<T extends CanonicalStoreData>(
    kind: string,
    value: Readonly<T>,
    mutant: EnvelopeMutant,
  ): Readonly<T> {
    if (kind === "session.core") {
      const outer = value as Readonly<{ core: Readonly<{ ref: ExactRef<"session"> }> }>;
      return Object.freeze({
        ...outer,
        core: Object.freeze({
          ...outer.core,
          ref: Object.freeze({ ...outer.core.ref, id: "corrupt-value-session" }),
        }),
      }) as never;
    }
    if (kind === "session.command") {
      const command = value as Readonly<{
        commandFingerprint: string;
        keyScopeRef: ExactRef<"secure-content"> | null;
        proposal: SessionStoredRecord | null;
        resultChangedFieldsDigest: string | null;
      }>;
      if (mutant === "intrinsic-fingerprint") {
        return Object.freeze({
          ...(value as Readonly<object>),
          commandFingerprint: command.commandFingerprint === "sha256:" + "f".repeat(64)
            ? "sha256:" + "e".repeat(64)
            : "sha256:" + "f".repeat(64),
        }) as never;
      }
      if (mutant === "proposal-relation") {
        if (command.proposal === null) {
          throw new Error("proposal-relation mutant requires a durable proposal");
        }
        return Object.freeze({
          ...(value as Readonly<object>),
          proposal: Object.freeze({
            ...command.proposal,
            acceptedClock: Object.freeze({
              ...command.proposal.acceptedClock,
              monotonicMs: command.proposal.acceptedClock.monotonicMs + 1,
            }),
          }),
        }) as never;
      }
      if (mutant === "result-relation") {
        if (command.resultChangedFieldsDigest === null) {
          throw new Error("result-relation mutant requires a non-create result digest");
        }
        return Object.freeze({
          ...(value as Readonly<object>),
          resultChangedFieldsDigest: command.resultChangedFieldsDigest === "sha256:" + "f".repeat(64)
            ? "sha256:" + "e".repeat(64)
            : "sha256:" + "f".repeat(64),
        }) as never;
      }
      if (mutant === "retained-fact") {
        if (command.keyScopeRef === null) {
          throw new Error("retained-fact mutant requires a durable key scope ref");
        }
        return Object.freeze({
          ...(value as Readonly<object>),
          keyScopeRef: Object.freeze({
            ...command.keyScopeRef,
            id: "fixture-key-retained-mutant",
          }),
        }) as never;
      }
      return Object.freeze({
        ...(value as Readonly<object>),
        commandId: "corrupt-value-command",
      }) as never;
    }
    return Object.freeze({
      ...(value as Readonly<object>),
      sessionId: "corrupt-value-claim",
    }) as never;
  }

  function mutateEnvelope<T extends CanonicalStoreData>(
    input: StoreGet<T>,
    envelope: StoredEnvelope<T>,
    mutant: EnvelopeMutant,
  ): StoredEnvelope<T> {
    if (mutant === "canonical-bytes") {
      const canonical = input.codec.encode(envelope.value);
      const noncanonical = new Uint8Array(canonical.byteLength + 1);
      noncanonical.set(canonical);
      noncanonical[canonical.byteLength] = 0x20;
      input.codec.decode(noncanonical);
      throw new Error("codec accepted noncanonical bytes");
    }
    if (mutant === "ref-kind") {
      return Object.freeze({
        ...envelope,
        ref: Object.freeze({ ...envelope.ref, kind: "wrong.kind" }),
      });
    }
    if (mutant === "ref-id") {
      return Object.freeze({
        ...envelope,
        ref: Object.freeze({ ...envelope.ref, id: "wrong-envelope-id" }),
      });
    }
    if (mutant === "ref-revision") {
      return Object.freeze({
        ...envelope,
        ref: Object.freeze({ ...envelope.ref, revision: envelope.ref.revision + 1 }),
      });
    }
    if (mutant === "owner-digest") {
      return Object.freeze({ ...envelope, ownerDigest: "sha256:" + "f".repeat(64) });
    }
    if (mutant === "codec-version") {
      return Object.freeze({ ...envelope, codecVersion: envelope.codecVersion + 1 });
    }
    if (mutant === "value-digest") {
      return Object.freeze({ ...envelope, valueDigest: "sha256:" + "0".repeat(64) });
    }
    const value = valueRelationMutant(input.kind, envelope.value, mutant);
    return Object.freeze({
      ...envelope,
      value,
      valueDigest: nodeDigest(input.codec.encode(value)),
    });
  }

  async function get<T extends CanonicalStoreData>(
    this: AtomicStorePort,
    input: StoreGet<T>,
  ) {
    if (this !== port) {
      receiverWasCaptured = false;
    }
    getCallCount += 1;
    if (nextGetError !== null) {
      const failure = nextGetError;
      nextGetError = null;
      throw failure.error;
    }
    const envelope = await kernel.get(input);
    if (envelope !== null && envelopeMutant?.kind === input.kind) {
      return mutateEnvelope(input, envelope, envelopeMutant.mutant);
    }
    if (envelope !== null && corruptGetKind === input.kind) {
      return Object.freeze({
        ...envelope,
        valueDigest: "sha256:" + "0".repeat(64),
      }) as never;
    }
    return envelope;
  };

  async function list<T extends CanonicalStoreData>(
    this: AtomicStorePort,
    input: StoreList<T>,
  ) {
    if (this !== port) {
      receiverWasCaptured = false;
    }
    return kernel.list(input);
  }

  async function commit<T extends CanonicalStoreData>(
    this: AtomicStorePort,
    input: StoreCommit<T>,
  ) {
    if (this !== port) {
      receiverWasCaptured = false;
    }
    const canonicalHex = input.value === null
      ? null
      : Buffer.from(input.codec.encode(input.value)).toString("hex");
    codecs.set(input.codec.codecId, input.codec as unknown as CapturedCodec);
    const commitFact = Object.freeze({
      kind: input.kind,
      id: input.id,
      expectedRevision: input.expectedRevision,
      idempotencyKey: input.idempotencyKey,
      inputFingerprint: input.inputFingerprint,
      codecId: input.codec.codecId,
      codecVersion: input.codec.codecVersion,
      canonicalHex,
      value: input.value,
    });
    commits.push(commitFact);
    if (throwBeforeCommitKey !== null && input.idempotencyKey === throwBeforeCommitKey) {
      throw new Error("synthetic-atomic-before-commit");
    }
    if (commitGate !== null && input.kind === commitGate.kind) {
      const activeGate = commitGate;
      activeGate.arrive();
      await activeGate.released;
      commitGate = null;
    }
    const receipt = await kernel.commit(input);
    durableCommits.push(commitFact);
    durableRevisions.add(input.kind + "\0" + input.id + "\0" + String(receipt.revision));
    rawRows.set(input.kind + "\0" + input.id, Object.freeze({
      revision: receipt.revision,
      value: input.value,
      canonicalHex,
    }));
    if (receiptMutant !== null) {
      const mutant = receiptMutant;
      receiptMutant = null;
      return mutateReceipt(receipt, mutant) as never;
    }
    if (
      !lost &&
      ((loseAfterCommitKind !== null && input.kind === loseAfterCommitKind) ||
        (loseAfterCommitKey !== null && input.idempotencyKey === loseAfterCommitKey))
    ) {
      lost = true;
      throw new Error("synthetic-atomic-response-loss");
    }
    if (corruptCommitKind !== null && input.kind === corruptCommitKind) {
      corruptCommitKind = null;
      return Object.freeze({
        ...receipt,
        ref: Object.freeze({ kind: "wrong.kind", id: receipt.ref.id, revision: receipt.ref.revision }),
      }) as never;
    }
    return receipt;
  };

  port = Object.freeze({ get, list, commit }) as AtomicStorePort;
  return Object.freeze({
    port,
    commits,
    durableCommits,
    durableRevisionCount: () => durableRevisions.size,
    getCalls: () => getCallCount,
    codecFor(codecId) {
      return codecs.get(codecId);
    },
    rawRow(kind, id) {
      return rawRows.get(kind + "\0" + id) ?? null;
    },
    gateCommit(kind) {
      let arrive!: () => void;
      let release!: () => void;
      const arrived = new Promise<void>((resolve) => { arrive = resolve; });
      const released = new Promise<void>((resolve) => { release = resolve; });
      commitGate = Object.freeze({ kind, arrived, arrive, released, release });
      return Object.freeze({ arrived, release });
    },
    setLossAfterCommitKind(kind) {
      loseAfterCommitKind = kind;
      lost = false;
    },
    setLossAfterCommitKey(idempotencyKey) {
      loseAfterCommitKey = idempotencyKey;
      lost = false;
    },
    setThrowBeforeCommitKey(idempotencyKey) {
      throwBeforeCommitKey = idempotencyKey;
    },
    setReceiptMutant(mutant) {
      receiptMutant = mutant;
    },
    setCorruptCommitKind(kind) {
      corruptCommitKind = kind;
    },
    setCorruptGetKind(kind) {
      corruptGetKind = kind;
    },
    setEnvelopeMutant(kind, mutant) {
      envelopeMutant = Object.freeze({ kind, mutant });
    },
    setGetError(error) {
      nextGetError = Object.freeze({ error });
    },
    receiverWasCaptured: () => receiverWasCaptured,
  });
}

function makeSecureContent(
  provisionModes: readonly SecureMode[] = [],
  destroyModes: readonly SecureMode[] = [],
): Readonly<{
  port: SecureContentHostPort;
  provisionCalls: readonly Parameters<SecureContentHostPort["provisionKeyScope"]>[0][];
  destroyCalls: readonly Parameters<SecureContentHostPort["destroy"]>[0][];
  setProvisionError: (error: unknown) => void;
  receiverWasCaptured: () => boolean;
}> {
  const provisionQueue = [...provisionModes];
  const destroyQueue = [...destroyModes];
  const provisionCalls: Parameters<SecureContentHostPort["provisionKeyScope"]>[0][] = [];
  const destroyCalls: Parameters<SecureContentHostPort["destroy"]>[0][] = [];
  const provisions = new Map<string, Readonly<{
    ref: ExactRef<"secure-content">;
    digest: string;
  }>>();
  const destroys = new Map<string, Readonly<{
    ref: ExactRef<"secure-content">;
    keyDestroyed: boolean;
    cleanup: "pending" | "complete";
    idempotencyKey: string;
  }>>();
  let provisionSequence = 0;
  let nextProvisionError: Readonly<{ error: unknown }> | null = null;
  let receiverWasCaptured = true;
  let port: SecureContentHostPort;

  const copyProvisionInput = (input: Parameters<SecureContentHostPort["provisionKeyScope"]>[0]) => Object.freeze({
    owner: Object.freeze({ appId: input.owner.appId, ownerSubjectId: input.owner.ownerSubjectId }),
    aad: input.aad,
    purpose: input.purpose,
    idempotencyKey: input.idempotencyKey,
  });
  const copyDestroyInput = (input: Parameters<SecureContentHostPort["destroy"]>[0]) => Object.freeze({
    owner: Object.freeze({ appId: input.owner.appId, ownerSubjectId: input.owner.ownerSubjectId }),
    ref: Object.freeze({ kind: input.ref.kind, id: input.ref.id, revision: input.ref.revision }),
    expectedRevision: input.expectedRevision,
    idempotencyKey: input.idempotencyKey,
  });

  port = Object.freeze({
    async provisionKeyScope(input: Parameters<SecureContentHostPort["provisionKeyScope"]>[0]) {
      if (this !== port) {
        receiverWasCaptured = false;
      }
      provisionCalls.push(copyProvisionInput(input));
      if (nextProvisionError !== null) {
        const failure = nextProvisionError;
        nextProvisionError = null;
        throw failure.error;
      }
      const mode = provisionQueue.shift() ?? "normal";
      if (mode === "throw-before") {
        throw new Error("synthetic-provision-before");
      }
      let receipt = provisions.get(input.idempotencyKey);
      if (!receipt) {
        provisionSequence += 1;
        receipt = Object.freeze({
          ref: Object.freeze({
            kind: "secure-content" as const,
            id: "fixture-key-" + String(provisionSequence),
            revision: 1,
          }),
          digest: nodeDigest("fixture-provision:" + input.idempotencyKey),
        });
        provisions.set(input.idempotencyKey, receipt);
      }
      if (mode === "throw-after") {
        throw new Error("synthetic-provision-after");
      }
      if (mode === "malformed") {
        return Object.freeze({
          ref: Object.freeze({ kind: "secure-content", id: receipt.ref.id, revision: 1 }),
          digest: receipt.digest,
          unexpected: true,
        }) as never;
      }
      return Object.freeze({
        ref: Object.freeze({ kind: "secure-content" as const, id: receipt.ref.id, revision: receipt.ref.revision }),
        digest: receipt.digest,
      });
    },
    async write() {
      throw new Error("write must not be called by SessionApplicationService");
    },
    async authorizeUse() {
      throw new Error("authorizeUse must not be called by SessionApplicationService");
    },
    async destroy(input: Parameters<SecureContentHostPort["destroy"]>[0]) {
      if (this !== port) {
        receiverWasCaptured = false;
      }
      destroyCalls.push(copyDestroyInput(input));
      const mode = destroyQueue.shift() ?? "normal";
      if (mode === "throw-before") {
        throw new Error("synthetic-destroy-before");
      }
      let receipt = destroys.get(input.idempotencyKey);
      if (!receipt) {
        receipt = Object.freeze({
          ref: Object.freeze({
            kind: "secure-content" as const,
            id: input.ref.id,
            revision: input.ref.revision + 1,
          }),
          keyDestroyed: true,
          cleanup: "complete" as const,
          idempotencyKey: input.idempotencyKey,
        });
        destroys.set(input.idempotencyKey, receipt);
      }
      if (mode === "throw-after") {
        throw new Error("synthetic-destroy-after");
      }
      if (mode === "malformed") {
        return Object.freeze({ ref: receipt.ref, keyDestroyed: true }) as never;
      }
      if (mode === "wrong-kind") {
        return Object.freeze({
          ...receipt,
          ref: Object.freeze({ kind: "session", id: receipt.ref.id, revision: receipt.ref.revision }),
        }) as never;
      }
      if (mode === "wrong-id") {
        return Object.freeze({
          ...receipt,
          ref: Object.freeze({ kind: "secure-content" as const, id: "wrong-key", revision: receipt.ref.revision }),
        });
      }
      if (mode === "wrong-revision") {
        return Object.freeze({
          ...receipt,
          ref: Object.freeze({ kind: "secure-content" as const, id: receipt.ref.id, revision: receipt.ref.revision + 1 }),
        });
      }
      if (mode === "wrong-idempotency") {
        return Object.freeze({ ...receipt, idempotencyKey: "session-host-destroy:wrong" });
      }
      if (mode === "false") {
        return Object.freeze({ ...receipt, keyDestroyed: false });
      }
      return Object.freeze({
        ref: Object.freeze({ kind: "secure-content" as const, id: receipt.ref.id, revision: receipt.ref.revision }),
        keyDestroyed: true,
        cleanup: receipt.cleanup,
        idempotencyKey: receipt.idempotencyKey,
      });
    },
    async beginStage() {
      throw new Error("beginStage must not be called by SessionApplicationService");
    },
    async inspectStage() {
      throw new Error("inspectStage must not be called by SessionApplicationService");
    },
    async publish() {
      throw new Error("publish must not be called by SessionApplicationService");
    },
    async listUnpublished() {
      throw new Error("listUnpublished must not be called by SessionApplicationService");
    },
  });

  return Object.freeze({
    port,
    provisionCalls,
    destroyCalls,
    setProvisionError(error) {
      nextProvisionError = Object.freeze({ error });
    },
    receiverWasCaptured: () => receiverWasCaptured,
  });
}

function makeSessionEffects(
  clock: ReturnType<typeof makeClock>,
  secure: ReturnType<typeof makeSecureContent>,
): SessionEffectsPort {
  return Object.freeze({
    sampleClock() {
      return clock.port.now();
    },
    provisionSessionKeyScope(
      input: Parameters<SessionEffectsPort["provisionSessionKeyScope"]>[0],
    ) {
      return secure.port.provisionKeyScope(Object.freeze({
        owner: input.owner,
        aad: input.aad,
        purpose: "session",
        idempotencyKey: input.idempotencyKey,
      }));
    },
    destroySessionKeyScope(
      input: Parameters<SessionEffectsPort["destroySessionKeyScope"]>[0],
    ) {
      return secure.port.destroy(input);
    },
  });
}

function makeHarness(input: Readonly<{
  ownerId?: string;
  store?: ReturnType<typeof makeObservedStore>;
  secure?: ReturnType<typeof makeSecureContent>;
  clockReadingIds?: readonly string[];
}> = {}): Readonly<{
  service: SessionApplicationService;
  repository: SessionRepository;
  store: ReturnType<typeof makeObservedStore>;
  secure: ReturnType<typeof makeSecureContent>;
  clock: ReturnType<typeof makeClock>;
  runtimeIdentity: RuntimeIdentity;
}> {
  const owner = fixtureOwner(input.ownerId);
  const runtimeIdentity = owner.runtimeIdentity;
  const store = input.store ?? makeObservedStore();
  const secure = input.secure ?? makeSecureContent();
  const clock = makeClock(input.clockReadingIds);
  const effects = makeSessionEffects(clock, secure);
  const repository = createAtomicSessionRepository({
    runtimeIdentity,
    atomicStore: store.port,
  });
  const service = createSessionApplicationService({
    runtimeIdentity,
    repository,
    effects,
  });
  return Object.freeze({ service, repository, store, secure, clock, runtimeIdentity });
}

async function expectCode(
  promise: Promise<unknown>,
  code: string,
): Promise<Readonly<{ code: string; currentRevision?: number; retry?: string; recovery?: string }>> {
  try {
    await promise;
  } catch (error) {
    expect(error).toMatchObject({ code, message: code });
    expect(Object.isFrozen(error)).toBe(true);
    return error as Readonly<{ code: string; currentRevision?: number; retry?: string; recovery?: string }>;
  }
  throw new Error("expected rejected promise with " + code);
}

function expectFactoryCode(action: () => unknown, code = "RUNTIME_OPTIONS_INVALID"): void {
  try {
    action();
  } catch (error) {
    expect(error).toMatchObject({ code, message: code });
    expect(Object.isFrozen(error)).toBe(true);
    return;
  }
  throw new Error("expected factory error with " + code);
}

function captureFactoryErrorCode(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    const code = errorCode(error);
    expect(Object.isFrozen(error)).toBe(true);
    return code;
  }
  throw new Error("invalid factory variant unexpectedly succeeded");
}

function expectCanonicalRuntimeError(error: unknown, code: string): void {
  const expected = createRuntimeHostError(code as Parameters<typeof createRuntimeHostError>[0]);
  expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
  expect(Object.isFrozen(error)).toBe(true);
  expect(Reflect.ownKeys(error as object)).toEqual(Reflect.ownKeys(expected));
  for (const key of Reflect.ownKeys(expected)) {
    expect(Object.getOwnPropertyDescriptor(error, key)).toEqual(
      Object.getOwnPropertyDescriptor(expected, key),
    );
  }
}

function cloneCanonicalErrorWithExtra(key: string, value: unknown): Error {
  const canonical = createRuntimeHostError("STORAGE_UNAVAILABLE");
  const clone = new Error("STORAGE_UNAVAILABLE");
  for (const ownKey of Reflect.ownKeys(canonical)) {
    const descriptor = Object.getOwnPropertyDescriptor(canonical, ownKey);
    if (descriptor) {
      Object.defineProperty(clone, ownKey, descriptor);
    }
  }
  Object.defineProperty(clone, key, {
    configurable: false,
    enumerable: true,
    value,
    writable: false,
  });
  return Object.freeze(clone);
}

function noncanonicalRuntimeErrorFactories(): readonly Readonly<{
  label: string;
  make: () => unknown;
  secret: string | null;
}>[] {
  return Object.freeze([
    Object.freeze({
      label: "plain",
      make: () => Object.freeze({ code: "STORAGE_UNAVAILABLE" }),
      secret: null,
    }),
    Object.freeze({
      label: "extra",
      make: () => cloneCanonicalErrorWithExtra("extra", true),
      secret: null,
    }),
    Object.freeze({
      label: "accessor",
      make: () => {
        const error = Object.create(Error.prototype) as object;
        Object.defineProperty(error, "code", {
          enumerable: true,
          get: () => "STORAGE_UNAVAILABLE",
        });
        return Object.freeze(error);
      },
      secret: null,
    }),
    Object.freeze({
      label: "proxy",
      make: () => new Proxy(Object.freeze({ code: "STORAGE_UNAVAILABLE" }), {
        getPrototypeOf(): never {
          throw new Error("runtime-error-proxy");
        },
      }),
      secret: null,
    }),
    Object.freeze({
      label: "revoked",
      make: () => {
        const revocable = Proxy.revocable(Object.freeze({ code: "STORAGE_UNAVAILABLE" }), {});
        revocable.revoke();
        return revocable.proxy;
      },
      secret: null,
    }),
    Object.freeze({
      label: "secret-bearing",
      make: () => cloneCanonicalErrorWithExtra(
        "secret",
        "owner-a:secret-idempotency-key:key-ref",
      ),
      secret: "owner-a:secret-idempotency-key:key-ref",
    }),
  ]);
}

function expectSafeSessionError(
  error: Readonly<{ code: string; currentRevision?: number; sessionRef?: ExactRef<"session"> }>,
  expectedKeys: readonly string[],
): void {
  expect(Object.keys(error)).toEqual(expectedKeys);
  expect(Object.getOwnPropertySymbols(error)).toEqual([]);
  for (const key of expectedKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(error, key);
    expect(descriptor).toMatchObject({
      configurable: false,
      enumerable: true,
      writable: false,
    });
  }
  expect(Object.getOwnPropertyDescriptor(error, "stack")?.enumerable).toBe(false);
}

function createInput(
  sessionId: string,
  persistence: "ephemeral" | "encrypted",
  idempotencyKey: string,
) {
  return Object.freeze({ sessionId, persistence, idempotencyKey });
}

function sessionRef(id: string, revision: number): ExactRef<"session"> {
  return Object.freeze({ kind: "session" as const, id, revision });
}

async function createThenPurgeEncrypted(
  harness: ReturnType<typeof makeHarness>,
  sessionId: string,
  prefix: string,
) {
  const created = await harness.service.create(createInput(sessionId, "encrypted", prefix + "-create"));
  const begun = await harness.service.beginPurge(Object.freeze({
    ref: created.ref,
    expectedRevision: created.ref.revision,
    idempotencyKey: prefix + "-begin",
  }));
  return Object.freeze({ created, begun });
}

type ScheduleMetrics = Readonly<{
  hostCalls: number;
  clockCalls: number;
  durableRevisions: number;
}>;

function scheduleMetrics(harness: ReturnType<typeof makeHarness>): ScheduleMetrics {
  return Object.freeze({
    hostCalls: harness.secure.provisionCalls.length + harness.secure.destroyCalls.length,
    clockCalls: harness.clock.calls(),
    durableRevisions: harness.store.durableRevisionCount(),
  });
}

function deltaMetrics(
  harness: ReturnType<typeof makeHarness>,
  baseline: ScheduleMetrics,
): Readonly<{ hostCalls: number; clockCalls: number; storeCommits: number }> {
  const current = scheduleMetrics(harness);
  return Object.freeze({
    hostCalls: current.hostCalls - baseline.hostCalls,
    clockCalls: current.clockCalls - baseline.clockCalls,
    storeCommits: current.durableRevisions - baseline.durableRevisions,
  });
}

function scheduleInputValue(input: unknown, key: string): unknown {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}

function scheduleSessionId(step: FixtureScheduleStep): string {
  const direct = scheduleInputValue(step.input, "sessionId");
  if (typeof direct === "string") {
    return direct;
  }
  const ref = scheduleInputValue(step.input, "ref");
  const id = scheduleInputValue(ref, "id");
  if (typeof id === "string") {
    return id;
  }
  throw new Error("schedule step has no literal session id: " + step.operation);
}

function scheduleIdempotencyKey(step: FixtureScheduleStep): string {
  const key = scheduleInputValue(step.input, "idempotencyKey");
  if (typeof key !== "string") {
    throw new Error("schedule step has no literal idempotency key: " + step.operation);
  }
  return key;
}

function rawSessionObservation(
  store: ReturnType<typeof makeObservedStore>,
  sessionId: string,
): Readonly<{ state: string; revision: number }> {
  const row = store.rawRow("session.core", sessionId);
  const core = scheduleInputValue(row?.value, "core");
  const state = scheduleInputValue(core, "state");
  const ref = scheduleInputValue(core, "ref");
  const revision = scheduleInputValue(ref, "revision");
  if (typeof state !== "string" || typeof revision !== "number") {
    throw new Error("missing raw session observation for " + sessionId);
  }
  return Object.freeze({ state, revision });
}

function rawCommandStage(
  store: ReturnType<typeof makeObservedStore>,
  ownerId: string,
  idempotencyKey: string,
): string {
  const command = store.rawRow(
    "session.command",
    commandId(fixtureOwner(ownerId).namespaceDigest, idempotencyKey),
  );
  const stage = scheduleInputValue(command?.value, "stage");
  return typeof stage === "string" ? stage : "none";
}

function scheduleObserved(
  harness: ReturnType<typeof makeHarness>,
  baseline: ScheduleMetrics,
  sessionId: string,
  commandOwner: string,
  commandKey: string,
  serviceResult: string,
): ObservedSchedule {
  const metrics = deltaMetrics(harness, baseline);
  const session = rawSessionObservation(harness.store, sessionId);
  return Object.freeze({
    serviceResult,
    hostCalls: metrics.hostCalls,
    clockCalls: metrics.clockCalls,
    storeCommits: metrics.storeCommits,
    sessionState: session.state,
    sessionRevision: session.revision,
    commandStage: rawCommandStage(harness.store, commandOwner, commandKey),
  });
}

function errorCode(error: unknown): string {
  const code = scheduleInputValue(error, "code");
  if (typeof code !== "string") {
    throw error;
  }
  return code;
}

async function captureScheduleCall(promise: Promise<unknown>): Promise<Readonly<{
  status: "fulfilled" | "rejected";
  value?: unknown;
  code?: string;
  reason?: unknown;
}>> {
  try {
    return Object.freeze({ status: "fulfilled" as const, value: await promise });
  } catch (error) {
    return Object.freeze({ status: "rejected" as const, code: errorCode(error), reason: error });
  }
}

function secureModesFor(steps: readonly FixtureScheduleStep[]): Readonly<{
  provision: readonly SecureMode[];
  destroy: readonly SecureMode[];
}> {
  const provision: SecureMode[] = [];
  const destroy: SecureMode[] = [];
  for (const step of steps) {
    if (step.faultPoint === "provision-throw-before") {
      provision.push("throw-before");
    } else if (step.faultPoint === "provision-response-loss") {
      provision.push("throw-after");
    } else if (step.faultPoint === "destroy-throw-before") {
      destroy.push("throw-before");
    } else if (step.faultPoint === "destroy-response-loss") {
      destroy.push("throw-after");
    }
  }
  return Object.freeze({ provision: Object.freeze(provision), destroy: Object.freeze(destroy) });
}

function armScheduleStoreFault(
  store: ReturnType<typeof makeObservedStore>,
  step: FixtureScheduleStep,
): void {
  if (step.faultPoint === "claim-reserve-response-loss") {
    store.setLossAfterCommitKind("session.create-claim");
  } else if (step.faultPoint === "command-reserve-response-loss") {
    store.setLossAfterCommitKind("session.command");
  } else if (step.faultPoint === "session-commit-response-loss") {
    store.setLossAfterCommitKind("session.core");
  } else if (step.faultPoint === "claim-commit-response-loss") {
    store.setLossAfterCommitKey(
      "session-store:" + commandId(fixtureOwner().namespaceDigest, scheduleIdempotencyKey(step)) + ":claim:committed",
    );
  }
}

function disarmScheduleStoreFault(
  store: ReturnType<typeof makeObservedStore>,
  step: FixtureScheduleStep,
): void {
  if (
    step.faultPoint === "claim-reserve-response-loss" ||
    step.faultPoint === "command-reserve-response-loss" ||
    step.faultPoint === "session-commit-response-loss"
  ) {
    store.setLossAfterCommitKind(null);
  } else if (step.faultPoint === "claim-commit-response-loss") {
    store.setLossAfterCommitKey(null);
  }
}

function invokeFixtureStep(
  harness: ReturnType<typeof makeHarness>,
  step: FixtureScheduleStep,
): Promise<unknown> {
  if (step.operation === "create") {
    return harness.service.create(step.input as never);
  }
  if (step.operation === "set-archive-state") {
    return harness.service.setArchiveState(step.input as never);
  }
  if (step.operation === "begin-purge") {
    return harness.service.beginPurge(step.input as never);
  }
  if (step.operation === "finish-purge") {
    return harness.service.finishPurge(step.input as never);
  }
  throw new Error("not a linear fixture operation: " + step.operation);
}

async function runLinearFixtureSchedule(schedule: FixtureSchedule): Promise<ObservedSchedule> {
  const modes = secureModesFor(schedule.steps);
  const harness = makeHarness({ secure: makeSecureContent(modes.provision, modes.destroy) });
  let baseline = scheduleMetrics(harness);
  let serviceResult = "";
  let sessionId = "";
  let commandKey = "";

  for (const step of schedule.steps) {
    armScheduleStoreFault(harness.store, step);
    const before = scheduleMetrics(harness);
    const result = await captureScheduleCall(invokeFixtureStep(harness, step));
    disarmScheduleStoreFault(harness.store, step);
    const after = scheduleMetrics(harness);
    const actual = result.status === "rejected"
      ? result.code as string
      : step.operation === "create" &&
          after.hostCalls === before.hostCalls &&
          after.clockCalls === before.clockCalls &&
          after.durableRevisions === before.durableRevisions
      ? "snapshot-replay"
      : step.operation === "create"
      ? "snapshot"
      : "receipt";
    if (step.outcome !== "setup") {
      expect(actual).toBe(step.outcome);
      serviceResult = actual;
      sessionId = scheduleSessionId(step);
      commandKey = scheduleIdempotencyKey(step);
    }
    if (step.outcome === "setup") {
      baseline = scheduleMetrics(harness);
    }
  }
  if (!sessionId || !commandKey || !serviceResult) {
    throw new Error("linear schedule did not yield a literal observation: " + schedule.caseId);
  }
  return scheduleObserved(harness, baseline, sessionId, "owner-a", commandKey, serviceResult);
}

async function runClaimRaceSchedule(schedule: FixtureSchedule): Promise<ObservedSchedule> {
  const [firstStep, secondStep] = schedule.steps;
  if (!firstStep || !secondStep) {
    throw new Error("claim race requires two literal actor steps");
  }
  const store = makeObservedStore();
  const secure = makeSecureContent();
  const first = makeHarness({ store, secure });
  const second = makeHarness({ store, secure });
  const results = await Promise.allSettled([
    first.service.create(firstStep.input as never),
    second.service.create(secondStep.input as never),
  ]);
  const winnerIndex = results.findIndex((result) => result.status === "fulfilled");
  const loserIndex = results.findIndex((result) => result.status === "rejected");
  expect(winnerIndex).not.toBe(-1);
  expect(loserIndex).not.toBe(-1);
  const steps = [firstStep, secondStep] as const;
  const winner = steps[winnerIndex];
  const loser = steps[loserIndex];
  if (!winner || !loser) {
    throw new Error("claim race did not produce distinct winner and loser");
  }
  const loserResult = results[loserIndex];
  expect(loserResult?.status).toBe("rejected");
  if (loserResult?.status === "rejected") {
    expect(errorCode(loserResult.reason)).toBe("REVISION_CONFLICT");
  }
  const sessionId = scheduleSessionId(winner);
  const session = rawSessionObservation(store, sessionId);
  return Object.freeze({
    serviceResult: "one-snapshot+one-REVISION_CONFLICT",
    hostCalls: secure.provisionCalls.length + secure.destroyCalls.length,
    clockCalls: first.clock.calls() + second.clock.calls(),
    storeCommits: store.durableRevisionCount(),
    sessionState: session.state,
    sessionRevision: session.revision,
    commandStage: "winner:" + rawCommandStage(store, "owner-a", scheduleIdempotencyKey(winner)) +
      ",loser:" + rawCommandStage(store, "owner-a", scheduleIdempotencyKey(loser)),
  });
}

async function runFifoSchedule(schedule: FixtureSchedule): Promise<ObservedSchedule> {
  const [setup, firstStep, secondStep] = schedule.steps;
  if (!setup || !firstStep || !secondStep) {
    throw new Error("FIFO schedule requires setup plus two literal actor steps");
  }
  const store = makeObservedStore();
  const harness = makeHarness({ store });
  await harness.service.create(setup.input as never);
  const baseline = scheduleMetrics(harness);
  const gate = store.gateCommit("session.command");
  const first = harness.service.setArchiveState(firstStep.input as never);
  await gate.arrived;
  const second = harness.service.beginPurge(secondStep.input as never);
  gate.release();
  await Promise.all([first, second]);
  const observed = scheduleObserved(
    harness,
    baseline,
    scheduleSessionId(secondStep),
    "owner-a",
    scheduleIdempotencyKey(secondStep),
    "two-receipts",
  );
  return Object.freeze({
    ...observed,
    commandStage: "first:" + rawCommandStage(harness.store, "owner-a", scheduleIdempotencyKey(firstStep)) +
      ",second:" + rawCommandStage(harness.store, "owner-a", scheduleIdempotencyKey(secondStep)),
  });
}

async function runCrossCasSchedule(schedule: FixtureSchedule): Promise<ObservedSchedule> {
  const [setup, firstStep, secondStep] = schedule.steps;
  if (!setup || !firstStep || !secondStep) {
    throw new Error("cross-CAS schedule requires setup plus two literal actor steps");
  }
  const store = makeObservedStore();
  const secure = makeSecureContent();
  const first = makeHarness({ store, secure });
  await first.service.create(setup.input as never);
  const firstBaseline = scheduleMetrics(first);
  const second = makeHarness({ store, secure });
  const results = await Promise.allSettled([
    first.service.setArchiveState(firstStep.input as never),
    second.service.setArchiveState(secondStep.input as never),
  ]);
  const winnerIndex = results.findIndex((result) => result.status === "fulfilled");
  const loserIndex = results.findIndex((result) => result.status === "rejected");
  expect(winnerIndex).not.toBe(-1);
  expect(loserIndex).not.toBe(-1);
  const steps = [firstStep, secondStep] as const;
  const winner = steps[winnerIndex];
  const loser = steps[loserIndex];
  if (!winner || !loser) {
    throw new Error("cross-CAS did not produce distinct winner and loser");
  }
  const loserResult = results[loserIndex];
  if (loserResult?.status === "rejected") {
    expect(errorCode(loserResult.reason)).toBe("REVISION_CONFLICT");
  } else {
    throw new Error("cross-CAS loser unexpectedly fulfilled");
  }
  const current = rawSessionObservation(store, scheduleSessionId(firstStep));
  return Object.freeze({
    serviceResult: "one-receipt+one-REVISION_CONFLICT",
    hostCalls: secure.provisionCalls.length + secure.destroyCalls.length - firstBaseline.hostCalls,
    clockCalls: first.clock.calls() + second.clock.calls() - firstBaseline.clockCalls,
    storeCommits: store.durableRevisionCount() - firstBaseline.durableRevisions,
    sessionState: current.state,
    sessionRevision: current.revision,
    commandStage: "winner:" + rawCommandStage(store, "owner-a", scheduleIdempotencyKey(winner)) +
      ",loser:" + rawCommandStage(store, "owner-a", scheduleIdempotencyKey(loser)),
  });
}

async function runClockUnsafeSchedule(schedule: FixtureSchedule): Promise<ObservedSchedule> {
  const readingByFault = Object.freeze({
    "clock-wall-rollback": "T04-wall-rollback",
    "clock-monotonic-rollback": "T05-monotonic-rollback",
    "clock-fingerprint-drift": "T06-fingerprint-drift",
  });
  let observed: ObservedSchedule | undefined;
  for (const step of schedule.steps) {
    const source = step.input as Readonly<{ setup: unknown; mutation: unknown }>;
    const reading = readingByFault[step.faultPoint as keyof typeof readingByFault];
    if (!reading) {
      throw new Error("unsupported literal clock fault: " + step.faultPoint);
    }
    const harness = makeHarness({ clockReadingIds: ["T01-base", reading] });
    await harness.service.create(source.setup as never);
    const baseline = scheduleMetrics(harness);
    const result = await captureScheduleCall(harness.service.setArchiveState(source.mutation as never));
    expect(result.status).toBe("rejected");
    if (result.status !== "rejected") {
      throw new Error("clock unsafe mutation unexpectedly succeeded");
    }
    expect(result.code).toBe(step.outcome);
    const mutation = source.mutation as Readonly<{ ref: Readonly<{ id: string }>; idempotencyKey: string }>;
    const candidate = scheduleObserved(
      harness,
      baseline,
      mutation.ref.id,
      "owner-a",
      mutation.idempotencyKey,
      result.code as string,
    );
    const { stateDigest: _stateDigest, ...expected } = schedule.expected;
    expect(candidate).toEqual(expected);
    observed = candidate;
  }
  if (!observed) {
    throw new Error("clock unsafe schedule had no literal rows");
  }
  return observed;
}

async function runGetMatrixSchedule(schedule: FixtureSchedule): Promise<ObservedSchedule> {
  const visible = makeHarness();
  const stale = makeHarness();
  const foreignStore = makeObservedStore();
  const foreignA = makeHarness({ store: foreignStore });
  const foreignB = makeHarness({ store: foreignStore, ownerId: "owner-b" });
  const purged = makeHarness();
  let observed: ObservedSchedule | undefined;
  const notFoundShapes: string[] = [];
  let getBranches = 0;

  for (const step of schedule.steps) {
    const harness = step.faultPoint.startsWith("stale-")
      ? stale
      : step.faultPoint.startsWith("foreign-")
      ? step.actor === "owner-b" ? foreignB : foreignA
      : step.faultPoint.startsWith("purged-")
      ? purged
      : visible;
    if (step.operation !== "get") {
      await invokeFixtureStep(harness, step);
      expect(step.outcome).toBe("setup");
      continue;
    }

    getBranches += 1;
    const baseline = scheduleMetrics(harness);
    const result = await captureScheduleCall(harness.service.get(step.input as never));
    const metrics = deltaMetrics(harness, baseline);
    expect(metrics).toEqual({ hostCalls: 0, clockCalls: 0, storeCommits: 0 });
    if (step.outcome === "exact-get") {
      expect(result.status).toBe("fulfilled");
      const snapshot = result.value as Readonly<{ ref: ExactRef<"session"> }>;
      expect(snapshot.ref).toEqual(step.input);
      const inputRef = step.input as ExactRef<"session">;
      const current = rawSessionObservation(harness.store, inputRef.id);
      observed = Object.freeze({
        serviceResult: step.outcome,
        hostCalls: metrics.hostCalls,
        clockCalls: metrics.clockCalls,
        storeCommits: metrics.storeCommits,
        sessionState: current.state,
        sessionRevision: current.revision,
        commandStage: rawCommandStage(harness.store, step.actor, inputRef.id + ":get"),
      });
      continue;
    }
    expect(result).toMatchObject({ status: "rejected", code: step.outcome });
    if (step.outcome === "REVISION_CONFLICT") {
      const inputRef = step.input as ExactRef<"session">;
      const current = rawSessionObservation(harness.store, inputRef.id);
      expect(scheduleInputValue(result.reason, "currentRevision")).toBe(current.revision);
    } else {
      expect(scheduleInputValue(result.reason, "currentRevision")).toBeUndefined();
      notFoundShapes.push(canonicalJson(Object.keys(result.reason as object)));
    }
  }
  expect(getBranches).toBe(5);
  expect(new Set(notFoundShapes).size).toBe(1);
  if (!observed) {
    throw new Error("get matrix missing visible literal observation");
  }
  return observed;
}

async function runCorruptionSchedule(schedule: FixtureSchedule): Promise<ObservedSchedule> {
  const isolationStore = makeObservedStore();
  const isolationA = makeHarness({ store: isolationStore });
  const isolationB = makeHarness({ store: isolationStore, ownerId: "owner-b" });
  let isolationARef: ExactRef<"session"> | undefined;
  let isolationBRef: ExactRef<"session"> | undefined;
  let observed: ObservedSchedule | undefined;

  for (const step of schedule.steps) {
    if (step.operation === "owner-a-create") {
      const created = await isolationA.service.create(step.input as never);
      expect(step.outcome).toBe("snapshot");
      isolationARef = created.ref;
      continue;
    }
    if (step.operation === "owner-b-not-found") {
      if (!isolationARef) {
        throw new Error("owner isolation missing owner-a setup");
      }
      const result = await captureScheduleCall(isolationB.service.get(isolationARef));
      expect(result).toMatchObject({ status: "rejected", code: step.outcome });
      continue;
    }
    if (step.operation === "owner-b-create") {
      const created = await isolationB.service.create(step.input as never);
      expect(step.outcome).toBe("snapshot");
      isolationBRef = created.ref;
      continue;
    }
    if (step.operation === "owner-a-exact-get") {
      if (!isolationARef || !isolationBRef) {
        throw new Error("owner isolation missing create branch");
      }
      expect(isolationBRef).toEqual(isolationARef);
      expect((await isolationA.service.get(isolationARef)).ref).toEqual(isolationARef);
      expect(step.outcome).toBe("snapshot");
      continue;
    }
    if (step.operation !== "corruption-probe") {
      throw new Error("unsupported corruption literal operation: " + step.operation);
    }
    const input = step.input as Readonly<{
      storageKind: string;
      mutant: EnvelopeMutant;
      sessionId: string;
      idempotencyKey: string;
      setupSteps?: readonly Readonly<{
        operation: "create" | "set-archive-state";
        input: unknown;
      }>[];
      probe?: Readonly<{
        operation: "create" | "set-archive-state";
        input: unknown;
      }>;
    }>;
    const store = makeObservedStore();
    const harness = makeHarness({ store });
    let createdRef: ExactRef<"session"> | undefined;
    if (input.setupSteps) {
      for (const setup of input.setupSteps) {
        if (setup.operation === "create") {
          createdRef = (await harness.service.create(setup.input as never)).ref;
        } else {
          await harness.service.setArchiveState(setup.input as never);
        }
      }
    } else {
      createdRef = (await harness.service.create(createInput(
        input.sessionId,
        "ephemeral",
        input.idempotencyKey,
      ))).ref;
    }
    if (!createdRef) {
      throw new Error("corruption literal missing create setup");
    }
    const baseline = scheduleMetrics(harness);
    store.setEnvelopeMutant(input.storageKind, input.mutant);
    const literalProbe = input.probe === undefined
      ? undefined
      : input.probe.operation === "create"
      ? harness.service.create(input.probe.input as never)
      : harness.service.setArchiveState(input.probe.input as never);
    const result = await captureScheduleCall(
      literalProbe ?? (input.storageKind === "session.core"
        ? harness.service.get(createdRef)
        : input.storageKind === "session.command"
        ? harness.service.create(createInput(input.sessionId, "ephemeral", input.idempotencyKey))
        : harness.service.create(createInput(
          input.sessionId,
          "ephemeral",
          input.idempotencyKey + "-claim-probe",
        ))),
    );
    expect(result).toMatchObject({ status: "rejected", code: step.outcome });
    const metrics = deltaMetrics(harness, baseline);
    expect(metrics).toEqual({ hostCalls: 0, clockCalls: 0, storeCommits: 0 });
    const current = rawSessionObservation(store, input.sessionId);
    observed = Object.freeze({
      serviceResult: result.code as string,
      hostCalls: metrics.hostCalls,
      clockCalls: metrics.clockCalls,
      storeCommits: metrics.storeCommits,
      sessionState: current.state,
      sessionRevision: current.revision,
      commandStage: rawCommandStage(
        store,
        "owner-a",
        input.idempotencyKey + "-claim-probe",
      ),
    });
  }
  if (!observed) {
    throw new Error("corruption schedule had no literal corruption probes");
  }
  return observed;
}

async function runFixtureSchedule(schedule: FixtureSchedule): Promise<ObservedSchedule> {
  if (schedule.caseId === "S05-create-claim-race") {
    return runClaimRaceSchedule(schedule);
  }
  if (schedule.caseId === "S20-get-exact-ref") {
    return runGetMatrixSchedule(schedule);
  }
  if (schedule.caseId === "S21-same-instance-fifo") {
    return runFifoSchedule(schedule);
  }
  if (schedule.caseId === "S22-cross-instance-cas") {
    return runCrossCasSchedule(schedule);
  }
  if (schedule.caseId === "S23-clock-unsafe") {
    return runClockUnsafeSchedule(schedule);
  }
  if (schedule.caseId === "S24-corruption-owner-host-matrix") {
    return runCorruptionSchedule(schedule);
  }
  return runLinearFixtureSchedule(schedule);
}

async function driveCommandOracle(oracle: FixtureCommandOracle): Promise<void> {
  const store = makeObservedStore();
  const secure = makeSecureContent();
  const harness = makeHarness({ ownerId: oracle.ownerId, store, secure });
  const input = oracle.input;
  if (input.kind === "create") {
    await harness.service.create(Object.freeze({
      sessionId: input.sessionId,
      persistence: input.persistence,
      idempotencyKey: oracle.idempotencyKey,
    }) as never);
  } else if (input.kind === "set-archive-state") {
    const created = await harness.service.create(createInput(input.sessionId, "ephemeral", "oracle-setup-create"));
    if (input.targetState === "active") {
      await harness.service.setArchiveState(Object.freeze({
        ref: created.ref,
        expectedRevision: 1,
        targetState: "archived" as const,
        idempotencyKey: "oracle-setup-archive",
      }));
    }
    await harness.service.setArchiveState(Object.freeze({
      ref: sessionRef(input.sessionId, input.requestedRevision),
      expectedRevision: input.requestedRevision,
      targetState: input.targetState,
      idempotencyKey: oracle.idempotencyKey,
    }) as never);
  } else if (input.kind === "begin-purge") {
    const created = await harness.service.create(createInput(input.sessionId, "ephemeral", "oracle-setup-create"));
    await harness.service.setArchiveState(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      targetState: "archived" as const,
      idempotencyKey: "oracle-setup-archive",
    }));
    await harness.service.setArchiveState(Object.freeze({
      ref: sessionRef(input.sessionId, 2),
      expectedRevision: 2,
      targetState: "active" as const,
      idempotencyKey: "oracle-setup-restore",
    }));
    await harness.service.beginPurge(Object.freeze({
      ref: sessionRef(input.sessionId, input.requestedRevision),
      expectedRevision: input.requestedRevision,
      idempotencyKey: oracle.idempotencyKey,
    }));
  } else if (oracle.oracleId === "K06-finish-ephemeral") {
    const created = await harness.service.create(createInput(input.sessionId, "ephemeral", "oracle-setup-create"));
    await harness.service.setArchiveState(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      targetState: "archived" as const,
      idempotencyKey: "oracle-setup-archive",
    }));
    await harness.service.setArchiveState(Object.freeze({
      ref: sessionRef(input.sessionId, 2),
      expectedRevision: 2,
      targetState: "active" as const,
      idempotencyKey: "oracle-setup-restore",
    }));
    await harness.service.beginPurge(Object.freeze({
      ref: sessionRef(input.sessionId, 3),
      expectedRevision: 3,
      idempotencyKey: "oracle-setup-begin",
    }));
    await harness.service.finishPurge(Object.freeze({
      ref: sessionRef(input.sessionId, input.requestedRevision),
      expectedRevision: input.requestedRevision,
      idempotencyKey: oracle.idempotencyKey,
    }));
  } else if (oracle.oracleId === "K07-finish-encrypted") {
    const created = await harness.service.create(createInput(input.sessionId, "encrypted", "oracle-setup-create"));
    await harness.service.beginPurge(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      idempotencyKey: "oracle-setup-begin",
    }));
    await harness.service.finishPurge(Object.freeze({
      ref: sessionRef(input.sessionId, input.requestedRevision),
      expectedRevision: input.requestedRevision,
      idempotencyKey: oracle.idempotencyKey,
    }));
  } else {
    throw new Error("unsupported fixture command oracle: " + oracle.oracleId);
  }

  const row = store.rawRow("session.command", oracle.commandId);
  const record = row?.value;
  expect(row).not.toBeNull();
  expect(scheduleInputValue(record, "commandId")).toBe(oracle.commandId);
  expect(scheduleInputValue(record, "commandFingerprint")).toBe(oracle.commandFingerprint);
  expect(scheduleInputValue(record, "kind")).toBe(input.kind);
  expect(scheduleInputValue(record, "sessionId")).toBe(input.sessionId);
  expect(scheduleInputValue(record, "requestedRevision")).toBe(input.requestedRevision);
  expect(scheduleInputValue(record, "persistence")).toBe(
    input.kind === "finish-purge"
      ? oracle.oracleId === "K06-finish-ephemeral" ? "ephemeral" : "encrypted"
      : input.persistence,
  );
  expect(scheduleInputValue(record, "targetState")).toBe(input.targetState);
  if (oracle.hostIdempotencyKey === null) {
    expect(secure.provisionCalls).toHaveLength(0);
    expect(secure.destroyCalls).toHaveLength(0);
  } else if (input.kind === "create") {
    expect(secure.provisionCalls).toHaveLength(1);
    expect(secure.provisionCalls[0]?.idempotencyKey).toBe(oracle.hostIdempotencyKey);
  } else {
    expect(secure.destroyCalls).toHaveLength(1);
    expect(secure.destroyCalls[0]?.idempotencyKey).toBe(oracle.hostIdempotencyKey);
  }
  consumeCommandOracle(oracle.oracleId);
}

const COMMAND_RECORD_FIELDS = [
  "schemaVersion",
  "commandId",
  "commandFingerprint",
  "kind",
  "sessionId",
  "requestedRevision",
  "persistence",
  "targetState",
  "acceptedClock",
  "stage",
  "keyScopeRef",
  "keyScopeReceiptDigest",
  "destroyReceipt",
  "proposal",
  "resultRef",
  "resultState",
  "resultChangedFieldsDigest",
] as const;

type CommandRecordField = typeof COMMAND_RECORD_FIELDS[number];
type EdgeScenarioFamily =
  | "archive"
  | "begin-purge"
  | "create-encrypted"
  | "create-ephemeral"
  | "finish-encrypted-direct"
  | "finish-encrypted-recovery"
  | "finish-encrypted-unknown"
  | "finish-ephemeral"
  | "restore";

type CommandEdgeScenario = Readonly<{
  label: string;
  family: EdgeScenarioFamily;
  currentStage: SessionCommandStage;
  currentRevision: number;
  nextStage: SessionCommandStage;
}>;

function commandStageCommitKey(
  commandIdValue: string,
  currentRevision: number,
  nextStage: SessionCommandStage,
): string {
  return "session-store:" + commandIdValue + ":command:" + String(currentRevision) + ":" + nextStage;
}

function commandEnvelopeFromCommit(fact: CommitFact): SessionCommandEnvelope {
  if (fact.kind !== "session.command" || fact.canonicalHex === null) {
    throw new Error("command edge fact is not a command record");
  }
  return Object.freeze({
    revision: fact.expectedRevision + 1,
    valueDigest: nodeDigest(Buffer.from(fact.canonicalHex, "hex")) as `sha256:${string}`,
    record: fact.value as SessionCommandRecord,
  });
}

function changedCommandFields(
  current: SessionCommandRecord,
  next: SessionCommandRecord,
): readonly CommandRecordField[] {
  return COMMAND_RECORD_FIELDS.filter((field) =>
    canonicalJson(current[field]) !== canonicalJson(next[field])
  );
}

function allowedEdgeFacts(
  currentStage: SessionCommandStage,
  nextStage: SessionCommandStage,
): readonly CommandRecordField[] {
  if (currentStage === "key-scope-dispatched" && nextStage === "key-scope-recorded") {
    return Object.freeze(["keyScopeRef", "keyScopeReceiptDigest"] as const);
  }
  if (currentStage === "prepared" && nextStage === "destroy-dispatched") {
    return Object.freeze(["keyScopeRef"] as const);
  }
  if (
    (currentStage === "destroy-dispatched" || currentStage === "destroy-outcome-unknown") &&
    nextStage === "destroy-recorded"
  ) {
    return Object.freeze(["destroyReceipt"] as const);
  }
  if (nextStage === "proposal-recorded") {
    return Object.freeze(["proposal"] as const);
  }
  if (currentStage === "proposal-recorded" && nextStage === "session-committed") {
    return Object.freeze(["resultRef", "resultState", "resultChangedFieldsDigest"] as const);
  }
  return Object.freeze([]);
}

function alternateDigest(value: string | null): `sha256:${string}` {
  const digit = value === "sha256:" + "f".repeat(64) ? "e" : "f";
  return ("sha256:" + digit.repeat(64)) as `sha256:${string}`;
}

function mutateCommandField(
  record: SessionCommandRecord,
  field: CommandRecordField,
): SessionCommandRecord {
  const clone = JSON.parse(JSON.stringify(record)) as { [key: string]: unknown };
  if (field === "schemaVersion") {
    clone[field] = 2;
  } else if (field === "commandId") {
    clone[field] = record.commandId + ".mutant";
  } else if (field === "commandFingerprint") {
    clone[field] = alternateDigest(record.commandFingerprint);
  } else if (field === "kind") {
    clone[field] = record.kind === "create" ? "begin-purge" : "create";
  } else if (field === "sessionId") {
    clone[field] = record.sessionId + ".mutant";
  } else if (field === "requestedRevision") {
    clone[field] = record.requestedRevision + 1;
  } else if (field === "persistence") {
    clone[field] = record.persistence === null
      ? "ephemeral"
      : record.persistence === "ephemeral"
      ? "encrypted"
      : "ephemeral";
  } else if (field === "targetState") {
    clone[field] = record.targetState === null
      ? "active"
      : record.targetState === "active"
      ? "archived"
      : "active";
  } else if (field === "acceptedClock") {
    clone[field] = Object.freeze({
      wallTimeMs: record.acceptedClock.wallTimeMs + 1,
      monotonicMs: record.acceptedClock.monotonicMs + 1,
      clockFingerprint: record.acceptedClock.clockFingerprint,
    });
  } else if (field === "stage") {
    clone[field] = record.stage === "completed" ? "prepared" : "completed";
  } else if (field === "keyScopeRef") {
    clone[field] = record.keyScopeRef === null
      ? Object.freeze({ kind: "secure-content", id: "mutant-key", revision: 1 })
      : Object.freeze({ ...record.keyScopeRef, id: record.keyScopeRef.id + ".mutant" });
  } else if (field === "keyScopeReceiptDigest") {
    clone[field] = alternateDigest(record.keyScopeReceiptDigest);
  } else if (field === "destroyReceipt") {
    clone[field] = record.destroyReceipt === null
      ? Object.freeze({
        ref: Object.freeze({ kind: "secure-content", id: "mutant-key", revision: 2 }),
        keyDestroyed: true,
        cleanup: "complete",
        idempotencyKey: "session-host-destroy:mutant",
      })
      : Object.freeze({ ...record.destroyReceipt, cleanup: record.destroyReceipt.cleanup === "complete" ? "pending" : "complete" });
  } else if (field === "proposal") {
    clone[field] = record.proposal === null
      ? fixture.codecOracles[0]?.value
      : Object.freeze({
        ...record.proposal,
        acceptedClock: Object.freeze({
          ...record.proposal.acceptedClock,
          wallTimeMs: record.proposal.acceptedClock.wallTimeMs + 1,
        }),
      });
  } else if (field === "resultRef") {
    clone[field] = record.resultRef === null
      ? sessionRef(record.sessionId, Math.max(1, record.requestedRevision + 1))
      : Object.freeze({ ...record.resultRef, id: record.resultRef.id + ".mutant" });
  } else if (field === "resultState") {
    clone[field] = record.resultState === null
      ? "active"
      : record.resultState === "active"
      ? "archived"
      : "active";
  } else {
    clone[field] = alternateDigest(record.resultChangedFieldsDigest);
  }
  return Object.freeze(clone) as unknown as SessionCommandRecord;
}

function proposalRelationMutants(record: SessionCommandRecord): readonly SessionCommandRecord[] {
  const proposal = record.proposal;
  if (proposal === null) {
    return Object.freeze([]);
  }
  const core = proposal.core;
  const alternateState = core.state === "archived" ? "active" : "archived";
  const alternatePersistence = core.persistence === "ephemeral" ? "encrypted" : "ephemeral";
  const withProposal = (candidate: unknown): SessionCommandRecord => Object.freeze({
    ...record,
    proposal: candidate,
  }) as unknown as SessionCommandRecord;
  const withoutKey = (() => {
    const { keyScopeRef: _keyScopeRef, ...rest } = core;
    return Object.freeze(rest);
  })();
  const alteredKey = core.keyScopeRef === undefined
    ? Object.freeze({ kind: "secure-content" as const, id: "mutant-proposal-key", revision: 1 })
    : Object.freeze({ ...core.keyScopeRef, id: core.keyScopeRef.id + ".mutant" });
  return Object.freeze([
    withProposal(Object.freeze({
      ...proposal,
      acceptedClock: Object.freeze({ ...proposal.acceptedClock, monotonicMs: proposal.acceptedClock.monotonicMs + 1 }),
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: Object.freeze({ ...core, owner: Object.freeze({ ...core.owner, ownerSubjectId: "owner-b" }) }),
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: Object.freeze({ ...core, ownerNamespaceDigest: fixtureOwner("owner-b").namespaceDigest }),
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: Object.freeze({ ...core, ref: Object.freeze({ ...core.ref, id: core.ref.id + ".mutant" }) }),
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: Object.freeze({ ...core, ref: Object.freeze({ ...core.ref, revision: core.ref.revision + 1 }) }),
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: Object.freeze({ ...core, createdAtMs: Math.max(0, core.createdAtMs - 1) }),
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: Object.freeze({ ...core, updatedAtMs: core.updatedAtMs + 1 }),
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: Object.freeze({ ...core, state: alternateState }),
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: Object.freeze({ ...core, persistence: alternatePersistence }),
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: core.keyScopeRef === undefined
        ? Object.freeze({ ...core, keyScopeRef: alteredKey })
        : withoutKey,
    })),
    withProposal(Object.freeze({
      ...proposal,
      core: Object.freeze({ ...core, keyScopeRef: alteredKey }),
    })),
  ]);
}

function destroyReceiptRelationMutants(record: SessionCommandRecord): readonly SessionCommandRecord[] {
  const receipt = record.destroyReceipt;
  if (receipt === null) {
    return Object.freeze([]);
  }
  const withReceipt = (candidate: unknown): SessionCommandRecord => Object.freeze({
    ...record,
    destroyReceipt: candidate,
  }) as unknown as SessionCommandRecord;
  return Object.freeze([
    withReceipt(null),
    withReceipt(Object.freeze({
      ...receipt,
      ref: Object.freeze({ ...receipt.ref, kind: "session" }),
    })),
    withReceipt(Object.freeze({
      ...receipt,
      ref: Object.freeze({ ...receipt.ref, id: receipt.ref.id + ".mutant" }),
    })),
    withReceipt(Object.freeze({
      ...receipt,
      ref: Object.freeze({ ...receipt.ref, revision: receipt.ref.revision + 1 }),
    })),
    withReceipt(Object.freeze({ ...receipt, keyDestroyed: false })),
    withReceipt(Object.freeze({ ...receipt, cleanup: "lost" })),
    withReceipt(Object.freeze({ ...receipt, idempotencyKey: "session-host-destroy:mutant" })),
  ]);
}

function resultRelationMutants(record: SessionCommandRecord): readonly SessionCommandRecord[] {
  if (record.resultRef === null || record.resultState === null) {
    return Object.freeze([]);
  }
  return Object.freeze([
    Object.freeze({ ...record, resultRef: null }),
    Object.freeze({ ...record, resultRef: Object.freeze({ ...record.resultRef, id: record.resultRef.id + ".mutant" }) }),
    Object.freeze({ ...record, resultRef: Object.freeze({ ...record.resultRef, revision: record.resultRef.revision + 1 }) }),
    Object.freeze({ ...record, resultState: record.resultState === "active" ? "archived" : "active" }),
    Object.freeze({ ...record, resultChangedFieldsDigest: alternateDigest(record.resultChangedFieldsDigest) }),
    Object.freeze({ ...record, resultState: null }),
  ]) as readonly SessionCommandRecord[];
}

function edgeRelationMutants(
  currentStage: SessionCommandStage,
  next: SessionCommandRecord,
): readonly SessionCommandRecord[] {
  const mutants: SessionCommandRecord[] = [];
  if (next.stage === "proposal-recorded") {
    mutants.push(...proposalRelationMutants(next));
  }
  if (next.stage === "destroy-recorded") {
    mutants.push(...destroyReceiptRelationMutants(next));
  }
  if (currentStage === "proposal-recorded" && next.stage === "session-committed") {
    mutants.push(...resultRelationMutants(next));
  }
  if (currentStage === "prepared" && next.stage === "destroy-dispatched" && next.keyScopeRef !== null) {
    mutants.push(Object.freeze({
      ...next,
      keyScopeRef: Object.freeze({ ...next.keyScopeRef, id: next.keyScopeRef.id + ".mutant" }),
    }));
  }
  return Object.freeze(mutants);
}

async function edgeInvocation(
  harness: ReturnType<typeof makeHarness>,
  family: EdgeScenarioFamily,
  sessionId: string,
  idempotencyKey: string,
): Promise<() => Promise<unknown>> {
  if (family === "create-ephemeral" || family === "create-encrypted") {
    const persistence = family === "create-ephemeral" ? "ephemeral" : "encrypted";
    return () => harness.service.create(createInput(sessionId, persistence, idempotencyKey));
  }
  if (family === "archive") {
    await harness.service.create(createInput(sessionId, "ephemeral", idempotencyKey + "-setup-create"));
    return () => harness.service.setArchiveState(Object.freeze({
      ref: sessionRef(sessionId, 1),
      expectedRevision: 1,
      targetState: "archived" as const,
      idempotencyKey,
    }));
  }
  if (family === "restore") {
    await harness.service.create(createInput(sessionId, "ephemeral", idempotencyKey + "-setup-create"));
    await harness.service.setArchiveState(Object.freeze({
      ref: sessionRef(sessionId, 1),
      expectedRevision: 1,
      targetState: "archived" as const,
      idempotencyKey: idempotencyKey + "-setup-archive",
    }));
    return () => harness.service.setArchiveState(Object.freeze({
      ref: sessionRef(sessionId, 2),
      expectedRevision: 2,
      targetState: "active" as const,
      idempotencyKey,
    }));
  }
  const encrypted = family.startsWith("finish-encrypted");
  await harness.service.create(createInput(
    sessionId,
    encrypted ? "encrypted" : "ephemeral",
    idempotencyKey + "-setup-create",
  ));
  if (family === "begin-purge") {
    return () => harness.service.beginPurge(Object.freeze({
      ref: sessionRef(sessionId, 1),
      expectedRevision: 1,
      idempotencyKey,
    }));
  }
  await harness.service.beginPurge(Object.freeze({
    ref: sessionRef(sessionId, 1),
    expectedRevision: 1,
    idempotencyKey: idempotencyKey + "-setup-begin",
  }));
  const finish = () => harness.service.finishPurge(Object.freeze({
    ref: sessionRef(sessionId, 2),
    expectedRevision: 2,
    idempotencyKey,
  }));
  if (family === "finish-encrypted-recovery") {
    await expectCode(finish(), "PURGE_UNCERTAIN");
  }
  return finish;
}

function literalProposal(
  command: SessionCommandRecord,
  current: SessionStoredEnvelope | null,
): SessionStoredRecord {
  if (command.kind === "create") {
    if (current !== null || command.persistence === null) {
      throw new Error("create literal proposal source relation invalid");
    }
    const owner = fixtureOwner().runtimeIdentity;
    const baseCore = Object.freeze({
      schemaVersion: 1 as const,
      owner: Object.freeze({
        appId: owner.app.appId,
        ownerSubjectId: owner.ownerSubjectId,
      }),
      ownerNamespaceDigest: fixtureOwner().namespaceDigest as `sha256:${string}`,
      ref: sessionRef(command.sessionId, 1),
      state: "active" as const,
      persistence: command.persistence,
      createdAtMs: command.acceptedClock.wallTimeMs,
      updatedAtMs: command.acceptedClock.wallTimeMs,
    });
    const core = command.persistence === "encrypted"
      ? Object.freeze({
        ...baseCore,
        keyScopeRef: command.keyScopeRef,
      })
      : baseCore;
    if (command.persistence === "encrypted" && command.keyScopeRef === null) {
      throw new Error("encrypted create literal proposal missing key");
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      core,
      acceptedClock: command.acceptedClock,
    }) as SessionStoredRecord;
  }
  if (
    current === null ||
    current.ref.id !== command.sessionId ||
    current.ref.revision !== command.requestedRevision
  ) {
    throw new Error("mutation literal proposal source relation invalid");
  }
  const source = current.record.core;
  const state = command.kind === "set-archive-state"
    ? command.targetState
    : command.kind === "begin-purge"
    ? "purging"
    : "purged";
  if (state === null) {
    throw new Error("mutation literal proposal missing target state");
  }
  const { keyScopeRef: _keyScopeRef, ...withoutKey } = source;
  const baseCore = command.kind === "finish-purge" ? withoutKey : source;
  const core = Object.freeze({
    ...baseCore,
    ref: sessionRef(command.sessionId, command.requestedRevision + 1),
    state,
    updatedAtMs: command.acceptedClock.wallTimeMs,
  });
  return Object.freeze({
    schemaVersion: 1 as const,
    core,
    acceptedClock: command.acceptedClock,
  }) as SessionStoredRecord;
}

async function literalNextCommand(
  harness: ReturnType<typeof makeHarness>,
  current: SessionCommandEnvelope,
  nextStage: SessionCommandStage,
): Promise<SessionCommandRecord> {
  const record = current.record;
  if (nextStage === "key-scope-dispatched" || nextStage === "destroy-outcome-unknown" || nextStage === "completed") {
    return Object.freeze({ ...record, stage: nextStage });
  }
  if (nextStage === "key-scope-recorded") {
    const provisionKey = hostKey("provision", record.commandId);
    return Object.freeze({
      ...record,
      stage: nextStage,
      keyScopeRef: Object.freeze({
        kind: "secure-content" as const,
        id: "fixture-key-1",
        revision: 1,
      }),
      keyScopeReceiptDigest: nodeDigest("fixture-provision:" + provisionKey) as `sha256:${string}`,
    });
  }
  if (nextStage === "destroy-dispatched") {
    const session = await harness.repository.getSession(record.sessionId);
    const keyScopeRef = session?.record.core.keyScopeRef;
    if (!session || keyScopeRef === undefined) {
      throw new Error("destroy dispatch literal missing current key");
    }
    return Object.freeze({ ...record, stage: nextStage, keyScopeRef });
  }
  if (nextStage === "destroy-recorded") {
    if (record.keyScopeRef === null) {
      throw new Error("destroy record literal missing durable key");
    }
    return Object.freeze({
      ...record,
      stage: nextStage,
      destroyReceipt: Object.freeze({
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: record.keyScopeRef.id,
          revision: record.keyScopeRef.revision + 1,
        }),
        keyDestroyed: true,
        cleanup: "complete" as const,
        idempotencyKey: hostKey("destroy", record.commandId),
      }),
    });
  }
  if (nextStage === "proposal-recorded") {
    const session = await harness.repository.getSession(record.sessionId);
    return Object.freeze({
      ...record,
      stage: nextStage,
      proposal: literalProposal(record, session),
    });
  }
  if (nextStage === "session-committed") {
    if (record.proposal === null) {
      throw new Error("session commit literal missing durable proposal");
    }
    const resultChangedFieldsDigest = record.kind === "create"
      ? null
      : changedFieldsDigest(
        record.proposal.core.state,
        record.kind === "finish-purge" && record.persistence === "encrypted",
      ) as `sha256:${string}`;
    return Object.freeze({
      ...record,
      stage: nextStage,
      resultRef: record.proposal.core.ref,
      resultState: record.proposal.core.state,
      resultChangedFieldsDigest,
    });
  }
  throw new Error("unsupported literal next stage: " + nextStage);
}

async function driveDirectCommandEdge(scenario: CommandEdgeScenario): Promise<number> {
  const store = makeObservedStore();
  const destroyModes: readonly SecureMode[] = scenario.family === "finish-encrypted-unknown"
    ? ["throw-before"]
    : scenario.family === "finish-encrypted-recovery"
    ? ["throw-before", "normal"]
    : [];
  const harness = makeHarness({ store, secure: makeSecureContent([], destroyModes) });
  const sessionId = "edge-" + scenario.label;
  const idempotencyKey = "edge-command-" + scenario.label;
  const invoke = await edgeInvocation(harness, scenario.family, sessionId, idempotencyKey);
  const commandIdValue = commandId(fixtureOwner().namespaceDigest, idempotencyKey);
  const commitKey = commandStageCommitKey(
    commandIdValue,
    scenario.currentRevision,
    scenario.nextStage,
  );
  store.setThrowBeforeCommitKey(commitKey);
  await expectCode(invoke(), "STORAGE_CORRUPT");
  store.setThrowBeforeCommitKey(null);

  const current = await harness.repository.getCommand(commandIdValue);
  expect(current).not.toBeNull();
  if (!current) {
    throw new Error("edge control missing current command: " + scenario.label);
  }
  expect(current).toMatchObject({
    revision: scenario.currentRevision,
    record: { stage: scenario.currentStage },
  });
  const attempts = store.commits.filter((fact) => fact.idempotencyKey === commitKey);
  expect(attempts).toHaveLength(1);
  const candidateNextEnvelope = commandEnvelopeFromCommit(attempts[0] as CommitFact);
  const next = await literalNextCommand(harness, current, scenario.nextStage);
  expect(candidateNextEnvelope.record).toEqual(next);
  expect(candidateNextEnvelope.revision).toBe(scenario.currentRevision + 1);
  const allowedFacts = allowedEdgeFacts(scenario.currentStage, scenario.nextStage);
  const changed = changedCommandFields(current.record, next);
  expect(changed).toContain("stage");
  expect(changed.every((field) => field === "stage" || allowedFacts.includes(field))).toBe(true);
  for (const field of allowedFacts) {
    if (canonicalJson(current.record[field]) !== canonicalJson(next[field])) {
      expect(changed).toContain(field);
    }
  }

  const nonAllowlisted = COMMAND_RECORD_FIELDS.filter(
    (field) => field !== "stage" && !allowedFacts.includes(field),
  );
  let mutantsDriven = 0;
  for (const field of nonAllowlisted) {
    const before = store.durableCommits.length;
    await expectCode(harness.repository.advanceCommand(Object.freeze({
      current,
      next: mutateCommandField(next, field),
    })), "STORAGE_CORRUPT");
    expect(store.durableCommits).toHaveLength(before);
    mutantsDriven += 1;
  }
  for (const mutant of edgeRelationMutants(scenario.currentStage, next)) {
    const before = store.durableCommits.length;
    await expectCode(harness.repository.advanceCommand(Object.freeze({ current, next: mutant })), "STORAGE_CORRUPT");
    expect(store.durableCommits).toHaveLength(before);
    mutantsDriven += 1;
  }

  const beforeControl = store.durableCommits.length;
  const advanced = await harness.repository.advanceCommand(Object.freeze({ current, next }));
  expect(advanced).toMatchObject({
    revision: scenario.currentRevision + 1,
    record: { stage: scenario.nextStage },
  });
  expect(store.durableCommits).toHaveLength(beforeControl + 1);
  return mutantsDriven;
}

const COMMAND_EDGE_SCENARIOS: readonly CommandEdgeScenario[] = Object.freeze([
  { label: "create-eph-proposal", family: "create-ephemeral", currentStage: "prepared", currentRevision: 1, nextStage: "proposal-recorded" },
  { label: "create-eph-session", family: "create-ephemeral", currentStage: "proposal-recorded", currentRevision: 2, nextStage: "session-committed" },
  { label: "create-eph-completed", family: "create-ephemeral", currentStage: "session-committed", currentRevision: 3, nextStage: "completed" },
  { label: "create-enc-dispatch", family: "create-encrypted", currentStage: "prepared", currentRevision: 1, nextStage: "key-scope-dispatched" },
  { label: "create-enc-record", family: "create-encrypted", currentStage: "key-scope-dispatched", currentRevision: 2, nextStage: "key-scope-recorded" },
  { label: "create-enc-proposal", family: "create-encrypted", currentStage: "key-scope-recorded", currentRevision: 3, nextStage: "proposal-recorded" },
  { label: "create-enc-session", family: "create-encrypted", currentStage: "proposal-recorded", currentRevision: 4, nextStage: "session-committed" },
  { label: "create-enc-completed", family: "create-encrypted", currentStage: "session-committed", currentRevision: 5, nextStage: "completed" },
  { label: "archive-proposal", family: "archive", currentStage: "prepared", currentRevision: 1, nextStage: "proposal-recorded" },
  { label: "archive-session", family: "archive", currentStage: "proposal-recorded", currentRevision: 2, nextStage: "session-committed" },
  { label: "archive-completed", family: "archive", currentStage: "session-committed", currentRevision: 3, nextStage: "completed" },
  { label: "restore-proposal", family: "restore", currentStage: "prepared", currentRevision: 1, nextStage: "proposal-recorded" },
  { label: "restore-session", family: "restore", currentStage: "proposal-recorded", currentRevision: 2, nextStage: "session-committed" },
  { label: "restore-completed", family: "restore", currentStage: "session-committed", currentRevision: 3, nextStage: "completed" },
  { label: "begin-proposal", family: "begin-purge", currentStage: "prepared", currentRevision: 1, nextStage: "proposal-recorded" },
  { label: "begin-session", family: "begin-purge", currentStage: "proposal-recorded", currentRevision: 2, nextStage: "session-committed" },
  { label: "begin-completed", family: "begin-purge", currentStage: "session-committed", currentRevision: 3, nextStage: "completed" },
  { label: "finish-eph-proposal", family: "finish-ephemeral", currentStage: "prepared", currentRevision: 1, nextStage: "proposal-recorded" },
  { label: "finish-eph-session", family: "finish-ephemeral", currentStage: "proposal-recorded", currentRevision: 2, nextStage: "session-committed" },
  { label: "finish-eph-completed", family: "finish-ephemeral", currentStage: "session-committed", currentRevision: 3, nextStage: "completed" },
  { label: "finish-enc-dispatch", family: "finish-encrypted-direct", currentStage: "prepared", currentRevision: 1, nextStage: "destroy-dispatched" },
  { label: "finish-enc-record", family: "finish-encrypted-direct", currentStage: "destroy-dispatched", currentRevision: 2, nextStage: "destroy-recorded" },
  { label: "finish-enc-proposal", family: "finish-encrypted-direct", currentStage: "destroy-recorded", currentRevision: 3, nextStage: "proposal-recorded" },
  { label: "finish-enc-session", family: "finish-encrypted-direct", currentStage: "proposal-recorded", currentRevision: 4, nextStage: "session-committed" },
  { label: "finish-enc-completed", family: "finish-encrypted-direct", currentStage: "session-committed", currentRevision: 5, nextStage: "completed" },
  { label: "finish-enc-unknown", family: "finish-encrypted-unknown", currentStage: "destroy-dispatched", currentRevision: 2, nextStage: "destroy-outcome-unknown" },
  { label: "finish-recovery-record", family: "finish-encrypted-recovery", currentStage: "destroy-outcome-unknown", currentRevision: 3, nextStage: "destroy-recorded" },
  { label: "finish-recovery-proposal", family: "finish-encrypted-recovery", currentStage: "destroy-recorded", currentRevision: 4, nextStage: "proposal-recorded" },
  { label: "finish-recovery-session", family: "finish-encrypted-recovery", currentStage: "proposal-recorded", currentRevision: 5, nextStage: "session-committed" },
  { label: "finish-recovery-completed", family: "finish-encrypted-recovery", currentStage: "session-committed", currentRevision: 6, nextStage: "completed" },
]);

test("CASE-003-codec-bidirectional consumes every independent codec literal", async () => {
  const harness = makeHarness();
  await harness.service.create(createInput("codec-capture", "ephemeral", "codec-capture-key"));
  expect(new Set(harness.store.commits.map((commit) => commit.codecId))).toEqual(new Set([
    "prologue.session.core",
    "prologue.session.command",
    "prologue.session.create-claim",
  ]));
  for (const oracle of fixture.codecOracles) {
    const codec = harness.store.codecFor(oracle.codecId);
    expect(codec).toBeDefined();
    if (!codec) {
      throw new Error("missing production codec " + oracle.codecId);
    }
    const literalBytes = Buffer.from(oracle.canonicalUtf8Hex, "hex");
    expect(codec.codecVersion).toBe(oracle.codecVersion);
    expect(Buffer.from(codec.encode(oracle.value as CanonicalStoreData)).toString("hex"))
      .toBe(oracle.canonicalUtf8Hex);
    expect(nodeDigest(literalBytes)).toBe(oracle.digest);
    const decoded = codec.decode(new Uint8Array(literalBytes));
    expect(decoded).toEqual(oracle.value);
    expectDeepFrozen(decoded);
    expect(() => codec.decode(new Uint8Array(Buffer.from(canonicalJson(oracle.value) + " ", "utf8")))).toThrow();
    expect(() => codec.decode(new Uint8Array(1_048_577))).toThrow();
    consumeCodec(oracle.oracleId);
  }
});

test("CASE-004-atomic-receipt-relations fails closed when an Atomic receipt relation is corrupt", async () => {
  const mutants: readonly ReceiptMutant[] = [
    "missing", "extra", "accessor", "ref-kind", "ref-id", "ref-revision",
    "previous-revision", "revision", "fingerprint", "digest", "lease-zero", "lease-positive",
    "lease-wrong-type", "lease-negative", "lease-accessor",
  ];
  for (const mutant of mutants) {
    const store = makeObservedStore();
    store.setReceiptMutant(mutant);
    const harness = makeHarness({ store });
    await expectCode(
      harness.service.create(createInput("receipt-" + mutant, "ephemeral", "receipt-" + mutant)),
      "STORAGE_CORRUPT",
    );
    expect(harness.secure.provisionCalls).toHaveLength(0);
    expect(harness.secure.destroyCalls).toHaveLength(0);
    expect(harness.clock.calls()).toBe(0);
    expect(store.durableCommits).toHaveLength(1);
  }
  const validStore = makeObservedStore();
  const validHarness = makeHarness({ store: validStore });
  await expect(validHarness.service.create(
    createInput("receipt-lease-absent", "ephemeral", "receipt-lease-absent"),
  )).resolves.toMatchObject({ state: "active" });
});

test("CASE-006-command-edge-deltas retains facts and admits only the listed control delta", async () => {
  const secure = makeSecureContent(["throw-before"]);
  const harness = makeHarness({ secure });
  const idempotencyKey = "edge-retention-create";
  const commandIdValue = commandId(fixtureOwner().namespaceDigest, idempotencyKey);
  await expectCode(
    harness.service.create(createInput("edge-retention", "encrypted", idempotencyKey)),
    "HOST_TRANSPORT_UNAVAILABLE",
  );
  const dispatched = await harness.repository.getCommand(commandIdValue);
  expect(dispatched?.record.stage).toBe("key-scope-dispatched");
  if (!dispatched) {
    throw new Error("missing dispatched command");
  }
  const keyScopeRef = Object.freeze({ kind: "secure-content" as const, id: "edge-key-ref", revision: 1 });
  const keyScopeReceiptDigest = nodeDigest("edge-key-receipt") as `sha256:${string}`;
  const durableBeforeRewrite = harness.store.durableCommits.length;
  await expectCode(harness.repository.advanceCommand(Object.freeze({
    current: dispatched,
    next: Object.freeze({
      ...dispatched.record,
      acceptedClock: fixtureClock("T03-forward"),
      stage: "key-scope-recorded" as const,
      keyScopeRef,
      keyScopeReceiptDigest,
    }),
  })), "STORAGE_CORRUPT");
  expect(harness.store.durableCommits).toHaveLength(durableBeforeRewrite);
  const recorded = await harness.repository.advanceCommand(Object.freeze({
    current: dispatched,
    next: Object.freeze({
      ...dispatched.record,
      stage: "key-scope-recorded" as const,
      keyScopeRef,
      keyScopeReceiptDigest,
    }),
  }));
  expect(recorded.record.stage).toBe("key-scope-recorded");
  const proposal = Object.freeze({
    schemaVersion: 1 as const,
    core: Object.freeze({
      schemaVersion: 1 as const,
      owner: Object.freeze({ appId: "fixture.app", ownerSubjectId: "owner-a" }),
      ownerNamespaceDigest: fixtureOwner().namespaceDigest as `sha256:${string}`,
      ref: sessionRef("edge-retention", 1),
      state: "active" as const,
      persistence: "encrypted" as const,
      createdAtMs: 1000,
      updatedAtMs: 1000,
      keyScopeRef,
    }),
    acceptedClock: fixtureClock("T01-base"),
  });
  const rewrittenKeyScopeRef = Object.freeze({
    kind: "secure-content" as const,
    id: "rewritten-key",
    revision: 1,
  });
  const rewrittenProposal = Object.freeze({
    ...proposal,
    core: Object.freeze({ ...proposal.core, keyScopeRef: rewrittenKeyScopeRef }),
  });
  await expectCode(harness.repository.advanceCommand(Object.freeze({
    current: recorded,
    next: Object.freeze({
      ...recorded.record,
      stage: "proposal-recorded" as const,
      keyScopeRef: rewrittenKeyScopeRef,
      proposal: rewrittenProposal,
    }),
  })), "STORAGE_CORRUPT");
  const proposed = await harness.repository.advanceCommand(Object.freeze({
    current: recorded,
    next: Object.freeze({ ...recorded.record, stage: "proposal-recorded" as const, proposal }),
  }));
  await expectCode(harness.repository.advanceCommand(Object.freeze({
    current: proposed,
    next: Object.freeze({
      ...proposed.record,
      stage: "session-committed" as const,
      resultRef: proposal.core.ref,
      resultState: proposal.core.state,
      resultChangedFieldsDigest: ("sha256:" + "a".repeat(64)) as `sha256:${string}`,
    }),
  })), "STORAGE_CORRUPT");
  const committed = await harness.repository.advanceCommand(Object.freeze({
    current: proposed,
    next: Object.freeze({
      ...proposed.record,
      stage: "session-committed" as const,
      resultRef: proposal.core.ref,
      resultState: proposal.core.state,
      resultChangedFieldsDigest: null,
    }),
  }));
  const completed = await harness.repository.advanceCommand(Object.freeze({
    current: committed,
    next: Object.freeze({ ...committed.record, stage: "completed" as const }),
  }));
  expect(completed.record).toMatchObject({
    stage: "completed",
    keyScopeRef,
    keyScopeReceiptDigest,
    proposal,
    resultRef: proposal.core.ref,
    resultState: "active",
    resultChangedFieldsDigest: null,
  });
  expect(COMMAND_EDGE_SCENARIOS).toHaveLength(30);
  let matrixMutants = 0;
  for (const scenario of COMMAND_EDGE_SCENARIOS) {
    matrixMutants += await driveDirectCommandEdge(scenario);
  }
  expect(matrixMutants).toBe(594);

  const intrinsicStore = makeObservedStore();
  const intrinsicHarness = makeHarness({ store: intrinsicStore });
  const intrinsicOwner = fixtureOwner();
  const intrinsicInput = Object.freeze({
    kind: "create" as const,
    sessionId: "intrinsic-reserve",
    requestedRevision: 0,
    persistence: "ephemeral" as const,
    targetState: null,
  });
  const intrinsicCommandId = commandId(
    intrinsicOwner.namespaceDigest,
    "intrinsic-reserve-create",
  );
  const intrinsicFingerprint = nodeDigest(
    commandPreimage(intrinsicOwner.namespaceDigest, intrinsicInput),
  ) as `sha256:${string}`;
  const preparedCommand: SessionCommandRecord = Object.freeze({
    schemaVersion: 1,
    commandId: intrinsicCommandId,
    commandFingerprint: intrinsicFingerprint,
    ...intrinsicInput,
    acceptedClock: fixtureClock("T01-base"),
    stage: "prepared",
    keyScopeRef: null,
    keyScopeReceiptDigest: null,
    destroyReceipt: null,
    proposal: null,
    resultRef: null,
    resultState: null,
    resultChangedFieldsDigest: null,
  });
  const forgedFingerprint = (intrinsicFingerprint === "sha256:" + "f".repeat(64)
    ? "sha256:" + "e".repeat(64)
    : "sha256:" + "f".repeat(64)) as `sha256:${string}`;
  await expectCode(intrinsicHarness.repository.reserveCommand(Object.freeze({
    ...preparedCommand,
    commandFingerprint: forgedFingerprint,
  })), "STORAGE_CORRUPT");
  expect(intrinsicStore.durableCommits).toHaveLength(0);
  expect(intrinsicHarness.clock.calls()).toBe(0);
  expect(intrinsicHarness.secure.provisionCalls).toHaveLength(0);

  const syntheticStore = makeObservedStore();
  const syntheticHarness = makeHarness({ store: syntheticStore });
  const syntheticProposal = literalProposal(preparedCommand, null);
  const syntheticCommand = Object.freeze({
    ...preparedCommand,
    stage: "proposal-recorded" as const,
    proposal: syntheticProposal,
  });
  const syntheticEnvelope: SessionCommandEnvelope = Object.freeze({
    revision: 2,
    valueDigest: nodeDigest(canonicalJson(syntheticCommand)) as `sha256:${string}`,
    record: syntheticCommand,
  });
  await expectCode(syntheticHarness.repository.commitSession(Object.freeze({
    command: syntheticEnvelope,
    record: syntheticProposal,
    expectedRevision: 0,
  })), "STORAGE_CORRUPT");
  expect(syntheticStore.durableCommits).toHaveLength(0);
  expect(syntheticStore.rawRow("session.core", intrinsicInput.sessionId)).toBeNull();
  expect(syntheticHarness.clock.calls()).toBe(0);
  expect(syntheticHarness.secure.provisionCalls).toHaveLength(0);
});

test("CASE-001-fixture-closure freezes exact row shape and independent literals", () => {
    expect(Object.keys(fixture)).toEqual([
      "schemaVersion",
      "fixtureId",
      "owners",
      "clockReadings",
      "codecOracles",
      "commandOracles",
      "schedules",
      "negativeCases",
    ]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-04-015");
    expect(fixture.owners).toHaveLength(2);
    expect(fixture.clockReadings).toHaveLength(8);
    expect(fixture.codecOracles).toHaveLength(9);
    expect(fixture.commandOracles).toHaveLength(8);
    expect(fixture.schedules).toHaveLength(24);
    expect(fixture.negativeCases).toHaveLength(18);
    expect(fixture.owners.map((owner) => Object.keys(owner))).toEqual([
      ["ownerId", "runtimeIdentity", "namespaceDigest"],
      ["ownerId", "runtimeIdentity", "namespaceDigest"],
    ]);
    expect(fixture.clockReadings.map((clock) => Object.keys(clock))).toEqual(
      Array.from({ length: 8 }, () => ["readingId", "wallTimeMs", "monotonicMs", "clockFingerprint"]),
    );
    expect(fixture.codecOracles.map((oracle) => Object.keys(oracle))).toEqual(
      Array.from({ length: 9 }, () => ["oracleId", "codecId", "codecVersion", "value", "canonicalUtf8Hex", "digest"]),
    );
    expect(fixture.commandOracles.map((oracle) => Object.keys(oracle))).toEqual(
      Array.from({ length: 8 }, () => [
        "oracleId",
        "ownerId",
        "idempotencyKey",
        "input",
        "preimageUtf8Hex",
        "commandId",
        "commandFingerprint",
        "hostIdempotencyKey",
      ]),
    );
    expect(fixture.schedules.map((schedule) => Object.keys(schedule))).toEqual(
      Array.from({ length: 24 }, () => ["caseId", "steps", "expected"]),
    );
    expect(fixture.negativeCases.map((negative) => Object.keys(negative))).toEqual(
      Array.from({ length: 18 }, () => ["caseId", "boundary", "invalidKind", "value", "expectedCode", "zeroEffects"]),
    );
    for (const schedule of fixture.schedules) {
      for (const step of schedule.steps as readonly { readonly [key: string]: unknown }[]) {
        expect(Object.keys(step)).toEqual(["actor", "operation", "input", "faultPoint", "outcome"]);
      }
      expect(Object.keys(schedule.expected)).toEqual([
        "serviceResult",
        "hostCalls",
        "clockCalls",
        "storeCommits",
        "sessionState",
        "sessionRevision",
        "commandStage",
        "stateDigest",
      ]);
    }

    for (const owner of fixture.owners) {
      expect(ownerDigest(owner)).toBe(owner.namespaceDigest);
      expect(owner.runtimeIdentity.namespaceDigest).toBe(owner.namespaceDigest);
    }
    for (const oracle of fixture.codecOracles) {
      const bytes = Buffer.from(canonicalJson(oracle.value), "utf8");
      expect(bytes.toString("hex")).toBe(oracle.canonicalUtf8Hex);
      expect(nodeDigest(bytes)).toBe(oracle.digest);
    }
    for (const oracle of fixture.commandOracles) {
      const owner = fixtureOwner(oracle.ownerId);
      const preimage = commandPreimage(owner.namespaceDigest, oracle.input);
      expect(Buffer.from(preimage, "utf8").toString("hex")).toBe(oracle.preimageUtf8Hex);
      expect(nodeDigest(preimage)).toBe(oracle.commandFingerprint);
      expect(commandId(owner.namespaceDigest, oracle.idempotencyKey)).toBe(oracle.commandId);
      const expectedHostKey = oracle.hostIdempotencyKey === null
        ? null
        : oracle.input.kind === "create"
        ? hostKey("provision", oracle.commandId)
        : hostKey("destroy", oracle.commandId);
      expect(oracle.hostIdempotencyKey).toBe(expectedHostKey);
    }
  });

test("CASE-002-production-surface retains narrow owner-bound exports", async () => {
    const serviceSource = await readFile(SERVICE_SOURCE_URL, "utf8");
    const effectsSource = await readFile(EFFECTS_SOURCE_URL, "utf8");
    const portSource = await readFile(PORT_SOURCE_URL, "utf8");
    const repositorySource = await readFile(REPOSITORY_SOURCE_URL, "utf8");
    const serviceFile = parseTypeScript(SERVICE_SOURCE_URL, serviceSource);
    const effectsFile = parseTypeScript(EFFECTS_SOURCE_URL, effectsSource);
    const portFile = parseTypeScript(PORT_SOURCE_URL, portSource);
    const repositoryFile = parseTypeScript(REPOSITORY_SOURCE_URL, repositorySource);

    expect(exportedDeclarations(serviceFile)).toEqual([
      "interface:SessionCreateInput",
      "interface:SessionArchiveInput",
      "interface:SessionMutationReceipt",
      "interface:SessionBeginPurgeInput",
      "interface:SessionFinishPurgeInput",
      "type:SessionRecoveryInspection",
      "interface:SessionApplicationService",
      "function:createSessionApplicationService",
    ]);
    expect(exportedDeclarations(effectsFile)).toEqual([
      "interface:SessionEffectsPort",
    ]);
    expect(exportedDeclarations(portFile)).toEqual([
      "type:SessionCommandKind",
      "type:SessionCommandStage",
      "interface:SessionStoredRecord",
      "interface:SessionCommandRecord",
      "interface:SessionCreateClaim",
      "interface:SessionStoredEnvelope",
      "interface:SessionCommandEnvelope",
      "interface:SessionRepository",
    ]);
    expect(exportedDeclarations(repositoryFile)).toEqual([
      "function:canonicalizeSessionStoredRecordV1",
      "function:createAtomicSessionRepository",
    ]);

    const serviceDependencies = dependencyEdges(serviceFile);
    expect(serviceDependencies).toEqual([
      { kind: "import", specifier: "../../../kernel/clock.js", typeOnly: false },
      { kind: "import", specifier: "../../../kernel/identity.js", typeOnly: false },
      { kind: "import", specifier: "../../../kernel/sha256.js", typeOnly: false },
      { kind: "import", specifier: "../../../kernel/runtime-error.js", typeOnly: false },
      { kind: "import", specifier: "../domain/session-lifecycle.js", typeOnly: false },
      { kind: "import", specifier: "../../../kernel/identity.js", typeOnly: true },
      { kind: "import", specifier: "../domain/session-lifecycle.js", typeOnly: true },
      { kind: "export", specifier: "../domain/session-lifecycle.js", typeOnly: true },
      { kind: "import", specifier: "../ports/session-effects.js", typeOnly: true },
      { kind: "import", specifier: "../ports/session-repository.js", typeOnly: true },
    ]);

    const moduleExportStatements: Array<ts.ExportDeclaration | ts.ExportAssignment> = [];
    const collectModuleExportStatements = (node: ts.Node): void => {
      if (ts.isExportDeclaration(node) || ts.isExportAssignment(node)) {
        moduleExportStatements.push(node);
      }
      ts.forEachChild(node, collectModuleExportStatements);
    };
    ts.forEachChild(serviceFile, collectModuleExportStatements);
    expect(moduleExportStatements).toHaveLength(1);
    const domainSessionExport = moduleExportStatements[0];
    if (domainSessionExport === undefined || !ts.isExportDeclaration(domainSessionExport)) {
      throw new Error("sole module export must be the SessionSnapshot re-export");
    }
    expect(literalSpecifier(domainSessionExport.moduleSpecifier)).toBe("../domain/session-lifecycle.js");
    expect(domainSessionExport.isTypeOnly).toBe(true);
    if (
      domainSessionExport.exportClause === undefined ||
      !ts.isNamedExports(domainSessionExport.exportClause)
    ) {
      throw new Error("SessionSnapshot re-export must use named exports");
    }
    expect(domainSessionExport.exportClause.elements).toHaveLength(1);
    const sessionSnapshotExport = domainSessionExport.exportClause.elements[0];
    if (sessionSnapshotExport === undefined) {
      throw new Error("missing SessionSnapshot named export binding");
    }
    expect(ts.isIdentifier(sessionSnapshotExport.name)).toBe(true);
    expect(sessionSnapshotExport.name.text).toBe("SessionSnapshot");
    expect(sessionSnapshotExport.propertyName).toBeUndefined();

    expect(applicationDependenciesAllowed(serviceFile, SERVICE_SOURCE_URL)).toBe(true);
    expect(dependencyEdges(effectsFile)).toEqual([
      { kind: "import", specifier: "../../../kernel/identity.js", typeOnly: true },
    ]);

    const effectsDeclaration = interfaceDeclaration(effectsFile, "SessionEffectsPort");
    expect(effectsDeclaration).toBeDefined();
    expect(methodNames(effectsDeclaration!)).toEqual([
      "sampleClock",
      "provisionSessionKeyScope",
      "destroySessionKeyScope",
    ]);

    const factoryDeclaration = serviceFile.statements.find(
      (statement): statement is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(statement) &&
        statement.name?.text === "createSessionApplicationService",
    );
    expect(factoryDeclaration).toBeDefined();
    expect(readonlyTypeLiteralKeys(factoryDeclaration!.parameters[0]?.type)).toEqual([
      "runtimeIdentity",
      "repository",
      "effects",
    ]);
    expect(factoryClosedKeys(factoryDeclaration!)).toEqual([
      "runtimeIdentity",
      "repository",
      "effects",
    ]);

    const forbiddenIdentifiers = new Set([
      "Date",
      "Math",
      "Record",
      "authorizeUse",
      "console",
      "crypto",
      "fail",
      "getRandomValues",
      "invoke",
      "keyBytes",
      "plaintext",
      "randomUUID",
      "setInterval",
      "setTimeout",
      "write",
    ]);
    for (const sourceFile of [serviceFile, effectsFile, portFile, repositoryFile]) {
      const identifiers = declaredIdentifierNames(sourceFile);
      expect([...forbiddenIdentifiers].filter((identifier) => identifiers.has(identifier))).toEqual([]);
    }

    const nonliteralUrl = new URL("./nonliteral-dependency.ts", SERVICE_SOURCE_URL);
    const nonliteralFile = parseTypeScript(nonliteralUrl, "import(dependencyName);");
    expect(dependencyEdges(nonliteralFile)).toEqual([
      { kind: "dynamic-import", specifier: null, typeOnly: false },
    ]);
    expect(applicationDependenciesAllowed(nonliteralFile, nonliteralUrl)).toBe(false);

    const typeOnlyHostUrl = new URL("./type-only-host-edge.ts", SERVICE_SOURCE_URL);
    const typeOnlyHostFile = parseTypeScript(
      typeOnlyHostUrl,
      'import type { ClockPort } from "../../../host/contract.js";',
    );
    expect(dependencyEdges(typeOnlyHostFile)).toEqual([
      { kind: "import", specifier: "../../../host/contract.js", typeOnly: true },
    ]);
    expect(applicationDependenciesAllowed(typeOnlyHostFile, typeOnlyHostUrl)).toBe(false);
  });

test("CASE-007-ephemeral-lifecycle-exact-get drives S01/S06-S10/S20", async () => {
    const harness = makeHarness();
    const created = await harness.service.create(createInput("session-e", "ephemeral", "idem-create-e"));
    expect(created).toMatchObject({
      ref: { kind: "session", id: "session-e", revision: 1 },
      state: "active",
      persistence: "ephemeral",
      createdAtMs: 1000,
      updatedAtMs: 1000,
    });
    expect(Object.isFrozen(created)).toBe(true);
    expectDeepFrozen(created);
    expect(harness.clock.calls()).toBe(1);
    expect(harness.secure.provisionCalls).toHaveLength(0);
    const readsBeforeExact = harness.store.commits.length;
    expect(await harness.service.get(created.ref)).toEqual(created);
    expect(harness.store.commits).toHaveLength(readsBeforeExact);
    const commitsAfterCreate = harness.store.commits.length;
    const replayedCreate = await harness.service.create(createInput("session-e", "ephemeral", "idem-create-e"));
    expect(replayedCreate).toEqual(created);
    expect(harness.clock.calls()).toBe(1);
    expect(harness.store.commits).toHaveLength(commitsAfterCreate);
    await expectCode(
      harness.service.create(createInput("session-e", "encrypted", "idem-create-e")),
      "IDEMPOTENCY_CONFLICT",
    );

    const archived = await harness.service.setArchiveState(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      targetState: "archived" as const,
      idempotencyKey: "idem-archive",
    }));
    expect(archived).toMatchObject({
      ref: { kind: "session", id: "session-e", revision: 2 },
      state: "archived",
      commandFingerprint: fixture.commandOracles[2]?.commandFingerprint,
      idempotencyReplay: false,
    });
    expect(archived.changedFieldsDigest).toBe(changedFieldsDigest("archived", false));
    expectDeepFrozen(archived);
    const stale = await expectCode(harness.service.get(created.ref), "REVISION_CONFLICT");
    expect(stale).toMatchObject({ currentRevision: 2 });
    expectSafeSessionError(stale, ["code", "retry", "recovery", "currentRevision"]);
    const archivedSnapshot = await harness.service.get(archived.ref);
    expect(archivedSnapshot).toMatchObject({ ref: archived.ref, state: "archived" });
    const invalidSameTarget = await expectCode(harness.service.setArchiveState(Object.freeze({
      ref: archived.ref,
      expectedRevision: 2,
      targetState: "archived" as const,
      idempotencyKey: "same-target",
    })), "INVALID_TRANSITION");
    expect(invalidSameTarget).toMatchObject({ retry: "never", recovery: "refresh_ref" });
    expectSafeSessionError(invalidSameTarget, ["code", "retry", "recovery"]);

    const restored = await harness.service.setArchiveState(Object.freeze({
      ref: archived.ref,
      expectedRevision: 2,
      targetState: "active" as const,
      idempotencyKey: "idem-restore",
    }));
    expect(restored).toMatchObject({ ref: { revision: 3 }, state: "active", idempotencyReplay: false });
    const purging = await harness.service.beginPurge(Object.freeze({
      ref: restored.ref,
      expectedRevision: 3,
      idempotencyKey: "idem-begin",
    }));
    expect(purging).toMatchObject({ ref: { revision: 4 }, state: "purging" });
    const purged = await harness.service.finishPurge(Object.freeze({
      ref: purging.ref,
      expectedRevision: 4,
      idempotencyKey: "idem-finish-e",
    }));
    expect(purged).toMatchObject({ ref: { revision: 5 }, state: "purged", idempotencyReplay: false });
    expect(purged.changedFieldsDigest).toBe(changedFieldsDigest("purged", false));
    expect(harness.secure.destroyCalls).toHaveLength(0);
    const replayedPurge = await harness.service.finishPurge(Object.freeze({
      ref: purging.ref,
      expectedRevision: 4,
      idempotencyKey: "idem-finish-e",
    }));
    expect(replayedPurge).toEqual({ ...purged, idempotencyReplay: true });
    await expectCode(harness.service.get(created.ref), "SESSION_NOT_FOUND");
    expect(await harness.service.inspectRecovery(Object.freeze({ idempotencyKey: "idem-finish-e" }))).toEqual({
      status: "completed",
      ref: sessionRef("session-e", 5),
      state: "purged",
    });
    expect(harness.clock.receiverWasCaptured()).toBe(true);
    expect(harness.secure.receiverWasCaptured()).toBe(true);
    expect(harness.store.receiverWasCaptured()).toBe(true);
    for (const caseId of [
      "S01-create-ephemeral",
      "S06-archive",
      "S07-restore",
      "S08-same-target-invalid",
      "S09-begin-purge",
      "S10-finish-ephemeral",
      "S20-get-exact-ref",
    ]) {
      consumeSchedule(caseId);
    }
  });

test("CASE-008-encrypted-lifecycle-proof drives S02/S11", async () => {
    const harness = makeHarness();
    const created = await harness.service.create(createInput("session-k", "encrypted", "idem-create-k"));
    expect(created).toMatchObject({
      ref: { kind: "session", id: "session-k", revision: 1 },
      state: "active",
      persistence: "encrypted",
      keyScopeRef: { kind: "secure-content", id: "fixture-key-1", revision: 1 },
    });
    expect(harness.secure.provisionCalls).toEqual([
      expect.objectContaining({
        owner: { appId: "fixture.app", ownerSubjectId: "owner-a" },
        aad: "prologue-session-key-scope-v1:" + fixtureOwner().namespaceDigest + ":session-k",
        purpose: "session",
        idempotencyKey: fixture.commandOracles[1]?.hostIdempotencyKey,
      }),
    ]);
    const purging = await harness.service.beginPurge(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      idempotencyKey: "encrypted-begin",
    }));
    const purged = await harness.service.finishPurge(Object.freeze({
      ref: purging.ref,
      expectedRevision: 2,
      idempotencyKey: "idem-finish-k",
    }));
    expect(purged).toMatchObject({
      ref: { kind: "session", id: "session-k", revision: 3 },
      state: "purged",
      commandFingerprint: nodeDigest(commandPreimage(fixtureOwner().namespaceDigest, {
        kind: "finish-purge",
        persistence: null,
        requestedRevision: 2,
        sessionId: "session-k",
        targetState: null,
      })),
    });
    expect(purged.changedFieldsDigest).toBe(changedFieldsDigest("purged", true));
    expectDeepFrozen(purged);
    expect(harness.secure.destroyCalls).toEqual([
      expect.objectContaining({
        ref: { kind: "secure-content", id: "fixture-key-1", revision: 1 },
        expectedRevision: 1,
        idempotencyKey: fixture.commandOracles[6]?.hostIdempotencyKey,
      }),
    ]);
    const command = await harness.repository.getCommand(fixture.commandOracles[6]?.commandId as string);
    expect(command?.record.destroyReceipt).toMatchObject({
      ref: { kind: "secure-content", id: "fixture-key-1", revision: 2 },
      keyDestroyed: true,
      cleanup: "complete",
      idempotencyKey: fixture.commandOracles[6]?.hostIdempotencyKey,
    });
    expect(command?.record.proposal?.core).not.toHaveProperty("keyScopeRef");
    await expectCode(harness.service.get(created.ref), "SESSION_NOT_FOUND");
    consumeSchedule("S02-create-encrypted");
    consumeSchedule("S11-finish-encrypted");
  });

test("CASE-009-fifo-and-cross-cas drives cross-instance winner behavior", async () => {
    const store = makeObservedStore();
    const secure = makeSecureContent();
    const first = makeHarness({ store, secure });
    const second = makeHarness({ store, secure });
    const raced = await Promise.allSettled([
      first.service.create(createInput("claim-race", "ephemeral", "claim-first")),
      second.service.create(createInput("claim-race", "ephemeral", "claim-second")),
    ]);
    expect(raced.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const loser = raced.find((result) => result.status === "rejected");
    expect(loser?.status).toBe("rejected");
    if (loser?.status === "rejected") {
      expect(loser.reason).toMatchObject({ code: "REVISION_CONFLICT" });
      expect(JSON.stringify(loser.reason)).not.toContain("owner-a");
      expect(JSON.stringify(loser.reason)).not.toContain("claim-second");
    }
    expect(secure.provisionCalls).toHaveLength(0);

    const created = await first.service.create(createInput("cas-race", "ephemeral", "cas-create"));
    const other = makeHarness({ store, secure });
    const mutations = await Promise.allSettled([
      first.service.setArchiveState(Object.freeze({
        ref: created.ref,
        expectedRevision: 1,
        targetState: "archived" as const,
        idempotencyKey: "cas-archive-a",
      })),
      other.service.setArchiveState(Object.freeze({
        ref: created.ref,
        expectedRevision: 1,
        targetState: "archived" as const,
        idempotencyKey: "cas-archive-b",
      })),
    ]);
    expect(mutations.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(mutations.filter((result) => result.status === "rejected")).toHaveLength(1);
    const current = await first.repository.getSession("cas-race");
    expect(current?.ref).toEqual(sessionRef("cas-race", 2));
    expect(current?.record.core.state).toBe("archived");

    const fifoStore = makeObservedStore();
    const fifo = makeHarness({ store: fifoStore });
    const fifoCreated = await fifo.service.create(createInput("fifo", "ephemeral", "fifo-create"));
    const gate = fifoStore.gateCommit("session.command");
    const firstArrival = fifo.service.setArchiveState(Object.freeze({
      ref: fifoCreated.ref,
      expectedRevision: 1,
      targetState: "archived" as const,
      idempotencyKey: "fifo-archive",
    }));
    await gate.arrived;
    const secondArrival = fifo.service.beginPurge(Object.freeze({
      ref: sessionRef("fifo", 2),
      expectedRevision: 2,
      idempotencyKey: "fifo-begin",
    }));
    expect(fifo.clock.calls()).toBe(2);
    gate.release();
    const [fifoArchived, fifoPurging] = await Promise.all([firstArrival, secondArrival]);
    expect(fifoArchived).toMatchObject({ ref: sessionRef("fifo", 2), state: "archived" });
    expect(fifoPurging).toMatchObject({ ref: sessionRef("fifo", 3), state: "purging" });
    consumeSchedule("S05-create-claim-race");
    consumeSchedule("S21-same-instance-fifo");
    consumeSchedule("S22-cross-instance-cas");
  });

test("CASE-010-clock-once-continuity drives S23 clock fences", async () => {
    for (const unsafeClock of [
      ["T01-base", "T04-wall-rollback"],
      ["T01-base", "T05-monotonic-rollback"],
      ["T01-base", "T06-fingerprint-drift"],
    ]) {
      const harness = makeHarness({ clockReadingIds: unsafeClock });
      const created = await harness.service.create(createInput("clock-" + unsafeClock[1], "ephemeral", "clock-create-" + unsafeClock[1]));
      const before = harness.store.commits.length;
      await expectCode(harness.service.setArchiveState(Object.freeze({
        ref: created.ref,
        expectedRevision: 1,
        targetState: "archived" as const,
        idempotencyKey: "clock-archive-" + unsafeClock[1],
      })), "CLOCK_UNSAFE");
      expect(harness.store.commits).toHaveLength(before);
      expect(harness.clock.calls()).toBe(2);
    }
    consumeSchedule("S23-clock-unsafe");
  });

test("CASE-011-provision-fences-restart drives S12/S13 replay fences", async () => {
    const beforeSecure = makeSecureContent(["throw-before"]);
    const beforeHarness = makeHarness({ secure: beforeSecure });
    const beforeInput = createInput("provision-before", "encrypted", "provision-before-key");
    await expectCode(beforeHarness.service.create(beforeInput), "HOST_TRANSPORT_UNAVAILABLE");
    const beforeCommand = await beforeHarness.repository.getCommand(commandId(
      fixtureOwner().namespaceDigest,
      beforeInput.idempotencyKey,
    ));
    expect(beforeCommand?.record.stage).toBe("key-scope-dispatched");
    expect(await beforeHarness.service.inspectRecovery(Object.freeze({ idempotencyKey: beforeInput.idempotencyKey }))).toEqual({
      status: "resumable",
      commandKind: "create",
      nextStep: "provision-key-scope",
    });
    expect((await beforeHarness.service.create(beforeInput)).ref).toEqual(sessionRef("provision-before", 1));
    expect(beforeSecure.provisionCalls).toHaveLength(2);
    expect(beforeSecure.provisionCalls[0]?.idempotencyKey).toBe(beforeSecure.provisionCalls[1]?.idempotencyKey);
    expect(beforeHarness.clock.calls()).toBe(1);

    const provisionSecure = makeSecureContent(["throw-after"]);
    const provisionHarness = makeHarness({ secure: provisionSecure });
    await expectCode(
      provisionHarness.service.create(createInput("provision-loss", "encrypted", "provision-loss-key")),
      "HOST_TRANSPORT_UNAVAILABLE",
    );
    expect(await provisionHarness.service.inspectRecovery(Object.freeze({ idempotencyKey: "provision-loss-key" }))).toEqual({
      status: "resumable",
      commandKind: "create",
      nextStep: "provision-key-scope",
    });
    const recovered = await provisionHarness.service.create(createInput("provision-loss", "encrypted", "provision-loss-key"));
    expect(recovered.ref).toEqual(sessionRef("provision-loss", 1));
    expect(provisionSecure.provisionCalls).toHaveLength(2);
    expect(provisionSecure.provisionCalls[0]?.idempotencyKey).toBe(provisionSecure.provisionCalls[1]?.idempotencyKey);
    expect(provisionHarness.clock.calls()).toBe(1);

    const store = makeObservedStore();
    store.setLossAfterCommitKind("session.core");
    const atomicHarness = makeHarness({ store });
    await expectCode(
      atomicHarness.service.create(createInput("atomic-loss", "ephemeral", "atomic-loss-key")),
      "STORAGE_CORRUPT",
    );
    expect(await atomicHarness.service.inspectRecovery(Object.freeze({ idempotencyKey: "atomic-loss-key" }))).toEqual({
      status: "resumable",
      commandKind: "create",
      nextStep: "commit-session",
    });
    const recoveredAtomic = await atomicHarness.service.create(createInput("atomic-loss", "ephemeral", "atomic-loss-key"));
    expect(recoveredAtomic.ref).toEqual(sessionRef("atomic-loss", 1));
    expect(atomicHarness.clock.calls()).toBe(1);
    consumeSchedule("S12-provision-throw-before");
    consumeSchedule("S13-provision-response-loss");
  });

test("CASE-012-store-response-loss drives S16-S19 durable recovery", async () => {
    const claimStore = makeObservedStore();
    claimStore.setLossAfterCommitKind("session.create-claim");
    const claimFirst = makeHarness({ store: claimStore });
    const claimInput = createInput("claim-reserve-loss", "ephemeral", "claim-reserve-loss-key");
    await expectCode(claimFirst.service.create(claimInput), "STORAGE_CORRUPT");
    expect(claimStore.rawRow("session.create-claim", "claim-reserve-loss")).toMatchObject({
      revision: 1,
      value: { status: "reserved" },
    });
    expect(claimStore.rawRow("session.command", commandId(fixtureOwner().namespaceDigest, claimInput.idempotencyKey)))
      .toBeNull();
    const claimRestarted = makeHarness({ store: claimStore });
    expect((await claimRestarted.service.create(claimInput)).ref).toEqual(sessionRef("claim-reserve-loss", 1));
    expect(claimFirst.clock.calls()).toBe(0);
    expect(claimRestarted.clock.calls()).toBe(1);

    const commandStore = makeObservedStore();
    commandStore.setLossAfterCommitKind("session.command");
    const first = makeHarness({ store: commandStore });
    await expectCode(
      first.service.create(createInput("command-loss", "ephemeral", "command-loss-key")),
      "STORAGE_CORRUPT",
    );
    expect(await first.service.inspectRecovery(Object.freeze({ idempotencyKey: "command-loss-key" }))).toEqual({
      status: "resumable",
      commandKind: "create",
      nextStep: "commit-session",
    });
    const restarted = makeHarness({ store: commandStore });
    const recovered = await restarted.service.create(createInput("command-loss", "ephemeral", "command-loss-key"));
    expect(recovered.ref).toEqual(sessionRef("command-loss", 1));
    expect(first.clock.calls()).toBe(1);
    expect(restarted.clock.calls()).toBe(0);

    const malformedSecure = makeSecureContent(["malformed"]);
    const malformedStore = makeObservedStore();
    const malformedFirst = makeHarness({ store: malformedStore, secure: malformedSecure });
    await expectCode(
      malformedFirst.service.create(createInput("malformed-provision", "encrypted", "malformed-provision-key")),
      "HOST_RESPONSE_INVALID",
    );
    const malformedRestarted = makeHarness({ store: malformedStore, secure: malformedSecure });
    expect(await malformedRestarted.service.inspectRecovery(Object.freeze({
      idempotencyKey: "malformed-provision-key",
    }))).toEqual({
      status: "resumable",
      commandKind: "create",
      nextStep: "provision-key-scope",
    });
    const afterMalformed = await malformedRestarted.service.create(
      createInput("malformed-provision", "encrypted", "malformed-provision-key"),
    );
    expect(afterMalformed.ref).toEqual(sessionRef("malformed-provision", 1));
    expect(malformedFirst.clock.calls()).toBe(1);
    expect(malformedRestarted.clock.calls()).toBe(0);

    const corruptedReceiptStore = makeObservedStore();
    corruptedReceiptStore.setCorruptCommitKind("session.command");
    const receiptHarness = makeHarness({ store: corruptedReceiptStore });
    await expectCode(
      receiptHarness.service.create(createInput("receipt-corrupt", "ephemeral", "receipt-corrupt-key")),
      "STORAGE_CORRUPT",
    );
    const receiptRestarted = makeHarness({ store: corruptedReceiptStore });
    const receiptRecovered = await receiptRestarted.service.create(
      createInput("receipt-corrupt", "ephemeral", "receipt-corrupt-key"),
    );
    expect(receiptRecovered.ref).toEqual(sessionRef("receipt-corrupt", 1));

    const sessionStore = makeObservedStore();
    sessionStore.setLossAfterCommitKind("session.core");
    const sessionFirst = makeHarness({ store: sessionStore });
    const sessionInput = createInput("session-response-loss", "ephemeral", "session-response-loss-key");
    const sessionCommand = commandId(fixtureOwner().namespaceDigest, sessionInput.idempotencyKey);
    await expectCode(sessionFirst.service.create(sessionInput), "STORAGE_CORRUPT");
    expect(sessionStore.rawRow("session.core", sessionInput.sessionId)).toMatchObject({ revision: 1 });
    expect(sessionStore.rawRow("session.create-claim", sessionInput.sessionId)).toMatchObject({
      revision: 1,
      value: { status: "reserved", commandId: sessionCommand },
    });
    expect(sessionStore.rawRow("session.command", sessionCommand)).toMatchObject({
      revision: 2,
      value: { stage: "proposal-recorded" },
    });
    const sessionCommitAttemptsBefore = sessionStore.commits.filter((fact) => fact.kind === "session.core");
    expect(sessionCommitAttemptsBefore).toHaveLength(1);
    const sessionRestarted = makeHarness({ store: sessionStore });
    expect((await sessionRestarted.service.create(sessionInput)).ref).toEqual(sessionRef(sessionInput.sessionId, 1));
    const sessionCommitAttemptsAfter = sessionStore.commits.filter((fact) => fact.kind === "session.core");
    expect(sessionCommitAttemptsAfter).toHaveLength(2);
    expect(sessionCommitAttemptsAfter[1]).toMatchObject({
      idempotencyKey: sessionCommitAttemptsAfter[0]?.idempotencyKey,
      inputFingerprint: sessionCommitAttemptsAfter[0]?.inputFingerprint,
      canonicalHex: sessionCommitAttemptsAfter[0]?.canonicalHex,
    });
    expect(sessionStore.durableRevisionCount()).toBe(7);
    expect(sessionFirst.clock.calls()).toBe(1);
    expect(sessionRestarted.clock.calls()).toBe(0);
    expect(sessionFirst.secure.provisionCalls).toHaveLength(0);
    expect(sessionRestarted.secure.provisionCalls).toHaveLength(0);

    const claimCommitStore = makeObservedStore();
    const claimCommitFirst = makeHarness({ store: claimCommitStore });
    const claimCommitInput = createInput("claim-commit-response-loss", "ephemeral", "claim-commit-response-loss-key");
    const claimCommitCommand = commandId(fixtureOwner().namespaceDigest, claimCommitInput.idempotencyKey);
    const claimCommitKey = "session-store:" + claimCommitCommand + ":claim:committed";
    claimCommitStore.setLossAfterCommitKey(claimCommitKey);
    await expectCode(claimCommitFirst.service.create(claimCommitInput), "STORAGE_CORRUPT");
    expect(claimCommitStore.rawRow("session.create-claim", claimCommitInput.sessionId)).toMatchObject({
      revision: 2,
      value: { status: "committed", commandId: claimCommitCommand },
    });
    expect(claimCommitStore.rawRow("session.command", claimCommitCommand)).toMatchObject({
      revision: 3,
      value: { stage: "session-committed" },
    });
    expect(claimCommitStore.commits.filter((fact) => fact.idempotencyKey === claimCommitKey)).toHaveLength(1);
    const claimCommitRestarted = makeHarness({ store: claimCommitStore });
    expect((await claimCommitRestarted.service.create(claimCommitInput)).ref).toEqual(
      sessionRef(claimCommitInput.sessionId, 1),
    );
    expect(claimCommitStore.commits.filter((fact) => fact.idempotencyKey === claimCommitKey)).toHaveLength(1);
    expect(claimCommitStore.rawRow("session.command", claimCommitCommand)).toMatchObject({
      revision: 4,
      value: { stage: "completed" },
    });
    expect(claimCommitFirst.clock.calls()).toBe(1);
    expect(claimCommitRestarted.clock.calls()).toBe(0);
    expect(claimCommitFirst.secure.provisionCalls).toHaveLength(0);
    expect(claimCommitRestarted.secure.provisionCalls).toHaveLength(0);
    consumeSchedule("S16-claim-reserve-response-loss");
    consumeSchedule("S17-command-reserve-response-loss");
    consumeSchedule("S18-session-commit-response-loss");
    consumeSchedule("S19-claim-commit-response-loss");
  });

test("CASE-013-destroy-unknown-restart drives S14/S15 reconciliation", async () => {
    const secure = makeSecureContent([], ["throw-before", "normal"]);
    const harness = makeHarness({ secure });
    const started = await createThenPurgeEncrypted(harness, "destroy-unknown", "destroy-unknown");
    const finishInput = Object.freeze({
      ref: started.begun.ref,
      expectedRevision: started.begun.ref.revision,
      idempotencyKey: "destroy-unknown-finish",
    });
    const uncertain = await expectCode(harness.service.finishPurge(finishInput), "PURGE_UNCERTAIN");
    expect(uncertain).toMatchObject({
      retry: "after_reconcile",
      recovery: "reconcile",
      sessionRef: started.begun.ref,
    });
    expectSafeSessionError(uncertain, ["code", "retry", "recovery", "sessionRef"]);
    const clockBeforeInspection = harness.clock.calls();
    const hostBeforeInspection = secure.destroyCalls.length;
    const commitsBeforeInspection = harness.store.commits.length;
    expect(await harness.service.inspectRecovery(Object.freeze({ idempotencyKey: "destroy-unknown-finish" }))).toEqual({
      status: "reconciliation-required",
      commandKind: "finish-purge",
      reason: "destroy-outcome-unknown",
    });
    expect(harness.clock.calls()).toBe(clockBeforeInspection);
    expect(secure.destroyCalls).toHaveLength(hostBeforeInspection);
    expect(harness.store.commits).toHaveLength(commitsBeforeInspection);
    const stillPurging = await harness.repository.getSession("destroy-unknown");
    expect(stillPurging?.record.core.state).toBe("purging");
    const completed = await harness.service.finishPurge(finishInput);
    expect(completed).toMatchObject({ state: "purged", idempotencyReplay: false });
    expect(secure.destroyCalls).toHaveLength(2);
    expect(secure.destroyCalls[0]?.idempotencyKey).toBe(secure.destroyCalls[1]?.idempotencyKey);
    expect(harness.clock.calls()).toBe(3);

    const lossStore = makeObservedStore();
    const lossSecure = makeSecureContent([], ["throw-after"]);
    const lossFirst = makeHarness({ store: lossStore, secure: lossSecure });
    const lossStarted = await createThenPurgeEncrypted(lossFirst, "destroy-response-loss", "destroy-response-loss");
    const lossInput = Object.freeze({
      ref: lossStarted.begun.ref,
      expectedRevision: lossStarted.begun.ref.revision,
      idempotencyKey: "destroy-response-loss-finish",
    });
    await expectCode(lossFirst.service.finishPurge(lossInput), "PURGE_UNCERTAIN");
    const lossRestarted = makeHarness({ store: lossStore, secure: lossSecure });
    expect(await lossRestarted.service.inspectRecovery(Object.freeze({
      idempotencyKey: lossInput.idempotencyKey,
    }))).toEqual({
      status: "reconciliation-required",
      commandKind: "finish-purge",
      reason: "destroy-outcome-unknown",
    });
    const lossCompleted = await lossRestarted.service.finishPurge(lossInput);
    expect(lossCompleted).toMatchObject({ state: "purged", idempotencyReplay: false });
    expect(lossSecure.destroyCalls).toHaveLength(2);
    expect(lossSecure.destroyCalls[0]?.idempotencyKey).toBe(lossSecure.destroyCalls[1]?.idempotencyKey);
    expect(lossFirst.clock.calls()).toBe(3);
    expect(lossRestarted.clock.calls()).toBe(0);
    consumeSchedule("S14-destroy-throw-before");
    consumeSchedule("S15-destroy-response-loss");
  });

test("CASE-005-durable-create-claim retains raw reserve and second-phase crash facts", async () => {
    const store = makeObservedStore();
    store.setLossAfterCommitKind("session.core");
    const first = makeHarness({ store });
    const input = createInput("claim-loss", "ephemeral", "claim-loss-key");
    const command = commandId(fixtureOwner().namespaceDigest, input.idempotencyKey);
    await expectCode(first.service.create(input), "STORAGE_CORRUPT");
    const reserved = store.rawRow("session.create-claim", "claim-loss");
    expect(reserved).toMatchObject({ revision: 1, value: { status: "reserved", commandId: command } });
    expect(reserved?.canonicalHex).toBe(Buffer.from(canonicalJson(reserved?.value), "utf8").toString("hex"));
    expect(store.rawRow("session.core", "claim-loss")).toMatchObject({ revision: 1 });
    expect(await first.repository.getCreateClaim("claim-loss")).toMatchObject({
      status: "reserved",
      commandId: command,
    });
    const restarted = makeHarness({ store });
    const completed = await restarted.service.create(input);
    expect(completed.ref).toEqual(sessionRef("claim-loss", 1));
    const committed = store.rawRow("session.create-claim", "claim-loss");
    expect(committed).toMatchObject({ revision: 2, value: { status: "committed", commandId: command } });
    expect(committed?.canonicalHex).toBe(Buffer.from(canonicalJson(committed?.value), "utf8").toString("hex"));
    expect(committed?.canonicalHex).not.toBe(reserved?.canonicalHex);
    const reservation = store.durableCommits.filter((fact) =>
      fact.idempotencyKey === "session-store:" + command + ":claim",
    );
    expect(reservation).toHaveLength(1);
    expect(reservation[0]).toMatchObject({
      kind: "session.create-claim",
      id: "claim-loss",
      expectedRevision: 0,
    });
    const secondPhase = store.durableCommits.filter((fact) =>
      fact.idempotencyKey === "session-store:" + command + ":claim:committed",
    );
    expect(secondPhase).toHaveLength(1);
    expect(secondPhase[0]).toMatchObject({
      kind: "session.create-claim",
      id: "claim-loss",
      expectedRevision: 1,
    });
    expect(secondPhase[0]?.inputFingerprint).not.toBe(reservation[0]?.inputFingerprint);
    expect(secondPhase[0]?.canonicalHex).not.toBe(reservation[0]?.canonicalHex);
    const beforeReplay = store.durableCommits.length;
    const replayed = await restarted.service.create(input);
    expect(replayed).toEqual(completed);
    expect(store.durableCommits).toHaveLength(beforeReplay);
    expect(first.clock.calls()).toBe(1);
    expect(restarted.clock.calls()).toBe(0);

    const claimCommitStore = makeObservedStore();
    const claimCommitFirst = makeHarness({ store: claimCommitStore });
    const claimCommitInput = createInput("claim-commit-loss", "ephemeral", "claim-commit-loss-key");
    const claimCommitCommand = commandId(fixtureOwner().namespaceDigest, claimCommitInput.idempotencyKey);
    const secondPhaseKey = "session-store:" + claimCommitCommand + ":claim:committed";
    claimCommitStore.setLossAfterCommitKey(secondPhaseKey);
    await expectCode(claimCommitFirst.service.create(claimCommitInput), "STORAGE_CORRUPT");
    expect(claimCommitStore.rawRow("session.create-claim", "claim-commit-loss")).toMatchObject({
      revision: 2,
      value: { status: "committed", commandId: claimCommitCommand },
    });
    expect(claimCommitStore.durableCommits.filter((fact) => fact.idempotencyKey === secondPhaseKey)).toHaveLength(1);
    const claimCommitRestarted = makeHarness({ store: claimCommitStore });
    const claimCommitResult = await claimCommitRestarted.service.create(claimCommitInput);
    expect(claimCommitResult.ref).toEqual(sessionRef("claim-commit-loss", 1));
    expect(claimCommitStore.durableCommits.filter((fact) => fact.idempotencyKey === secondPhaseKey)).toHaveLength(1);
    expect(claimCommitFirst.clock.calls()).toBe(1);
    expect(claimCommitRestarted.clock.calls()).toBe(0);
  });

test("CASE-016-idempotency-priority-redaction preserves safe replay priority", async () => {
    const harness = makeHarness();
    await expectCode(harness.service.get(sessionRef("never-created", 1)), "SESSION_NOT_FOUND");
    const created = await harness.service.create(createInput("priority", "ephemeral", "priority-create"));
    const commitsBeforeInvalid = harness.store.commits.length;
    const clocksBeforeInvalid = harness.clock.calls();
    await expectCode(harness.service.setArchiveState(Object.freeze({
      ref: created.ref,
      expectedRevision: 2,
      targetState: "archived" as const,
      idempotencyKey: "priority-invalid",
    })), "SESSION_INVALID");
    expect(harness.store.commits).toHaveLength(commitsBeforeInvalid);
    expect(harness.clock.calls()).toBe(clocksBeforeInvalid);
    const archived = await harness.service.setArchiveState(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      targetState: "archived" as const,
      idempotencyKey: "priority-archive",
    }));
    const stale = await expectCode(harness.service.beginPurge(Object.freeze({
      ref: created.ref,
      expectedRevision: 1,
      idempotencyKey: "priority-stale",
    })), "REVISION_CONFLICT");
    expect(stale).toMatchObject({ currentRevision: 2, retry: "never", recovery: "refresh_ref" });
    expectSafeSessionError(stale, ["code", "retry", "recovery", "currentRevision"]);
    await expectCode(harness.service.setArchiveState(Object.freeze({
      ref: archived.ref,
      expectedRevision: 2,
      targetState: "active" as const,
      idempotencyKey: "priority-archive",
    })), "IDEMPOTENCY_CONFLICT");

    const canonicalStore = makeObservedStore();
    const canonicalStoreError = createRuntimeHostError("STORAGE_UNAVAILABLE");
    canonicalStore.setGetError(canonicalStoreError);
    const canonicalStoreHarness = makeHarness({ store: canonicalStore });
    const canonicalStoreResult = await captureScheduleCall(
      canonicalStoreHarness.service.get(sessionRef("canonical-store-error", 1)),
    );
    expect(canonicalStoreResult).toMatchObject({ status: "rejected", code: "STORAGE_UNAVAILABLE" });
    expect(canonicalStoreResult.reason).toBe(canonicalStoreError);
    expectCanonicalRuntimeError(canonicalStoreResult.reason, "STORAGE_UNAVAILABLE");
    expect(scheduleMetrics(canonicalStoreHarness)).toEqual({
      hostCalls: 0,
      clockCalls: 0,
      durableRevisions: 0,
    });

    const canonicalSecure = makeSecureContent();
    const canonicalHostError = createRuntimeHostError("SECURE_CONTENT_UNAVAILABLE");
    canonicalSecure.setProvisionError(canonicalHostError);
    const canonicalHostHarness = makeHarness({ secure: canonicalSecure });
    const canonicalHostResult = await captureScheduleCall(canonicalHostHarness.service.create(
      createInput("canonical-host-error", "encrypted", "canonical-host-error-create"),
    ));
    expect(canonicalHostResult).toMatchObject({ status: "rejected", code: "SECURE_CONTENT_UNAVAILABLE" });
    expect(canonicalHostResult.reason).toBe(canonicalHostError);
    expectCanonicalRuntimeError(canonicalHostResult.reason, "SECURE_CONTENT_UNAVAILABLE");
    expect(canonicalSecure.provisionCalls).toHaveLength(1);

    for (const variant of noncanonicalRuntimeErrorFactories()) {
      const forgedStore = makeObservedStore();
      forgedStore.setGetError(variant.make());
      const forgedStoreHarness = makeHarness({ store: forgedStore });
      const beforeStore = scheduleMetrics(forgedStoreHarness);
      const storeResult = await captureScheduleCall(
        forgedStoreHarness.service.get(sessionRef("forged-store-" + variant.label, 1)),
      );
      expect(storeResult).toMatchObject({ status: "rejected", code: "STORAGE_CORRUPT" });
      expectCanonicalRuntimeError(storeResult.reason, "STORAGE_CORRUPT");
      expect(deltaMetrics(forgedStoreHarness, beforeStore)).toEqual({
        hostCalls: 0,
        clockCalls: 0,
        storeCommits: 0,
      });
      const safeStoreSurface = String((storeResult.reason as Error).message) + JSON.stringify(storeResult.reason);
      if (variant.secret !== null) {
        expect(safeStoreSurface).not.toContain(variant.secret);
      }

      const forgedSecure = makeSecureContent();
      forgedSecure.setProvisionError(variant.make());
      const forgedHostHarness = makeHarness({ secure: forgedSecure });
      const hostKeySuffix = "forged-host-" + variant.label;
      const hostResult = await captureScheduleCall(forgedHostHarness.service.create(
        createInput(hostKeySuffix, "encrypted", hostKeySuffix + "-create"),
      ));
      expect(hostResult).toMatchObject({ status: "rejected", code: "HOST_TRANSPORT_UNAVAILABLE" });
      expectCanonicalRuntimeError(hostResult.reason, "HOST_TRANSPORT_UNAVAILABLE");
      expect(forgedSecure.provisionCalls).toHaveLength(1);
      expect(rawCommandStage(forgedHostHarness.store, "owner-a", hostKeySuffix + "-create")).toBe(
        "key-scope-dispatched",
      );
      const safeHostSurface = String((hostResult.reason as Error).message) + JSON.stringify(hostResult.reason);
      if (variant.secret !== null) {
        expect(safeHostSurface).not.toContain(variant.secret);
      }
    }
    consumeSchedule("S03-create-same-replay");
    consumeSchedule("S04-create-changed-conflict");
  });

test("CASE-014-host-receipt-deny-matrix rejects invalid destroy truth", async () => {
    for (const mode of ["wrong-kind", "wrong-id", "wrong-revision", "wrong-idempotency", "false", "malformed"] as const) {
      const harness = makeHarness({ secure: makeSecureContent([], [mode]) });
      const started = await createThenPurgeEncrypted(harness, "bad-" + mode, "bad-" + mode);
      await expectCode(harness.service.finishPurge(Object.freeze({
        ref: started.begun.ref,
        expectedRevision: started.begun.ref.revision,
        idempotencyKey: "bad-finish-" + mode,
      })), "PURGE_UNCERTAIN");
      const stored = await harness.repository.getSession("bad-" + mode);
      expect(stored?.record.core.state).toBe("purging");
      const inspection = await harness.service.inspectRecovery(Object.freeze({ idempotencyKey: "bad-finish-" + mode }));
      expect(inspection).toEqual({
        status: "reconciliation-required",
        commandKind: "finish-purge",
        reason: "destroy-outcome-unknown",
      });
    }
  });

test("CASE-015-owner-corruption-isolation drives S24 isolation", async () => {
    const schedule = assertScheduleLiteral("S24-corruption-owner-host-matrix");
    const observed = await runCorruptionSchedule(schedule);
    const { stateDigest, ...expected } = schedule.expected;
    expect(observed).toEqual(expected);
    expect(nodeDigest(canonicalJson(expected))).toBe(stateDigest);
    consumeSchedule(schedule.caseId);
  });

test("CASE-017-negative-zero-effects drives N01-N18", async () => {
    const harness = makeHarness();
    const created = await harness.service.create(createInput("negative-ref", "ephemeral", "negative-ref-create"));
    for (const negative of fixture.negativeCases.filter((row) => row.caseId !== "N18-invalid-factory-port")) {
      const value = fixtureNegativeValue(negative, created.ref);
      const before = negativeEffects(harness);
      const mutationBoundary = negative.boundary === "ref" ||
        negative.invalidKind === "negative-zero" ||
        negative.invalidKind === "nonfinite-revision" ||
        negative.invalidKind === "invalid-target";
      const result = await captureScheduleCall(
        mutationBoundary
          ? harness.service.setArchiveState(value as never)
          : harness.service.create(value as never),
      );
      expect(result.status).toBe("rejected");
      if (result.status !== "rejected") {
        throw new Error("fixture negative unexpectedly succeeded: " + negative.caseId);
      }
      expect(result.code).toBe(negative.expectedCode);
      const after = negativeEffects(harness);
      consumeNegative(negative, Object.freeze({ code: result.code as string, before, after }));
    }

    const factoryNegative = fixture.negativeCases.find((row) => row.caseId === "N18-invalid-factory-port");
    if (!factoryNegative) {
      throw new Error("missing N18 factory fixture row");
    }
    const validEffects = makeSessionEffects(harness.clock, harness.secure);
    const accessorAtomic = { ...harness.store.port };
    Object.defineProperty(accessorAtomic, "get", {
      enumerable: true,
      get: () => harness.store.port.get,
    });
    const accessorRepository = { ...harness.repository };
    Object.defineProperty(accessorRepository, "getSession", {
      enumerable: true,
      get: () => harness.repository.getSession,
    });
    const accessorClock = { ...validEffects };
    Object.defineProperty(accessorClock, "sampleClock", {
      enumerable: true,
      get: () => validEffects.sampleClock,
    });
    const accessorProvision = { ...validEffects };
    Object.defineProperty(accessorProvision, "provisionSessionKeyScope", {
      enumerable: true,
      get: () => validEffects.provisionSessionKeyScope,
    });
    const accessorDestroy = { ...validEffects };
    Object.defineProperty(accessorDestroy, "destroySessionKeyScope", {
      enumerable: true,
      get: () => validEffects.destroySessionKeyScope,
    });
    const proxyTrap = Object.freeze({
      getPrototypeOf(): never {
        throw new Error("factory-proxy-shape");
      },
    });
    const invalidAtomicVariants: readonly unknown[] = [
      Object.freeze({}),
      Object.freeze(accessorAtomic),
      new Proxy(harness.store.port, proxyTrap),
    ];
    const invalidRepositoryVariants: readonly unknown[] = [
      Object.freeze({}),
      Object.freeze(accessorRepository),
      new Proxy(harness.repository, proxyTrap),
    ];
    const invalidEffectsVariants: readonly unknown[] = [
      Object.freeze({
        provisionSessionKeyScope: validEffects.provisionSessionKeyScope,
        destroySessionKeyScope: validEffects.destroySessionKeyScope,
      }),
      Object.freeze(accessorClock),
      Object.freeze({
        sampleClock: validEffects.sampleClock,
        destroySessionKeyScope: validEffects.destroySessionKeyScope,
      }),
      Object.freeze(accessorProvision),
      Object.freeze({
        sampleClock: validEffects.sampleClock,
        provisionSessionKeyScope: validEffects.provisionSessionKeyScope,
      }),
      Object.freeze(accessorDestroy),
      new Proxy(validEffects, proxyTrap),
    ];
    const factoryCodes: string[] = [];
    const factoryBaseline = negativeEffects(harness);
    for (const atomicStore of invalidAtomicVariants) {
      const before = negativeEffects(harness);
      factoryCodes.push(captureFactoryErrorCode(() => createAtomicSessionRepository({
        runtimeIdentity: harness.runtimeIdentity,
        atomicStore: atomicStore as never,
      })));
      expect(negativeEffects(harness)).toEqual(before);
    }
    for (const repository of invalidRepositoryVariants) {
      const before = negativeEffects(harness);
      factoryCodes.push(captureFactoryErrorCode(() => createSessionApplicationService({
        runtimeIdentity: harness.runtimeIdentity,
        repository: repository as never,
        effects: validEffects,
      })));
      expect(negativeEffects(harness)).toEqual(before);
    }
    for (const effects of invalidEffectsVariants) {
      const before = negativeEffects(harness);
      factoryCodes.push(captureFactoryErrorCode(() => createSessionApplicationService({
        runtimeIdentity: harness.runtimeIdentity,
        repository: harness.repository,
        effects: effects as never,
      })));
      expect(negativeEffects(harness)).toEqual(before);
    }
    expect(new Set(factoryCodes)).toEqual(new Set([factoryNegative.expectedCode]));
    consumeNegative(factoryNegative, Object.freeze({
      code: factoryCodes[0] as string,
      before: factoryBaseline,
      after: negativeEffects(harness),
    }));
  });

test("CASE-018-factory-and-independent-strength validates factories and fixture independence", async () => {
    const runtimeIdentity = fixtureOwner().runtimeIdentity;
    expectFactoryCode(() => createAtomicSessionRepository({
      runtimeIdentity,
      atomicStore: Object.freeze({}) as never,
    }));
    const accessorAtomic = {} as { get?: unknown; list?: unknown; commit?: unknown };
    Object.defineProperties(accessorAtomic, {
      get: { enumerable: true, get: () => () => undefined },
      list: { enumerable: true, value: () => undefined },
      commit: { enumerable: true, value: () => undefined },
    });
    expectFactoryCode(() => createAtomicSessionRepository({
      runtimeIdentity,
      atomicStore: accessorAtomic as never,
    }));
    expectFactoryCode(() => createSessionApplicationService(Object.freeze({
      runtimeIdentity,
      repository: Object.freeze({}) as never,
      clock: Object.freeze({ now: () => fixtureClock("T01-base") }) as never,
      secureContent: Object.freeze({}) as never,
    }) as never));
    const factoryStore = makeObservedStore();
    const factoryRepository = createAtomicSessionRepository({
      runtimeIdentity,
      atomicStore: factoryStore.port,
    });
    expectFactoryCode(() => createSessionApplicationService({
      runtimeIdentity,
      repository: factoryRepository,
      effects: Object.freeze({
        sampleClock: () => fixtureClock("T01-base"),
        provisionSessionKeyScope: async () => Object.freeze({}),
      }) as never,
    }));
    for (const schedule of fixture.schedules) {
      consumeObservedSchedule(schedule.caseId, await runFixtureSchedule(schedule));
    }
    for (const oracle of fixture.commandOracles) {
      await driveCommandOracle(oracle);
    }

    const testSource = await readFile(TEST_SOURCE_URL, "utf8");
    const topLevelNames = Array.from(testSource.matchAll(/^test\("([^"]+)"/gm), (match) => match[1]);
    expect(topLevelNames).toHaveLength(18);
    expect([...topLevelNames].sort()).toEqual([
      "CASE-001-fixture-closure freezes exact row shape and independent literals",
      "CASE-002-production-surface retains narrow owner-bound exports",
      "CASE-003-codec-bidirectional consumes every independent codec literal",
      "CASE-004-atomic-receipt-relations fails closed when an Atomic receipt relation is corrupt",
      "CASE-005-durable-create-claim retains raw reserve and second-phase crash facts",
      "CASE-006-command-edge-deltas retains facts and admits only the listed control delta",
      "CASE-007-ephemeral-lifecycle-exact-get drives S01/S06-S10/S20",
      "CASE-008-encrypted-lifecycle-proof drives S02/S11",
      "CASE-009-fifo-and-cross-cas drives cross-instance winner behavior",
      "CASE-010-clock-once-continuity drives S23 clock fences",
      "CASE-011-provision-fences-restart drives S12/S13 replay fences",
      "CASE-012-store-response-loss drives S16-S19 durable recovery",
      "CASE-013-destroy-unknown-restart drives S14/S15 reconciliation",
      "CASE-014-host-receipt-deny-matrix rejects invalid destroy truth",
      "CASE-015-owner-corruption-isolation drives S24 isolation",
      "CASE-016-idempotency-priority-redaction preserves safe replay priority",
      "CASE-017-negative-zero-effects drives N01-N18",
      "CASE-018-factory-and-independent-strength validates factories and fixture independence",
    ]);
    expect(fixture.schedules.map((row) => scheduleConsumption.get(row.caseId))).toEqual(
      Array.from({ length: 24 }, () => 1),
    );
    expect(fixture.codecOracles.map((row) => codecConsumption.get(row.oracleId))).toEqual(
      Array.from({ length: 9 }, () => 1),
    );
    expect(fixture.commandOracles.map((row) => commandConsumption.get(row.oracleId))).toEqual(
      Array.from({ length: 8 }, () => 1),
    );
    expect(fixture.negativeCases.map((row) => negativeConsumption.get(row.caseId))).toEqual(
      Array.from({ length: 18 }, () => 1),
    );
  });
