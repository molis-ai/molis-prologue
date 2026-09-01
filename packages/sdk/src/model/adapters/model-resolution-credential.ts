import type { ExactRef } from "../../kernel/identity.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import type { CredentialAdminService } from "../core/application/credential-admin.js";
import { createModelResolutionError } from "../core/domain/resolution.js";
import type {
  ModelResolutionCredentialPort,
  ModelResolutionCredentialSnapshot,
} from "../core/ports/model-resolution.js";

const PROVIDER_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const CREDENTIAL_ERROR_POLICY = Object.freeze({
  CREDENTIAL_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CREDENTIAL_NOT_FOUND: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  CREDENTIAL_UNAVAILABLE: Object.freeze({ retry: "same_operation", recovery: "reconcile" }),
  CREDENTIAL_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  REAUTH_REQUIRED: Object.freeze({ retry: "after_reauth", recovery: "reauthenticate" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }),
} as const);

type CredentialCode = keyof typeof CREDENTIAL_ERROR_POLICY;

function reconcile(): never {
  throw createModelResolutionError("RECONCILIATION_REQUIRED");
}

function inputInvalid(): never {
  throw createModelResolutionError("MODEL_INPUT_INVALID");
}

function factoryData(input: unknown, expected: readonly string[]): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return inputInvalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return inputInvalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) {
      return inputInvalid();
    }
    const output: Record<string, unknown> = {};
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.value === undefined || descriptor.enumerable !== true) {
        return inputInvalid();
      }
      output[key] = descriptor.value;
    }
    return Object.freeze(output);
  } catch {
    return inputInvalid();
  }
}

function ownFrozenData(input: unknown, expected: readonly string[]): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return reconcile();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || !Object.isFrozen(input)) return reconcile();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) {
      return reconcile();
    }
    const output: Record<string, unknown> = {};
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor || !("value" in descriptor) || descriptor.value === undefined ||
        descriptor.enumerable !== true || descriptor.configurable !== false || descriptor.writable !== false
      ) return reconcile();
      output[key] = descriptor.value;
    }
    return Object.freeze(output);
  } catch {
    return reconcile();
  }
}

function exactCredentialRef(input: unknown): ExactRef<"credential"> {
  ownFrozenData(input, ["kind", "id", "revision"]);
  const decoded = decodeExactRefV1(input, "credential");
  if (decoded.status !== "ok") return reconcile();
  return decoded.value;
}

function inputCredentialRef(input: unknown): ExactRef<"credential"> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return inputInvalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || !Object.isFrozen(input)) return inputInvalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== 3 || keys.some((key) =>
      typeof key !== "string" || !["kind", "id", "revision"].includes(key))) return inputInvalid();
    for (const key of ["kind", "id", "revision"]) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor || !("value" in descriptor) || descriptor.value === undefined ||
        descriptor.enumerable !== true || descriptor.configurable !== false || descriptor.writable !== false
      ) return inputInvalid();
    }
  } catch {
    return inputInvalid();
  }
  const decoded = decodeExactRefV1(input, "credential");
  if (decoded.status !== "ok") return inputInvalid();
  return Object.freeze({ kind: "credential" as const, id: decoded.value.id, revision: decoded.value.revision });
}

function sameRef(left: ExactRef<"credential">, right: ExactRef<"credential">): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function safeTime(input: unknown): number {
  if (typeof input !== "number" || !Number.isSafeInteger(input) || input < 0 || Object.is(input, -0)) {
    return reconcile();
  }
  return input;
}

function safeProvider(input: unknown): string {
  if (
    typeof input !== "string" || !PROVIDER_PATTERN.test(input) ||
    new TextEncoder().encode(input).byteLength < 1 || new TextEncoder().encode(input).byteLength > 128
  ) return reconcile();
  return input;
}

function safeLabel(input: unknown): void {
  if (typeof input !== "string" || new TextEncoder().encode(input).byteLength < 1 ||
    new TextEncoder().encode(input).byteLength > 256) return reconcile();
}

function projectSnapshot(
  input: unknown,
  requestedRef: ExactRef<"credential">,
): ModelResolutionCredentialSnapshot {
  let state: unknown;
  try {
    const descriptor = typeof input === "object" && input !== null
      ? Object.getOwnPropertyDescriptor(input, "state")
      : undefined;
    if (!descriptor || !("value" in descriptor)) return reconcile();
    state = descriptor.value;
  } catch {
    return reconcile();
  }
  if (state === "deleted") {
    const values = ownFrozenData(input, ["ref", "state"]);
    const ref = exactCredentialRef(values.ref);
    if (!sameRef(ref, requestedRef)) return reconcile();
    return Object.freeze({ ref, state: "deleted" as const });
  }
  const values = ownFrozenData(
    input,
    ["ref", "providerId", "label", "state", "createdAtMs", "updatedAtMs"],
  );
  if (values.state !== "ready" && values.state !== "reauth_required" && values.state !== "unavailable") {
    return reconcile();
  }
  const ref = exactCredentialRef(values.ref);
  if (!sameRef(ref, requestedRef)) return reconcile();
  const providerId = safeProvider(values.providerId);
  safeLabel(values.label);
  const createdAtMs = safeTime(values.createdAtMs);
  const updatedAtMs = safeTime(values.updatedAtMs);
  if (updatedAtMs < createdAtMs) return reconcile();
  if (values.state === "ready") return Object.freeze({ ref, state: "ready" as const, providerId });
  return Object.freeze({ ref, state: values.state });
}

function errorDescriptor(
  input: object,
  key: string,
  expected: unknown,
  enumerable: boolean,
): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  return !!descriptor && "value" in descriptor && descriptor.value === expected &&
    descriptor.enumerable === enumerable && descriptor.configurable === false && descriptor.writable === false;
}

function isIgnorableJscEngineErrorKey(input: object, key: PropertyKey): boolean {
  if (key !== "line" && key !== "column" && key !== "sourceURL") return false;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return Boolean(descriptor && "value" in descriptor && descriptor.enumerable === false);
  } catch {
    return false;
  }
}

function decodeCredentialError(error: unknown): CredentialCode | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) return undefined;
    const expected = ["name", "message", "stack", "code", "retry", "recovery"];
    const keys = Reflect.ownKeys(error).filter((key) => !isIgnorableJscEngineErrorKey(error, key));
    if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) {
      return undefined;
    }
    const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
    if (typeof code !== "string" || !Object.hasOwn(CREDENTIAL_ERROR_POLICY, code)) return undefined;
    const policy = CREDENTIAL_ERROR_POLICY[code as CredentialCode];
    return errorDescriptor(error, "name", "ModelDomainError", true) &&
      errorDescriptor(error, "message", code, false) && errorDescriptor(error, "stack", undefined, false) &&
      errorDescriptor(error, "code", code, true) && errorDescriptor(error, "retry", policy.retry, true) &&
      errorDescriptor(error, "recovery", policy.recovery, true)
      ? code as CredentialCode
      : undefined;
  } catch {
    return undefined;
  }
}

function mapCredentialError(error: unknown): never {
  switch (decodeCredentialError(error)) {
    case "CREDENTIAL_NOT_FOUND":
      throw createModelResolutionError("CREDENTIAL_NOT_FOUND");
    case "REAUTH_REQUIRED":
      throw createModelResolutionError("REAUTH_REQUIRED");
    case "CREDENTIAL_UNAVAILABLE":
      throw createModelResolutionError("CREDENTIAL_UNAVAILABLE");
    case "CREDENTIAL_INVALID":
      throw createModelResolutionError("MODEL_INPUT_INVALID");
    case "IDEMPOTENCY_CONFLICT":
      throw createModelResolutionError("IDEMPOTENCY_CONFLICT");
    default:
      return reconcile();
  }
}

export function createModelResolutionCredentialAdapter(input: Readonly<{
  credentials: Pick<CredentialAdminService, "inspect">;
}>): ModelResolutionCredentialPort {
  const values = factoryData(input, ["credentials"]);
  const credentials = values.credentials;
  if (typeof credentials !== "object" || credentials === null) return inputInvalid();
  let inspect: CredentialAdminService["inspect"];
  try {
    const descriptor = Object.getOwnPropertyDescriptor(credentials, "inspect");
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "function") return inputInvalid();
    inspect = descriptor.value as CredentialAdminService["inspect"];
  } catch {
    return inputInvalid();
  }
  const inspectResolution: ModelResolutionCredentialPort["inspect"] = async (requestedRef) => {
    const copiedRef = inputCredentialRef(requestedRef);
    let raw: unknown;
    try {
      raw = await Reflect.apply(inspect, credentials, [copiedRef]);
    } catch (error) {
      return mapCredentialError(error);
    }
    return projectSnapshot(raw, copiedRef);
  };
  return Object.freeze({ inspect: inspectResolution });
}
