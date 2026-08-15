import {
  createToolManifestError,
  type CanonicalToolManifestV1,
  type ToolDigest,
  type ToolManifestError,
} from "./tool-manifest.js";

export type ToolAttachmentState = "attached" | "missing" | "fingerprint-mismatch";

export interface CanonicalToolAttachmentDescriptorV1 {
  implementationKey: string;
  implementationFingerprint: ToolDigest;
}

export type ToolAttachmentDescriptorResultV1 =
  | Readonly<{ status: "valid"; value: CanonicalToolAttachmentDescriptorV1 }>
  | Readonly<{ status: "invalid"; error: ToolManifestError }>;

const DESCRIPTOR_DECLARED = Object.freeze([
  "implementationKey",
  "implementationFingerprint",
] as const);

const DESCRIPTOR_ALLOWLIST = new Set<string>(DESCRIPTOR_DECLARED);

const FORBIDDEN_KEYS = Object.freeze([
  "owner",
  "callback",
  "execute",
  "executor",
  "attachment",
  "validateInput",
  "validateOutput",
  "permissionSnapshotRef",
  "latest",
  "version",
] as const);

const FORBIDDEN_SET = new Set<string>(FORBIDDEN_KEYS);
const IMPLEMENTATION_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
const FINGERPRINT_PATTERN = /^sha256:[a-f0-9]{64}$/;

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

class DecodeFailure {
  readonly error: ToolManifestError;

  constructor(error: ToolManifestError) {
    this.error = error;
  }
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function minUtf16(keys: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const key of keys) {
    if (best === undefined || key < best) best = key;
  }
  return best;
}

function escapePointerToken(token: string): string {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}

function childPointer(parent: string, token: string): string {
  return `${parent}/${escapePointerToken(token)}`;
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(value);
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return { keys, values };
  } catch {
    return undefined;
  }
}

function fail(
  reasonCode: "invalid_shape" | "unknown_key" | "missing_field" | "invalid_value",
  field: string,
): never {
  throw new DecodeFailure(createToolManifestError({
    code: "TOOL_INPUT_INVALID",
    reasonCode,
    field,
  }));
}

function requireObject(value: unknown, pointer: string): ClosedObject {
  const object = readClosedObject(value);
  if (!object) fail("invalid_shape", pointer);
  return object;
}

function scanKeys(keys: readonly string[], pointer: string): void {
  const forbidden = minUtf16(keys.filter((key) => FORBIDDEN_SET.has(key)));
  if (forbidden !== undefined) {
    fail("invalid_value", childPointer(pointer, forbidden));
  }
  const unknown = minUtf16(keys.filter((key) => !DESCRIPTOR_ALLOWLIST.has(key)));
  if (unknown !== undefined) {
    fail("unknown_key", childPointer(pointer, unknown));
  }
}

function firstMissing(values: ReadonlyMap<string, unknown>, required: readonly string[]): string | undefined {
  for (const name of required) {
    if (!values.has(name)) return name;
  }
  return undefined;
}

function decodeImplementationKey(value: unknown, pointer: string): string {
  if (typeof value !== "string" || hasUnpairedSurrogate(value)) fail("invalid_value", pointer);
  const bytes = utf8ByteLength(value);
  if (bytes < 1 || bytes > 128 || !IMPLEMENTATION_KEY_PATTERN.test(value)) {
    fail("invalid_value", pointer);
  }
  return value;
}

function decodeImplementationFingerprint(value: unknown, pointer: string): ToolDigest {
  if (typeof value !== "string" || !FINGERPRINT_PATTERN.test(value)) {
    fail("invalid_value", pointer);
  }
  return value as ToolDigest;
}

function decodeDescriptor(input: unknown): CanonicalToolAttachmentDescriptorV1 {
  const pointer = "/input";
  const object = requireObject(input, pointer);
  scanKeys(object.keys, pointer);
  const missing = firstMissing(object.values, DESCRIPTOR_DECLARED);
  if (missing !== undefined) fail("missing_field", childPointer(pointer, missing));
  const implementationKey = decodeImplementationKey(
    object.values.get("implementationKey"),
    childPointer(pointer, "implementationKey"),
  );
  const implementationFingerprint = decodeImplementationFingerprint(
    object.values.get("implementationFingerprint"),
    childPointer(pointer, "implementationFingerprint"),
  );
  return Object.freeze({ implementationKey, implementationFingerprint });
}

function invalidResult(caught: unknown): ToolAttachmentDescriptorResultV1 {
  if (caught instanceof DecodeFailure) {
    return Object.freeze({ status: "invalid", error: caught.error });
  }
  return Object.freeze({
    status: "invalid",
    error: createToolManifestError({
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    }),
  });
}

export function canonicalizeToolAttachmentDescriptor(input: unknown): ToolAttachmentDescriptorResultV1 {
  try {
    return Object.freeze({ status: "valid", value: decodeDescriptor(input) });
  } catch (caught) {
    return invalidResult(caught);
  }
}

function readOwnString(value: object, key: string): string | undefined {
  try {
    const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      typeof descriptor.value !== "string"
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

export function matchToolAttachment(
  manifest: CanonicalToolManifestV1,
  descriptor: CanonicalToolAttachmentDescriptorV1 | undefined,
): ToolAttachmentState {
  try {
    if (descriptor === undefined) return "missing";
    const manifestKey = readOwnString(manifest, "implementationKey");
    const manifestFingerprint = readOwnString(manifest, "implementationFingerprint");
    const descriptorKey = readOwnString(descriptor, "implementationKey");
    const descriptorFingerprint = readOwnString(descriptor, "implementationFingerprint");
    if (
      manifestKey === undefined ||
      manifestFingerprint === undefined ||
      descriptorKey === undefined ||
      descriptorFingerprint === undefined ||
      manifestKey !== descriptorKey ||
      manifestFingerprint !== descriptorFingerprint
    ) {
      return "fingerprint-mismatch";
    }
    return "attached";
  } catch {
    return "fingerprint-mismatch";
  }
}
