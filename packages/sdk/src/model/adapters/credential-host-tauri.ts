import type { SecureContentHostPort } from "../../host/contract.js";
import type { SecretIngress } from "../../kernel/core/index.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import type { RuntimeHostErrorCode } from "../../kernel/runtime-error.js";
import {
  deriveOwnerNamespaceDigest,
  type ExactRef,
  type OwnerScope,
} from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import {
  createCredentialDomainError,
  validateExactCredentialRef,
  validateIdempotencyKey,
  validateRequestDigest,
  type CredentialErrorCode,
} from "../core/domain/credential.js";
import type { CredentialHostPort } from "../core/ports/credential-host.js";

const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const MAX_REVISION = 2_147_483_647;
const SECRET_MIN = 1;
const SECRET_MAX = 65_536;

const WRITE_DOMAIN = "prologue-credential-host-write-receipt-v1\0";
const AUTHORIZE_DOMAIN = "prologue-credential-host-authorize-receipt-v1\0";
const DESTROY_DOMAIN = "prologue-credential-host-destroy-receipt-v1\0";
const AAD_PREFIX = "prologue-credential-aad-v1:";

const HOST_CODES_INVALID = new Set<string>(["RUNTIME_OPTIONS_INVALID"]);
const HOST_CODES_UNAVAILABLE = new Set<string>([
  "HOST_CAPABILITY_MISSING",
  "HOST_COMMAND_MISSING",
  "RUNTIME_NOT_READY",
  "SECURE_CONTENT_UNAVAILABLE",
  "CLOCK_UNSAFE",
]);
const HOST_CODES_REAUTH_OR_RECONCILE = new Set<string>(["KEY_NOT_FOUND", "AAD_MISMATCH"]);
const HOST_CODES_IDEMPOTENCY = new Set<string>(["IDEMPOTENCY_CONFLICT"]);
const HOST_CODES_RECONCILE = new Set<string>([
  "PURGE_UNCERTAIN",
  "HOST_TRANSPORT_UNAVAILABLE",
  "HOST_RESPONSE_INVALID",
]);

const HOST_ERROR_CONTEXT_KEYS = ["safeRef", "causeRef", "currentRevision"] as const;

type CapturedSecureContent = Readonly<{
  write: SecureContentHostPort["write"];
  authorizeUse: SecureContentHostPort["authorizeUse"];
  destroy: SecureContentHostPort["destroy"];
}>;

type DomainOp = "write" | "authorize" | "destroy";

function failInvalid(): never {
  throw createCredentialDomainError("CREDENTIAL_INVALID");
}

function failReconcile(): never {
  throw createCredentialDomainError("RECONCILIATION_REQUIRED");
}

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null) {
    return false;
  }
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function inspectExactValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (!isPlainObject(input)) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor ||
        !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
        descriptor.enumerable !== true ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function isSafeRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= MAX_REVISION;
}

function isNonnegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" && IDENTIFIER_PATTERN.test(value);
}

function isFixedArrayBuffer(backing: unknown): backing is ArrayBuffer {
  if (typeof backing !== "object" || backing === null) {
    return false;
  }
  try {
    if (Object.getPrototypeOf(backing) !== ArrayBuffer.prototype) {
      return false;
    }
    const resizableDescriptor = Object.getOwnPropertyDescriptor(
      ArrayBuffer.prototype,
      "resizable",
    );
    if (
      resizableDescriptor &&
      typeof resizableDescriptor.get === "function" &&
      resizableDescriptor.get.call(backing) !== false
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates SecretIngress shape without reading any secret bytes or creating a copy.
 * Only descriptor / length / prototype facts are inspected.
 */
function assertSecretIngressIdentity(input: unknown): SecretIngress {
  const values = inspectExactValues(input, ["plaintext"]);
  if (!values) {
    return failInvalid();
  }
  const plaintext = values[0];
  if (typeof plaintext !== "object" || plaintext === null) {
    return failInvalid();
  }
  try {
    if (
      Object.getPrototypeOf(plaintext) !== Uint8Array.prototype ||
      !ArrayBuffer.isView(plaintext)
    ) {
      return failInvalid();
    }
    if (
      Object.prototype.hasOwnProperty.call(plaintext, "byteLength") ||
      Object.prototype.hasOwnProperty.call(plaintext, "length") ||
      Object.prototype.hasOwnProperty.call(plaintext, "buffer")
    ) {
      return failInvalid();
    }
    const view = plaintext as Uint8Array;
    const byteLength = view.byteLength;
    if (
      !Number.isInteger(byteLength) ||
      byteLength < SECRET_MIN ||
      byteLength > SECRET_MAX
    ) {
      return failInvalid();
    }
    if (view.byteOffset !== 0 || view.buffer.byteLength !== byteLength) {
      return failInvalid();
    }
    if (!isFixedArrayBuffer(view.buffer)) {
      return failInvalid();
    }
  } catch {
    return failInvalid();
  }
  // Preserve original secret object identity for the Host call.
  return input as SecretIngress;
}

function copyOwner(input: unknown): OwnerScope {
  const values = inspectExactValues(input, ["appId", "ownerSubjectId"]);
  if (!values || typeof values[0] !== "string" || typeof values[1] !== "string") {
    return failInvalid();
  }
  const owner = Object.freeze({
    appId: values[0],
    ownerSubjectId: values[1],
  });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    return failInvalid();
  }
  return owner;
}

function copySecureContentRef(input: unknown): ExactRef<"secure-content"> {
  const values = inspectExactValues(input, ["kind", "id", "revision"]);
  if (
    !values ||
    values[0] !== "secure-content" ||
    !isIdentifier(values[1]) ||
    !isSafeRevision(values[2])
  ) {
    return failInvalid();
  }
  return Object.freeze({
    kind: "secure-content" as const,
    id: values[1],
    revision: values[2],
  });
}

function refJson(ref: ExactRef<string>): string {
  return (
    `{"kind":${JSON.stringify(ref.kind)},` +
    `"id":${JSON.stringify(ref.id)},` +
    `"revision":${String(ref.revision)}}`
  );
}

function buildCredentialAad(credentialRef: ExactRef<"credential">): string {
  return (
    AAD_PREFIX +
    `{"kind":"credential",` +
    `"id":${JSON.stringify(credentialRef.id)},` +
    `"revision":${String(credentialRef.revision)}}`
  );
}

function writeReceiptDigest(
  credentialRef: ExactRef<"credential">,
  secureContentRef: ExactRef<"secure-content">,
  secureContentReceiptDigest: `sha256:${string}`,
): `sha256:${string}` {
  const json =
    `{"credentialRef":${refJson(credentialRef)},` +
    `"secureContentRef":${refJson(secureContentRef)},` +
    `"secureContentReceiptDigest":${JSON.stringify(secureContentReceiptDigest)}}`;
  return sha256Digest(new TextEncoder().encode(WRITE_DOMAIN + json));
}

function authorizeReceiptDigest(
  credentialRef: ExactRef<"credential">,
  credentialUseTokenRef: string,
  expiresAtMs: number,
  requestDigest: `sha256:${string}`,
): `sha256:${string}` {
  const json =
    `{"credentialRef":${refJson(credentialRef)},` +
    `"credentialUseTokenRef":${JSON.stringify(credentialUseTokenRef)},` +
    `"expiresAtMs":${String(expiresAtMs)},` +
    `"requestDigest":${JSON.stringify(requestDigest)}}`;
  return sha256Digest(new TextEncoder().encode(AUTHORIZE_DOMAIN + json));
}

function destroyReceiptDigest(
  credentialRef: ExactRef<"credential">,
  secureContentRef: ExactRef<"secure-content">,
  destroyedSecureContentRef: ExactRef<"secure-content">,
  cleanup: "pending" | "complete",
  idempotencyKey: string,
): `sha256:${string}` {
  const json =
    `{"credentialRef":${refJson(credentialRef)},` +
    `"secureContentRef":${refJson(secureContentRef)},` +
    `"destroyedSecureContentRef":${refJson(destroyedSecureContentRef)},` +
    `"keyDestroyed":true,` +
    `"cleanup":${JSON.stringify(cleanup)},` +
    `"idempotencyKey":${JSON.stringify(idempotencyKey)}}`;
  return sha256Digest(new TextEncoder().encode(DESTROY_DOMAIN + json));
}

function sameDescriptor(
  actual: PropertyDescriptor,
  canonical: PropertyDescriptor,
): boolean {
  if (
    actual.configurable !== canonical.configurable ||
    actual.enumerable !== canonical.enumerable
  ) {
    return false;
  }
  const actualIsData = Object.prototype.hasOwnProperty.call(actual, "value");
  const canonicalIsData = Object.prototype.hasOwnProperty.call(canonical, "value");
  if (actualIsData !== canonicalIsData) {
    return false;
  }
  if (actualIsData) {
    return actual.writable === canonical.writable &&
      Object.is(actual.value, canonical.value);
  }
  return Object.is(actual.get, canonical.get) &&
    Object.is(actual.set, canonical.set);
}

function readHostErrorCode(error: unknown): RuntimeHostErrorCode | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  try {
    const codeDescriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (
      !codeDescriptor ||
      !Object.prototype.hasOwnProperty.call(codeDescriptor, "value") ||
      typeof codeDescriptor.value !== "string"
    ) {
      return undefined;
    }

    const context: {
      safeRef?: string;
      causeRef?: string;
      currentRevision?: number;
    } = {};
    let hasContext = false;
    for (const key of HOST_ERROR_CONTEXT_KEYS) {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      if (descriptor === undefined) {
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        return undefined;
      }
      hasContext = true;
      if (key === "safeRef") {
        context.safeRef = descriptor.value as string;
      } else if (key === "causeRef") {
        context.causeRef = descriptor.value as string;
      } else {
        context.currentRevision = descriptor.value as number;
      }
    }

    const canonical = createRuntimeHostError(
      codeDescriptor.value as RuntimeHostErrorCode,
      hasContext ? context : undefined,
    );
    if (
      !Object.isFrozen(error) ||
      Object.getPrototypeOf(error) !== Object.getPrototypeOf(canonical)
    ) {
      return undefined;
    }
    const actualKeys = Reflect.ownKeys(error);
    const canonicalKeys = Reflect.ownKeys(canonical);
    if (
      actualKeys.length !== canonicalKeys.length ||
      actualKeys.some((key, index) => !Object.is(key, canonicalKeys[index]))
    ) {
      return undefined;
    }
    for (const key of canonicalKeys) {
      const actualDescriptor = Object.getOwnPropertyDescriptor(error, key);
      const canonicalDescriptor = Object.getOwnPropertyDescriptor(canonical, key);
      if (
        !actualDescriptor ||
        !canonicalDescriptor ||
        !sameDescriptor(actualDescriptor, canonicalDescriptor)
      ) {
        return undefined;
      }
    }
    return canonical.code;
  } catch {
    return undefined;
  }
}

function mapHostError(error: unknown, op: DomainOp): never {
  const hostCode = readHostErrorCode(error);
  if (hostCode === undefined) {
    return failReconcile();
  }

  let domainCode: CredentialErrorCode;
  if (HOST_CODES_INVALID.has(hostCode)) {
    domainCode = "CREDENTIAL_INVALID";
  } else if (HOST_CODES_UNAVAILABLE.has(hostCode)) {
    domainCode = "CREDENTIAL_UNAVAILABLE";
  } else if (HOST_CODES_REAUTH_OR_RECONCILE.has(hostCode)) {
    domainCode = op === "authorize" ? "REAUTH_REQUIRED" : "RECONCILIATION_REQUIRED";
  } else if (HOST_CODES_IDEMPOTENCY.has(hostCode)) {
    domainCode = "IDEMPOTENCY_CONFLICT";
  } else if (HOST_CODES_RECONCILE.has(hostCode)) {
    domainCode = "RECONCILIATION_REQUIRED";
  } else {
    domainCode = "RECONCILIATION_REQUIRED";
  }
  throw createCredentialDomainError(domainCode);
}

function projectWriteResult(
  result: unknown,
  credentialRef: ExactRef<"credential">,
): Readonly<{
  secureContentRef: ExactRef<"secure-content">;
  receiptDigest: `sha256:${string}`;
}> {
  const values = inspectExactValues(result, ["ref", "digest"]);
  if (!values) {
    return failReconcile();
  }
  let secureContentRef: ExactRef<"secure-content">;
  try {
    secureContentRef = copySecureContentRef(values[0]);
  } catch {
    return failReconcile();
  }
  if (secureContentRef.revision !== 1 || !isDigest(values[1])) {
    return failReconcile();
  }
  const secureContentReceiptDigest = values[1];
  return Object.freeze({
    secureContentRef,
    receiptDigest: writeReceiptDigest(
      credentialRef,
      secureContentRef,
      secureContentReceiptDigest,
    ),
  });
}

function projectAuthorizeResult(
  result: unknown,
  credentialRef: ExactRef<"credential">,
  requestDigest: `sha256:${string}`,
): Readonly<{
  credentialUseTokenRef: string;
  expiresAtMs: number;
  receiptDigest: `sha256:${string}`;
}> {
  const values = inspectExactValues(result, ["useTokenRef", "expiresAtMs"]);
  if (
    !values ||
    !isIdentifier(values[0]) ||
    !isNonnegativeSafeInteger(values[1])
  ) {
    return failReconcile();
  }
  const credentialUseTokenRef = values[0];
  const expiresAtMs = values[1];
  return Object.freeze({
    credentialUseTokenRef,
    expiresAtMs,
    receiptDigest: authorizeReceiptDigest(
      credentialRef,
      credentialUseTokenRef,
      expiresAtMs,
      requestDigest,
    ),
  });
}

function projectDestroyResult(
  result: unknown,
  credentialRef: ExactRef<"credential">,
  secureContentRef: ExactRef<"secure-content">,
  idempotencyKey: string,
): Readonly<{
  keyDestroyed: true;
  cleanup: "pending" | "complete";
  receiptDigest: `sha256:${string}`;
}> {
  const values = inspectExactValues(result, [
    "ref",
    "keyDestroyed",
    "cleanup",
    "idempotencyKey",
  ]);
  if (!values) {
    return failReconcile();
  }
  let destroyedRef: ExactRef<"secure-content">;
  try {
    destroyedRef = copySecureContentRef(values[0]);
  } catch {
    return failReconcile();
  }
  if (
    destroyedRef.id !== secureContentRef.id ||
    destroyedRef.revision !== secureContentRef.revision + 1 ||
    destroyedRef.revision > MAX_REVISION ||
    values[1] !== true ||
    (values[2] !== "pending" && values[2] !== "complete") ||
    values[3] !== idempotencyKey
  ) {
    return failReconcile();
  }
  const cleanup = values[2];
  return Object.freeze({
    keyDestroyed: true as const,
    cleanup,
    receiptDigest: destroyReceiptDigest(
      credentialRef,
      secureContentRef,
      destroyedRef,
      cleanup,
      idempotencyKey,
    ),
  });
}

function captureSecureContent(input: unknown): CapturedSecureContent {
  if (!isPlainObject(input)) {
    return failInvalid();
  }
  const methodNames = ["write", "authorizeUse", "destroy"] as const;
  const captured: {
    write?: SecureContentHostPort["write"];
    authorizeUse?: SecureContentHostPort["authorizeUse"];
    destroy?: SecureContentHostPort["destroy"];
  } = {};
  try {
    for (const name of methodNames) {
      const descriptor = Object.getOwnPropertyDescriptor(input, name);
      if (
        !descriptor ||
        !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
        descriptor.enumerable !== true ||
        typeof descriptor.value !== "function"
      ) {
        return failInvalid();
      }
      const bound = Function.prototype.bind.call(
        descriptor.value as (...args: never[]) => unknown,
        input,
      );
      if (typeof bound !== "function") {
        return failInvalid();
      }
      if (name === "write") {
        captured.write = bound as SecureContentHostPort["write"];
      } else if (name === "authorizeUse") {
        captured.authorizeUse = bound as SecureContentHostPort["authorizeUse"];
      } else {
        captured.destroy = bound as SecureContentHostPort["destroy"];
      }
    }
  } catch {
    return failInvalid();
  }
  if (!captured.write || !captured.authorizeUse || !captured.destroy) {
    return failInvalid();
  }
  return Object.freeze({
    write: captured.write,
    authorizeUse: captured.authorizeUse,
    destroy: captured.destroy,
  });
}

/**
 * Source-internal factory: stateless CredentialHostPort over accepted SecureContentHostPort.
 * Not exported from any public package entrypoint.
 */
export function createCredentialHostTauriAdapter(input: Readonly<{
  secureContent: SecureContentHostPort;
}>): CredentialHostPort {
  const factoryValues = inspectExactValues(input, ["secureContent"]);
  if (!factoryValues) {
    return failInvalid();
  }
  const secure = captureSecureContent(factoryValues[0]);

  const writeSecret: CredentialHostPort["writeSecret"] = async (rawInput) => {
    const values = inspectExactValues(rawInput, [
      "owner",
      "credentialRef",
      "secret",
      "idempotencyKey",
    ]);
    if (!values) {
      return failInvalid();
    }
    const owner = copyOwner(values[0]);
    let credentialRef: ExactRef<"credential">;
    try {
      credentialRef = validateExactCredentialRef(values[1]);
    } catch {
      return failInvalid();
    }
    const secretIngress = assertSecretIngressIdentity(values[2]);
    let idempotencyKey: string;
    try {
      idempotencyKey = validateIdempotencyKey(values[3]);
    } catch {
      return failInvalid();
    }

    const aad = buildCredentialAad(credentialRef);
    const command = Object.freeze({
      owner,
      aad,
      secret: secretIngress,
      idempotencyKey,
    });

    let hostResult: unknown;
    try {
      hostResult = await secure.write(command);
    } catch (error) {
      return mapHostError(error, "write");
    }
    return projectWriteResult(hostResult, credentialRef);
  };

  const authorizeUse: CredentialHostPort["authorizeUse"] = async (rawInput) => {
    const values = inspectExactValues(rawInput, [
      "owner",
      "credentialRef",
      "secureContentRef",
      "purpose",
      "requestDigest",
    ]);
    if (!values || values[3] !== "provider_auth") {
      return failInvalid();
    }
    const owner = copyOwner(values[0]);
    let credentialRef: ExactRef<"credential">;
    try {
      credentialRef = validateExactCredentialRef(values[1]);
    } catch {
      return failInvalid();
    }
    let secureContentRef: ExactRef<"secure-content">;
    try {
      secureContentRef = copySecureContentRef(values[2]);
    } catch {
      return failInvalid();
    }
    let requestDigest: `sha256:${string}`;
    try {
      requestDigest = validateRequestDigest(values[4]);
    } catch {
      return failInvalid();
    }

    const command = Object.freeze({
      owner,
      ref: secureContentRef,
      purpose: "provider_auth" as const,
      requestDigest,
    });

    let hostResult: unknown;
    try {
      hostResult = await secure.authorizeUse(command);
    } catch (error) {
      return mapHostError(error, "authorize");
    }
    return projectAuthorizeResult(hostResult, credentialRef, requestDigest);
  };

  const destroySecret: CredentialHostPort["destroySecret"] = async (rawInput) => {
    const values = inspectExactValues(rawInput, [
      "owner",
      "credentialRef",
      "secureContentRef",
      "idempotencyKey",
    ]);
    if (!values) {
      return failInvalid();
    }
    const owner = copyOwner(values[0]);
    let credentialRef: ExactRef<"credential">;
    try {
      credentialRef = validateExactCredentialRef(values[1]);
    } catch {
      return failInvalid();
    }
    let secureContentRef: ExactRef<"secure-content">;
    try {
      secureContentRef = copySecureContentRef(values[2]);
    } catch {
      return failInvalid();
    }
    let idempotencyKey: string;
    try {
      idempotencyKey = validateIdempotencyKey(values[3]);
    } catch {
      return failInvalid();
    }

    const command = Object.freeze({
      owner,
      ref: secureContentRef,
      expectedRevision: secureContentRef.revision,
      idempotencyKey,
    });

    let hostResult: unknown;
    try {
      hostResult = await secure.destroy(command);
    } catch (error) {
      return mapHostError(error, "destroy");
    }
    return projectDestroyResult(
      hostResult,
      credentialRef,
      secureContentRef,
      idempotencyKey,
    );
  };

  return Object.freeze({
    writeSecret,
    authorizeUse,
    destroySecret,
  });
}
