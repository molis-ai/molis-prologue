import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  createExecutableAttachmentRegistry,
  type AttachmentDigest,
  type AttachmentReceipt,
  type AttachmentUseLease,
  type ExecutableAttachmentDescriptor,
  type ExecutableAttachmentRegistry,
} from "../../src/admin/core/application/attachment-registry.js";
import type { AdminError } from "../../src/admin/core/domain/errors.js";

// ---------------------------------------------------------------------------
// Fixture types (closed schema from WO §7.1)
// ---------------------------------------------------------------------------

type CallbackLabel = "callback-a" | "callback-b";

type FixtureDescriptor = Readonly<{
  readonly descriptorId: string;
  readonly kind: "synthetic-executable";
  readonly id: string;
  readonly revision: number;
  readonly key: string;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
}>;

type AttachCase = Readonly<{
  readonly caseId: string;
  readonly runtimeInstanceId: string;
  readonly firstDescriptorId: string;
  readonly retryDescriptorId: string;
  readonly firstCallbackLabel: CallbackLabel;
  readonly retryCallbackLabel: CallbackLabel;
  readonly relation: "same" | "different-callback" | "version-drift" | "fingerprint-drift";
  readonly expected: "SUCCESS" | "ATTACHMENT_DUPLICATE" | "ATTACHMENT_MISMATCH";
  readonly expectedReceiptDigest?: `sha256:${string}`;
}>;

type LeaseDetachCase = Readonly<{
  readonly caseId: string;
  readonly runtimeInstanceId: string;
  readonly descriptorId: string;
  readonly initialCallbackLabel: CallbackLabel;
  readonly reattachCallbackLabel?: CallbackLabel;
  readonly order:
    | "resolve-then-detach"
    | "detach-then-resolve"
    | "detach-reattach-old-detach"
    | "two-resolves";
  readonly expectedResolveResults: readonly ("SUCCESS" | "ATTACHMENT_MISSING")[];
  readonly expectedDetachResults: readonly ("SUCCESS" | "ATTACHMENT_MISMATCH")[];
  readonly expectedLeaseDigests: readonly `sha256:${string}`[];
}>;

type RestartCase = Readonly<{
  readonly caseId: string;
  readonly descriptorId: string;
  readonly oldRuntimeInstanceId: string;
  readonly newRuntimeInstanceId: string;
  readonly reattach: boolean;
  readonly callbackLabel: CallbackLabel;
  readonly expected: "ATTACHMENT_MISSING" | "SUCCESS";
}>;

type InvalidVariant =
  | "extra-key"
  | "accessor"
  | "inherited"
  | "proxy-throw"
  | "ref-kind-accessor"
  | "ref-kind-non-enumerable"
  | "ref-kind-proxy-throw"
  | "runtime-id-shape"
  | "ref-shape"
  | "key-empty"
  | "key-over-max"
  | "key-control"
  | "version-empty"
  | "version-over-max"
  | "fingerprint-uppercase"
  | "fingerprint-shape"
  | "receipt-digest-shape"
  | "callback-non-callable"
  | "stale-receipt"
  | "private-marker";

type InvalidCase = Readonly<{
  readonly caseId: string;
  readonly target: "factory" | "attach" | "resolve" | "detach" | "descriptor" | "callback";
  readonly variant: InvalidVariant;
  readonly expectedCode: "ADMIN_INPUT_INVALID" | "ATTACHMENT_MISMATCH";
  readonly expectedSlotDelta: 0;
  readonly expectedGenerationDelta: 0;
  readonly expectedLeaseDelta: 0;
}>;

type AttachmentRestartFixtureV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly runtimeInstances: readonly Readonly<{ readonly id: string }>[];
  readonly descriptors: readonly FixtureDescriptor[];
  readonly attachCases: readonly AttachCase[];
  readonly leaseDetachCases: readonly LeaseDetachCase[];
  readonly restartCases: readonly RestartCase[];
  readonly invalidCases: readonly InvalidCase[];
}>;

// ---------------------------------------------------------------------------
// Test-owned closed fixture parser (never production helpers for expected)
// ---------------------------------------------------------------------------

const FIXTURE_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../fixtures/item-06/attachment-restart-v1.json",
);

const TOP_LEVEL_KEYS = Object.freeze([
  "schemaVersion",
  "runtimeInstances",
  "descriptors",
  "attachCases",
  "leaseDetachCases",
  "restartCases",
  "invalidCases",
] as const);

const RUNTIME_KEYS = Object.freeze(["id"] as const);
const DESCRIPTOR_KEYS = Object.freeze([
  "descriptorId",
  "kind",
  "id",
  "revision",
  "key",
  "version",
  "fingerprint",
] as const);
const ATTACH_REQUIRED_KEYS = Object.freeze([
  "caseId",
  "runtimeInstanceId",
  "firstDescriptorId",
  "retryDescriptorId",
  "firstCallbackLabel",
  "retryCallbackLabel",
  "relation",
  "expected",
] as const);
const ATTACH_OPTIONAL_KEYS = Object.freeze(["expectedReceiptDigest"] as const);
const LEASE_REQUIRED_KEYS = Object.freeze([
  "caseId",
  "runtimeInstanceId",
  "descriptorId",
  "initialCallbackLabel",
  "order",
  "expectedResolveResults",
  "expectedDetachResults",
  "expectedLeaseDigests",
] as const);
const LEASE_OPTIONAL_KEYS = Object.freeze(["reattachCallbackLabel"] as const);
const RESTART_KEYS = Object.freeze([
  "caseId",
  "descriptorId",
  "oldRuntimeInstanceId",
  "newRuntimeInstanceId",
  "reattach",
  "callbackLabel",
  "expected",
] as const);
const INVALID_KEYS = Object.freeze([
  "caseId",
  "target",
  "variant",
  "expectedCode",
  "expectedSlotDelta",
  "expectedGenerationDelta",
  "expectedLeaseDelta",
] as const);

const CALLBACK_LABELS = Object.freeze(["callback-a", "callback-b"] as const);
const ATTACH_RELATIONS = Object.freeze([
  "same",
  "different-callback",
  "version-drift",
  "fingerprint-drift",
] as const);
const ATTACH_EXPECTED = Object.freeze([
  "SUCCESS",
  "ATTACHMENT_DUPLICATE",
  "ATTACHMENT_MISMATCH",
] as const);
const LEASE_ORDERS = Object.freeze([
  "resolve-then-detach",
  "detach-then-resolve",
  "detach-reattach-old-detach",
  "two-resolves",
] as const);
const RESOLVE_RESULTS = Object.freeze(["SUCCESS", "ATTACHMENT_MISSING"] as const);
const DETACH_RESULTS = Object.freeze(["SUCCESS", "ATTACHMENT_MISMATCH"] as const);
const RESTART_EXPECTED = Object.freeze(["ATTACHMENT_MISSING", "SUCCESS"] as const);
const INVALID_TARGETS = Object.freeze([
  "factory",
  "attach",
  "resolve",
  "detach",
  "descriptor",
  "callback",
] as const);
const INVALID_VARIANTS = Object.freeze([
  "extra-key",
  "accessor",
  "inherited",
  "proxy-throw",
  "ref-kind-accessor",
  "ref-kind-non-enumerable",
  "ref-kind-proxy-throw",
  "runtime-id-shape",
  "ref-shape",
  "key-empty",
  "key-over-max",
  "key-control",
  "version-empty",
  "version-over-max",
  "fingerprint-uppercase",
  "fingerprint-shape",
  "receipt-digest-shape",
  "callback-non-callable",
  "stale-receipt",
  "private-marker",
] as const);
const INVALID_CODES = Object.freeze(["ADMIN_INPUT_INVALID", "ATTACHMENT_MISMATCH"] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function fixtureFail(message: string): never {
  throw new Error(`attachment-restart-v1 fixture closed-schema: ${message}`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype;
}

function readClosedDataValues(
  input: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): ReadonlyMap<string, unknown> {
  if (!isPlainObject(input)) {
    return fixtureFail("expected plain object with Object.prototype");
  }

  const allowed = new Set<string>([...requiredKeys, ...optionalKeys]);
  let ownKeys: PropertyKey[];
  try {
    ownKeys = Reflect.ownKeys(input);
  } catch (error) {
    return fixtureFail(`ownKeys trap: ${String(error)}`);
  }

  const values = new Map<string, unknown>();
  for (const key of ownKeys) {
    if (typeof key !== "string") {
      return fixtureFail(`symbol/non-string own key rejected`);
    }
    if (!allowed.has(key)) {
      return fixtureFail(`extra key ${key}`);
    }
    let descriptor: PropertyDescriptor | undefined;
    try {
      descriptor = Object.getOwnPropertyDescriptor(input, key);
    } catch (error) {
      return fixtureFail(`getOwnPropertyDescriptor trap on ${key}: ${String(error)}`);
    }
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      return fixtureFail(`key ${key} must be enumerable data property`);
    }
    if (descriptor.value === undefined && !optionalKeys.includes(key)) {
      return fixtureFail(`required key ${key} is undefined`);
    }
    values.set(key, descriptor.value);
  }

  for (const required of requiredKeys) {
    if (!values.has(required)) {
      return fixtureFail(`missing required key ${required}`);
    }
  }
  return values;
}

function isCanonicalArrayIndexKey(key: string, length: number): boolean {
  // Canonical index: "0" or [1-9][0-9]* with numeric value in [0, length).
  if (!/^(0|[1-9][0-9]*)$/.test(key)) {
    return false;
  }
  if (String(Number(key)) !== key) {
    return false;
  }
  const index = Number(key);
  return Number.isInteger(index) && index >= 0 && index < length;
}

/**
 * Closed plain Array: Object.prototype Array, length is own non-enumerable data
 * integer, own keys exactly length + continuous "0".."length-1" enumerable data
 * indexes (no hole/accessor/extra/symbol/noncanonical index).
 */
function readClosedArray(input: unknown, label: string): readonly unknown[] {
  if (typeof input !== "object" || input === null || !Array.isArray(input)) {
    return fixtureFail(`${label} must be a plain Array`);
  }
  if (Object.getPrototypeOf(input) !== Array.prototype) {
    return fixtureFail(`${label} rejects non-Array.prototype`);
  }

  let lengthDescriptor: PropertyDescriptor | undefined;
  try {
    lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
  } catch (error) {
    return fixtureFail(`${label} length descriptor trap: ${String(error)}`);
  }
  if (
    !lengthDescriptor ||
    !("value" in lengthDescriptor) ||
    lengthDescriptor.enumerable === true ||
    typeof lengthDescriptor.value !== "number" ||
    !Number.isInteger(lengthDescriptor.value) ||
    lengthDescriptor.value < 0
  ) {
    return fixtureFail(`${label} length must be own non-enumerable integer data`);
  }
  const length = lengthDescriptor.value;

  let ownKeys: PropertyKey[];
  try {
    ownKeys = Reflect.ownKeys(input);
  } catch (error) {
    return fixtureFail(`${label} ownKeys trap: ${String(error)}`);
  }

  const indexKeys = new Set<string>();
  for (const key of ownKeys) {
    if (typeof key !== "string") {
      return fixtureFail(`${label} rejects non-string own keys`);
    }
    if (key === "length") {
      continue;
    }
    if (!isCanonicalArrayIndexKey(key, length)) {
      return fixtureFail(`${label} rejects noncanonical/extra index key ${key}`);
    }
    let indexDescriptor: PropertyDescriptor | undefined;
    try {
      indexDescriptor = Object.getOwnPropertyDescriptor(input, key);
    } catch (error) {
      return fixtureFail(`${label} index ${key} descriptor trap: ${String(error)}`);
    }
    if (
      !indexDescriptor ||
      !("value" in indexDescriptor) ||
      indexDescriptor.enumerable !== true
    ) {
      return fixtureFail(`${label} index ${key} must be own enumerable data (no hole/accessor)`);
    }
    indexKeys.add(key);
  }

  for (let index = 0; index < length; index += 1) {
    if (!indexKeys.has(String(index))) {
      return fixtureFail(`${label} hole at index ${index}`);
    }
  }
  if (indexKeys.size !== length) {
    return fixtureFail(`${label} index key set size mismatch`);
  }

  return input;
}

function expectFixtureSchemaFailure(run: () => void): void {
  try {
    run();
    expect.fail("expected fixture closed-schema failure");
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message.startsWith("attachment-restart-v1 fixture closed-schema:")).toBe(true);
    // Test-local stable error only — never production AdminError codes as oracle.
    expect(message).not.toContain("ADMIN_INPUT_INVALID");
    expect(message).not.toContain("CONTRACT_MISMATCH");
    expect(message).not.toContain(PRIVATE_MARKER);
  }
}

/**
 * Per-order fixed sequences for leaseDetachCases (WO fixture authority).
 * two-resolves: resolve[SUCCESS,SUCCESS] detach[] digests×2
 * resolve-then-detach: resolve[SUCCESS,ATTACHMENT_MISSING] detach[SUCCESS] digests×1
 * detach-then-resolve: resolve[ATTACHMENT_MISSING] detach[SUCCESS] digests×0
 * detach-reattach-old-detach: resolve[SUCCESS] detach[SUCCESS,ATTACHMENT_MISMATCH] digests×1
 */
function assertLeaseOrderFixedArrays(
  order: LeaseDetachCase["order"],
  resolveResults: readonly ("SUCCESS" | "ATTACHMENT_MISSING")[],
  detachResults: readonly ("SUCCESS" | "ATTACHMENT_MISMATCH")[],
  leaseDigests: readonly `sha256:${string}`[],
  label: string,
): void {
  const same = (
    actual: readonly string[],
    expected: readonly string[],
    field: string,
  ): void => {
    if (actual.length !== expected.length) {
      return fixtureFail(`${label}.${field} length ${actual.length} != ${expected.length} for ${order}`);
    }
    for (let index = 0; index < expected.length; index += 1) {
      if (actual[index] !== expected[index]) {
        return fixtureFail(
          `${label}.${field}[${index}] got ${String(actual[index])} want ${expected[index]} for ${order}`,
        );
      }
    }
  };

  switch (order) {
    case "two-resolves":
      same(resolveResults, ["SUCCESS", "SUCCESS"], "expectedResolveResults");
      same(detachResults, [], "expectedDetachResults");
      if (leaseDigests.length !== 2) {
        return fixtureFail(`${label}.expectedLeaseDigests length must be 2 for two-resolves`);
      }
      break;
    case "resolve-then-detach":
      same(
        resolveResults,
        ["SUCCESS", "ATTACHMENT_MISSING"],
        "expectedResolveResults",
      );
      same(detachResults, ["SUCCESS"], "expectedDetachResults");
      if (leaseDigests.length !== 1) {
        return fixtureFail(
          `${label}.expectedLeaseDigests length must be 1 for resolve-then-detach`,
        );
      }
      break;
    case "detach-then-resolve":
      same(resolveResults, ["ATTACHMENT_MISSING"], "expectedResolveResults");
      same(detachResults, ["SUCCESS"], "expectedDetachResults");
      if (leaseDigests.length !== 0) {
        return fixtureFail(
          `${label}.expectedLeaseDigests length must be 0 for detach-then-resolve`,
        );
      }
      break;
    case "detach-reattach-old-detach":
      same(resolveResults, ["SUCCESS"], "expectedResolveResults");
      same(
        detachResults,
        ["SUCCESS", "ATTACHMENT_MISMATCH"],
        "expectedDetachResults",
      );
      if (leaseDigests.length !== 1) {
        return fixtureFail(
          `${label}.expectedLeaseDigests length must be 1 for detach-reattach-old-detach`,
        );
      }
      break;
    default: {
      const _exhaustive: never = order;
      return fixtureFail(`${label} unknown order ${String(_exhaustive)}`);
    }
  }
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    return fixtureFail(`${label} must be string`);
  }
  return value;
}

function asBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    return fixtureFail(`${label} must be boolean`);
  }
  return value;
}

function asPositiveInt(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    return fixtureFail(`${label} must be positive integer`);
  }
  return value;
}

function asZero(value: unknown, label: string): 0 {
  if (value !== 0) {
    return fixtureFail(`${label} must be literal 0`);
  }
  return 0;
}

function asEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    return fixtureFail(`${label} invalid enum ${String(value)}`);
  }
  return value as T;
}

function asDigest(value: unknown, label: string): `sha256:${string}` {
  const text = asString(value, label);
  if (!DIGEST_PATTERN.test(text)) {
    return fixtureFail(`${label} must be lowercase sha256:<64 hex>`);
  }
  return text as `sha256:${string}`;
}

function parseAttachmentRestartFixture(raw: unknown): AttachmentRestartFixtureV1 {
  const top = readClosedDataValues(raw, TOP_LEVEL_KEYS);
  if (top.get("schemaVersion") !== 1) {
    return fixtureFail("schemaVersion must be literal 1");
  }

  const runtimeInstancesRaw = readClosedArray(top.get("runtimeInstances"), "runtimeInstances");
  const runtimeInstances = runtimeInstancesRaw.map((row, index) => {
    const values = readClosedDataValues(row, RUNTIME_KEYS);
    return Object.freeze({ id: asString(values.get("id"), `runtimeInstances[${index}].id`) });
  });
  if (runtimeInstances.length < 1) {
    return fixtureFail("runtimeInstances must be non-empty");
  }
  const runtimeIds = new Set<string>();
  for (const row of runtimeInstances) {
    if (runtimeIds.has(row.id)) {
      return fixtureFail(`duplicate runtime id ${row.id}`);
    }
    runtimeIds.add(row.id);
  }

  const descriptorsRaw = readClosedArray(top.get("descriptors"), "descriptors");
  const descriptors = descriptorsRaw.map((row, index) => {
    const values = readClosedDataValues(row, DESCRIPTOR_KEYS);
    const descriptorId = asString(values.get("descriptorId"), `descriptors[${index}].descriptorId`);
    const kind = asEnum(
      values.get("kind"),
      ["synthetic-executable"] as const,
      `descriptors[${index}].kind`,
    );
    const id = asString(values.get("id"), `descriptors[${index}].id`);
    const revision = asPositiveInt(values.get("revision"), `descriptors[${index}].revision`);
    const key = asString(values.get("key"), `descriptors[${index}].key`);
    const version = asString(values.get("version"), `descriptors[${index}].version`);
    const fingerprint = asDigest(values.get("fingerprint"), `descriptors[${index}].fingerprint`);
    return Object.freeze({ descriptorId, kind, id, revision, key, version, fingerprint });
  });
  if (descriptors.length < 1) {
    return fixtureFail("descriptors must be non-empty");
  }
  const descriptorIds = new Set<string>();
  for (const row of descriptors) {
    if (descriptorIds.has(row.descriptorId)) {
      return fixtureFail(`duplicate descriptorId ${row.descriptorId}`);
    }
    descriptorIds.add(row.descriptorId);
  }

  const attachCasesRaw = readClosedArray(top.get("attachCases"), "attachCases");
  const attachCaseIds = new Set<string>();
  const attachCases = attachCasesRaw.map((row, index) => {
    const values = readClosedDataValues(row, ATTACH_REQUIRED_KEYS, ATTACH_OPTIONAL_KEYS);
    const caseId = asString(values.get("caseId"), `attachCases[${index}].caseId`);
    if (attachCaseIds.has(caseId)) {
      return fixtureFail(`duplicate attach caseId ${caseId}`);
    }
    attachCaseIds.add(caseId);
    const runtimeInstanceId = asString(
      values.get("runtimeInstanceId"),
      `attachCases[${index}].runtimeInstanceId`,
    );
    if (!runtimeIds.has(runtimeInstanceId)) {
      return fixtureFail(`attachCases[${index}] unknown runtimeInstanceId`);
    }
    const firstDescriptorId = asString(
      values.get("firstDescriptorId"),
      `attachCases[${index}].firstDescriptorId`,
    );
    const retryDescriptorId = asString(
      values.get("retryDescriptorId"),
      `attachCases[${index}].retryDescriptorId`,
    );
    if (!descriptorIds.has(firstDescriptorId) || !descriptorIds.has(retryDescriptorId)) {
      return fixtureFail(`attachCases[${index}] unknown descriptor id`);
    }
    const parsed: {
      caseId: string;
      runtimeInstanceId: string;
      firstDescriptorId: string;
      retryDescriptorId: string;
      firstCallbackLabel: CallbackLabel;
      retryCallbackLabel: CallbackLabel;
      relation: AttachCase["relation"];
      expected: AttachCase["expected"];
      expectedReceiptDigest?: `sha256:${string}`;
    } = {
      caseId,
      runtimeInstanceId,
      firstDescriptorId,
      retryDescriptorId,
      firstCallbackLabel: asEnum(
        values.get("firstCallbackLabel"),
        CALLBACK_LABELS,
        `attachCases[${index}].firstCallbackLabel`,
      ),
      retryCallbackLabel: asEnum(
        values.get("retryCallbackLabel"),
        CALLBACK_LABELS,
        `attachCases[${index}].retryCallbackLabel`,
      ),
      relation: asEnum(values.get("relation"), ATTACH_RELATIONS, `attachCases[${index}].relation`),
      expected: asEnum(values.get("expected"), ATTACH_EXPECTED, `attachCases[${index}].expected`),
    };
    if (values.has("expectedReceiptDigest")) {
      parsed.expectedReceiptDigest = asDigest(
        values.get("expectedReceiptDigest"),
        `attachCases[${index}].expectedReceiptDigest`,
      );
    }
    if (parsed.expected === "SUCCESS" && parsed.relation === "same") {
      if (parsed.expectedReceiptDigest === undefined) {
        return fixtureFail(`attachCases[${index}] SUCCESS/same requires expectedReceiptDigest`);
      }
    }
    return Object.freeze(parsed);
  });

  const leaseDetachCasesRaw = readClosedArray(top.get("leaseDetachCases"), "leaseDetachCases");
  const leaseCaseIds = new Set<string>();
  const leaseDetachCases = leaseDetachCasesRaw.map((row, index) => {
    const values = readClosedDataValues(row, LEASE_REQUIRED_KEYS, LEASE_OPTIONAL_KEYS);
    const caseId = asString(values.get("caseId"), `leaseDetachCases[${index}].caseId`);
    if (leaseCaseIds.has(caseId)) {
      return fixtureFail(`duplicate lease caseId ${caseId}`);
    }
    leaseCaseIds.add(caseId);
    const runtimeInstanceId = asString(
      values.get("runtimeInstanceId"),
      `leaseDetachCases[${index}].runtimeInstanceId`,
    );
    if (!runtimeIds.has(runtimeInstanceId)) {
      return fixtureFail(`leaseDetachCases[${index}] unknown runtimeInstanceId`);
    }
    const descriptorId = asString(
      values.get("descriptorId"),
      `leaseDetachCases[${index}].descriptorId`,
    );
    if (!descriptorIds.has(descriptorId)) {
      return fixtureFail(`leaseDetachCases[${index}] unknown descriptorId`);
    }
    const expectedResolveResults = readClosedArray(
      values.get("expectedResolveResults"),
      `leaseDetachCases[${index}].expectedResolveResults`,
    ).map((item, itemIndex) =>
      asEnum(
        item,
        RESOLVE_RESULTS,
        `leaseDetachCases[${index}].expectedResolveResults[${itemIndex}]`,
      ),
    );
    const expectedDetachResults = readClosedArray(
      values.get("expectedDetachResults"),
      `leaseDetachCases[${index}].expectedDetachResults`,
    ).map((item, itemIndex) =>
      asEnum(
        item,
        DETACH_RESULTS,
        `leaseDetachCases[${index}].expectedDetachResults[${itemIndex}]`,
      ),
    );
    const expectedLeaseDigests = readClosedArray(
      values.get("expectedLeaseDigests"),
      `leaseDetachCases[${index}].expectedLeaseDigests`,
    ).map((item, itemIndex) =>
      asDigest(item, `leaseDetachCases[${index}].expectedLeaseDigests[${itemIndex}]`),
    );
    const order = asEnum(
      values.get("order"),
      LEASE_ORDERS,
      `leaseDetachCases[${index}].order`,
    );
    assertLeaseOrderFixedArrays(
      order,
      expectedResolveResults,
      expectedDetachResults,
      expectedLeaseDigests,
      `leaseDetachCases[${index}]`,
    );
    const parsed: {
      caseId: string;
      runtimeInstanceId: string;
      descriptorId: string;
      initialCallbackLabel: CallbackLabel;
      reattachCallbackLabel?: CallbackLabel;
      order: LeaseDetachCase["order"];
      expectedResolveResults: readonly ("SUCCESS" | "ATTACHMENT_MISSING")[];
      expectedDetachResults: readonly ("SUCCESS" | "ATTACHMENT_MISMATCH")[];
      expectedLeaseDigests: readonly `sha256:${string}`[];
    } = {
      caseId,
      runtimeInstanceId,
      descriptorId,
      initialCallbackLabel: asEnum(
        values.get("initialCallbackLabel"),
        CALLBACK_LABELS,
        `leaseDetachCases[${index}].initialCallbackLabel`,
      ),
      order,
      expectedResolveResults: Object.freeze(expectedResolveResults),
      expectedDetachResults: Object.freeze(expectedDetachResults),
      expectedLeaseDigests: Object.freeze(expectedLeaseDigests),
    };
    if (values.has("reattachCallbackLabel")) {
      parsed.reattachCallbackLabel = asEnum(
        values.get("reattachCallbackLabel"),
        CALLBACK_LABELS,
        `leaseDetachCases[${index}].reattachCallbackLabel`,
      );
    }
    if (parsed.order === "detach-reattach-old-detach" && parsed.reattachCallbackLabel === undefined) {
      return fixtureFail(`leaseDetachCases[${index}] ABA order requires reattachCallbackLabel`);
    }
    return Object.freeze(parsed);
  });

  const restartCasesRaw = readClosedArray(top.get("restartCases"), "restartCases");
  const restartCaseIds = new Set<string>();
  const restartCases = restartCasesRaw.map((row, index) => {
    const values = readClosedDataValues(row, RESTART_KEYS);
    const caseId = asString(values.get("caseId"), `restartCases[${index}].caseId`);
    if (restartCaseIds.has(caseId)) {
      return fixtureFail(`duplicate restart caseId ${caseId}`);
    }
    restartCaseIds.add(caseId);
    const descriptorId = asString(values.get("descriptorId"), `restartCases[${index}].descriptorId`);
    if (!descriptorIds.has(descriptorId)) {
      return fixtureFail(`restartCases[${index}] unknown descriptorId`);
    }
    const oldRuntimeInstanceId = asString(
      values.get("oldRuntimeInstanceId"),
      `restartCases[${index}].oldRuntimeInstanceId`,
    );
    const newRuntimeInstanceId = asString(
      values.get("newRuntimeInstanceId"),
      `restartCases[${index}].newRuntimeInstanceId`,
    );
    if (!runtimeIds.has(oldRuntimeInstanceId) || !runtimeIds.has(newRuntimeInstanceId)) {
      return fixtureFail(`restartCases[${index}] unknown runtime id`);
    }
    return Object.freeze({
      caseId,
      descriptorId,
      oldRuntimeInstanceId,
      newRuntimeInstanceId,
      reattach: asBoolean(values.get("reattach"), `restartCases[${index}].reattach`),
      callbackLabel: asEnum(
        values.get("callbackLabel"),
        CALLBACK_LABELS,
        `restartCases[${index}].callbackLabel`,
      ),
      expected: asEnum(
        values.get("expected"),
        RESTART_EXPECTED,
        `restartCases[${index}].expected`,
      ),
    });
  });

  const invalidCasesRaw = readClosedArray(top.get("invalidCases"), "invalidCases");
  const invalidCaseIds = new Set<string>();
  const seenVariants = new Set<string>();
  const invalidCases = invalidCasesRaw.map((row, index) => {
    const values = readClosedDataValues(row, INVALID_KEYS);
    const caseId = asString(values.get("caseId"), `invalidCases[${index}].caseId`);
    if (invalidCaseIds.has(caseId)) {
      return fixtureFail(`duplicate invalid caseId ${caseId}`);
    }
    invalidCaseIds.add(caseId);
    const variant = asEnum(
      values.get("variant"),
      INVALID_VARIANTS,
      `invalidCases[${index}].variant`,
    );
    seenVariants.add(variant);
    return Object.freeze({
      caseId,
      target: asEnum(values.get("target"), INVALID_TARGETS, `invalidCases[${index}].target`),
      variant,
      expectedCode: asEnum(
        values.get("expectedCode"),
        INVALID_CODES,
        `invalidCases[${index}].expectedCode`,
      ),
      expectedSlotDelta: asZero(values.get("expectedSlotDelta"), `invalidCases[${index}].expectedSlotDelta`),
      expectedGenerationDelta: asZero(
        values.get("expectedGenerationDelta"),
        `invalidCases[${index}].expectedGenerationDelta`,
      ),
      expectedLeaseDelta: asZero(
        values.get("expectedLeaseDelta"),
        `invalidCases[${index}].expectedLeaseDelta`,
      ),
    });
  });
  for (const variant of INVALID_VARIANTS) {
    if (!seenVariants.has(variant)) {
      return fixtureFail(`invalidCases missing required variant ${variant}`);
    }
  }

  return Object.freeze({
    schemaVersion: 1 as const,
    runtimeInstances: Object.freeze(runtimeInstances),
    descriptors: Object.freeze(descriptors),
    attachCases: Object.freeze(attachCases),
    leaseDetachCases: Object.freeze(leaseDetachCases),
    restartCases: Object.freeze(restartCases),
    invalidCases: Object.freeze(invalidCases),
  });
}

const FIXTURE = parseAttachmentRestartFixture(
  JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as unknown,
);

// ---------------------------------------------------------------------------
// Independent digest oracle (Node createHash only; never production sha256Digest)
// ---------------------------------------------------------------------------

const PRIVATE_MARKER = "PRIVATE_MARKER_DO_NOT_LEAK_xyz";
const textEncoder = new TextEncoder();

function nodeSha256Digest(bytes: Uint8Array): AttachmentDigest {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}` as AttachmentDigest;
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

function utf8(value: string): Uint8Array {
  return textEncoder.encode(value);
}

/** Test-owned canonical exact-ref bytes (mirrors accepted exact-ref preimage). */
function testCanonicalExactRefBytes(
  kind: string,
  id: string,
  revision: number,
): Uint8Array {
  const preimage =
    "prologue-exact-ref-v1\0" +
    `{"kind":${JSON.stringify(kind)},"id":${JSON.stringify(id)},"revision":${revision}}`;
  return utf8(preimage);
}

function testDescriptorBytes(descriptor: FixtureDescriptor): Uint8Array {
  return concatBytes([
    utf8("prologue-admin-attachment-descriptor-v1\0"),
    frame(testCanonicalExactRefBytes(descriptor.kind, descriptor.id, descriptor.revision)),
    frame(utf8(descriptor.key)),
    frame(utf8(descriptor.version)),
    frame(utf8(descriptor.fingerprint)),
  ]);
}

function testReceiptDigest(
  runtimeInstanceId: string,
  generation: bigint,
  descriptor: FixtureDescriptor,
): AttachmentDigest {
  return nodeSha256Digest(concatBytes([
    utf8("prologue-admin-attachment-receipt-v1\0"),
    frame(utf8(runtimeInstanceId)),
    frame(utf8(generation.toString(10))),
    frame(testDescriptorBytes(descriptor)),
  ]));
}

function testLeaseDigest(
  runtimeInstanceId: string,
  attachmentReceiptDigest: AttachmentDigest,
  leaseSequence: bigint,
  descriptor: FixtureDescriptor,
): AttachmentDigest {
  return nodeSha256Digest(concatBytes([
    utf8("prologue-admin-attachment-use-lease-v1\0"),
    frame(utf8(runtimeInstanceId)),
    frame(utf8(attachmentReceiptDigest)),
    frame(utf8(leaseSequence.toString(10))),
    frame(testDescriptorBytes(descriptor)),
  ]));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function descriptorMap(): ReadonlyMap<string, FixtureDescriptor> {
  return new Map(FIXTURE.descriptors.map((entry) => [entry.descriptorId, entry]));
}

function toProductionDescriptor(
  entry: FixtureDescriptor,
): ExecutableAttachmentDescriptor<"synthetic-executable"> {
  return {
    ref: {
      kind: entry.kind,
      id: entry.id,
      revision: entry.revision,
    },
    key: entry.key,
    version: entry.version,
    fingerprint: entry.fingerprint,
  };
}

function makeCallback(label: CallbackLabel, invokeTracker?: { count: number }): () => string {
  const fn = function syntheticCallback(): string {
    if (invokeTracker) {
      invokeTracker.count += 1;
    }
    if (label === "callback-b") {
      throw new Error(PRIVATE_MARKER);
    }
    return label;
  };
  Object.defineProperty(fn, "name", { value: `fn-${label}-${PRIVATE_MARKER}` });
  return fn;
}

type MetadataTrapCounts = {
  get: number;
  getOwnPropertyDescriptor: number;
  ownKeys: number;
  has: number;
  set: number;
  defineProperty: number;
  deleteProperty: number;
  apply: number;
  construct: number;
};

/**
 * Callable Proxy oracle: registry may only use Object.is / typeof function.
 * Any metadata inspection increments traps (or would throw if configured).
 */
function makeCallableMetadataTrapCallback(
  label: CallbackLabel,
  invokeTracker?: { count: number },
): { callback: () => string; traps: MetadataTrapCounts } {
  const traps: MetadataTrapCounts = {
    get: 0,
    getOwnPropertyDescriptor: 0,
    ownKeys: 0,
    has: 0,
    set: 0,
    defineProperty: 0,
    deleteProperty: 0,
    apply: 0,
    construct: 0,
  };

  const target = function syntheticTrapCallback(): string {
    if (invokeTracker) {
      invokeTracker.count += 1;
    }
    if (label === "callback-b") {
      throw new Error(PRIVATE_MARKER);
    }
    return label;
  };
  Object.defineProperty(target, "name", {
    value: `fn-${label}-${PRIVATE_MARKER}`,
    configurable: true,
  });

  const callback = new Proxy(target, {
    get(t, prop, receiver) {
      traps.get += 1;
      return Reflect.get(t, prop, receiver);
    },
    getOwnPropertyDescriptor(t, prop) {
      traps.getOwnPropertyDescriptor += 1;
      return Reflect.getOwnPropertyDescriptor(t, prop);
    },
    ownKeys(t) {
      traps.ownKeys += 1;
      return Reflect.ownKeys(t);
    },
    has(t, prop) {
      traps.has += 1;
      return Reflect.has(t, prop);
    },
    set(t, prop, value, receiver) {
      traps.set += 1;
      return Reflect.set(t, prop, value, receiver);
    },
    defineProperty(t, prop, descriptor) {
      traps.defineProperty += 1;
      return Reflect.defineProperty(t, prop, descriptor);
    },
    deleteProperty(t, prop) {
      traps.deleteProperty += 1;
      return Reflect.deleteProperty(t, prop);
    },
    apply(t, thisArg, argArray) {
      traps.apply += 1;
      return Reflect.apply(t, thisArg, argArray);
    },
    construct(t, argArray, newTarget) {
      traps.construct += 1;
      return Reflect.construct(t, argArray, newTarget);
    },
  }) as () => string;

  return { callback, traps };
}

function assertZeroMetadataTraps(traps: MetadataTrapCounts): void {
  expect(traps.get).toBe(0);
  expect(traps.getOwnPropertyDescriptor).toBe(0);
  expect(traps.ownKeys).toBe(0);
  expect(traps.has).toBe(0);
  expect(traps.set).toBe(0);
  expect(traps.defineProperty).toBe(0);
  expect(traps.deleteProperty).toBe(0);
  expect(traps.apply).toBe(0);
  expect(traps.construct).toBe(0);
}

type OpaqueObjectTrapCounts = {
  get: number;
  getPrototypeOf: number;
  getOwnPropertyDescriptor: number;
  ownKeys: number;
  has: number;
  set: number;
  defineProperty: number;
  deleteProperty: number;
  preventExtensions: number;
  isExtensible: number;
  getter: number;
  toString: number;
  valueOf: number;
};

/**
 * Opaque object oracle: `typeof` and `Object.is` are trap-free; any metadata
 * read, clone, freeze, or coercion is observable here.
 */
function makeOpaqueObjectIdentity(): {
  callback: object;
  traps: OpaqueObjectTrapCounts;
} {
  const traps: OpaqueObjectTrapCounts = {
    get: 0,
    getPrototypeOf: 0,
    getOwnPropertyDescriptor: 0,
    ownKeys: 0,
    has: 0,
    set: 0,
    defineProperty: 0,
    deleteProperty: 0,
    preventExtensions: 0,
    isExtensible: 0,
    getter: 0,
    toString: 0,
    valueOf: 0,
  };

  const target = {};
  Object.defineProperties(target, {
    hiddenMetadata: {
      configurable: true,
      enumerable: true,
      get(): never {
        traps.getter += 1;
        throw new Error(PRIVATE_MARKER);
      },
    },
    toString: {
      configurable: true,
      enumerable: true,
      value(): never {
        traps.toString += 1;
        throw new Error(PRIVATE_MARKER);
      },
    },
    valueOf: {
      configurable: true,
      enumerable: true,
      value(): never {
        traps.valueOf += 1;
        throw new Error(PRIVATE_MARKER);
      },
    },
  });

  const callback = new Proxy(target, {
    get(targetValue, property, receiver) {
      traps.get += 1;
      return Reflect.get(targetValue, property, receiver);
    },
    getPrototypeOf(targetValue) {
      traps.getPrototypeOf += 1;
      return Reflect.getPrototypeOf(targetValue);
    },
    getOwnPropertyDescriptor(targetValue, property) {
      traps.getOwnPropertyDescriptor += 1;
      return Reflect.getOwnPropertyDescriptor(targetValue, property);
    },
    ownKeys(targetValue) {
      traps.ownKeys += 1;
      return Reflect.ownKeys(targetValue);
    },
    has(targetValue, property) {
      traps.has += 1;
      return Reflect.has(targetValue, property);
    },
    set(targetValue, property, value, receiver) {
      traps.set += 1;
      return Reflect.set(targetValue, property, value, receiver);
    },
    defineProperty(targetValue, property, descriptor) {
      traps.defineProperty += 1;
      return Reflect.defineProperty(targetValue, property, descriptor);
    },
    deleteProperty(targetValue, property) {
      traps.deleteProperty += 1;
      return Reflect.deleteProperty(targetValue, property);
    },
    preventExtensions(targetValue) {
      traps.preventExtensions += 1;
      return Reflect.preventExtensions(targetValue);
    },
    isExtensible(targetValue) {
      traps.isExtensible += 1;
      return Reflect.isExtensible(targetValue);
    },
  });

  return { callback, traps };
}

function assertZeroOpaqueObjectTraps(traps: OpaqueObjectTrapCounts): void {
  expect(traps.get).toBe(0);
  expect(traps.getPrototypeOf).toBe(0);
  expect(traps.getOwnPropertyDescriptor).toBe(0);
  expect(traps.ownKeys).toBe(0);
  expect(traps.has).toBe(0);
  expect(traps.set).toBe(0);
  expect(traps.defineProperty).toBe(0);
  expect(traps.deleteProperty).toBe(0);
  expect(traps.preventExtensions).toBe(0);
  expect(traps.isExtensible).toBe(0);
  expect(traps.getter).toBe(0);
  expect(traps.toString).toBe(0);
  expect(traps.valueOf).toBe(0);
}

function isAdminError(value: unknown): value is AdminError {
  return typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof (value as { code: unknown }).code === "string" &&
    "message" in value;
}

function expectAdminError(error: unknown, code: string): AdminError {
  expect(isAdminError(error)).toBe(true);
  const adminError = error as AdminError;
  expect(adminError.code).toBe(code);
  expect(adminError.message).toBe(code);
  const serialized = JSON.stringify(adminError);
  expect(serialized).not.toContain(PRIVATE_MARKER);
  expect(serialized).not.toContain("rt-instance");
  expect(adminError.stack).toBeUndefined();
  return adminError;
}

function assertNoLeak(error: unknown, extra?: readonly string[]): void {
  const text = [
    isAdminError(error) ? error.message : String(error),
    isAdminError(error) ? error.code : "",
    JSON.stringify(error),
  ].join("\n");
  expect(text).not.toContain(PRIVATE_MARKER);
  for (const token of extra ?? []) {
    expect(text).not.toContain(token);
  }
}

function createRegistry(
  runtimeInstanceId: string,
): ExecutableAttachmentRegistry<"synthetic-executable", () => string> {
  return createExecutableAttachmentRegistry({ runtimeInstanceId });
}

function assertFrozenMetadata(value: object): void {
  expect(Object.isFrozen(value)).toBe(true);
}

function throwingProxy<T extends object>(target: T): T {
  return new Proxy(target, {
    ownKeys(): (string | symbol)[] {
      throw new Error(PRIVATE_MARKER);
    },
    getOwnPropertyDescriptor(): PropertyDescriptor {
      throw new Error(PRIVATE_MARKER);
    },
    get(): unknown {
      throw new Error(PRIVATE_MARKER);
    },
  });
}

function driveAttachRow(
  row: AttachCase,
  descriptors: ReadonlyMap<string, FixtureDescriptor>,
): void {
  const firstEntry = descriptors.get(row.firstDescriptorId);
  const retryEntry = descriptors.get(row.retryDescriptorId);
  expect(firstEntry).toBeDefined();
  expect(retryEntry).toBeDefined();
  if (!firstEntry || !retryEntry) {
    return;
  }

  const registry = createRegistry(row.runtimeInstanceId);
  const firstCallback = makeCallback(row.firstCallbackLabel);
  const retryCallback =
    row.firstCallbackLabel === row.retryCallbackLabel
      ? firstCallback
      : makeCallback(row.retryCallbackLabel);

  const firstReceipt = registry.attach({
    descriptor: toProductionDescriptor(firstEntry),
    callback: firstCallback,
  });

  if (row.expected === "SUCCESS" && row.relation === "same") {
    const retryReceipt = registry.attach({
      descriptor: toProductionDescriptor(retryEntry),
      callback: retryCallback,
    });
    expect(retryReceipt.receiptDigest).toBe(firstReceipt.receiptDigest);
    expect(row.expectedReceiptDigest).toBeDefined();
    if (row.expectedReceiptDigest) {
      expect(firstReceipt.receiptDigest).toBe(row.expectedReceiptDigest);
      expect(firstReceipt.receiptDigest).toBe(
        testReceiptDigest(row.runtimeInstanceId, 1n, firstEntry),
      );
    }
  } else if (row.expected === "ATTACHMENT_DUPLICATE") {
    try {
      registry.attach({
        descriptor: toProductionDescriptor(retryEntry),
        callback: retryCallback,
      });
      expect.fail(`${row.caseId} expected duplicate`);
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_DUPLICATE");
    }
  } else if (row.expected === "ATTACHMENT_MISMATCH") {
    try {
      registry.attach({
        descriptor: toProductionDescriptor(retryEntry),
        callback: retryCallback,
      });
      expect.fail(`${row.caseId} expected mismatch`);
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISMATCH");
    }
  }
}

function consumeResolveExpectation(
  registry: ExecutableAttachmentRegistry<"synthetic-executable", () => string>,
  entry: FixtureDescriptor,
  expected: "SUCCESS" | "ATTACHMENT_MISSING",
  onSuccess: (lease: AttachmentUseLease<"synthetic-executable", () => string>) => void,
): void {
  if (expected === "SUCCESS") {
    const lease = registry.resolveUseLease({
      descriptor: toProductionDescriptor(entry),
    });
    onSuccess(lease);
    return;
  }
  try {
    registry.resolveUseLease({ descriptor: toProductionDescriptor(entry) });
    expect.fail("expected ATTACHMENT_MISSING");
  } catch (error) {
    expectAdminError(error, "ATTACHMENT_MISSING");
  }
}

function consumeDetachExpectation(
  registry: ExecutableAttachmentRegistry<"synthetic-executable", () => string>,
  entry: FixtureDescriptor,
  expectedReceiptDigest: AttachmentDigest,
  expected: "SUCCESS" | "ATTACHMENT_MISMATCH",
): void {
  if (expected === "SUCCESS") {
    registry.detach({
      descriptor: toProductionDescriptor(entry),
      expectedAttachmentReceiptDigest: expectedReceiptDigest,
    });
    return;
  }
  try {
    registry.detach({
      descriptor: toProductionDescriptor(entry),
      expectedAttachmentReceiptDigest: expectedReceiptDigest,
    });
    expect.fail("expected ATTACHMENT_MISMATCH");
  } catch (error) {
    expectAdminError(error, "ATTACHMENT_MISMATCH");
  }
}

function driveLeaseDetachRow(
  row: LeaseDetachCase,
  descriptors: ReadonlyMap<string, FixtureDescriptor>,
): void {
  const entry = descriptors.get(row.descriptorId);
  expect(entry).toBeDefined();
  if (!entry) {
    return;
  }
  // Re-assert fixture authority for this order (parser already closed it).
  assertLeaseOrderFixedArrays(
    row.order,
    row.expectedResolveResults,
    row.expectedDetachResults,
    row.expectedLeaseDigests,
    row.caseId,
  );

  const registry = createRegistry(row.runtimeInstanceId);
  const initial = makeCallback(row.initialCallbackLabel);
  const receipt = registry.attach({
    descriptor: toProductionDescriptor(entry),
    callback: initial,
  });

  if (row.order === "two-resolves") {
    let digestIndex = 0;
    const digests: AttachmentDigest[] = [];
    for (const expected of row.expectedResolveResults) {
      consumeResolveExpectation(registry, entry, expected, (lease) => {
        const literal = row.expectedLeaseDigests[digestIndex];
        expect(literal).toBeDefined();
        expect(lease.leaseDigest).toBe(literal);
        expect(lease.leaseDigest).toBe(
          testLeaseDigest(
            row.runtimeInstanceId,
            receipt.receiptDigest,
            BigInt(digestIndex + 1),
            entry,
          ),
        );
        expect(Object.is(lease.callback, initial)).toBe(true);
        digests.push(lease.leaseDigest);
        digestIndex += 1;
      });
    }
    expect(digestIndex).toBe(row.expectedLeaseDigests.length);
    expect(digests[0]).not.toBe(digests[1]);
    // Consume (empty) detach expectations explicitly.
    for (const expected of row.expectedDetachResults) {
      consumeDetachExpectation(registry, entry, receipt.receiptDigest, expected);
    }
  } else if (row.order === "resolve-then-detach") {
    // Sequence: resolve SUCCESS → detach SUCCESS → resolve ATTACHMENT_MISSING
    let digestIndex = 0;
    let heldCallback: (() => string) | undefined;
    const firstResolve = row.expectedResolveResults[0];
    expect(firstResolve).toBeDefined();
    if (firstResolve !== undefined) {
      consumeResolveExpectation(registry, entry, firstResolve, (lease) => {
        expect(lease.leaseDigest).toBe(row.expectedLeaseDigests[digestIndex]);
        expect(lease.leaseDigest).toBe(
          testLeaseDigest(row.runtimeInstanceId, receipt.receiptDigest, 1n, entry),
        );
        heldCallback = lease.callback;
        digestIndex += 1;
      });
    }
    for (const expected of row.expectedDetachResults) {
      consumeDetachExpectation(registry, entry, receipt.receiptDigest, expected);
    }
    for (let index = 1; index < row.expectedResolveResults.length; index += 1) {
      const expected = row.expectedResolveResults[index];
      expect(expected).toBeDefined();
      if (expected === undefined) {
        continue;
      }
      consumeResolveExpectation(registry, entry, expected, (lease) => {
        expect(lease.leaseDigest).toBe(row.expectedLeaseDigests[digestIndex]);
        digestIndex += 1;
      });
    }
    expect(digestIndex).toBe(row.expectedLeaseDigests.length);
    if (heldCallback !== undefined) {
      expect(Object.is(heldCallback, initial)).toBe(true);
    }
  } else if (row.order === "detach-then-resolve") {
    // Sequence: detach SUCCESS → resolve ATTACHMENT_MISSING
    for (const expected of row.expectedDetachResults) {
      consumeDetachExpectation(registry, entry, receipt.receiptDigest, expected);
    }
    let digestIndex = 0;
    for (const expected of row.expectedResolveResults) {
      consumeResolveExpectation(registry, entry, expected, (lease) => {
        expect(lease.leaseDigest).toBe(row.expectedLeaseDigests[digestIndex]);
        digestIndex += 1;
      });
    }
    expect(digestIndex).toBe(row.expectedLeaseDigests.length);
  } else if (row.order === "detach-reattach-old-detach") {
    // Sequence: detach SUCCESS → reattach → detach ATTACHMENT_MISMATCH(old) → resolve SUCCESS
    const firstDetach = row.expectedDetachResults[0];
    expect(firstDetach).toBe("SUCCESS");
    if (firstDetach !== undefined) {
      consumeDetachExpectation(registry, entry, receipt.receiptDigest, firstDetach);
    }
    const reattachCallback = makeCallback(row.reattachCallbackLabel ?? "callback-b");
    const newReceipt = registry.attach({
      descriptor: toProductionDescriptor(entry),
      callback: reattachCallback,
    });
    for (let index = 1; index < row.expectedDetachResults.length; index += 1) {
      const expected = row.expectedDetachResults[index];
      expect(expected).toBeDefined();
      if (expected === undefined) {
        continue;
      }
      // Old receipt generation guard (fixture-driven mismatch).
      consumeDetachExpectation(registry, entry, receipt.receiptDigest, expected);
    }
    let digestIndex = 0;
    for (const expected of row.expectedResolveResults) {
      consumeResolveExpectation(registry, entry, expected, (lease) => {
        expect(lease.leaseDigest).toBe(row.expectedLeaseDigests[digestIndex]);
        expect(lease.leaseDigest).toBe(
          testLeaseDigest(row.runtimeInstanceId, newReceipt.receiptDigest, 1n, entry),
        );
        expect(Object.is(lease.callback, reattachCallback)).toBe(true);
        expect(lease.attachmentReceiptDigest).toBe(newReceipt.receiptDigest);
        digestIndex += 1;
      });
    }
    expect(digestIndex).toBe(row.expectedLeaseDigests.length);
  }
}

function driveRestartRow(
  row: RestartCase,
  descriptors: ReadonlyMap<string, FixtureDescriptor>,
): void {
  const entry = descriptors.get(row.descriptorId);
  expect(entry).toBeDefined();
  if (!entry) {
    return;
  }
  const oldRegistry = createRegistry(row.oldRuntimeInstanceId);
  oldRegistry.attach({
    descriptor: toProductionDescriptor(entry),
    callback: makeCallback(row.callbackLabel),
  });

  const newRegistry = createRegistry(row.newRuntimeInstanceId);
  if (!row.reattach) {
    expect(row.expected).toBe("ATTACHMENT_MISSING");
    try {
      newRegistry.resolveUseLease({ descriptor: toProductionDescriptor(entry) });
      expect.fail("expected missing");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISSING");
    }
  } else {
    expect(row.expected).toBe("SUCCESS");
    const reattach = newRegistry.attach({
      descriptor: toProductionDescriptor(entry),
      callback: makeCallback(row.callbackLabel),
    });
    expect(reattach.runtimeInstanceId).toBe(row.newRuntimeInstanceId);
    const lease = newRegistry.resolveUseLease({
      descriptor: toProductionDescriptor(entry),
    });
    expect(lease.attachmentReceiptDigest).toBe(reattach.receiptDigest);
  }
}

// ---------------------------------------------------------------------------
// CASE matrix — exact 14 top-level tests, fixed order CASE-01 .. CASE-14
// ---------------------------------------------------------------------------

describe("WO-ITEM-06-006 executable attachment registry", () => {
  const descriptors = descriptorMap();
  const base = descriptors.get("d-base");
  if (!base) {
    throw new Error("fixture missing d-base");
  }

  // -------------------------------------------------------------------------
  // CASE-01 descriptor
  // -------------------------------------------------------------------------
  it("CASE-01 descriptor: valid exact ref + key/version/fingerprint boundaries detached/frozen", () => {
    // Closed-schema load already validated at module init; re-assert structural facts.
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.descriptors.length).toBeGreaterThanOrEqual(5);

    // Negative closed-schema proofs (test-local fixture errors only; no production expected).
    const rawValid = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as Record<string, unknown>;

    // extra top-level key
    expectFixtureSchemaFailure(() => {
      parseAttachmentRestartFixture({ ...rawValid, extra: true });
    });

    // missing required top-level key
    expectFixtureSchemaFailure(() => {
      const missing = { ...rawValid };
      delete missing.descriptors;
      parseAttachmentRestartFixture(missing);
    });

    // accessor top-level property (not enumerable data)
    expectFixtureSchemaFailure(() => {
      const withAccessor: Record<string, unknown> = { ...rawValid };
      delete withAccessor.schemaVersion;
      Object.defineProperty(withAccessor, "schemaVersion", {
        enumerable: true,
        get() {
          return 1;
        },
      });
      parseAttachmentRestartFixture(withAccessor);
    });

    // non-plain prototype
    expectFixtureSchemaFailure(() => {
      parseAttachmentRestartFixture(Object.create(rawValid));
    });
    expectFixtureSchemaFailure(() => {
      parseAttachmentRestartFixture(Object.assign(Object.create(null), rawValid));
    });

    // Closed array negatives via descriptors field
    expectFixtureSchemaFailure(() => {
      const hole = rawValid.descriptors as unknown[];
      const sparse: unknown[] = [];
      sparse[0] = (hole as unknown[])[0];
      sparse.length = 2; // hole at index 1
      parseAttachmentRestartFixture({ ...rawValid, descriptors: sparse });
    });

    expectFixtureSchemaFailure(() => {
      const source = [...(rawValid.descriptors as unknown[])];
      const withAccessorIndex: unknown[] = source.slice(1);
      Object.defineProperty(withAccessorIndex, "0", {
        enumerable: true,
        configurable: true,
        get() {
          return source[0];
        },
      });
      // length covers index 0..n but index 0 is accessor
      parseAttachmentRestartFixture({ ...rawValid, descriptors: withAccessorIndex });
    });

    expectFixtureSchemaFailure(() => {
      const withExtra = [...(rawValid.descriptors as unknown[])] as unknown[] & {
        extra?: boolean;
      };
      withExtra.extra = true;
      parseAttachmentRestartFixture({ ...rawValid, descriptors: withExtra });
    });

    expectFixtureSchemaFailure(() => {
      const customProto = [...(rawValid.descriptors as unknown[])];
      Object.setPrototypeOf(customProto, Object.prototype);
      parseAttachmentRestartFixture({ ...rawValid, descriptors: customProto });
    });

    // Contradictory leaseDetachCases order arrays (fixture authority)
    expectFixtureSchemaFailure(() => {
      const leaseRows = JSON.parse(
        JSON.stringify(rawValid.leaseDetachCases),
      ) as Array<Record<string, unknown>>;
      const twoResolves = leaseRows.find((row) => row.order === "two-resolves");
      expect(twoResolves).toBeDefined();
      if (twoResolves) {
        // wrong digests length for two-resolves (must be 2)
        twoResolves.expectedLeaseDigests = [
          "sha256:acbe4a9d710b90d05d66718515883cb2bed49cb32a01458bf3647f2c3a699c1c",
        ];
      }
      parseAttachmentRestartFixture({ ...rawValid, leaseDetachCases: leaseRows });
    });

    expectFixtureSchemaFailure(() => {
      const leaseRows = JSON.parse(
        JSON.stringify(rawValid.leaseDetachCases),
      ) as Array<Record<string, unknown>>;
      const resolveThenDetach = leaseRows.find(
        (row) => row.order === "resolve-then-detach",
      );
      expect(resolveThenDetach).toBeDefined();
      if (resolveThenDetach) {
        // wrong resolve sequence (must be SUCCESS then ATTACHMENT_MISSING)
        resolveThenDetach.expectedResolveResults = ["SUCCESS", "SUCCESS"];
      }
      parseAttachmentRestartFixture({
        ...rawValid,
        leaseDetachCases: leaseRows,
      });
    });

    expectFixtureSchemaFailure(() => {
      const leaseRows = JSON.parse(
        JSON.stringify(rawValid.leaseDetachCases),
      ) as Array<Record<string, unknown>>;
      const aba = leaseRows.find(
        (row) => row.order === "detach-reattach-old-detach",
      );
      expect(aba).toBeDefined();
      if (aba) {
        // wrong detach sequence length/order
        aba.expectedDetachResults = ["SUCCESS"];
      }
      parseAttachmentRestartFixture({
        ...rawValid,
        leaseDetachCases: leaseRows,
      });
    });

    const boundaryIds = [
      "d-base",
      "d-key-min",
      "d-key-max",
      "d-version-min",
      "d-version-max",
    ] as const;

    for (const id of boundaryIds) {
      const entry = descriptors.get(id);
      expect(entry).toBeDefined();
      if (!entry) {
        continue;
      }
      // Fresh registry per boundary so version-boundary rows that share ref+key do not collide.
      const registry = createRegistry("rt-instance-a-001");
      const callback = makeCallback("callback-a");
      const descriptor = toProductionDescriptor(entry);
      const receipt = registry.attach({ descriptor, callback });

      assertFrozenMetadata(receipt);
      assertFrozenMetadata(receipt.descriptor);
      assertFrozenMetadata(receipt.descriptor.ref);
      expect(receipt.descriptor).not.toBe(descriptor);
      expect(receipt.descriptor.ref).not.toBe(descriptor.ref);
      expect(receipt.descriptor.key).toBe(entry.key);
      expect(receipt.descriptor.version).toBe(entry.version);
      expect(receipt.descriptor.fingerprint).toBe(entry.fingerprint);
      expect(receipt.descriptor.ref.kind).toBe(entry.kind);
      expect(receipt.descriptor.ref.id).toBe(entry.id);
      expect(receipt.descriptor.ref.revision).toBe(entry.revision);
      expect(receipt.receiptDigest).toBe(
        testReceiptDigest("rt-instance-a-001", 1n, entry),
      );
      expect(textEncoder.encode(entry.key).byteLength).toBeGreaterThanOrEqual(1);
      expect(textEncoder.encode(entry.key).byteLength).toBeLessThanOrEqual(128);
      expect(textEncoder.encode(entry.version).byteLength).toBeGreaterThanOrEqual(1);
      expect(textEncoder.encode(entry.version).byteLength).toBeLessThanOrEqual(64);
      expect(entry.fingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    }

    // Independent oracle: fixture literal for d-base gen1 must match test-owned Node digest
    const literalBase = FIXTURE.attachCases.find((c) => c.caseId === "attach-success-base");
    expect(literalBase?.expectedReceiptDigest).toBe(
      testReceiptDigest("rt-instance-a-001", 1n, base),
    );
    expect(literalBase?.expectedReceiptDigest).toBe(
      "sha256:2880a1f6358fd8a0f36f0f80e640da80923def980203cb41fb25589e65b80561",
    );

    const bytesA = testDescriptorBytes(base);
    const bytesB = testDescriptorBytes(base);
    expect(Buffer.from(bytesA).equals(Buffer.from(bytesB))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // CASE-02 attach (+ fixture SUCCESS/same attach rows with literal digests)
  // -------------------------------------------------------------------------
  it("CASE-02 attach: empty slot attach one generation, frozen receipt, callback not called", () => {
    const invokeTracker = { count: 0 };
    const { callback, traps } = makeCallableMetadataTrapCallback("callback-a", invokeTracker);
    expect(typeof callback).toBe("function");

    const registry = createRegistry("rt-instance-a-001");
    const descriptor = toProductionDescriptor(base);

    const receipt = registry.attach({ descriptor, callback });
    expect(invokeTracker.count).toBe(0);
    assertZeroMetadataTraps(traps);
    assertFrozenMetadata(receipt);
    assertFrozenMetadata(receipt.descriptor);
    expect(receipt.runtimeInstanceId).toBe("rt-instance-a-001");
    expect(receipt.receiptDigest).toBe(
      "sha256:2880a1f6358fd8a0f36f0f80e640da80923def980203cb41fb25589e65b80561",
    );
    expect(receipt.receiptDigest).toBe(testReceiptDigest("rt-instance-a-001", 1n, base));

    // same-identity retry + resolve must not inspect/call callback metadata
    const retry = registry.attach({
      descriptor: toProductionDescriptor(base),
      callback,
    });
    expect(retry.receiptDigest).toBe(receipt.receiptDigest);
    assertZeroMetadataTraps(traps);
    expect(invokeTracker.count).toBe(0);

    const lease = registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    expect(Object.is(lease.callback, callback)).toBe(true);
    expect(typeof lease.callback).toBe("function");
    assertZeroMetadataTraps(traps);
    expect(invokeTracker.count).toBe(0);
    expect(Object.isFrozen(callback)).toBe(false);

    // All fixture SUCCESS/same attach rows with literal receipt digests
    for (const row of FIXTURE.attachCases) {
      if (row.expected === "SUCCESS" && row.relation === "same") {
        driveAttachRow(row, descriptors);
      }
    }
  });

  // -------------------------------------------------------------------------
  // CASE-03 retry (+ fixture same-callback retry rows)
  // -------------------------------------------------------------------------
  it("CASE-03 retry: same descriptor + same callback returns original receipt; generation stays 1", () => {
    const { callback, traps } = makeCallableMetadataTrapCallback("callback-a");
    const registry = createRegistry("rt-instance-a-001");
    const descriptor = toProductionDescriptor(base);

    const first = registry.attach({ descriptor, callback });
    const second = registry.attach({ descriptor: toProductionDescriptor(base), callback });
    const third = registry.attach({ descriptor: { ...toProductionDescriptor(base) }, callback });

    expect(first.receiptDigest).toBe(second.receiptDigest);
    expect(second.receiptDigest).toBe(third.receiptDigest);
    expect(first.receiptDigest).toBe(
      "sha256:2880a1f6358fd8a0f36f0f80e640da80923def980203cb41fb25589e65b80561",
    );
    assertZeroMetadataTraps(traps);

    const concurrent = [0, 1, 2, 3].map(() =>
      registry.attach({ descriptor: toProductionDescriptor(base), callback }),
    );
    for (const receipt of concurrent) {
      expect(receipt.receiptDigest).toBe(first.receiptDigest);
    }
    assertZeroMetadataTraps(traps);

    // Only one generation consumed: a different-key attach gets generation 2
    const keyMin = descriptors.get("d-key-min");
    expect(keyMin).toBeDefined();
    if (keyMin) {
      const other = registry.attach({
        descriptor: toProductionDescriptor(keyMin),
        callback: makeCallback("callback-b"),
      });
      expect(other.receiptDigest).toBe(testReceiptDigest("rt-instance-a-001", 2n, keyMin));
    }

    for (const row of FIXTURE.attachCases) {
      if (row.relation === "same" && row.expected === "SUCCESS") {
        // Retry path covered: first attach + same-callback retry inside driveAttachRow
        driveAttachRow(row, descriptors);
      }
    }
  });

  // -------------------------------------------------------------------------
  // CASE-04 duplicate (+ fixture different-callback rows)
  // -------------------------------------------------------------------------
  it("CASE-04 duplicate: different callback identity → ATTACHMENT_DUPLICATE; original remains", () => {
    const callbackA = makeCallback("callback-a");
    const callbackB = makeCallback("callback-b");
    const registry = createRegistry("rt-instance-a-001");
    const descriptor = toProductionDescriptor(base);

    const receipt = registry.attach({ descriptor, callback: callbackA });
    try {
      registry.attach({ descriptor: toProductionDescriptor(base), callback: callbackB });
      expect.fail("expected ATTACHMENT_DUPLICATE");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_DUPLICATE");
      assertNoLeak(error, [base.key, base.version, base.fingerprint, receipt.receiptDigest]);
    }

    const lease = registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    expect(Object.is(lease.callback, callbackA)).toBe(true);
    expect(Object.is(lease.callback, callbackB)).toBe(false);
    expect(lease.attachmentReceiptDigest).toBe(receipt.receiptDigest);

    for (const row of FIXTURE.attachCases) {
      if (row.expected === "ATTACHMENT_DUPLICATE" || row.relation === "different-callback") {
        driveAttachRow(row, descriptors);
      }
    }
  });

  // -------------------------------------------------------------------------
  // CASE-05 mismatch (+ fixture version/fingerprint drift rows)
  // -------------------------------------------------------------------------
  it("CASE-05 mismatch: version/fingerprint drift on attach/resolve/detach", () => {
    const callback = makeCallback("callback-a");
    const registry = createRegistry("rt-instance-a-001");
    const versionDrift = descriptors.get("d-version-drift");
    const fingerprintDrift = descriptors.get("d-fingerprint-drift");
    expect(versionDrift).toBeDefined();
    expect(fingerprintDrift).toBeDefined();
    if (!versionDrift || !fingerprintDrift) {
      return;
    }

    const receipt = registry.attach({
      descriptor: toProductionDescriptor(base),
      callback,
    });

    for (const drift of [versionDrift, fingerprintDrift]) {
      try {
        registry.attach({
          descriptor: toProductionDescriptor(drift),
          callback,
        });
        expect.fail("expected ATTACHMENT_MISMATCH on attach");
      } catch (error) {
        expectAdminError(error, "ATTACHMENT_MISMATCH");
        assertNoLeak(error, [
          base.version,
          base.fingerprint,
          drift.version,
          drift.fingerprint,
          receipt.receiptDigest,
        ]);
      }

      try {
        registry.resolveUseLease({ descriptor: toProductionDescriptor(drift) });
        expect.fail("expected ATTACHMENT_MISMATCH on resolve");
      } catch (error) {
        expectAdminError(error, "ATTACHMENT_MISMATCH");
        assertNoLeak(error, [base.version, base.fingerprint, receipt.receiptDigest]);
      }

      try {
        registry.detach({
          descriptor: toProductionDescriptor(drift),
          expectedAttachmentReceiptDigest: receipt.receiptDigest,
        });
        expect.fail("expected ATTACHMENT_MISMATCH on detach");
      } catch (error) {
        expectAdminError(error, "ATTACHMENT_MISMATCH");
        assertNoLeak(error, [base.version, base.fingerprint, receipt.receiptDigest]);
      }
    }

    const lease = registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    expect(Object.is(lease.callback, callback)).toBe(true);

    for (const row of FIXTURE.attachCases) {
      if (
        row.expected === "ATTACHMENT_MISMATCH" ||
        row.relation === "version-drift" ||
        row.relation === "fingerprint-drift"
      ) {
        driveAttachRow(row, descriptors);
      }
    }
  });

  // -------------------------------------------------------------------------
  // CASE-06 resolve (+ fixture two-resolves row with literal lease digests)
  // -------------------------------------------------------------------------
  it("CASE-06 resolve: two leases same receipt/callback, distinct literal lease digests", () => {
    const { callback, traps } = makeCallableMetadataTrapCallback("callback-a");
    const registry = createRegistry("rt-instance-a-001");
    const receipt = registry.attach({
      descriptor: toProductionDescriptor(base),
      callback,
    });
    assertZeroMetadataTraps(traps);

    const lease1 = registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    const lease2 = registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    assertZeroMetadataTraps(traps);

    expect(lease1.attachmentReceiptDigest).toBe(receipt.receiptDigest);
    expect(lease2.attachmentReceiptDigest).toBe(receipt.receiptDigest);
    expect(Object.is(lease1.callback, callback)).toBe(true);
    expect(Object.is(lease2.callback, callback)).toBe(true);
    expect(lease1.leaseDigest).not.toBe(lease2.leaseDigest);

    const expected1 = "sha256:acbe4a9d710b90d05d66718515883cb2bed49cb32a01458bf3647f2c3a699c1c";
    const expected2 = "sha256:02d4414bd8f8dea117aca4784c78303cd251338ec4e39453b2e46a0bd090725d";
    expect(lease1.leaseDigest).toBe(expected1);
    expect(lease2.leaseDigest).toBe(expected2);
    expect(lease1.leaseDigest).toBe(
      testLeaseDigest("rt-instance-a-001", receipt.receiptDigest, 1n, base),
    );
    expect(lease2.leaseDigest).toBe(
      testLeaseDigest("rt-instance-a-001", receipt.receiptDigest, 2n, base),
    );

    assertFrozenMetadata(lease1);
    assertFrozenMetadata(lease2);
    assertFrozenMetadata(lease1.descriptor);
    expect(Object.isFrozen(callback)).toBe(false);

    for (const row of FIXTURE.leaseDetachCases) {
      if (row.order === "two-resolves") {
        driveLeaseDetachRow(row, descriptors);
      }
    }
  });

  // -------------------------------------------------------------------------
  // CASE-07 resolve→detach (+ fixture resolve-then-detach row)
  // -------------------------------------------------------------------------
  it("CASE-07 resolve→detach: issued lease retains old callback; new resolve missing", () => {
    const callback = makeCallback("callback-a");
    const registry = createRegistry("rt-instance-a-001");
    const receipt = registry.attach({
      descriptor: toProductionDescriptor(base),
      callback,
    });

    const lease = registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    expect(lease.leaseDigest).toBe(
      "sha256:acbe4a9d710b90d05d66718515883cb2bed49cb32a01458bf3647f2c3a699c1c",
    );

    registry.detach({
      descriptor: toProductionDescriptor(base),
      expectedAttachmentReceiptDigest: receipt.receiptDigest,
    });

    expect(Object.is(lease.callback, callback)).toBe(true);
    expect(lease.attachmentReceiptDigest).toBe(receipt.receiptDigest);

    try {
      registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
      expect.fail("expected ATTACHMENT_MISSING");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISSING");
    }

    for (const row of FIXTURE.leaseDetachCases) {
      if (row.order === "resolve-then-detach") {
        driveLeaseDetachRow(row, descriptors);
      }
    }
  });

  // -------------------------------------------------------------------------
  // CASE-08 detach→resolve (+ fixture detach-then-resolve row)
  // -------------------------------------------------------------------------
  it("CASE-08 detach→resolve: detach first → resolve missing; no callback returned", () => {
    const callback = makeCallback("callback-a");
    const registry = createRegistry("rt-instance-a-001");
    const receipt = registry.attach({
      descriptor: toProductionDescriptor(base),
      callback,
    });

    registry.detach({
      descriptor: toProductionDescriptor(base),
      expectedAttachmentReceiptDigest: receipt.receiptDigest,
    });

    try {
      registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
      expect.fail("expected ATTACHMENT_MISSING");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISSING");
      assertNoLeak(error);
    }

    for (const row of FIXTURE.leaseDetachCases) {
      if (row.order === "detach-then-resolve") {
        driveLeaseDetachRow(row, descriptors);
      }
    }
  });

  // -------------------------------------------------------------------------
  // CASE-09 ABA (+ fixture detach-reattach-old-detach row)
  // -------------------------------------------------------------------------
  it("CASE-09 ABA: old detach after reattach mismatches; new callback still resolves", () => {
    const callbackA = makeCallback("callback-a");
    const callbackB = makeCallback("callback-b");
    const registry = createRegistry("rt-instance-a-001");

    const oldReceipt = registry.attach({
      descriptor: toProductionDescriptor(base),
      callback: callbackA,
    });
    expect(oldReceipt.receiptDigest).toBe(
      "sha256:2880a1f6358fd8a0f36f0f80e640da80923def980203cb41fb25589e65b80561",
    );

    registry.detach({
      descriptor: toProductionDescriptor(base),
      expectedAttachmentReceiptDigest: oldReceipt.receiptDigest,
    });

    const newReceipt = registry.attach({
      descriptor: toProductionDescriptor(base),
      callback: callbackB,
    });
    expect(newReceipt.receiptDigest).toBe(
      "sha256:2974f5e38cda16105b66adefceb3d69c24248082e0e3e393fd797a9e237a1013",
    );
    expect(newReceipt.receiptDigest).not.toBe(oldReceipt.receiptDigest);
    expect(newReceipt.receiptDigest).toBe(testReceiptDigest("rt-instance-a-001", 2n, base));

    try {
      registry.detach({
        descriptor: toProductionDescriptor(base),
        expectedAttachmentReceiptDigest: oldReceipt.receiptDigest,
      });
      expect.fail("expected ATTACHMENT_MISMATCH for stale detach");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISMATCH");
      assertNoLeak(error, [oldReceipt.receiptDigest, newReceipt.receiptDigest]);
    }

    const lease = registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    expect(Object.is(lease.callback, callbackB)).toBe(true);
    expect(lease.attachmentReceiptDigest).toBe(newReceipt.receiptDigest);
    expect(lease.leaseDigest).toBe(
      "sha256:2acfb0c4ab87f952e1c4571f9c92b74c2afdbe4b4a375946076beaffb26462c9",
    );
    expect(lease.leaseDigest).toBe(
      testLeaseDigest("rt-instance-a-001", newReceipt.receiptDigest, 1n, base),
    );

    for (const row of FIXTURE.leaseDetachCases) {
      if (row.order === "detach-reattach-old-detach") {
        driveLeaseDetachRow(row, descriptors);
      }
    }
  });

  // -------------------------------------------------------------------------
  // CASE-10 restart (+ fixture restartCases)
  // -------------------------------------------------------------------------
  it("CASE-10 restart: new empty registry missing until exact reattach", () => {
    const callback = makeCallback("callback-a");
    const oldRegistry = createRegistry("rt-instance-a-001");
    const oldReceipt = oldRegistry.attach({
      descriptor: toProductionDescriptor(base),
      callback,
    });
    expect(oldReceipt.receiptDigest).toBe(
      "sha256:2880a1f6358fd8a0f36f0f80e640da80923def980203cb41fb25589e65b80561",
    );

    const newRegistry = createRegistry("rt-instance-b-002");

    try {
      newRegistry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
      expect.fail("expected ATTACHMENT_MISSING after restart");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISSING");
    }

    const reattach = newRegistry.attach({
      descriptor: toProductionDescriptor(base),
      callback: makeCallback("callback-a"),
    });
    expect(reattach.receiptDigest).toBe(
      "sha256:9430a3c78e475ed13ffdc0741a86c5b6d5d53d394d85de1acd9a62ef0075587d",
    );
    expect(reattach.receiptDigest).toBe(testReceiptDigest("rt-instance-b-002", 1n, base));
    expect(reattach.receiptDigest).not.toBe(oldReceipt.receiptDigest);

    const lease = newRegistry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    expect(lease.runtimeInstanceId).toBe("rt-instance-b-002");
    expect(lease.attachmentReceiptDigest).toBe(reattach.receiptDigest);

    for (const row of FIXTURE.restartCases) {
      driveRestartRow(row, descriptors);
    }
  });

  // -------------------------------------------------------------------------
  // CASE-11 validation (closed invalidCases + zero-delta probes)
  // -------------------------------------------------------------------------
  it("CASE-11 validation: closed shape / ref.kind / bounds / noncallable / redaction", () => {
    const requiredVariants = new Set<InvalidVariant>(INVALID_VARIANTS);
    const seen = new Set<string>();

    for (const inv of FIXTURE.invalidCases) {
      seen.add(inv.variant);
      runInvalidCase(inv, base);
    }

    for (const variant of requiredVariants) {
      expect(seen.has(variant)).toBe(true);
    }
  });

  // -------------------------------------------------------------------------
  // CASE-12 copy/freeze
  // -------------------------------------------------------------------------
  it("CASE-12 copy/freeze: caller mutation does not affect stored comparison; metadata frozen", () => {
    const callback = makeCallback("callback-a");
    const registry = createRegistry("rt-instance-a-001");
    const mutableRef = {
      kind: "synthetic-executable" as const,
      id: "exec-tool-1",
      revision: 1,
    };
    const mutableDescriptor: {
      ref: typeof mutableRef;
      key: string;
      version: string;
      fingerprint: AttachmentDigest;
    } = {
      ref: mutableRef,
      key: "main",
      version: "1.0.0",
      fingerprint: base.fingerprint,
    };

    const receipt = registry.attach({
      descriptor: mutableDescriptor,
      callback,
    });

    mutableDescriptor.key = "mutated";
    mutableDescriptor.version = "9.9.9";
    mutableDescriptor.fingerprint =
      "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
    mutableRef.id = "mutated-id";
    mutableRef.revision = 99;

    const lease = registry.resolveUseLease({
      descriptor: toProductionDescriptor(base),
    });
    expect(lease.attachmentReceiptDigest).toBe(receipt.receiptDigest);
    expect(lease.descriptor.key).toBe("main");
    expect(lease.descriptor.version).toBe("1.0.0");
    expect(lease.descriptor.ref.id).toBe("exec-tool-1");

    assertFrozenMetadata(receipt);
    assertFrozenMetadata(receipt.descriptor);
    assertFrozenMetadata(receipt.descriptor.ref);
    assertFrozenMetadata(lease);
    assertFrozenMetadata(lease.descriptor);
    expect(receipt.descriptor).not.toBe(mutableDescriptor);
    expect(receipt.descriptor.ref).not.toBe(mutableRef);

    expect(() => {
      (receipt as { runtimeInstanceId: string }).runtimeInstanceId = "x";
    }).toThrow();
    expect(() => {
      (lease.descriptor as { key: string }).key = "x";
    }).toThrow();

    expect(Object.is(lease.callback, callback)).toBe(true);
    expect(Object.isFrozen(callback)).toBe(false);
  });

  // -------------------------------------------------------------------------
  // CASE-13 callback failure boundary
  // -------------------------------------------------------------------------
  it("CASE-13 callback failure boundary: registry never invokes; consumer throw unwrapped", () => {
    const tracker = { count: 0 };
    const callback = makeCallback("callback-b", tracker);
    const registry = createRegistry("rt-instance-a-001");
    const receipt = registry.attach({
      descriptor: toProductionDescriptor(base),
      callback,
    });
    expect(tracker.count).toBe(0);

    const lease = registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    expect(tracker.count).toBe(0);

    try {
      lease.callback();
      expect.fail("expected consumer throw");
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(PRIVATE_MARKER);
      expect(isAdminError(error) && (error as AdminError).code === "ATTACHMENT_MISSING").toBe(
        false,
      );
    }
    expect(tracker.count).toBe(1);

    const lease2 = registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
    expect(Object.is(lease2.callback, callback)).toBe(true);

    registry.detach({
      descriptor: toProductionDescriptor(base),
      expectedAttachmentReceiptDigest: receipt.receiptDigest,
    });

    try {
      registry.resolveUseLease({ descriptor: toProductionDescriptor(base) });
      expect.fail("expected missing after detach");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISSING");
    }
  });

  // -------------------------------------------------------------------------
  // CASE-14 source scan + real primitive-failure mutant oracle
  // -------------------------------------------------------------------------
  it("CASE-14 source scan: one private Map, two bigint counters, no forbidden seams", async () => {
    // Capture closed base for mutant oracles (definite FixtureDescriptor for nested closures).
    const baseFound = descriptors.get("d-base");
    if (baseFound === undefined) {
      throw new Error("fixture missing d-base");
    }
    const baseEntry: FixtureDescriptor = baseFound;

    const sourcePath = join(
      dirname(fileURLToPath(import.meta.url)),
      "../../src/admin/core/application/attachment-registry.ts",
    );
    const source = readFileSync(sourcePath, "utf8");

    const mapMatches = source.match(/new Map\b/g) ?? [];
    expect(mapMatches.length).toBe(1);

    expect(source).toMatch(/nextAttachmentGeneration\s*=\s*1n/);
    expect(source).toMatch(/nextLeaseSequence\s*=\s*1n/);
    expect(source).toMatch(/let nextAttachmentGeneration = 1n/);
    expect(source).toMatch(/let nextLeaseSequence = 1n/);

    expect(source).not.toMatch(/Number\(\s*nextAttachmentGeneration\s*\)/);
    expect(source).not.toMatch(/Number\(\s*nextLeaseSequence\s*\)/);
    expect(source).toMatch(/\.toString\(10\)/);

    expect(source).toMatch(/from ["']\.\.\/\.\.\/\.\.\/kernel\/identity\.js["']/);
    expect(source).toMatch(/from ["']\.\.\/\.\.\/\.\.\/kernel\/sha256\.js["']/);
    expect(source).toMatch(/from ["']\.\.\/domain\/errors\.js["']/);
    expect(source).toMatch(/from ["']\.\.\/domain\/exact-ref\.js["']/);

    // Contract-mismatch normalization must exist; hostile thrown-object classifier must not.
    expect(source).toMatch(/function rejectContractMismatch\b/);
    expect(source).toMatch(/function safeValidateExactRef\b/);
    expect(source).toMatch(/function safeCanonicalExactRefBytes\b/);
    expect(source).toMatch(/function safeSha256Digest\b/);
    expect(source).not.toMatch(/function isAdminError\b/);
    expect(source).not.toMatch(/"code"\s+in\s+/);
    expect(source).not.toMatch(/error\.code\s*===\s*["']ADMIN_INPUT_INVALID["']/);

    expect(source).not.toMatch(/WeakMap/);
    expect(source).not.toMatch(/globalThis/);
    expect(source).not.toMatch(/AtomicStore|createStore|filesystem|readFile|writeFile/);
    expect(source).not.toMatch(/\bClock\b|\bDate\.now\b|\bMath\.random\b|setTimeout|setInterval/);
    expect(source).not.toMatch(/node:crypto|createHash|webcrypto|crypto\.subtle/);
    expect(source).not.toMatch(/host\/contract/);
    expect(source).not.toMatch(/JSON\.stringify\(\s*callback/);
    expect(source).not.toMatch(/callback\s*\(/);
    expect(source).not.toMatch(/^const\s+\w*[Rr]egistry\w*\s*=\s*new Map/m);
    expect(source).not.toMatch(/^let\s+\w*[Ss]lots\w*\s*=\s*new Map/m);

    expect(source).toMatch(/sha256Digest/);
    expect(source).toMatch(/createAdminError/);
    expect(source).toMatch(/validateExactRef/);
    expect(source).toMatch(/canonicalExactRefBytes/);

    // ---------------------------------------------------------------------
    // Opaque identity correction matrix (OBJ-01..07, PRIM-01)
    // ---------------------------------------------------------------------

    // Existing function compatibility remains available through the generic
    // identity surface and keeps the established receipt/lease bytes.
    const functionRegistry = createExecutableAttachmentRegistry<
      "synthetic-executable",
      unknown
    >({ runtimeInstanceId: "rt-opaque-function-001" });
    const functionInvokeTracker = { count: 0 };
    const { callback: functionCallback, traps: functionCallbackTraps } =
      makeCallableMetadataTrapCallback("callback-a", functionInvokeTracker);
    const functionReceipt = functionRegistry.attach({
      descriptor: toProductionDescriptor(baseEntry),
      callback: functionCallback,
    });
    expect(functionReceipt.receiptDigest).toBe(
      testReceiptDigest("rt-opaque-function-001", 1n, baseEntry),
    );
    const functionLease = functionRegistry.resolveUseLease({
      descriptor: toProductionDescriptor(baseEntry),
    });
    expect(Object.is(functionLease.callback, functionCallback)).toBe(true);
    expect(functionInvokeTracker.count).toBe(0);
    assertZeroMetadataTraps(functionCallbackTraps);

    // OBJ-01 / OBJ-02 / OBJ-03: frozen objects attach, retry by identity, and
    // cannot be replaced by a different object under the same descriptor.
    const objectRegistry = createExecutableAttachmentRegistry<
      "synthetic-executable",
      unknown
    >({ runtimeInstanceId: "rt-opaque-object-001" });
    const firstObject = Object.freeze({ provider: "opaque-first" });
    const secondObject = Object.freeze({ provider: "opaque-second" });
    const objectReceipt = objectRegistry.attach({
      descriptor: toProductionDescriptor(baseEntry),
      callback: firstObject,
    });
    expect(objectReceipt.receiptDigest).toBe(
      testReceiptDigest("rt-opaque-object-001", 1n, baseEntry),
    );
    const objectFirstLease = objectRegistry.resolveUseLease({
      descriptor: toProductionDescriptor(baseEntry),
    });
    expect(Object.is(objectFirstLease.callback, firstObject)).toBe(true);
    assertFrozenMetadata(objectFirstLease);

    const objectRetry = objectRegistry.attach({
      descriptor: toProductionDescriptor(baseEntry),
      callback: firstObject,
    });
    expect(objectRetry.receiptDigest).toBe(objectReceipt.receiptDigest);

    try {
      objectRegistry.attach({
        descriptor: toProductionDescriptor(baseEntry),
        callback: secondObject,
      });
      expect.fail("expected ATTACHMENT_DUPLICATE for a different object identity");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_DUPLICATE");
      assertNoLeak(error, [PRIVATE_MARKER]);
    }
    const objectAfterDuplicateLease = objectRegistry.resolveUseLease({
      descriptor: toProductionDescriptor(baseEntry),
    });
    expect(Object.is(objectAfterDuplicateLease.callback, firstObject)).toBe(true);

    // A failed object retry must not consume a new generation.
    const keyMinEntry = descriptors.get("d-key-min");
    if (keyMinEntry === undefined) {
      throw new Error("fixture missing d-key-min");
    }
    const objectOtherSlotReceipt = objectRegistry.attach({
      descriptor: toProductionDescriptor(keyMinEntry),
      callback: firstObject,
    });
    expect(objectOtherSlotReceipt.receiptDigest).toBe(
      testReceiptDigest("rt-opaque-object-001", 2n, keyMinEntry),
    );

    // OBJ-04: an issued lease keeps the exact opaque reference after detach.
    objectRegistry.detach({
      descriptor: toProductionDescriptor(baseEntry),
      expectedAttachmentReceiptDigest: objectReceipt.receiptDigest,
    });
    expect(Object.is(objectFirstLease.callback, firstObject)).toBe(true);
    try {
      objectRegistry.resolveUseLease({ descriptor: toProductionDescriptor(baseEntry) });
      expect.fail("expected ATTACHMENT_MISSING after object detach");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISSING");
    }

    // OBJ-05: detach → reattach has a new receipt; an old detach guard cannot
    // remove the new object identity.
    const objectReattachReceipt = objectRegistry.attach({
      descriptor: toProductionDescriptor(baseEntry),
      callback: secondObject,
    });
    expect(objectReattachReceipt.receiptDigest).toBe(
      testReceiptDigest("rt-opaque-object-001", 3n, baseEntry),
    );
    try {
      objectRegistry.detach({
        descriptor: toProductionDescriptor(baseEntry),
        expectedAttachmentReceiptDigest: objectReceipt.receiptDigest,
      });
      expect.fail("expected ATTACHMENT_MISMATCH for the old object receipt");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISMATCH");
    }
    const objectReattachLease = objectRegistry.resolveUseLease({
      descriptor: toProductionDescriptor(baseEntry),
    });
    expect(Object.is(objectReattachLease.callback, secondObject)).toBe(true);

    // OBJ-06: a new Runtime registry starts empty and can reattach the same
    // exact object without manufacturing a wrapper or cache identity.
    const restartedObjectRegistry = createExecutableAttachmentRegistry<
      "synthetic-executable",
      unknown
    >({ runtimeInstanceId: "rt-opaque-restart-002" });
    try {
      restartedObjectRegistry.resolveUseLease({
        descriptor: toProductionDescriptor(baseEntry),
      });
      expect.fail("expected ATTACHMENT_MISSING before object reattach");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISSING");
    }
    const restartedObjectReceipt = restartedObjectRegistry.attach({
      descriptor: toProductionDescriptor(baseEntry),
      callback: firstObject,
    });
    expect(restartedObjectReceipt.receiptDigest).toBe(
      testReceiptDigest("rt-opaque-restart-002", 1n, baseEntry),
    );
    const restartedObjectLease = restartedObjectRegistry.resolveUseLease({
      descriptor: toProductionDescriptor(baseEntry),
    });
    expect(Object.is(restartedObjectLease.callback, firstObject)).toBe(true);

    // OBJ-07: a hostile non-callable Proxy has throwing getters/coercions and
    // records every metadata/freeze trap. `typeof` and `Object.is` must leave
    // every count at zero while attach/resolve still succeeds.
    const proxyObjectRegistry = createExecutableAttachmentRegistry<
      "synthetic-executable",
      unknown
    >({ runtimeInstanceId: "rt-opaque-proxy-003" });
    const { callback: proxyObject, traps: proxyObjectTraps } = makeOpaqueObjectIdentity();
    const proxyObjectReceipt = proxyObjectRegistry.attach({
      descriptor: toProductionDescriptor(baseEntry),
      callback: proxyObject,
    });
    expect(proxyObjectReceipt.receiptDigest).toBe(
      testReceiptDigest("rt-opaque-proxy-003", 1n, baseEntry),
    );
    const proxyObjectLease = proxyObjectRegistry.resolveUseLease({
      descriptor: toProductionDescriptor(baseEntry),
    });
    expect(Object.is(proxyObjectLease.callback, proxyObject)).toBe(true);
    assertZeroOpaqueObjectTraps(proxyObjectTraps);

    // PRIM-01: every primitive/null identity rejects before a slot or either
    // counter is allocated. Symbol description must not leak via coercion.
    const primitiveRegistry = createExecutableAttachmentRegistry<
      "synthetic-executable",
      unknown
    >({ runtimeInstanceId: "rt-opaque-primitive-004" });
    const primitiveCallbacks: readonly unknown[] = [
      null,
      undefined,
      "not-an-opaque-identity",
      1,
      true,
      1n,
      Symbol(PRIVATE_MARKER),
    ];
    let previousPrimitiveError: unknown;
    for (const callback of primitiveCallbacks) {
      try {
        primitiveRegistry.attach({
          descriptor: toProductionDescriptor(baseEntry),
          callback,
        });
        expect.fail("expected ADMIN_INPUT_INVALID for primitive callback identity");
      } catch (error) {
        expectAdminError(error, "ADMIN_INPUT_INVALID");
        assertNoLeak(error, [PRIVATE_MARKER]);
        if (previousPrimitiveError !== undefined) {
          expect(Object.is(error, previousPrimitiveError)).toBe(false);
        }
        previousPrimitiveError = error;
      }
    }
    try {
      primitiveRegistry.resolveUseLease({ descriptor: toProductionDescriptor(baseEntry) });
      expect.fail("expected ATTACHMENT_MISSING after primitive rejections");
    } catch (error) {
      expectAdminError(error, "ATTACHMENT_MISSING");
    }
    const cleanAfterPrimitiveRejections = primitiveRegistry.attach({
      descriptor: toProductionDescriptor(baseEntry),
      callback: functionCallback,
    });
    expect(cleanAfterPrimitiveRejections.receiptDigest).toBe(
      testReceiptDigest("rt-opaque-primitive-004", 1n, baseEntry),
    );
    const cleanAfterPrimitiveLease = primitiveRegistry.resolveUseLease({
      descriptor: toProductionDescriptor(baseEntry),
    });
    expect(cleanAfterPrimitiveLease.leaseDigest).toBe(
      testLeaseDigest(
        "rt-opaque-primitive-004",
        cleanAfterPrimitiveRejections.receiptDigest,
        1n,
        baseEntry,
      ),
    );
    expect(Object.is(cleanAfterPrimitiveLease.callback, functionCallback)).toBe(true);
    expect(functionInvokeTracker.count).toBe(0);
    assertZeroMetadataTraps(functionCallbackTraps);

    // The runtime gate itself must remain a pure typeof/Object.is check; the
    // opaque Proxy oracle above catches any callback metadata observation.
    expect(source).toMatch(
      /typeof callback !== "function"\s*&&\s*\(\s*typeof callback !== "object"\s*\|\|\s*Object\.is\(callback,\s*null\)\s*\)/,
    );
    expect(source).not.toMatch(/Object\.(?:freeze|seal)\(\s*callback\s*\)/);
    expect(source).not.toMatch(
      /callback\.(?:apply|bind|call|constructor|name|prototype|toString|valueOf)\b/,
    );

    // Real mutant oracle via module mock temp-substitutes (not string-only registration).
    const RAW_VALIDATE = "RAW_VALIDATE_PRIMITIVE_LEAK_marker";
    const RAW_CANONICAL = "RAW_CANONICAL_BYTES_LEAK_marker";
    const RAW_SHA = "RAW_SHA256_LEAK_marker";
    const RAW_PROXY = "RAW_PROXY_CLASSIFIER_LEAK_marker";
    const BAD_DIGEST = "SHA256:NOT-A-VALID-DIGEST";

    const validDescriptor = toProductionDescriptor(baseEntry);
    const validCallback = makeCallback("callback-a");
    const EXACT_REF_SPEC = "../../src/admin/core/domain/exact-ref.js";
    const SHA256_SPEC = "../../src/kernel/sha256.js";

    function expectContractMismatchNoLeak(
      run: () => void,
      forbidden: readonly string[],
    ): void {
      try {
        run();
        expect.fail("expected CONTRACT_MISMATCH");
      } catch (error) {
        expectAdminError(error, "CONTRACT_MISMATCH");
        const blob = [
          isAdminError(error) ? error.message : "",
          isAdminError(error) ? error.code : "",
          JSON.stringify(error),
          error instanceof Error ? error.message : String(error),
        ].join("\n");
        for (const token of forbidden) {
          expect(blob).not.toContain(token);
        }
      }
    }

    async function withCleanMocks(
      setup: () => void,
    ): Promise<typeof import("../../src/admin/core/application/attachment-registry.js")> {
      vi.doUnmock(EXACT_REF_SPEC);
      vi.doUnmock(SHA256_SPEC);
      vi.resetModules();
      setup();
      return import("../../src/admin/core/application/attachment-registry.js");
    }

    // Mutant 1: validateExactRef throws raw Error
    {
      const mod = await withCleanMocks(() => {
        vi.doMock(EXACT_REF_SPEC, () => ({
          validateExactRef: () => {
            throw new Error(RAW_VALIDATE);
          },
          canonicalExactRefBytes: () => new Uint8Array([1, 2, 3]),
        }));
      });
      const registry = mod.createExecutableAttachmentRegistry({
        runtimeInstanceId: "rt-instance-a-001",
      });
      expectContractMismatchNoLeak(() => {
        registry.attach({ descriptor: validDescriptor, callback: validCallback });
      }, [RAW_VALIDATE]);
    }

    // Mutant 2: validateExactRef throws hostile Proxy (old `in`/`.code` classifier bait)
    {
      const hostile = new Proxy({}, {
        has() {
          throw new Error(RAW_PROXY);
        },
        get() {
          throw new Error(RAW_PROXY);
        },
        ownKeys() {
          throw new Error(RAW_PROXY);
        },
        getOwnPropertyDescriptor() {
          throw new Error(RAW_PROXY);
        },
      });
      const mod = await withCleanMocks(() => {
        vi.doMock(EXACT_REF_SPEC, () => ({
          validateExactRef: () => {
            throw hostile;
          },
          canonicalExactRefBytes: () => new Uint8Array([1]),
        }));
      });
      const registry = mod.createExecutableAttachmentRegistry({
        runtimeInstanceId: "rt-instance-a-001",
      });
      expectContractMismatchNoLeak(() => {
        registry.attach({ descriptor: validDescriptor, callback: validCallback });
      }, [RAW_PROXY]);
    }

    // Mutant 3: canonicalExactRefBytes throws
    {
      const mod = await withCleanMocks(() => {
        vi.doMock(EXACT_REF_SPEC, () => ({
          validateExactRef: (_ref: unknown, kind: string) =>
            Object.freeze({ kind, id: base.id, revision: base.revision }),
          canonicalExactRefBytes: () => {
            throw new Error(RAW_CANONICAL);
          },
        }));
      });
      const registry = mod.createExecutableAttachmentRegistry({
        runtimeInstanceId: "rt-instance-a-001",
      });
      expectContractMismatchNoLeak(() => {
        registry.attach({ descriptor: validDescriptor, callback: validCallback });
      }, [RAW_CANONICAL]);
    }

    // Mutant 4: canonicalExactRefBytes returns invalid non-Uint8Array
    {
      const mod = await withCleanMocks(() => {
        vi.doMock(EXACT_REF_SPEC, () => ({
          validateExactRef: (_ref: unknown, kind: string) =>
            Object.freeze({ kind, id: base.id, revision: base.revision }),
          canonicalExactRefBytes: () => [9, 9, 9],
        }));
      });
      const registry = mod.createExecutableAttachmentRegistry({
        runtimeInstanceId: "rt-instance-a-001",
      });
      expectContractMismatchNoLeak(() => {
        registry.attach({ descriptor: validDescriptor, callback: validCallback });
      }, ["9,9,9"]);
    }

    // Mutant 5: sha256Digest throws (exact-ref stays real via importOriginal)
    {
      const mod = await withCleanMocks(() => {
        vi.doMock(EXACT_REF_SPEC, async (importOriginal) => {
          const actual = await importOriginal<
            typeof import("../../src/admin/core/domain/exact-ref.js")
          >();
          return actual;
        });
        vi.doMock(SHA256_SPEC, () => ({
          sha256Digest: () => {
            throw new Error(RAW_SHA);
          },
        }));
      });
      const registry = mod.createExecutableAttachmentRegistry({
        runtimeInstanceId: "rt-instance-a-001",
      });
      expectContractMismatchNoLeak(() => {
        registry.attach({ descriptor: validDescriptor, callback: validCallback });
      }, [RAW_SHA]);
    }

    // Mutant 6: sha256Digest returns invalid digest shape
    {
      const mod = await withCleanMocks(() => {
        vi.doMock(EXACT_REF_SPEC, async (importOriginal) => {
          const actual = await importOriginal<
            typeof import("../../src/admin/core/domain/exact-ref.js")
          >();
          return actual;
        });
        vi.doMock(SHA256_SPEC, () => ({
          sha256Digest: () => BAD_DIGEST,
        }));
      });
      const registry = mod.createExecutableAttachmentRegistry({
        runtimeInstanceId: "rt-instance-a-001",
      });
      expectContractMismatchNoLeak(() => {
        registry.attach({ descriptor: validDescriptor, callback: validCallback });
      }, [BAD_DIGEST, "NOT-A-VALID-DIGEST"]);
    }

    /**
     * After CONTRACT_MISMATCH attach under a bad validateExactRef return, flip the
     * mock to accepted closed frozen output so resolve/attach can prove zero
     * slot/generation effect (missing then gen-1 success).
     */
    async function proveZeroEffectAfterInvalidValidateReturn(
      badValidate: (ref: unknown, kind: string) => unknown,
      forbidden: readonly string[],
    ): Promise<void> {
      const state = { bad: true };

      const mod = await withCleanMocks(() => {
        vi.doMock(EXACT_REF_SPEC, async (importOriginal) => {
          const actual = await importOriginal<
            typeof import("../../src/admin/core/domain/exact-ref.js")
          >();
          return {
            validateExactRef: (ref: unknown, kind: string) => {
              if (state.bad) {
                return badValidate(ref, kind);
              }
              return Object.freeze({
                kind,
                id: baseEntry.id,
                revision: baseEntry.revision,
              });
            },
            canonicalExactRefBytes: actual.canonicalExactRefBytes,
          };
        });
        vi.doMock(SHA256_SPEC, async (importOriginal) => {
          const actual = await importOriginal<
            typeof import("../../src/kernel/sha256.js")
          >();
          return actual;
        });
      });

      const registry = mod.createExecutableAttachmentRegistry({
        runtimeInstanceId: "rt-instance-a-001",
      });
      expectContractMismatchNoLeak(() => {
        registry.attach({ descriptor: validDescriptor, callback: validCallback });
      }, forbidden);

      // Flip to good returns — registry must still have empty slot + gen still 1n.
      state.bad = false;
      try {
        registry.resolveUseLease({ descriptor: validDescriptor });
        expect.fail("expected ATTACHMENT_MISSING (zero slot after failed attach)");
      } catch (error) {
        expectAdminError(error, "ATTACHMENT_MISSING");
      }
      const clean = registry.attach({
        descriptor: validDescriptor,
        callback: validCallback,
      });
      expect(clean.receiptDigest).toBe(
        testReceiptDigest("rt-instance-a-001", 1n, baseEntry),
      );
    }

    // Mutant 7: validateExactRef invalid return — wrong id + extra key
    {
      const WRONG_ID = "other-id-must-not-bind";
      await proveZeroEffectAfterInvalidValidateReturn(
        (_ref, kind) =>
          Object.freeze({
            kind,
            id: WRONG_ID,
            revision: baseEntry.revision,
            extra: true,
          }),
        [WRONG_ID],
      );
    }

    // Mutant 8: validateExactRef invalid return — unfrozen object
    {
      await proveZeroEffectAfterInvalidValidateReturn(
        (_ref, kind) => ({
          kind,
          id: baseEntry.id,
          revision: baseEntry.revision,
        }),
        [],
      );
    }

    // Mutant 9: validateExactRef invalid return — accessor properties
    {
      const RAW_ACCESSOR = "RAW_VALIDATED_ACCESSOR_LEAK_marker";
      await proveZeroEffectAfterInvalidValidateReturn((_ref, kind) => {
        const obj: Record<string, unknown> = {};
        Object.defineProperty(obj, "kind", {
          enumerable: true,
          get() {
            throw new Error(RAW_ACCESSOR);
          },
        });
        Object.defineProperty(obj, "id", {
          enumerable: true,
          value: baseEntry.id,
        });
        Object.defineProperty(obj, "revision", {
          enumerable: true,
          value: baseEntry.revision,
        });
        // kind unused but keep signature-aligned; freeze after accessors
        void kind;
        return Object.freeze(obj);
      }, [RAW_ACCESSOR]);
    }

    // Mutant 10: validateExactRef invalid return — hostile Proxy late read
    {
      const RAW_LATE = "RAW_VALIDATED_PROXY_LATE_READ_marker";
      await proveZeroEffectAfterInvalidValidateReturn(
        () =>
          new Proxy(
            {
              kind: baseEntry.kind,
              id: baseEntry.id,
              revision: baseEntry.revision,
            },
            {
              getPrototypeOf() {
                throw new Error(RAW_LATE);
              },
              ownKeys() {
                throw new Error(RAW_LATE);
              },
              getOwnPropertyDescriptor() {
                throw new Error(RAW_LATE);
              },
              get() {
                throw new Error(RAW_LATE);
              },
            },
          ),
        [RAW_LATE],
      );
    }

    // Restore clean module graph for any later work in this process.
    vi.doUnmock(EXACT_REF_SPEC);
    vi.doUnmock(SHA256_SPEC);
    vi.resetModules();
  });
});

// ---------------------------------------------------------------------------
// Invalid-case adversarial constructors (closed variants from fixture)
// ---------------------------------------------------------------------------

function runInvalidCase(inv: InvalidCase, base: FixtureDescriptor): void {
  const kindGetCount = { count: 0 };
  let probeRegistry:
    | ExecutableAttachmentRegistry<"synthetic-executable", () => string>
    | undefined;
  let preAttachReceipt: AttachmentReceipt<"synthetic-executable"> | undefined;

  const run = (): void => {
    switch (inv.target) {
      case "factory":
        runFactoryInvalid(inv);
        break;
      case "attach":
        probeRegistry = createRegistrySafe("rt-instance-a-001");
        runAttachInvalidOn(probeRegistry, inv, base);
        break;
      case "resolve":
        probeRegistry = createRegistrySafe("rt-instance-a-001");
        preAttachReceipt = probeRegistry.attach({
          descriptor: toProductionDescriptor(base),
          callback: makeCallback("callback-a"),
        });
        runResolveInvalidOn(probeRegistry, inv, base);
        break;
      case "detach":
        probeRegistry = createRegistrySafe("rt-instance-a-001");
        preAttachReceipt = probeRegistry.attach({
          descriptor: toProductionDescriptor(base),
          callback: makeCallback("callback-a"),
        });
        runDetachInvalidOn(probeRegistry, inv, base, preAttachReceipt);
        break;
      case "descriptor":
        probeRegistry = createRegistrySafe("rt-instance-a-001");
        runDescriptorInvalidOn(probeRegistry, inv, base, kindGetCount);
        break;
      case "callback":
        probeRegistry = createRegistrySafe("rt-instance-a-001");
        runCallbackInvalidOn(probeRegistry, inv, base);
        break;
      default: {
        const _exhaustive: never = inv.target;
        throw new Error(`unexpected target ${String(_exhaustive)}`);
      }
    }
  };

  try {
    run();
    expect.fail(`${inv.caseId} expected ${inv.expectedCode}`);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("expected ") &&
      !(isAdminError(error))
    ) {
      throw error;
    }
    expectAdminError(error, inv.expectedCode);
    assertNoLeak(error, [
      PRIVATE_MARKER,
      base.key,
      base.version,
      base.fingerprint,
      "rt-instance-a-001",
    ]);
  }

  if (
    inv.variant === "ref-kind-accessor" ||
    inv.variant === "ref-kind-proxy-throw"
  ) {
    expect(kindGetCount.count).toBe(0);
  }

  expect(inv.expectedSlotDelta).toBe(0);
  expect(inv.expectedGenerationDelta).toBe(0);
  expect(inv.expectedLeaseDelta).toBe(0);

  if (inv.target === "attach" || inv.target === "descriptor" || inv.target === "callback") {
    expect(probeRegistry).toBeDefined();
    if (probeRegistry) {
      const clean = probeRegistry.attach({
        descriptor: toProductionDescriptor(base),
        callback: makeCallback("callback-a"),
      });
      expect(clean.receiptDigest).toBe(testReceiptDigest("rt-instance-a-001", 1n, base));
    }
  } else if (inv.target === "resolve") {
    expect(probeRegistry).toBeDefined();
    expect(preAttachReceipt).toBeDefined();
    if (probeRegistry && preAttachReceipt) {
      const lease = probeRegistry.resolveUseLease({
        descriptor: toProductionDescriptor(base),
      });
      expect(lease.leaseDigest).toBe(
        testLeaseDigest("rt-instance-a-001", preAttachReceipt.receiptDigest, 1n, base),
      );
    }
  } else if (inv.target === "detach") {
    expect(probeRegistry).toBeDefined();
    expect(preAttachReceipt).toBeDefined();
    if (probeRegistry && preAttachReceipt) {
      const lease = probeRegistry.resolveUseLease({
        descriptor: toProductionDescriptor(base),
      });
      expect(typeof lease.callback).toBe("function");
      expect(lease.attachmentReceiptDigest).toBe(preAttachReceipt.receiptDigest);
      expect(lease.leaseDigest).toBe(
        testLeaseDigest("rt-instance-a-001", preAttachReceipt.receiptDigest, 1n, base),
      );
    }
  }
}

function runFactoryInvalid(inv: InvalidCase): void {
  switch (inv.variant) {
    case "extra-key":
      createExecutableAttachmentRegistry({
        runtimeInstanceId: "rt-instance-a-001",
        extra: true,
      } as unknown as { runtimeInstanceId: string });
      break;
    case "accessor": {
      const input: { runtimeInstanceId?: string } = {};
      Object.defineProperty(input, "runtimeInstanceId", {
        enumerable: true,
        get() {
          return "rt-instance-a-001";
        },
      });
      createExecutableAttachmentRegistry(input as { runtimeInstanceId: string });
      break;
    }
    case "inherited": {
      const proto = { runtimeInstanceId: "rt-instance-a-001" };
      createExecutableAttachmentRegistry(Object.create(proto) as { runtimeInstanceId: string });
      break;
    }
    case "proxy-throw":
      createExecutableAttachmentRegistry(
        throwingProxy({ runtimeInstanceId: "rt-instance-a-001" }),
      );
      break;
    case "runtime-id-shape":
      createExecutableAttachmentRegistry({ runtimeInstanceId: "../evil" });
      break;
    default:
      createExecutableAttachmentRegistry({ runtimeInstanceId: "" });
  }
}

function runAttachInvalidOn(
  registry: ExecutableAttachmentRegistry<"synthetic-executable", () => string>,
  inv: InvalidCase,
  base: FixtureDescriptor,
): void {
  const descriptor = toProductionDescriptor(base);
  const callback = makeCallback("callback-a");

  switch (inv.variant) {
    case "extra-key":
      registry.attach({
        descriptor,
        callback,
        extra: true,
      } as unknown as { descriptor: typeof descriptor; callback: typeof callback });
      break;
    case "accessor": {
      const input: { descriptor?: unknown; callback?: unknown } = {};
      Object.defineProperty(input, "descriptor", {
        enumerable: true,
        get() {
          return descriptor;
        },
      });
      Object.defineProperty(input, "callback", {
        enumerable: true,
        value: callback,
      });
      registry.attach(input as { descriptor: typeof descriptor; callback: typeof callback });
      break;
    }
    case "inherited": {
      const proto = { descriptor, callback };
      registry.attach(Object.create(proto) as { descriptor: typeof descriptor; callback: typeof callback });
      break;
    }
    case "proxy-throw":
      registry.attach(
        throwingProxy({ descriptor, callback }),
      );
      break;
    default:
      registry.attach({ descriptor, callback });
  }
}

function runResolveInvalidOn(
  registry: ExecutableAttachmentRegistry<"synthetic-executable", () => string>,
  inv: InvalidCase,
  base: FixtureDescriptor,
): void {
  const descriptor = toProductionDescriptor(base);

  switch (inv.variant) {
    case "extra-key":
      registry.resolveUseLease({
        descriptor,
        extra: true,
      } as unknown as { descriptor: typeof descriptor });
      break;
    case "accessor": {
      const input: { descriptor?: unknown } = {};
      Object.defineProperty(input, "descriptor", {
        enumerable: true,
        get() {
          return descriptor;
        },
      });
      registry.resolveUseLease(input as { descriptor: typeof descriptor });
      break;
    }
    case "inherited": {
      const proto = { descriptor };
      registry.resolveUseLease(Object.create(proto) as { descriptor: typeof descriptor });
      break;
    }
    case "proxy-throw":
      registry.resolveUseLease(throwingProxy({ descriptor }));
      break;
    default:
      registry.resolveUseLease({ descriptor });
  }
}

function runDetachInvalidOn(
  registry: ExecutableAttachmentRegistry<"synthetic-executable", () => string>,
  inv: InvalidCase,
  base: FixtureDescriptor,
  receipt: AttachmentReceipt<"synthetic-executable">,
): void {
  const descriptor = toProductionDescriptor(base);

  switch (inv.variant) {
    case "extra-key":
      registry.detach({
        descriptor,
        expectedAttachmentReceiptDigest: receipt.receiptDigest,
        extra: true,
      } as unknown as {
        descriptor: typeof descriptor;
        expectedAttachmentReceiptDigest: AttachmentDigest;
      });
      break;
    case "accessor": {
      const input: {
        descriptor?: unknown;
        expectedAttachmentReceiptDigest?: unknown;
      } = {};
      Object.defineProperty(input, "descriptor", {
        enumerable: true,
        get() {
          return descriptor;
        },
      });
      Object.defineProperty(input, "expectedAttachmentReceiptDigest", {
        enumerable: true,
        value: receipt.receiptDigest,
      });
      registry.detach(input as {
        descriptor: typeof descriptor;
        expectedAttachmentReceiptDigest: AttachmentDigest;
      });
      break;
    }
    case "inherited": {
      const proto = {
        descriptor,
        expectedAttachmentReceiptDigest: receipt.receiptDigest,
      };
      registry.detach(Object.create(proto) as {
        descriptor: typeof descriptor;
        expectedAttachmentReceiptDigest: AttachmentDigest;
      });
      break;
    }
    case "proxy-throw":
      registry.detach(
        throwingProxy({
          descriptor,
          expectedAttachmentReceiptDigest: receipt.receiptDigest,
        }),
      );
      break;
    case "receipt-digest-shape":
      registry.detach({
        descriptor,
        expectedAttachmentReceiptDigest:
          "SHA256:2880a1f6358fd8a0f36f0f80e640da80923def980203cb41fb25589e65b80561" as AttachmentDigest,
      });
      break;
    case "stale-receipt":
      registry.detach({
        descriptor,
        expectedAttachmentReceiptDigest:
          "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      });
      break;
    default:
      registry.detach({
        descriptor,
        expectedAttachmentReceiptDigest: receipt.receiptDigest,
      });
  }
}

function runDescriptorInvalidOn(
  registry: ExecutableAttachmentRegistry<"synthetic-executable", () => string>,
  inv: InvalidCase,
  base: FixtureDescriptor,
  kindGetCount: { count: number },
): void {
  const callback = makeCallback("callback-a");
  const baseDescriptor = toProductionDescriptor(base);

  switch (inv.variant) {
    case "extra-key":
      registry.attach({
        descriptor: {
          ...baseDescriptor,
          extra: true,
        } as unknown as typeof baseDescriptor,
        callback,
      });
      break;
    case "accessor": {
      const descriptor: Record<string, unknown> = {
        ref: baseDescriptor.ref,
        key: baseDescriptor.key,
        version: baseDescriptor.version,
      };
      Object.defineProperty(descriptor, "fingerprint", {
        enumerable: true,
        get() {
          return base.fingerprint;
        },
      });
      registry.attach({
        descriptor: descriptor as unknown as typeof baseDescriptor,
        callback,
      });
      break;
    }
    case "inherited": {
      const proto = baseDescriptor;
      registry.attach({
        descriptor: Object.create(proto) as typeof baseDescriptor,
        callback,
      });
      break;
    }
    case "proxy-throw":
      registry.attach({
        descriptor: throwingProxy(baseDescriptor),
        callback,
      });
      break;
    case "ref-kind-accessor": {
      const ref: Record<string, unknown> = {
        id: base.id,
        revision: base.revision,
      };
      Object.defineProperty(ref, "kind", {
        enumerable: true,
        get() {
          kindGetCount.count += 1;
          return base.kind;
        },
      });
      registry.attach({
        descriptor: {
          ref: ref as unknown as typeof baseDescriptor.ref,
          key: base.key,
          version: base.version,
          fingerprint: base.fingerprint,
        },
        callback,
      });
      break;
    }
    case "ref-kind-non-enumerable": {
      const ref: Record<string, unknown> = {
        id: base.id,
        revision: base.revision,
      };
      Object.defineProperty(ref, "kind", {
        enumerable: false,
        value: base.kind,
      });
      registry.attach({
        descriptor: {
          ref: ref as unknown as typeof baseDescriptor.ref,
          key: base.key,
          version: base.version,
          fingerprint: base.fingerprint,
        },
        callback,
      });
      break;
    }
    case "ref-kind-proxy-throw": {
      const ref = throwingProxy({
        kind: base.kind,
        id: base.id,
        revision: base.revision,
      });
      registry.attach({
        descriptor: {
          ref: ref as unknown as typeof baseDescriptor.ref,
          key: base.key,
          version: base.version,
          fingerprint: base.fingerprint,
        },
        callback,
      });
      break;
    }
    case "ref-shape":
      registry.attach({
        descriptor: {
          ref: {
            kind: base.kind,
            id: base.id,
          } as unknown as typeof baseDescriptor.ref,
          key: base.key,
          version: base.version,
          fingerprint: base.fingerprint,
        },
        callback,
      });
      break;
    case "key-empty":
      registry.attach({
        descriptor: { ...baseDescriptor, key: "" },
        callback,
      });
      break;
    case "key-over-max":
      registry.attach({
        descriptor: { ...baseDescriptor, key: `K${"x".repeat(128)}` },
        callback,
      });
      break;
    case "key-control":
      registry.attach({
        descriptor: { ...baseDescriptor, key: "bad\nkey" },
        callback,
      });
      break;
    case "version-empty":
      registry.attach({
        descriptor: { ...baseDescriptor, version: "" },
        callback,
      });
      break;
    case "version-over-max":
      registry.attach({
        descriptor: { ...baseDescriptor, version: `V${"y".repeat(64)}` },
        callback,
      });
      break;
    case "fingerprint-uppercase":
      registry.attach({
        descriptor: {
          ...baseDescriptor,
          fingerprint:
            "sha256:7A1E1483F6B6D11BEE14D9852668C063554CA06C9128715AD6C3B8A62BC97D24" as AttachmentDigest,
        },
        callback,
      });
      break;
    case "fingerprint-shape":
      registry.attach({
        descriptor: {
          ...baseDescriptor,
          fingerprint: "md5:not-a-sha" as AttachmentDigest,
        },
        callback,
      });
      break;
    default:
      registry.attach({ descriptor: baseDescriptor, callback });
  }
}

function runCallbackInvalidOn(
  registry: ExecutableAttachmentRegistry<"synthetic-executable", () => string>,
  inv: InvalidCase,
  base: FixtureDescriptor,
): void {
  const descriptor = toProductionDescriptor(base);

  switch (inv.variant) {
    case "callback-non-callable":
      registry.attach({
        descriptor,
        callback: 1 as unknown as () => string,
      });
      break;
    case "private-marker":
      registry.attach({
        descriptor,
        callback: Symbol(PRIVATE_MARKER) as unknown as () => string,
      });
      break;
    default:
      registry.attach({
        descriptor,
        callback: null as unknown as () => string,
      });
  }
}

function createRegistrySafe(
  runtimeInstanceId: string,
): ExecutableAttachmentRegistry<"synthetic-executable", () => string> {
  return createExecutableAttachmentRegistry({ runtimeInstanceId });
}
