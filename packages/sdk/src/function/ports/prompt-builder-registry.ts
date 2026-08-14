import type { ExactRef } from "../../kernel/identity.js";
import type { ExecutableAttachmentRegistry } from "../../kernel/admin/attachment-registry.js";
import { createAdminError, type AdminErrorCode } from "../../kernel/admin/errors.js";
import type {
  PromptBuilderDescriptorV1,
  PromptBuilderV1,
} from "../domain/prompt-builder.js";

export type PromptBuilderCallableV1 = PromptBuilderV1<never>;

export interface PromptBuilderUseLeaseV1<TInput = unknown> {
  readonly functionRef: ExactRef<"product-function">;
  readonly descriptor: PromptBuilderDescriptorV1;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly builder: PromptBuilderV1<TInput>;
}

export type PromptBuilderRegistryFaultV1 =
  | "missing"
  | "mismatch"
  | "duplicate"
  | "contract_mismatch";

export type PromptBuilderRegistryResultV1<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; fault: PromptBuilderRegistryFaultV1 }>;

export interface PromptBuilderRegistryPortV1 {
  attach(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
    builder: PromptBuilderCallableV1;
  }>): PromptBuilderRegistryResultV1<Readonly<{
    runtimeInstanceId: string;
    receiptDigest: `sha256:${string}`;
  }>>;
  resolveUseLease(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
  }>): PromptBuilderRegistryResultV1<Readonly<{
    attachmentReceiptDigest: `sha256:${string}`;
    leaseDigest: `sha256:${string}`;
    builder: PromptBuilderCallableV1;
  }>>;
  detach(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): PromptBuilderRegistryResultV1<undefined>;
}

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const RUNTIME_INSTANCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const RECEIPT_KEYS = Object.freeze(["descriptor", "runtimeInstanceId", "receiptDigest"] as const);
const LEASE_KEYS = Object.freeze([
  "descriptor",
  "runtimeInstanceId",
  "attachmentReceiptDigest",
  "leaseDigest",
  "callback",
] as const);
const GENERIC_DESCRIPTOR_KEYS = Object.freeze(["ref", "key", "version", "fingerprint"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);

const textEncoder = new TextEncoder();

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const length = textEncoder.encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isRuntimeInstanceId(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8Length(value, 1, 256) &&
    RUNTIME_INSTANCE_ID_PATTERN.test(value);
}

function hasOnlyExpectedStringKeys(
  keys: readonly PropertyKey[],
  expected: readonly string[],
): boolean {
  if (keys.length !== expected.length) {
    return false;
  }
  for (const key of keys) {
    if (typeof key !== "string" || !expected.includes(key)) {
      return false;
    }
  }
  return true;
}

function readOwnEnumerableData(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (!hasOnlyExpectedStringKeys(ownKeys, expectedKeys)) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const property = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (!property || !("value" in property) || property.enumerable !== true) {
        return undefined;
      }
      values.push(property.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function hasSameOwnKeys(left: readonly PropertyKey[], right: readonly PropertyKey[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (const key of left) {
    if (!right.includes(key)) {
      return false;
    }
  }
  return true;
}

function isDataDescriptor(
  descriptor: PropertyDescriptor | undefined,
): descriptor is PropertyDescriptor & Readonly<{ value: unknown }> {
  return descriptor !== undefined && "value" in descriptor;
}

/**
 * Only an exact frozen ITEM-06 AdminError is projected. A forged throw never
 * becomes a lifecycle fault merely because it carries a familiar code string.
 */
function readAcceptedAdminErrorCode(error: unknown): AdminErrorCode | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) {
      return undefined;
    }
    const codeDescriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (
      !isDataDescriptor(codeDescriptor) ||
      codeDescriptor.enumerable !== true ||
      typeof codeDescriptor.value !== "string"
    ) {
      return undefined;
    }
    const expected = createAdminError({ code: codeDescriptor.value as AdminErrorCode });
    const actualKeys = Reflect.ownKeys(error);
    const expectedKeys = Reflect.ownKeys(expected);
    if (!hasSameOwnKeys(actualKeys, expectedKeys)) {
      return undefined;
    }
    for (const key of expectedKeys) {
      const actual = Object.getOwnPropertyDescriptor(error, key);
      const canonical = Object.getOwnPropertyDescriptor(expected, key);
      if (!isDataDescriptor(actual) || !isDataDescriptor(canonical)) {
        return undefined;
      }
      if (
        actual.enumerable !== canonical.enumerable ||
        actual.configurable !== canonical.configurable ||
        actual.writable !== canonical.writable ||
        actual.value !== canonical.value
      ) {
        return undefined;
      }
    }
    return codeDescriptor.value as AdminErrorCode;
  } catch {
    return undefined;
  }
}

function projectFault(error: unknown): PromptBuilderRegistryFaultV1 {
  const code = readAcceptedAdminErrorCode(error);
  if (code === "ATTACHMENT_MISSING") {
    return "missing";
  }
  if (code === "ATTACHMENT_MISMATCH") {
    return "mismatch";
  }
  if (code === "ATTACHMENT_DUPLICATE") {
    return "duplicate";
  }
  return "contract_mismatch";
}

function freezeFunctionRef(
  functionRef: ExactRef<"product-function">,
): ExactRef<"product-function"> {
  return Object.freeze({
    kind: functionRef.kind,
    id: functionRef.id,
    revision: functionRef.revision,
  });
}

function toGenericDescriptor(input: Readonly<{
  functionRef: ExactRef<"product-function">;
  descriptor: PromptBuilderDescriptorV1;
  bindingFingerprint: `sha256:${string}`;
}>): Readonly<{
  ref: ExactRef<"product-function">;
  key: string;
  version: string;
  fingerprint: `sha256:${string}`;
}> {
  return Object.freeze({
    ref: freezeFunctionRef(input.functionRef),
    key: input.descriptor.key,
    version: input.descriptor.version,
    fingerprint: input.bindingFingerprint,
  });
}

function descriptorMatches(
  raw: unknown,
  expected: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
  }>,
): boolean {
  const descriptorValues = readOwnEnumerableData(raw, GENERIC_DESCRIPTOR_KEYS);
  if (!descriptorValues || !Object.isFrozen(raw)) {
    return false;
  }
  const refValues = readOwnEnumerableData(descriptorValues[0], REF_KEYS);
  if (!refValues || !Object.isFrozen(descriptorValues[0])) {
    return false;
  }
  return refValues[0] === expected.functionRef.kind &&
    refValues[1] === expected.functionRef.id &&
    refValues[2] === expected.functionRef.revision &&
    descriptorValues[1] === expected.descriptor.key &&
    descriptorValues[2] === expected.descriptor.version &&
    descriptorValues[3] === expected.bindingFingerprint;
}

function isPromptBuilderCallable(value: unknown): value is PromptBuilderCallableV1 {
  return typeof value === "function";
}

function mismatchResult<T>(): PromptBuilderRegistryResultV1<T> {
  return Object.freeze({ ok: false as const, fault: "contract_mismatch" as const });
}

function projectReceipt(
  raw: unknown,
  expected: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
  }>,
): PromptBuilderRegistryResultV1<Readonly<{
  runtimeInstanceId: string;
  receiptDigest: `sha256:${string}`;
}>> {
  const values = readOwnEnumerableData(raw, RECEIPT_KEYS);
  if (!values || !Object.isFrozen(raw)) {
    return mismatchResult();
  }
  const genericDescriptor = values[0];
  const runtimeInstanceId = values[1];
  const receiptDigest = values[2];
  if (
    !descriptorMatches(genericDescriptor, expected) ||
    !isRuntimeInstanceId(runtimeInstanceId) ||
    !isDigest(receiptDigest)
  ) {
    return mismatchResult();
  }
  return Object.freeze({
    ok: true as const,
    value: Object.freeze({ runtimeInstanceId, receiptDigest }),
  });
}

function projectLease(
  raw: unknown,
  expected: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
  }>,
): PromptBuilderRegistryResultV1<Readonly<{
  attachmentReceiptDigest: `sha256:${string}`;
  leaseDigest: `sha256:${string}`;
  builder: PromptBuilderCallableV1;
}>> {
  const values = readOwnEnumerableData(raw, LEASE_KEYS);
  if (!values || !Object.isFrozen(raw)) {
    return mismatchResult();
  }
  const genericDescriptor = values[0];
  const runtimeInstanceId = values[1];
  const attachmentReceiptDigest = values[2];
  const leaseDigest = values[3];
  const callback = values[4];
  if (
    !descriptorMatches(genericDescriptor, expected) ||
    !isRuntimeInstanceId(runtimeInstanceId) ||
    !isDigest(attachmentReceiptDigest) ||
    !isDigest(leaseDigest) ||
    !isPromptBuilderCallable(callback)
  ) {
    return mismatchResult();
  }
  return Object.freeze({
    ok: true as const,
    value: Object.freeze({
      attachmentReceiptDigest,
      leaseDigest,
      builder: callback,
    }),
  });
}

/**
 * Adapts the one injected ITEM-06 registry. It contains no attachment state of
 * its own and never invokes, reads, freezes, hashes, or serializes a builder.
 */
export function createPromptBuilderRegistryPortV1(
  registry: ExecutableAttachmentRegistry<"product-function", PromptBuilderCallableV1>,
): PromptBuilderRegistryPortV1 {
  const attach = (input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
    builder: PromptBuilderCallableV1;
  }>): PromptBuilderRegistryResultV1<Readonly<{
    runtimeInstanceId: string;
    receiptDigest: `sha256:${string}`;
  }>> => {
    try {
      const raw = registry.attach({
        descriptor: toGenericDescriptor(input),
        callback: input.builder,
      });
      return projectReceipt(raw, input);
    } catch (error) {
      return Object.freeze({ ok: false as const, fault: projectFault(error) });
    }
  };

  const resolveUseLease = (input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
  }>): PromptBuilderRegistryResultV1<Readonly<{
    attachmentReceiptDigest: `sha256:${string}`;
    leaseDigest: `sha256:${string}`;
    builder: PromptBuilderCallableV1;
  }>> => {
    try {
      const raw = registry.resolveUseLease({
        descriptor: toGenericDescriptor(input),
      });
      return projectLease(raw, input);
    } catch (error) {
      return Object.freeze({ ok: false as const, fault: projectFault(error) });
    }
  };

  const detach = (input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    bindingFingerprint: `sha256:${string}`;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): PromptBuilderRegistryResultV1<undefined> => {
    try {
      registry.detach({
        descriptor: toGenericDescriptor(input),
        expectedAttachmentReceiptDigest: input.expectedAttachmentReceiptDigest,
      });
      return Object.freeze({ ok: true as const, value: undefined });
    } catch (error) {
      return Object.freeze({ ok: false as const, fault: projectFault(error) });
    }
  };

  return Object.freeze({ attach, resolveUseLease, detach });
}
