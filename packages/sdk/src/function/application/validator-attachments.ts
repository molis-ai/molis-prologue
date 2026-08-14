import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import type { ContractSemanticValidatorDescriptor } from "../domain/contract.js";
import type {
  SemanticValidatorCallableV1,
  ValidatorAttachmentInputV1,
  ValidatorAttachmentReceiptV1,
  ValidatorRegistryDescriptorV1,
  ValidatorRegistryFaultV1,
  ValidatorRegistryPortV1,
} from "../ports/validator-registry.js";

export interface ValidatorAttachmentUseLeaseV1 {
  readonly definitionRef: ExactRef<"contract">;
  readonly descriptor: ContractSemanticValidatorDescriptor;
  readonly attachedAtRuntimeInstanceId: string;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly validator: SemanticValidatorCallableV1;
}

export interface ValidatorAttachmentLifecycleV1 {
  attachValidator<TInput, TOutput>(
    input: ValidatorAttachmentInputV1<TInput, TOutput>,
  ): ValidatorAttachmentReceiptV1;
  resolveUseLease(input: Readonly<{
    contractRef: ExactRef<"contract">;
    descriptor: ContractSemanticValidatorDescriptor;
  }>): ValidatorAttachmentUseLeaseV1;
  detach(input: Readonly<{
    contractRef: ExactRef<"contract">;
    descriptor: ContractSemanticValidatorDescriptor;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): void;
}

type LifecycleErrorCode =
  | "CONTRACT_INVALID"
  | "VALIDATOR_MISSING"
  | "VALIDATOR_FINGERPRINT_MISMATCH"
  | "VALIDATOR_DUPLICATE"
  | "CONTRACT_MISMATCH";

type LifecycleRetry = "never" | "after_reattach";
type LifecycleRecovery = "fix_input" | "reattach" | "contract_review";

export interface ValidatorAttachmentError extends Error {
  readonly code: LifecycleErrorCode;
  readonly retry: LifecycleRetry;
  readonly recovery: LifecycleRecovery;
  readonly issueRefs?: readonly Readonly<{
    code: "CONTRACT_VALIDATOR_ATTACHMENT_INVALID";
    path: string;
  }>[];
  readonly contractRef?: ExactRef<"contract">;
}

const ATTACH_KEYS = Object.freeze(["contractRef", "descriptor", "validator"] as const);
const RESOLVE_KEYS = Object.freeze(["contractRef", "descriptor"] as const);
const DETACH_KEYS = Object.freeze([
  "contractRef",
  "descriptor",
  "expectedAttachmentReceiptDigest",
] as const);
const DESCRIPTOR_KEYS = Object.freeze(["kind", "key", "version", "fingerprint"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const KIND_VALUES = Object.freeze(["product_function_v1", "output_only_v1"] as const);
const TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REF_KIND = "contract" as const;
const REF_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const BINDING_TAG = "prologue-contract-semantic-validator-binding-v1\0";

const textEncoder = new TextEncoder();

function utf8Bytes(value: string): number {
  return textEncoder.encode(value).byteLength;
}

function utf8(value: string): Uint8Array {
  return textEncoder.encode(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const length = bytes.byteLength;
  const out = new Uint8Array(4 + length);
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

function escapePointerToken(token: string): string {
  let escaped = "";
  for (let index = 0; index < token.length; index += 1) {
    const char = token[index];
    if (char === "~") {
      escaped += "~0";
    } else if (char === "/") {
      escaped += "~1";
    } else {
      escaped += char;
    }
  }
  return escaped;
}

function pointerPath(segments: readonly string[]): string {
  if (segments.length === 0) {
    return "";
  }
  let path = "";
  for (const segment of segments) {
    path += `/${escapePointerToken(segment)}`;
  }
  return path;
}

function rejectInvalid(path: string): never {
  const issue = Object.freeze({
    code: "CONTRACT_VALIDATOR_ATTACHMENT_INVALID" as const,
    path,
  });
  const issueRefs = Object.freeze([issue]);
  const error = new Error("CONTRACT_INVALID") as ValidatorAttachmentError;
  Object.defineProperty(error, "name", {
    value: "Error",
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(error, "message", {
    value: "CONTRACT_INVALID",
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(error, "stack", {
    value: undefined,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(error, "code", {
    value: "CONTRACT_INVALID",
    enumerable: true,
    configurable: false,
    writable: false,
  });
  Object.defineProperty(error, "retry", {
    value: "never",
    enumerable: true,
    configurable: false,
    writable: false,
  });
  Object.defineProperty(error, "recovery", {
    value: "fix_input",
    enumerable: true,
    configurable: false,
    writable: false,
  });
  Object.defineProperty(error, "issueRefs", {
    value: issueRefs,
    enumerable: true,
    configurable: false,
    writable: false,
  });
  throw Object.freeze(error);
}

function freezeContractRef(ref: ExactRef<"contract">): ExactRef<"contract"> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function rejectPortFault(
  fault: ValidatorRegistryFaultV1,
  contractRef: ExactRef<"contract">,
): never {
  let code: Exclude<LifecycleErrorCode, "CONTRACT_INVALID">;
  let retry: LifecycleRetry;
  let recovery: LifecycleRecovery;
  if (fault === "missing") {
    code = "VALIDATOR_MISSING";
    retry = "after_reattach";
    recovery = "reattach";
  } else if (fault === "mismatch") {
    code = "VALIDATOR_FINGERPRINT_MISMATCH";
    retry = "after_reattach";
    recovery = "reattach";
  } else if (fault === "duplicate") {
    code = "VALIDATOR_DUPLICATE";
    retry = "never";
    recovery = "reattach";
  } else {
    code = "CONTRACT_MISMATCH";
    retry = "never";
    recovery = "contract_review";
  }

  const frozenRef = freezeContractRef(contractRef);
  const error = new Error(code) as ValidatorAttachmentError;
  Object.defineProperty(error, "name", {
    value: "Error",
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(error, "message", {
    value: code,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(error, "stack", {
    value: undefined,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(error, "code", {
    value: code,
    enumerable: true,
    configurable: false,
    writable: false,
  });
  Object.defineProperty(error, "retry", {
    value: retry,
    enumerable: true,
    configurable: false,
    writable: false,
  });
  Object.defineProperty(error, "recovery", {
    value: recovery,
    enumerable: true,
    configurable: false,
    writable: false,
  });
  Object.defineProperty(error, "contractRef", {
    value: frozenRef,
    enumerable: true,
    configurable: false,
    writable: false,
  });
  throw Object.freeze(error);
}

function compareCodeUnits(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

type ClosedFields = Readonly<{
  readonly values: Readonly<Record<string, unknown>>;
  readonly keys: readonly string[];
}>;

function isExpectedKey(expectedKeys: readonly string[], key: string): boolean {
  for (const expected of expectedKeys) {
    if (expected === key) {
      return true;
    }
  }
  return false;
}

function readClosedObject(
  input: unknown,
  expectedKeys: readonly string[],
  pathPrefix: readonly string[],
): ClosedFields {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return rejectInvalid(pointerPath(pathPrefix));
  }

  let prototype: object | null;
  let ownKeys: PropertyKey[];
  try {
    prototype = Object.getPrototypeOf(input);
    ownKeys = Reflect.ownKeys(input);
  } catch {
    return rejectInvalid(pointerPath(pathPrefix));
  }

  if (prototype !== Object.prototype) {
    // Inherited fields are rejected at the first expected key present only on the
    // prototype chain; other non-plain objects collapse to the wrapper path.
    for (const expectedKey of expectedKeys) {
      let ownProperty: PropertyDescriptor | undefined;
      try {
        ownProperty = Object.getOwnPropertyDescriptor(input, expectedKey);
      } catch {
        return rejectInvalid(pointerPath(pathPrefix));
      }
      if (ownProperty === undefined) {
        let present = false;
        try {
          present = expectedKey in (input as object);
        } catch {
          return rejectInvalid(pointerPath(pathPrefix));
        }
        if (present) {
          return rejectInvalid(pointerPath([...pathPrefix, expectedKey]));
        }
      }
    }
    return rejectInvalid(pointerPath(pathPrefix));
  }

  const stringKeys: string[] = [];
  for (const key of ownKeys) {
    if (typeof key !== "string") {
      return rejectInvalid(pointerPath(pathPrefix));
    }
    stringKeys.push(key);
  }

  const extras: string[] = [];
  for (const key of stringKeys) {
    if (!isExpectedKey(expectedKeys, key)) {
      extras.push(key);
    }
  }
  if (extras.length > 0) {
    extras.sort(compareCodeUnits);
    const firstExtra = extras[0];
    if (firstExtra === undefined) {
      return rejectInvalid(pointerPath(pathPrefix));
    }
    return rejectInvalid(pointerPath([...pathPrefix, firstExtra]));
  }

  const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const expectedKey of expectedKeys) {
    let property: PropertyDescriptor | undefined;
    try {
      property = Object.getOwnPropertyDescriptor(input, expectedKey);
    } catch {
      return rejectInvalid(pointerPath(pathPrefix));
    }
    if (!property) {
      return rejectInvalid(pointerPath([...pathPrefix, expectedKey]));
    }
    if (!("value" in property) || property.enumerable !== true) {
      return rejectInvalid(pointerPath([...pathPrefix, expectedKey]));
    }
    if (property.value === undefined) {
      return rejectInvalid(pointerPath([...pathPrefix, expectedKey]));
    }
    values[expectedKey] = property.value;
  }

  return Object.freeze({
    values: Object.freeze(values),
    keys: expectedKeys,
  });
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function validateContractRef(raw: unknown): ExactRef<"contract"> {
  const closed = readClosedObject(raw, REF_KEYS, ["contractRef"]);
  const kind = closed.values["kind"];
  const id = closed.values["id"];
  const revision = closed.values["revision"];

  // Shape failures inside the ref collapse to /contractRef for the closed
  // attachment fence (field-level ref diagnostics are not public surface).
  if (kind !== REF_KIND) {
    return rejectInvalid(pointerPath(["contractRef"]));
  }
  if (typeof id !== "string" || utf8Bytes(id) < 1 || utf8Bytes(id) > 256 || !REF_ID_PATTERN.test(id)) {
    return rejectInvalid(pointerPath(["contractRef"]));
  }
  if (
    typeof revision !== "number" ||
    !Number.isInteger(revision) ||
    revision < 1 ||
    revision > 2_147_483_647
  ) {
    return rejectInvalid(pointerPath(["contractRef"]));
  }

  return freezeContractRef({
    kind: REF_KIND,
    id,
    revision,
  });
}

function validateSemanticDescriptor(
  raw: unknown,
): ContractSemanticValidatorDescriptor {
  const closed = readClosedObject(raw, DESCRIPTOR_KEYS, ["descriptor"]);
  const kind = closed.values["kind"];
  const key = closed.values["key"];
  const version = closed.values["version"];
  const fingerprint = closed.values["fingerprint"];

  if (kind !== "product_function_v1" && kind !== "output_only_v1") {
    return rejectInvalid(pointerPath(["descriptor", "kind"]));
  }
  if (
    typeof key !== "string" ||
    utf8Bytes(key) < 1 ||
    utf8Bytes(key) > 128 ||
    !TOKEN_PATTERN.test(key)
  ) {
    return rejectInvalid(pointerPath(["descriptor", "key"]));
  }
  if (
    typeof version !== "string" ||
    utf8Bytes(version) < 1 ||
    utf8Bytes(version) > 64 ||
    !TOKEN_PATTERN.test(version)
  ) {
    return rejectInvalid(pointerPath(["descriptor", "version"]));
  }
  if (!isDigest(fingerprint)) {
    return rejectInvalid(pointerPath(["descriptor", "fingerprint"]));
  }

  // KIND_VALUES documents the closed union for future additive review.
  void KIND_VALUES;

  return Object.freeze({
    kind,
    key,
    version,
    fingerprint,
  });
}

function computeBindingFingerprint(
  descriptor: ContractSemanticValidatorDescriptor,
): `sha256:${string}` {
  return sha256Digest(concatBytes([
    utf8(BINDING_TAG),
    frame(utf8(descriptor.kind)),
    frame(utf8(descriptor.key)),
    frame(utf8(descriptor.version)),
    frame(utf8(descriptor.fingerprint)),
  ]));
}

function toRegistryDescriptor(
  contractRef: ExactRef<"contract">,
  descriptor: ContractSemanticValidatorDescriptor,
): ValidatorRegistryDescriptorV1 {
  return Object.freeze({
    contractRef,
    kind: descriptor.kind,
    key: descriptor.key,
    version: descriptor.version,
    callbackFingerprint: descriptor.fingerprint,
    bindingFingerprint: computeBindingFingerprint(descriptor),
  });
}

function freezeSemanticDescriptor(
  descriptor: ContractSemanticValidatorDescriptor,
): ContractSemanticValidatorDescriptor {
  return Object.freeze({
    kind: descriptor.kind,
    key: descriptor.key,
    version: descriptor.version,
    fingerprint: descriptor.fingerprint,
  });
}

function freezeReceipt(
  definitionRef: ExactRef<"contract">,
  descriptor: ContractSemanticValidatorDescriptor,
  attachedAtRuntimeInstanceId: string,
  receiptDigest: `sha256:${string}`,
): ValidatorAttachmentReceiptV1 {
  return Object.freeze({
    definitionRef: freezeContractRef(definitionRef),
    descriptor: freezeSemanticDescriptor(descriptor),
    attachedAtRuntimeInstanceId,
    receiptDigest,
  });
}

function freezeLease(
  definitionRef: ExactRef<"contract">,
  descriptor: ContractSemanticValidatorDescriptor,
  attachedAtRuntimeInstanceId: string,
  attachmentReceiptDigest: `sha256:${string}`,
  leaseDigest: `sha256:${string}`,
  callable: SemanticValidatorCallableV1,
): ValidatorAttachmentUseLeaseV1 {
  return Object.freeze({
    definitionRef: freezeContractRef(definitionRef),
    descriptor: freezeSemanticDescriptor(descriptor),
    attachedAtRuntimeInstanceId,
    attachmentReceiptDigest,
    leaseDigest,
    validator: callable,
  });
}

/**
 * ITEM-05-owned semantic validator attachment lifecycle. Closed-validates
 * attachment input, binds kind into the registry fingerprint, and projects the
 * injected ITEM-06 port into five lifecycle errors. Never invokes callables.
 */
export function createValidatorAttachmentLifecycleV1(
  registry: ValidatorRegistryPortV1,
): ValidatorAttachmentLifecycleV1 {
  const attachValidator = <TInput, TOutput>(
    input: ValidatorAttachmentInputV1<TInput, TOutput>,
  ): ValidatorAttachmentReceiptV1 => {
    const closed = readClosedObject(input, ATTACH_KEYS, []);
    const contractRef = validateContractRef(closed.values["contractRef"]);
    const descriptor = validateSemanticDescriptor(closed.values["descriptor"]);
    const callable = closed.values["validator"];
    if (typeof callable !== "function") {
      return rejectInvalid(pointerPath(["validator"]));
    }

    const portDescriptor = toRegistryDescriptor(contractRef, descriptor);
    const result = registry.attach({
      descriptor: portDescriptor,
      validator: callable as SemanticValidatorCallableV1,
    });
    if (!result.ok) {
      return rejectPortFault(result.fault, contractRef);
    }
    if (
      typeof result.value.runtimeInstanceId !== "string" ||
      !isDigest(result.value.receiptDigest)
    ) {
      return rejectPortFault("contract_mismatch", contractRef);
    }

    return freezeReceipt(
      contractRef,
      descriptor,
      result.value.runtimeInstanceId,
      result.value.receiptDigest,
    );
  };

  const resolveUseLease = (
    input: Readonly<{
      contractRef: ExactRef<"contract">;
      descriptor: ContractSemanticValidatorDescriptor;
    }>,
  ): ValidatorAttachmentUseLeaseV1 => {
    const closed = readClosedObject(input, RESOLVE_KEYS, []);
    const contractRef = validateContractRef(closed.values["contractRef"]);
    const descriptor = validateSemanticDescriptor(closed.values["descriptor"]);
    const portDescriptor = toRegistryDescriptor(contractRef, descriptor);
    const result = registry.resolveUseLease({ descriptor: portDescriptor });
    if (!result.ok) {
      return rejectPortFault(result.fault, contractRef);
    }
    if (
      typeof result.value.runtimeInstanceId !== "string" ||
      !isDigest(result.value.receiptDigest) ||
      !isDigest(result.value.leaseDigest) ||
      typeof result.value.validator !== "function"
    ) {
      return rejectPortFault("contract_mismatch", contractRef);
    }

    return freezeLease(
      contractRef,
      descriptor,
      result.value.runtimeInstanceId,
      result.value.receiptDigest,
      result.value.leaseDigest,
      result.value.validator,
    );
  };

  const detach = (
    input: Readonly<{
      contractRef: ExactRef<"contract">;
      descriptor: ContractSemanticValidatorDescriptor;
      expectedAttachmentReceiptDigest: `sha256:${string}`;
    }>,
  ): void => {
    const closed = readClosedObject(input, DETACH_KEYS, []);
    const contractRef = validateContractRef(closed.values["contractRef"]);
    const descriptor = validateSemanticDescriptor(closed.values["descriptor"]);
    const expectedAttachmentReceiptDigest = closed.values[
      "expectedAttachmentReceiptDigest"
    ];
    if (!isDigest(expectedAttachmentReceiptDigest)) {
      return rejectInvalid(pointerPath(["expectedAttachmentReceiptDigest"]));
    }

    const portDescriptor = toRegistryDescriptor(contractRef, descriptor);
    const result = registry.detach({
      descriptor: portDescriptor,
      expectedAttachmentReceiptDigest,
    });
    if (!result.ok) {
      return rejectPortFault(result.fault, contractRef);
    }
  };

  return Object.freeze({
    attachValidator,
    resolveUseLease,
    detach,
  });
}
