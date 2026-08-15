import type { ExactRef } from "../../kernel/identity.js";
import type {
  ExecutableAttachmentDescriptor,
  ExecutableAttachmentRegistry,
} from "../../kernel/admin/attachment-registry.js";
import {
  canonicalProviderAdapterDescriptorBytes,
  createProviderProtocolError,
  isProviderDigest,
  providerAdapterDescriptorDigest,
  providerAdapterRef,
  validateProviderAdapterDescriptor,
  type ProviderAdapterDescriptor,
  type ProviderAttachmentReceipt,
  type ProviderDigest,
} from "../domain/provider.js";
import type { ProviderAdapter } from "../ports/provider-adapter.js";

export interface ProviderAdapterUseLease {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"provider-adapter">;
  readonly runtimeInstanceId: ProviderAttachmentReceipt["runtimeInstanceId"];
  readonly descriptorDigest: ProviderDigest;
  readonly implementationFingerprint: ProviderDigest;
  readonly attachmentReceiptDigest: ProviderDigest;
  readonly leaseDigest: ProviderDigest;
  readonly adapter: ProviderAdapter;
}

export interface ProviderAdapterRegistry {
  attach(input: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly adapter: ProviderAdapter;
  }>): ProviderAttachmentReceipt;
  resolveUseLease(input: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly expectedDescriptorDigest: ProviderDigest;
  }>): ProviderAdapterUseLease;
  detach(input: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly expectedDescriptorDigest: ProviderDigest;
    readonly expectedAttachmentReceiptDigest: ProviderDigest;
  }>): void;
}

type OwnerRegistry = ExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>;
type OwnerMethods = Readonly<{
  readonly receiver: OwnerRegistry;
  readonly attach: OwnerRegistry["attach"];
  readonly resolveUseLease: OwnerRegistry["resolveUseLease"];
  readonly detach: OwnerRegistry["detach"];
}>;

const FACTORY_KEYS = Object.freeze(["attachments"] as const);
const OWNER_METHOD_KEYS = Object.freeze(["attach", "resolveUseLease", "detach"] as const);
const ATTACH_KEYS = Object.freeze(["descriptor", "adapter"] as const);
const RESOLVE_KEYS = Object.freeze(["descriptor", "expectedDescriptorDigest"] as const);
const DETACH_KEYS = Object.freeze([
  "descriptor",
  "expectedDescriptorDigest",
  "expectedAttachmentReceiptDigest",
] as const);
const ADAPTER_KEYS = Object.freeze([
  "descriptor",
  "prepare",
  "consume",
  "cancel",
  "finalize",
  "classify",
] as const);
const OWNER_DESCRIPTOR_KEYS = Object.freeze(["ref", "key", "version", "fingerprint"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const RECEIPT_KEYS = Object.freeze(["descriptor", "runtimeInstanceId", "receiptDigest"] as const);
const LEASE_KEYS = Object.freeze([
  "descriptor",
  "runtimeInstanceId",
  "attachmentReceiptDigest",
  "leaseDigest",
  "callback",
] as const);
const OWNER_ERROR_ENUMERABLE_KEYS = Object.freeze(["code", "retry", "recovery", "ref"] as const);
const OWNER_ERROR_NON_ENUMERABLE_KEYS = Object.freeze(["message", "stack"] as const);

const RUNTIME_INSTANCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const SAFE_KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): never {
  throw createProviderProtocolError("PROVIDER_INVALID");
}

function mismatch(): never {
  throw createProviderProtocolError("ATTACHMENT_MISMATCH");
}

function missing(): never {
  throw createProviderProtocolError("ATTACHMENT_MISSING");
}

function hasExactStringKeys(keys: readonly PropertyKey[], expected: readonly string[]): boolean {
  if (keys.length !== expected.length) return false;
  for (const key of keys) {
    if (typeof key !== "string" || !expected.includes(key)) return false;
  }
  return true;
}

function readExactDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Array.isArray(input)) return undefined;
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    if (!hasExactStringKeys(Reflect.ownKeys(input), expectedKeys)) return undefined;
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined
        || !("value" in descriptor)
        || descriptor.enumerable !== true
        || descriptor.value === undefined
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function isRuntimeInstanceId(value: unknown): value is ProviderAttachmentReceipt["runtimeInstanceId"] {
  return typeof value === "string"
    && TEXT_ENCODER.encode(value).byteLength >= 1
    && TEXT_ENCODER.encode(value).byteLength <= 256
    && RUNTIME_INSTANCE_ID_PATTERN.test(value);
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function freezeRef(ref: ExactRef<"provider-adapter">): ExactRef<"provider-adapter"> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function readProviderAdapter(
  input: unknown,
  reject: () => never,
): Readonly<{ adapter: ProviderAdapter; descriptor: Readonly<ProviderAdapterDescriptor> }> {
  const values = readExactDataValues(input, ADAPTER_KEYS);
  if (!values) return reject();
  try {
    if (!Object.isFrozen(input)) return reject();
  } catch {
    return reject();
  }
  for (let index = 1; index < ADAPTER_KEYS.length; index += 1) {
    if (typeof values[index] !== "function") return reject();
  }
  let descriptor: Readonly<ProviderAdapterDescriptor>;
  try {
    descriptor = validateProviderAdapterDescriptor(values[0]);
  } catch {
    return reject();
  }
  return Object.freeze({ adapter: input as ProviderAdapter, descriptor });
}

function descriptorsEqual(
  left: Readonly<ProviderAdapterDescriptor>,
  right: Readonly<ProviderAdapterDescriptor>,
): boolean {
  return equalBytes(
    canonicalProviderAdapterDescriptorBytes(left),
    canonicalProviderAdapterDescriptorBytes(right),
  );
}

function toExecutableAttachmentDescriptor(
  descriptor: Readonly<ProviderAdapterDescriptor>,
): Readonly<ExecutableAttachmentDescriptor<"provider-adapter">> {
  return Object.freeze({
    ref: providerAdapterRef(descriptor),
    key: "provider-adapter",
    version: descriptor.semanticVersion,
    fingerprint: descriptor.implementationFingerprint,
  });
}

function readAttachInput(input: unknown): Readonly<{
  descriptor: Readonly<ProviderAdapterDescriptor>;
  adapter: ProviderAdapter;
}> {
  const values = readExactDataValues(input, ATTACH_KEYS);
  if (!values) return invalid();
  const descriptor = validateProviderAdapterDescriptor(values[0]);
  const adapter = readProviderAdapter(values[1], invalid);
  if (!descriptorsEqual(descriptor, adapter.descriptor)) return mismatch();
  return Object.freeze({ descriptor, adapter: adapter.adapter });
}

function readExpectedDescriptorInput(
  input: unknown,
  keys: readonly string[],
): Readonly<{
  descriptor: Readonly<ProviderAdapterDescriptor>;
  descriptorDigest: ProviderDigest;
  values: readonly unknown[];
}> {
  const values = readExactDataValues(input, keys);
  if (!values) return invalid();
  const descriptor = validateProviderAdapterDescriptor(values[0]);
  const expectedDescriptorDigest = values[1];
  if (!isProviderDigest(expectedDescriptorDigest)) return invalid();
  const descriptorDigest = providerAdapterDescriptorDigest(descriptor);
  if (descriptorDigest !== expectedDescriptorDigest) return mismatch();
  return Object.freeze({ descriptor, descriptorDigest, values });
}

function descriptorMatches(
  input: unknown,
  expected: Readonly<ExecutableAttachmentDescriptor<"provider-adapter">>,
): boolean {
  const values = readExactDataValues(input, OWNER_DESCRIPTOR_KEYS);
  if (!values) return false;
  const refValues = readExactDataValues(values[0], REF_KEYS);
  if (!refValues) return false;
  try {
    if (!Object.isFrozen(input) || !Object.isFrozen(values[0])) return false;
  } catch {
    return false;
  }
  return refValues[0] === expected.ref.kind
    && refValues[1] === expected.ref.id
    && refValues[2] === expected.ref.revision
    && values[1] === expected.key
    && values[2] === expected.version
    && values[3] === expected.fingerprint;
}

function projectReceipt(
  input: unknown,
  providerDescriptor: Readonly<ProviderAdapterDescriptor>,
  ownerDescriptor: Readonly<ExecutableAttachmentDescriptor<"provider-adapter">>,
): ProviderAttachmentReceipt {
  const values = readExactDataValues(input, RECEIPT_KEYS);
  if (!values) return mismatch();
  try {
    if (!Object.isFrozen(input)) return mismatch();
  } catch {
    return mismatch();
  }
  const runtimeInstanceId = values[1];
  const receiptDigest = values[2];
  if (
    !descriptorMatches(values[0], ownerDescriptor)
    || !isRuntimeInstanceId(runtimeInstanceId)
    || !isProviderDigest(receiptDigest)
  ) {
    return mismatch();
  }
  return Object.freeze({
    schemaVersion: 1,
    ref: freezeRef(ownerDescriptor.ref),
    runtimeInstanceId,
    descriptorDigest: providerAdapterDescriptorDigest(providerDescriptor),
    implementationFingerprint: providerDescriptor.implementationFingerprint,
    receiptDigest,
  });
}

function projectLease(
  input: unknown,
  providerDescriptor: Readonly<ProviderAdapterDescriptor>,
  ownerDescriptor: Readonly<ExecutableAttachmentDescriptor<"provider-adapter">>,
): ProviderAdapterUseLease {
  const values = readExactDataValues(input, LEASE_KEYS);
  if (!values) return mismatch();
  try {
    if (!Object.isFrozen(input)) return mismatch();
  } catch {
    return mismatch();
  }
  const runtimeInstanceId = values[1];
  const attachmentReceiptDigest = values[2];
  const leaseDigest = values[3];
  const callback = readProviderAdapter(values[4], mismatch);
  if (
    !descriptorMatches(values[0], ownerDescriptor)
    || !isRuntimeInstanceId(runtimeInstanceId)
    || !isProviderDigest(attachmentReceiptDigest)
    || !isProviderDigest(leaseDigest)
    || !descriptorsEqual(providerDescriptor, callback.descriptor)
  ) {
    return mismatch();
  }
  return Object.freeze({
    schemaVersion: 1,
    ref: freezeRef(ownerDescriptor.ref),
    runtimeInstanceId,
    descriptorDigest: providerAdapterDescriptorDigest(providerDescriptor),
    implementationFingerprint: providerDescriptor.implementationFingerprint,
    attachmentReceiptDigest,
    leaseDigest,
    adapter: callback.adapter,
  });
}

function readSafeErrorRef(input: unknown): boolean {
  const values = readExactDataValues(input, REF_KEYS);
  if (!values) return false;
  try {
    if (!Object.isFrozen(input)) return false;
  } catch {
    return false;
  }
  const [kind, id, revision] = values;
  return typeof kind === "string"
    && TEXT_ENCODER.encode(kind).byteLength >= 1
    && TEXT_ENCODER.encode(kind).byteLength <= 64
    && SAFE_KIND_PATTERN.test(kind)
    && typeof id === "string"
    && TEXT_ENCODER.encode(id).byteLength >= 1
    && TEXT_ENCODER.encode(id).byteLength <= 256
    && SAFE_ID_PATTERN.test(id)
    && typeof revision === "number"
    && Number.isInteger(revision)
    && revision >= 1
    && revision <= 2_147_483_647;
}

function readOwnerErrorCode(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Error.prototype) return undefined;
    if (Object.keys(Error.prototype).length !== 0) return undefined;
    const enumerable = new Array<string>();
    const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor)) return undefined;
      if (descriptor.enumerable) {
        if (
          !OWNER_ERROR_ENUMERABLE_KEYS.includes(
            key as (typeof OWNER_ERROR_ENUMERABLE_KEYS)[number],
          )
          || descriptor.configurable !== false
          || descriptor.writable !== false
        ) {
          return undefined;
        }
        enumerable.push(key);
        values[key] = descriptor.value;
      } else if (!OWNER_ERROR_NON_ENUMERABLE_KEYS.includes(
        key as (typeof OWNER_ERROR_NON_ENUMERABLE_KEYS)[number],
      )) {
        return undefined;
      }
    }
    const hasRef = enumerable.includes("ref");
    const expectedKeys = hasRef
      ? OWNER_ERROR_ENUMERABLE_KEYS
      : OWNER_ERROR_ENUMERABLE_KEYS.slice(0, 3);
    if (!hasExactStringKeys(enumerable, expectedKeys)) return undefined;
    if (hasRef && !readSafeErrorRef(values.ref)) return undefined;
    const code = values.code;
    const retry = values.retry;
    const recovery = values.recovery;
    if (code === "ATTACHMENT_MISSING" && retry === "after_refresh" && recovery === "reattach") {
      return code;
    }
    if (code === "ATTACHMENT_MISMATCH" && retry === "after_refresh" && recovery === "reattach") {
      return code;
    }
    if (code === "ATTACHMENT_DUPLICATE" && retry === "never" && recovery === "reattach") {
      return code;
    }
    if (code === "ADMIN_INPUT_INVALID" && retry === "never" && recovery === "fix_input") {
      return code;
    }
    if (code === "CONTRACT_MISMATCH" && retry === "never" && recovery === "contract_review") {
      return code;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function projectOwnerError(error: unknown): never {
  if (readOwnerErrorCode(error) === "ATTACHMENT_MISSING") return missing();
  return mismatch();
}

function callOwner(methods: OwnerMethods, method: keyof Omit<OwnerMethods, "receiver">, input: unknown): unknown {
  try {
    return Reflect.apply(methods[method], methods.receiver, [input]);
  } catch (error) {
    return projectOwnerError(error);
  }
}

function captureOwner(input: unknown): OwnerMethods {
  const values = readExactDataValues(input, OWNER_METHOD_KEYS);
  if (!values || values.some((value) => typeof value !== "function")) return invalid();
  return Object.freeze({
    receiver: input as OwnerRegistry,
    attach: values[0] as OwnerRegistry["attach"],
    resolveUseLease: values[1] as OwnerRegistry["resolveUseLease"],
    detach: values[2] as OwnerRegistry["detach"],
  });
}

export function createProviderAdapterRegistry(input: Readonly<{
  readonly attachments: OwnerRegistry;
}>): ProviderAdapterRegistry {
  const factoryValues = readExactDataValues(input, FACTORY_KEYS);
  if (!factoryValues) return invalid();
  const owner = captureOwner(factoryValues[0]);

  const attach = (attachInput: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly adapter: ProviderAdapter;
  }>): ProviderAttachmentReceipt => {
    const attachment = readAttachInput(attachInput);
    const ownerDescriptor = toExecutableAttachmentDescriptor(attachment.descriptor);
    const raw = callOwner(owner, "attach", Object.freeze({
      descriptor: ownerDescriptor,
      callback: attachment.adapter,
    }));
    return projectReceipt(raw, attachment.descriptor, ownerDescriptor);
  };

  const resolveUseLease = (resolveInput: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly expectedDescriptorDigest: ProviderDigest;
  }>): ProviderAdapterUseLease => {
    const lookup = readExpectedDescriptorInput(resolveInput, RESOLVE_KEYS);
    const ownerDescriptor = toExecutableAttachmentDescriptor(lookup.descriptor);
    const raw = callOwner(owner, "resolveUseLease", Object.freeze({ descriptor: ownerDescriptor }));
    return projectLease(raw, lookup.descriptor, ownerDescriptor);
  };

  const detach = (detachInput: Readonly<{
    readonly descriptor: ProviderAdapterDescriptor;
    readonly expectedDescriptorDigest: ProviderDigest;
    readonly expectedAttachmentReceiptDigest: ProviderDigest;
  }>): void => {
    const lookup = readExpectedDescriptorInput(detachInput, DETACH_KEYS);
    const expectedAttachmentReceiptDigest = lookup.values[2];
    if (!isProviderDigest(expectedAttachmentReceiptDigest)) return invalid();
    const ownerDescriptor = toExecutableAttachmentDescriptor(lookup.descriptor);
    const raw = callOwner(owner, "detach", Object.freeze({
      descriptor: ownerDescriptor,
      expectedAttachmentReceiptDigest,
    }));
    if (raw !== undefined) return mismatch();
  };

  return Object.freeze({ attach, resolveUseLease, detach });
}
