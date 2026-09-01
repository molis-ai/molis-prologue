import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { CredentialHostPort } from "../ports/credential-host.js";
import type {
  CredentialAdminDeleteReceipt,
  CredentialAdminPortError,
  CredentialAdminRegistration,
  CredentialAdminSnapshot,
} from "../ports/credential-admin.js";
import {
  canAuthorizePhase,
  createCredentialDomainError,
  createCredentialRotationMarker,
  createProvisioningDefinition,
  credentialResourceId,
  deriveCredentialStepKey,
  isCredentialDomainError,
  parseCredentialDefinition,
  parseCredentialRotationMarker,
  projectDeletedSnapshot,
  projectPublicState,
  projectReadyMutationReceipt,
  validateExactCredentialRef,
  validateIdempotencyKey,
  validateLabel,
  validateProviderId,
  validateCredentialId,
  validateRequestDigest,
  type CredentialMutationReceipt,
  type CredentialLiveSnapshot,
  type ModelDomainError,
  type CredentialSnapshot,
  type CredentialUseReceipt,
} from "../domain/credential.js";

export type {
  CredentialMutationReceipt,
  CredentialSnapshot,
  CredentialUseReceipt,
} from "../domain/credential.js";

type CredentialSecretIngress = Parameters<CredentialHostPort["writeSecret"]>[0]["secret"];

export interface CredentialCreateInput {
  readonly providerId: string;
  readonly credentialId: string;
  readonly label: string;
  readonly secret: CredentialSecretIngress;
  readonly idempotencyKey: string;
}

export interface CredentialReplaceInput {
  readonly ref: ExactRef<"credential">;
  readonly expectedRevision: number;
  readonly secret: CredentialSecretIngress;
  readonly idempotencyKey: string;
}

export interface CredentialDeleteInput {
  readonly ref: ExactRef<"credential">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

const SECRET_MIN = 1;
const SECRET_MAX = 65_536;

function isPlainSecretInput(input: unknown): input is Record<string, unknown> {
  if (typeof input !== "object" || input === null) return false;
  try {
    return !Array.isArray(input) && Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

export function validateSecretIngress(input: unknown): CredentialSecretIngress {
  if (!isPlainSecretInput(input)) throw createCredentialDomainError("CREDENTIAL_INVALID");
  let keys: readonly PropertyKey[];
  let descriptor: PropertyDescriptor | undefined;
  try {
    keys = Reflect.ownKeys(input);
    descriptor = Object.getOwnPropertyDescriptor(input, "plaintext");
  } catch {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  if (keys.length !== 1 || keys[0] !== "plaintext") {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  if (
    descriptor === undefined ||
    !("value" in descriptor) ||
    descriptor.enumerable !== true ||
    descriptor.get !== undefined ||
    descriptor.set !== undefined
  ) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  const plaintext = descriptor.value;
  try {
    if (!(plaintext instanceof Uint8Array) || plaintext.constructor !== Uint8Array) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    if (plaintext.buffer.byteLength !== plaintext.byteLength || plaintext.byteOffset !== 0) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    if (typeof SharedArrayBuffer !== "undefined" && plaintext.buffer instanceof SharedArrayBuffer) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const buffer = plaintext.buffer as ArrayBuffer & {
      readonly resizable?: boolean;
      readonly maxByteLength?: number;
    };
    if (buffer.resizable === true) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    if (plaintext.byteLength < SECRET_MIN || plaintext.byteLength > SECRET_MAX) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
  } catch {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  return Object.freeze({ plaintext });
}

/** Copy caller secret into a detached working buffer. Caller buffer is never modified. */
export function copySecretIngress(secret: CredentialSecretIngress): Uint8Array {
  const validated = validateSecretIngress(secret);
  return new Uint8Array(validated.plaintext);
}

/** Zeroize a working secret copy. */
export function zeroizeSecret(buffer: Uint8Array): void {
  buffer.fill(0);
}

const credentialAdminPortErrorProvenance = new WeakSet<object>();

export function createCredentialAdminPortError(
  code: CredentialAdminPortError["code"],
): CredentialAdminPortError {
  const error = new Error(code) as CredentialAdminPortError;
  Object.defineProperty(error, "name", {
    configurable: false,
    enumerable: false,
    value: "CredentialAdminPortError",
    writable: false,
  });
  Object.defineProperty(error, "code", {
    configurable: false,
    enumerable: true,
    value: code,
    writable: false,
  });
  Object.defineProperty(error, "stack", {
    configurable: false,
    enumerable: false,
    value: undefined,
    writable: false,
  });
  const frozen = Object.freeze(error);
  credentialAdminPortErrorProvenance.add(frozen);
  return frozen;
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

function isCredentialAdminPortError(error: unknown): error is CredentialAdminPortError {
  if (typeof error !== "object" || error === null) return false;
  try {
    if (!credentialAdminPortErrorProvenance.has(error) ||
      Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) return false;
    const keys = Reflect.ownKeys(error).filter((key) => !isIgnorableJscEngineErrorKey(error, key));
    const expectedKeys = ["stack", "message", "name", "code"] as const;
    if (keys.length !== expectedKeys.length ||
      keys.some((key) => key !== "stack" && key !== "message" && key !== "name" && key !== "code")) {
      return false;
    }
    const stack = Object.getOwnPropertyDescriptor(error, "stack");
    const message = Object.getOwnPropertyDescriptor(error, "message");
    const name = Object.getOwnPropertyDescriptor(error, "name");
    const code = Object.getOwnPropertyDescriptor(error, "code");
    if (!stack || !("value" in stack) || stack.value !== undefined || stack.enumerable !== false ||
      stack.configurable !== false || stack.writable !== false ||
      !message || !("value" in message) || message.enumerable !== false ||
      message.configurable !== false || message.writable !== false ||
      !name || !("value" in name) || name.value !== "CredentialAdminPortError" ||
      name.enumerable !== false || name.configurable !== false || name.writable !== false ||
      !code || !("value" in code) || code.enumerable !== true ||
      code.configurable !== false || code.writable !== false || message.value !== code.value) {
      return false;
    }
    switch (code.value) {
      case "input_invalid":
      case "not_found":
      case "tombstoned":
      case "revision_conflict":
      case "idempotency_conflict":
      case "unavailable":
      case "reconciliation_required":
        return true;
      default:
        return false;
    }
  } catch {
    return false;
  }
}

export function mapAdminErrorToCredential(error: unknown): ModelDomainError {
  if (isCredentialDomainError(error)) return createCredentialDomainError(error.code);
  if (!isCredentialAdminPortError(error)) {
    return createCredentialDomainError("RECONCILIATION_REQUIRED");
  }
  switch (error.code) {
    case "input_invalid":
      return createCredentialDomainError("CREDENTIAL_INVALID");
    case "not_found":
    case "tombstoned":
      return createCredentialDomainError("CREDENTIAL_NOT_FOUND");
    case "revision_conflict":
      return createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
    case "idempotency_conflict":
      return createCredentialDomainError("IDEMPOTENCY_CONFLICT");
    case "unavailable":
      return createCredentialDomainError("CREDENTIAL_UNAVAILABLE");
    case "reconciliation_required":
      return createCredentialDomainError("RECONCILIATION_REQUIRED");
    default: {
      const exhaustive: never = error.code;
      void exhaustive;
      return createCredentialDomainError("RECONCILIATION_REQUIRED");
    }
  }
}

export function isAdminTombstonedError(
  error: unknown,
): error is CredentialAdminPortError {
  return isCredentialAdminPortError(error) && error.code === "tombstoned";
}

export function projectLiveSnapshot(
  snapshot: CredentialAdminSnapshot,
): CredentialLiveSnapshot {
  const definition = parseCredentialDefinition(snapshot.value);
  return Object.freeze({
    ref: Object.freeze({
      kind: "credential" as const,
      id: snapshot.ref.id,
      revision: snapshot.ref.revision,
    }),
    providerId: definition.providerId,
    label: definition.label,
    state: projectPublicState(definition.phase),
    createdAtMs: snapshot.createdAtMs,
    updatedAtMs: snapshot.updatedAtMs,
  });
}

function exactRefJson(ref: ExactRef<string>): string {
  return `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},` +
    `"revision":${ref.revision}}`;
}

export function computeDeleteReceiptDigest(
  receipt: CredentialAdminDeleteReceipt,
): `sha256:${string}` {
  const body =
    `{"previousRef":${exactRefJson(receipt.previousRef)},` +
    `"tombstoneRef":${exactRefJson(receipt.tombstoneRef)},` +
    `"policy":${JSON.stringify(receipt.policy)},` +
    `"referenceCountAtCommit":${receipt.referenceCountAtCommit},` +
    `"commandFingerprint":${JSON.stringify(receipt.commandFingerprint)},` +
    `"mutationReceiptRef":${exactRefJson(receipt.mutationReceiptRef)},` +
    `"keyDestroyed":true,"cleanup":"complete"}`;
  return sha256Digest(new TextEncoder().encode(
    `prologue-credential-delete-receipt-v1\0${body}`,
  ));
}

export function projectDeletedMutationReceipt(
  receipt: CredentialAdminDeleteReceipt,
): Extract<CredentialMutationReceipt, Readonly<{ state: "deleted" }>> {
  return Object.freeze({
    ref: Object.freeze({
      kind: "credential" as const,
      id: receipt.tombstoneRef.id,
      revision: receipt.tombstoneRef.revision,
    }),
    state: "deleted" as const,
    receiptDigest: computeDeleteReceiptDigest(receipt),
    keyDestroyed: true as const,
    cleanup: "complete" as const,
  });
}

type AdminPort = Pick<
  CredentialAdminRegistration,
  "create" | "update" | "delete" | "get"
>;

export type CredentialTypedAdminPort = AdminPort;

export interface CredentialAdminDependencies {
  readonly owner: OwnerScope;
  readonly admin: AdminPort;
  readonly host: CredentialHostPort;
}

/** Internal application service; public facade only re-exports CredentialApi later. */
export interface CredentialAdminService {
  create(input: CredentialCreateInput): Promise<CredentialMutationReceipt>;
  replace(input: CredentialReplaceInput): Promise<CredentialMutationReceipt>;
  inspect(ref: ExactRef<"credential">): Promise<CredentialSnapshot>;
  delete(input: CredentialDeleteInput): Promise<CredentialMutationReceipt>;
  authorizeUse(input: Readonly<{
    ref: ExactRef<"credential">;
    requestDigest: `sha256:${string}`;
  }>): Promise<CredentialUseReceipt>;
}

function freezeOwner(owner: OwnerScope): OwnerScope {
  return Object.freeze({
    appId: owner.appId,
    ownerSubjectId: owner.ownerSubjectId,
  });
}

function rethrowCredential(error: unknown): never {
  if (isCredentialDomainError(error)) {
    throw createCredentialDomainError(error.code);
  }
  throw mapAdminErrorToCredential(error);
}

function isReconciliation(error: unknown): boolean {
  return isCredentialDomainError(error) && error.code === "RECONCILIATION_REQUIRED";
}

function isDefiniteHostFailure(error: unknown): boolean {
  if (!isCredentialDomainError(error)) return false;
  return error.code === "CREDENTIAL_UNAVAILABLE" ||
    error.code === "CREDENTIAL_INVALID" ||
    error.code === "IDEMPOTENCY_CONFLICT" ||
    error.code === "REAUTH_REQUIRED";
}

/**
 * Credential lifecycle application service.
 * Only orchestrates typed Admin + CredentialHostPort; never touches raw Store
 * or SecureContentHostPort.
 */
export function createCredentialAdminService(
  dependencies: CredentialAdminDependencies,
): CredentialAdminService {
  if (
    typeof dependencies !== "object" ||
    dependencies === null ||
    Object.getPrototypeOf(dependencies) !== Object.prototype
  ) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }
  const owner = freezeOwner(dependencies.owner);
  const admin = dependencies.admin;
  const host = dependencies.host;
  if (
    typeof admin !== "object" || admin === null ||
    typeof admin.create !== "function" ||
    typeof admin.update !== "function" ||
    typeof admin.delete !== "function" ||
    typeof admin.get !== "function" ||
    typeof host !== "object" || host === null ||
    typeof host.writeSecret !== "function" ||
    typeof host.authorizeUse !== "function" ||
    typeof host.destroySecret !== "function"
  ) {
    throw createCredentialDomainError("CREDENTIAL_INVALID");
  }

  type AdminSnapshotResult = Awaited<ReturnType<AdminPort["get"]>>;
  type ExactReadResult =
    | Readonly<{ kind: "live"; snapshot: AdminSnapshotResult }>
    | Readonly<{ kind: "missing" }>
    | Readonly<{ kind: "tombstone" }>;

  const readExact = async (ref: ExactRef<"credential">): Promise<ExactReadResult> => {
    try {
      return Object.freeze({ kind: "live" as const, snapshot: await admin.get(ref) });
    } catch (error) {
      if (isAdminTombstonedError(error)) {
        return Object.freeze({ kind: "tombstone" as const });
      }
      const mapped = mapAdminErrorToCredential(error);
      if (mapped.code === "CREDENTIAL_NOT_FOUND") {
        return Object.freeze({ kind: "missing" as const });
      }
      throw mapped;
    }
  };

  const findKnownRevision = async (
    id: string,
    firstRevision: number,
    lastRevision: number,
  ): Promise<ExactReadResult & Readonly<{ ref: ExactRef<"credential"> }>> => {
    for (let revision = firstRevision; revision <= lastRevision; revision += 1) {
      const ref = Object.freeze({ kind: "credential" as const, id, revision });
      const result = await readExact(ref);
      if (result.kind !== "missing") {
        return Object.freeze({ ...result, ref });
      }
    }
    return Object.freeze({
      kind: "missing" as const,
      ref: Object.freeze({ kind: "credential" as const, id, revision: firstRevision }),
    });
  };

  const sameRef = (
    left: ExactRef<string>,
    right: ExactRef<string>,
  ): boolean => left.kind === right.kind && left.id === right.id &&
    left.revision === right.revision;

  const create = async (
    input: CredentialCreateInput,
  ): Promise<CredentialMutationReceipt> => {
    if (typeof input !== "object" || input === null) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const providerId = validateProviderId(input.providerId);
    const credentialId = validateCredentialId(input.credentialId);
    const label = validateLabel(input.label);
    const idempotencyKey = validateIdempotencyKey(input.idempotencyKey);
    validateSecretIngress(input.secret);
    const resourceId = credentialResourceId(credentialId);
    const working = copySecretIngress(input.secret);
    try {
      const beginKey = deriveCredentialStepKey(idempotencyKey, resourceId, "create-begin");
      const writeKey = deriveCredentialStepKey(idempotencyKey, resourceId, "create-host-write");
      const finalizeKey = deriveCredentialStepKey(idempotencyKey, resourceId, "create-finalize");
      const failureKey = deriveCredentialStepKey(
        idempotencyKey,
        resourceId,
        "create-record-failure",
      );

      let createReceipt;
      try {
        createReceipt = await admin.create({
          resourceId,
          definition: createProvisioningDefinition(providerId, label),
          idempotencyKey: beginKey,
        });
      } catch (error) {
        rethrowCredential(error);
      }

      const credentialRef = Object.freeze({
        kind: "credential" as const,
        id: createReceipt.ref.id,
        revision: createReceipt.ref.revision,
      });

      const currentResult = await findKnownRevision(
        credentialRef.id,
        credentialRef.revision,
        credentialRef.revision + 2,
      );
      if (currentResult.kind === "tombstone") {
        throw createCredentialDomainError("CREDENTIAL_NOT_FOUND");
      }
      if (currentResult.kind !== "live") {
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }
      const currentRef = Object.freeze({
        kind: "credential" as const,
        id: currentResult.snapshot.ref.id,
        revision: currentResult.snapshot.ref.revision,
      });
      const currentDefinition = parseCredentialDefinition(currentResult.snapshot.value);
      if (currentDefinition.phase !== "provisioning" && currentDefinition.phase !== "ready") {
        throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
      }

      let writeResult: Awaited<ReturnType<CredentialHostPort["writeSecret"]>>;
      try {
        writeResult = await host.writeSecret({
          owner,
          credentialRef,
          secret: Object.freeze({ plaintext: working }),
          idempotencyKey: writeKey,
        });
      } catch (error) {
        if (isReconciliation(error)) {
          throw createCredentialDomainError("RECONCILIATION_REQUIRED");
        }
        if (isDefiniteHostFailure(error)) {
          // Retain provisioning/unavailable; record safe failure when possible.
          if (
            currentDefinition.phase === "provisioning" &&
            currentDefinition.lastSafeFailureRef === undefined
          ) {
            try {
              await admin.update({
                ref: currentRef,
                expectedRevision: currentRef.revision,
                patch: Object.freeze({
                  kind: "record_provision_failure" as const,
                  lastSafeFailureRef: "host-write-failed",
                }),
                idempotencyKey: failureKey,
              });
            } catch {
              // Best-effort durable failure note; original host error still wins.
            }
          }
          if (isCredentialDomainError(error)) {
            throw createCredentialDomainError(error.code);
          }
          throw createCredentialDomainError("CREDENTIAL_UNAVAILABLE");
        }
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }

      if (currentDefinition.phase === "ready") {
        if (
          !currentDefinition.activeSecureContentRef ||
          !sameRef(currentDefinition.activeSecureContentRef, writeResult.secureContentRef) ||
          currentDefinition.hostReceiptDigest !== writeResult.receiptDigest
        ) {
          throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
        }
        return projectReadyMutationReceipt(currentRef, writeResult.receiptDigest);
      }

      let finalReceipt;
      try {
        finalReceipt = await admin.update({
          ref: currentRef,
          expectedRevision: currentRef.revision,
          patch: Object.freeze({
            kind: "commit_provision" as const,
            activeSecureContentRef: writeResult.secureContentRef,
            hostReceiptDigest: writeResult.receiptDigest,
          }),
          idempotencyKey: finalizeKey,
        });
      } catch (error) {
        // Final metadata unknown: do not destroy possible secret; do not return ready.
        if (
          isCredentialDomainError(error) &&
          error.code === "CREDENTIAL_REVISION_CONFLICT"
        ) {
          throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
        }
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }

      return projectReadyMutationReceipt(
        Object.freeze({
          kind: "credential" as const,
          id: finalReceipt.ref.id,
          revision: finalReceipt.ref.revision,
        }),
        writeResult.receiptDigest,
      );
    } finally {
      zeroizeSecret(working);
    }
  };

  const replace = async (
    input: CredentialReplaceInput,
  ): Promise<CredentialMutationReceipt> => {
    if (typeof input !== "object" || input === null) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const ref = validateExactCredentialRef(input.ref);
    if (
      typeof input.expectedRevision !== "number" ||
      !Number.isInteger(input.expectedRevision) ||
      input.expectedRevision !== ref.revision
    ) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const idempotencyKey = validateIdempotencyKey(input.idempotencyKey);
    validateSecretIngress(input.secret);
    const working = copySecretIngress(input.secret);
    try {
      const resourceId = ref.id;
      const beginKey = deriveCredentialStepKey(idempotencyKey, resourceId, "replace-begin");
      const writeKey = deriveCredentialStepKey(idempotencyKey, resourceId, "replace-host-write");
      const switchKey = deriveCredentialStepKey(idempotencyKey, resourceId, "replace-switch");
      const restoreKey = deriveCredentialStepKey(idempotencyKey, resourceId, "replace-restore");
      const destroyKey = deriveCredentialStepKey(
        idempotencyKey,
        resourceId,
        "replace-cleanup-destroy",
      );
      const cleanupKey = deriveCredentialStepKey(
        idempotencyKey,
        resourceId,
        "replace-cleanup-finalize",
      );

      const direct = await readExact(ref);
      let current: AdminSnapshotResult;
      let marker: ReturnType<typeof parseCredentialRotationMarker>;

      if (direct.kind === "live") {
        const definition = parseCredentialDefinition(direct.snapshot.value);
        if (definition.phase === "ready" || definition.phase === "reauth_required") {
          if (!definition.activeSecureContentRef) {
            throw createCredentialDomainError("RECONCILIATION_REQUIRED");
          }
          const activeMarker = createCredentialRotationMarker({
            previousPhase: definition.phase,
            outcome: "active",
            stepKey: beginKey,
          });
          let beginReceipt;
          try {
            beginReceipt = await admin.update({
              ref,
              expectedRevision: input.expectedRevision,
              patch: Object.freeze({
                kind: "begin_rotation" as const,
                activeSecureContentRef: definition.activeSecureContentRef,
                lastSafeFailureRef: activeMarker,
              }),
              idempotencyKey: beginKey,
            });
          } catch (error) {
            rethrowCredential(error);
          }
          current = beginReceipt.snapshot;
          marker = parseCredentialRotationMarker(
            parseCredentialDefinition(current.value).lastSafeFailureRef,
          );
        } else {
          throw createCredentialDomainError("CREDENTIAL_UNAVAILABLE");
        }
      } else {
        if (direct.kind === "tombstone") {
          throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
        }
        const recovered = await findKnownRevision(
          resourceId,
          ref.revision + 1,
          ref.revision + 3,
        );
        if (recovered.kind === "tombstone") {
          throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
        }
        if (recovered.kind !== "live") {
          throw createCredentialDomainError("CREDENTIAL_NOT_FOUND");
        }
        current = recovered.snapshot;
        const definition = parseCredentialDefinition(current.value);
        try {
          marker = parseCredentialRotationMarker(definition.lastSafeFailureRef);
        } catch {
          throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
        }
        if (marker.stepKey !== beginKey) {
          throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
        }
        if (marker.outcome === "failed") {
          throw createCredentialDomainError("CREDENTIAL_UNAVAILABLE");
        }
        if (
          definition.phase !== "rotation_pending" &&
          definition.phase !== "cleanup_pending" &&
          definition.phase !== "ready"
        ) {
          throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
        }
      }

      if (marker.outcome !== "active" || marker.stepKey !== beginKey) {
        throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
      }

      const rotationRef = Object.freeze({
        kind: "credential" as const,
        id: resourceId,
        revision: ref.revision + 1,
      });
      let definition = parseCredentialDefinition(current.value);
      if (
        (definition.phase === "rotation_pending" && current.ref.revision !== ref.revision + 1) ||
        (definition.phase === "cleanup_pending" && current.ref.revision !== ref.revision + 2) ||
        (definition.phase === "ready" && current.ref.revision !== ref.revision + 3)
      ) {
        throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
      }

      const oldSecureRef = definition.phase === "rotation_pending"
        ? definition.activeSecureContentRef
        : definition.retiringSecureContentRef;
      if (definition.phase !== "ready" && !oldSecureRef) {
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }

      let writeResult: Awaited<ReturnType<CredentialHostPort["writeSecret"]>>;
      try {
        writeResult = await host.writeSecret({
          owner,
          credentialRef: rotationRef,
          secret: Object.freeze({ plaintext: working }),
          idempotencyKey: writeKey,
        });
      } catch (error) {
        if (definition.phase === "rotation_pending" && isDefiniteHostFailure(error)) {
          const failedMarker = createCredentialRotationMarker({
            previousPhase: marker.previousPhase,
            outcome: "failed",
            stepKey: beginKey,
          });
          try {
            await admin.update({
              ref: rotationRef,
              expectedRevision: rotationRef.revision,
              patch: Object.freeze({
                kind: "restore_rotation" as const,
                activeSecureContentRef: oldSecureRef as ExactRef<"secure-content">,
                lastSafeFailureRef: failedMarker,
              }),
              idempotencyKey: restoreKey,
            });
          } catch {
            throw createCredentialDomainError("RECONCILIATION_REQUIRED");
          }
        }
        if (isCredentialDomainError(error)) {
          throw createCredentialDomainError(error.code);
        }
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }

      if (definition.phase === "ready") {
        if (
          !definition.activeSecureContentRef ||
          !sameRef(definition.activeSecureContentRef, writeResult.secureContentRef) ||
          definition.hostReceiptDigest !== writeResult.receiptDigest
        ) {
          throw createCredentialDomainError("CREDENTIAL_REVISION_CONFLICT");
        }
        return projectReadyMutationReceipt(current.ref, writeResult.receiptDigest);
      }

      if (definition.phase === "rotation_pending") {
        let switchReceipt;
        try {
          switchReceipt = await admin.update({
            ref: rotationRef,
            expectedRevision: rotationRef.revision,
            patch: Object.freeze({
              kind: "commit_rotation" as const,
              activeSecureContentRef: writeResult.secureContentRef,
              retiringSecureContentRef: oldSecureRef as ExactRef<"secure-content">,
              hostReceiptDigest: writeResult.receiptDigest,
            }),
            idempotencyKey: switchKey,
          });
        } catch {
          throw createCredentialDomainError("RECONCILIATION_REQUIRED");
        }
        current = switchReceipt.snapshot;
        definition = parseCredentialDefinition(current.value);
      } else if (
        !definition.activeSecureContentRef ||
        !sameRef(definition.activeSecureContentRef, writeResult.secureContentRef) ||
        definition.hostReceiptDigest !== writeResult.receiptDigest
      ) {
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }

      if (
        definition.phase !== "cleanup_pending" ||
        !definition.retiringSecureContentRef ||
        !definition.activeSecureContentRef ||
        definition.hostReceiptDigest === undefined
      ) {
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }
      const cleanupPendingRef = Object.freeze({
        kind: "credential" as const,
        id: current.ref.id,
        revision: current.ref.revision,
      });
      const retiringRef = definition.retiringSecureContentRef;
      const readyDigest = definition.hostReceiptDigest;

      let destroyResult: Awaited<ReturnType<CredentialHostPort["destroySecret"]>>;
      try {
        destroyResult = await host.destroySecret({
          owner,
          credentialRef: cleanupPendingRef,
          secureContentRef: retiringRef,
          idempotencyKey: destroyKey,
        });
      } catch {
        return projectReadyMutationReceipt(cleanupPendingRef, readyDigest);
      }
      if (destroyResult.keyDestroyed !== true) {
        return projectReadyMutationReceipt(cleanupPendingRef, readyDigest);
      }

      try {
        const finalReceipt = await admin.update({
          ref: cleanupPendingRef,
          expectedRevision: cleanupPendingRef.revision,
          patch: Object.freeze({
            kind: "complete_cleanup" as const,
            destroyedSecureContentRef: retiringRef,
            hostReceiptDigest: destroyResult.receiptDigest,
          }),
          idempotencyKey: cleanupKey,
        });
        return projectReadyMutationReceipt(finalReceipt.ref, readyDigest);
      } catch {
        return projectReadyMutationReceipt(cleanupPendingRef, readyDigest);
      }
    } finally {
      zeroizeSecret(working);
    }
  };

  const inspect = async (
    refInput: ExactRef<"credential">,
  ): Promise<CredentialSnapshot> => {
    const ref = validateExactCredentialRef(refInput);
    try {
      const snapshot = await admin.get(ref);
      return projectLiveSnapshot(snapshot);
    } catch (error) {
      if (isAdminTombstonedError(error)) {
        // Same-owner tombstone: closed deleted variant with call ref only.
        return projectDeletedSnapshot(ref);
      }
      throw mapAdminErrorToCredential(error);
    }
  };

  const deleteCredential = async (
    input: CredentialDeleteInput,
  ): Promise<CredentialMutationReceipt> => {
    if (typeof input !== "object" || input === null) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const ref = validateExactCredentialRef(input.ref);
    if (
      typeof input.expectedRevision !== "number" ||
      !Number.isInteger(input.expectedRevision) ||
      input.expectedRevision !== ref.revision
    ) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const idempotencyKey = validateIdempotencyKey(input.idempotencyKey);
    const resourceId = ref.id;
    const beginKey = deriveCredentialStepKey(idempotencyKey, resourceId, "delete-begin");
    const destroyKey = deriveCredentialStepKey(
      idempotencyKey,
      resourceId,
      "delete-host-destroy",
    );
    const finalizeKey = deriveCredentialStepKey(
      idempotencyKey,
      resourceId,
      "delete-finalize",
    );

    const revisionN = input.expectedRevision;
    const refN = Object.freeze({
      kind: "credential" as const,
      id: resourceId,
      revision: revisionN,
    });
    const refN1 = Object.freeze({
      kind: "credential" as const,
      id: resourceId,
      revision: revisionN + 1,
    });

    // Path A: live exact revision N (fresh delete or same-rev pending).
    try {
      const existing = await admin.get(refN);
      const def = parseCredentialDefinition(existing.value);

      if (def.phase === "deletion_pending") {
        if (!def.activeSecureContentRef) {
          throw createCredentialDomainError("RECONCILIATION_REQUIRED");
        }
        return await finishDeleteFromPending({
          pendingRef: refN,
          activeSecureContentRef: def.activeSecureContentRef,
          destroyKey,
          finalizeKey,
        });
      }

      if (
        def.phase !== "ready" &&
        def.phase !== "reauth_required" &&
        def.phase !== "cleanup_pending"
      ) {
        throw createCredentialDomainError("CREDENTIAL_UNAVAILABLE");
      }
      if (!def.activeSecureContentRef) {
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }

      let beginReceipt;
      try {
        beginReceipt = await admin.update({
          ref: refN,
          expectedRevision: revisionN,
          patch: Object.freeze({
            kind: "begin_delete" as const,
            activeSecureContentRef: def.activeSecureContentRef,
          }),
          idempotencyKey: beginKey,
        });
      } catch (error) {
        rethrowCredential(error);
      }

      const pendingRef = Object.freeze({
        kind: "credential" as const,
        id: beginReceipt.ref.id,
        revision: beginReceipt.ref.revision,
      });

      return await finishDeleteFromPending({
        pendingRef,
        activeSecureContentRef: def.activeSecureContentRef,
        destroyKey,
        finalizeKey,
      });
    } catch (error) {
      if (isCredentialDomainError(error) && error.code !== "CREDENTIAL_NOT_FOUND") {
        throw error;
      }
      if (
        !isAdminTombstonedError(error) &&
        !(isCredentialAdminPortError(error) && error.code === "not_found") &&
        !(isCredentialDomainError(error) && error.code === "CREDENTIAL_NOT_FOUND")
      ) {
        // Fall through only for not-found / tombstone; other mapped errors rethrow.
        if (isCredentialDomainError(error)) throw error;
        const mapped = mapAdminErrorToCredential(error);
        if (mapped.code !== "CREDENTIAL_NOT_FOUND") throw mapped;
      }
    }

    // Path B: live at N+1 (deletion_pending after begin; retry with original key).
    try {
      const pending = await admin.get(refN1);
      const def = parseCredentialDefinition(pending.value);
      if (def.phase !== "deletion_pending" || !def.activeSecureContentRef) {
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }
      return await finishDeleteFromPending({
        pendingRef: refN1,
        activeSecureContentRef: def.activeSecureContentRef,
        destroyKey,
        finalizeKey,
      });
    } catch (error) {
      if (isAdminTombstonedError(error)) {
        // Path C: Admin delete already committed — replay final-delete ledger only (Host=0).
        // Original finalize used pending ref at N+1.
        try {
          const deleteReceipt = await admin.delete({
            ref: refN1,
            expectedRevision: revisionN + 1,
            idempotencyKey: finalizeKey,
          });
          return projectDeletedMutationReceipt(deleteReceipt);
        } catch (replayError) {
          // Same finalize key with matching command fingerprint must ledger-hit.
          // Different caller key cannot borrow tombstone.
          if (
            isCredentialAdminPortError(replayError) &&
            (replayError.code === "idempotency_conflict" || replayError.code === "tombstoned")
          ) {
            throw createCredentialDomainError("IDEMPOTENCY_CONFLICT");
          }
          throw createCredentialDomainError("RECONCILIATION_REQUIRED");
        }
      }
      if (isCredentialAdminPortError(error) && error.code === "not_found") {
        throw createCredentialDomainError("CREDENTIAL_NOT_FOUND");
      }
      if (isCredentialDomainError(error)) throw error;
      throw mapAdminErrorToCredential(error);
    }
  };

  async function finishDeleteFromPending(args: Readonly<{
    pendingRef: ExactRef<"credential">;
    activeSecureContentRef: ExactRef<"secure-content">;
    destroyKey: string;
    finalizeKey: string;
  }>): Promise<CredentialMutationReceipt> {
    let destroyResult: Awaited<ReturnType<CredentialHostPort["destroySecret"]>>;
    try {
      destroyResult = await host.destroySecret({
        owner,
        credentialRef: args.pendingRef,
        secureContentRef: args.activeSecureContentRef,
        idempotencyKey: args.destroyKey,
      });
    } catch (error) {
      if (isReconciliation(error) || !isDefiniteHostFailure(error)) {
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }
      // Keep deletion_pending; cannot authorize, rollback, or return deleted.
      throw createCredentialDomainError(
        isCredentialDomainError(error) ? error.code : "CREDENTIAL_UNAVAILABLE",
      );
    }

    if (destroyResult.keyDestroyed !== true) {
      throw createCredentialDomainError("RECONCILIATION_REQUIRED");
    }

    let deleteReceipt;
    try {
      deleteReceipt = await admin.delete({
        ref: args.pendingRef,
        expectedRevision: args.pendingRef.revision,
        idempotencyKey: args.finalizeKey,
      });
    } catch (error) {
      throw createCredentialDomainError("RECONCILIATION_REQUIRED");
    }

    return projectDeletedMutationReceipt(deleteReceipt);
  }

  const authorizeUse = async (input: Readonly<{
    ref: ExactRef<"credential">;
    requestDigest: `sha256:${string}`;
  }>): Promise<CredentialUseReceipt> => {
    if (typeof input !== "object" || input === null) {
      throw createCredentialDomainError("CREDENTIAL_INVALID");
    }
    const ref = validateExactCredentialRef(input.ref);
    const requestDigest = validateRequestDigest(input.requestDigest);

    let snapshot;
    try {
      snapshot = await admin.get(ref);
    } catch (error) {
      if (isAdminTombstonedError(error)) {
        throw createCredentialDomainError("CREDENTIAL_NOT_FOUND");
      }
      throw mapAdminErrorToCredential(error);
    }

    const def = parseCredentialDefinition(snapshot.value);
    if (def.phase === "reauth_required") {
      throw createCredentialDomainError("REAUTH_REQUIRED");
    }
    if (!canAuthorizePhase(def.phase)) {
      throw createCredentialDomainError("CREDENTIAL_UNAVAILABLE");
    }
    if (!def.activeSecureContentRef) {
      throw createCredentialDomainError("RECONCILIATION_REQUIRED");
    }

    let useResult;
    try {
      useResult = await host.authorizeUse({
        owner,
        credentialRef: Object.freeze({
          kind: "credential" as const,
          id: snapshot.ref.id,
          revision: snapshot.ref.revision,
        }),
        secureContentRef: def.activeSecureContentRef,
        purpose: "provider_auth",
        requestDigest,
      });
    } catch (error) {
      if (isCredentialDomainError(error)) {
        throw createCredentialDomainError(error.code);
      }
      throw createCredentialDomainError("RECONCILIATION_REQUIRED");
    }

    return Object.freeze({
      credentialRef: Object.freeze({
        kind: "credential" as const,
        id: snapshot.ref.id,
        revision: snapshot.ref.revision,
      }),
      credentialUseTokenRef: useResult.credentialUseTokenRef,
      expiresAtMs: useResult.expiresAtMs,
      receiptDigest: useResult.receiptDigest,
    });
  };

  return Object.freeze({
    create,
    replace,
    inspect,
    delete: deleteCredential,
    authorizeUse,
  });
}
