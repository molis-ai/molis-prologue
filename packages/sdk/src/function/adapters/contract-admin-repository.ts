import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  ClockPort,
  StablePage,
} from "../../host/contract.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import type { AdminReferenceTruthAdapter } from "../../kernel/admin/delete-policy.js";
import { createAdminError } from "../../kernel/admin/errors.js";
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
  type AdminMutationService,
} from "../../kernel/admin/mutation-service.js";
import {
  createAdminQueryService,
  type AdminQueryCodec,
  type AdminQueryService,
} from "../../kernel/admin/queries.js";
import { createAdminDeleteService, type AdminDeleteService } from "../../kernel/admin/delete-service.js";
import {
  createAdminStoredRecordCodec,
  type AdminStoredRecord,
} from "../../kernel/admin/stored-record.js";
import { createAdminTombstoneCodec } from "../../kernel/admin/tombstone.js";
import { sha256Digest } from "../../kernel/sha256.js";
import {
  compileContractDefinitionV1,
  type CompiledContractDefinitionV1,
  type ContractDefinition,
  type ContractSnapshot,
} from "../core/domain/contract.js";
import type {
  ContractRepositoryDeleteResultV1,
  ContractRepositoryFilterV1,
  ContractRepositoryPortV1,
  ContractRepositoryWriteResultV1,
  ContractStoredDefinitionV1,
} from "../core/ports/contract-repository.js";

type ContractReferenceTruthPortV1 =
  AdminReferenceTruthAdapter<"contract", ContractStoredDefinitionV1>;

const KIND = "contract" as const;
const REGISTRATION_VERSION = 1;
const DEFINITION_SCHEMA_VERSION = "contract-admin-definition-v1";
const SNAPSHOT_CODEC_ID = "contract-admin-snapshot";
const DEFINITION_PREFIX = "prologue-contract-admin-definition-v1\0";
const SNAPSHOT_PREFIX = "prologue-contract-admin-snapshot-record-v1\0";
const PATCH_PREFIX = "prologue-contract-admin-patch-v1\0";
const CREATE_CHANGED_FIELDS =
  'prologue-contract-admin-changed-fields-v1\0["contractId","direction","schemaDialect","schema","semanticValidator","limits"]';
const UPDATE_CHANGED_FIELDS =
  'prologue-contract-admin-changed-fields-v1\0["direction","schemaDialect","schema","semanticValidator","limits"]';
const MAX_DEFINITION_BYTES = 524_288;
const MAX_FILTER_BYTES = 512;
const MAX_SUMMARY_BYTES = 524_288;
const DELETE_POLICY = "deny_while_referenced" as const;
const FACTORY_KEYS = Object.freeze(["owner", "store", "clock", "referenceTruth"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const CREATE_INPUT_KEYS = Object.freeze(["resourceId", "compiled", "idempotencyKey"] as const);
const UPDATE_INPUT_KEYS = Object.freeze([
  "ref",
  "expectedRevision",
  "replacement",
  "idempotencyKey",
] as const);
const DELETE_INPUT_KEYS = Object.freeze(["ref", "expectedRevision", "idempotencyKey"] as const);
const LIST_REQUIRED_KEYS = Object.freeze(["filter", "limit"] as const);
const LIST_OPTIONAL_KEYS = Object.freeze(["cursor"] as const);
const FILTER_KEYS = Object.freeze(["schemaVersion", "direction"] as const);
const STORED_KEYS = Object.freeze(["schemaVersion", "compiled"] as const);
const HEADER_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "id",
  "revision",
  "appId",
  "ownerSubjectId",
  "state",
  "fingerprint",
  "createdAtMs",
  "updatedAtMs",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

const CREATE_CHANGED_FIELDS_DIGEST = sha256Digest(textEncoder.encode(CREATE_CHANGED_FIELDS));
const UPDATE_CHANGED_FIELDS_DIGEST = sha256Digest(textEncoder.encode(UPDATE_CHANGED_FIELDS));

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function rejectContract(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function utf8(value: string): Uint8Array {
  return textEncoder.encode(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const length = bytes.byteLength;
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

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function copyBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes);
}

function readFrame(
  source: Uint8Array,
  offset: number,
): Readonly<{ bytes: Uint8Array; next: number }> | undefined {
  if (offset + 4 > source.byteLength) {
    return undefined;
  }
  const length =
    ((source[offset] ?? 0) << 24) |
    ((source[offset + 1] ?? 0) << 16) |
    ((source[offset + 2] ?? 0) << 8) |
    (source[offset + 3] ?? 0);
  const start = offset + 4;
  const end = start + length;
  if (length < 0 || end > source.byteLength) {
    return undefined;
  }
  return { bytes: source.subarray(start, end), next: end };
}

function hasExactStringKeys(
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

function readClosedDataValues(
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
    if (!hasExactStringKeys(ownKeys, expectedKeys)) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readClosedDataValuesAllowNull(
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
    if (!hasExactStringKeys(ownKeys, expectedKeys)) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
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

function readClosedOptional(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): Readonly<{ values: Record<string, unknown>; present: Record<string, boolean> }> | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    const allowed = new Set<string>([...required, ...optional]);
    if (ownKeys.length < required.length || ownKeys.length > required.length + optional.length) {
      return undefined;
    }
    const values: Record<string, unknown> = {};
    const present: Record<string, boolean> = {};
    for (const key of ownKeys) {
      if (typeof key !== "string" || !allowed.has(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      values[key] = descriptor.value;
      present[key] = true;
    }
    for (const key of required) {
      if (!present[key]) {
        return undefined;
      }
    }
    return Object.freeze({ values, present });
  } catch {
    return undefined;
  }
}

function freezeOwner(owner: OwnerScope): OwnerScope {
  return Object.freeze({
    appId: owner.appId,
    ownerSubjectId: owner.ownerSubjectId,
  });
}

function freezeRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function decodeRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(input, expectedKind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function decodeFrozenRef<K extends string>(
  input: unknown,
  expectedKind: K,
): ExactRef<K> | undefined {
  if (typeof input !== "object" || input === null || !Object.isFrozen(input)) {
    return undefined;
  }
  return decodeRef(input, expectedKind);
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isSafeId(value: unknown): value is string {
  return typeof value === "string" &&
    textEncoder.encode(value).byteLength >= 1 &&
    textEncoder.encode(value).byteLength <= 256;
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

function isIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" &&
    textEncoder.encode(value).byteLength >= 1 &&
    textEncoder.encode(value).byteLength <= 64 &&
    /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/.test(value);
}

function definitionCanonicalBytes(compiled: CompiledContractDefinitionV1): Uint8Array {
  return concatBytes([
    utf8(DEFINITION_PREFIX),
    frame(utf8(compiled.definitionCanonicalJson)),
  ]);
}

function patchFingerprintOf(compiled: CompiledContractDefinitionV1): `sha256:${string}` {
  return sha256Digest(concatBytes([
    utf8(PATCH_PREFIX),
    frame(utf8(compiled.definitionCanonicalJson)),
  ]));
}

/**
 * Compiler returns null-prototype frozen graphs. ITEM-06 canonicalizeAdminDefinition
 * copySafeValue only accepts ordinary Object.prototype / Array.prototype containers.
 * Rebuild a plain JSON data graph before Admin codecs see it.
 */
function toPlainJson(value: unknown): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      out.push(toPlainJson(item));
    }
    return out;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object)) {
      out[key] = toPlainJson((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return rejectContract();
}

function deepFreezeDefinition(definition: ContractDefinition): ContractDefinition {
  const plain = toPlainJson(definition) as ContractDefinition;
  const limits = Object.freeze({ ...plain.limits });
  const schema = Object.freeze(
    toPlainJson(plain.schema) as ContractDefinition["schema"],
  );
  if (plain.semanticValidator !== undefined) {
    return Object.freeze({
      contractId: plain.contractId,
      direction: plain.direction,
      schemaDialect: plain.schemaDialect,
      schema,
      semanticValidator: Object.freeze({ ...plain.semanticValidator }),
      limits,
    });
  }
  return Object.freeze({
    contractId: plain.contractId,
    direction: plain.direction,
    schemaDialect: plain.schemaDialect,
    schema,
    limits,
  });
}

function plainCompiled(compiled: CompiledContractDefinitionV1): CompiledContractDefinitionV1 {
  // Ordinary Object.prototype graph only — Admin copySafeValue rejects null-proto.
  const definitionPlain = toPlainJson(compiled.definition) as ContractDefinition;
  const definition: ContractDefinition = definitionPlain.semanticValidator !== undefined
    ? {
      contractId: definitionPlain.contractId,
      direction: definitionPlain.direction,
      schemaDialect: definitionPlain.schemaDialect,
      schema: toPlainJson(definitionPlain.schema) as ContractDefinition["schema"],
      semanticValidator: { ...definitionPlain.semanticValidator },
      limits: { ...definitionPlain.limits },
    }
    : {
      contractId: definitionPlain.contractId,
      direction: definitionPlain.direction,
      schemaDialect: definitionPlain.schemaDialect,
      schema: toPlainJson(definitionPlain.schema) as ContractDefinition["schema"],
      limits: { ...definitionPlain.limits },
    };
  return {
    definition,
    compiledSchema: {
      schemaDialect: compiled.compiledSchema.schemaDialect,
      schema: toPlainJson(compiled.compiledSchema.schema) as CompiledContractDefinitionV1["compiledSchema"]["schema"],
      schemaCanonicalJson: compiled.compiledSchema.schemaCanonicalJson,
      schemaFingerprint: compiled.compiledSchema.schemaFingerprint,
      metrics: {
        ...(toPlainJson(compiled.compiledSchema.metrics) as CompiledContractDefinitionV1["compiledSchema"]["metrics"]),
      },
    },
    limitsFingerprint: compiled.limitsFingerprint,
    definitionCanonicalJson: compiled.definitionCanonicalJson,
    definitionFingerprint: compiled.definitionFingerprint,
  };
}

function freezeStored(stored: ContractStoredDefinitionV1): ContractStoredDefinitionV1 {
  // Plain (unfrozen) ordinary objects for Admin canonicalize; freeze happens inside Admin.
  return {
    schemaVersion: 1 as const,
    compiled: plainCompiled(stored.compiled),
  };
}

function parseStoredDefinition(input: unknown): ContractStoredDefinitionV1 {
  const values = readClosedDataValues(input, STORED_KEYS);
  if (!values || values[0] !== 1) {
    return rejectInput();
  }
  const rawCompiled = values[1];
  if (typeof rawCompiled !== "object" || rawCompiled === null) {
    return rejectInput();
  }
  // Accept either a pre-compiled wrapper or a raw ContractDefinition via definition field.
  let definitionInput: unknown;
  if (
    Object.prototype.hasOwnProperty.call(rawCompiled, "definition") &&
    Object.prototype.hasOwnProperty.call(rawCompiled, "definitionCanonicalJson")
  ) {
    const compiled = rawCompiled as CompiledContractDefinitionV1;
    definitionInput = compiled.definition;
    // Caller metadata drift: recompile and compare domain fingerprints.
    let fresh: CompiledContractDefinitionV1;
    try {
      fresh = compileContractDefinitionV1(definitionInput);
    } catch {
      return rejectInput();
    }
    if (
      fresh.definitionFingerprint !== compiled.definitionFingerprint ||
      fresh.limitsFingerprint !== compiled.limitsFingerprint ||
      fresh.compiledSchema.schemaFingerprint !== compiled.compiledSchema.schemaFingerprint ||
      fresh.definitionCanonicalJson !== compiled.definitionCanonicalJson
    ) {
      return rejectContract();
    }
    return freezeStored({ schemaVersion: 1, compiled: fresh });
  }
  try {
    const fresh = compileContractDefinitionV1(rawCompiled);
    return freezeStored({ schemaVersion: 1, compiled: fresh });
  } catch {
    return rejectInput();
  }
}

function createDefinitionCodec(): AdminSnapshotCodec<"contract", ContractStoredDefinitionV1> {
  return Object.freeze({
    kind: KIND,
    schemaVersion: DEFINITION_SCHEMA_VERSION,
    maxCanonicalBytes: MAX_DEFINITION_BYTES,
    parse(input: unknown): ContractStoredDefinitionV1 {
      return parseStoredDefinition(input);
    },
    canonicalBytes(value: Readonly<ContractStoredDefinitionV1>): Uint8Array {
      if (value.schemaVersion !== 1 || typeof value.compiled?.definitionCanonicalJson !== "string") {
        return rejectContract();
      }
      const first = definitionCanonicalBytes(value.compiled);
      const second = definitionCanonicalBytes(value.compiled);
      if (!bytesEqual(first, second)) {
        return rejectContract();
      }
      return first;
    },
  });
}

function headerJson(snapshot: AdminSnapshot<"contract", ContractStoredDefinitionV1>): string {
  return (
    `{"schemaVersion":1,"kind":${JSON.stringify(snapshot.ref.kind)},` +
    `"id":${JSON.stringify(snapshot.ref.id)},"revision":${snapshot.ref.revision},` +
    `"appId":${JSON.stringify(snapshot.owner.appId)},` +
    `"ownerSubjectId":${JSON.stringify(snapshot.owner.ownerSubjectId)},` +
    `"state":${JSON.stringify(snapshot.state)},` +
    `"fingerprint":${JSON.stringify(snapshot.fingerprint)},` +
    `"createdAtMs":${snapshot.createdAtMs},"updatedAtMs":${snapshot.updatedAtMs}}`
  );
}

function createLiveSnapshotCodec(
  owner: OwnerScope,
  definitionCodec: AdminSnapshotCodec<"contract", ContractStoredDefinitionV1>,
): CanonicalStoreCodec<AdminSnapshot<"contract", ContractStoredDefinitionV1>> {
  const encode = (
    value: Readonly<AdminSnapshot<"contract", ContractStoredDefinitionV1>>,
  ): Uint8Array => {
    if (typeof value !== "object" || value === null || !Object.isFrozen(value)) {
      return rejectInput();
    }
    if (value.ref.kind !== KIND || value.state !== "active") {
      return rejectInput();
    }
    if (
      value.owner.appId !== owner.appId ||
      value.owner.ownerSubjectId !== owner.ownerSubjectId
    ) {
      return rejectContract();
    }
    const stored = value.value;
    if (stored.schemaVersion !== 1 || typeof stored.compiled?.definitionCanonicalJson !== "string") {
      return rejectContract();
    }
    const body = concatBytes([
      utf8(SNAPSHOT_PREFIX),
      frame(utf8(headerJson(value))),
      frame(utf8(stored.compiled.definitionCanonicalJson)),
    ]);
    const again = concatBytes([
      utf8(SNAPSHOT_PREFIX),
      frame(utf8(headerJson(value))),
      frame(utf8(stored.compiled.definitionCanonicalJson)),
    ]);
    if (!bytesEqual(body, again)) {
      return rejectContract();
    }
    return copyBytes(body);
  };

  const decode = (
    bytes: Uint8Array,
  ): Readonly<AdminSnapshot<"contract", ContractStoredDefinitionV1>> => {
    if (!(bytes instanceof Uint8Array) || bytes.constructor !== Uint8Array) {
      return rejectContract();
    }
    const source = copyBytes(bytes);
    const prefix = utf8(SNAPSHOT_PREFIX);
    if (source.byteLength < prefix.byteLength) {
      return rejectContract();
    }
    for (let index = 0; index < prefix.byteLength; index += 1) {
      if (source[index] !== prefix[index]) {
        return rejectContract();
      }
    }
    let offset = prefix.byteLength;
    const headerFrame = readFrame(source, offset);
    if (!headerFrame) {
      return rejectContract();
    }
    offset = headerFrame.next;
    const bodyFrame = readFrame(source, offset);
    if (!bodyFrame || bodyFrame.next !== source.byteLength) {
      return rejectContract();
    }
    let headerText: string;
    let definitionJson: string;
    try {
      headerText = textDecoder.decode(headerFrame.bytes);
      definitionJson = textDecoder.decode(bodyFrame.bytes);
    } catch {
      return rejectContract();
    }
    let headerRaw: unknown;
    try {
      headerRaw = JSON.parse(headerText);
    } catch {
      return rejectContract();
    }
    const headerValues = readClosedDataValues(headerRaw, HEADER_KEYS);
    if (!headerValues) {
      return rejectContract();
    }
    const [
      schemaVersion,
      kind,
      id,
      revision,
      appId,
      ownerSubjectId,
      state,
      fingerprint,
      createdAtMs,
      updatedAtMs,
    ] = headerValues;
    if (
      schemaVersion !== 1 ||
      kind !== KIND ||
      typeof id !== "string" ||
      typeof revision !== "number" ||
      !Number.isInteger(revision) ||
      revision < 1 ||
      typeof appId !== "string" ||
      typeof ownerSubjectId !== "string" ||
      state !== "active" ||
      !isDigest(fingerprint) ||
      typeof createdAtMs !== "number" ||
      typeof updatedAtMs !== "number" ||
      appId !== owner.appId ||
      ownerSubjectId !== owner.ownerSubjectId
    ) {
      return rejectContract();
    }

    let compiled: CompiledContractDefinitionV1;
    try {
      // Rebuild definition from canonical JSON via compiler entry.
      const parsedDefinition = JSON.parse(definitionJson) as unknown;
      // Canonical JSON keeps semanticValidator:null; compiler expects property absent.
      const normalized = normalizeCanonicalDefinition(parsedDefinition);
      compiled = compileContractDefinitionV1(normalized);
    } catch {
      return rejectContract();
    }
    if (compiled.definitionCanonicalJson !== definitionJson) {
      return rejectContract();
    }

    const stored = freezeStored({ schemaVersion: 1, compiled });
    const canonical = canonicalizeAdminDefinition(stored, definitionCodec);
    const snapshot = createImmutableAdminSnapshot({
      ref: Object.freeze({ kind: KIND, id, revision }),
      owner: freezeOwner(owner),
      state,
      definition: canonical,
      createdAtMs,
      updatedAtMs,
    });
    if (snapshot.fingerprint !== fingerprint) {
      return rejectContract();
    }
    const roundTrip = encode(snapshot);
    if (!bytesEqual(roundTrip, source)) {
      return rejectContract();
    }
    return snapshot;
  };

  return Object.freeze({
    codecId: SNAPSHOT_CODEC_ID,
    codecVersion: 1,
    encode,
    decode,
  });
}

function normalizeCanonicalDefinition(input: unknown): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return input;
  }
  const source = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    if (key === "semanticValidator" && source[key] === null) {
      continue;
    }
    out[key] = source[key];
  }
  return out;
}

function projectDomainSnapshot(
  admin: AdminSnapshot<"contract", ContractStoredDefinitionV1>,
  owner: OwnerScope,
): ContractSnapshot<unknown> {
  const ref = decodeFrozenRef(admin.ref, KIND);
  if (
    ref === undefined ||
    admin.owner.appId !== owner.appId ||
    admin.owner.ownerSubjectId !== owner.ownerSubjectId ||
    admin.state !== "active"
  ) {
    return rejectContract();
  }
  const stored = admin.value;
  if (stored.schemaVersion !== 1) {
    return rejectContract();
  }
  const compiled = stored.compiled;
  if (
    !isDigest(compiled.definitionFingerprint) ||
    !isDigest(compiled.limitsFingerprint) ||
    !isDigest(compiled.compiledSchema.schemaFingerprint)
  ) {
    return rejectContract();
  }
  // Cross-link: definition id matches ref id.
  if (compiled.definition.contractId !== ref.id) {
    return rejectContract();
  }
  // Re-verify definition fingerprint against stored canonical JSON.
  let fresh: CompiledContractDefinitionV1;
  try {
    fresh = compileContractDefinitionV1(compiled.definition);
  } catch {
    return rejectContract();
  }
  if (
    fresh.definitionFingerprint !== compiled.definitionFingerprint ||
    fresh.limitsFingerprint !== compiled.limitsFingerprint ||
    fresh.compiledSchema.schemaFingerprint !== compiled.compiledSchema.schemaFingerprint ||
    fresh.definitionCanonicalJson !== compiled.definitionCanonicalJson
  ) {
    return rejectContract();
  }

  return Object.freeze({
    ref,
    definition: deepFreezeDefinition(fresh.definition),
    schemaFingerprint: fresh.compiledSchema.schemaFingerprint,
    limitsFingerprint: fresh.limitsFingerprint,
    definitionFingerprint: fresh.definitionFingerprint,
    state: "active" as const,
  });
}

function createQueryCodec(
  owner: OwnerScope,
): AdminQueryCodec<"contract", ContractStoredDefinitionV1, ContractRepositoryFilterV1, ContractSnapshot<unknown>> {
  return Object.freeze({
    kind: KIND,
    filterSchemaVersion: "1",
    summarySchemaVersion: "1",
    maxCanonicalFilterBytes: MAX_FILTER_BYTES,
    maxCanonicalSummaryBytes: MAX_SUMMARY_BYTES,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    parseFilter(input: unknown): ContractRepositoryFilterV1 {
      const values = readClosedDataValuesAllowNull(input, FILTER_KEYS);
      if (!values || values[0] !== 1) {
        return rejectInput();
      }
      const direction = values[1];
      if (direction !== null && direction !== "input" && direction !== "output") {
        return rejectInput();
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        direction: direction as "input" | "output" | null,
      });
    },
    canonicalFilterBytes(filter: Readonly<ContractRepositoryFilterV1>): Uint8Array {
      const json =
        `{"direction":${filter.direction === null ? "null" : JSON.stringify(filter.direction)},` +
        `"schemaVersion":1}`;
      return utf8(json);
    },
    matches(
      snapshot: Readonly<AdminSnapshot<"contract", ContractStoredDefinitionV1>>,
      filter: Readonly<ContractRepositoryFilterV1>,
    ): boolean {
      if (snapshot.state !== "active") {
        return false;
      }
      if (filter.direction === null) {
        return true;
      }
      return snapshot.value.compiled.definition.direction === filter.direction;
    },
    projectSummary(
      snapshot: Readonly<AdminSnapshot<"contract", ContractStoredDefinitionV1>>,
    ): ContractSnapshot<unknown> {
      return projectDomainSnapshot(snapshot, owner);
    },
    canonicalSummaryBytes(summary: Readonly<ContractSnapshot<unknown>>): Uint8Array {
      const definitionJson = (() => {
        // Rebuild canonical JSON for binding.
        const compiled = compileContractDefinitionV1(summary.definition);
        return compiled.definitionCanonicalJson;
      })();
      const json =
        `{"definitionCanonicalJson":${JSON.stringify(definitionJson)},` +
        `"definitionFingerprint":${JSON.stringify(summary.definitionFingerprint)},` +
        `"id":${JSON.stringify(summary.ref.id)},` +
        `"limitsFingerprint":${JSON.stringify(summary.limitsFingerprint)},` +
        `"revision":${summary.ref.revision},` +
        `"schemaFingerprint":${JSON.stringify(summary.schemaFingerprint)},` +
        `"state":"active"}`;
      return utf8(json);
    },
  });
}

function projectWriteResult(
  receipt: Readonly<{
    receiptRef: ExactRef<"admin-mutation-receipt">;
    ref: ExactRef<"contract">;
    snapshot: AdminSnapshot<"contract", ContractStoredDefinitionV1>;
    commandFingerprint: `sha256:${string}`;
    changedFieldsDigest: `sha256:${string}`;
  }>,
  owner: OwnerScope,
): ContractRepositoryWriteResultV1 {
  const receiptRef = decodeFrozenRef(receipt.receiptRef, "admin-mutation-receipt");
  const ref = decodeFrozenRef(receipt.ref, KIND);
  const snapshotRef = decodeFrozenRef(receipt.snapshot.ref, KIND);
  if (
    receiptRef === undefined ||
    receiptRef.revision !== 2 ||
    !isDigest(receipt.commandFingerprint) ||
    !isDigest(receipt.changedFieldsDigest) ||
    ref === undefined ||
    snapshotRef === undefined ||
    snapshotRef.id !== ref.id ||
    snapshotRef.revision !== ref.revision
  ) {
    return rejectContract();
  }
  const snapshot = projectDomainSnapshot(receipt.snapshot, owner);
  return Object.freeze({
    snapshot,
    commandFingerprint: receipt.commandFingerprint,
    changedFieldsDigest: receipt.changedFieldsDigest,
    mutationReceiptRef: receiptRef,
  });
}

export function createContractRepositoryAdapterV1(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  referenceTruth: ContractReferenceTruthPortV1;
}>): ContractRepositoryPortV1 {
  const values = readClosedDataValues(input, FACTORY_KEYS);
  if (!values) {
    return rejectInput();
  }
  const ownerValues = readClosedDataValues(values[0], OWNER_KEYS);
  if (!ownerValues || typeof ownerValues[0] !== "string" || typeof ownerValues[1] !== "string") {
    return rejectInput();
  }
  const owner = freezeOwner({
    appId: ownerValues[0],
    ownerSubjectId: ownerValues[1],
  });
  const store = values[1] as AtomicStorePort;
  const clock = values[2] as ClockPort;
  const referenceTruth = values[3] as ContractReferenceTruthPortV1;
  if (
    typeof store !== "object" || store === null ||
    typeof store.get !== "function" ||
    typeof store.list !== "function" ||
    typeof store.commit !== "function" ||
    typeof clock !== "object" || clock === null ||
    typeof clock.now !== "function" ||
    typeof referenceTruth !== "object" || referenceTruth === null ||
    typeof referenceTruth.inspect !== "function" ||
    typeof referenceTruth.commitTombstone !== "function"
  ) {
    return rejectInput();
  }

  const definitionCodec = createDefinitionCodec();
  const snapshotCodec = createLiveSnapshotCodec(owner, definitionCodec);
  const tombstoneCodec = createAdminTombstoneCodec(KIND);
  const storedRecordCodec = createAdminStoredRecordCodec<"contract", ContractStoredDefinitionV1>({
    kind: KIND,
    registrationVersion: REGISTRATION_VERSION,
    snapshotCodec,
    tombstoneCodec,
  });

  // One shared ledger for create/update/delete — never per-method.
  const ledger = createAdminMutationLedger({ owner, store });
  const mutationService: AdminMutationService<"contract", ContractStoredDefinitionV1> =
    createAdminMutationService({
      owner,
      resourceKind: KIND,
      deletePolicy: DELETE_POLICY,
      ledger,
      store,
      clock,
      storedRecordCodec,
    });
  const queryCodec = createQueryCodec(owner);
  const queryService: AdminQueryService<
    "contract",
    ContractStoredDefinitionV1,
    ContractRepositoryFilterV1,
    ContractSnapshot<unknown>
  > = createAdminQueryService({
    owner,
    store,
    storedRecordCodec,
    queryCodec,
  });
  const deleteService: AdminDeleteService<"contract"> = createAdminDeleteService({
    owner,
    resourceKind: KIND,
    deleteCapability: "enabled",
    deletePolicy: DELETE_POLICY,
    ledger,
    store,
    storedRecordCodec,
    referenceTruth,
  });

  const create = async (raw: Readonly<{
    resourceId: string;
    compiled: CompiledContractDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ContractRepositoryWriteResultV1> => {
    const inputValues = readClosedDataValues(raw, CREATE_INPUT_KEYS);
    if (!inputValues) {
      return rejectInput();
    }
    const resourceId = inputValues[0];
    const compiled = inputValues[1] as CompiledContractDefinitionV1;
    const idempotencyKey = inputValues[2];
    if (!isSafeId(resourceId) || !isIdempotencyKey(idempotencyKey)) {
      return rejectInput();
    }
    if (typeof compiled !== "object" || compiled === null) {
      return rejectInput();
    }
    // Recompile for fresh wrapper; detect caller metadata drift.
    let fresh: CompiledContractDefinitionV1;
    try {
      fresh = compileContractDefinitionV1(compiled.definition);
    } catch {
      return rejectInput();
    }
    if (
      fresh.definition.contractId !== resourceId ||
      fresh.definitionFingerprint !== compiled.definitionFingerprint ||
      fresh.limitsFingerprint !== compiled.limitsFingerprint ||
      fresh.compiledSchema.schemaFingerprint !== compiled.compiledSchema.schemaFingerprint ||
      fresh.definitionCanonicalJson !== compiled.definitionCanonicalJson
    ) {
      return rejectContract();
    }
    const stored = freezeStored({ schemaVersion: 1, compiled: fresh });
    const definition = canonicalizeAdminDefinition(stored, definitionCodec);
    const receipt = await mutationService.create({
      resourceId,
      definition,
      changedFieldsDigest: CREATE_CHANGED_FIELDS_DIGEST,
      idempotencyKey,
    });
    return projectWriteResult(
      receipt as Readonly<{
        receiptRef: ExactRef<"admin-mutation-receipt">;
        ref: ExactRef<"contract">;
        snapshot: AdminSnapshot<"contract", ContractStoredDefinitionV1>;
        commandFingerprint: `sha256:${string}`;
        changedFieldsDigest: `sha256:${string}`;
      }>,
      owner,
    );
  };

  const update = async (raw: Readonly<{
    ref: ExactRef<"contract">;
    expectedRevision: number;
    replacement: CompiledContractDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ContractRepositoryWriteResultV1> => {
    const inputValues = readClosedDataValues(raw, UPDATE_INPUT_KEYS);
    if (!inputValues) {
      return rejectInput();
    }
    const ref = decodeRef(inputValues[0], KIND);
    if (!ref) {
      return rejectInput();
    }
    const expectedRevision = inputValues[1];
    const replacement = inputValues[2] as CompiledContractDefinitionV1;
    const idempotencyKey = inputValues[3];
    if (
      !isRevision(expectedRevision) ||
      expectedRevision > 2_147_483_646 ||
      !isIdempotencyKey(idempotencyKey) ||
      ref.revision !== expectedRevision
    ) {
      return rejectInput();
    }
    if (expectedRevision === 2_147_483_647) {
      return rejectContract();
    }
    let fresh: CompiledContractDefinitionV1;
    try {
      fresh = compileContractDefinitionV1(replacement.definition);
    } catch {
      return rejectInput();
    }
    if (
      fresh.definitionFingerprint !== replacement.definitionFingerprint ||
      fresh.limitsFingerprint !== replacement.limitsFingerprint ||
      fresh.compiledSchema.schemaFingerprint !== replacement.compiledSchema.schemaFingerprint ||
      fresh.definitionCanonicalJson !== replacement.definitionCanonicalJson
    ) {
      return rejectContract();
    }
    const patchFingerprint = patchFingerprintOf(fresh);
    const receipt = await mutationService.update({
      ref,
      expectedRevision,
      typedPayloadFingerprint: patchFingerprint,
      changedFieldsDigest: UPDATE_CHANGED_FIELDS_DIGEST,
      idempotencyKey,
      prepareNextDefinition: async (current) => {
        if (fresh.definition.contractId !== current.ref.id) {
          return rejectContract();
        }
        if (fresh.definitionFingerprint === current.value.compiled.definitionFingerprint) {
          return Object.freeze({
            outcome: "rejected" as const,
            error: createAdminError({ code: "ADMIN_INPUT_INVALID" }),
          });
        }
        const stored = freezeStored({ schemaVersion: 1, compiled: fresh });
        const definition: CanonicalAdminDefinition<"contract", ContractStoredDefinitionV1> =
          canonicalizeAdminDefinition(stored, definitionCodec);
        return Object.freeze({ outcome: "ready" as const, definition });
      },
    });
    return projectWriteResult(
      receipt as Readonly<{
        receiptRef: ExactRef<"admin-mutation-receipt">;
        ref: ExactRef<"contract">;
        snapshot: AdminSnapshot<"contract", ContractStoredDefinitionV1>;
        commandFingerprint: `sha256:${string}`;
        changedFieldsDigest: `sha256:${string}`;
      }>,
      owner,
    );
  };

  const deleteMethod = async (raw: Readonly<{
    ref: ExactRef<"contract">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<ContractRepositoryDeleteResultV1> => {
    const inputValues = readClosedDataValues(raw, DELETE_INPUT_KEYS);
    if (!inputValues) {
      return rejectInput();
    }
    const ref = decodeRef(inputValues[0], KIND);
    if (!ref) {
      return rejectInput();
    }
    const expectedRevision = inputValues[1];
    const idempotencyKey = inputValues[2];
    if (
      !isRevision(expectedRevision) ||
      expectedRevision > 2_147_483_646 ||
      !isIdempotencyKey(idempotencyKey) ||
      ref.revision !== expectedRevision
    ) {
      return rejectInput();
    }
    const receipt = await deleteService.delete({
      ref,
      expectedRevision,
      idempotencyKey,
    });
    const previousRef = decodeFrozenRef(receipt.previousRef, KIND);
    const tombstoneRef = decodeFrozenRef(receipt.tombstoneRef, KIND);
    const mutationReceiptRef = decodeFrozenRef(receipt.mutationReceiptRef, "admin-mutation-receipt");
    if (
      previousRef === undefined ||
      tombstoneRef === undefined ||
      mutationReceiptRef === undefined ||
      !isDigest(receipt.commandFingerprint)
    ) {
      return rejectContract();
    }
    return Object.freeze({
      previousRef,
      tombstoneRef,
      commandFingerprint: receipt.commandFingerprint,
      mutationReceiptRef,
    });
  };

  const get = async (raw: ExactRef<"contract">): Promise<ContractSnapshot<unknown>> => {
    const ref = decodeRef(raw, KIND);
    if (!ref) {
      return rejectInput();
    }
    const admin = await queryService.get(ref);
    return projectDomainSnapshot(admin, owner);
  };

  const list = async (raw: Readonly<{
    filter: ContractRepositoryFilterV1;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ContractSnapshot<unknown>>> => {
    const parsed = readClosedOptional(raw, LIST_REQUIRED_KEYS, LIST_OPTIONAL_KEYS);
    if (!parsed) {
      return rejectInput();
    }
    const filterValues = readClosedDataValuesAllowNull(parsed.values.filter, FILTER_KEYS);
    if (!filterValues || filterValues[0] !== 1) {
      return rejectInput();
    }
    const direction = filterValues[1];
    if (direction !== null && direction !== "input" && direction !== "output") {
      return rejectInput();
    }
    const limit = parsed.values.limit;
    if (
      typeof limit !== "number" ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 200
    ) {
      return rejectInput();
    }
    const filter = Object.freeze({
      schemaVersion: 1 as const,
      direction: direction as "input" | "output" | null,
    });
    const request: {
      filter: ContractRepositoryFilterV1;
      limit: number;
      cursor?: string;
    } = { filter, limit };
    if (parsed.present.cursor) {
      const cursor = parsed.values.cursor;
      if (typeof cursor !== "string") {
        return rejectInput();
      }
      const cursorBytes = textEncoder.encode(cursor).byteLength;
      if (cursorBytes < 1 || cursorBytes > 4096) {
        return rejectInput();
      }
      request.cursor = cursor;
    }
    const page = await queryService.list(Object.freeze(request));
    // Validate every projected item cross-link already done inside projectSummary.
    const items = page.items.map((item) => {
      if (item.state !== "active" || item.ref.kind !== KIND) {
        return rejectContract();
      }
      return item;
    });
    const output: {
      items: readonly ContractSnapshot<unknown>[];
      snapshotDigest: string;
      nextCursor?: string;
    } = {
      items: Object.freeze(items.slice()),
      snapshotDigest: page.snapshotDigest,
    };
    if (page.nextCursor !== undefined) {
      output.nextCursor = page.nextCursor;
    }
    return Object.freeze(output);
  };

  return Object.freeze({
    create,
    update,
    delete: deleteMethod,
    get,
    list,
  });
}
