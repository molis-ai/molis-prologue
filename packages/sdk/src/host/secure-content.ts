import { deriveOwnerNamespaceDigest } from "../kernel/identity.js";
import { createRuntimeHostError } from "./errors.js";
import type {
  ClockPort,
  ClockReading,
  ExactRef,
  OwnerScope,
  SecureContentDestroyReceipt,
  SecureContentHostPort,
  SecureContentStageInspection,
  SecureContentUnpublishedList,
} from "./contract.js";

export type SecureContentBackendErrorCode =
  | "SECURE_CONTENT_UNAVAILABLE"
  | "AAD_MISMATCH"
  | "KEY_NOT_FOUND"
  | "PURGE_UNCERTAIN"
  | "IDEMPOTENCY_CONFLICT"
  | "HOST_TRANSPORT_UNAVAILABLE"
  | "HOST_RESPONSE_INVALID"
  | "CLOCK_UNSAFE";

export type SecureContentBackendResult<T> =
  | Readonly<{ status: "ok"; value: Readonly<T> }>
  | Readonly<{
      status: "error";
      code: SecureContentBackendErrorCode;
      safeRef?: string;
      causeRef?: string;
    }>;

export interface SecureContentBackend {
  provisionKeyScope(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    aad: string;
    purpose: "session";
    idempotencyKey: string;
  }>): Promise<SecureContentBackendResult<Readonly<{
    ref: ExactRef<"secure-content">;
    digest: `sha256:${string}`;
  }>>>;

  write(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    aad: string;
    transportPlaintext: Uint8Array;
    idempotencyKey: string;
  }>): Promise<SecureContentBackendResult<Readonly<{
    ref: ExactRef<"secure-content">;
    digest: `sha256:${string}`;
  }>>>;

  authorizeUse(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    ref: ExactRef<"secure-content">;
    purpose: "provider_auth" | "resource_decrypt";
    requestDigest: `sha256:${string}`;
    issuedAt: ClockReading;
    ttlMs: 60000;
    expiresAtMs: number;
    expiresAtMonotonicMs: number;
    singleUse: true;
  }>): Promise<SecureContentBackendResult<Readonly<{
    useTokenRef: string;
    expiresAtMs: number;
  }>>>;

  destroy(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<SecureContentBackendResult<SecureContentDestroyReceipt>>;

  beginStage(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    aad: string;
    transportPlaintext: Uint8Array;
    idempotencyKey: string;
  }>): Promise<SecureContentBackendResult<Readonly<{
    ref: ExactRef<"secure-content">;
    digest: `sha256:${string}`;
  }>>>;

  inspectStage(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    ref: ExactRef<"secure-content">;
  }>): Promise<SecureContentBackendResult<SecureContentStageInspection>>;

  publish(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<SecureContentBackendResult<Readonly<{
    ref: ExactRef<"secure-content">;
    digest: `sha256:${string}`;
  }>>>;

  listUnpublished(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    limit: number;
  }>): Promise<SecureContentBackendResult<SecureContentUnpublishedList>>;
}

const TOKEN_TTL_MS = 60_000 as const;
const MAX_REVISION = 2_147_483_647;
const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const SAFE_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const BACKEND_ERROR_CODES = [
  "SECURE_CONTENT_UNAVAILABLE",
  "AAD_MISMATCH",
  "KEY_NOT_FOUND",
  "PURGE_UNCERTAIN",
  "IDEMPOTENCY_CONFLICT",
  "HOST_TRANSPORT_UNAVAILABLE",
  "HOST_RESPONSE_INVALID",
  "CLOCK_UNSAFE",
] as const;

type ExactDataEntry = readonly [key: string, value: unknown];

type CapturedDependencies = Readonly<{
  provisionKeyScope: SecureContentBackend["provisionKeyScope"];
  write: SecureContentBackend["write"];
  authorizeUse: SecureContentBackend["authorizeUse"];
  destroy: SecureContentBackend["destroy"];
  beginStage: SecureContentBackend["beginStage"];
  inspectStage: SecureContentBackend["inspectStage"];
  publish: SecureContentBackend["publish"];
  listUnpublished: SecureContentBackend["listUnpublished"];
  now: ClockPort["now"];
}>;

type OwnerWithDigest = Readonly<{
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
}>;

type ProvisionPreflight = Readonly<{
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
  aad: string;
  purpose: "session";
  idempotencyKey: string;
}>;

type WritePreflight = Readonly<{
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
  aad: string;
  callerPlaintext: Uint8Array;
  idempotencyKey: string;
}>;

type AuthorizePreflight = Readonly<{
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
  ref: ExactRef<"secure-content">;
  purpose: "provider_auth" | "resource_decrypt";
  requestDigest: `sha256:${string}`;
}>;

type DestroyPreflight = Readonly<{
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
  ref: ExactRef<"secure-content">;
  expectedRevision: number;
  idempotencyKey: string;
}>;

type InspectStagePreflight = Readonly<{
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
  ref: ExactRef<"secure-content">;
}>;

type PublishPreflight = Readonly<{
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
  ref: ExactRef<"secure-content">;
  expectedRevision: number;
  idempotencyKey: string;
}>;

type ListUnpublishedPreflight = Readonly<{
  owner: OwnerScope;
  ownerDigest: `sha256:${string}`;
  limit: number;
}>;

type InspectedBackendResult =
  | Readonly<{ status: "ok"; value: unknown }>
  | Readonly<{
      status: "error";
      code: SecureContentBackendErrorCode;
      safeRef?: string;
      causeRef?: string;
    }>;

function failOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function failClock(): never {
  throw createRuntimeHostError("CLOCK_UNSAFE");
}

function failUnavailable(): never {
  throw createRuntimeHostError("SECURE_CONTENT_UNAVAILABLE");
}

function failTransport(): never {
  throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
}

function failResponse(): never {
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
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

function inspectPlainDataObject(input: unknown): readonly ExactDataEntry[] | undefined {
  if (!isPlainObject(input)) {
    return undefined;
  }

  try {
    const ownKeys = Reflect.ownKeys(input);
    const entries: ExactDataEntry[] = [];
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string") {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (
        !descriptor ||
        !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      entries.push(Object.freeze([ownKey, descriptor.value] as const));
    }
    return Object.freeze(entries);
  } catch {
    return undefined;
  }
}

function inspectExactValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  const entries = inspectPlainDataObject(input);
  if (!entries || entries.length !== expectedKeys.length) {
    return undefined;
  }

  const values: unknown[] = [];
  for (const expectedKey of expectedKeys) {
    const entry = entries.find(([key]) => key === expectedKey);
    if (!entry) {
      return undefined;
    }
    values.push(entry[1]);
  }
  return Object.freeze(values);
}

function inspectValue(
  entries: readonly ExactDataEntry[],
  expectedKey: string,
): unknown | undefined {
  const entry = entries.find(([key]) => key === expectedKey);
  return entry?.[1];
}

function hasExactAllowedKeys(
  entries: readonly ExactDataEntry[],
  requiredKeys: readonly string[],
  allowedKeys: readonly string[],
): boolean {
  if (entries.length < requiredKeys.length || entries.length > allowedKeys.length) {
    return false;
  }
  for (const [key] of entries) {
    if (!allowedKeys.includes(key)) {
      return false;
    }
  }
  return requiredKeys.every((requiredKey) => entries.some(([key]) => key === requiredKey));
}

function hasUtf8ByteLength(value: string, minimum: number, maximum: number): boolean {
  const byteLength = new TextEncoder().encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function isWellFormedScalarString(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (index + 1 >= value.length || next < 0xdc00 || next > 0xdfff) {
        return false;
      }
      index += 1;
      continue;
    }
    if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      return false;
    }
    if (codeUnit <= 0x001f || (codeUnit >= 0x007f && codeUnit <= 0x009f)) {
      return false;
    }
  }
  return true;
}

function isValidAad(value: unknown): value is string {
  return typeof value === "string" &&
    isWellFormedScalarString(value) &&
    hasUtf8ByteLength(value, 1, 1_024);
}

function isValidIdentifier(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    IDENTIFIER_PATTERN.test(value);
}

function isValidSafeReference(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    SAFE_REFERENCE_PATTERN.test(value);
}

function isValidDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isValidRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_REVISION;
}

function isValidClockTime(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_SAFE_INTEGER;
}

function isValidPurpose(
  value: unknown,
): value is "provider_auth" | "resource_decrypt" {
  return value === "provider_auth" || value === "resource_decrypt";
}

function isBackendErrorCode(value: unknown): value is SecureContentBackendErrorCode {
  return typeof value === "string" &&
    BACKEND_ERROR_CODES.some((code) => code === value);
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

function isOrdinaryPlaintext(value: unknown): value is Uint8Array {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  try {
    if (
      Object.getPrototypeOf(value) !== Uint8Array.prototype ||
      !ArrayBuffer.isView(value)
    ) {
      return false;
    }
    if (
      Object.prototype.hasOwnProperty.call(value, "byteLength") ||
      Object.prototype.hasOwnProperty.call(value, "length") ||
      Object.prototype.hasOwnProperty.call(value, "buffer")
    ) {
      return false;
    }
    const plaintext = value as Uint8Array;
    const byteLength = plaintext.byteLength;
    if (!Number.isInteger(byteLength) || byteLength < 1 || byteLength > 65_536) {
      return false;
    }
    return isFixedArrayBuffer(plaintext.buffer);
  } catch {
    return false;
  }
}

function copyOwnerWithDigest(input: unknown): OwnerWithDigest {
  const values = inspectExactValues(input, ["appId", "ownerSubjectId"]);
  if (!values || typeof values[0] !== "string" || typeof values[1] !== "string") {
    return failOptions();
  }

  const owner = Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
  let ownerDigest: `sha256:${string}`;
  try {
    ownerDigest = deriveOwnerNamespaceDigest(owner);
  } catch {
    return failOptions();
  }
  if (!isValidDigest(ownerDigest)) {
    return failOptions();
  }

  return Object.freeze({ owner, ownerDigest });
}

function copySecureContentRef(input: unknown): ExactRef<"secure-content"> | undefined {
  const values = inspectExactValues(input, ["kind", "id", "revision"]);
  if (
    !values ||
    values[0] !== "secure-content" ||
    !isValidIdentifier(values[1]) ||
    !isValidRevision(values[2])
  ) {
    return undefined;
  }
  return Object.freeze({ kind: "secure-content" as const, id: values[1], revision: values[2] });
}

function copyClockReading(input: unknown): ClockReading | undefined {
  const values = inspectExactValues(input, [
    "wallTimeMs",
    "monotonicMs",
    "clockFingerprint",
  ]);
  if (
    !values ||
    !isValidClockTime(values[0]) ||
    !isValidClockTime(values[1]) ||
    !isValidSafeReference(values[2])
  ) {
    return undefined;
  }
  return Object.freeze({
    wallTimeMs: values[0],
    monotonicMs: values[1],
    clockFingerprint: values[2],
  });
}

function inspectProvisionPreflight(input: unknown): ProvisionPreflight {
  const values = inspectExactValues(input, ["owner", "aad", "purpose", "idempotencyKey"]);
  if (
    !values ||
    !isValidAad(values[1]) ||
    values[2] !== "session" ||
    !isValidIdentifier(values[3])
  ) {
    return failOptions();
  }
  const owner = copyOwnerWithDigest(values[0]);
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    aad: values[1],
    purpose: "session" as const,
    idempotencyKey: values[3],
  });
}

function inspectWritePreflight(input: unknown): WritePreflight {
  const values = inspectExactValues(input, ["owner", "aad", "secret", "idempotencyKey"]);
  if (!values || !isValidAad(values[1]) || !isValidIdentifier(values[3])) {
    return failOptions();
  }
  const owner = copyOwnerWithDigest(values[0]);
  const secretValues = inspectExactValues(values[2], ["plaintext"]);
  if (!secretValues || !isOrdinaryPlaintext(secretValues[0])) {
    return failOptions();
  }
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    aad: values[1],
    callerPlaintext: secretValues[0],
    idempotencyKey: values[3],
  });
}

function inspectAuthorizePreflight(input: unknown): AuthorizePreflight {
  const values = inspectExactValues(input, ["owner", "ref", "purpose", "requestDigest"]);
  if (!values || !isValidPurpose(values[2]) || !isValidDigest(values[3])) {
    return failOptions();
  }
  const owner = copyOwnerWithDigest(values[0]);
  const ref = copySecureContentRef(values[1]);
  if (!ref) {
    return failOptions();
  }
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    ref,
    purpose: values[2],
    requestDigest: values[3],
  });
}

export function snapshotSecureDestroyInput(input: unknown): DestroyPreflight {
  const values = inspectExactValues(input, [
    "owner",
    "ref",
    "expectedRevision",
    "idempotencyKey",
  ]);
  if (!values || !isValidRevision(values[2]) || !isValidIdentifier(values[3])) {
    return failOptions();
  }
  const owner = copyOwnerWithDigest(values[0]);
  const ref = copySecureContentRef(values[1]);
  if (!ref || values[2] !== ref.revision) {
    return failOptions();
  }
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    ref,
    expectedRevision: values[2],
    idempotencyKey: values[3],
  });
}

function inspectBackendResult(input: unknown): InspectedBackendResult | undefined {
  const entries = inspectPlainDataObject(input);
  if (!entries) {
    return undefined;
  }
  const status = inspectValue(entries, "status");
  if (status === "ok") {
    const values = inspectExactValues(input, ["status", "value"]);
    if (!values || values[0] !== "ok") {
      return undefined;
    }
    return Object.freeze({ status: "ok" as const, value: values[1] });
  }
  if (status !== "error") {
    return undefined;
  }
  if (!hasExactAllowedKeys(entries, ["status", "code"], ["status", "code", "safeRef", "causeRef"])) {
    return undefined;
  }
  const code = inspectValue(entries, "code");
  const safeRef = inspectValue(entries, "safeRef");
  const causeRef = inspectValue(entries, "causeRef");
  if (!isBackendErrorCode(code)) {
    return undefined;
  }
  if (entries.some(([key]) => key === "safeRef") && !isValidSafeReference(safeRef)) {
    return undefined;
  }
  if (entries.some(([key]) => key === "causeRef") && !isValidSafeReference(causeRef)) {
    return undefined;
  }

  if (typeof safeRef === "string" && typeof causeRef === "string") {
    return Object.freeze({ status: "error" as const, code, safeRef, causeRef });
  }
  if (typeof safeRef === "string") {
    return Object.freeze({ status: "error" as const, code, safeRef });
  }
  if (typeof causeRef === "string") {
    return Object.freeze({ status: "error" as const, code, causeRef });
  }
  return Object.freeze({ status: "error" as const, code });
}

function makeTypedBackendError(result: Extract<InspectedBackendResult, { status: "error" }>) {
  if (result.safeRef !== undefined && result.causeRef !== undefined) {
    return createRuntimeHostError(result.code, {
      safeRef: result.safeRef,
      causeRef: result.causeRef,
    });
  }
  if (result.safeRef !== undefined) {
    return createRuntimeHostError(result.code, { safeRef: result.safeRef });
  }
  if (result.causeRef !== undefined) {
    return createRuntimeHostError(result.code, { causeRef: result.causeRef });
  }
  return createRuntimeHostError(result.code);
}

function projectWriteReceipt(input: unknown): Readonly<{
  ref: ExactRef<"secure-content">;
  digest: string;
}> | undefined {
  const values = inspectExactValues(input, ["ref", "digest"]);
  const ref = values ? copySecureContentRef(values[0]) : undefined;
  if (!values || !ref || ref.revision !== 1 || !isValidDigest(values[1])) {
    return undefined;
  }
  return Object.freeze({ ref, digest: values[1] });
}

function projectAuthorizeReceipt(
  input: unknown,
  expectedExpiresAtMs: number,
): Readonly<{ useTokenRef: string; expiresAtMs: number }> | undefined {
  const values = inspectExactValues(input, ["useTokenRef", "expiresAtMs"]);
  if (
    !values ||
    !isValidIdentifier(values[0]) ||
    values[1] !== expectedExpiresAtMs
  ) {
    return undefined;
  }
  return Object.freeze({ useTokenRef: values[0], expiresAtMs: values[1] });
}

function projectDestroyReceipt(
  input: unknown,
  expectedRef: ExactRef<"secure-content">,
  expectedRevision: number,
  expectedIdempotencyKey: string,
): SecureContentDestroyReceipt | undefined {
  const values = inspectExactValues(input, ["ref", "keyDestroyed", "cleanup", "idempotencyKey"]);
  const ref = values ? copySecureContentRef(values[0]) : undefined;
  if (
    !values ||
    !ref ||
    ref.id !== expectedRef.id ||
    ref.revision !== expectedRevision + 1 ||
    ref.revision > MAX_REVISION ||
    values[1] !== true ||
    (values[2] !== "pending" && values[2] !== "complete") ||
    values[3] !== expectedIdempotencyKey
  ) {
    return undefined;
  }
  return Object.freeze({
    ref,
    keyDestroyed: true,
    cleanup: values[2],
    idempotencyKey: values[3],
  });
}

function zeroizeTransport(transportPlaintext: Uint8Array, expectedLength: number): boolean {
  try {
    if (
      transportPlaintext.byteLength !== expectedLength ||
      transportPlaintext.length !== expectedLength
    ) {
      return false;
    }
    Uint8Array.prototype.fill.call(transportPlaintext, 0);
    if (
      transportPlaintext.byteLength !== expectedLength ||
      transportPlaintext.length !== expectedLength
    ) {
      return false;
    }
    for (let index = 0; index < expectedLength; index += 1) {
      if (transportPlaintext[index] !== 0) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function captureBackend(input: unknown): Omit<CapturedDependencies, "now"> | undefined {
  const values = inspectExactValues(input, [
    "provisionKeyScope",
    "write",
    "authorizeUse",
    "destroy",
    "beginStage",
    "inspectStage",
    "publish",
    "listUnpublished",
  ]);
  if (
    !values ||
    typeof values[0] !== "function" ||
    typeof values[1] !== "function" ||
    typeof values[2] !== "function" ||
    typeof values[3] !== "function" ||
    typeof values[4] !== "function" ||
    typeof values[5] !== "function" ||
    typeof values[6] !== "function" ||
    typeof values[7] !== "function"
  ) {
    return undefined;
  }

  try {
    const bind = Function.prototype.bind;
    return Object.freeze({
      provisionKeyScope: bind.call(values[0], input) as SecureContentBackend["provisionKeyScope"],
      write: bind.call(values[1], input) as SecureContentBackend["write"],
      authorizeUse: bind.call(values[2], input) as SecureContentBackend["authorizeUse"],
      destroy: bind.call(values[3], input) as SecureContentBackend["destroy"],
      beginStage: bind.call(values[4], input) as SecureContentBackend["beginStage"],
      inspectStage: bind.call(values[5], input) as SecureContentBackend["inspectStage"],
      publish: bind.call(values[6], input) as SecureContentBackend["publish"],
      listUnpublished: bind.call(values[7], input) as SecureContentBackend["listUnpublished"],
    });
  } catch {
    return undefined;
  }
}

function captureClockNow(input: unknown): ClockPort["now"] | undefined {
  const values = inspectExactValues(input, ["now"]);
  if (!values || typeof values[0] !== "function") {
    return undefined;
  }
  try {
    return Function.prototype.bind.call(values[0], input) as ClockPort["now"];
  } catch {
    return undefined;
  }
}

async function provisionSecureContentKeyScope(
  input: unknown,
  backendProvisionKeyScope: SecureContentBackend["provisionKeyScope"],
): Promise<Readonly<{ ref: ExactRef<"secure-content">; digest: string }>> {
  const preflight = inspectProvisionPreflight(input);
  const command = Object.freeze({
    owner: preflight.owner,
    ownerDigest: preflight.ownerDigest,
    aad: preflight.aad,
    purpose: preflight.purpose,
    idempotencyKey: preflight.idempotencyKey,
  });

  let backendResult: unknown;
  try {
    backendResult = await backendProvisionKeyScope(command);
  } catch {
    return failTransport();
  }
  const inspected = inspectBackendResult(backendResult);
  if (!inspected) {
    return failResponse();
  }
  if (inspected.status === "error") {
    throw makeTypedBackendError(inspected);
  }
  const receipt = projectWriteReceipt(inspected.value);
  if (!receipt) {
    return failResponse();
  }
  return receipt;
}

async function writeSecureContent(
  input: unknown,
  backendWrite: SecureContentBackend["write"],
): Promise<Readonly<{ ref: ExactRef<"secure-content">; digest: string }>> {
  const preflight = inspectWritePreflight(input);
  const transportPlaintext = new Uint8Array(preflight.callerPlaintext);
  const transportLength = transportPlaintext.byteLength;
  const command = Object.freeze({
    owner: preflight.owner,
    ownerDigest: preflight.ownerDigest,
    aad: preflight.aad,
    transportPlaintext,
    idempotencyKey: preflight.idempotencyKey,
  });

  let failure: ReturnType<typeof createRuntimeHostError> | undefined;
  let receipt: Readonly<{ ref: ExactRef<"secure-content">; digest: string }> | undefined;
  try {
    let backendResult: unknown;
    try {
      backendResult = await backendWrite(command);
    } catch {
      failure = createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
    }

    if (!failure) {
      const inspected = inspectBackendResult(backendResult);
      if (!inspected) {
        failure = createRuntimeHostError("HOST_RESPONSE_INVALID");
      } else if (inspected.status === "error") {
        failure = makeTypedBackendError(inspected);
      } else {
        receipt = projectWriteReceipt(inspected.value);
        if (!receipt) {
          failure = createRuntimeHostError("HOST_RESPONSE_INVALID");
        }
      }
    }
  } finally {
    if (!zeroizeTransport(transportPlaintext, transportLength)) {
      failure = createRuntimeHostError("HOST_RESPONSE_INVALID");
      receipt = undefined;
    }
  }

  if (failure) {
    throw failure;
  }
  if (!receipt) {
    return failResponse();
  }
  return receipt;
}

async function authorizeSecureContent(
  input: unknown,
  backendAuthorizeUse: SecureContentBackend["authorizeUse"],
  now: ClockPort["now"],
): Promise<Readonly<{ useTokenRef: string; expiresAtMs: number }>> {
  const preflight = inspectAuthorizePreflight(input);
  let rawClockReading: unknown;
  try {
    rawClockReading = now();
  } catch {
    return failClock();
  }
  const issuedAt = copyClockReading(rawClockReading);
  if (!issuedAt) {
    return failClock();
  }
  if (
    issuedAt.wallTimeMs > MAX_SAFE_INTEGER - TOKEN_TTL_MS ||
    issuedAt.monotonicMs > MAX_SAFE_INTEGER - TOKEN_TTL_MS
  ) {
    return failUnavailable();
  }
  const expiresAtMs = issuedAt.wallTimeMs + TOKEN_TTL_MS;
  const expiresAtMonotonicMs = issuedAt.monotonicMs + TOKEN_TTL_MS;
  const command = Object.freeze({
    owner: preflight.owner,
    ownerDigest: preflight.ownerDigest,
    ref: preflight.ref,
    purpose: preflight.purpose,
    requestDigest: preflight.requestDigest,
    issuedAt,
    ttlMs: TOKEN_TTL_MS,
    expiresAtMs,
    expiresAtMonotonicMs,
    singleUse: true as const,
  });

  let backendResult: unknown;
  try {
    backendResult = await backendAuthorizeUse(command);
  } catch {
    return failTransport();
  }
  const inspected = inspectBackendResult(backendResult);
  if (!inspected) {
    return failResponse();
  }
  if (inspected.status === "error") {
    throw makeTypedBackendError(inspected);
  }
  const receipt = projectAuthorizeReceipt(inspected.value, expiresAtMs);
  if (!receipt) {
    return failResponse();
  }
  return receipt;
}

async function destroySecureContent(
  input: unknown,
  backendDestroy: SecureContentBackend["destroy"],
): Promise<SecureContentDestroyReceipt> {
  const preflight = snapshotSecureDestroyInput(input);
  const command = Object.freeze({
    owner: preflight.owner,
    ownerDigest: preflight.ownerDigest,
    ref: preflight.ref,
    expectedRevision: preflight.expectedRevision,
    idempotencyKey: preflight.idempotencyKey,
  });

  let backendResult: unknown;
  try {
    backendResult = await backendDestroy(command);
  } catch {
    return failTransport();
  }
  const inspected = inspectBackendResult(backendResult);
  if (!inspected) {
    return failResponse();
  }
  if (inspected.status === "error") {
    throw makeTypedBackendError(inspected);
  }
  const receipt = projectDestroyReceipt(
    inspected.value,
    preflight.ref,
    preflight.expectedRevision,
    preflight.idempotencyKey,
  );
  if (!receipt) {
    return failResponse();
  }
  return receipt;
}

function inspectInspectStagePreflight(input: unknown): InspectStagePreflight {
  const values = inspectExactValues(input, ["owner", "ref"]);
  if (!values) {
    return failOptions();
  }
  const owner = copyOwnerWithDigest(values[0]);
  const ref = copySecureContentRef(values[1]);
  if (!ref) {
    return failOptions();
  }
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    ref,
  });
}

function inspectPublishPreflight(input: unknown): PublishPreflight {
  const values = inspectExactValues(input, [
    "owner",
    "ref",
    "expectedRevision",
    "idempotencyKey",
  ]);
  if (!values || !isValidRevision(values[2]) || !isValidIdentifier(values[3])) {
    return failOptions();
  }
  const owner = copyOwnerWithDigest(values[0]);
  const ref = copySecureContentRef(values[1]);
  if (!ref || values[2] !== ref.revision) {
    return failOptions();
  }
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    ref,
    expectedRevision: values[2],
    idempotencyKey: values[3],
  });
}

function inspectListUnpublishedPreflight(input: unknown): ListUnpublishedPreflight {
  const values = inspectExactValues(input, ["owner", "limit"]);
  if (
    !values
    || typeof values[1] !== "number"
    || !Number.isInteger(values[1])
    || values[1] < 1
    || values[1] > 200
  ) {
    return failOptions();
  }
  const owner = copyOwnerWithDigest(values[0]);
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.ownerDigest,
    limit: values[1],
  });
}

function projectStageInspection(input: unknown): SecureContentStageInspection | undefined {
  const values = inspectExactValues(input, ["schemaVersion", "state", "ref"]);
  const ref = values ? copySecureContentRef(values[2]) : undefined;
  if (
    !values
    || values[0] !== 1
    || (
      values[1] !== "unpublished"
      && values[1] !== "active"
      && values[1] !== "destroyed"
      && values[1] !== "unknown"
    )
    || !ref
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    state: values[1],
    ref,
  });
}

function projectUnpublishedList(input: unknown): SecureContentUnpublishedList | undefined {
  const values = inspectExactValues(input, ["schemaVersion", "refs"]);
  if (!values || values[0] !== 1 || !Array.isArray(values[1])) {
    return undefined;
  }
  const refs: ExactRef<"secure-content">[] = [];
  for (const item of values[1]) {
    const ref = copySecureContentRef(item);
    if (!ref) {
      return undefined;
    }
    refs.push(ref);
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    refs: Object.freeze(refs),
  });
}

async function beginStageSecureContent(
  input: unknown,
  backendBeginStage: SecureContentBackend["beginStage"],
): Promise<Readonly<{ ref: ExactRef<"secure-content">; digest: string }>> {
  const preflight = inspectWritePreflight(input);
  const transportPlaintext = new Uint8Array(preflight.callerPlaintext);
  const transportLength = transportPlaintext.byteLength;
  const command = Object.freeze({
    owner: preflight.owner,
    ownerDigest: preflight.ownerDigest,
    aad: preflight.aad,
    transportPlaintext,
    idempotencyKey: preflight.idempotencyKey,
  });

  let failure: ReturnType<typeof createRuntimeHostError> | undefined;
  let receipt: Readonly<{ ref: ExactRef<"secure-content">; digest: string }> | undefined;
  try {
    let backendResult: unknown;
    try {
      backendResult = await backendBeginStage(command);
    } catch {
      failure = createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
    }

    if (!failure) {
      const inspected = inspectBackendResult(backendResult);
      if (!inspected) {
        failure = createRuntimeHostError("HOST_RESPONSE_INVALID");
      } else if (inspected.status === "error") {
        failure = makeTypedBackendError(inspected);
      } else {
        receipt = projectWriteReceipt(inspected.value);
        if (!receipt) {
          failure = createRuntimeHostError("HOST_RESPONSE_INVALID");
        }
      }
    }
  } finally {
    if (!zeroizeTransport(transportPlaintext, transportLength)) {
      failure = createRuntimeHostError("HOST_RESPONSE_INVALID");
      receipt = undefined;
    }
  }

  if (failure) {
    throw failure;
  }
  if (!receipt) {
    return failResponse();
  }
  return receipt;
}

async function inspectStageSecureContent(
  input: unknown,
  backendInspectStage: SecureContentBackend["inspectStage"],
): Promise<SecureContentStageInspection> {
  const preflight = inspectInspectStagePreflight(input);
  const command = Object.freeze({
    owner: preflight.owner,
    ownerDigest: preflight.ownerDigest,
    ref: preflight.ref,
  });
  let backendResult: unknown;
  try {
    backendResult = await backendInspectStage(command);
  } catch {
    return failTransport();
  }
  const inspected = inspectBackendResult(backendResult);
  if (!inspected) {
    return failResponse();
  }
  if (inspected.status === "error") {
    throw makeTypedBackendError(inspected);
  }
  const receipt = projectStageInspection(inspected.value);
  if (!receipt) {
    return failResponse();
  }
  return receipt;
}

async function publishSecureContent(
  input: unknown,
  backendPublish: SecureContentBackend["publish"],
): Promise<Readonly<{ ref: ExactRef<"secure-content">; digest: string }>> {
  const preflight = inspectPublishPreflight(input);
  const command = Object.freeze({
    owner: preflight.owner,
    ownerDigest: preflight.ownerDigest,
    ref: preflight.ref,
    expectedRevision: preflight.expectedRevision,
    idempotencyKey: preflight.idempotencyKey,
  });
  let backendResult: unknown;
  try {
    backendResult = await backendPublish(command);
  } catch {
    return failTransport();
  }
  const inspected = inspectBackendResult(backendResult);
  if (!inspected) {
    return failResponse();
  }
  if (inspected.status === "error") {
    throw makeTypedBackendError(inspected);
  }
  const receipt = projectWriteReceipt(inspected.value);
  if (!receipt || receipt.ref.id !== preflight.ref.id || receipt.ref.revision !== preflight.ref.revision) {
    return failResponse();
  }
  return receipt;
}

async function listUnpublishedSecureContent(
  input: unknown,
  backendListUnpublished: SecureContentBackend["listUnpublished"],
): Promise<SecureContentUnpublishedList> {
  const preflight = inspectListUnpublishedPreflight(input);
  const command = Object.freeze({
    owner: preflight.owner,
    ownerDigest: preflight.ownerDigest,
    limit: preflight.limit,
  });
  let backendResult: unknown;
  try {
    backendResult = await backendListUnpublished(command);
  } catch {
    return failTransport();
  }
  const inspected = inspectBackendResult(backendResult);
  if (!inspected) {
    return failResponse();
  }
  if (inspected.status === "error") {
    throw makeTypedBackendError(inspected);
  }
  const receipt = projectUnpublishedList(inspected.value);
  if (!receipt || receipt.refs.length > preflight.limit) {
    return failResponse();
  }
  return receipt;
}

export function createSecureContentBoundary(input: Readonly<{
  backend: SecureContentBackend;
  clock: ClockPort;
}>): SecureContentHostPort {
  const values = inspectExactValues(input, ["backend", "clock"]);
  if (!values) {
    return failOptions();
  }
  const backend = captureBackend(values[0]);
  const now = captureClockNow(values[1]);
  if (!backend || !now) {
    return failOptions();
  }
  const dependencies: CapturedDependencies = Object.freeze({ ...backend, now });
  const port: SecureContentHostPort = {
    provisionKeyScope(input) {
      return provisionSecureContentKeyScope(input, dependencies.provisionKeyScope);
    },
    write(input) {
      return writeSecureContent(input, dependencies.write);
    },
    authorizeUse(input) {
      return authorizeSecureContent(input, dependencies.authorizeUse, dependencies.now);
    },
    destroy(input) {
      return destroySecureContent(input, dependencies.destroy);
    },
    beginStage(input) {
      return beginStageSecureContent(input, dependencies.beginStage);
    },
    inspectStage(input) {
      return inspectStageSecureContent(input, dependencies.inspectStage);
    },
    publish(input) {
      return publishSecureContent(input, dependencies.publish);
    },
    listUnpublished(input) {
      return listUnpublishedSecureContent(input, dependencies.listUnpublished);
    },
  };
  return Object.freeze(port);
}
