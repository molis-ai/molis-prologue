import type { ExactRef } from "../../kernel/identity.js";
import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type {
  PromptBuilderAttachmentErrorV1,
  PromptBuilderAttachmentInputV1,
  PromptBuilderAttachmentReceiptV1,
  PromptBuilderDescriptorV1,
  PromptBuilderV1,
} from "../domain/prompt-builder.js";
import {
  compilePromptBuilderDescriptorV1,
  isPromptBuilderDescriptorSyntaxErrorV1,
  promptBuilderBindingFingerprintV1,
} from "../domain/prompt-builder.js";
import type {
  PromptBuilderCallableV1,
  PromptBuilderRegistryFaultV1,
  PromptBuilderRegistryPortV1,
  PromptBuilderUseLeaseV1,
} from "../ports/prompt-builder-registry.js";

export interface PromptBuilderAttachmentLifecycleV1 {
  attach<TInput>(
    input: PromptBuilderAttachmentInputV1<TInput>,
  ): PromptBuilderAttachmentReceiptV1;
  resolveUseLease<TInput>(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
  }>): PromptBuilderUseLeaseV1<TInput>;
  detach(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): void;
}

type LifecycleErrorCode =
  | "FUNCTION_INVALID"
  | "PROMPT_BUILDER_MISSING"
  | "PROMPT_BUILDER_FINGERPRINT_MISMATCH"
  | "PROMPT_BUILDER_DUPLICATE"
  | "CONTRACT_MISMATCH";

type LifecycleRetry = "never" | "after_reattach";
type LifecycleRecovery = "fix_input" | "reattach" | "contract_review";

const ATTACH_KEYS = Object.freeze(["functionRef", "descriptor", "builder"] as const);
const RESOLVE_KEYS = Object.freeze(["functionRef", "descriptor"] as const);
const DETACH_KEYS = Object.freeze([
  "functionRef",
  "descriptor",
  "expectedAttachmentReceiptDigest",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const PORT_KEYS = Object.freeze(["attach", "resolveUseLease", "detach"] as const);
const RESULT_SUCCESS_KEYS = Object.freeze(["ok", "value"] as const);
const RESULT_FAILURE_KEYS = Object.freeze(["ok", "fault"] as const);
const ATTACH_VALUE_KEYS = Object.freeze(["runtimeInstanceId", "receiptDigest"] as const);
const LEASE_VALUE_KEYS = Object.freeze([
  "attachmentReceiptDigest",
  "leaseDigest",
  "builder",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REF_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const RUNTIME_INSTANCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const REF_KIND = "product-function" as const;

const textEncoder = new TextEncoder();

type PortResult =
  | Readonly<{ ok: true; value: unknown }>
  | Readonly<{ ok: false; fault: PromptBuilderRegistryFaultV1 }>;

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).byteLength;
}

function escapePointerToken(token: string): string {
  let escaped = "";
  for (let index = 0; index < token.length; index += 1) {
    const character = token[index];
    if (character === "~") {
      escaped += "~0";
    } else if (character === "/") {
      escaped += "~1";
    } else {
      escaped += character;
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isRuntimeInstanceId(value: unknown): value is string {
  return typeof value === "string" &&
    utf8ByteLength(value) >= 1 &&
    utf8ByteLength(value) <= 256 &&
    RUNTIME_INSTANCE_ID_PATTERN.test(value);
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

function freezeDescriptor(
  descriptor: PromptBuilderDescriptorV1,
): PromptBuilderDescriptorV1 {
  return Object.freeze({
    kind: descriptor.kind,
    key: descriptor.key,
    version: descriptor.version,
    fingerprint: descriptor.fingerprint,
  });
}

function createInvalidError(path: string): never {
  const issueRefs = Object.freeze([Object.freeze({
    code: "FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID" as const,
    path,
  })]);
  const error = new Error("FUNCTION_INVALID") as PromptBuilderAttachmentErrorV1;
  Object.defineProperty(error, "name", {
    value: "Error",
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(error, "message", {
    value: "FUNCTION_INVALID",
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
    value: "FUNCTION_INVALID",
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

function createFaultError(
  fault: PromptBuilderRegistryFaultV1,
  functionRef: ExactRef<"product-function">,
): never {
  let code: Exclude<LifecycleErrorCode, "FUNCTION_INVALID">;
  let retry: LifecycleRetry;
  let recovery: LifecycleRecovery;
  if (fault === "missing") {
    code = "PROMPT_BUILDER_MISSING";
    retry = "after_reattach";
    recovery = "reattach";
  } else if (fault === "mismatch") {
    code = "PROMPT_BUILDER_FINGERPRINT_MISMATCH";
    retry = "after_reattach";
    recovery = "reattach";
  } else if (fault === "duplicate") {
    code = "PROMPT_BUILDER_DUPLICATE";
    retry = "never";
    recovery = "reattach";
  } else {
    code = "CONTRACT_MISMATCH";
    retry = "never";
    recovery = "contract_review";
  }

  const error = new Error(code) as PromptBuilderAttachmentErrorV1;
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
  Object.defineProperty(error, "functionRef", {
    value: freezeFunctionRef(functionRef),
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

function includesKey(expectedKeys: readonly string[], key: string): boolean {
  for (const expectedKey of expectedKeys) {
    if (expectedKey === key) {
      return true;
    }
  }
  return false;
}

function readClosedInput(
  input: unknown,
  expectedKeys: readonly string[],
  pathPrefix: readonly string[],
): readonly unknown[] {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return createInvalidError(pointerPath(pathPrefix));
  }
  let prototype: object | null;
  let ownKeys: PropertyKey[];
  try {
    prototype = Object.getPrototypeOf(input);
    ownKeys = Reflect.ownKeys(input);
  } catch {
    return createInvalidError(pointerPath(pathPrefix));
  }
  if (prototype !== Object.prototype) {
    for (const expectedKey of expectedKeys) {
      let ownProperty: PropertyDescriptor | undefined;
      try {
        ownProperty = Object.getOwnPropertyDescriptor(input, expectedKey);
      } catch {
        return createInvalidError(pointerPath(pathPrefix));
      }
      if (ownProperty === undefined) {
        let inherited = false;
        try {
          inherited = expectedKey in (input as object);
        } catch {
          return createInvalidError(pointerPath(pathPrefix));
        }
        if (inherited) {
          return createInvalidError(pointerPath([...pathPrefix, expectedKey]));
        }
      }
    }
    return createInvalidError(pointerPath(pathPrefix));
  }
  const extras: string[] = [];
  for (const ownKey of ownKeys) {
    if (typeof ownKey !== "string") {
      return createInvalidError(pointerPath(pathPrefix));
    }
    if (!includesKey(expectedKeys, ownKey)) {
      extras.push(ownKey);
    }
  }
  if (extras.length > 0) {
    extras.sort(compareCodeUnits);
    const firstExtra = extras[0];
    return createInvalidError(firstExtra === undefined
      ? pointerPath(pathPrefix)
      : pointerPath([...pathPrefix, firstExtra]));
  }
  const values: unknown[] = [];
  for (const expectedKey of expectedKeys) {
    let property: PropertyDescriptor | undefined;
    try {
      property = Object.getOwnPropertyDescriptor(input, expectedKey);
    } catch {
      return createInvalidError(pointerPath(pathPrefix));
    }
    if (!property || !("value" in property) || property.enumerable !== true || property.value === undefined) {
      return createInvalidError(pointerPath([...pathPrefix, expectedKey]));
    }
    values.push(property.value);
  }
  return values;
}

function tryReadFrozenClosed(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || !Object.isFrozen(input)) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) {
      return undefined;
    }
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !includesKey(expectedKeys, ownKey)) {
        return undefined;
      }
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

function tryReadPlainClosed(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) {
      return undefined;
    }
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !includesKey(expectedKeys, ownKey)) {
        return undefined;
      }
    }
    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const property = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (
        !property ||
        !("value" in property) ||
        property.enumerable !== true ||
        property.value === undefined
      ) {
        return undefined;
      }
      values.push(property.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function validateFunctionRef(raw: unknown): ExactRef<"product-function"> {
  const values = tryReadPlainClosed(raw, REF_KEYS);
  if (!values) {
    return createInvalidError("/functionRef");
  }
  const kind = values[0];
  const id = values[1];
  const revision = values[2];
  if (
    kind !== REF_KIND ||
    typeof id !== "string" ||
    utf8ByteLength(id) < 1 ||
    utf8ByteLength(id) > 256 ||
    !REF_ID_PATTERN.test(id) ||
    typeof revision !== "number" ||
    !Number.isInteger(revision) ||
    revision < 1 ||
    revision > 2_147_483_647
  ) {
    return createInvalidError("/functionRef");
  }
  const local = Object.freeze({ kind: REF_KIND, id, revision });
  try {
    const accepted: unknown = validateExactRef(raw, REF_KIND);
    const acceptedValues = tryReadFrozenClosed(accepted, REF_KEYS);
    if (
      !acceptedValues ||
      acceptedValues[0] !== local.kind ||
      acceptedValues[1] !== local.id ||
      acceptedValues[2] !== local.revision
    ) {
      return createFaultError("contract_mismatch", local);
    }
  } catch {
    return createFaultError("contract_mismatch", local);
  }
  return freezeFunctionRef(local);
}

function validateDescriptor(
  raw: unknown,
  functionRef: ExactRef<"product-function">,
): PromptBuilderDescriptorV1 {
  try {
    return compilePromptBuilderDescriptorV1(raw);
  } catch (error) {
    if (isPromptBuilderDescriptorSyntaxErrorV1(error)) {
      return createInvalidError(`/descriptor${error.path}`);
    }
    return createFaultError("contract_mismatch", functionRef);
  }
}

function bindingFingerprint(
  descriptor: PromptBuilderDescriptorV1,
  functionRef: ExactRef<"product-function">,
): `sha256:${string}` {
  try {
    const digest = promptBuilderBindingFingerprintV1(descriptor);
    if (!isDigest(digest)) {
      return createFaultError("contract_mismatch", functionRef);
    }
    return digest;
  } catch {
    return createFaultError("contract_mismatch", functionRef);
  }
}

function readPortResult(raw: unknown): PortResult | undefined {
  const successValues = tryReadFrozenClosed(raw, RESULT_SUCCESS_KEYS);
  if (successValues && successValues[0] === true) {
    return Object.freeze({ ok: true as const, value: successValues[1] });
  }
  const failureValues = tryReadFrozenClosed(raw, RESULT_FAILURE_KEYS);
  if (
    failureValues &&
    failureValues[0] === false &&
    (failureValues[1] === "missing" ||
      failureValues[1] === "mismatch" ||
      failureValues[1] === "duplicate" ||
      failureValues[1] === "contract_mismatch")
  ) {
    return Object.freeze({ ok: false as const, fault: failureValues[1] });
  }
  return undefined;
}

function safelyReadPortResult(action: () => unknown): PortResult | undefined {
  try {
    return readPortResult(action());
  } catch {
    return undefined;
  }
}

function readAttachValue(raw: unknown): Readonly<{
  runtimeInstanceId: string;
  receiptDigest: `sha256:${string}`;
}> | undefined {
  const values = tryReadFrozenClosed(raw, ATTACH_VALUE_KEYS);
  if (!values || !isRuntimeInstanceId(values[0]) || !isDigest(values[1])) {
    return undefined;
  }
  return Object.freeze({ runtimeInstanceId: values[0], receiptDigest: values[1] });
}

function isPromptBuilderCallable(value: unknown): value is PromptBuilderCallableV1 {
  return typeof value === "function";
}

function readLeaseValue(raw: unknown): Readonly<{
  attachmentReceiptDigest: `sha256:${string}`;
  leaseDigest: `sha256:${string}`;
  builder: PromptBuilderCallableV1;
}> | undefined {
  const values = tryReadFrozenClosed(raw, LEASE_VALUE_KEYS);
  if (
    !values ||
    !isDigest(values[0]) ||
    !isDigest(values[1]) ||
    !isPromptBuilderCallable(values[2])
  ) {
    return undefined;
  }
  return Object.freeze({
    attachmentReceiptDigest: values[0],
    leaseDigest: values[1],
    builder: values[2],
  });
}

function verifyRegistryPort(registry: PromptBuilderRegistryPortV1): PromptBuilderRegistryPortV1 {
  const values = tryReadFrozenClosed(registry, PORT_KEYS);
  if (!values || values.some((value) => typeof value !== "function")) {
    throw new TypeError("PromptBuilderRegistryPortV1");
  }
  return registry;
}

function freezeReceipt(
  functionRef: ExactRef<"product-function">,
  descriptor: PromptBuilderDescriptorV1,
  runtimeInstanceId: string,
  receiptDigest: `sha256:${string}`,
): PromptBuilderAttachmentReceiptV1 {
  return Object.freeze({
    definitionRef: freezeFunctionRef(functionRef),
    descriptor: freezeDescriptor(descriptor),
    attachedAtRuntimeInstanceId: runtimeInstanceId,
    receiptDigest,
  });
}

function freezeLease<TInput>(
  functionRef: ExactRef<"product-function">,
  descriptor: PromptBuilderDescriptorV1,
  attachmentReceiptDigest: `sha256:${string}`,
  leaseDigest: `sha256:${string}`,
  builder: PromptBuilderV1<TInput>,
): PromptBuilderUseLeaseV1<TInput> {
  return Object.freeze({
    functionRef: freezeFunctionRef(functionRef),
    descriptor: freezeDescriptor(descriptor),
    attachmentReceiptDigest,
    leaseDigest,
    builder,
  });
}

/**
 * The ITEM-05 prompt-builder lifecycle. It has no process state: the one
 * injected ITEM-06 registry is the sole owner of receipt, lease, and ABA state.
 */
export function createPromptBuilderAttachmentLifecycleV1(
  registry: PromptBuilderRegistryPortV1,
): PromptBuilderAttachmentLifecycleV1 {
  const port = verifyRegistryPort(registry);

  const attach = <TInput>(
    input: PromptBuilderAttachmentInputV1<TInput>,
  ): PromptBuilderAttachmentReceiptV1 => {
    const values = readClosedInput(input, ATTACH_KEYS, []);
    const functionRef = validateFunctionRef(values[0]);
    const descriptor = validateDescriptor(values[1], functionRef);
    const rawBuilder = values[2];
    if (!isPromptBuilderCallable(rawBuilder)) {
      return createInvalidError("/builder");
    }
    const builder: PromptBuilderCallableV1 = rawBuilder;
    const digest = bindingFingerprint(descriptor, functionRef);
    const result = safelyReadPortResult(() => port.attach({
      functionRef,
      descriptor,
      bindingFingerprint: digest,
      builder,
    }));
    if (!result) {
      return createFaultError("contract_mismatch", functionRef);
    }
    if (!result.ok) {
      return createFaultError(result.fault, functionRef);
    }
    const receipt = readAttachValue(result.value);
    if (!receipt) {
      return createFaultError("contract_mismatch", functionRef);
    }
    return freezeReceipt(functionRef, descriptor, receipt.runtimeInstanceId, receipt.receiptDigest);
  };

  const resolveUseLease = <TInput>(input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
  }>): PromptBuilderUseLeaseV1<TInput> => {
    const values = readClosedInput(input, RESOLVE_KEYS, []);
    const functionRef = validateFunctionRef(values[0]);
    const descriptor = validateDescriptor(values[1], functionRef);
    const digest = bindingFingerprint(descriptor, functionRef);
    const result = safelyReadPortResult(() => port.resolveUseLease({
      functionRef,
      descriptor,
      bindingFingerprint: digest,
    }));
    if (!result) {
      return createFaultError("contract_mismatch", functionRef);
    }
    if (!result.ok) {
      return createFaultError(result.fault, functionRef);
    }
    const lease = readLeaseValue(result.value);
    if (!lease) {
      return createFaultError("contract_mismatch", functionRef);
    }
    const builder = lease.builder as PromptBuilderV1<TInput>;
    return freezeLease(
      functionRef,
      descriptor,
      lease.attachmentReceiptDigest,
      lease.leaseDigest,
      builder,
    );
  };

  const detach = (input: Readonly<{
    functionRef: ExactRef<"product-function">;
    descriptor: PromptBuilderDescriptorV1;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): void => {
    const values = readClosedInput(input, DETACH_KEYS, []);
    const functionRef = validateFunctionRef(values[0]);
    const descriptor = validateDescriptor(values[1], functionRef);
    const expectedAttachmentReceiptDigest = values[2];
    if (!isDigest(expectedAttachmentReceiptDigest)) {
      return createInvalidError("/expectedAttachmentReceiptDigest");
    }
    const digest = bindingFingerprint(descriptor, functionRef);
    const result = safelyReadPortResult(() => port.detach({
      functionRef,
      descriptor,
      bindingFingerprint: digest,
      expectedAttachmentReceiptDigest,
    }));
    if (!result) {
      return createFaultError("contract_mismatch", functionRef);
    }
    if (!result.ok) {
      return createFaultError(result.fault, functionRef);
    }
    if (result.value !== undefined) {
      return createFaultError("contract_mismatch", functionRef);
    }
  };

  return Object.freeze({ attach, resolveUseLease, detach });
}
