import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { ModelMessageInputV1 } from "../../../kernel/model-input.js";

export interface PromptBuilderDescriptorV1 {
  readonly kind: "prompt_builder_v1";
  readonly key: string;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
}

export interface PromptBuilderInvocationV1<TInput> {
  readonly functionRef: ExactRef<"product-function">;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly value: Readonly<TInput>;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelRef: ExactRef<"model">;
  readonly modelResolutionSource: "exact" | "purpose_binding";
  readonly modelResolutionReceiptDigest: `sha256:${string}`;
  readonly signal: AbortSignal;
}

export interface PromptBuilderOutputV1 {
  readonly schemaVersion: 1;
  readonly messages: readonly ModelMessageInputV1[];
}

export type PromptBuilderV1<TInput> = (
  input: Readonly<PromptBuilderInvocationV1<TInput>>,
) => Promise<Readonly<PromptBuilderOutputV1>>;

export interface PromptBuilderAttachmentInputV1<TInput> {
  readonly functionRef: ExactRef<"product-function">;
  readonly descriptor: PromptBuilderDescriptorV1;
  readonly builder: PromptBuilderV1<TInput>;
}

export interface PromptBuilderAttachmentReceiptV1 {
  readonly definitionRef: ExactRef<"product-function">;
  readonly descriptor: PromptBuilderDescriptorV1;
  readonly attachedAtRuntimeInstanceId: string;
  readonly receiptDigest: `sha256:${string}`;
}

export type PromptBuilderAttachmentErrorV1 =
  | (Error & Readonly<{
      code: "FUNCTION_INVALID";
      retry: "never";
      recovery: "fix_input";
      issueRefs: readonly Readonly<{
        code: "FUNCTION_PROMPT_BUILDER_ATTACHMENT_INVALID";
        path: string;
      }>[];
    }>)
  | (Error & Readonly<{
      code: "PROMPT_BUILDER_MISSING" | "PROMPT_BUILDER_FINGERPRINT_MISMATCH";
      retry: "after_reattach";
      recovery: "reattach";
      functionRef: ExactRef<"product-function">;
    }>)
  | (Error & Readonly<{
      code: "PROMPT_BUILDER_DUPLICATE";
      retry: "never";
      recovery: "reattach";
      functionRef: ExactRef<"product-function">;
    }>)
  | (Error & Readonly<{
      code: "CONTRACT_MISMATCH";
      retry: "never";
      recovery: "contract_review";
      functionRef: ExactRef<"product-function">;
    }>);

export type PromptBuilderDescriptorSyntaxError = Error & Readonly<{
  code: "PROMPT_BUILDER_DESCRIPTOR_INVALID";
  path: string;
}>;

const DESCRIPTOR_KEYS = Object.freeze(["kind", "key", "version", "fingerprint"] as const);
const TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const BINDING_TAG = "prologue-product-function-prompt-builder-binding-v1\0";
const descriptorSyntaxBrand = Symbol("prompt-builder-descriptor-syntax-v1");

const textEncoder = new TextEncoder();

function utf8(value: string): Uint8Array {
  return textEncoder.encode(value);
}

function utf8ByteLength(value: string): number {
  return utf8(value).byteLength;
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let byteLength = 0;
  for (const part of parts) {
    byteLength += part.byteLength;
  }
  const output = new Uint8Array(byteLength);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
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

function descriptorPath(key: string): string {
  return `/${escapePointerToken(key)}`;
}

function createSyntaxError(path: string): never {
  const error = new Error("PROMPT_BUILDER_DESCRIPTOR_INVALID") as PromptBuilderDescriptorSyntaxError;
  Object.defineProperty(error, "name", {
    value: "Error",
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(error, "message", {
    value: "PROMPT_BUILDER_DESCRIPTOR_INVALID",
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
    value: "PROMPT_BUILDER_DESCRIPTOR_INVALID",
    enumerable: true,
    configurable: false,
    writable: false,
  });
  Object.defineProperty(error, "path", {
    value: path,
    enumerable: true,
    configurable: false,
    writable: false,
  });
  Object.defineProperty(error, descriptorSyntaxBrand, {
    value: true,
    enumerable: false,
    configurable: false,
    writable: false,
  });
  throw Object.freeze(error);
}

/** Internal cross-layer guard; the unforgeable brand prevents raw throws from
 * being projected as caller-invalid descriptors. */
export function isPromptBuilderDescriptorSyntaxErrorV1(
  error: unknown,
): error is PromptBuilderDescriptorSyntaxError {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) {
      return false;
    }
    const code = Object.getOwnPropertyDescriptor(error, "code");
    const path = Object.getOwnPropertyDescriptor(error, "path");
    const message = Object.getOwnPropertyDescriptor(error, "message");
    const stack = Object.getOwnPropertyDescriptor(error, "stack");
    const brand = Object.getOwnPropertyDescriptor(error, descriptorSyntaxBrand);
    return code !== undefined && "value" in code && code.value === "PROMPT_BUILDER_DESCRIPTOR_INVALID" &&
      code.enumerable === true &&
      path !== undefined && "value" in path && typeof path.value === "string" &&
      path.enumerable === true &&
      message !== undefined && "value" in message &&
      message.value === "PROMPT_BUILDER_DESCRIPTOR_INVALID" &&
      message.enumerable === false &&
      stack !== undefined && "value" in stack && stack.value === undefined &&
      stack.enumerable === false &&
      brand !== undefined && "value" in brand && brand.value === true &&
      brand.enumerable === false;
  } catch {
    return false;
  }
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

function isExpectedKey(key: string): boolean {
  for (const expectedKey of DESCRIPTOR_KEYS) {
    if (key === expectedKey) {
      return true;
    }
  }
  return false;
}

function readClosedDescriptor(input: unknown): readonly unknown[] {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return createSyntaxError("");
  }

  let prototype: object | null;
  let ownKeys: PropertyKey[];
  try {
    prototype = Object.getPrototypeOf(input);
    ownKeys = Reflect.ownKeys(input);
  } catch {
    return createSyntaxError("");
  }

  if (prototype !== Object.prototype) {
    for (const expectedKey of DESCRIPTOR_KEYS) {
      let ownProperty: PropertyDescriptor | undefined;
      try {
        ownProperty = Object.getOwnPropertyDescriptor(input, expectedKey);
      } catch {
        return createSyntaxError("");
      }
      if (ownProperty === undefined) {
        let inherited = false;
        try {
          inherited = expectedKey in (input as object);
        } catch {
          return createSyntaxError("");
        }
        if (inherited) {
          return createSyntaxError(descriptorPath(expectedKey));
        }
      }
    }
    return createSyntaxError("");
  }

  const extras: string[] = [];
  for (const ownKey of ownKeys) {
    if (typeof ownKey !== "string") {
      return createSyntaxError("");
    }
    if (!isExpectedKey(ownKey)) {
      extras.push(ownKey);
    }
  }
  if (extras.length > 0) {
    extras.sort(compareCodeUnits);
    const firstExtra = extras[0];
    return createSyntaxError(firstExtra === undefined ? "" : descriptorPath(firstExtra));
  }

  const values: unknown[] = [];
  for (const expectedKey of DESCRIPTOR_KEYS) {
    let property: PropertyDescriptor | undefined;
    try {
      property = Object.getOwnPropertyDescriptor(input, expectedKey);
    } catch {
      return createSyntaxError("");
    }
    if (!property || !("value" in property) || property.enumerable !== true) {
      return createSyntaxError(descriptorPath(expectedKey));
    }
    if (property.value === undefined) {
      return createSyntaxError(descriptorPath(expectedKey));
    }
    values.push(property.value);
  }
  return values;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isToken(value: unknown, maximumBytes: number): value is string {
  return typeof value === "string" &&
    utf8ByteLength(value) >= 1 &&
    utf8ByteLength(value) <= maximumBytes &&
    TOKEN_PATTERN.test(value);
}

/**
 * Compiles an untrusted descriptor into the detached protocol-1 representation.
 * It intentionally knows nothing about callbacks, runtime attachment state, or
 * message validation.
 */
export function compilePromptBuilderDescriptorV1(
  input: unknown,
): PromptBuilderDescriptorV1 {
  const [kind, key, version, fingerprint] = readClosedDescriptor(input);
  if (kind !== "prompt_builder_v1") {
    return createSyntaxError("/kind");
  }
  if (!isToken(key, 128)) {
    return createSyntaxError("/key");
  }
  if (!isToken(version, 64)) {
    return createSyntaxError("/version");
  }
  if (!isDigest(fingerprint)) {
    return createSyntaxError("/fingerprint");
  }
  return Object.freeze({
    kind,
    key,
    version,
    fingerprint,
  });
}

/**
 * Domain-separates the public prompt descriptor from the generic ITEM-06 slot
 * descriptor. Callback identity deliberately does not participate.
 */
export function promptBuilderBindingFingerprintV1(
  descriptor: PromptBuilderDescriptorV1,
): `sha256:${string}` {
  const compiled = compilePromptBuilderDescriptorV1(descriptor);
  return sha256Digest(concatBytes([
    utf8(BINDING_TAG),
    frame(utf8("prompt_builder_v1")),
    frame(utf8(compiled.key)),
    frame(utf8(compiled.version)),
    frame(utf8(compiled.fingerprint)),
  ]));
}
