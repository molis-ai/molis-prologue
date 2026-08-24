import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  ClockPort,
  StablePage,
} from "../../host/contract.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createAdminError } from "../../kernel/admin/errors.js";
import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
  type CanonicalAdminDefinition,
} from "../../kernel/admin/snapshot.js";
import {
  createAdminMutationLedger,
  createAdminMutationService,
  type AdminDeleteReceipt,
} from "../../kernel/admin/mutation-service.js";
import {
  createAdminStoredRecordCodec,
  type AdminStoredRecord,
} from "../../kernel/admin/stored-record.js";
import { createAdminTombstoneCodec } from "../../kernel/admin/tombstone.js";
import {
  createAdminQueryService,
  type AdminQueryCodec,
} from "../../kernel/admin/queries.js";
import { createAdminDeleteService } from "../../kernel/admin/delete-service.js";
import type { AdminReferenceTruthAdapter } from "../../kernel/admin/delete-policy.js";
import {
  canonicalizePermissionRuleSetDefinition,
  canonicalPermissionRuleSetDefinitionBytes,
  projectPermissionRuleSetSnapshot,
  type PermissionRuleSetDefinitionV1,
  type PermissionRuleSetSnapshotV1,
  type PermissionRuleSetSummaryV1,
} from "../core/index.js";

export interface PermissionRuleSetAdminPort {
  create(input: Readonly<{
    definition: PermissionRuleSetDefinitionV1;
    idempotencyKey: string;
  }>): Promise<PermissionRuleSetSnapshotV1>;
  replace(input: Readonly<{
    ref: ExactRef<"permission-rule-set">;
    expectedRevision: number;
    definition: PermissionRuleSetDefinitionV1;
    idempotencyKey: string;
  }>): Promise<PermissionRuleSetSnapshotV1>;
  remove(input: Readonly<{
    ref: ExactRef<"permission-rule-set">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<"permission-rule-set">>;
  get(ref: ExactRef<"permission-rule-set">): Promise<PermissionRuleSetSnapshotV1>;
  list(input: Readonly<{
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<PermissionRuleSetSummaryV1>>;
}

type PermissionRuleSetFilterV1 = Readonly<{ readonly schemaVersion: 1 }>;

const KIND = "permission-rule-set" as const;
const REGISTRATION_VERSION = 1;
const DEFINITION_SCHEMA = "permission-rule-set-definition-v1";
const FILTER_SCHEMA = "permission-rule-set-filter-v1";
const SUMMARY_SCHEMA = "permission-rule-set-summary-v1";
const MAX_DEFINITION_BYTES = 262_144;
const MAX_FILTER_BYTES = 64;
const MAX_SUMMARY_BYTES = 1_024;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const FILTER_PREFIX = "prologue-permission-rule-set-filter-v1\0";
const SUMMARY_PREFIX = "prologue-permission-rule-set-summary-v1\0";
const CREATE_FIELDS_PREFIX = "prologue-permission-rule-set-create-fields-v1\0";
const REPLACE_PAYLOAD_PREFIX = "prologue-permission-rule-set-replace-payload-v1\0";
const REPLACE_FIELDS_PREFIX = "prologue-permission-rule-set-replace-fields-v1\0";
const SNAPSHOT_CODEC_ID = "admin-snapshot-permission-rule-set";

function invalid(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function corrupt(): never {
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function readExactValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) return invalid();
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !expectedKeys.includes(ownKey)) return invalid();
    }
    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return invalid();
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return invalid();
  }
}

function copyOwner(input: unknown): OwnerScope {
  const values = readExactValues(input, ["appId", "ownerSubjectId"]);
  if (typeof values[0] !== "string" || typeof values[1] !== "string") return invalid();
  const owner = Object.freeze({ appId: values[0], ownerSubjectId: values[1] });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    return invalid();
  }
  return owner;
}

function hasCallableMethod(input: unknown, key: string): boolean {
  if (typeof input !== "object" || input === null) return false;
  try {
    return typeof Reflect.get(input, key) === "function";
  } catch {
    return false;
  }
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function digest(prefix: string, bytes: Uint8Array): `sha256:${string}` {
  const prefixBytes = TEXT_ENCODER.encode(prefix);
  const framed = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  framed.set(prefixBytes, 0);
  framed.set(bytes, prefixBytes.byteLength);
  return sha256Digest(framed);
}

function makeDefinitionCodec(): AdminSnapshotCodec<
  "permission-rule-set",
  PermissionRuleSetDefinitionV1
> {
  return Object.freeze({
    kind: KIND,
    schemaVersion: DEFINITION_SCHEMA,
    maxCanonicalBytes: MAX_DEFINITION_BYTES,
    parse(input: unknown): PermissionRuleSetDefinitionV1 {
      return canonicalizePermissionRuleSetDefinition(input);
    },
    canonicalBytes(value: Readonly<PermissionRuleSetDefinitionV1>): Uint8Array {
      return new Uint8Array(canonicalPermissionRuleSetDefinitionBytes(value));
    },
  });
}

function makeSnapshotStoreCodec(
  definitionCodec: AdminSnapshotCodec<"permission-rule-set", PermissionRuleSetDefinitionV1>,
): CanonicalStoreCodec<AdminSnapshot<"permission-rule-set", PermissionRuleSetDefinitionV1>> {
  const encode = (
    input: Readonly<AdminSnapshot<"permission-rule-set", PermissionRuleSetDefinitionV1>>,
  ): Uint8Array => {
    let definition: PermissionRuleSetDefinitionV1;
    try {
      definition = canonicalizePermissionRuleSetDefinition(input.value);
    } catch {
      return corrupt();
    }
    if (!sameRef(input.ref, definition.ref) || input.state !== "active") return corrupt();
    const bytes = TEXT_ENCODER.encode(JSON.stringify({
      ref: { kind: input.ref.kind, id: input.ref.id, revision: input.ref.revision },
      owner: { appId: input.owner.appId, ownerSubjectId: input.owner.ownerSubjectId },
      state: input.state,
      fingerprint: input.fingerprint,
      value: definition,
      createdAtMs: input.createdAtMs,
      updatedAtMs: input.updatedAtMs,
    }));
    if (bytes.byteLength < 1 || bytes.byteLength > 1_048_576) return corrupt();
    return new Uint8Array(bytes);
  };
  const decode = (
    bytes: Uint8Array,
  ): Readonly<AdminSnapshot<"permission-rule-set", PermissionRuleSetDefinitionV1>> => {
    if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) return corrupt();
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      return corrupt();
    }
    let values: readonly unknown[];
    try {
      values = readExactValues(parsed, [
        "ref", "owner", "state", "fingerprint", "value", "createdAtMs", "updatedAtMs",
      ]);
    } catch {
      return corrupt();
    }
    let ref: ExactRef<"permission-rule-set">;
    let owner: OwnerScope;
    let definition: CanonicalAdminDefinition<"permission-rule-set", PermissionRuleSetDefinitionV1>;
    try {
      ref = validateExactRef(values[0], KIND);
      owner = copyOwner(values[1]);
      definition = canonicalizeAdminDefinition(values[4], definitionCodec);
    } catch {
      return corrupt();
    }
    if (
      values[2] !== "active" ||
      typeof values[3] !== "string" ||
      !DIGEST_PATTERN.test(values[3]) ||
      typeof values[5] !== "number" ||
      typeof values[6] !== "number" ||
      !sameRef(ref, definition.value.ref)
    ) return corrupt();
    let snapshot: AdminSnapshot<"permission-rule-set", PermissionRuleSetDefinitionV1>;
    try {
      snapshot = createImmutableAdminSnapshot({
        ref,
        owner,
        state: "active",
        definition,
        createdAtMs: values[5],
        updatedAtMs: values[6],
      });
    } catch {
      return corrupt();
    }
    if (snapshot.fingerprint !== values[3]) return corrupt();
    const canonical = encode(snapshot);
    if (
      canonical.byteLength !== bytes.byteLength ||
      canonical.some((value, index) => value !== bytes[index])
    ) return corrupt();
    return snapshot;
  };
  return Object.freeze({
    codecId: SNAPSHOT_CODEC_ID,
    codecVersion: 1 as const,
    encode,
    decode,
  });
}

function parseFilter(input: unknown): PermissionRuleSetFilterV1 {
  const values = readExactValues(input, ["schemaVersion"]);
  if (values[0] !== 1) return invalid();
  return Object.freeze({ schemaVersion: 1 as const });
}

function projectSummary(
  snapshot: Readonly<AdminSnapshot<"permission-rule-set", PermissionRuleSetDefinitionV1>>,
): PermissionRuleSetSummaryV1 {
  let projected: PermissionRuleSetSnapshotV1;
  try {
    projected = projectPermissionRuleSetSnapshot(snapshot);
  } catch {
    return corrupt();
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: projected.ref,
    ruleCount: projected.rules.length,
    fingerprint: projected.fingerprint,
    updatedAtMs: projected.updatedAtMs,
  });
}

function summaryBytes(summary: Readonly<PermissionRuleSetSummaryV1>): Uint8Array {
  const values = readExactValues(summary, ["schemaVersion", "ref", "ruleCount", "fingerprint", "updatedAtMs"]);
  let ref: ExactRef<"permission-rule-set">;
  try {
    ref = validateExactRef(values[1], KIND);
  } catch {
    return invalid();
  }
  if (
    values[0] !== 1 ||
    typeof values[2] !== "number" ||
    !Number.isInteger(values[2]) ||
    values[2] < 0 ||
    values[2] > 1_024 ||
    typeof values[3] !== "string" ||
    !DIGEST_PATTERN.test(values[3]) ||
    typeof values[4] !== "number" ||
    !Number.isSafeInteger(values[4]) ||
    values[4] < 0
  ) return invalid();
  const bytes = TEXT_ENCODER.encode(SUMMARY_PREFIX + JSON.stringify({
    schemaVersion: 1,
    ref: { kind: ref.kind, id: ref.id, revision: ref.revision },
    ruleCount: values[2],
    fingerprint: values[3],
    updatedAtMs: values[4],
  }));
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_SUMMARY_BYTES) return invalid();
  return bytes;
}

function makeQueryCodec(): AdminQueryCodec<
  "permission-rule-set",
  PermissionRuleSetDefinitionV1,
  PermissionRuleSetFilterV1,
  PermissionRuleSetSummaryV1
> {
  return Object.freeze({
    kind: KIND,
    filterSchemaVersion: FILTER_SCHEMA,
    summarySchemaVersion: SUMMARY_SCHEMA,
    maxCanonicalFilterBytes: MAX_FILTER_BYTES,
    maxCanonicalSummaryBytes: MAX_SUMMARY_BYTES,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    parseFilter,
    canonicalFilterBytes(filter: Readonly<PermissionRuleSetFilterV1>): Uint8Array {
      const canonical = parseFilter(filter);
      const bytes = TEXT_ENCODER.encode(FILTER_PREFIX + JSON.stringify(canonical));
      if (bytes.byteLength > MAX_FILTER_BYTES) return invalid();
      return bytes;
    },
    matches(): boolean {
      return true;
    },
    projectSummary,
    canonicalSummaryBytes: summaryBytes,
  });
}

function projectStored(
  snapshot: AdminSnapshot<"permission-rule-set", PermissionRuleSetDefinitionV1>,
): PermissionRuleSetSnapshotV1 {
  try {
    return projectPermissionRuleSetSnapshot(snapshot);
  } catch {
    return corrupt();
  }
}

export function createPermissionRuleSetAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  referenceTruth: AdminReferenceTruthAdapter<
    "permission-rule-set",
    PermissionRuleSetDefinitionV1
  >;
}>): PermissionRuleSetAdminPort {
  const values = readExactValues(input, ["owner", "store", "clock", "referenceTruth"]);
  const owner = copyOwner(values[0]);
  const store = values[1];
  const clock = values[2];
  const referenceTruth = values[3];
  if (
    !hasCallableMethod(store, "get") ||
    !hasCallableMethod(store, "list") ||
    !hasCallableMethod(store, "commit") ||
    !hasCallableMethod(clock, "now") ||
    !hasCallableMethod(referenceTruth, "inspect") ||
    !hasCallableMethod(referenceTruth, "commitTombstone")
  ) return invalid();
  const atomicStore = store as AtomicStorePort;
  const clockPort = clock as ClockPort;
  const definitionCodec = makeDefinitionCodec();
  const snapshotCodec = makeSnapshotStoreCodec(definitionCodec);
  const tombstoneCodec = createAdminTombstoneCodec(KIND);
  const storedRecordCodec = createAdminStoredRecordCodec({
    kind: KIND,
    registrationVersion: REGISTRATION_VERSION,
    snapshotCodec,
    tombstoneCodec,
  });
  const ledger = createAdminMutationLedger({ owner, store: atomicStore });
  const mutation = createAdminMutationService({
    owner,
    resourceKind: KIND,
    deletePolicy: "revoke_on_next_use",
    ledger,
    store: atomicStore,
    clock: clockPort,
    storedRecordCodec,
  });
  const query = createAdminQueryService({
    owner,
    store: atomicStore,
    storedRecordCodec,
    queryCodec: makeQueryCodec(),
  });
  const deletion = createAdminDeleteService({
    owner,
    resourceKind: KIND,
    deleteCapability: "enabled",
    deletePolicy: "revoke_on_next_use",
    ledger,
    store: atomicStore,
    storedRecordCodec,
    referenceTruth: referenceTruth as AdminReferenceTruthAdapter<
      "permission-rule-set",
      PermissionRuleSetDefinitionV1
    >,
  });

  const create: PermissionRuleSetAdminPort["create"] = async (raw) => {
    const createValues = readExactValues(raw, ["definition", "idempotencyKey"]);
    if (typeof createValues[1] !== "string") return invalid();
    const definition = canonicalizePermissionRuleSetDefinition(createValues[0]);
    if (definition.ref.revision !== 1) return invalid();
    const createDefinitionBytes = canonicalPermissionRuleSetDefinitionBytes(definition);
    const canonical = canonicalizeAdminDefinition(definition, definitionCodec);
    const receipt = await mutation.create({
      resourceId: definition.ref.id,
      definition: canonical,
      changedFieldsDigest: digest(CREATE_FIELDS_PREFIX, createDefinitionBytes),
      idempotencyKey: createValues[1],
    });
    return projectStored(receipt.snapshot);
  };

  const replace: PermissionRuleSetAdminPort["replace"] = async (raw) => {
    const replaceValues = readExactValues(raw, ["ref", "expectedRevision", "definition", "idempotencyKey"]);
    let ref: ExactRef<"permission-rule-set">;
    try {
      ref = validateExactRef(replaceValues[0], KIND);
    } catch {
      return invalid();
    }
    const expectedRevision = replaceValues[1];
    const definition = canonicalizePermissionRuleSetDefinition(replaceValues[2]);
    if (
      typeof expectedRevision !== "number" ||
      !Number.isInteger(expectedRevision) ||
      expectedRevision < 1 ||
      expectedRevision >= 2_147_483_647 ||
      ref.revision !== expectedRevision ||
      definition.ref.id !== ref.id ||
      definition.ref.revision !== expectedRevision + 1 ||
      typeof replaceValues[3] !== "string"
    ) return invalid();
    const replaceDefinitionBytes = canonicalPermissionRuleSetDefinitionBytes(definition);
    const canonical = canonicalizeAdminDefinition(definition, definitionCodec);
    const receipt = await mutation.update({
      ref,
      expectedRevision,
      typedPayloadFingerprint: digest(REPLACE_PAYLOAD_PREFIX, replaceDefinitionBytes),
      changedFieldsDigest: digest(REPLACE_FIELDS_PREFIX, canonicalPermissionRuleSetDefinitionBytes(definition)),
      idempotencyKey: replaceValues[3],
      async prepareNextDefinition(current) {
        if (!sameRef(current.value.ref, ref)) {
          return Object.freeze({
            outcome: "rejected" as const,
            error: createAdminError({ code: "REVISION_CONFLICT", kind: KIND, ref, currentRevision: current.ref.revision }),
          });
        }
        return Object.freeze({ outcome: "ready" as const, definition: canonical });
      },
    });
    return projectStored(receipt.snapshot);
  };

  const remove: PermissionRuleSetAdminPort["remove"] = async (raw) => {
    const removeValues = readExactValues(raw, ["ref", "expectedRevision", "idempotencyKey"]);
    let ref: ExactRef<"permission-rule-set">;
    try {
      ref = validateExactRef(removeValues[0], KIND);
    } catch {
      return invalid();
    }
    if (
      typeof removeValues[1] !== "number" ||
      !Number.isInteger(removeValues[1]) ||
      ref.revision !== removeValues[1] ||
      typeof removeValues[2] !== "string"
    ) return invalid();
    return deletion.delete({ ref, expectedRevision: removeValues[1], idempotencyKey: removeValues[2] });
  };

  const get: PermissionRuleSetAdminPort["get"] = async (ref) => projectStored(await query.get(ref));

  const list: PermissionRuleSetAdminPort["list"] = async (raw) => {
    let ownKeys: readonly PropertyKey[];
    try {
      ownKeys = typeof raw === "object" && raw !== null
        ? Reflect.ownKeys(raw)
        : Object.freeze([]);
    } catch {
      return invalid();
    }
    const hasCursor = ownKeys.includes("cursor");
    const listValues = readExactValues(raw, hasCursor ? ["limit", "cursor"] : ["limit"]);
    if (typeof listValues[0] !== "number" || (hasCursor && typeof listValues[1] !== "string")) {
      return invalid();
    }
    const filter = Object.freeze({ schemaVersion: 1 as const });
    return hasCursor
      ? query.list({ filter, limit: listValues[0], cursor: listValues[1] as string })
      : query.list({ filter, limit: listValues[0] });
  };

  return Object.freeze({ create, replace, remove, get, list });
}
