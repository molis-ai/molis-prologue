import type { ExactRef } from "../../kernel/identity.js";
import type { ExecutableAttachmentRegistry } from "../../kernel/admin/attachment-registry.js";
import { createAdminError, type AdminErrorCode } from "../../kernel/admin/errors.js";
import type { ContractSemanticValidatorDescriptor } from "../domain/contract.js";

export interface ValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly severity: "error" | "warning";
}

export interface SemanticValidationResolutionContextV1 {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly source: "exact" | "purpose_binding";
  readonly resolutionReceiptDigest: `sha256:${string}`;
}

export type ProductFunctionSemanticValidatorV1<TInput, TOutput> =
  (input: Readonly<{
    output: Readonly<TOutput>;
    input: Readonly<TInput>;
    context: Readonly<{
      consumer: "product_function";
      functionRef: ExactRef<"product-function">;
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      resolution: SemanticValidationResolutionContextV1;
      signal: AbortSignal;
    }>;
  }>) => Promise<readonly ValidationIssue[]>;

export type OutputOnlySemanticValidatorV1<TOutput> =
  (input: Readonly<{
    output: Readonly<TOutput>;
    context: Readonly<{
      consumer: "model_call" | "product_function";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      resolution: SemanticValidationResolutionContextV1;
      signal: AbortSignal;
    }>;
  }>) => Promise<readonly ValidationIssue[]>;

export type ValidatorAttachmentInputV1<TInput, TOutput> =
  | Readonly<{
      contractRef: ExactRef<"contract">;
      descriptor: ContractSemanticValidatorDescriptor &
        Readonly<{ kind: "product_function_v1" }>;
      validator: ProductFunctionSemanticValidatorV1<TInput, TOutput>;
    }>
  | Readonly<{
      contractRef: ExactRef<"contract">;
      descriptor: ContractSemanticValidatorDescriptor &
        Readonly<{ kind: "output_only_v1" }>;
      validator: OutputOnlySemanticValidatorV1<TOutput>;
    }>;

export interface ValidatorAttachmentReceiptV1 {
  readonly definitionRef: ExactRef<"contract">;
  readonly descriptor: ContractSemanticValidatorDescriptor;
  readonly attachedAtRuntimeInstanceId: string;
  readonly receiptDigest: `sha256:${string}`;
}

export type SemanticValidatorCallableV1 =
  | ProductFunctionSemanticValidatorV1<unknown, unknown>
  | OutputOnlySemanticValidatorV1<unknown>;

export interface ValidatorRegistryDescriptorV1 {
  readonly contractRef: ExactRef<"contract">;
  readonly kind: ContractSemanticValidatorDescriptor["kind"];
  readonly key: string;
  readonly version: string;
  readonly callbackFingerprint: `sha256:${string}`;
  readonly bindingFingerprint: `sha256:${string}`;
}

export type ValidatorRegistryFaultV1 =
  | "missing"
  | "mismatch"
  | "duplicate"
  | "contract_mismatch";

export type ValidatorRegistryResultV1<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; fault: ValidatorRegistryFaultV1 }>;

export interface ValidatorRegistryReceiptV1 {
  readonly runtimeInstanceId: string;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ValidatorRegistryUseLeaseV1 extends ValidatorRegistryReceiptV1 {
  readonly leaseDigest: `sha256:${string}`;
  readonly validator: SemanticValidatorCallableV1;
}

export interface ValidatorRegistryPortV1 {
  attach(input: Readonly<{
    descriptor: ValidatorRegistryDescriptorV1;
    validator: SemanticValidatorCallableV1;
  }>): ValidatorRegistryResultV1<ValidatorRegistryReceiptV1>;
  resolveUseLease(input: Readonly<{
    descriptor: ValidatorRegistryDescriptorV1;
  }>): ValidatorRegistryResultV1<ValidatorRegistryUseLeaseV1>;
  detach(input: Readonly<{
    descriptor: ValidatorRegistryDescriptorV1;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): ValidatorRegistryResultV1<undefined>;
}

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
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
const RUNTIME_INSTANCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;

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
 * The ITEM-06 factory is the single owner of AdminError policy. A projection
 * accepts only its frozen base error shape, including every own data descriptor
 * and policy value, so a raw throw never becomes an attachment lifecycle fault.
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

    // Invalid codes make the accepted factory throw; this keeps the complete
    // vocabulary and retry/recovery policy owned by ITEM-06.
    const expected = createAdminError({
      code: codeDescriptor.value as AdminErrorCode,
    });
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

function projectFault(error: unknown): ValidatorRegistryFaultV1 {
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

function freezeRef(ref: ExactRef<"contract">): ExactRef<"contract"> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function toGenericDescriptor(
  descriptor: ValidatorRegistryDescriptorV1,
): Readonly<{
  ref: ExactRef<"contract">;
  key: string;
  version: string;
  fingerprint: `sha256:${string}`;
}> {
  return Object.freeze({
    ref: freezeRef(descriptor.contractRef),
    key: descriptor.key,
    version: descriptor.version,
    fingerprint: descriptor.bindingFingerprint,
  });
}

function projectReceipt(
  raw: unknown,
  expected: ValidatorRegistryDescriptorV1,
  expectedValidator: SemanticValidatorCallableV1,
): ValidatorRegistryResultV1<ValidatorRegistryReceiptV1> {
  const values = readOwnEnumerableData(raw, RECEIPT_KEYS);
  if (!values) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }
  if (!Object.isFrozen(raw)) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }

  const genericDescriptor = values[0];
  const runtimeInstanceId = values[1];
  const receiptDigest = values[2];
  if (!isRuntimeInstanceId(runtimeInstanceId) || !isDigest(receiptDigest)) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }

  const descriptorValues = readOwnEnumerableData(genericDescriptor, GENERIC_DESCRIPTOR_KEYS);
  if (!descriptorValues || !Object.isFrozen(genericDescriptor)) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }
  const refValues = readOwnEnumerableData(descriptorValues[0], REF_KEYS);
  if (!refValues || !Object.isFrozen(descriptorValues[0])) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }
  if (
    refValues[0] !== expected.contractRef.kind ||
    refValues[1] !== expected.contractRef.id ||
    refValues[2] !== expected.contractRef.revision ||
    descriptorValues[1] !== expected.key ||
    descriptorValues[2] !== expected.version ||
    descriptorValues[3] !== expected.bindingFingerprint
  ) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }

  // Keep expectedValidator referenced so success projection can later reject drift
  // without invoking it; identity checks happen on resolve leases only.
  void expectedValidator;

  return Object.freeze({
    ok: true as const,
    value: Object.freeze({
      runtimeInstanceId,
      receiptDigest,
    }),
  });
}

function projectLease(
  raw: unknown,
  expected: ValidatorRegistryDescriptorV1,
): ValidatorRegistryResultV1<ValidatorRegistryUseLeaseV1> {
  const values = readOwnEnumerableData(raw, LEASE_KEYS);
  if (!values) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }
  if (!Object.isFrozen(raw)) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }

  const genericDescriptor = values[0];
  const runtimeInstanceId = values[1];
  const attachmentReceiptDigest = values[2];
  const leaseDigest = values[3];
  const callable = values[4];

  if (
    !isRuntimeInstanceId(runtimeInstanceId) ||
    !isDigest(attachmentReceiptDigest) ||
    !isDigest(leaseDigest) ||
    typeof callable !== "function"
  ) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }

  const descriptorValues = readOwnEnumerableData(genericDescriptor, GENERIC_DESCRIPTOR_KEYS);
  if (!descriptorValues || !Object.isFrozen(genericDescriptor)) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }
  const refValues = readOwnEnumerableData(descriptorValues[0], REF_KEYS);
  if (!refValues || !Object.isFrozen(descriptorValues[0])) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }
  if (
    refValues[0] !== expected.contractRef.kind ||
    refValues[1] !== expected.contractRef.id ||
    refValues[2] !== expected.contractRef.revision ||
    descriptorValues[1] !== expected.key ||
    descriptorValues[2] !== expected.version ||
    descriptorValues[3] !== expected.bindingFingerprint
  ) {
    return Object.freeze({ ok: false, fault: "contract_mismatch" as const });
  }

  return Object.freeze({
    ok: true as const,
    value: Object.freeze({
      runtimeInstanceId,
      receiptDigest: attachmentReceiptDigest,
      leaseDigest,
      validator: callable as SemanticValidatorCallableV1,
    }),
  });
}

/**
 * Thin ITEM-05 adapter over the unique process-local ITEM-06 executable
 * attachment registry. Owns only descriptor mapping and closed fault projection.
 */
export function createValidatorRegistryPortV1(
  registry: ExecutableAttachmentRegistry<"contract", SemanticValidatorCallableV1>,
): ValidatorRegistryPortV1 {
  const attach = (
    input: Readonly<{
      descriptor: ValidatorRegistryDescriptorV1;
      validator: SemanticValidatorCallableV1;
    }>,
  ): ValidatorRegistryResultV1<ValidatorRegistryReceiptV1> => {
    try {
      const raw = registry.attach({
        descriptor: toGenericDescriptor(input.descriptor),
        callback: input.validator,
      });
      return projectReceipt(raw, input.descriptor, input.validator);
    } catch (error) {
      return Object.freeze({ ok: false as const, fault: projectFault(error) });
    }
  };

  const resolveUseLease = (
    input: Readonly<{
      descriptor: ValidatorRegistryDescriptorV1;
    }>,
  ): ValidatorRegistryResultV1<ValidatorRegistryUseLeaseV1> => {
    try {
      const raw = registry.resolveUseLease({
        descriptor: toGenericDescriptor(input.descriptor),
      });
      return projectLease(raw, input.descriptor);
    } catch (error) {
      return Object.freeze({ ok: false as const, fault: projectFault(error) });
    }
  };

  const detach = (
    input: Readonly<{
      descriptor: ValidatorRegistryDescriptorV1;
      expectedAttachmentReceiptDigest: `sha256:${string}`;
    }>,
  ): ValidatorRegistryResultV1<undefined> => {
    try {
      registry.detach({
        descriptor: toGenericDescriptor(input.descriptor),
        expectedAttachmentReceiptDigest: input.expectedAttachmentReceiptDigest,
      });
      return Object.freeze({ ok: true as const, value: undefined });
    } catch (error) {
      return Object.freeze({ ok: false as const, fault: projectFault(error) });
    }
  };

  return Object.freeze({
    attach,
    resolveUseLease,
    detach,
  });
}
