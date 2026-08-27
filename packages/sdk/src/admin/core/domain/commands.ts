import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { createAdminError } from "./errors.js";
import { canonicalExactRefBytes, validateExactRef } from "./exact-ref.js";
import type { CanonicalAdminDefinition } from "./snapshot.js";

export type AdminMutationDigest = `sha256:${string}`;
export type AdminMutationCommandKind = "create" | "update" | "delete";
export type DeletePolicy =
  | "preserve_frozen_snapshot"
  | "revoke_on_next_use"
  | "deny_while_referenced";
export type AdminDeleteCapability = "enabled" | "disabled";

export interface CanonicalAdminCreateCommand<K extends string, T> {
  readonly commandKind: "create";
  readonly owner: OwnerScope;
  readonly resourceKind: K;
  readonly resourceId: string;
  readonly expectedRevision: 0;
  readonly definition: CanonicalAdminDefinition<K, T>;
  readonly typedPayloadFingerprint: AdminMutationDigest;
  readonly changedFieldsDigest: AdminMutationDigest;
  readonly deletePolicy: DeletePolicy;
  readonly idempotencyKey: string;
  readonly commandFingerprint: AdminMutationDigest;
  readonly ledgerId: AdminMutationDigest;
  readonly resourcePhaseKey: AdminMutationDigest;
}

export interface CanonicalAdminUpdateCommand<K extends string> {
  readonly commandKind: "update";
  readonly owner: OwnerScope;
  readonly resourceKind: K;
  readonly ref: ExactRef<K>;
  readonly expectedRevision: number;
  readonly typedPayloadFingerprint: AdminMutationDigest;
  readonly changedFieldsDigest: AdminMutationDigest;
  readonly deletePolicy: DeletePolicy;
  readonly idempotencyKey: string;
  readonly commandFingerprint: AdminMutationDigest;
  readonly ledgerId: AdminMutationDigest;
  readonly resourcePhaseKey: AdminMutationDigest;
}

export interface CanonicalAdminDeleteCommand<K extends string> {
  readonly commandKind: "delete";
  readonly owner: OwnerScope;
  readonly resourceKind: K;
  readonly ref: ExactRef<K>;
  readonly expectedRevision: number;
  readonly typedPayloadFingerprint: AdminMutationDigest;
  readonly changedFieldsDigest: AdminMutationDigest;
  readonly deleteCapability: AdminDeleteCapability;
  readonly deletePolicy: DeletePolicy;
  readonly idempotencyKey: string;
  readonly commandFingerprint: AdminMutationDigest;
  readonly ledgerId: AdminMutationDigest;
  readonly resourcePhaseKey: AdminMutationDigest;
}

export type CanonicalAdminMutationCommand<K extends string, T = never> =
  | CanonicalAdminCreateCommand<K, T>
  | CanonicalAdminUpdateCommand<K>
  | CanonicalAdminDeleteCommand<K>;

const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const DELETE_POLICIES = Object.freeze([
  "preserve_frozen_snapshot",
  "revoke_on_next_use",
  "deny_while_referenced",
] as const);
const DELETE_CAPABILITIES = Object.freeze(["enabled", "disabled"] as const);
const CREATE_KEYS = Object.freeze([
  "owner",
  "resourceKind",
  "resourceId",
  "definition",
  "changedFieldsDigest",
  "deletePolicy",
  "idempotencyKey",
] as const);
const UPDATE_KEYS = Object.freeze([
  "owner",
  "resourceKind",
  "ref",
  "expectedRevision",
  "typedPayloadFingerprint",
  "changedFieldsDigest",
  "deletePolicy",
  "idempotencyKey",
] as const);
const DELETE_KEYS = Object.freeze([
  "owner",
  "resourceKind",
  "ref",
  "expectedRevision",
  "deleteCapability",
  "deletePolicy",
  "idempotencyKey",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);

const textEncoder = new TextEncoder();

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const length = textEncoder.encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isKind(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 64) && KIND_PATTERN.test(value);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 256) && ID_PATTERN.test(value);
}

function isIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 256) && ID_PATTERN.test(value);
}

function isDigest(value: unknown): value is AdminMutationDigest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

function isDeletePolicy(value: unknown): value is DeletePolicy {
  return typeof value === "string" &&
    (DELETE_POLICIES as readonly string[]).includes(value);
}

function isDeleteCapability(value: unknown): value is AdminDeleteCapability {
  return typeof value === "string" &&
    (DELETE_CAPABILITIES as readonly string[]).includes(value);
}

function hasOnlyExpectedStringKeys(
  keys: readonly PropertyKey[],
  expected: readonly string[],
): boolean {
  if (keys.length !== expected.length) {
    return false;
  }
  for (const key of keys) {
    if (typeof key !== "string" || !expected.includes(key)) {
      return false;
    }
  }
  return true;
}

function readExactDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (!hasOnlyExpectedStringKeys(ownKeys, expectedKeys)) {
      return undefined;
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

function utf8(value: string): Uint8Array {
  return textEncoder.encode(value);
}

function freezeOwner(owner: OwnerScope): OwnerScope {
  return Object.freeze({
    appId: owner.appId,
    ownerSubjectId: owner.ownerSubjectId,
  });
}

function readOwner(input: unknown): OwnerScope {
  try {
    // Validates shape via deriveOwnerNamespaceDigest owner rules.
    deriveOwnerNamespaceDigest(input as { appId: string; ownerSubjectId: string });
  } catch {
    return rejectInput();
  }
  const values = readExactDataValues(input, OWNER_KEYS);
  if (!values) {
    return rejectInput();
  }
  const appId = values[0];
  const ownerSubjectId = values[1];
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    return rejectInput();
  }
  return freezeOwner({ appId, ownerSubjectId });
}

function ownerJson(owner: OwnerScope): string {
  return `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`;
}

function createTargetBytes(kind: string, id: string): Uint8Array {
  return utf8(
    "prologue-admin-create-target-v1\0" +
      `{"kind":${JSON.stringify(kind)},"id":${JSON.stringify(id)},"revision":0}`,
  );
}

function commandFingerprintBytes(input: Readonly<{
  owner: OwnerScope;
  commandKind: AdminMutationCommandKind;
  targetBytes: Uint8Array;
  typedPayloadFingerprint: AdminMutationDigest;
  expectedRevision: number;
  deletePolicy: DeletePolicy;
  capabilityToken: string;
  idempotencyKey: string;
  changedFieldsDigest: AdminMutationDigest;
}>): AdminMutationDigest {
  return sha256Digest(concatBytes([
    utf8("prologue-admin-command-v1\0"),
    frame(utf8(ownerJson(input.owner))),
    frame(utf8(input.commandKind)),
    frame(input.targetBytes),
    frame(utf8(input.typedPayloadFingerprint)),
    frame(utf8(String(input.expectedRevision))),
    frame(utf8(input.deletePolicy)),
    frame(utf8(input.capabilityToken)),
    frame(utf8(input.idempotencyKey)),
    frame(utf8(input.changedFieldsDigest)),
  ]));
}

function ledgerIdFor(
  owner: OwnerScope,
  commandKind: AdminMutationCommandKind,
  idempotencyKey: string,
): AdminMutationDigest {
  return sha256Digest(utf8(
    "prologue-admin-mutation-key-v1\0" +
      `{"appId":${JSON.stringify(owner.appId)}` +
      `,"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}` +
      `,"commandKind":${JSON.stringify(commandKind)}` +
      `,"idempotencyKey":${JSON.stringify(idempotencyKey)}}`,
  ));
}

function resourcePhaseKeyFor(
  ledgerId: AdminMutationDigest,
  commandFingerprint: AdminMutationDigest,
): AdminMutationDigest {
  return sha256Digest(utf8(
    "prologue-admin-resource-phase-v1\0" + ledgerId + "\0" + commandFingerprint,
  ));
}

export function ledgerPhaseDigest(
  ledgerId: AdminMutationDigest,
  phase: "prepare" | "reject" | "finalize",
): AdminMutationDigest {
  return sha256Digest(utf8(
    "prologue-admin-ledger-phase-v1\0" + ledgerId + "\0" + phase,
  ));
}

function isIssuedDefinition(value: unknown): value is CanonicalAdminDefinition<string, unknown> {
  return typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    "schemaVersion" in value &&
    "definitionFingerprint" in value &&
    "value" in value &&
    Object.isFrozen(value);
}

export function canonicalizeAdminCreateCommand<K extends string, T>(input: Readonly<{
  owner: OwnerScope;
  resourceKind: K;
  resourceId: string;
  definition: CanonicalAdminDefinition<K, T>;
  changedFieldsDigest: AdminMutationDigest;
  deletePolicy: DeletePolicy;
  idempotencyKey: string;
}>): CanonicalAdminCreateCommand<K, T> {
  const values = readExactDataValues(input, CREATE_KEYS);
  if (!values) {
    return rejectInput();
  }
  const owner = readOwner(values[0]);
  const resourceKind = values[1];
  const resourceId = values[2];
  const definition = values[3];
  const changedFieldsDigest = values[4];
  const deletePolicy = values[5];
  const idempotencyKey = values[6];

  if (!isKind(resourceKind) || !isId(resourceId) || !isDigest(changedFieldsDigest) ||
    !isDeletePolicy(deletePolicy) || !isIdempotencyKey(idempotencyKey) ||
    !isIssuedDefinition(definition) || definition.kind !== resourceKind) {
    return rejectInput();
  }

  const typedPayloadFingerprint = definition.definitionFingerprint as AdminMutationDigest;
  if (!isDigest(typedPayloadFingerprint)) {
    return rejectInput();
  }

  const targetBytes = createTargetBytes(resourceKind, resourceId);
  const commandFingerprint = commandFingerprintBytes({
    owner,
    commandKind: "create",
    targetBytes,
    typedPayloadFingerprint,
    expectedRevision: 0,
    deletePolicy,
    capabilityToken: "not-applicable",
    idempotencyKey,
    changedFieldsDigest,
  });
  const ledgerId = ledgerIdFor(owner, "create", idempotencyKey);
  const resourcePhaseKey = resourcePhaseKeyFor(ledgerId, commandFingerprint);

  return Object.freeze({
    commandKind: "create" as const,
    owner,
    resourceKind: resourceKind as K,
    resourceId,
    expectedRevision: 0 as const,
    definition: definition as CanonicalAdminDefinition<K, T>,
    typedPayloadFingerprint,
    changedFieldsDigest,
    deletePolicy,
    idempotencyKey,
    commandFingerprint,
    ledgerId,
    resourcePhaseKey,
  });
}

export function canonicalizeAdminUpdateCommand<K extends string>(input: Readonly<{
  owner: OwnerScope;
  resourceKind: K;
  ref: ExactRef<K>;
  expectedRevision: number;
  typedPayloadFingerprint: AdminMutationDigest;
  changedFieldsDigest: AdminMutationDigest;
  deletePolicy: DeletePolicy;
  idempotencyKey: string;
}>): CanonicalAdminUpdateCommand<K> {
  const values = readExactDataValues(input, UPDATE_KEYS);
  if (!values) {
    return rejectInput();
  }
  const owner = readOwner(values[0]);
  const resourceKind = values[1];
  const rawRef = values[2];
  const expectedRevision = values[3];
  const typedPayloadFingerprint = values[4];
  const changedFieldsDigest = values[5];
  const deletePolicy = values[6];
  const idempotencyKey = values[7];

  if (!isKind(resourceKind) || !isRevision(expectedRevision) || expectedRevision > 2_147_483_646 ||
    !isDigest(typedPayloadFingerprint) || !isDigest(changedFieldsDigest) ||
    !isDeletePolicy(deletePolicy) || !isIdempotencyKey(idempotencyKey)) {
    return rejectInput();
  }

  let ref: ExactRef<K>;
  try {
    ref = validateExactRef(rawRef, resourceKind as K);
  } catch {
    return rejectInput();
  }
  if (ref.revision !== expectedRevision) {
    return rejectInput();
  }

  const targetBytes = canonicalExactRefBytes(ref, resourceKind as K);
  const commandFingerprint = commandFingerprintBytes({
    owner,
    commandKind: "update",
    targetBytes,
    typedPayloadFingerprint,
    expectedRevision,
    deletePolicy,
    capabilityToken: "not-applicable",
    idempotencyKey,
    changedFieldsDigest,
  });
  const ledgerId = ledgerIdFor(owner, "update", idempotencyKey);
  const resourcePhaseKey = resourcePhaseKeyFor(ledgerId, commandFingerprint);

  return Object.freeze({
    commandKind: "update" as const,
    owner,
    resourceKind: resourceKind as K,
    ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
    expectedRevision,
    typedPayloadFingerprint,
    changedFieldsDigest,
    deletePolicy,
    idempotencyKey,
    commandFingerprint,
    ledgerId,
    resourcePhaseKey,
  });
}

export function canonicalizeAdminDeleteCommand<K extends string>(input: Readonly<{
  owner: OwnerScope;
  resourceKind: K;
  ref: ExactRef<K>;
  expectedRevision: number;
  deleteCapability: AdminDeleteCapability;
  deletePolicy: DeletePolicy;
  idempotencyKey: string;
}>): CanonicalAdminDeleteCommand<K> {
  const values = readExactDataValues(input, DELETE_KEYS);
  if (!values) {
    return rejectInput();
  }
  const owner = readOwner(values[0]);
  const resourceKind = values[1];
  const rawRef = values[2];
  const expectedRevision = values[3];
  const deleteCapability = values[4];
  const deletePolicy = values[5];
  const idempotencyKey = values[6];

  if (!isKind(resourceKind) || !isRevision(expectedRevision) ||
    !isDeleteCapability(deleteCapability) || !isDeletePolicy(deletePolicy) ||
    !isIdempotencyKey(idempotencyKey)) {
    return rejectInput();
  }

  let ref: ExactRef<K>;
  try {
    ref = validateExactRef(rawRef, resourceKind as K);
  } catch {
    return rejectInput();
  }
  if (ref.revision !== expectedRevision) {
    return rejectInput();
  }

  const targetBytes = canonicalExactRefBytes(ref, resourceKind as K);
  const typedPayloadFingerprint = sha256Digest(concatBytes([
    utf8("prologue-admin-delete-payload-v1\0"),
    frame(targetBytes),
    frame(utf8(deletePolicy)),
  ]));
  const changedFieldsDigest = sha256Digest(
    utf8("prologue-admin-delete-changed-fields-v1\0live-to-tombstone"),
  );
  const commandFingerprint = commandFingerprintBytes({
    owner,
    commandKind: "delete",
    targetBytes,
    typedPayloadFingerprint,
    expectedRevision,
    deletePolicy,
    capabilityToken: deleteCapability,
    idempotencyKey,
    changedFieldsDigest,
  });
  const ledgerId = ledgerIdFor(owner, "delete", idempotencyKey);
  const resourcePhaseKey = resourcePhaseKeyFor(ledgerId, commandFingerprint);

  return Object.freeze({
    commandKind: "delete" as const,
    owner,
    resourceKind: resourceKind as K,
    ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
    expectedRevision,
    typedPayloadFingerprint,
    changedFieldsDigest,
    deleteCapability,
    deletePolicy,
    idempotencyKey,
    commandFingerprint,
    ledgerId,
    resourcePhaseKey,
  });
}
