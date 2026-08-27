import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { ExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import type { ExactRef } from "../../src/kernel/identity.js";
import type {
  PromptBuilderAttachmentLifecycleV1,
} from "../../src/function/core/application/prompt-builder-attachments.js";
import type {
  PromptBuilderAttachmentReceiptV1,
  PromptBuilderDescriptorV1,
  PromptBuilderV1,
} from "../../src/function/core/domain/prompt-builder.js";
import type {
  PromptBuilderCallableV1,
  PromptBuilderRegistryPortV1,
} from "../../src/function/core/ports/prompt-builder-registry.js";

type DomainModule = typeof import("../../src/function/core/domain/prompt-builder.js");
type PortModule = typeof import("../../src/function/adapters/prompt-builder-admin-registry.js");
type ApplicationModule = typeof import("../../src/function/core/application/prompt-builder-attachments.js");
type RegistryModule = typeof import("../../src/admin/core/application/attachment-registry.js");

type DescriptorRow = Readonly<{
  descriptorId: "base" | "version-drift" | "fingerprint-drift" | "revision-drift";
  functionRef: Readonly<{ kind: "product-function"; id: "prompt.fixture"; revision: 7 | 8 }>;
  kind: "prompt_builder_v1";
  key: "prompt.main";
  version: "1" | "2";
  fingerprint: `sha256:${string}`;
  expectedBindingFingerprint: `sha256:${string}`;
}>;

type AttachCase = Readonly<{
  caseId: "same-callback" | "different-callback" | "version-drift" | "fingerprint-drift";
  firstDescriptorId: DescriptorRow["descriptorId"];
  retryDescriptorId: DescriptorRow["descriptorId"];
  firstCallbackLabel: "builder-a" | "builder-b";
  retryCallbackLabel: "builder-a" | "builder-b";
  expected: "SUCCESS" | "PROMPT_BUILDER_DUPLICATE" | "PROMPT_BUILDER_FINGERPRINT_MISMATCH";
  expectedReceiptDigest?: `sha256:${string}`;
}>;

type UseDetachCase = Readonly<{
  caseId: "two-resolves" | "resolve-then-detach" | "detach-then-resolve" | "aba" | "revision-isolation";
  initialDescriptorId: DescriptorRow["descriptorId"];
  resolveDescriptorId: DescriptorRow["descriptorId"];
  order: "two-resolves" | "resolve-then-detach" | "detach-then-resolve" | "detach-reattach-old-detach" | "revision-isolation";
  expectedResolve: readonly ("SUCCESS" | "PROMPT_BUILDER_MISSING")[];
  expectedDetach: readonly ("SUCCESS" | "PROMPT_BUILDER_FINGERPRINT_MISMATCH")[];
  expectedLeaseDigests: readonly `sha256:${string}`[];
  expectedNewReceiptDigest?: `sha256:${string}`;
}>;

type RestartCase = Readonly<{
  caseId: "restart-missing" | "restart-reattach";
  reattach: boolean;
  expected: "SUCCESS" | "PROMPT_BUILDER_MISSING";
  expectedReceiptDigest?: `sha256:${string}`;
  expectedLeaseDigest?: `sha256:${string}`;
}>;

type InvalidCase = Readonly<{
  caseId: string;
  method: "attach" | "detach";
  target: string;
  variant: string;
  expectedIssuePath: string;
  expectedCode: "FUNCTION_INVALID";
  expectedGenericCalls: 0;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-013";
  descriptors: readonly DescriptorRow[];
  attachCases: readonly AttachCase[];
  useDetachCases: readonly UseDetachCase[];
  restartCases: readonly RestartCase[];
  invalidCases: readonly InvalidCase[];
}>;

type BuilderProbeOperation =
  | "get"
  | "ownKeys"
  | "getOwnPropertyDescriptor"
  | "getPrototypeOf"
  | "preventExtensions"
  | "apply";

type BuilderProbeCounts = Readonly<Record<BuilderProbeOperation, number>>;

type BuilderProbe = Readonly<{
  builder: PromptBuilderV1<never>;
  snapshot(): BuilderProbeCounts;
}>;

const lifecycleErrorPolicies = Object.freeze({
  FUNCTION_INVALID: Object.freeze({
    retry: "never",
    recovery: "fix_input",
    keys: Object.freeze(["code", "issueRefs", "recovery", "retry"]),
    hasRef: false,
  }),
  PROMPT_BUILDER_MISSING: Object.freeze({
    retry: "after_reattach",
    recovery: "reattach",
    keys: Object.freeze(["code", "functionRef", "recovery", "retry"]),
    hasRef: true,
  }),
  PROMPT_BUILDER_FINGERPRINT_MISMATCH: Object.freeze({
    retry: "after_reattach",
    recovery: "reattach",
    keys: Object.freeze(["code", "functionRef", "recovery", "retry"]),
    hasRef: true,
  }),
  PROMPT_BUILDER_DUPLICATE: Object.freeze({
    retry: "never",
    recovery: "reattach",
    keys: Object.freeze(["code", "functionRef", "recovery", "retry"]),
    hasRef: true,
  }),
  CONTRACT_MISMATCH: Object.freeze({
    retry: "never",
    recovery: "contract_review",
    keys: Object.freeze(["code", "functionRef", "recovery", "retry"]),
    hasRef: true,
  }),
} as const);

type LifecycleErrorCode = keyof typeof lifecycleErrorPolicies;

let candidateDomain: DomainModule;
let candidatePort: PortModule;
let candidateApplication: ApplicationModule;
let candidateRegistry: RegistryModule;
let fixture: Fixture;

const one = `sha256:${"1".repeat(64)}` as const;
const two = `sha256:${"2".repeat(64)}` as const;
const fixturePath = new URL("../fixtures/item-05/prompt-builder-attachment-v1.json", import.meta.url);

function assertCondition(condition: unknown, label: string): asserts condition {
  if (!condition) {
    throw new Error(`fixture:${label}`);
  }
}

function asObject(value: unknown, label: string): Readonly<{ readonly [key: string]: unknown }> {
  assertCondition(typeof value === "object" && value !== null && !Array.isArray(value), label);
  return value as Readonly<{ readonly [key: string]: unknown }>;
}

function assertClosedKeys(
  value: unknown,
  expectedKeys: readonly string[],
  label: string,
): Readonly<{ readonly [key: string]: unknown }> {
  const object = asObject(value, label);
  const actual = Object.keys(object).sort();
  const expected = [...expectedKeys].sort();
  assertCondition(JSON.stringify(actual) === JSON.stringify(expected), `${label}:keys`);
  return object;
}

function asArray(value: unknown, label: string): readonly unknown[] {
  assertCondition(Array.isArray(value), label);
  return value;
}

function asString(value: unknown, label: string): string {
  assertCondition(typeof value === "string", label);
  return value;
}

function asBoolean(value: unknown, label: string): boolean {
  assertCondition(typeof value === "boolean", label);
  return value;
}

function asDigest(value: unknown, label: string): `sha256:${string}` {
  const digest = asString(value, label);
  assertCondition(/^sha256:[a-f0-9]{64}$/.test(digest), `${label}:digest`);
  return digest as `sha256:${string}`;
}

function orderedIds(rows: readonly unknown[], field: string, label: string): string[] {
  return rows.map((row, index) => asString(asObject(row, `${label}/${index}`)[field], `${label}/${index}/${field}`));
}

function utf8(value: string): Buffer {
  return Buffer.from(value, "utf8");
}

function frame(value: Buffer): Buffer {
  const header = Buffer.alloc(4);
  header.writeUInt32BE(value.byteLength);
  return Buffer.concat([header, value]);
}

function sha256(parts: readonly Buffer[]): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(Buffer.concat(parts)).digest("hex")}`;
}

function canonicalExactRefBytes(ref: DescriptorRow["functionRef"]): Buffer {
  return utf8(
    "prologue-exact-ref-v1\0" +
      JSON.stringify({ kind: ref.kind, id: ref.id, revision: ref.revision }),
  );
}

function oracleBindingFingerprint(row: DescriptorRow): `sha256:${string}` {
  return sha256([
    utf8("prologue-product-function-prompt-builder-binding-v1\0"),
    frame(utf8("prompt_builder_v1")),
    frame(utf8(row.key)),
    frame(utf8(row.version)),
    frame(utf8(row.fingerprint)),
  ]);
}

function oracleGenericDescriptorBytes(row: DescriptorRow): Buffer {
  return Buffer.concat([
    utf8("prologue-admin-attachment-descriptor-v1\0"),
    frame(canonicalExactRefBytes(row.functionRef)),
    frame(utf8(row.key)),
    frame(utf8(row.version)),
    frame(utf8(row.expectedBindingFingerprint)),
  ]);
}

function oracleReceiptDigest(
  runtimeInstanceId: string,
  generation: bigint,
  row: DescriptorRow,
): `sha256:${string}` {
  return sha256([
    utf8("prologue-admin-attachment-receipt-v1\0"),
    frame(utf8(runtimeInstanceId)),
    frame(utf8(generation.toString(10))),
    frame(oracleGenericDescriptorBytes(row)),
  ]);
}

function oracleLeaseDigest(
  runtimeInstanceId: string,
  receiptDigest: `sha256:${string}`,
  sequence: bigint,
  row: DescriptorRow,
): `sha256:${string}` {
  return sha256([
    utf8("prologue-admin-attachment-use-lease-v1\0"),
    frame(utf8(runtimeInstanceId)),
    frame(utf8(receiptDigest)),
    frame(utf8(sequence.toString(10))),
    frame(oracleGenericDescriptorBytes(row)),
  ]);
}

function preflightFixture(raw: unknown): Fixture {
  const root = assertClosedKeys(raw, [
    "schemaVersion",
    "fixtureId",
    "descriptors",
    "attachCases",
    "useDetachCases",
    "restartCases",
    "invalidCases",
  ], "root");
  assertCondition(root.schemaVersion === 1, "schemaVersion");
  assertCondition(root.fixtureId === "FX-ITEM-05-013", "fixtureId");
  const descriptors = asArray(root.descriptors, "descriptors");
  const attachCases = asArray(root.attachCases, "attachCases");
  const useDetachCases = asArray(root.useDetachCases, "useDetachCases");
  const restartCases = asArray(root.restartCases, "restartCases");
  const invalidCases = asArray(root.invalidCases, "invalidCases");
  assertCondition(descriptors.length === 4, "descriptors:length");
  assertCondition(attachCases.length === 4, "attach:length");
  assertCondition(useDetachCases.length === 5, "use:length");
  assertCondition(restartCases.length === 2, "restart:length");
  assertCondition(invalidCases.length === 12, "invalid:length");
  assertCondition(
    JSON.stringify(orderedIds(descriptors, "descriptorId", "descriptors")) ===
      JSON.stringify(["base", "version-drift", "fingerprint-drift", "revision-drift"]),
    "descriptors:order",
  );
  assertCondition(
    JSON.stringify(orderedIds(attachCases, "caseId", "attach")) ===
      JSON.stringify(["same-callback", "different-callback", "version-drift", "fingerprint-drift"]),
    "attach:order",
  );
  assertCondition(
    JSON.stringify(orderedIds(useDetachCases, "caseId", "use")) ===
      JSON.stringify(["two-resolves", "resolve-then-detach", "detach-then-resolve", "aba", "revision-isolation"]),
    "use:order",
  );
  assertCondition(
    JSON.stringify(orderedIds(restartCases, "caseId", "restart")) ===
      JSON.stringify(["restart-missing", "restart-reattach"]),
    "restart:order",
  );
  assertCondition(
    JSON.stringify(orderedIds(invalidCases, "caseId", "invalid")) ===
      JSON.stringify([
        "wrapper-missing",
        "wrapper-extra",
        "wrapper-accessor",
        "wrapper-inherited",
        "wrapper-proxy-throw",
        "ref-invalid",
        "kind-invalid",
        "key-invalid",
        "version-invalid",
        "fingerprint-invalid",
        "callback-non-callable",
        "receipt-digest-invalid",
      ]),
    "invalid:order",
  );

  const checkedRows = descriptors.map((rawRow, index) => {
    const row = assertClosedKeys(rawRow, [
      "descriptorId",
      "functionRef",
      "kind",
      "key",
      "version",
      "fingerprint",
      "expectedBindingFingerprint",
    ], `descriptor/${index}`);
    const functionRef = assertClosedKeys(row.functionRef, ["kind", "id", "revision"], `descriptor/${index}/ref`);
    assertCondition(functionRef.kind === "product-function", `descriptor/${index}/kind`);
    assertCondition(functionRef.id === "prompt.fixture", `descriptor/${index}/id`);
    assertCondition(functionRef.revision === 7 || functionRef.revision === 8, `descriptor/${index}/revision`);
    assertCondition(row.kind === "prompt_builder_v1", `descriptor/${index}/descriptor-kind`);
    assertCondition(row.key === "prompt.main", `descriptor/${index}/key`);
    assertCondition(row.version === "1" || row.version === "2", `descriptor/${index}/version`);
    asDigest(row.fingerprint, `descriptor/${index}/fingerprint`);
    asDigest(row.expectedBindingFingerprint, `descriptor/${index}/binding`);
    return rawRow as DescriptorRow;
  });
  const descriptorsById = new Map(checkedRows.map((row) => [row.descriptorId, row]));
  const base = descriptorsById.get("base");
  const versionDrift = descriptorsById.get("version-drift");
  const fingerprintDrift = descriptorsById.get("fingerprint-drift");
  const revisionDrift = descriptorsById.get("revision-drift");
  assertCondition(base !== undefined && versionDrift !== undefined && fingerprintDrift !== undefined && revisionDrift !== undefined, "descriptor:ids");
  assertCondition(base.version === "1" && base.fingerprint === one && base.functionRef.revision === 7, "base:values");
  assertCondition(versionDrift.version === "2" && versionDrift.fingerprint === one && versionDrift.functionRef.revision === 7, "version:drift");
  assertCondition(fingerprintDrift.version === "1" && fingerprintDrift.fingerprint === two && fingerprintDrift.functionRef.revision === 7, "fingerprint:drift");
  assertCondition(revisionDrift.version === "1" && revisionDrift.fingerprint === one && revisionDrift.functionRef.revision === 8, "revision:drift");
  for (const row of checkedRows) {
    assertCondition(row.expectedBindingFingerprint === oracleBindingFingerprint(row), `binding:${row.descriptorId}`);
  }

  const attachSame = assertClosedKeys(attachCases[0], [
    "caseId", "firstDescriptorId", "retryDescriptorId", "firstCallbackLabel", "retryCallbackLabel", "expected", "expectedReceiptDigest",
  ], "attach/same");
  assertCondition(
    attachSame.expectedReceiptDigest === oracleReceiptDigest("runtime-fixture-a", 1n, base),
    "attach/same-receipt",
  );
  for (let index = 1; index < attachCases.length; index += 1) {
    assertClosedKeys(attachCases[index], [
      "caseId", "firstDescriptorId", "retryDescriptorId", "firstCallbackLabel", "retryCallbackLabel", "expected",
    ], `attach/${index}`);
  }

  const useTwo = assertClosedKeys(useDetachCases[0], [
    "caseId", "initialDescriptorId", "resolveDescriptorId", "order", "expectedResolve", "expectedDetach", "expectedLeaseDigests",
  ], "use/two");
  const twoLeases = asArray(useTwo.expectedLeaseDigests, "use/two-leases");
  const baseReceipt = oracleReceiptDigest("runtime-fixture-a", 1n, base);
  assertCondition(twoLeases[0] === oracleLeaseDigest("runtime-fixture-a", baseReceipt, 1n, base), "use/two-first");
  assertCondition(twoLeases[1] === oracleLeaseDigest("runtime-fixture-a", baseReceipt, 2n, base), "use/two-second");
  const useResolveDetach = assertClosedKeys(useDetachCases[1], [
    "caseId", "initialDescriptorId", "resolveDescriptorId", "order", "expectedResolve", "expectedDetach", "expectedLeaseDigests",
  ], "use/resolve-detach");
  assertCondition(asArray(useResolveDetach.expectedLeaseDigests, "use/resolve-detach-leases")[0] === oracleLeaseDigest("runtime-fixture-a", baseReceipt, 1n, base), "use/resolve-detach-first");
  assertClosedKeys(useDetachCases[2], [
    "caseId", "initialDescriptorId", "resolveDescriptorId", "order", "expectedResolve", "expectedDetach", "expectedLeaseDigests",
  ], "use/detach-resolve");
  const useAba = assertClosedKeys(useDetachCases[3], [
    "caseId", "initialDescriptorId", "resolveDescriptorId", "order", "expectedResolve", "expectedDetach", "expectedNewReceiptDigest", "expectedLeaseDigests",
  ], "use/aba");
  const abaReceipt = oracleReceiptDigest("runtime-fixture-a", 2n, base);
  assertCondition(useAba.expectedNewReceiptDigest === abaReceipt, "use/aba-receipt");
  assertCondition(asArray(useAba.expectedLeaseDigests, "use/aba-leases")[0] === oracleLeaseDigest("runtime-fixture-a", abaReceipt, 1n, base), "use/aba-lease");
  assertClosedKeys(useDetachCases[4], [
    "caseId", "initialDescriptorId", "resolveDescriptorId", "order", "expectedResolve", "expectedDetach", "expectedLeaseDigests",
  ], "use/revision");

  assertClosedKeys(restartCases[0], ["caseId", "reattach", "expected"], "restart/missing");
  const restartReattach = assertClosedKeys(restartCases[1], [
    "caseId", "reattach", "expected", "expectedReceiptDigest", "expectedLeaseDigest",
  ], "restart/reattach");
  const restartReceipt = oracleReceiptDigest("runtime-fixture-b", 1n, base);
  assertCondition(restartReattach.expectedReceiptDigest === restartReceipt, "restart/receipt");
  assertCondition(restartReattach.expectedLeaseDigest === oracleLeaseDigest("runtime-fixture-b", restartReceipt, 1n, base), "restart/lease");

  for (let index = 0; index < invalidCases.length; index += 1) {
    const row = assertClosedKeys(invalidCases[index], [
      "caseId", "method", "target", "variant", "expectedIssuePath", "expectedCode", "expectedGenericCalls",
    ], `invalid/${index}`);
    assertCondition(row.expectedCode === "FUNCTION_INVALID", `invalid/${index}/code`);
    assertCondition(row.expectedGenericCalls === 0, `invalid/${index}/calls`);
    asString(row.expectedIssuePath, `invalid/${index}/path`);
  }
  return raw as Fixture;
}

beforeAll(async () => {
  // The fixture's literal protocol values are checked with this independent
  // Node crypto oracle before any candidate module is dynamically imported.
  fixture = preflightFixture(JSON.parse(readFileSync(fixturePath, "utf8")) as unknown);
  const [domain, port, application, registry] = await Promise.all([
    import("../../src/function/core/domain/prompt-builder.js"),
    import("../../src/function/adapters/prompt-builder-admin-registry.js"),
    import("../../src/function/core/application/prompt-builder-attachments.js"),
    import("../../src/admin/core/application/attachment-registry.js"),
  ]);
  candidateDomain = domain;
  candidatePort = port;
  candidateApplication = application;
  candidateRegistry = registry;
});

function descriptorFor(row: DescriptorRow): PromptBuilderDescriptorV1 {
  return {
    kind: "prompt_builder_v1",
    key: row.key,
    version: row.version,
    fingerprint: row.fingerprint,
  };
}

function functionRefFor(row: DescriptorRow): ExactRef<"product-function"> {
  return {
    kind: "product-function",
    id: row.functionRef.id,
    revision: row.functionRef.revision,
  };
}

function findDescriptor(id: DescriptorRow["descriptorId"]): DescriptorRow {
  const row = fixture.descriptors.find((candidate) => candidate.descriptorId === id);
  if (!row) {
    throw new Error(`missing descriptor:${id}`);
  }
  return row;
}

function requiredAt<T>(values: readonly T[], index: number, label: string): T {
  const value = values[index];
  if (value === undefined) {
    throw new Error(`missing fixture value:${label}`);
  }
  return value;
}

function lifecycleErrorCode(value: string): LifecycleErrorCode {
  if (Object.prototype.hasOwnProperty.call(lifecycleErrorPolicies, value)) {
    return value as LifecycleErrorCode;
  }
  throw new Error(`not lifecycle error code:${value}`);
}

function createLifecycle(runtimeInstanceId: string): PromptBuilderAttachmentLifecycleV1 {
  const registry = candidateRegistry.createExecutableAttachmentRegistry<
    "product-function",
    PromptBuilderCallableV1
  >({ runtimeInstanceId });
  return candidateApplication.createPromptBuilderAttachmentLifecycleV1(
    candidatePort.createPromptBuilderRegistryPortV1(registry),
  );
}

function makeBuilder(label: "builder-a" | "builder-b"): BuilderProbe {
  const counts: Record<BuilderProbeOperation, number> = {
    get: 0,
    ownKeys: 0,
    getOwnPropertyDescriptor: 0,
    getPrototypeOf: 0,
    preventExtensions: 0,
    apply: 0,
  };
  const target: PromptBuilderV1<never> = async (_input) => {
    throw new Error(`untrapped-builder-invocation:${label}`);
  };
  const reject = (operation: BuilderProbeOperation): never => {
    counts[operation] += 1;
    throw new Error(`opaque-builder-trap:${label}:${operation}`);
  };
  const builder = new Proxy(target, {
    get(): never {
      return reject("get");
    },
    ownKeys(): never {
      return reject("ownKeys");
    },
    getOwnPropertyDescriptor(): never {
      return reject("getOwnPropertyDescriptor");
    },
    getPrototypeOf(): never {
      return reject("getPrototypeOf");
    },
    preventExtensions(): never {
      return reject("preventExtensions");
    },
    apply(): never {
      return reject("apply");
    },
  });
  return Object.freeze({
    builder,
    snapshot: () => Object.freeze({ ...counts }),
  });
}

function createBuilderPool(): Readonly<{
  get(label: "builder-a" | "builder-b"): BuilderProbe;
  probes(): readonly BuilderProbe[];
}> {
  const byLabel = new Map<"builder-a" | "builder-b", BuilderProbe>();
  return Object.freeze({
    get(label: "builder-a" | "builder-b"): BuilderProbe {
      const existing = byLabel.get(label);
      if (existing) {
        return existing;
      }
      const created = makeBuilder(label);
      byLabel.set(label, created);
      return created;
    },
    probes: () => Object.freeze([...byLabel.values()]),
  });
}

function expectOpaqueBuilder(probe: BuilderProbe): void {
  expect(probe.snapshot()).toEqual({
    get: 0,
    ownKeys: 0,
    getOwnPropertyDescriptor: 0,
    getPrototypeOf: 0,
    preventExtensions: 0,
    apply: 0,
  });
}

function expectOpaquePool(pool: Readonly<{ probes(): readonly BuilderProbe[] }>): void {
  for (const probe of pool.probes()) {
    expectOpaqueBuilder(probe);
  }
}

function attach(
  lifecycle: PromptBuilderAttachmentLifecycleV1,
  row: DescriptorRow,
  builder: PromptBuilderV1<never>,
): PromptBuilderAttachmentReceiptV1 {
  return lifecycle.attach({
    functionRef: functionRefFor(row),
    descriptor: descriptorFor(row),
    builder,
  });
}

function capture(action: () => void): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectExactRefShape(
  actual: unknown,
  expected: ExactRef<"product-function">,
): void {
  expect(typeof actual).toBe("object");
  expect(actual).not.toBeNull();
  const ref = actual as Readonly<{ kind: unknown; id: unknown; revision: unknown }>;
  expect(Object.keys(ref).sort()).toEqual(["id", "kind", "revision"]);
  expect(ref.kind).toBe(expected.kind);
  expect(ref.id).toBe(expected.id);
  expect(ref.revision).toBe(expected.revision);
  expect(Object.isFrozen(ref)).toBe(true);
}

function expectDescriptorShape(
  actual: unknown,
  expected: PromptBuilderDescriptorV1,
): void {
  expect(typeof actual).toBe("object");
  expect(actual).not.toBeNull();
  const descriptor = actual as Readonly<{
    kind: unknown;
    key: unknown;
    version: unknown;
    fingerprint: unknown;
  }>;
  expect(Object.keys(descriptor).sort()).toEqual(["fingerprint", "key", "kind", "version"]);
  expect(descriptor.kind).toBe(expected.kind);
  expect(descriptor.key).toBe(expected.key);
  expect(descriptor.version).toBe(expected.version);
  expect(descriptor.fingerprint).toBe(expected.fingerprint);
  expect(Object.isFrozen(descriptor)).toBe(true);
}

function expectReceiptShape(
  receipt: PromptBuilderAttachmentReceiptV1,
  row: DescriptorRow,
  runtimeInstanceId: string,
  expectedReceiptDigest: `sha256:${string}`,
): void {
  expect(Object.keys(receipt).sort()).toEqual([
    "attachedAtRuntimeInstanceId",
    "definitionRef",
    "descriptor",
    "receiptDigest",
  ]);
  expectExactRefShape(receipt.definitionRef, functionRefFor(row));
  expectDescriptorShape(receipt.descriptor, descriptorFor(row));
  expect(receipt.attachedAtRuntimeInstanceId).toBe(runtimeInstanceId);
  expect(receipt.receiptDigest).toBe(expectedReceiptDigest);
  expect(Object.isFrozen(receipt)).toBe(true);
}

function expectLeaseShape(
  lease: ReturnType<typeof resolve>,
  row: DescriptorRow,
  expectedAttachmentReceiptDigest: `sha256:${string}`,
  expectedLeaseDigest: `sha256:${string}`,
  expectedBuilder: PromptBuilderV1<never>,
): void {
  expect(Object.keys(lease).sort()).toEqual([
    "attachmentReceiptDigest",
    "builder",
    "descriptor",
    "functionRef",
    "leaseDigest",
  ]);
  expectExactRefShape(lease.functionRef, functionRefFor(row));
  expectDescriptorShape(lease.descriptor, descriptorFor(row));
  expect(lease.attachmentReceiptDigest).toBe(expectedAttachmentReceiptDigest);
  expect(lease.leaseDigest).toBe(expectedLeaseDigest);
  expect(lease.builder).toBe(expectedBuilder);
  expect(Object.isFrozen(lease)).toBe(true);
}

function expectFault(
  action: () => void,
  expectedCode: LifecycleErrorCode,
  expectedRef?: ExactRef<"product-function">,
): Readonly<{ readonly [key: string]: unknown }> {
  const error = capture(action);
  expect(error).toBeDefined();
  expect(error).toBeInstanceOf(Error);
  const object = error as Readonly<{ readonly [key: string]: unknown }>;
  const policy = lifecycleErrorPolicies[expectedCode];
  expect(object.code).toBe(expectedCode);
  expect((error as Error).message).toBe(expectedCode);
  expect((error as Error).name).toBe("Error");
  expect((error as Error).stack).toBeUndefined();
  expect(Object.prototype.propertyIsEnumerable.call(error, "name")).toBe(false);
  expect(Object.prototype.propertyIsEnumerable.call(error, "message")).toBe(false);
  expect(Object.prototype.propertyIsEnumerable.call(error, "stack")).toBe(false);
  expect(Object.keys(object).sort()).toEqual([...policy.keys].sort());
  expect(object.retry).toBe(policy.retry);
  expect(object.recovery).toBe(policy.recovery);
  expect(Object.prototype.hasOwnProperty.call(error, "cause")).toBe(false);
  expect(Object.isFrozen(error as object)).toBe(true);
  if (policy.hasRef) {
    if (!expectedRef) {
      throw new Error(`missing expected error ref:${expectedCode}`);
    }
    expectExactRefShape(object.functionRef, expectedRef);
    expect(object.functionRef).not.toBe(expectedRef);
  } else {
    expect(Object.prototype.hasOwnProperty.call(error, "functionRef")).toBe(false);
  }
  return object;
}

function expectInvalid(action: () => void, expectedPath: string, label = expectedPath): void {
  const error = expectFault(action, "FUNCTION_INVALID");
  const issueRefs = error.issueRefs as readonly Readonly<{ code: string; path: string }>[];
  expect(issueRefs).toHaveLength(1);
  expect(issueRefs[0], label).toEqual({
    code: "FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID",
    path: expectedPath,
  });
  expect(Object.isFrozen(issueRefs)).toBe(true);
  expect(Object.isFrozen(issueRefs[0] as object)).toBe(true);
  expect(Object.keys(requiredAt(issueRefs, 0, label)).sort()).toEqual(["code", "path"]);
}

function resolve(
  lifecycle: PromptBuilderAttachmentLifecycleV1,
  row: DescriptorRow,
) {
  return lifecycle.resolveUseLease<never>({
    functionRef: functionRefFor(row),
    descriptor: descriptorFor(row),
  });
}

function detach(
  lifecycle: PromptBuilderAttachmentLifecycleV1,
  row: DescriptorRow,
  expectedAttachmentReceiptDigest: `sha256:${string}`,
): void {
  lifecycle.detach({
    functionRef: functionRefFor(row),
    descriptor: descriptorFor(row),
    expectedAttachmentReceiptDigest,
  });
}

function createCountingPort(): Readonly<{
  port: PromptBuilderRegistryPortV1;
  calls(): number;
}> {
  let count = 0;
  const attachPort = (): never => {
    count += 1;
    throw new Error("unexpected-port-attach");
  };
  const resolvePort = (): never => {
    count += 1;
    throw new Error("unexpected-port-resolve");
  };
  const detachPort = (): never => {
    count += 1;
    throw new Error("unexpected-port-detach");
  };
  const port: PromptBuilderRegistryPortV1 = Object.freeze({
    attach: attachPort,
    resolveUseLease: resolvePort,
    detach: detachPort,
  });
  return Object.freeze({ port, calls: () => count });
}

function invalidAttachInput(
  row: InvalidCase,
  base: DescriptorRow,
  builder: PromptBuilderV1<never>,
): unknown {
  const valid = {
    functionRef: functionRefFor(base),
    descriptor: descriptorFor(base),
    builder,
  };
  if (row.caseId === "wrapper-missing") {
    return { functionRef: valid.functionRef, descriptor: valid.descriptor };
  }
  if (row.caseId === "wrapper-extra") {
    return { ...valid, extra: true };
  }
  if (row.caseId === "wrapper-accessor") {
    return Object.defineProperty({ functionRef: valid.functionRef, descriptor: valid.descriptor }, "builder", {
      get(): never {
        throw new Error("accessor-read");
      },
      enumerable: true,
    });
  }
  if (row.caseId === "wrapper-inherited") {
    return Object.assign(Object.create({ functionRef: valid.functionRef }), {
      descriptor: valid.descriptor,
      builder: valid.builder,
    });
  }
  if (row.caseId === "wrapper-proxy-throw") {
    return new Proxy(valid, {
      getPrototypeOf(): never {
        throw new Error("proxy-read");
      },
    });
  }
  if (row.caseId === "ref-invalid") {
    return { ...valid, functionRef: { kind: "contract", id: "prompt.fixture", revision: 7 } };
  }
  if (row.caseId === "kind-invalid") {
    return { ...valid, descriptor: { ...valid.descriptor, kind: "not_prompt_builder" } };
  }
  if (row.caseId === "key-invalid") {
    return { ...valid, descriptor: { ...valid.descriptor, key: "" } };
  }
  if (row.caseId === "version-invalid") {
    return { ...valid, descriptor: { ...valid.descriptor, version: "" } };
  }
  if (row.caseId === "fingerprint-invalid") {
    return { ...valid, descriptor: { ...valid.descriptor, fingerprint: "sha256:UPPER" } };
  }
  if (row.caseId === "callback-non-callable") {
    return { ...valid, builder: {} };
  }
  throw new Error(`not attach invalid:${row.caseId}`);
}

describe("ITEM-05 WO-005 PromptBuilder attachment lifecycle", () => {
  it("PB-001 recompiles each independent literal binding before checking candidate digest", () => {
    for (const row of fixture.descriptors) {
      const compiled = candidateDomain.compilePromptBuilderDescriptorV1(descriptorFor(row));
      expect(compiled).toEqual(descriptorFor(row));
      expect(Object.isFrozen(compiled)).toBe(true);
      expect(candidateDomain.promptBuilderBindingFingerprintV1(compiled)).toBe(
        row.expectedBindingFingerprint,
      );
    }
    expect(candidateDomain.promptBuilderBindingFingerprintV1(descriptorFor(findDescriptor("base")))).not.toBe(one);
  });

  it("PB-MUT-01 rejects all closed descriptor shape escapes with bounded paths", () => {
    const base = descriptorFor(findDescriptor("base"));
    const cases: readonly [unknown, string][] = [
      [{ key: base.key, version: base.version, fingerprint: base.fingerprint }, "/kind"],
      [{ ...base, extra: true }, "/extra"],
      [Object.defineProperty({ ...base }, "key", { get: () => base.key, enumerable: true }), "/key"],
      [Object.assign(Object.create({ key: base.key }), { kind: base.kind, version: base.version, fingerprint: base.fingerprint }), "/key"],
      [new Proxy({ ...base }, { getPrototypeOf: () => { throw new Error("proxy"); } }), ""],
      [[base], ""],
      [{ ...base, fingerprint: undefined }, "/fingerprint"],
      [{ ...base, [Symbol("extra")]: true }, ""],
    ];
    for (const [index, [input, expectedPath]] of cases.entries()) {
      const error = capture(() => candidateDomain.compilePromptBuilderDescriptorV1(input));
      expect(error).toBeInstanceOf(Error);
      const object = error as Readonly<{ readonly [key: string]: unknown }>;
      expect(object.code).toBe("PROMPT_BUILDER_DESCRIPTOR_INVALID");
      expect(object.path, `descriptor-mutant-${index}`).toBe(expectedPath);
      expect(Object.keys(object).sort()).toEqual(["code", "path"]);
      expect((error as Error).stack).toBeUndefined();
      expect(Object.isFrozen(error as object)).toBe(true);
    }
  });

  it("PB-002 attaches retry safely and projects the literal receipt", () => {
    const row = requiredAt(fixture.attachCases, 0, "attach/same");
    const base = findDescriptor(row.firstDescriptorId);
    const lifecycle = createLifecycle("runtime-fixture-a");
    const pool = createBuilderPool();
    const first = pool.get("builder-a");
    const callerRef = functionRefFor(base);
    const callerDescriptor = descriptorFor(base);
    const receipt = lifecycle.attach({
      functionRef: callerRef,
      descriptor: callerDescriptor,
      builder: first.builder,
    });
    const retry = lifecycle.attach({
      functionRef: callerRef,
      descriptor: callerDescriptor,
      builder: first.builder,
    });
    const expectedReceiptDigest = row.expectedReceiptDigest;
    if (!expectedReceiptDigest) {
      throw new Error("missing same-callback receipt literal");
    }
    expectReceiptShape(receipt, base, "runtime-fixture-a", expectedReceiptDigest);
    expectReceiptShape(retry, base, "runtime-fixture-a", expectedReceiptDigest);
    expect(retry).not.toBe(receipt);
    expect(receipt.definitionRef).not.toBe(callerRef);
    expect(receipt.descriptor).not.toBe(callerDescriptor);
    (callerRef as { id: string }).id = "caller.mutated";
    (callerDescriptor as { key: string }).key = "caller.mutated";
    expect(receipt.definitionRef.id).toBe("prompt.fixture");
    expect(receipt.descriptor.key).toBe("prompt.main");
    expectOpaquePool(pool);
  });

  it("PB-MUT-02 through PB-MUT-05 keep the old slot on duplicate and descriptor drift", () => {
    for (const row of fixture.attachCases.slice(1)) {
      const lifecycle = createLifecycle("runtime-fixture-a");
      const pool = createBuilderPool();
      const first = pool.get(row.firstCallbackLabel);
      const retry = pool.get(row.retryCallbackLabel);
      const firstDescriptor = findDescriptor(row.firstDescriptorId);
      const retryDescriptor = findDescriptor(row.retryDescriptorId);
      if (row.firstCallbackLabel === row.retryCallbackLabel) {
        expect(Object.is(retry.builder, first.builder), row.caseId).toBe(true);
      } else {
        expect(Object.is(retry.builder, first.builder), row.caseId).toBe(false);
      }
      const initialReceipt = attach(lifecycle, firstDescriptor, first.builder);
      const expectedInitialReceipt = oracleReceiptDigest(
        "runtime-fixture-a",
        1n,
        firstDescriptor,
      );
      expectReceiptShape(
        initialReceipt,
        firstDescriptor,
        "runtime-fixture-a",
        expectedInitialReceipt,
      );
      const retryRef = functionRefFor(retryDescriptor);
      const error = expectFault(
        () => {
          lifecycle.attach({
            functionRef: retryRef,
            descriptor: descriptorFor(retryDescriptor),
            builder: retry.builder,
          });
        },
        lifecycleErrorCode(row.expected),
        retryRef,
      );
      const current = resolve(lifecycle, firstDescriptor);
      expectLeaseShape(
        current,
        firstDescriptor,
        expectedInitialReceipt,
        oracleLeaseDigest(
          "runtime-fixture-a",
          expectedInitialReceipt,
          1n,
          firstDescriptor,
        ),
        first.builder,
      );
      expect(JSON.stringify(error)).not.toContain("opaque-builder-trap");
      expectOpaquePool(pool);
    }
  });

  it("PB-003 issues two stable leases without invoking or wrapping the builder", () => {
    const row = requiredAt(fixture.useDetachCases, 0, "use/two");
    const base = findDescriptor(row.initialDescriptorId);
    const lifecycle = createLifecycle("runtime-fixture-a");
    const builder = makeBuilder("builder-a");
    const receipt = attach(lifecycle, base, builder.builder);
    const expectedReceipt = oracleReceiptDigest("runtime-fixture-a", 1n, base);
    expectReceiptShape(receipt, base, "runtime-fixture-a", expectedReceipt);
    const first = resolve(lifecycle, base);
    const second = resolve(lifecycle, base);
    expectLeaseShape(
      first,
      base,
      expectedReceipt,
      requiredAt(row.expectedLeaseDigests, 0, "use/two-first"),
      builder.builder,
    );
    expectLeaseShape(
      second,
      base,
      expectedReceipt,
      requiredAt(row.expectedLeaseDigests, 1, "use/two-second"),
      builder.builder,
    );
    expect(first.functionRef).not.toBe(receipt.definitionRef);
    expect(first.descriptor).not.toBe(receipt.descriptor);
    expect(second.functionRef).not.toBe(first.functionRef);
    expect(second.descriptor).not.toBe(first.descriptor);
    expectOpaqueBuilder(builder);
  });

  it("PB-MUT-06 preserves an issued lease while detach wins future resolve", () => {
    const row = requiredAt(fixture.useDetachCases, 1, "use/resolve-detach");
    const base = findDescriptor(row.initialDescriptorId);
    const lifecycle = createLifecycle("runtime-fixture-a");
    const builder = makeBuilder("builder-a");
    const receipt = attach(lifecycle, base, builder.builder);
    const lease = resolve(lifecycle, base);
    const expectedReceipt = oracleReceiptDigest("runtime-fixture-a", 1n, base);
    const expectedLease = requiredAt(row.expectedLeaseDigests, 0, "use/resolve-detach-lease");
    expectReceiptShape(receipt, base, "runtime-fixture-a", expectedReceipt);
    expectLeaseShape(lease, base, expectedReceipt, expectedLease, builder.builder);
    detach(lifecycle, base, receipt.receiptDigest);
    const missingRef = functionRefFor(base);
    expectFault(
      () => {
        lifecycle.resolveUseLease<never>({
          functionRef: missingRef,
          descriptor: descriptorFor(base),
        });
      },
      lifecycleErrorCode(requiredAt(row.expectedResolve, 1, "use/resolve-detach-result")),
      missingRef,
    );
    expectLeaseShape(lease, base, expectedReceipt, expectedLease, builder.builder);
    expectOpaqueBuilder(builder);
  });

  it("PB-MUT-07 lets detach win before a lease is issued", () => {
    const row = requiredAt(fixture.useDetachCases, 2, "use/detach-resolve");
    const base = findDescriptor(row.initialDescriptorId);
    const lifecycle = createLifecycle("runtime-fixture-a");
    const builder = makeBuilder("builder-a");
    const receipt = attach(lifecycle, base, builder.builder);
    expectReceiptShape(
      receipt,
      base,
      "runtime-fixture-a",
      oracleReceiptDigest("runtime-fixture-a", 1n, base),
    );
    detach(lifecycle, base, receipt.receiptDigest);
    expectFault(
      () => { resolve(lifecycle, base); },
      lifecycleErrorCode(requiredAt(row.expectedResolve, 0, "use/detach-resolve-result")),
      functionRefFor(base),
    );
    expectOpaqueBuilder(builder);
  });

  it("PB-MUT-08 receipt-guards ABA so stale detach cannot remove the new builder", () => {
    const row = requiredAt(fixture.useDetachCases, 3, "use/aba");
    const base = findDescriptor(row.initialDescriptorId);
    const lifecycle = createLifecycle("runtime-fixture-a");
    const first = makeBuilder("builder-a");
    const second = makeBuilder("builder-b");
    const oldReceipt = attach(lifecycle, base, first.builder);
    const expectedOldReceipt = oracleReceiptDigest("runtime-fixture-a", 1n, base);
    expectReceiptShape(oldReceipt, base, "runtime-fixture-a", expectedOldReceipt);
    detach(lifecycle, base, oldReceipt.receiptDigest);
    const newReceipt = attach(lifecycle, base, second.builder);
    const expectedNewReceipt = row.expectedNewReceiptDigest;
    if (!expectedNewReceipt) {
      throw new Error("missing ABA receipt literal");
    }
    expectReceiptShape(newReceipt, base, "runtime-fixture-a", expectedNewReceipt);
    expectFault(
      () => { detach(lifecycle, base, oldReceipt.receiptDigest); },
      lifecycleErrorCode(requiredAt(row.expectedDetach, 1, "use/aba-old-detach")),
      functionRefFor(base),
    );
    const lease = resolve(lifecycle, base);
    expectLeaseShape(
      lease,
      base,
      expectedNewReceipt,
      requiredAt(row.expectedLeaseDigests, 0, "use/aba-lease"),
      second.builder,
    );
    expectOpaqueBuilder(first);
    expectOpaqueBuilder(second);
  });

  it("PB-MUT-09 uses exact revision slots and never latest lookup", () => {
    const row = requiredAt(fixture.useDetachCases, 4, "use/revision");
    const base = findDescriptor(row.initialDescriptorId);
    const drift = findDescriptor(row.resolveDescriptorId);
    const lifecycle = createLifecycle("runtime-fixture-a");
    const builder = makeBuilder("builder-a");
    const receipt = attach(lifecycle, base, builder.builder);
    const expectedReceipt = oracleReceiptDigest("runtime-fixture-a", 1n, base);
    expectReceiptShape(receipt, base, "runtime-fixture-a", expectedReceipt);
    expectFault(
      () => { resolve(lifecycle, drift); },
      lifecycleErrorCode(requiredAt(row.expectedResolve, 0, "use/revision-result")),
      functionRefFor(drift),
    );
    expectLeaseShape(
      resolve(lifecycle, base),
      base,
      expectedReceipt,
      oracleLeaseDigest("runtime-fixture-a", expectedReceipt, 1n, base),
      builder.builder,
    );
    expectOpaqueBuilder(builder);
  });

  it("PB-004 models restart as an empty new runtime and exact reattach", () => {
    const base = findDescriptor("base");
    const oldRuntime = createLifecycle("runtime-fixture-a");
    const builder = makeBuilder("builder-a");
    attach(oldRuntime, base, builder.builder);
    const newRuntime = createLifecycle("runtime-fixture-b");
    const restartMissing = requiredAt(fixture.restartCases, 0, "restart/missing");
    const restartReattach = requiredAt(fixture.restartCases, 1, "restart/reattach");
    expectFault(
      () => { resolve(newRuntime, base); },
      lifecycleErrorCode(restartMissing.expected),
      functionRefFor(base),
    );
    const receipt = attach(newRuntime, base, builder.builder);
    const lease = resolve(newRuntime, base);
    const expectedReceipt = restartReattach.expectedReceiptDigest;
    const expectedLease = restartReattach.expectedLeaseDigest;
    if (!expectedReceipt || !expectedLease) {
      throw new Error("missing restart literals");
    }
    expectReceiptShape(receipt, base, "runtime-fixture-b", expectedReceipt);
    expectLeaseShape(lease, base, expectedReceipt, expectedLease, builder.builder);
    expectOpaqueBuilder(builder);
  });

  it("PB-005 applies every fixture invalid row before generic port dispatch", () => {
    const base = findDescriptor("base");
    for (const row of fixture.invalidCases) {
      const counting = createCountingPort();
      const lifecycle = candidateApplication.createPromptBuilderAttachmentLifecycleV1(counting.port);
      const builder = makeBuilder("builder-a");
      if (row.method === "attach") {
        const raw = invalidAttachInput(row, base, builder.builder);
        expectInvalid(() => {
          lifecycle.attach(raw as never);
        }, row.expectedIssuePath, row.caseId);
      } else {
        expectInvalid(() => {
          lifecycle.detach({
            functionRef: functionRefFor(base),
            descriptor: descriptorFor(base),
            expectedAttachmentReceiptDigest: "not-a-digest" as `sha256:${string}`,
          });
        }, row.expectedIssuePath);
      }
      expect(counting.calls()).toBe(row.expectedGenericCalls);
      expectOpaqueBuilder(builder);
    }
  });

  it("rejects strict ExactRef id/descriptor mutants before registry or callback dispatch", () => {
    const base = findDescriptor("base");
    const accessor = { kind: "product-function", revision: 7 } as Record<string, unknown>;
    Object.defineProperty(accessor, "id", {
      enumerable: true,
      get(): never { throw new Error("ref-accessor-read"); },
    });
    const invalidRefs: readonly unknown[] = [
      { kind: "product-function", id: "", revision: 7 },
      { kind: "product-function", id: "bad/id", revision: 7 },
      { kind: "product-function", id: "bad\ud800", revision: 7 },
      accessor,
      { kind: "product-function", id: "prompt.fixture", revision: 7, extra: true },
    ];
    for (const [index, functionRef] of invalidRefs.entries()) {
      const counting = createCountingPort();
      const lifecycle = candidateApplication.createPromptBuilderAttachmentLifecycleV1(counting.port);
      const builder = makeBuilder(`strict-ref-${index}`);
      expectInvalid(() => lifecycle.attach({
        functionRef: functionRef as never,
        descriptor: descriptorFor(base),
        builder: builder.builder,
      }), "/functionRef", `strict-ref-${index}`);
      expect(counting.calls()).toBe(0);
      expectOpaqueBuilder(builder);
    }
  });

  it("PB-MUT-10 projects forged generic failures as contract mismatch, not message text", () => {
    const forged = Object.freeze({
      attach(): never {
        const error = new Error("ATTACHMENT_MISSING");
        Object.defineProperty(error, "code", { value: "ATTACHMENT_MISSING", enumerable: true });
        throw error;
      },
      resolveUseLease(): never {
        throw new Error("ATTACHMENT_MISSING");
      },
      detach(): never {
        throw new Error("ATTACHMENT_MISSING");
      },
    }) as unknown as ExecutableAttachmentRegistry<"product-function", PromptBuilderCallableV1>;
    const lifecycle = candidateApplication.createPromptBuilderAttachmentLifecycleV1(
      candidatePort.createPromptBuilderRegistryPortV1(forged),
    );
    const builder = makeBuilder("builder-a");
    const contractMismatchRef = functionRefFor(findDescriptor("base"));
    const fault = expectFault(
      () => {
        lifecycle.attach({
          functionRef: contractMismatchRef,
          descriptor: descriptorFor(findDescriptor("base")),
          builder: builder.builder,
        });
      },
      "CONTRACT_MISMATCH",
      contractMismatchRef,
    );
    expect(JSON.stringify(fault)).not.toContain("ATTACHMENT_MISSING");
    expectOpaqueBuilder(builder);
  });

  it("keeps the generic descriptor nested-ref original-frozen guard before callback use", () => {
    const base = findDescriptor("base");
    const functionRef = functionRefFor(base);
    const descriptor = descriptorFor(base);
    const builder = makeBuilder("builder-a");
    const genericDescriptor = Object.freeze({
      ref: { ...functionRef },
      key: descriptor.key,
      version: descriptor.version,
      fingerprint: candidateDomain.promptBuilderBindingFingerprintV1(descriptor),
    });
    const forged = Object.freeze({
      attach() {
        return Object.freeze({
          descriptor: genericDescriptor,
          runtimeInstanceId: "runtime-fixture-a",
          receiptDigest: `sha256:${"a".repeat(64)}`,
        });
      },
      resolveUseLease(): never { throw new Error("unexpected-resolve"); },
      detach(): never { throw new Error("unexpected-detach"); },
    }) as unknown as ExecutableAttachmentRegistry<"product-function", PromptBuilderCallableV1>;
    const lifecycle = candidateApplication.createPromptBuilderAttachmentLifecycleV1(
      candidatePort.createPromptBuilderRegistryPortV1(forged),
    );
    expectFault(() => lifecycle.attach({ functionRef, descriptor, builder: builder.builder }),
      "CONTRACT_MISMATCH", functionRef);
    expectOpaqueBuilder(builder);
  });

  it("PB-MUT-10B contains an injected Port throw without exposing its raw error", () => {
    const throwingPort: PromptBuilderRegistryPortV1 = Object.freeze({
      attach(): never {
        throw new Error("raw-port-failure");
      },
      resolveUseLease(): never {
        throw new Error("raw-port-failure");
      },
      detach(): never {
        throw new Error("raw-port-failure");
      },
    });
    const lifecycle = candidateApplication.createPromptBuilderAttachmentLifecycleV1(throwingPort);
    const builder = makeBuilder("builder-a");
    const contractMismatchRef = functionRefFor(findDescriptor("base"));
    const fault = expectFault(
      () => {
        lifecycle.attach({
          functionRef: contractMismatchRef,
          descriptor: descriptorFor(findDescriptor("base")),
          builder: builder.builder,
        });
      },
      "CONTRACT_MISMATCH",
      contractMismatchRef,
    );
    expect(JSON.stringify(fault)).not.toContain("raw-port-failure");
    expectOpaqueBuilder(builder);
  });

  it("PB-MUT-11 leaves timeout, output, and invocation ownership outside this lifecycle", () => {
    const trapCases: readonly Readonly<{
      operation: BuilderProbeOperation;
      action(builder: PromptBuilderV1<never>): void;
    }>[] = [
      { operation: "get", action: (value) => { Reflect.get(value, "name"); } },
      { operation: "get", action: (value) => { Reflect.get(value, "length"); } },
      { operation: "get", action: (value) => { Reflect.get(value, "prototype"); } },
      { operation: "get", action: (value) => { Reflect.get(value, "toString"); } },
      { operation: "get", action: (value) => { JSON.stringify(value); } },
      { operation: "ownKeys", action: (value) => { Reflect.ownKeys(value); } },
      {
        operation: "getOwnPropertyDescriptor",
        action: (value) => { Reflect.getOwnPropertyDescriptor(value, "name"); },
      },
      { operation: "getPrototypeOf", action: (value) => { Reflect.getPrototypeOf(value); } },
      { operation: "preventExtensions", action: (value) => { Object.preventExtensions(value); } },
      {
        operation: "apply",
        action: (value) => { Reflect.apply(value, undefined, []); },
      },
      {
        operation: "apply",
        action: (value) => { (value as unknown as () => void)(); },
      },
    ];
    for (const [index, trapCase] of trapCases.entries()) {
      const calibration = makeBuilder(index % 2 === 0 ? "builder-a" : "builder-b");
      expect(() => { trapCase.action(calibration.builder); }).toThrow(
        `opaque-builder-trap:${index % 2 === 0 ? "builder-a" : "builder-b"}:${trapCase.operation}`,
      );
      const snapshot = calibration.snapshot();
      expect(snapshot[trapCase.operation]).toBe(1);
      expect(
        Object.values(snapshot).reduce((total, value) => total + value, 0),
      ).toBe(1);
    }

    const lifecycle = createLifecycle("runtime-fixture-a");
    const builder = makeBuilder("builder-a");
    const base = findDescriptor("base");
    const receipt = attach(lifecycle, base, builder.builder);
    const expectedReceipt = oracleReceiptDigest("runtime-fixture-a", 1n, base);
    expectReceiptShape(receipt, base, "runtime-fixture-a", expectedReceipt);
    const lease = resolve(lifecycle, base);
    expectLeaseShape(
      lease,
      base,
      expectedReceipt,
      oracleLeaseDigest("runtime-fixture-a", expectedReceipt, 1n, base),
      builder.builder,
    );
    detach(lifecycle, base, receipt.receiptDigest);
    expectOpaqueBuilder(builder);
  });
});
