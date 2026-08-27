import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import { createAdminError, type AdminErrorCode } from "../../src/admin/core/domain/errors.js";
import type { ExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import type {
  ValidatorAttachmentError,
  ValidatorAttachmentLifecycleV1,
  ValidatorAttachmentUseLeaseV1,
} from "../../src/function/core/application/validator-attachments.js";
import type {
  SemanticValidatorCallableV1,
  ValidatorAttachmentReceiptV1,
  ValidatorRegistryDescriptorV1,
  ValidatorRegistryPortV1,
} from "../../src/function/core/ports/validator-registry.js";
import type { ContractSemanticValidatorDescriptor } from "../../src/function/core/domain/contract.js";
import type { ExactRef } from "../../src/kernel/identity.js";

// ---------------------------------------------------------------------------
// Independent FX-003 oracle — constructed before candidate assertions
// ---------------------------------------------------------------------------

const FIXTURE_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../fixtures/item-05/attachment-restart-v1.json",
);

const PRIVATE_MARKER = "PRIVATE_MARKER_DO_NOT_LEAK_xyz";
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const BASE_REF: ExactRef<"contract"> = Object.freeze({
  kind: "contract",
  id: "validator.fixture",
  revision: 7,
});
const ALT_REF: ExactRef<"contract"> = Object.freeze({
  kind: "contract",
  id: "validator.fixture.b",
  revision: 7,
});

type CallbackLabel = "product-a" | "product-b" | "output-a" | "output-b";

type FixtureDescriptor = Readonly<{
  descriptorId: string;
  kind: "product_function_v1" | "output_only_v1";
  key: string;
  version: string;
  fingerprint: `sha256:${string}`;
  expectedBindingFingerprint: `sha256:${string}`;
}>;

type AttachCase = Readonly<{
  caseId: string;
  descriptorId: string;
  retryDescriptorId?: string;
  runtimeInstanceId: string;
  firstCallbackLabel: CallbackLabel;
  retryCallbackLabel: CallbackLabel;
  relation: string;
  expected: "SUCCESS" | "VALIDATOR_DUPLICATE" | "VALIDATOR_FINGERPRINT_MISMATCH";
  expectedReceiptDigest?: `sha256:${string}`;
}>;

type UseDetachCase = Readonly<{
  caseId: string;
  descriptorId: string;
  runtimeInstanceId: string;
  callbackLabel: CallbackLabel;
  reattachCallbackLabel?: CallbackLabel;
  order: "two-resolves" | "resolve-then-detach" | "detach-then-resolve" | "aba";
  expectedLeaseDigests: readonly `sha256:${string}`[];
  expectedNewReceiptDigest?: `sha256:${string}`;
}>;

type RestartCase = Readonly<{
  caseId: string;
  descriptorId: string;
  oldRuntimeInstanceId: string;
  newRuntimeInstanceId: string;
  reattach: boolean;
  callbackLabel: CallbackLabel;
  expected: "VALIDATOR_MISSING" | "SUCCESS";
  expectedReceiptDigest?: `sha256:${string}`;
  expectedLeaseDigest?: `sha256:${string}`;
}>;

type InvalidCase = Readonly<{
  caseId: string;
  target: "attach" | "detach";
  variant: string;
  expectedCode: "CONTRACT_INVALID";
  expectedPath: string;
  expectedPortCalls: 0;
}>;

type FixtureRoot = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-003";
  descriptors: readonly FixtureDescriptor[];
  attachCases: readonly AttachCase[];
  useDetachCases: readonly UseDetachCase[];
  restartCases: readonly RestartCase[];
  invalidCases: readonly InvalidCase[];
}>;

const textEncoder = new TextEncoder();

function nodeSha256(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function utf8(value: string): Uint8Array {
  return textEncoder.encode(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const length = bytes.byteLength;
  out[0] = (length >>> 24) & 0xff;
  out[1] = (length >>> 16) & 0xff;
  out[2] = (length >>> 8) & 0xff;
  out[3] = length & 0xff;
  out.set(bytes, 4);
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function oracleBindingFingerprint(
  kind: string,
  key: string,
  version: string,
  fingerprint: string,
): `sha256:${string}` {
  return nodeSha256(concatBytes([
    utf8("prologue-contract-semantic-validator-binding-v1\0"),
    frame(utf8(kind)),
    frame(utf8(key)),
    frame(utf8(version)),
    frame(utf8(fingerprint)),
  ]));
}

function oracleCanonicalExactRefBytes(
  kind: string,
  id: string,
  revision: number,
): Uint8Array {
  return utf8(
    "prologue-exact-ref-v1\0" +
      `{"kind":${JSON.stringify(kind)},"id":${JSON.stringify(id)},"revision":${revision}}`,
  );
}

function oracleDescriptorBytes(
  ref: ExactRef<"contract">,
  key: string,
  version: string,
  bindingFingerprint: string,
): Uint8Array {
  return concatBytes([
    utf8("prologue-admin-attachment-descriptor-v1\0"),
    frame(oracleCanonicalExactRefBytes(ref.kind, ref.id, ref.revision)),
    frame(utf8(key)),
    frame(utf8(version)),
    frame(utf8(bindingFingerprint)),
  ]);
}

function oracleReceiptDigest(
  runtimeInstanceId: string,
  generation: bigint,
  ref: ExactRef<"contract">,
  key: string,
  version: string,
  bindingFingerprint: string,
): `sha256:${string}` {
  return nodeSha256(concatBytes([
    utf8("prologue-admin-attachment-receipt-v1\0"),
    frame(utf8(runtimeInstanceId)),
    frame(utf8(generation.toString(10))),
    frame(oracleDescriptorBytes(ref, key, version, bindingFingerprint)),
  ]));
}

function oracleLeaseDigest(
  runtimeInstanceId: string,
  attachmentReceiptDigest: `sha256:${string}`,
  leaseSequence: bigint,
  ref: ExactRef<"contract">,
  key: string,
  version: string,
  bindingFingerprint: string,
): `sha256:${string}` {
  return nodeSha256(concatBytes([
    utf8("prologue-admin-attachment-use-lease-v1\0"),
    frame(utf8(runtimeInstanceId)),
    frame(utf8(attachmentReceiptDigest)),
    frame(utf8(leaseSequence.toString(10))),
    frame(oracleDescriptorBytes(ref, key, version, bindingFingerprint)),
  ]));
}

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "fixtureId",
  "descriptors",
  "attachCases",
  "useDetachCases",
  "restartCases",
  "invalidCases",
] as const);
const DESCRIPTOR_IDS = Object.freeze([
  "product-base",
  "output-kind-drift",
  "product-version-drift",
  "product-fingerprint-drift",
] as const);
const ATTACH_IDS = Object.freeze([
  "product-same-callback",
  "output-same-callback",
  "product-different-callback",
  "kind-drift",
  "version-drift",
  "fingerprint-drift",
] as const);
const USE_DETACH_IDS = Object.freeze([
  "product-two-resolves",
  "output-two-resolves",
  "product-resolve-then-detach",
  "product-detach-then-resolve",
  "product-aba",
  "output-aba",
] as const);
const RESTART_IDS = Object.freeze(["restart-missing", "restart-reattach"] as const);
const INVALID_IDS = Object.freeze([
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
] as const);
const RUNTIME_INSTANCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;

function assertClosedRecord(
  value: unknown,
  expectedKeys: readonly string[],
  label: string,
): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`fixture record:${label}`);
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error(`fixture prototype:${label}`);
  }
  const actualKeys = Reflect.ownKeys(value);
  if (actualKeys.length !== expectedKeys.length) {
    throw new Error(`fixture keys:${label}`);
  }
  for (const key of actualKeys) {
    if (typeof key !== "string" || !expectedKeys.includes(key)) {
      throw new Error(`fixture key:${label}`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new Error(`fixture data:${label}`);
    }
  }
  return value as Readonly<Record<string, unknown>>;
}

function assertArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`fixture array:${label}`);
  }
  return value;
}

function assertString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`fixture string:${label}`);
  }
  return value;
}

function assertDigest(value: unknown, label: string): `sha256:${string}` {
  const digest = assertString(value, label);
  if (!DIGEST_PATTERN.test(digest)) {
    throw new Error(`fixture digest:${label}`);
  }
  return digest as `sha256:${string}`;
}

function assertRuntimeInstanceId(value: unknown, label: string): string {
  const runtimeInstanceId = assertString(value, label);
  const length = textEncoder.encode(runtimeInstanceId).byteLength;
  if (
    length < 1 ||
    length > 256 ||
    !RUNTIME_INSTANCE_ID_PATTERN.test(runtimeInstanceId)
  ) {
    throw new Error(`fixture runtime:${label}`);
  }
  return runtimeInstanceId;
}

function assertOrderedIds(
  rows: readonly unknown[],
  idKey: "caseId" | "descriptorId",
  expected: readonly string[],
  label: string,
): void {
  const actual = rows.map((value, index) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error(`fixture row:${label}/${index}`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, idKey);
    if (!descriptor || !("value" in descriptor)) {
      throw new Error(`fixture id:${label}/${index}`);
    }
    return assertString(descriptor.value, `${label}/${index}/${idKey}`);
  });
  if (actual.join(",") !== expected.join(",") || new Set(actual).size !== actual.length) {
    throw new Error(`fixture order:${label}`);
  }
}

function assertRowKeys(
  rows: readonly unknown[],
  idKey: "caseId" | "descriptorId",
  keyMatrix: Readonly<Record<string, readonly string[]>>,
  label: string,
): readonly Readonly<Record<string, unknown>>[] {
  return rows.map((value, index) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error(`fixture row:${label}/${index}`);
    }
    const idDescriptor = Object.getOwnPropertyDescriptor(value, idKey);
    if (!idDescriptor || !("value" in idDescriptor) || typeof idDescriptor.value !== "string") {
      throw new Error(`fixture id:${label}/${index}`);
    }
    const expectedKeys = keyMatrix[idDescriptor.value];
    if (!expectedKeys) {
      throw new Error(`fixture matrix:${label}/${idDescriptor.value}`);
    }
    return assertClosedRecord(value, expectedKeys, `${label}/${idDescriptor.value}`);
  });
}

function preflightFixture(raw: unknown): FixtureRoot {
  const root = assertClosedRecord(raw, ROOT_KEYS, "root");
  if (root.schemaVersion !== 1 || root.fixtureId !== "FX-ITEM-05-003") {
    throw new Error("fixture identity");
  }

  const descriptorRows = assertArray(root.descriptors, "descriptors");
  const attachRows = assertArray(root.attachCases, "attachCases");
  const useDetachRows = assertArray(root.useDetachCases, "useDetachCases");
  const restartRows = assertArray(root.restartCases, "restartCases");
  const invalidRows = assertArray(root.invalidCases, "invalidCases");
  if (
    descriptorRows.length !== 4 ||
    attachRows.length !== 6 ||
    useDetachRows.length !== 6 ||
    restartRows.length !== 2 ||
    invalidRows.length !== 12
  ) {
    throw new Error("fixture counts");
  }

  const descriptorRecords = assertRowKeys(
    descriptorRows,
    "descriptorId",
    Object.freeze({
      "product-base": ["descriptorId", "kind", "key", "version", "fingerprint", "expectedBindingFingerprint"],
      "output-kind-drift": ["descriptorId", "kind", "key", "version", "fingerprint", "expectedBindingFingerprint"],
      "product-version-drift": ["descriptorId", "kind", "key", "version", "fingerprint", "expectedBindingFingerprint"],
      "product-fingerprint-drift": ["descriptorId", "kind", "key", "version", "fingerprint", "expectedBindingFingerprint"],
    }),
    "descriptors",
  );
  assertOrderedIds(descriptorRows, "descriptorId", DESCRIPTOR_IDS, "descriptors");

  const attachRecords = assertRowKeys(
    attachRows,
    "caseId",
    Object.freeze({
      "product-same-callback": ["caseId", "descriptorId", "runtimeInstanceId", "firstCallbackLabel", "retryCallbackLabel", "relation", "expected", "expectedReceiptDigest"],
      "output-same-callback": ["caseId", "descriptorId", "runtimeInstanceId", "firstCallbackLabel", "retryCallbackLabel", "relation", "expected", "expectedReceiptDigest"],
      "product-different-callback": ["caseId", "descriptorId", "runtimeInstanceId", "firstCallbackLabel", "retryCallbackLabel", "relation", "expected"],
      "kind-drift": ["caseId", "descriptorId", "retryDescriptorId", "runtimeInstanceId", "firstCallbackLabel", "retryCallbackLabel", "relation", "expected"],
      "version-drift": ["caseId", "descriptorId", "retryDescriptorId", "runtimeInstanceId", "firstCallbackLabel", "retryCallbackLabel", "relation", "expected"],
      "fingerprint-drift": ["caseId", "descriptorId", "retryDescriptorId", "runtimeInstanceId", "firstCallbackLabel", "retryCallbackLabel", "relation", "expected"],
    }),
    "attachCases",
  );
  assertOrderedIds(attachRows, "caseId", ATTACH_IDS, "attachCases");

  const useDetachRecords = assertRowKeys(
    useDetachRows,
    "caseId",
    Object.freeze({
      "product-two-resolves": ["caseId", "descriptorId", "runtimeInstanceId", "callbackLabel", "order", "expectedLeaseDigests"],
      "output-two-resolves": ["caseId", "descriptorId", "runtimeInstanceId", "callbackLabel", "order", "expectedLeaseDigests"],
      "product-resolve-then-detach": ["caseId", "descriptorId", "runtimeInstanceId", "callbackLabel", "order", "expectedLeaseDigests"],
      "product-detach-then-resolve": ["caseId", "descriptorId", "runtimeInstanceId", "callbackLabel", "order", "expectedLeaseDigests"],
      "product-aba": ["caseId", "descriptorId", "runtimeInstanceId", "callbackLabel", "reattachCallbackLabel", "order", "expectedLeaseDigests", "expectedNewReceiptDigest"],
      "output-aba": ["caseId", "descriptorId", "runtimeInstanceId", "callbackLabel", "reattachCallbackLabel", "order", "expectedLeaseDigests", "expectedNewReceiptDigest"],
    }),
    "useDetachCases",
  );
  assertOrderedIds(useDetachRows, "caseId", USE_DETACH_IDS, "useDetachCases");

  const restartRecords = assertRowKeys(
    restartRows,
    "caseId",
    Object.freeze({
      "restart-missing": ["caseId", "descriptorId", "oldRuntimeInstanceId", "newRuntimeInstanceId", "reattach", "callbackLabel", "expected"],
      "restart-reattach": ["caseId", "descriptorId", "oldRuntimeInstanceId", "newRuntimeInstanceId", "reattach", "callbackLabel", "expected", "expectedReceiptDigest", "expectedLeaseDigest"],
    }),
    "restartCases",
  );
  assertOrderedIds(restartRows, "caseId", RESTART_IDS, "restartCases");

  const invalidRecords = assertRowKeys(
    invalidRows,
    "caseId",
    Object.freeze({
      "wrapper-missing": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "wrapper-extra": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "wrapper-accessor": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "wrapper-inherited": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "wrapper-proxy-throw": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "ref-invalid": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "kind-invalid": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "key-invalid": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "version-invalid": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "fingerprint-invalid": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "callback-non-callable": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
      "receipt-digest-invalid": ["caseId", "target", "variant", "expectedCode", "expectedPath", "expectedPortCalls"],
    }),
    "invalidCases",
  );
  assertOrderedIds(invalidRows, "caseId", INVALID_IDS, "invalidCases");

  const descriptors = descriptorRecords.map((row) => {
    const kind = assertString(row.kind, "descriptor kind");
    const key = assertString(row.key, "descriptor key");
    const version = assertString(row.version, "descriptor version");
    const fingerprint = assertDigest(row.fingerprint, "descriptor fingerprint");
    const expectedBindingFingerprint = assertDigest(
      row.expectedBindingFingerprint,
      "descriptor binding",
    );
    if (kind !== "product_function_v1" && kind !== "output_only_v1") {
      throw new Error("fixture descriptor kind");
    }
    if (expectedBindingFingerprint !== oracleBindingFingerprint(kind, key, version, fingerprint)) {
      throw new Error("fixture binding oracle");
    }
    return row as FixtureDescriptor;
  });
  const descriptorById = new Map(descriptors.map((row) => [row.descriptorId, row]));

  const attachCases = attachRecords.map((row) => {
    const descriptor = descriptorById.get(assertString(row.descriptorId, "attach descriptor"));
    const runtimeInstanceId = assertRuntimeInstanceId(row.runtimeInstanceId, "attach runtime");
    const expected = assertString(row.expected, "attach expected");
    if (!descriptor || (expected !== "SUCCESS" && expected !== "VALIDATOR_DUPLICATE" && expected !== "VALIDATOR_FINGERPRINT_MISMATCH")) {
      throw new Error("fixture attach value");
    }
    if (expected === "SUCCESS") {
      const expectedReceiptDigest = assertDigest(row.expectedReceiptDigest, "attach receipt");
      if (
        expectedReceiptDigest !== oracleReceiptDigest(
          runtimeInstanceId,
          1n,
          BASE_REF,
          descriptor.key,
          descriptor.version,
          descriptor.expectedBindingFingerprint,
        )
      ) {
        throw new Error("fixture attach receipt oracle");
      }
    }
    return row as AttachCase;
  });

  const useDetachCases = useDetachRecords.map((row) => {
    const descriptor = descriptorById.get(assertString(row.descriptorId, "use descriptor"));
    const runtimeInstanceId = assertRuntimeInstanceId(row.runtimeInstanceId, "use runtime");
    const order = assertString(row.order, "use order");
    const leaseDigests = assertArray(row.expectedLeaseDigests, "use leases").map((value) =>
      assertDigest(value, "use lease"),
    );
    if (!descriptor || !["two-resolves", "resolve-then-detach", "detach-then-resolve", "aba"].includes(order)) {
      throw new Error("fixture use value");
    }
    const firstReceipt = oracleReceiptDigest(
      runtimeInstanceId,
      1n,
      BASE_REF,
      descriptor.key,
      descriptor.version,
      descriptor.expectedBindingFingerprint,
    );
    if (order === "two-resolves") {
      if (
        leaseDigests.length !== 2 ||
        leaseDigests[0] !== oracleLeaseDigest(runtimeInstanceId, firstReceipt, 1n, BASE_REF, descriptor.key, descriptor.version, descriptor.expectedBindingFingerprint) ||
        leaseDigests[1] !== oracleLeaseDigest(runtimeInstanceId, firstReceipt, 2n, BASE_REF, descriptor.key, descriptor.version, descriptor.expectedBindingFingerprint)
      ) {
        throw new Error("fixture two-resolves oracle");
      }
    } else if (order === "resolve-then-detach") {
      if (
        leaseDigests.length !== 1 ||
        leaseDigests[0] !== oracleLeaseDigest(runtimeInstanceId, firstReceipt, 1n, BASE_REF, descriptor.key, descriptor.version, descriptor.expectedBindingFingerprint)
      ) {
        throw new Error("fixture resolve-detach oracle");
      }
    } else if (order === "detach-then-resolve") {
      if (leaseDigests.length !== 0) {
        throw new Error("fixture detach-resolve oracle");
      }
    } else {
      const newReceipt = assertDigest(row.expectedNewReceiptDigest, "aba receipt");
      const expectedNewReceipt = oracleReceiptDigest(
        runtimeInstanceId,
        2n,
        BASE_REF,
        descriptor.key,
        descriptor.version,
        descriptor.expectedBindingFingerprint,
      );
      if (
        newReceipt !== expectedNewReceipt ||
        leaseDigests.length !== 1 ||
        leaseDigests[0] !== oracleLeaseDigest(runtimeInstanceId, newReceipt, 1n, BASE_REF, descriptor.key, descriptor.version, descriptor.expectedBindingFingerprint)
      ) {
        throw new Error("fixture aba oracle");
      }
    }
    return row as UseDetachCase;
  });

  const restartCases = restartRecords.map((row) => {
    const descriptor = descriptorById.get(assertString(row.descriptorId, "restart descriptor"));
    const newRuntimeInstanceId = assertRuntimeInstanceId(row.newRuntimeInstanceId, "restart new runtime");
    const reattach = row.reattach;
    if (!descriptor || typeof reattach !== "boolean") {
      throw new Error("fixture restart value");
    }
    if (reattach) {
      const receiptDigest = assertDigest(row.expectedReceiptDigest, "restart receipt");
      const expectedReceipt = oracleReceiptDigest(
        newRuntimeInstanceId,
        1n,
        BASE_REF,
        descriptor.key,
        descriptor.version,
        descriptor.expectedBindingFingerprint,
      );
      if (
        receiptDigest !== expectedReceipt ||
        assertDigest(row.expectedLeaseDigest, "restart lease") !== oracleLeaseDigest(newRuntimeInstanceId, receiptDigest, 1n, BASE_REF, descriptor.key, descriptor.version, descriptor.expectedBindingFingerprint)
      ) {
        throw new Error("fixture restart oracle");
      }
    }
    return row as RestartCase;
  });

  const invalidCases = invalidRecords.map((row) => {
    if (
      (row.target !== "attach" && row.target !== "detach") ||
      row.expectedCode !== "CONTRACT_INVALID" ||
      typeof row.expectedPath !== "string" ||
      row.expectedPortCalls !== 0
    ) {
      throw new Error("fixture invalid value");
    }
    return row as InvalidCase;
  });

  return Object.freeze({
    schemaVersion: 1 as const,
    fixtureId: "FX-ITEM-05-003" as const,
    descriptors: Object.freeze(descriptors),
    attachCases: Object.freeze(attachCases),
    useDetachCases: Object.freeze(useDetachCases),
    restartCases: Object.freeze(restartCases),
    invalidCases: Object.freeze(invalidCases),
  });
}

// The complete literal/closed-matrix oracle is established synchronously before
// either candidate module is loaded. Candidate output never produces expected data.
const FIXTURE = preflightFixture(JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as unknown);

const { createValidatorRegistryPortV1 } = await import(
  "../../src/function/adapters/validator-admin-registry.js"
);
const { createValidatorAttachmentLifecycleV1 } = await import(
  "../../src/function/core/application/validator-attachments.js"
);

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

type CallCounters = {
  productA: number;
  productB: number;
  outputA: number;
  outputB: number;
  propertyReads: number;
};

function createCallables(counters: CallCounters): Readonly<Record<CallbackLabel, SemanticValidatorCallableV1>> {
  const productA: SemanticValidatorCallableV1 = async () => {
    counters.productA += 1;
    return Object.freeze([]);
  };
  const productB: SemanticValidatorCallableV1 = async () => {
    counters.productB += 1;
    return Object.freeze([]);
  };
  const outputA: SemanticValidatorCallableV1 = async () => {
    counters.outputA += 1;
    return Object.freeze([]);
  };
  const outputB: SemanticValidatorCallableV1 = async () => {
    counters.outputB += 1;
    return Object.freeze([]);
  };
  Object.defineProperty(productA, PRIVATE_MARKER, {
    get() {
      counters.propertyReads += 1;
      throw new Error(PRIVATE_MARKER);
    },
    enumerable: false,
  });
  return Object.freeze({
    "product-a": productA,
    "product-b": productB,
    "output-a": outputA,
    "output-b": outputB,
  });
}

function descriptorMap(): ReadonlyMap<string, FixtureDescriptor> {
  return new Map(FIXTURE.descriptors.map((row) => [row.descriptorId, row]));
}

function toSemanticDescriptor(
  row: FixtureDescriptor,
): ContractSemanticValidatorDescriptor {
  return Object.freeze({
    kind: row.kind,
    key: row.key,
    version: row.version,
    fingerprint: row.fingerprint,
  });
}

type LifecycleBundle = Readonly<{
  lifecycle: ValidatorAttachmentLifecycleV1;
  port: ValidatorRegistryPortV1;
  counters: CallCounters;
  callables: Readonly<Record<CallbackLabel, SemanticValidatorCallableV1>>;
  attachCalls: { count: number };
  resolveCalls: { count: number };
  detachCalls: { count: number };
}>;

function createBundle(runtimeInstanceId: string): LifecycleBundle {
  const counters: CallCounters = {
    productA: 0,
    productB: 0,
    outputA: 0,
    outputB: 0,
    propertyReads: 0,
  };
  const callables = createCallables(counters);
  const item06 = createExecutableAttachmentRegistry<"contract", SemanticValidatorCallableV1>({
    runtimeInstanceId,
  });
  const attachCalls = { count: 0 };
  const resolveCalls = { count: 0 };
  const detachCalls = { count: 0 };
  const basePort = createValidatorRegistryPortV1(item06);
  const port: ValidatorRegistryPortV1 = Object.freeze({
    attach(input: Parameters<ValidatorRegistryPortV1["attach"]>[0]) {
      attachCalls.count += 1;
      return basePort.attach(input);
    },
    resolveUseLease(input: Parameters<ValidatorRegistryPortV1["resolveUseLease"]>[0]) {
      resolveCalls.count += 1;
      return basePort.resolveUseLease(input);
    },
    detach(input: Parameters<ValidatorRegistryPortV1["detach"]>[0]) {
      detachCalls.count += 1;
      return basePort.detach(input);
    },
  });
  const lifecycle = createValidatorAttachmentLifecycleV1(port);
  return Object.freeze({
    lifecycle,
    port,
    counters,
    callables,
    attachCalls,
    resolveCalls,
    detachCalls,
  });
}

function attachInput(
  contractRef: ExactRef<"contract">,
  descriptor: ContractSemanticValidatorDescriptor,
  callable: SemanticValidatorCallableV1,
): {
  contractRef: ExactRef<"contract">;
  descriptor: ContractSemanticValidatorDescriptor;
  validator: SemanticValidatorCallableV1;
} {
  return {
    contractRef,
    descriptor,
    validator: callable,
  };
}

const TEST_RECEIPT_DIGEST: `sha256:${string}` =
  "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TEST_LEASE_DIGEST: `sha256:${string}` =
  "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function fixtureRegistryDescriptor(): ValidatorRegistryDescriptorV1 {
  const row = descriptorMap().get("product-base");
  if (!row) {
    throw new Error("missing product-base fixture descriptor");
  }
  return Object.freeze({
    contractRef: BASE_REF,
    kind: row.kind,
    key: row.key,
    version: row.version,
    callbackFingerprint: row.fingerprint,
    bindingFingerprint: row.expectedBindingFingerprint,
  });
}

function fakeGenericDescriptor(freezeNestedRef = true): Readonly<{
  ref: ExactRef<"contract">;
  key: string;
  version: string;
  fingerprint: `sha256:${string}`;
}> {
  const descriptor = fixtureRegistryDescriptor();
  return Object.freeze({
    ref: (freezeNestedRef ? Object.freeze({
      kind: BASE_REF.kind,
      id: BASE_REF.id,
      revision: BASE_REF.revision,
    }) : {
      kind: BASE_REF.kind,
      id: BASE_REF.id,
      revision: BASE_REF.revision,
    }) as ExactRef<"contract">,
    key: descriptor.key,
    version: descriptor.version,
    fingerprint: descriptor.bindingFingerprint,
  });
}

function createPseudoSuccessRegistry(
  runtimeInstanceId: string,
  callable: SemanticValidatorCallableV1,
  freezeNestedRef = true,
): ExecutableAttachmentRegistry<"contract", SemanticValidatorCallableV1> {
  const descriptor = fakeGenericDescriptor(freezeNestedRef);
  const receipt = Object.freeze({
    descriptor,
    runtimeInstanceId,
    receiptDigest: TEST_RECEIPT_DIGEST,
  });
  const lease = Object.freeze({
    descriptor,
    runtimeInstanceId,
    attachmentReceiptDigest: TEST_RECEIPT_DIGEST,
    leaseDigest: TEST_LEASE_DIGEST,
    callback: callable,
  });
  return Object.freeze({
    attach() {
      return receipt;
    },
    resolveUseLease() {
      return lease;
    },
    detach() {},
  }) as unknown as ExecutableAttachmentRegistry<"contract", SemanticValidatorCallableV1>;
}

function createThrowingRegistry(
  error: unknown,
): ExecutableAttachmentRegistry<"contract", SemanticValidatorCallableV1> {
  return Object.freeze({
    attach() {
      throw error;
    },
    resolveUseLease() {
      throw error;
    },
    detach() {
      throw error;
    },
  }) as unknown as ExecutableAttachmentRegistry<"contract", SemanticValidatorCallableV1>;
}

function expectAttachmentError(
  run: () => unknown,
  expected: {
    code: ValidatorAttachmentError["code"];
    path?: string;
    contractRef?: ExactRef<"contract">;
  },
): ValidatorAttachmentError {
  try {
    run();
    expect.fail(`expected ${expected.code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    const err = error as ValidatorAttachmentError;
    expect(err.message).toBe(expected.code);
    expect(err.code).toBe(expected.code);
    expect(err.stack).toBeUndefined();
    expect(Object.isFrozen(err)).toBe(true);

    const enumerable = Object.keys(err).sort();
    if (expected.code === "CONTRACT_INVALID") {
      expect(enumerable).toEqual(["code", "issueRefs", "recovery", "retry"]);
      expect(err.retry).toBe("never");
      expect(err.recovery).toBe("fix_input");
      expect(err.issueRefs).toBeDefined();
      expect(err.issueRefs).toHaveLength(1);
      expect(err.issueRefs?.[0]?.code).toBe("CONTRACT_VALIDATOR_ATTACHMENT_INVALID");
      if (expected.path !== undefined) {
        expect(err.issueRefs?.[0]?.path).toBe(expected.path);
      }
      expect(err.contractRef).toBeUndefined();
    } else {
      expect(enumerable).toEqual(["code", "contractRef", "recovery", "retry"]);
      expect(err.issueRefs).toBeUndefined();
      expect(err.contractRef).toBeDefined();
      if (expected.contractRef) {
        expect(err.contractRef).toEqual(expected.contractRef);
      }
      expect(Object.isFrozen(err.contractRef)).toBe(true);
      if (expected.code === "VALIDATOR_MISSING" || expected.code === "VALIDATOR_FINGERPRINT_MISMATCH") {
        expect(err.retry).toBe("after_reattach");
        expect(err.recovery).toBe("reattach");
      } else if (expected.code === "VALIDATOR_DUPLICATE") {
        expect(err.retry).toBe("never");
        expect(err.recovery).toBe("reattach");
      } else {
        expect(err.retry).toBe("never");
        expect(err.recovery).toBe("contract_review");
      }
    }

    const serialized = JSON.stringify(err);
    expect(serialized).not.toContain(PRIVATE_MARKER);
    expect(serialized).not.toContain("stack");
    expect(err.name).toBe("Error");
    return err;
  }
  throw new Error("unreachable");
}

function expectFrozenReceipt(receipt: ValidatorAttachmentReceiptV1): void {
  expect(Object.isFrozen(receipt)).toBe(true);
  expect(Object.isFrozen(receipt.definitionRef)).toBe(true);
  expect(Object.isFrozen(receipt.descriptor)).toBe(true);
  expect(DIGEST_PATTERN.test(receipt.receiptDigest)).toBe(true);
}

function expectFrozenLease(lease: ValidatorAttachmentUseLeaseV1): void {
  expect(Object.isFrozen(lease)).toBe(true);
  expect(Object.isFrozen(lease.definitionRef)).toBe(true);
  expect(Object.isFrozen(lease.descriptor)).toBe(true);
  expect(DIGEST_PATTERN.test(lease.attachmentReceiptDigest)).toBe(true);
  expect(DIGEST_PATTERN.test(lease.leaseDigest)).toBe(true);
  expect(typeof lease.validator).toBe("function");
}

function zeroInvocation(counters: CallCounters): void {
  expect(counters.productA).toBe(0);
  expect(counters.productB).toBe(0);
  expect(counters.outputA).toBe(0);
  expect(counters.outputB).toBe(0);
  expect(counters.propertyReads).toBe(0);
}

// ---------------------------------------------------------------------------
// Oracle preflight on fixture literals
// ---------------------------------------------------------------------------

describe("FX-ITEM-05-003 independent oracle", () => {
  it("binding fingerprints match Node SHA oracle and are pairwise distinct", () => {
    const bindings = new Set<string>();
    for (const row of FIXTURE.descriptors) {
      const computed = oracleBindingFingerprint(
        row.kind,
        row.key,
        row.version,
        row.fingerprint,
      );
      expect(row.expectedBindingFingerprint).toBe(computed);
      bindings.add(computed);
    }
    expect(bindings.size).toBe(4);
  });

  it("attach SUCCESS receipt literals match generation-1 oracle", () => {
    const map = descriptorMap();
    for (const row of FIXTURE.attachCases) {
      if (row.expected !== "SUCCESS" || !row.expectedReceiptDigest) {
        continue;
      }
      const descriptor = map.get(row.descriptorId);
      expect(descriptor).toBeDefined();
      if (!descriptor) {
        continue;
      }
      const expected = oracleReceiptDigest(
        row.runtimeInstanceId,
        1n,
        BASE_REF,
        descriptor.key,
        descriptor.version,
        descriptor.expectedBindingFingerprint,
      );
      expect(row.expectedReceiptDigest).toBe(expected);
    }
  });

  it("use/detach lease literals match oracle sequences", () => {
    const map = descriptorMap();
    for (const row of FIXTURE.useDetachCases) {
      const descriptor = map.get(row.descriptorId);
      expect(descriptor).toBeDefined();
      if (!descriptor) {
        continue;
      }
      if (row.order === "two-resolves") {
        const receipt = oracleReceiptDigest(
          row.runtimeInstanceId,
          1n,
          BASE_REF,
          descriptor.key,
          descriptor.version,
          descriptor.expectedBindingFingerprint,
        );
        expect(row.expectedLeaseDigests[0]).toBe(
          oracleLeaseDigest(
            row.runtimeInstanceId,
            receipt,
            1n,
            BASE_REF,
            descriptor.key,
            descriptor.version,
            descriptor.expectedBindingFingerprint,
          ),
        );
        expect(row.expectedLeaseDigests[1]).toBe(
          oracleLeaseDigest(
            row.runtimeInstanceId,
            receipt,
            2n,
            BASE_REF,
            descriptor.key,
            descriptor.version,
            descriptor.expectedBindingFingerprint,
          ),
        );
      }
      if (row.order === "aba" && row.expectedNewReceiptDigest) {
        const gen2 = oracleReceiptDigest(
          row.runtimeInstanceId,
          2n,
          BASE_REF,
          descriptor.key,
          descriptor.version,
          descriptor.expectedBindingFingerprint,
        );
        expect(row.expectedNewReceiptDigest).toBe(gen2);
        expect(row.expectedLeaseDigests[0]).toBe(
          oracleLeaseDigest(
            row.runtimeInstanceId,
            gen2,
            1n,
            BASE_REF,
            descriptor.key,
            descriptor.version,
            descriptor.expectedBindingFingerprint,
          ),
        );
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Attach matrix
// ---------------------------------------------------------------------------

describe("validator attachment lifecycle", () => {
  it("product and output happy attach/resolve keep callable identity and zero invocations", () => {
    const map = descriptorMap();
    const product = map.get("product-base");
    const output = map.get("output-kind-drift");
    expect(product && output).toBeTruthy();
    if (!product || !output) {
      return;
    }

    // Kinds share slot key (ref+key); each kind is exercised on its own registry.
    const productBundle = createBundle("runtime-fixture-a");
    const productReceipt = productBundle.lifecycle.attachValidator(
      attachInput(
        BASE_REF,
        toSemanticDescriptor(product),
        productBundle.callables["product-a"],
      ) as never,
    );
    expectFrozenReceipt(productReceipt);
    expect(productReceipt.receiptDigest).toBe(
      "sha256:b7766d8de1e418f6c9015302a1c19cfeaa4d6cc880541cb95b02fc6232fe87fe",
    );
    expect(productReceipt.attachedAtRuntimeInstanceId).toBe("runtime-fixture-a");
    expect(productReceipt.descriptor.fingerprint).toBe(product.fingerprint);
    expect(productReceipt.descriptor.kind).toBe("product_function_v1");

    const productLease = productBundle.lifecycle.resolveUseLease({
      contractRef: BASE_REF,
      descriptor: toSemanticDescriptor(product),
    });
    expectFrozenLease(productLease);
    expect(productLease.validator).toBe(productBundle.callables["product-a"]);
    expect(productLease.leaseDigest).toBe(
      "sha256:82d53cdc7b0f875039075ccc31c146a3fc6356e49dd2ade9f8c70447d5a51b80",
    );

    const outputBundle = createBundle("runtime-fixture-a");
    const outputReceipt = outputBundle.lifecycle.attachValidator(
      attachInput(
        BASE_REF,
        toSemanticDescriptor(output),
        outputBundle.callables["output-a"],
      ) as never,
    );
    expect(outputReceipt.receiptDigest).toBe(
      "sha256:4fc6c3e1438dc69c80f3a93c99ef0424836aff03918dede7b9fa36cc742cee53",
    );
    const outputLease = outputBundle.lifecycle.resolveUseLease({
      contractRef: BASE_REF,
      descriptor: toSemanticDescriptor(output),
    });
    expect(outputLease.validator).toBe(outputBundle.callables["output-a"]);

    const callbackTraps = {
      get: 0,
      ownKeys: 0,
      getOwnPropertyDescriptor: 0,
      getPrototypeOf: 0,
      isExtensible: 0,
      preventExtensions: 0,
      apply: 0,
    };
    const callbackTarget: SemanticValidatorCallableV1 = async () => Object.freeze([]);
    const opaqueCallable = new Proxy(callbackTarget, {
      get() {
        callbackTraps.get += 1;
        throw new Error(PRIVATE_MARKER);
      },
      ownKeys() {
        callbackTraps.ownKeys += 1;
        throw new Error(PRIVATE_MARKER);
      },
      getOwnPropertyDescriptor() {
        callbackTraps.getOwnPropertyDescriptor += 1;
        throw new Error(PRIVATE_MARKER);
      },
      getPrototypeOf() {
        callbackTraps.getPrototypeOf += 1;
        throw new Error(PRIVATE_MARKER);
      },
      isExtensible() {
        callbackTraps.isExtensible += 1;
        throw new Error(PRIVATE_MARKER);
      },
      preventExtensions() {
        callbackTraps.preventExtensions += 1;
        throw new Error(PRIVATE_MARKER);
      },
      apply() {
        callbackTraps.apply += 1;
        throw new Error(PRIVATE_MARKER);
      },
    }) as SemanticValidatorCallableV1;
    const opaqueBundle = createBundle("runtime-fixture-a");
    opaqueBundle.lifecycle.attachValidator(
      attachInput(BASE_REF, toSemanticDescriptor(product), opaqueCallable) as never,
    );
    const opaqueLease = opaqueBundle.lifecycle.resolveUseLease({
      contractRef: BASE_REF,
      descriptor: toSemanticDescriptor(product),
    });
    expect(opaqueLease.validator).toBe(opaqueCallable);
    expect(Object.isExtensible(callbackTarget)).toBe(true);
    expect(callbackTraps).toEqual({
      get: 0,
      ownKeys: 0,
      getOwnPropertyDescriptor: 0,
      getPrototypeOf: 0,
      isExtensible: 0,
      preventExtensions: 0,
      apply: 0,
    });

    zeroInvocation(productBundle.counters);
    zeroInvocation(outputBundle.counters);
    zeroInvocation(opaqueBundle.counters);
  });

  it("fixture attachCases: same callback retry, different callback, and single-field drifts", () => {
    const map = descriptorMap();
    for (const row of FIXTURE.attachCases) {
      const firstDescriptor = map.get(row.descriptorId);
      expect(firstDescriptor).toBeDefined();
      if (!firstDescriptor) {
        continue;
      }
      const retryDescriptor = map.get(row.retryDescriptorId ?? row.descriptorId);
      expect(retryDescriptor).toBeDefined();
      if (!retryDescriptor) {
        continue;
      }
      const bundle = createBundle(row.runtimeInstanceId);
      const first = bundle.lifecycle.attachValidator(
        attachInput(
          BASE_REF,
          toSemanticDescriptor(firstDescriptor),
          bundle.callables[row.firstCallbackLabel],
        ) as never,
      );
      expectFrozenReceipt(first);

      if (row.expected === "SUCCESS") {
        const retry = bundle.lifecycle.attachValidator(
          attachInput(
            BASE_REF,
            toSemanticDescriptor(retryDescriptor),
            bundle.callables[row.retryCallbackLabel],
          ) as never,
        );
        expect(retry.receiptDigest).toBe(first.receiptDigest);
        expect(retry.receiptDigest).toBe(row.expectedReceiptDigest);
        const lease = bundle.lifecycle.resolveUseLease({
          contractRef: BASE_REF,
          descriptor: toSemanticDescriptor(firstDescriptor),
        });
        expect(lease.validator).toBe(bundle.callables[row.firstCallbackLabel]);
      } else {
        expectAttachmentError(
          () =>
            bundle.lifecycle.attachValidator(
              attachInput(
                BASE_REF,
                toSemanticDescriptor(retryDescriptor),
                bundle.callables[row.retryCallbackLabel],
              ) as never,
            ),
          { code: row.expected, contractRef: BASE_REF },
        );
        const lease = bundle.lifecycle.resolveUseLease({
          contractRef: BASE_REF,
          descriptor: toSemanticDescriptor(firstDescriptor),
        });
        expect(lease.validator).toBe(bundle.callables[row.firstCallbackLabel]);
      }
      zeroInvocation(bundle.counters);
    }
  });

  it("reverse object insertion order does not change binding or receipt", () => {
    const map = descriptorMap();
    const product = map.get("product-base");
    expect(product).toBeDefined();
    if (!product) {
      return;
    }
    const bundle = createBundle("runtime-fixture-a");
    const descriptor = toSemanticDescriptor(product);
    const reversedDescriptor = {
      fingerprint: descriptor.fingerprint,
      version: descriptor.version,
      key: descriptor.key,
      kind: descriptor.kind,
    };
    const reversedRef = {
      revision: BASE_REF.revision,
      id: BASE_REF.id,
      kind: BASE_REF.kind,
    };
    const receipt = bundle.lifecycle.attachValidator({
      validator: bundle.callables["product-a"],
      descriptor: reversedDescriptor,
      contractRef: reversedRef,
    } as never);
    expect(receipt.receiptDigest).toBe(
      "sha256:b7766d8de1e418f6c9015302a1c19cfeaa4d6cc880541cb95b02fc6232fe87fe",
    );
    zeroInvocation(bundle.counters);
  });

  it("fixture useDetachCases: two resolves, resolve/detach order, and receipt-guarded ABA", () => {
    const map = descriptorMap();
    for (const row of FIXTURE.useDetachCases) {
      const descriptorRow = map.get(row.descriptorId);
      expect(descriptorRow).toBeDefined();
      if (!descriptorRow) {
        continue;
      }
      const descriptor = toSemanticDescriptor(descriptorRow);
      const bundle = createBundle(row.runtimeInstanceId);
      const receipt = bundle.lifecycle.attachValidator(
        attachInput(BASE_REF, descriptor, bundle.callables[row.callbackLabel]) as never,
      );

      if (row.order === "two-resolves") {
        const lease1 = bundle.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor });
        const lease2 = bundle.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor });
        expect(lease1.leaseDigest).toBe(row.expectedLeaseDigests[0]);
        expect(lease2.leaseDigest).toBe(row.expectedLeaseDigests[1]);
        expect(lease1.leaseDigest).not.toBe(lease2.leaseDigest);
        expect(lease1.validator).toBe(bundle.callables[row.callbackLabel]);
        expect(lease2.validator).toBe(bundle.callables[row.callbackLabel]);
      }

      if (row.order === "resolve-then-detach") {
        const lease = bundle.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor });
        expect(lease.leaseDigest).toBe(row.expectedLeaseDigests[0]);
        const oldValidator = lease.validator;
        bundle.lifecycle.detach({
          contractRef: BASE_REF,
          descriptor,
          expectedAttachmentReceiptDigest: receipt.receiptDigest,
        });
        expect(lease.validator).toBe(oldValidator);
        expectAttachmentError(
          () => bundle.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor }),
          { code: "VALIDATOR_MISSING", contractRef: BASE_REF },
        );
      }

      if (row.order === "detach-then-resolve") {
        bundle.lifecycle.detach({
          contractRef: BASE_REF,
          descriptor,
          expectedAttachmentReceiptDigest: receipt.receiptDigest,
        });
        expectAttachmentError(
          () => bundle.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor }),
          { code: "VALIDATOR_MISSING", contractRef: BASE_REF },
        );
      }

      if (row.order === "aba") {
        const reattachLabel = row.reattachCallbackLabel;
        expect(reattachLabel).toBeDefined();
        if (!reattachLabel) {
          continue;
        }
        const oldReceiptDigest = receipt.receiptDigest;
        bundle.lifecycle.detach({
          contractRef: BASE_REF,
          descriptor,
          expectedAttachmentReceiptDigest: oldReceiptDigest,
        });
        const newReceipt = bundle.lifecycle.attachValidator(
          attachInput(BASE_REF, descriptor, bundle.callables[reattachLabel]) as never,
        );
        expect(newReceipt.receiptDigest).toBe(row.expectedNewReceiptDigest);
        expectAttachmentError(
          () =>
            bundle.lifecycle.detach({
              contractRef: BASE_REF,
              descriptor,
              expectedAttachmentReceiptDigest: oldReceiptDigest,
            }),
          { code: "VALIDATOR_FINGERPRINT_MISMATCH", contractRef: BASE_REF },
        );
        const lease = bundle.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor });
        expect(lease.validator).toBe(bundle.callables[reattachLabel]);
        expect(lease.attachmentReceiptDigest).toBe(newReceipt.receiptDigest);
        expect(lease.leaseDigest).toBe(row.expectedLeaseDigests[0]);
      }

      zeroInvocation(bundle.counters);
    }
  });

  it("restartCases: new registry missing then exact reattach on new runtime", () => {
    const map = descriptorMap();
    for (const row of FIXTURE.restartCases) {
      const descriptorRow = map.get(row.descriptorId);
      expect(descriptorRow).toBeDefined();
      if (!descriptorRow) {
        continue;
      }
      const descriptor = toSemanticDescriptor(descriptorRow);
      const oldBundle = createBundle(row.oldRuntimeInstanceId);
      oldBundle.lifecycle.attachValidator(
        attachInput(BASE_REF, descriptor, oldBundle.callables[row.callbackLabel]) as never,
      );

      const newBundle = createBundle(row.newRuntimeInstanceId);
      if (!row.reattach) {
        expectAttachmentError(
          () => newBundle.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor }),
          { code: "VALIDATOR_MISSING", contractRef: BASE_REF },
        );
      } else {
        const receipt = newBundle.lifecycle.attachValidator(
          attachInput(BASE_REF, descriptor, newBundle.callables[row.callbackLabel]) as never,
        );
        expect(receipt.attachedAtRuntimeInstanceId).toBe(row.newRuntimeInstanceId);
        expect(receipt.receiptDigest).toBe(row.expectedReceiptDigest);
        const lease = newBundle.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor });
        expect(lease.attachedAtRuntimeInstanceId).toBe(row.newRuntimeInstanceId);
        expect(lease.leaseDigest).toBe(row.expectedLeaseDigest);
        expect(lease.validator).toBe(newBundle.callables[row.callbackLabel]);
      }
      zeroInvocation(oldBundle.counters);
      zeroInvocation(newBundle.counters);
    }
  });

  it("invalidCases and supplemental class/symbol/undefined traps keep port calls at 0", () => {
    const map = descriptorMap();
    const product = map.get("product-base");
    expect(product).toBeDefined();
    if (!product) {
      return;
    }
    const descriptor = toSemanticDescriptor(product);

    for (const row of FIXTURE.invalidCases) {
      const bundle = createBundle("runtime-fixture-a");
      const validCallable = bundle.callables["product-a"];

      if (row.variant === "wrapper-missing") {
        expectAttachmentError(
          () =>
            bundle.lifecycle.attachValidator({
              contractRef: BASE_REF,
              descriptor,
            } as never),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "wrapper-extra") {
        expectAttachmentError(
          () =>
            bundle.lifecycle.attachValidator({
              contractRef: BASE_REF,
              descriptor,
              validator: validCallable,
              extra: true,
            } as never),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "wrapper-accessor") {
        const input: Record<string, unknown> = {
          contractRef: BASE_REF,
          descriptor,
        };
        Object.defineProperty(input, "validator", {
          get() {
            return validCallable;
          },
          enumerable: true,
        });
        expectAttachmentError(
          () => bundle.lifecycle.attachValidator(input as never),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "wrapper-inherited") {
        const proto = {
          contractRef: BASE_REF,
          descriptor,
          validator: validCallable,
        };
        const input = Object.create(proto) as object;
        expectAttachmentError(
          () => bundle.lifecycle.attachValidator(input as never),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "wrapper-proxy-throw") {
        const input = new Proxy(
          {},
          {
            ownKeys() {
              throw new Error(PRIVATE_MARKER);
            },
            getOwnPropertyDescriptor() {
              throw new Error(PRIVATE_MARKER);
            },
          },
        );
        expectAttachmentError(
          () => bundle.lifecycle.attachValidator(input as never),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "ref-invalid") {
        expectAttachmentError(
          () =>
            bundle.lifecycle.attachValidator(
              attachInput(
                { kind: "model", id: "x", revision: 1 } as never,
                descriptor,
                validCallable,
              ) as never,
            ),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "kind-invalid") {
        expectAttachmentError(
          () =>
            bundle.lifecycle.attachValidator(
              attachInput(
                BASE_REF,
                { ...descriptor, kind: "unknown_kind" as never },
                validCallable,
              ) as never,
            ),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "key-invalid") {
        expectAttachmentError(
          () =>
            bundle.lifecycle.attachValidator(
              attachInput(BASE_REF, { ...descriptor, key: "" }, validCallable) as never,
            ),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "version-invalid") {
        expectAttachmentError(
          () =>
            bundle.lifecycle.attachValidator(
              attachInput(BASE_REF, { ...descriptor, version: "" }, validCallable) as never,
            ),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "fingerprint-invalid") {
        expectAttachmentError(
          () =>
            bundle.lifecycle.attachValidator(
              attachInput(
                BASE_REF,
                { ...descriptor, fingerprint: "sha256:ABCDEF" as never },
                validCallable,
              ) as never,
            ),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "callback-non-callable") {
        expectAttachmentError(
          () =>
            bundle.lifecycle.attachValidator({
              contractRef: BASE_REF,
              descriptor,
              validator: { validate() { return []; } },
            } as never),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else if (row.variant === "receipt-digest-invalid") {
        expectAttachmentError(
          () =>
            bundle.lifecycle.detach({
              contractRef: BASE_REF,
              descriptor,
              expectedAttachmentReceiptDigest: "not-a-digest" as never,
            }),
          { code: "CONTRACT_INVALID", path: row.expectedPath },
        );
      } else {
        expect.fail(`unhandled variant ${row.variant}`);
      }

      expect(bundle.attachCalls.count).toBe(0);
      expect(bundle.resolveCalls.count).toBe(0);
      expect(bundle.detachCalls.count).toBe(0);
      zeroInvocation(bundle.counters);
    }

    // Supplemental: class instance, symbol key, explicit undefined
    const bundle = createBundle("runtime-fixture-a");
    class Wrapper {
      contractRef = BASE_REF;
      descriptor = descriptor;
      validator = bundle.callables["product-a"];
    }
    expectAttachmentError(
      () => bundle.lifecycle.attachValidator(new Wrapper() as never),
      { code: "CONTRACT_INVALID" },
    );
    expectAttachmentError(
      () =>
        bundle.lifecycle.attachValidator({
          contractRef: BASE_REF,
          descriptor,
          validator: bundle.callables["product-a"],
          [Symbol("x")]: 1,
        } as never),
      { code: "CONTRACT_INVALID" },
    );
    expectAttachmentError(
      () =>
        bundle.lifecycle.attachValidator({
          contractRef: BASE_REF,
          descriptor,
          validator: undefined,
        } as never),
      { code: "CONTRACT_INVALID", path: "/validator" },
    );
    expect(bundle.attachCalls.count).toBe(0);
    zeroInvocation(bundle.counters);

    const accessorRef = { kind: "contract", revision: 7 } as Record<string, unknown>;
    Object.defineProperty(accessorRef, "id", {
      enumerable: true,
      get(): never { throw new Error(PRIVATE_MARKER); },
    });
    const strictRefs: readonly unknown[] = [
      { kind: "contract", id: "", revision: 7 },
      { kind: "contract", id: "bad/id", revision: 7 },
      { kind: "contract", id: "bad\ud800", revision: 7 },
      accessorRef,
      { kind: "contract", id: "validator.fixture", revision: 7, extra: true },
    ];
    for (const contractRef of strictRefs) {
      const strictBundle = createBundle("runtime-fixture-a");
      expectAttachmentError(
        () => strictBundle.lifecycle.attachValidator(attachInput(
          contractRef as never,
          descriptor,
          strictBundle.callables["product-a"],
        ) as never),
        { code: "CONTRACT_INVALID", path: "/contractRef" },
      );
      expect(strictBundle.attachCalls.count).toBe(0);
      expect(strictBundle.resolveCalls.count).toBe(0);
      expect(strictBundle.detachCalls.count).toBe(0);
      zeroInvocation(strictBundle.counters);
    }
  });

  it("two contract refs and two runtimes stay isolated with serial-equivalent results", () => {
    const map = descriptorMap();
    const product = map.get("product-base");
    expect(product).toBeDefined();
    if (!product) {
      return;
    }
    const descriptor = toSemanticDescriptor(product);

    const runtimeA = createBundle("runtime-fixture-a");
    const receiptA1 = runtimeA.lifecycle.attachValidator(
      attachInput(BASE_REF, descriptor, runtimeA.callables["product-a"]) as never,
    );
    const receiptA2 = runtimeA.lifecycle.attachValidator(
      attachInput(ALT_REF, descriptor, runtimeA.callables["product-b"]) as never,
    );
    expect(receiptA1.receiptDigest).not.toBe(receiptA2.receiptDigest);
    const leaseA1 = runtimeA.lifecycle.resolveUseLease({
      contractRef: BASE_REF,
      descriptor,
    });
    const leaseA2 = runtimeA.lifecycle.resolveUseLease({
      contractRef: ALT_REF,
      descriptor,
    });
    expect(leaseA1.validator).toBe(runtimeA.callables["product-a"]);
    expect(leaseA2.validator).toBe(runtimeA.callables["product-b"]);

    const runtimeB = createBundle("runtime-fixture-b");
    expectAttachmentError(
      () => runtimeB.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor }),
      { code: "VALIDATOR_MISSING", contractRef: BASE_REF },
    );
    const receiptB = runtimeB.lifecycle.attachValidator(
      attachInput(BASE_REF, descriptor, runtimeB.callables["product-a"]) as never,
    );
    expect(receiptB.attachedAtRuntimeInstanceId).toBe("runtime-fixture-b");
    expect(receiptB.receiptDigest).toBe(
      "sha256:ee88bab280d98fd70ba82ee301a35c22da329a544cbea6819a8259dd61de00cb",
    );

    zeroInvocation(runtimeA.counters);
    zeroInvocation(runtimeB.counters);
  });

  it("projects only accepted AdminError failures and never invokes callables", () => {
    const map = descriptorMap();
    const product = map.get("product-base");
    expect(product).toBeDefined();
    if (!product) {
      return;
    }
    const bundle = createBundle("runtime-fixture-a");
    const descriptor = toSemanticDescriptor(product);
    const codes = new Set<string>();
    const capture = (run: () => unknown): void => {
      try {
        run();
      } catch (error) {
        codes.add((error as ValidatorAttachmentError).code);
      }
    };
    capture(() =>
      bundle.lifecycle.attachValidator({
        contractRef: BASE_REF,
        descriptor,
      } as never),
    );
    capture(() =>
      bundle.lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor }),
    );
    bundle.lifecycle.attachValidator(
      attachInput(BASE_REF, descriptor, bundle.callables["product-a"]) as never,
    );
    capture(() =>
      bundle.lifecycle.attachValidator(
        attachInput(BASE_REF, descriptor, bundle.callables["product-b"]) as never,
      ),
    );
    expect(codes.has("VALIDATOR_THREW")).toBe(false);
    expect(codes.has("VALIDATOR_TIMEOUT")).toBe(false);

    const acceptedFaults: readonly Readonly<{
      code: AdminErrorCode;
      expected: ValidatorAttachmentError["code"];
    }>[] = Object.freeze([
      Object.freeze({ code: "ATTACHMENT_MISSING", expected: "VALIDATOR_MISSING" }),
      Object.freeze({ code: "ATTACHMENT_MISMATCH", expected: "VALIDATOR_FINGERPRINT_MISMATCH" }),
      Object.freeze({ code: "ATTACHMENT_DUPLICATE", expected: "VALIDATOR_DUPLICATE" }),
    ]);
    for (const row of acceptedFaults) {
      const raw = createAdminError({ code: row.code });
      const lifecycle = createValidatorAttachmentLifecycleV1(
        createValidatorRegistryPortV1(createThrowingRegistry(raw)),
      );
      const projected = expectAttachmentError(
        () =>
          lifecycle.attachValidator(
            attachInput(BASE_REF, descriptor, bundle.callables["product-a"]) as never,
          ),
        { code: row.expected, contractRef: BASE_REF },
      );
      expect(projected).not.toBe(raw);
    }

    const accessorSpoof = Object.create(Error.prototype);
    Object.defineProperty(accessorSpoof, "code", {
      get() {
        throw new Error(PRIVATE_MARKER);
      },
      enumerable: true,
    });
    Object.freeze(accessorSpoof);
    const proxySpoof = new Proxy(Object.freeze(new Error("ATTACHMENT_MISSING")), {
      getPrototypeOf() {
        throw new Error(PRIVATE_MARKER);
      },
    });
    const rejectedThrows: readonly unknown[] = Object.freeze([
      Object.freeze({
        code: "ATTACHMENT_MISSING",
        retry: "after_refresh",
        recovery: "reattach",
      }),
      Object.freeze(new Error("ATTACHMENT_MISSING")),
      accessorSpoof,
      proxySpoof,
      createAdminError({ code: "ADMIN_INPUT_INVALID" }),
      createAdminError({ code: "CONTRACT_MISMATCH" }),
      createAdminError({ code: "ATTACHMENT_MISSING", kind: "contract" }),
    ]);
    for (const raw of rejectedThrows) {
      const lifecycle = createValidatorAttachmentLifecycleV1(
        createValidatorRegistryPortV1(createThrowingRegistry(raw)),
      );
      const projected = expectAttachmentError(
        () =>
          lifecycle.attachValidator(
            attachInput(BASE_REF, descriptor, bundle.callables["product-a"]) as never,
          ),
        { code: "CONTRACT_MISMATCH", contractRef: BASE_REF },
      );
      expect(projected).not.toBe(raw);
    }

    const malformedRuntimeIds = Object.freeze([
      "",
      " ",
      "运行时",
      `r${"x".repeat(256)}`,
    ]);
    for (const runtimeInstanceId of malformedRuntimeIds) {
      const lifecycle = createValidatorAttachmentLifecycleV1(
        createValidatorRegistryPortV1(
          createPseudoSuccessRegistry(runtimeInstanceId, bundle.callables["product-a"]),
        ),
      );
      expectAttachmentError(
        () =>
          lifecycle.attachValidator(
            attachInput(BASE_REF, descriptor, bundle.callables["product-a"]) as never,
          ),
        { code: "CONTRACT_MISMATCH", contractRef: BASE_REF },
      );
      expectAttachmentError(
        () => lifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor }),
        { code: "CONTRACT_MISMATCH", contractRef: BASE_REF },
      );
    }

    const unfrozenRefLifecycle = createValidatorAttachmentLifecycleV1(
      createValidatorRegistryPortV1(
        createPseudoSuccessRegistry(
          "runtime-fixture-a",
          bundle.callables["product-a"],
          false,
        ),
      ),
    );
    expectAttachmentError(
      () => unfrozenRefLifecycle.attachValidator(
        attachInput(BASE_REF, descriptor, bundle.callables["product-a"]) as never,
      ),
      { code: "CONTRACT_MISMATCH", contractRef: BASE_REF },
    );
    expectAttachmentError(
      () => unfrozenRefLifecycle.resolveUseLease({ contractRef: BASE_REF, descriptor }),
      { code: "CONTRACT_MISMATCH", contractRef: BASE_REF },
    );

    zeroInvocation(bundle.counters);
  });

  it("production sources own resolution context types and avoid second registry state", () => {
    const portSource = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../src/function/core/ports/validator-registry.ts"),
      "utf8",
    );
    const adapterSource = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../src/function/adapters/validator-admin-registry.ts"),
      "utf8",
    );
    const appSource = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "../../src/function/core/application/validator-attachments.ts",
      ),
      "utf8",
    );
    const testSource = readFileSync(fileURLToPath(import.meta.url), "utf8");
    expect(portSource).toContain("SemanticValidationResolutionContextV1");
    expect(portSource).toContain("schemaVersion");
    expect(portSource).toContain("resolutionReceiptDigest");
    expect(adapterSource).toContain("createAdminError");
    expect(adapterSource).toContain("RUNTIME_INSTANCE_ID_PATTERN");
    expect(adapterSource).not.toContain('Reflect.get(error, "code")');
    expect(portSource).not.toContain("modelResolution:");
    expect(portSource).not.toContain("new Map");
    expect(adapterSource).not.toContain("new Map");
    expect(appSource).not.toContain("new Map");
    expect(appSource).not.toContain("WeakMap");
    expect(portSource).not.toContain("createExecutableAttachmentRegistry(");
    expect(adapterSource).not.toContain("createExecutableAttachmentRegistry(");
    expect(appSource).not.toContain("createExecutableAttachmentRegistry(");
    expect(portSource).not.toContain("VALIDATOR_THREW");
    expect(adapterSource).not.toContain("VALIDATOR_THREW");
    expect(appSource).not.toContain("VALIDATOR_THREW");
    expect(portSource).not.toContain("VALIDATOR_TIMEOUT");
    expect(adapterSource).not.toContain("VALIDATOR_TIMEOUT");
    expect(appSource).not.toContain("VALIDATOR_TIMEOUT");
    expect(testSource.indexOf("const FIXTURE = preflightFixture")).toBeGreaterThanOrEqual(0);
    expect(testSource.indexOf("const { createValidatorRegistryPortV1 } = await import(")).toBeGreaterThan(
      testSource.indexOf("const FIXTURE = preflightFixture"),
    );
  });
});
