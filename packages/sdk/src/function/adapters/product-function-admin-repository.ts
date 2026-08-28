import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  ClockPort,
} from "../../host/contract.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import type { AdminReferenceTruthAdapter } from "../../admin/core/index.js";
import { createAdminError } from "../../admin/core/index.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
  type CanonicalAdminDefinition,
} from "../../admin/core/index.js";
import {
  createAdminMutationLedger,
  createAdminMutationService,
  type AdminMutationService,
} from "../../admin/core/index.js";
import {
  createAdminQueryService,
  type AdminQueryCodec,
  type AdminQueryService,
} from "../../admin/core/index.js";
import { createAdminDeleteService, type AdminDeleteService } from "../../admin/core/index.js";
import {
  createAdminStoredRecordCodec,
} from "../../admin/core/index.js";
import { createAdminTombstoneCodec } from "../../admin/core/index.js";
import { sha256Digest } from "../../kernel/sha256.js";
import {
  compileProductFunctionDefinitionV1,
  productFunctionContractReferenceDigestV1,
  type CompiledProductFunctionDefinitionV1,
  type ProductFunctionContractReferenceV1,
  type ProductFunctionSnapshot,
} from "../core/domain/product-function.js";
import type {
  FunctionRepositoryPageV1,
} from "../core/ports/contract-repository.js";
import type {
  ProductFunctionRepositoryDeleteResultV1,
  ProductFunctionRepositoryFilterV1,
  ProductFunctionRepositoryPortV1,
  ProductFunctionRepositoryWriteResultV1,
} from "../core/ports/function-repository.js";

type ProductFunctionStoredDefinitionV1 = Readonly<{
  schemaVersion: 1;
  compiled: CompiledProductFunctionDefinitionV1;
}>;

type ProductFunctionReferenceTruthPortV1 =
  AdminReferenceTruthAdapter<"product-function", ProductFunctionStoredDefinitionV1>;

const KIND = "product-function" as const;
const REGISTRATION_VERSION = 1;
const DEFINITION_SCHEMA_VERSION = "product-function-admin-definition-v1";
const SNAPSHOT_CODEC_ID = "product-function-admin-snapshot";
const DEFINITION_PREFIX = "prologue-product-function-admin-definition-v1\0";
const SNAPSHOT_PREFIX = "prologue-product-function-admin-snapshot-record-v1\0";
const PATCH_PREFIX = "prologue-product-function-admin-patch-v1\0";
const CREATE_CHANGED_FIELDS =
  'prologue-product-function-admin-changed-fields-v1\0["functionId","inputContractRef","outputContractRef","promptBuilder","modelSelection","structuredMode","timeouts","budget","resultPolicy","retryOverrides"]';
const UPDATE_CHANGED_FIELDS =
  'prologue-product-function-admin-changed-fields-v1\0["inputContractRef","outputContractRef","promptBuilder","modelSelection","structuredMode","timeouts","budget","resultPolicy","retryOverrides"]';
const MAX_DEFINITION_BYTES = 524_288;
const MAX_FILTER_BYTES = 2_048;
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
const FILTER_KEYS = Object.freeze(["schemaVersion", "inputContractRef", "outputContractRef"] as const);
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

function sameContractRef(left: ExactRef<"contract">, right: ExactRef<"contract">): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function definitionCanonicalBytes(compiled: CompiledProductFunctionDefinitionV1): Uint8Array {
  return concatBytes([
    utf8(DEFINITION_PREFIX),
    frame(utf8(compiled.definitionCanonicalJson)),
  ]);
}

function patchFingerprintOf(compiled: CompiledProductFunctionDefinitionV1): `sha256:${string}` {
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
  if (typeof value === "bigint") {
    if (value < 0n) {
      return rejectContract();
    }
    return value.toString(10);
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

function reviveCanonicalDefinition(input: unknown): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return input;
  }
  const source = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    if (key === "budget" && typeof source[key] === "object" && source[key] !== null && !Array.isArray(source[key])) {
      const budgetIn = source[key] as Record<string, unknown>;
      const budgetOut: Record<string, unknown> = {};
      if (budgetIn.maxOutputTokens !== null && budgetIn.maxOutputTokens !== undefined) {
        budgetOut.maxOutputTokens = budgetIn.maxOutputTokens;
      }
      if (budgetIn.maxCostMicros !== null && budgetIn.maxCostMicros !== undefined) {
        const cost = budgetIn.maxCostMicros;
        if (typeof cost === "string") {
          try {
            budgetOut.maxCostMicros = BigInt(cost);
          } catch {
            return rejectInput();
          }
        } else {
          budgetOut.maxCostMicros = cost;
        }
      }
      out.budget = budgetOut;
      continue;
    }
    out[key] = source[key];
  }
  return out;
}

function freezeStored(stored: ProductFunctionStoredDefinitionV1): ProductFunctionStoredDefinitionV1 {
  return {
    schemaVersion: 1 as const,
    compiled: toPlainJson(stored.compiled) as CompiledProductFunctionDefinitionV1,
  };
}

function compileFromCanonicalJson(definitionJson: string): CompiledProductFunctionDefinitionV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(definitionJson);
  } catch {
    return rejectContract();
  }
  const normalized = reviveCanonicalDefinition(parsed);
  let compiled: CompiledProductFunctionDefinitionV1;
  try {
    compiled = compileProductFunctionDefinitionV1(normalized);
  } catch {
    return rejectContract();
  }
  if (compiled.definitionCanonicalJson !== definitionJson) {
    return rejectContract();
  }
  return compiled;
}

function compiledMatches(
  fresh: CompiledProductFunctionDefinitionV1,
  compiled: CompiledProductFunctionDefinitionV1,
): boolean {
  return fresh.definitionFingerprint === compiled.definitionFingerprint &&
    fresh.contractReferenceDigest === compiled.contractReferenceDigest &&
    fresh.definitionCanonicalJson === compiled.definitionCanonicalJson &&
    fresh.canonicalUtf8Bytes === compiled.canonicalUtf8Bytes;
}

function parseStoredDefinition(input: unknown): ProductFunctionStoredDefinitionV1 {
  const values = readClosedDataValues(input, STORED_KEYS);
  if (!values || values[0] !== 1) {
    return rejectInput();
  }
  const rawCompiled = values[1];
  if (typeof rawCompiled !== "object" || rawCompiled === null) {
    return rejectInput();
  }
  let definitionInput: unknown;
  if (
    Object.prototype.hasOwnProperty.call(rawCompiled, "definition") &&
    Object.prototype.hasOwnProperty.call(rawCompiled, "definitionCanonicalJson")
  ) {
    const compiled = rawCompiled as CompiledProductFunctionDefinitionV1;
    definitionInput = compiled.definition;
    let fresh: CompiledProductFunctionDefinitionV1;
    try {
      fresh = compileProductFunctionDefinitionV1(definitionInput);
    } catch {
      return rejectInput();
    }
    if (!compiledMatches(fresh, compiled)) {
      return rejectContract();
    }
    return freezeStored({ schemaVersion: 1, compiled: fresh });
  }
  try {
    const fresh = compileProductFunctionDefinitionV1(rawCompiled);
    return freezeStored({ schemaVersion: 1, compiled: fresh });
  } catch {
    return rejectInput();
  }
}

function createDefinitionCodec(): AdminSnapshotCodec<"product-function", ProductFunctionStoredDefinitionV1> {
  return Object.freeze({
    kind: KIND,
    schemaVersion: DEFINITION_SCHEMA_VERSION,
    maxCanonicalBytes: MAX_DEFINITION_BYTES,
    parse(input: unknown): ProductFunctionStoredDefinitionV1 {
      return parseStoredDefinition(input);
    },
    canonicalBytes(value: Readonly<ProductFunctionStoredDefinitionV1>): Uint8Array {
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

function headerJson(snapshot: AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>): string {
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
  definitionCodec: AdminSnapshotCodec<"product-function", ProductFunctionStoredDefinitionV1>,
): CanonicalStoreCodec<AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>> {
  const encode = (
    value: Readonly<AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>>,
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
  ): Readonly<AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>> => {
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

    const compiled = compileFromCanonicalJson(definitionJson);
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

function freezeContractReferences(
  references: readonly ProductFunctionContractReferenceV1[],
): readonly ProductFunctionContractReferenceV1[] {
  const out = references.map((reference) => Object.freeze({
    contractRef: freezeRef(reference.contractRef),
    roles: Object.freeze(reference.roles.slice()) as readonly ("input" | "output")[],
  }));
  return Object.freeze(out);
}

function compileFreshFromStored(
  stored: ProductFunctionStoredDefinitionV1,
): CompiledProductFunctionDefinitionV1 {
  if (stored.schemaVersion !== 1 || typeof stored.compiled?.definitionCanonicalJson !== "string") {
    return rejectContract();
  }
  const fresh = compileFromCanonicalJson(stored.compiled.definitionCanonicalJson);
  if (
    !isDigest(fresh.definitionFingerprint) ||
    !isDigest(fresh.contractReferenceDigest)
  ) {
    return rejectContract();
  }
  return fresh;
}

function projectDomainSnapshot(
  admin: AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>,
  owner: OwnerScope,
): ProductFunctionSnapshot {
  const ref = decodeFrozenRef(admin.ref, KIND);
  if (
    ref === undefined ||
    admin.owner.appId !== owner.appId ||
    admin.owner.ownerSubjectId !== owner.ownerSubjectId ||
    admin.state !== "active"
  ) {
    return rejectContract();
  }
  const fresh = compileFreshFromStored(admin.value);
  if (fresh.definition.functionId !== ref.id) {
    return rejectContract();
  }
  return Object.freeze({
    ref,
    definition: fresh.definition,
    fingerprint: fresh.definitionFingerprint,
    state: "active" as const,
  });
}

function contractRefJson(ref: ExactRef<"contract"> | null): string {
  if (ref === null) {
    return "null";
  }
  return (
    `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},` +
    `"revision":${ref.revision}}`
  );
}

function parseFilterRef(input: unknown): ExactRef<"contract"> | null | undefined {
  if (input === null) {
    return null;
  }
  return decodeRef(input, "contract");
}

function createQueryCodec(
  owner: OwnerScope,
): AdminQueryCodec<
  "product-function",
  ProductFunctionStoredDefinitionV1,
  ProductFunctionRepositoryFilterV1,
  ProductFunctionSnapshot
> {
  return Object.freeze({
    kind: KIND,
    filterSchemaVersion: "1",
    summarySchemaVersion: "1",
    maxCanonicalFilterBytes: MAX_FILTER_BYTES,
    maxCanonicalSummaryBytes: MAX_SUMMARY_BYTES,
    stableSortFields: Object.freeze(["id", "revision"] as const),
    parseFilter(input: unknown): ProductFunctionRepositoryFilterV1 {
      const values = readClosedDataValuesAllowNull(input, FILTER_KEYS);
      if (!values || values[0] !== 1) {
        return rejectInput();
      }
      const inputContractRef = parseFilterRef(values[1]);
      const outputContractRef = parseFilterRef(values[2]);
      if (inputContractRef === undefined || outputContractRef === undefined) {
        return rejectInput();
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        inputContractRef,
        outputContractRef,
      });
    },
    canonicalFilterBytes(filter: Readonly<ProductFunctionRepositoryFilterV1>): Uint8Array {
      const json =
        `{"inputContractRef":${contractRefJson(filter.inputContractRef)},` +
        `"outputContractRef":${contractRefJson(filter.outputContractRef)},` +
        `"schemaVersion":1}`;
      return utf8(json);
    },
    matches(
      snapshot: Readonly<AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>>,
      filter: Readonly<ProductFunctionRepositoryFilterV1>,
    ): boolean {
      if (snapshot.state !== "active") {
        return false;
      }
      const definition = snapshot.value.compiled.definition;
      if (
        filter.inputContractRef !== null &&
        !sameContractRef(definition.inputContractRef, filter.inputContractRef)
      ) {
        return false;
      }
      if (
        filter.outputContractRef !== null &&
        !sameContractRef(definition.outputContractRef, filter.outputContractRef)
      ) {
        return false;
      }
      return true;
    },
    projectSummary(
      snapshot: Readonly<AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>>,
    ): ProductFunctionSnapshot {
      return projectDomainSnapshot(snapshot, owner);
    },
    canonicalSummaryBytes(summary: Readonly<ProductFunctionSnapshot>): Uint8Array {
      const compiled = compileProductFunctionDefinitionV1(summary.definition);
      const json =
        `{"definitionCanonicalJson":${JSON.stringify(compiled.definitionCanonicalJson)},` +
        `"fingerprint":${JSON.stringify(summary.fingerprint)},` +
        `"id":${JSON.stringify(summary.ref.id)},` +
        `"revision":${summary.ref.revision},` +
        `"state":"active"}`;
      return utf8(json);
    },
  });
}

function projectWriteResult(
  receipt: Readonly<{
    receiptRef: ExactRef<"admin-mutation-receipt">;
    ref: ExactRef<"product-function">;
    snapshot: AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>;
    commandFingerprint: `sha256:${string}`;
    changedFieldsDigest: `sha256:${string}`;
  }>,
  owner: OwnerScope,
): ProductFunctionRepositoryWriteResultV1 {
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
  const compiled = compileFreshFromStored(receipt.snapshot.value);
  return Object.freeze({
    snapshot,
    commandFingerprint: receipt.commandFingerprint,
    changedFieldsDigest: receipt.changedFieldsDigest,
    mutationReceiptRef: receiptRef,
    contractReferenceDigest: compiled.contractReferenceDigest,
  });
}

export function createProductFunctionRepositoryAdapterV1(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  referenceTruth: ProductFunctionReferenceTruthPortV1;
}>): ProductFunctionRepositoryPortV1 {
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
  const referenceTruth = values[3] as ProductFunctionReferenceTruthPortV1;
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
  const storedRecordCodec = createAdminStoredRecordCodec<"product-function", ProductFunctionStoredDefinitionV1>({
    kind: KIND,
    registrationVersion: REGISTRATION_VERSION,
    snapshotCodec,
    tombstoneCodec,
  });

  const ledger = createAdminMutationLedger({ owner, store });
  const mutationService: AdminMutationService<"product-function", ProductFunctionStoredDefinitionV1> =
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
    "product-function",
    ProductFunctionStoredDefinitionV1,
    ProductFunctionRepositoryFilterV1,
    ProductFunctionSnapshot
  > = createAdminQueryService({
    owner,
    store,
    storedRecordCodec,
    queryCodec,
  });
  const deleteService: AdminDeleteService<"product-function"> = createAdminDeleteService({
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
    compiled: CompiledProductFunctionDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ProductFunctionRepositoryWriteResultV1> => {
    const inputValues = readClosedDataValues(raw, CREATE_INPUT_KEYS);
    if (!inputValues) {
      return rejectInput();
    }
    const resourceId = inputValues[0];
    const compiled = inputValues[1] as CompiledProductFunctionDefinitionV1;
    const idempotencyKey = inputValues[2];
    if (!isSafeId(resourceId) || !isIdempotencyKey(idempotencyKey)) {
      return rejectInput();
    }
    if (typeof compiled !== "object" || compiled === null) {
      return rejectInput();
    }
    let fresh: CompiledProductFunctionDefinitionV1;
    try {
      fresh = compileProductFunctionDefinitionV1(compiled.definition);
    } catch {
      return rejectInput();
    }
    if (
      fresh.definition.functionId !== resourceId ||
      !compiledMatches(fresh, compiled)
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
        ref: ExactRef<"product-function">;
        snapshot: AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>;
        commandFingerprint: `sha256:${string}`;
        changedFieldsDigest: `sha256:${string}`;
      }>,
      owner,
    );
  };

  const update = async (raw: Readonly<{
    ref: ExactRef<"product-function">;
    expectedRevision: number;
    replacement: CompiledProductFunctionDefinitionV1;
    idempotencyKey: string;
  }>): Promise<ProductFunctionRepositoryWriteResultV1> => {
    const inputValues = readClosedDataValues(raw, UPDATE_INPUT_KEYS);
    if (!inputValues) {
      return rejectInput();
    }
    const ref = decodeRef(inputValues[0], KIND);
    if (!ref) {
      return rejectInput();
    }
    const expectedRevision = inputValues[1];
    const replacement = inputValues[2] as CompiledProductFunctionDefinitionV1;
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
    let fresh: CompiledProductFunctionDefinitionV1;
    try {
      fresh = compileProductFunctionDefinitionV1(replacement.definition);
    } catch {
      return rejectInput();
    }
    if (!compiledMatches(fresh, replacement)) {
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
        if (fresh.definition.functionId !== current.ref.id) {
          return rejectContract();
        }
        if (fresh.definitionFingerprint === current.value.compiled.definitionFingerprint) {
          return Object.freeze({
            outcome: "rejected" as const,
            error: createAdminError({ code: "ADMIN_INPUT_INVALID" }),
          });
        }
        const stored = freezeStored({ schemaVersion: 1, compiled: fresh });
        const definition: CanonicalAdminDefinition<"product-function", ProductFunctionStoredDefinitionV1> =
          canonicalizeAdminDefinition(stored, definitionCodec);
        return Object.freeze({ outcome: "ready" as const, definition });
      },
    });
    return projectWriteResult(
      receipt as Readonly<{
        receiptRef: ExactRef<"admin-mutation-receipt">;
        ref: ExactRef<"product-function">;
        snapshot: AdminSnapshot<"product-function", ProductFunctionStoredDefinitionV1>;
        commandFingerprint: `sha256:${string}`;
        changedFieldsDigest: `sha256:${string}`;
      }>,
      owner,
    );
  };

  const deleteMethod = async (raw: Readonly<{
    ref: ExactRef<"product-function">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<ProductFunctionRepositoryDeleteResultV1> => {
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
    const current = await queryService.get(ref);
    const compiled = compileFreshFromStored(current.value);
    const removedContractReferences = freezeContractReferences(compiled.contractReferences);
    const contractReferenceDigest = compiled.contractReferenceDigest;
    if (productFunctionContractReferenceDigestV1(removedContractReferences) !== contractReferenceDigest) {
      return rejectContract();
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
      removedContractReferences,
      contractReferenceDigest,
    });
  };

  const get = async (raw: ExactRef<"product-function">): Promise<ProductFunctionSnapshot> => {
    const ref = decodeRef(raw, KIND);
    if (!ref) {
      return rejectInput();
    }
    const admin = await queryService.get(ref);
    return projectDomainSnapshot(admin, owner);
  };

  const list = async (raw: Readonly<{
    filter: ProductFunctionRepositoryFilterV1;
    limit: number;
    cursor?: string;
  }>): Promise<FunctionRepositoryPageV1<ProductFunctionSnapshot>> => {
    const parsed = readClosedOptional(raw, LIST_REQUIRED_KEYS, LIST_OPTIONAL_KEYS);
    if (!parsed) {
      return rejectInput();
    }
    const filterValues = readClosedDataValuesAllowNull(parsed.values.filter, FILTER_KEYS);
    if (!filterValues || filterValues[0] !== 1) {
      return rejectInput();
    }
    const inputContractRef = parseFilterRef(filterValues[1]);
    const outputContractRef = parseFilterRef(filterValues[2]);
    if (inputContractRef === undefined || outputContractRef === undefined) {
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
      inputContractRef,
      outputContractRef,
    });
    const request: {
      filter: ProductFunctionRepositoryFilterV1;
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
    const items = page.items.map((item) => {
      if (item.state !== "active" || item.ref.kind !== KIND) {
        return rejectContract();
      }
      return item;
    });
    const output: {
      items: readonly ProductFunctionSnapshot[];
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
