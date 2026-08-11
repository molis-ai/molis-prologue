import { sha256Digest } from "./sha256.js";

export type ExactRef<K extends string> = Readonly<{
  readonly kind: K;
  readonly id: string;
  readonly revision: number;
}>;

export type OwnerScope = Readonly<{
  readonly appId: string;
  readonly ownerSubjectId: string;
}>;

export interface AppIdentity {
  readonly appId: string;
  readonly appVersion: string;
  readonly dataCompatibilityVersion: number;
}

export interface RuntimeIdentity {
  readonly app: AppIdentity;
  readonly ownerSubjectId: string;
  readonly runtimeInstanceId: string;
  readonly namespaceDigest: `sha256:${string}`;
}

/**
 * Internal-only handshake handoff. It is exported from this source module so
 * the handshake validator can share the exact structural type, but it is not
 * re-exported from any SDK package entrypoint.
 */
export interface VerifiedHostIdentity {
  readonly ownerSubjectId: string;
  readonly runtimeInstanceId: string;
  readonly hostInstanceId: string;
  readonly proofRef: string;
}

type RuntimeIdentityErrorCode = "RUNTIME_OPTIONS_INVALID" | "RUNTIME_IDENTITY_REJECTED";
type RuntimeIdentityRecovery = "fix_input" | "reopen_runtime";

const APP_ID_PATTERN = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const APP_VERSION_PATTERN = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const HOST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const APP_KEYS = ["appId", "appVersion", "dataCompatibilityVersion"] as const;
const VERIFIED_HOST_KEYS = ["ownerSubjectId", "runtimeInstanceId", "hostInstanceId", "proofRef"] as const;
const FINALIZE_KEYS = ["app", "verifiedHostIdentity"] as const;
const OWNER_SCOPE_KEYS = ["appId", "ownerSubjectId"] as const;

class RuntimeIdentityError extends Error {
  readonly code: RuntimeIdentityErrorCode;
  readonly retry = "never" as const;
  readonly recovery: RuntimeIdentityRecovery;

  constructor(code: RuntimeIdentityErrorCode, recovery: RuntimeIdentityRecovery) {
    super(code);
    this.code = code;
    this.recovery = recovery;
    Object.defineProperty(this, "stack", {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    });
    Object.freeze(this);
  }
}

function rejectOptions(): never {
  throw new RuntimeIdentityError("RUNTIME_OPTIONS_INVALID", "fix_input");
}

function rejectIdentity(): never {
  throw new RuntimeIdentityError("RUNTIME_IDENTITY_REJECTED", "reopen_runtime");
}

function readExactDataValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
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
      if (typeof ownKey !== "string" || !expectedKeys.includes(ownKey)) {
        return undefined;
      }
    }

    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function hasUtf8ByteLength(value: string, minimum: number, maximum: number): boolean {
  const length = new TextEncoder().encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isValidAppId(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 128) &&
    APP_ID_PATTERN.test(value);
}

function isValidAppVersion(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 64) &&
    APP_VERSION_PATTERN.test(value);
}

function isValidDataCompatibilityVersion(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

function isValidVerifiedHostField(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    HOST_ID_PATTERN.test(value);
}

function freezeAppIdentity(
  appId: string,
  appVersion: string,
  dataCompatibilityVersion: number,
): Readonly<AppIdentity> {
  return Object.freeze({ appId, appVersion, dataCompatibilityVersion });
}

function validateVerifiedHostIdentity(input: unknown): Readonly<VerifiedHostIdentity> {
  const values = readExactDataValues(input, VERIFIED_HOST_KEYS);
  if (!values) {
    return rejectIdentity();
  }

  const ownerSubjectId = values[0];
  const runtimeInstanceId = values[1];
  const hostInstanceId = values[2];
  const proofRef = values[3];
  if (
    !isValidVerifiedHostField(ownerSubjectId) ||
    !isValidVerifiedHostField(runtimeInstanceId) ||
    !isValidVerifiedHostField(hostInstanceId) ||
    !isValidVerifiedHostField(proofRef)
  ) {
    return rejectIdentity();
  }

  return Object.freeze({ ownerSubjectId, runtimeInstanceId, hostInstanceId, proofRef });
}

/**
 * Validates public App metadata without acquiring Host authority.
 */
export function validateAppIdentity(input: unknown): Readonly<AppIdentity> {
  const values = readExactDataValues(input, APP_KEYS);
  if (!values) {
    return rejectOptions();
  }

  const appId = values[0];
  const appVersion = values[1];
  const dataCompatibilityVersion = values[2];
  if (
    !isValidAppId(appId) ||
    !isValidAppVersion(appVersion) ||
    !isValidDataCompatibilityVersion(dataCompatibilityVersion)
  ) {
    return rejectOptions();
  }

  return freezeAppIdentity(appId, appVersion, dataCompatibilityVersion);
}

/**
 * Derives the stable owner namespace using CTR-ITEM-02-001's fixed preimage.
 */
export function deriveOwnerNamespaceDigest(input: Readonly<{
  appId: string;
  ownerSubjectId: string;
}>): `sha256:${string}` {
  const values = readExactDataValues(input, OWNER_SCOPE_KEYS);
  if (!values) {
    return rejectIdentity();
  }

  const appId = values[0];
  const ownerSubjectId = values[1];
  if (!isValidAppId(appId)) {
    return rejectOptions();
  }
  if (!isValidVerifiedHostField(ownerSubjectId)) {
    return rejectIdentity();
  }

  const canonicalJson = `{"appId":${JSON.stringify(appId)},"ownerSubjectId":${JSON.stringify(ownerSubjectId)}}`;
  return sha256Digest(new TextEncoder().encode(`prologue-owner-namespace-v1\0${canonicalJson}`));
}

/**
 * Combines already-verified Host identity with copied App metadata. This seam
 * intentionally validates shape only; authentication remains the handshake owner's job.
 */
export function finalizeRuntimeIdentity(input: Readonly<{
  app: AppIdentity;
  verifiedHostIdentity: VerifiedHostIdentity;
}>): Readonly<RuntimeIdentity> {
  const values = readExactDataValues(input, FINALIZE_KEYS);
  if (!values) {
    return rejectIdentity();
  }

  const validatedApp = validateAppIdentity(values[0]);
  const verifiedHostIdentity = validateVerifiedHostIdentity(values[1]);
  const app = freezeAppIdentity(
    validatedApp.appId,
    validatedApp.appVersion,
    validatedApp.dataCompatibilityVersion,
  );
  const namespaceDigest = deriveOwnerNamespaceDigest({
    appId: app.appId,
    ownerSubjectId: verifiedHostIdentity.ownerSubjectId,
  });

  return Object.freeze({
    app,
    ownerSubjectId: verifiedHostIdentity.ownerSubjectId,
    runtimeInstanceId: verifiedHostIdentity.runtimeInstanceId,
    namespaceDigest,
  });
}
