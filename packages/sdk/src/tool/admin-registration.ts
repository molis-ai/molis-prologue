import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  ClockPort,
} from "../host/contract.js";
import type { ExactRef, OwnerScope } from "../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../kernel/identity.js";
import { encodeCanonicalJsonValueV1 } from "../kernel/canonical-json.js";
import { sha256Digest } from "../kernel/sha256.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import { createAdminError } from "../kernel/admin/errors.js";
import { validateExactRef } from "../kernel/admin/exact-ref.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
  type CanonicalAdminDefinition,
} from "../kernel/admin/snapshot.js";
import {
  createAdminMutationLedger,
  createAdminMutationService,
} from "../kernel/admin/mutation-service.js";
import {
  createAdminFreezeService,
  type AdminFreezeService,
} from "../kernel/admin/freeze-service.js";
import {
  createAdminStoredRecordCodec,
  type AdminStoredRecord,
} from "../kernel/admin/stored-record.js";
import { createAdminTombstoneCodec } from "../kernel/admin/tombstone.js";
import {
  createAdminQueryService,
  type AdminQueryCodec,
} from "../kernel/admin/queries.js";
import { createAdminDeleteService } from "../kernel/admin/delete-service.js";
import { createNoActiveReferenceTruthAdapter } from "../kernel/admin/no-active-reference.js";
import {
  canonicalizeToolManifest,
  type CanonicalToolManifestV1,
  type CapabilityDescriptor,
  type EffectClass,
} from "./domain/tool-manifest.js";
import {
  TOOL_KIND,
  type ToolAdminPort,
  type ToolCapabilityKind,
  type ToolCatalogFilterV1,
  type ToolCatalogSummaryV1,
} from "./ports/tool-admin.js";

const KIND = TOOL_KIND;
const REGISTRATION_VERSION = 1;
const DEFINITION_SCHEMA = "tool-definition-v1";
const FILTER_SCHEMA = "tool-filter-v1";
const SUMMARY_SCHEMA = "tool-summary-v1";
const SNAPSHOT_CODEC_ID = "admin-snapshot-tool";
const MAX_DEFINITION_BYTES = 1_048_576;
const MAX_FILTER_BYTES = 65_536;
const MAX_SUMMARY_BYTES = 524_288;
const MAX_SNAPSHOT_BYTES = 1_048_576;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const FILTER_PREFIX = "prologue-tool-filter-v1\0";
const SUMMARY_PREFIX = "prologue-tool-summary-v1\0";
const CREATE_FIELDS_PREFIX = "prologue-tool-create-fields-v1\0";
const UPDATE_PAYLOAD_PREFIX = "prologue-tool-update-payload-v1\0";
const UPDATE_FIELDS_PREFIX = "prologue-tool-update-fields-v1\0";
const STORE_PREFIX = "prologue-tool-manifest-store-v1\0";
const STORE_LIMITS = Object.freeze({
  maxDepth: 32,
  maxNodes: 65536,
  maxObjectProperties: 4096,
  maxArrayItems: 1024,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 1048576,
});
const TOOL_NO_ACTIVE_REFERENCE_DECLARATION = Object.freeze({
  schemaVersion: 1 as const,
  kind: KIND,
  registrationVersion: REGISTRATION_VERSION,
  contractId: "CTR-ITEM-14-002",
  activeReferenceCreatePaths: "none" as const,
});
const SNAPSHOT_JSON_KEYS = Object.freeze([
  "ref",
  "owner",
  "state",
  "fingerprint",
  "value",
  "createdAtMs",
  "updatedAtMs",
] as const);
const EFFECT_CLASSES = Object.freeze([
  "safe_read",
  "mutating_local",
  "mutating_external",
  "user_visible_effect",
  "unknown",
] as const satisfies readonly EffectClass[]);
const CAPABILITY_KINDS = Object.freeze([
  "path",
  "process",
  "network",
  "tool",
] as const satisfies readonly ToolCapabilityKind[]);

function invalid(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function corrupt(): never {
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function contractMismatch(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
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

function readClosedOptional(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): ReadonlyMap<string, unknown> {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const allowed = new Set<string>([...required, ...optional]);
    const ownKeys = Reflect.ownKeys(input);
    const values = new Map<string, unknown>();
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !allowed.has(ownKey)) return invalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return invalid();
      values.set(ownKey, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return invalid();
    }
    return values;
  } catch {
    return invalid();
  }
}

function readClosedArray(value: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
    const lengthDescriptor = Reflect.getOwnPropertyDescriptor(value, "length");
    if (
      lengthDescriptor === undefined ||
      !("value" in lengthDescriptor) ||
      typeof lengthDescriptor.value !== "number" ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== length + 1) return undefined;
    const items: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Reflect.getOwnPropertyDescriptor(value, String(index));
      if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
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

function prefixJson(prefix: string, value: unknown, maximum: number): Uint8Array {
  const bytes = TEXT_ENCODER.encode(prefix + JSON.stringify(value));
  if (bytes.byteLength < 1 || bytes.byteLength > maximum) return invalid();
  return new Uint8Array(bytes);
}

function projectCompiledSchema(schema: CanonicalToolManifestV1["inputSchema"]): unknown {
  const metrics = schema.metrics;
  return {
    schemaDialect: schema.schemaDialect,
    schema: schema.schema,
    schemaCanonicalJson: schema.schemaCanonicalJson,
    schemaFingerprint: schema.schemaFingerprint,
    metrics: {
      canonicalBytes: metrics.canonicalBytes,
      maxDepth: metrics.maxDepth,
      nodeCount: metrics.nodeCount,
      propertyDeclarationCount: metrics.propertyDeclarationCount,
      maxRefHops: metrics.maxRefHops,
    },
  };
}

function projectCapability(capability: CapabilityDescriptor): unknown {
  return { kind: capability.kind, operation: capability.operation };
}

function projectManifest(manifest: CanonicalToolManifestV1): unknown {
  return {
    schemaVersion: 1,
    id: manifest.id,
    semanticVersion: manifest.semanticVersion,
    title: manifest.title,
    inputSchema: projectCompiledSchema(manifest.inputSchema),
    outputSchema: projectCompiledSchema(manifest.outputSchema),
    effectClass: manifest.effectClass,
    timeoutMs: manifest.timeoutMs,
    concurrency: { kind: manifest.concurrency.kind },
    requiredCapabilities: manifest.requiredCapabilities.map(projectCapability),
    implementationKey: manifest.implementationKey,
    implementationFingerprint: manifest.implementationFingerprint,
  };
}

function parseDefinition(input: unknown): CanonicalToolManifestV1 {
  const result = canonicalizeToolManifest(input);
  if (result.status !== "valid") {
    throw result.error;
  }
  return result.value;
}

function definitionBytes(value: Readonly<CanonicalToolManifestV1>): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: projectManifest(value),
    limits: STORE_LIMITS,
  });
  if (encoded.status !== "valid") return contractMismatch();
  const prefixBytes = TEXT_ENCODER.encode(STORE_PREFIX);
  const out = new Uint8Array(prefixBytes.byteLength + encoded.bytes.byteLength);
  out.set(prefixBytes, 0);
  out.set(encoded.bytes, prefixBytes.byteLength);
  return out;
}

function makeDefinitionCodec(): AdminSnapshotCodec<"tool", CanonicalToolManifestV1> {
  return Object.freeze({
    kind: KIND,
    schemaVersion: DEFINITION_SCHEMA,
    maxCanonicalBytes: MAX_DEFINITION_BYTES,
    parse: parseDefinition,
    canonicalBytes(value: Readonly<CanonicalToolManifestV1>): Uint8Array {
      return definitionBytes(value);
    },
  });
}

function makeSnapshotStoreCodec(
  definitionCodec: AdminSnapshotCodec<"tool", CanonicalToolManifestV1>,
): CanonicalStoreCodec<AdminSnapshot<"tool", CanonicalToolManifestV1>> {
  const encode = (
    input: Readonly<AdminSnapshot<"tool", CanonicalToolManifestV1>>,
  ): Uint8Array => {
    let definition: CanonicalToolManifestV1;
    try {
      definition = parseDefinition(input.value);
    } catch {
      return corrupt();
    }
    if (input.ref.kind !== KIND || input.state !== "active") return corrupt();
    if (input.ref.id !== definition.id) return corrupt();
    const bytes = TEXT_ENCODER.encode(JSON.stringify({
      ref: { kind: input.ref.kind, id: input.ref.id, revision: input.ref.revision },
      owner: { appId: input.owner.appId, ownerSubjectId: input.owner.ownerSubjectId },
      state: input.state,
      fingerprint: input.fingerprint,
      value: projectManifest(definition),
      createdAtMs: input.createdAtMs,
      updatedAtMs: input.updatedAtMs,
    }));
    if (bytes.byteLength < 1 || bytes.byteLength > MAX_SNAPSHOT_BYTES) return corrupt();
    return new Uint8Array(bytes);
  };

  const decode = (
    bytes: Uint8Array,
  ): Readonly<AdminSnapshot<"tool", CanonicalToolManifestV1>> => {
    if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) return corrupt();
    let parsed: unknown;
    try {
      parsed = JSON.parse(TEXT_DECODER.decode(bytes));
    } catch {
      return corrupt();
    }
    let values: readonly unknown[];
    try {
      values = readExactValues(parsed, SNAPSHOT_JSON_KEYS);
    } catch {
      return corrupt();
    }
    let ref: ExactRef<"tool">;
    let owner: OwnerScope;
    let definition: CanonicalAdminDefinition<"tool", CanonicalToolManifestV1>;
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
      !sameRef(ref, Object.freeze({ kind: KIND, id: definition.value.id, revision: ref.revision }))
    ) {
      return corrupt();
    }
    let snapshot: AdminSnapshot<"tool", CanonicalToolManifestV1>;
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
    ) {
      return corrupt();
    }
    return snapshot;
  };

  return Object.freeze({
    codecId: SNAPSHOT_CODEC_ID,
    codecVersion: 1 as const,
    encode,
    decode,
  });
}

function decodeUniqueSorted<T extends string>(
  value: unknown,
  allowed: readonly T[],
  maximum: number,
): readonly T[] {
  const items = readClosedArray(value);
  if (items === undefined || items.length > maximum) return invalid();
  const decoded: T[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item !== "string" || !(allowed as readonly string[]).includes(item)) return invalid();
    if (seen.has(item)) return invalid();
    seen.add(item);
    decoded.push(item as T);
  }
  for (let index = 1; index < decoded.length; index += 1) {
    const previous = decoded[index - 1];
    const current = decoded[index];
    if (previous === undefined || current === undefined || previous >= current) return invalid();
  }
  return Object.freeze(decoded);
}

function parseFilter(input: unknown): ToolCatalogFilterV1 {
  const values = readClosedOptional(input, ["schemaVersion"], ["effectClasses", "requiredCapabilityKinds"]);
  if (values.get("schemaVersion") !== 1) return invalid();
  const filter: {
    schemaVersion: 1;
    effectClasses?: readonly EffectClass[];
    requiredCapabilityKinds?: readonly ToolCapabilityKind[];
  } = { schemaVersion: 1 };
  if (values.has("effectClasses")) {
    const effectClasses = decodeUniqueSorted(values.get("effectClasses"), EFFECT_CLASSES, 5);
    if (effectClasses.length > 0) filter.effectClasses = effectClasses;
  }
  if (values.has("requiredCapabilityKinds")) {
    const requiredCapabilityKinds = decodeUniqueSorted(
      values.get("requiredCapabilityKinds"),
      CAPABILITY_KINDS,
      4,
    );
    if (requiredCapabilityKinds.length > 0) {
      filter.requiredCapabilityKinds = requiredCapabilityKinds;
    }
  }
  return Object.freeze(filter);
}

function projectSummary(
  snapshot: Readonly<AdminSnapshot<"tool", CanonicalToolManifestV1>>,
): ToolCatalogSummaryV1 {
  let definition: CanonicalToolManifestV1;
  try {
    definition = parseDefinition(snapshot.value);
  } catch {
    return corrupt();
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({
      kind: snapshot.ref.kind,
      id: snapshot.ref.id,
      revision: snapshot.ref.revision,
    }),
    manifest: definition,
    updatedAtMs: snapshot.updatedAtMs,
  });
}

function summaryBytes(summary: Readonly<ToolCatalogSummaryV1>): Uint8Array {
  const values = readExactValues(summary, ["schemaVersion", "ref", "manifest", "updatedAtMs"]);
  let ref: ExactRef<"tool">;
  let definition: CanonicalToolManifestV1;
  try {
    ref = validateExactRef(values[1], KIND);
    definition = parseDefinition(values[2]);
  } catch {
    return invalid();
  }
  if (values[0] !== 1 || typeof values[3] !== "number" || !Number.isSafeInteger(values[3]) || values[3] < 0) {
    return invalid();
  }
  return prefixJson(SUMMARY_PREFIX, {
    schemaVersion: 1,
    ref: { kind: ref.kind, id: ref.id, revision: ref.revision },
    manifest: projectManifest(definition),
    updatedAtMs: values[3],
  }, MAX_SUMMARY_BYTES);
}

function makeQueryCodec(): AdminQueryCodec<
  "tool",
  CanonicalToolManifestV1,
  ToolCatalogFilterV1,
  ToolCatalogSummaryV1
> {
  return Object.freeze({
    kind: KIND,
    filterSchemaVersion: FILTER_SCHEMA,
    summarySchemaVersion: SUMMARY_SCHEMA,
    maxCanonicalFilterBytes: MAX_FILTER_BYTES,
    maxCanonicalSummaryBytes: MAX_SUMMARY_BYTES,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    parseFilter,
    canonicalFilterBytes(filter: Readonly<ToolCatalogFilterV1>): Uint8Array {
      const canonical = parseFilter(filter);
      const body: {
        schemaVersion: 1;
        effectClasses?: readonly EffectClass[];
        requiredCapabilityKinds?: readonly ToolCapabilityKind[];
      } = { schemaVersion: 1 };
      if (canonical.effectClasses !== undefined) body.effectClasses = canonical.effectClasses;
      if (canonical.requiredCapabilityKinds !== undefined) {
        body.requiredCapabilityKinds = canonical.requiredCapabilityKinds;
      }
      return prefixJson(FILTER_PREFIX, body, MAX_FILTER_BYTES);
    },
    matches(
      snapshot: Readonly<AdminSnapshot<"tool", CanonicalToolManifestV1>>,
      filter: Readonly<ToolCatalogFilterV1>,
    ): boolean {
      const effectClasses = filter.effectClasses;
      if (effectClasses !== undefined && effectClasses.length > 0) {
        if (!effectClasses.includes(snapshot.value.effectClass)) return false;
      }
      const required = filter.requiredCapabilityKinds;
      if (required !== undefined && required.length > 0) {
        const present = new Set(snapshot.value.requiredCapabilities.map((item) => item.kind));
        for (const kind of required) {
          if (!present.has(kind)) return false;
        }
      }
      return true;
    },
    projectSummary,
    canonicalSummaryBytes: summaryBytes,
  });
}

function readRegistrationDeps(input: unknown): Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}> {
  const values = readExactValues(input, ["owner", "store", "clock"]);
  const owner = copyOwner(values[0]);
  const store = values[1];
  const clock = values[2];
  if (
    !hasCallableMethod(store, "get") ||
    !hasCallableMethod(store, "list") ||
    !hasCallableMethod(store, "commit") ||
    !hasCallableMethod(clock, "now")
  ) {
    return invalid();
  }
  return Object.freeze({
    owner,
    store: store as AtomicStorePort,
    clock: clock as ClockPort,
  });
}

function createToolStoredRecordCodec(): CanonicalStoreCodec<
  AdminStoredRecord<"tool", CanonicalToolManifestV1>
> {
  const definitionCodec = makeDefinitionCodec();
  const snapshotCodec = makeSnapshotStoreCodec(definitionCodec);
  const tombstoneCodec = createAdminTombstoneCodec(KIND);
  return createAdminStoredRecordCodec({
    kind: KIND,
    registrationVersion: REGISTRATION_VERSION,
    snapshotCodec,
    tombstoneCodec,
  });
}

export function createToolFreezeService(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): AdminFreezeService<"tool", CanonicalToolManifestV1> {
  const deps = readRegistrationDeps(input);
  return createAdminFreezeService({
    owner: deps.owner,
    resourceKind: KIND,
    deletePolicy: "revoke_on_next_use",
    store: deps.store,
    clock: deps.clock,
    storedRecordCodec: createToolStoredRecordCodec(),
  });
}

export function createToolAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): ToolAdminPort {
  const deps = readRegistrationDeps(input);
  const definitionCodec = makeDefinitionCodec();
  const storedRecordCodec = createToolStoredRecordCodec();
  const ledger = createAdminMutationLedger({ owner: deps.owner, store: deps.store });
  const mutation = createAdminMutationService({
    owner: deps.owner,
    resourceKind: KIND,
    deletePolicy: "revoke_on_next_use",
    ledger,
    store: deps.store,
    clock: deps.clock,
    storedRecordCodec,
    stateProjection: Object.freeze({
      projectState: (): "active" => "active",
    }),
  });
  const query = createAdminQueryService({
    owner: deps.owner,
    store: deps.store,
    storedRecordCodec,
    queryCodec: makeQueryCodec(),
  });
  const referenceTruth = createNoActiveReferenceTruthAdapter<"tool", CanonicalToolManifestV1>({
    owner: deps.owner,
    store: deps.store,
    declaration: TOOL_NO_ACTIVE_REFERENCE_DECLARATION,
  });
  const deletion = createAdminDeleteService({
    owner: deps.owner,
    resourceKind: KIND,
    deleteCapability: "enabled",
    deletePolicy: "revoke_on_next_use",
    ledger,
    store: deps.store,
    storedRecordCodec,
    referenceTruth,
  });

  const create: ToolAdminPort["create"] = async (raw) => {
    const values = readExactValues(raw, ["definition", "idempotencyKey"]);
    if (typeof values[1] !== "string") return invalid();
    const canonical = canonicalizeAdminDefinition(values[0], definitionCodec);
    const bytes = definitionBytes(canonical.value);
    const receipt = await mutation.create({
      resourceId: canonical.value.id,
      definition: canonical,
      changedFieldsDigest: digest(CREATE_FIELDS_PREFIX, bytes),
      idempotencyKey: values[1],
    });
    return receipt.snapshot;
  };

  const update: ToolAdminPort["update"] = async (raw) => {
    const values = readExactValues(raw, ["ref", "expectedRevision", "definition", "idempotencyKey"]);
    let ref: ExactRef<"tool">;
    try {
      ref = validateExactRef(values[0], KIND);
    } catch {
      return invalid();
    }
    const expectedRevision = values[1];
    if (
      typeof expectedRevision !== "number" ||
      !Number.isInteger(expectedRevision) ||
      expectedRevision < 1 ||
      expectedRevision >= 2_147_483_647 ||
      ref.revision !== expectedRevision ||
      typeof values[3] !== "string"
    ) {
      return invalid();
    }
    const canonical = canonicalizeAdminDefinition(values[2], definitionCodec);
    if (canonical.value.id !== ref.id) return invalid();
    const bytes = definitionBytes(canonical.value);
    const receipt = await mutation.update({
      ref,
      expectedRevision,
      typedPayloadFingerprint: digest(UPDATE_PAYLOAD_PREFIX, bytes),
      changedFieldsDigest: digest(UPDATE_FIELDS_PREFIX, bytes),
      idempotencyKey: values[3],
      async prepareNextDefinition(current) {
        if (current.ref.id !== ref.id) {
          return Object.freeze({
            outcome: "rejected" as const,
            error: createAdminError({
              code: "REVISION_CONFLICT",
              kind: KIND,
              ref,
              currentRevision: current.ref.revision,
            }),
          });
        }
        return Object.freeze({ outcome: "ready" as const, definition: canonical });
      },
    });
    return receipt.snapshot;
  };

  const remove: ToolAdminPort["delete"] = async (raw) => {
    const values = readExactValues(raw, ["ref", "expectedRevision", "idempotencyKey"]);
    let ref: ExactRef<"tool">;
    try {
      ref = validateExactRef(values[0], KIND);
    } catch {
      return invalid();
    }
    if (
      typeof values[1] !== "number" ||
      !Number.isInteger(values[1]) ||
      ref.revision !== values[1] ||
      typeof values[2] !== "string"
    ) {
      return invalid();
    }
    return deletion.delete({
      ref,
      expectedRevision: values[1],
      idempotencyKey: values[2],
    });
  };

  const get: ToolAdminPort["get"] = async (ref) => query.get(ref);

  const list: ToolAdminPort["list"] = async (raw) => {
    let ownKeys: readonly PropertyKey[];
    try {
      ownKeys = typeof raw === "object" && raw !== null ? Reflect.ownKeys(raw) : Object.freeze([]);
    } catch {
      return invalid();
    }
    const hasCursor = ownKeys.includes("cursor");
    const values = readExactValues(raw, hasCursor ? ["filter", "limit", "cursor"] : ["filter", "limit"]);
    if (typeof values[1] !== "number" || (hasCursor && typeof values[2] !== "string")) {
      return invalid();
    }
    const filter = parseFilter(values[0]);
    return hasCursor
      ? query.list({ filter, limit: values[1], cursor: values[2] as string })
      : query.list({ filter, limit: values[1] });
  };

  return Object.freeze({ create, update, delete: remove, get, list });
}
