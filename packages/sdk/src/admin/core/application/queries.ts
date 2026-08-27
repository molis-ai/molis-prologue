import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import type { RuntimeHostError, RuntimeHostErrorCode } from "../../../kernel/runtime-error.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StablePage,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { createAdminError } from "../domain/errors.js";
import { validateExactRef } from "../domain/exact-ref.js";
import type { AdminSnapshot } from "../domain/snapshot.js";
import type { AdminStoredRecord } from "../domain/stored-record.js";

export type AdminQueryDigest = `sha256:${string}`;

export interface AdminQueryCodec<
  K extends string,
  Definition,
  Filter,
  Summary,
> {
  readonly kind: K;
  readonly filterSchemaVersion: string;
  readonly summarySchemaVersion: string;
  readonly maxCanonicalFilterBytes: number;
  readonly maxCanonicalSummaryBytes: number;
  readonly stableSortFields: readonly ["id", "revision"];
  parseFilter(input: unknown): Filter;
  canonicalFilterBytes(filter: Readonly<Filter>): Uint8Array;
  matches(
    snapshot: Readonly<AdminSnapshot<K, Definition>>,
    filter: Readonly<Filter>,
  ): boolean;
  projectSummary(snapshot: Readonly<AdminSnapshot<K, Definition>>): Summary;
  canonicalSummaryBytes(summary: Readonly<Summary>): Uint8Array;
}

export interface CanonicalAdminQuery<K extends string, Filter> {
  readonly kind: K;
  readonly filterSchemaVersion: string;
  readonly summarySchemaVersion: string;
  readonly filter: Readonly<Filter>;
  readonly filterDigest: AdminQueryDigest;
  readonly stableSortFields: readonly ["id", "revision"];
  readonly sortDigest: AdminQueryDigest;
  readonly queryFingerprint: AdminQueryDigest;
}

export interface AdminQueryService<K extends string, Definition, Filter, Summary> {
  get(ref: ExactRef<K>): Promise<AdminSnapshot<K, Definition>>;
  list(input: Readonly<{
    filter: Readonly<Filter>;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<Summary>>;
}

type QueryCodecMembers<K extends string, Definition, Filter, Summary> = Readonly<{
  readonly kind: K;
  readonly filterSchemaVersion: string;
  readonly summarySchemaVersion: string;
  readonly maxCanonicalFilterBytes: number;
  readonly maxCanonicalSummaryBytes: number;
  readonly stableSortFields: readonly ["id", "revision"];
  readonly parseFilter: (input: unknown) => Filter;
  readonly canonicalFilterBytes: (filter: Readonly<Filter>) => Uint8Array;
  readonly matches: (
    snapshot: Readonly<AdminSnapshot<K, Definition>>,
    filter: Readonly<Filter>,
  ) => boolean;
  readonly projectSummary: (snapshot: Readonly<AdminSnapshot<K, Definition>>) => Summary;
  readonly canonicalSummaryBytes: (summary: Readonly<Summary>) => Uint8Array;
}>;

type PreparedStoredRecordCodec<K extends string, Definition> = Readonly<{
  readonly codec: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>;
  readonly codecId: string;
  readonly codecVersion: number;
  readonly encode: (value: Readonly<AdminStoredRecord<K, Definition>>) => Uint8Array;
}>;

type PreparedService<K extends string, Definition, Filter, Summary> = Readonly<{
  readonly owner: OwnerScope;
  readonly ownerDigest: `sha256:${string}`;
  readonly store: AtomicStorePort;
  readonly storeGet: AtomicStorePort["get"];
  readonly storeList: AtomicStorePort["list"];
  readonly storedRecordCodec: PreparedStoredRecordCodec<K, Definition>;
  readonly queryCodec: QueryCodecMembers<K, Definition, Filter, Summary>;
}>;

type ClosedValues = Readonly<Record<string, unknown>>;

type SafeCopyResult =
  | Readonly<{ readonly ok: true; readonly value: unknown }>
  | Readonly<{ readonly ok: false }>;

type StoredRecordInfo<K extends string, Definition> =
  | Readonly<{ readonly recordType: "live"; readonly snapshot: AdminSnapshot<K, Definition> }>
  | Readonly<{
    readonly recordType: "tombstone";
    readonly ref: ExactRef<K>;
    readonly previousRef: ExactRef<K>;
  }>;

const TEXT_ENCODER = new TextEncoder();
const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SCHEMA_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const OWNER_SUBJECT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const APP_ID_PATTERN = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const SAFE_RUNTIME_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const CURSOR_CONTROL_PATTERN = /[\x00-\x1f\x7f]/;
const QUERY_CODEC_KEYS = Object.freeze([
  "kind",
  "filterSchemaVersion",
  "summarySchemaVersion",
  "maxCanonicalFilterBytes",
  "maxCanonicalSummaryBytes",
  "stableSortFields",
  "parseFilter",
  "canonicalFilterBytes",
  "matches",
  "projectSummary",
  "canonicalSummaryBytes",
] as const);
const SERVICE_OPTION_KEYS = Object.freeze(["owner", "store", "storedRecordCodec", "queryCodec"] as const);
const CANONICALIZE_INPUT_KEYS = Object.freeze(["owner", "filter", "codec"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const STORE_CODEC_KEYS = Object.freeze(["codecId", "codecVersion", "encode", "decode"] as const);
const LIST_REQUIRED_KEYS = Object.freeze(["filter", "limit"] as const);
const LIST_OPTIONAL_KEYS = Object.freeze(["cursor"] as const);
const PAGE_REQUIRED_KEYS = Object.freeze(["items", "snapshotDigest"] as const);
const PAGE_OPTIONAL_KEYS = Object.freeze(["nextCursor"] as const);
const ENVELOPE_KEYS = Object.freeze(["ref", "ownerDigest", "codecVersion", "value", "valueDigest"] as const);
const LIVE_RECORD_KEYS = Object.freeze(["recordType", "snapshot"] as const);
const TOMBSTONE_RECORD_KEYS = Object.freeze(["recordType", "tombstone"] as const);
const SNAPSHOT_KEYS = Object.freeze([
  "ref",
  "owner",
  "state",
  "fingerprint",
  "value",
  "createdAtMs",
  "updatedAtMs",
] as const);
const TOMBSTONE_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "previousRef",
  "previousFingerprint",
  "policy",
  "referenceCountAtCommit",
  "commandFingerprint",
  "mutationReceiptRef",
  "tombstoneFingerprint",
] as const);
const RUNTIME_ERROR_KEYS = Object.freeze([
  "code",
  "retry",
  "recovery",
  "safeRef",
  "causeRef",
  "currentRevision",
] as const);
const MAX_SAFE_GRAPH_DEPTH = 64;
const MAX_SAFE_GRAPH_NODES = 262_144;
const MAX_SAFE_ARRAY_LENGTH = 65_536;
const MAX_SAFE_OBJECT_PROPERTIES = 4_096;
const MAX_STORED_RECORD_BYTES = 16 * 1024 * 1024;

function queryInvalid(): never {
  throw createAdminError({ code: "QUERY_INVALID" });
}

function contractMismatch(): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH" });
}

function storageCorrupt(): never {
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isSafeKind(value: unknown): value is string {
  return typeof value === "string" && utf8Length(value) >= 1 && utf8Length(value) <= 64 && KIND_PATTERN.test(value);
}

function isSafeSchemaVersion(value: unknown): value is string {
  return typeof value === "string" &&
    utf8Length(value) >= 1 && utf8Length(value) <= 64 &&
    SCHEMA_VERSION_PATTERN.test(value);
}

function isSafeId(value: unknown): value is string {
  return typeof value === "string" && utf8Length(value) >= 1 && utf8Length(value) <= 256 && ID_PATTERN.test(value);
}

function isSafeOwnerSubject(value: unknown): value is string {
  return typeof value === "string" &&
    utf8Length(value) >= 1 && utf8Length(value) <= 256 &&
    OWNER_SUBJECT_PATTERN.test(value);
}

function isSafeAppId(value: unknown): value is string {
  return typeof value === "string" &&
    utf8Length(value) >= 1 && utf8Length(value) <= 128 &&
    APP_ID_PATTERN.test(value);
}

function isPositiveRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

function isDigest(value: unknown): value is AdminQueryDigest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isCursor(value: unknown): value is string {
  return typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 4096 &&
    !CURSOR_CONTROL_PATTERN.test(value);
}

function hasOnlyExpectedKeys(keys: readonly PropertyKey[], expected: readonly string[]): boolean {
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

function readClosedDataObject(input: unknown, expectedKeys: readonly string[]): ClosedValues | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype ||
      !hasOnlyExpectedKeys(Reflect.ownKeys(input), expectedKeys)) {
      return undefined;
    }
    const output: Record<string, unknown> = {};
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      Object.defineProperty(output, key, {
        configurable: false,
        enumerable: true,
        value: descriptor.value,
        writable: false,
      });
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function readClosedDataObjectWithOptional(
  input: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[],
): Readonly<{ readonly values: ClosedValues; readonly present: Readonly<Record<string, boolean>> }> | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length < requiredKeys.length || keys.length > requiredKeys.length + optionalKeys.length) {
      return undefined;
    }
    const expected = [...requiredKeys, ...optionalKeys];
    for (const key of keys) {
      if (typeof key !== "string" || !expected.includes(key)) {
        return undefined;
      }
    }
    const values: Record<string, unknown> = {};
    const present: Record<string, boolean> = {};
    for (const key of requiredKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      Object.defineProperty(values, key, {
        configurable: false,
        enumerable: true,
        value: descriptor.value,
        writable: false,
      });
      Object.defineProperty(present, key, {
        configurable: false,
        enumerable: true,
        value: true,
        writable: false,
      });
    }
    for (const key of optionalKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor) {
        Object.defineProperty(present, key, {
          configurable: false,
          enumerable: true,
          value: false,
          writable: false,
        });
        continue;
      }
      if (!("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      Object.defineProperty(values, key, {
        configurable: false,
        enumerable: true,
        value: descriptor.value,
        writable: false,
      });
      Object.defineProperty(present, key, {
        configurable: false,
        enumerable: true,
        value: true,
        writable: false,
      });
    }
    return Object.freeze({ values: Object.freeze(values), present: Object.freeze(present) });
  } catch {
    return undefined;
  }
}

function copyOwnerScope(input: unknown): OwnerScope | undefined {
  const values = readClosedDataObject(input, OWNER_KEYS);
  if (!values || !isSafeAppId(values.appId) || !isSafeOwnerSubject(values.ownerSubjectId)) {
    return undefined;
  }
  return Object.freeze({ appId: values.appId, ownerSubjectId: values.ownerSubjectId });
}

function stableSortFields(input: unknown): readonly ["id", "revision"] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  try {
    if (
      Object.getPrototypeOf(input) !== Array.prototype ||
      !Object.isFrozen(input) ||
      !hasOnlyExpectedKeys(Reflect.ownKeys(input), ["0", "1", "length"])
    ) {
      return undefined;
    }
    const first = Object.getOwnPropertyDescriptor(input, "0");
    const second = Object.getOwnPropertyDescriptor(input, "1");
    const length = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !first || !("value" in first) || first.enumerable !== true || first.value !== "id" ||
      !second || !("value" in second) || second.enumerable !== true || second.value !== "revision" ||
      !length || !("value" in length) || length.enumerable !== false || length.value !== 2
    ) {
      return undefined;
    }
    return Object.freeze(["id", "revision"]) as unknown as readonly ["id", "revision"];
  } catch {
    return undefined;
  }
}

function copySafeValue(input: unknown, maximumTextBytes: number): SafeCopyResult {
  type Task =
    | Readonly<{ readonly type: "visit"; readonly source: unknown; readonly depth: number; readonly parent?: object; readonly key?: string }>
    | Readonly<{ readonly type: "freeze"; readonly target: object }>;
  type Container = Readonly<{ readonly source: object; readonly target: object; readonly entries: readonly Readonly<{ readonly key: string; readonly value: unknown }>[] }>;

  const seen = new WeakSet<object>();
  const tasks: Task[] = [Object.freeze({ type: "visit" as const, source: input, depth: 0 })];
  let rootSet = false;
  let rootValue: unknown;
  let nodeCount = 0;
  let textBytes = 0;

  const appendText = (value: string): boolean => {
    textBytes += utf8Length(value);
    return textBytes <= maximumTextBytes;
  };

  const attach = (parent: object | undefined, key: string | undefined, value: unknown): boolean => {
    try {
      if (parent === undefined) {
        rootSet = true;
        rootValue = value;
        return true;
      }
      if (key === undefined) {
        return false;
      }
      Object.defineProperty(parent, key, {
        configurable: true,
        enumerable: true,
        value,
        writable: true,
      });
      return true;
    } catch {
      return false;
    }
  };

  const inspectContainer = (value: object): Container | undefined => {
    try {
      if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype) {
          return undefined;
        }
        const length = Object.getOwnPropertyDescriptor(value, "length");
        if (
          !length || !("value" in length) || length.enumerable !== false ||
          !Number.isInteger(length.value) || length.value < 0 || length.value > MAX_SAFE_ARRAY_LENGTH ||
          !hasOnlyExpectedKeys(Reflect.ownKeys(value), [...Array.from({ length: length.value }, (_, index) => String(index)), "length"])
        ) {
          return undefined;
        }
        const entries: Array<Readonly<{ readonly key: string; readonly value: unknown }>> = [];
        for (let index = 0; index < length.value; index += 1) {
          const key = String(index);
          const descriptor = Object.getOwnPropertyDescriptor(value, key);
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
            return undefined;
          }
          entries.push(Object.freeze({ key, value: descriptor.value }));
        }
        return Object.freeze({ source: value, target: [], entries: Object.freeze(entries) });
      }
      if (Object.getPrototypeOf(value) !== Object.prototype) {
        return undefined;
      }
      const keys = Reflect.ownKeys(value);
      if (keys.length > MAX_SAFE_OBJECT_PROPERTIES) {
        return undefined;
      }
      const entries: Array<Readonly<{ readonly key: string; readonly value: unknown }>> = [];
      for (const key of keys) {
        if (typeof key !== "string" || !appendText(key)) {
          return undefined;
        }
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
          return undefined;
        }
        entries.push(Object.freeze({ key, value: descriptor.value }));
      }
      return Object.freeze({ source: value, target: {}, entries: Object.freeze(entries) });
    } catch {
      return undefined;
    }
  };

  try {
    while (tasks.length > 0) {
      const task = tasks.pop();
      if (!task) {
        return Object.freeze({ ok: false });
      }
      if (task.type === "freeze") {
        Object.freeze(task.target);
        continue;
      }
      nodeCount += 1;
      if (nodeCount > MAX_SAFE_GRAPH_NODES) {
        return Object.freeze({ ok: false });
      }
      const value = task.source;
      if (value === null || typeof value === "boolean") {
        if (!attach(task.parent, task.key, value)) {
          return Object.freeze({ ok: false });
        }
        continue;
      }
      if (typeof value === "string") {
        if (!appendText(value) || !attach(task.parent, task.key, value)) {
          return Object.freeze({ ok: false });
        }
        continue;
      }
      if (typeof value === "number" && Number.isFinite(value)) {
        if (!attach(task.parent, task.key, value)) {
          return Object.freeze({ ok: false });
        }
        continue;
      }
      if (typeof value !== "object" || value === null || task.depth > MAX_SAFE_GRAPH_DEPTH || seen.has(value)) {
        return Object.freeze({ ok: false });
      }
      seen.add(value);
      const container = inspectContainer(value);
      if (!container || !attach(task.parent, task.key, container.target)) {
        return Object.freeze({ ok: false });
      }
      tasks.push(Object.freeze({ type: "freeze" as const, target: container.target }));
      for (let index = container.entries.length - 1; index >= 0; index -= 1) {
        const entry = container.entries[index];
        if (!entry) {
          return Object.freeze({ ok: false });
        }
        tasks.push(Object.freeze({
          type: "visit" as const,
          source: entry.value,
          depth: task.depth + 1,
          parent: container.target,
          key: entry.key,
        }));
      }
    }
  } catch {
    return Object.freeze({ ok: false });
  }

  return rootSet ? Object.freeze({ ok: true, value: rootValue }) : Object.freeze({ ok: false });
}

function copyCanonicalBytes(input: unknown, maximumLength: number): Uint8Array | undefined {
  if (!(input instanceof Uint8Array)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Uint8Array.prototype) {
      return undefined;
    }
    const buffer = input.buffer;
    if (!(buffer instanceof ArrayBuffer) || Reflect.get(buffer, "resizable") !== false) {
      return undefined;
    }
    if (!Number.isInteger(input.byteLength) || input.byteLength < 1 || input.byteLength > maximumLength) {
      return undefined;
    }
    const output = new Uint8Array(input.byteLength);
    output.set(input);
    return output;
  } catch {
    return undefined;
  }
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

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) {
    length += part.byteLength;
  }
  const output = new Uint8Array(length);
  let writeIndex = 0;
  for (const part of parts) {
    output.set(part, writeIndex);
    writeIndex += part.byteLength;
  }
  return output;
}

function prepareQueryCodec<K extends string, Definition, Filter, Summary>(
  input: unknown,
): QueryCodecMembers<K, Definition, Filter, Summary> {
  const values = readClosedDataObject(input, QUERY_CODEC_KEYS);
  if (!values) {
    return contractMismatch();
  }
  const kind = values.kind;
  const filterSchemaVersion = values.filterSchemaVersion;
  const summarySchemaVersion = values.summarySchemaVersion;
  const maxCanonicalFilterBytes = values.maxCanonicalFilterBytes;
  const maxCanonicalSummaryBytes = values.maxCanonicalSummaryBytes;
  const sortFields = stableSortFields(values.stableSortFields);
  if (
    !isSafeKind(kind) ||
    !isSafeSchemaVersion(filterSchemaVersion) ||
    !isSafeSchemaVersion(summarySchemaVersion) ||
    typeof maxCanonicalFilterBytes !== "number" || !Number.isInteger(maxCanonicalFilterBytes) ||
    maxCanonicalFilterBytes < 1 || maxCanonicalFilterBytes > 65_536 ||
    typeof maxCanonicalSummaryBytes !== "number" || !Number.isInteger(maxCanonicalSummaryBytes) ||
    maxCanonicalSummaryBytes < 1 || maxCanonicalSummaryBytes > 524_288 ||
    !sortFields ||
    typeof values.parseFilter !== "function" ||
    typeof values.canonicalFilterBytes !== "function" ||
    typeof values.matches !== "function" ||
    typeof values.projectSummary !== "function" ||
    typeof values.canonicalSummaryBytes !== "function"
  ) {
    return contractMismatch();
  }
  return Object.freeze({
    kind: kind as K,
    filterSchemaVersion,
    summarySchemaVersion,
    maxCanonicalFilterBytes,
    maxCanonicalSummaryBytes,
    stableSortFields: sortFields,
    parseFilter: values.parseFilter as (input: unknown) => Filter,
    canonicalFilterBytes: values.canonicalFilterBytes as (filter: Readonly<Filter>) => Uint8Array,
    matches: values.matches as (
      snapshot: Readonly<AdminSnapshot<K, Definition>>,
      filter: Readonly<Filter>,
    ) => boolean,
    projectSummary: values.projectSummary as (snapshot: Readonly<AdminSnapshot<K, Definition>>) => Summary,
    canonicalSummaryBytes: values.canonicalSummaryBytes as (summary: Readonly<Summary>) => Uint8Array,
  });
}

function prepareStoredRecordCodec<K extends string, Definition>(
  input: unknown,
): PreparedStoredRecordCodec<K, Definition> {
  const values = readClosedDataObject(input, STORE_CODEC_KEYS);
  if (!values ||
    typeof values.codecId !== "string" ||
    utf8Length(values.codecId) < 1 || utf8Length(values.codecId) > 128 ||
    !SAFE_RUNTIME_REF_PATTERN.test(values.codecId) ||
    typeof values.codecVersion !== "number" || !Number.isInteger(values.codecVersion) ||
    values.codecVersion < 1 || values.codecVersion > 2_147_483_647 ||
    typeof values.encode !== "function" ||
    typeof values.decode !== "function") {
    return contractMismatch();
  }
  return Object.freeze({
    codec: input as CanonicalStoreCodec<AdminStoredRecord<K, Definition>>,
    codecId: values.codecId,
    codecVersion: values.codecVersion,
    encode: values.encode as (value: Readonly<AdminStoredRecord<K, Definition>>) => Uint8Array,
  });
}

function copyValidatedOwner(input: unknown): Readonly<{ readonly owner: OwnerScope; readonly digest: `sha256:${string}` }> {
  const owner = copyOwnerScope(input);
  if (!owner) {
    return contractMismatch();
  }
  try {
    const digest = deriveOwnerNamespaceDigest({
      appId: owner.appId,
      ownerSubjectId: owner.ownerSubjectId,
    });
    return Object.freeze({ owner, digest });
  } catch {
    return contractMismatch();
  }
}

function canonicalizePreparedQuery<K extends string, Definition, Filter, Summary>(
  owner: OwnerScope,
  filterInput: unknown,
  codec: QueryCodecMembers<K, Definition, Filter, Summary>,
): CanonicalAdminQuery<K, Filter> {
  let parsed: unknown;
  try {
    parsed = Reflect.apply(codec.parseFilter, undefined, [filterInput]);
  } catch {
    return queryInvalid();
  }
  const copiedFilter = copySafeValue(parsed, codec.maxCanonicalFilterBytes * 4);
  if (!copiedFilter.ok) {
    return queryInvalid();
  }

  let firstRaw: unknown;
  let secondRaw: unknown;
  try {
    firstRaw = Reflect.apply(codec.canonicalFilterBytes, undefined, [copiedFilter.value as Readonly<Filter>]);
    secondRaw = Reflect.apply(codec.canonicalFilterBytes, undefined, [copiedFilter.value as Readonly<Filter>]);
  } catch {
    return contractMismatch();
  }
  const first = copyCanonicalBytes(firstRaw, codec.maxCanonicalFilterBytes);
  const second = copyCanonicalBytes(secondRaw, codec.maxCanonicalFilterBytes);
  if (!first || !second || !bytesEqual(first, second)) {
    return contractMismatch();
  }

  const filterDigest = sha256Digest(concatenate([
    TEXT_ENCODER.encode("prologue-admin-filter-v1\0"),
    frame(TEXT_ENCODER.encode(codec.kind)),
    frame(TEXT_ENCODER.encode(codec.filterSchemaVersion)),
    frame(first),
  ])) as AdminQueryDigest;
  const sortDigest = sha256Digest(concatenate([
    TEXT_ENCODER.encode("prologue-admin-sort-v1\0"),
    frame(TEXT_ENCODER.encode(codec.kind)),
    frame(TEXT_ENCODER.encode("[\"id\",\"revision\"]")),
  ])) as AdminQueryDigest;
  const ownerBytes = TEXT_ENCODER.encode(
    `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`,
  );
  const queryFingerprint = sha256Digest(concatenate([
    TEXT_ENCODER.encode("prologue-admin-query-v1\0"),
    frame(ownerBytes),
    frame(TEXT_ENCODER.encode(codec.kind)),
    frame(TEXT_ENCODER.encode(codec.filterSchemaVersion)),
    frame(TEXT_ENCODER.encode(codec.summarySchemaVersion)),
    frame(TEXT_ENCODER.encode(filterDigest)),
    frame(TEXT_ENCODER.encode(sortDigest)),
  ])) as AdminQueryDigest;

  return Object.freeze({
    kind: codec.kind,
    filterSchemaVersion: codec.filterSchemaVersion,
    summarySchemaVersion: codec.summarySchemaVersion,
    filter: copiedFilter.value as Readonly<Filter>,
    filterDigest,
    stableSortFields: codec.stableSortFields,
    sortDigest,
    queryFingerprint,
  });
}

function readListInput(input: unknown): Readonly<{ readonly filter: unknown; readonly limit: number; readonly hasCursor: boolean; readonly cursor?: string }> {
  const parsed = readClosedDataObjectWithOptional(input, LIST_REQUIRED_KEYS, LIST_OPTIONAL_KEYS);
  if (!parsed || typeof parsed.values.limit !== "number" ||
    !Number.isInteger(parsed.values.limit) || parsed.values.limit < 1 || parsed.values.limit > 200) {
    return queryInvalid();
  }
  if (parsed.present.cursor) {
    if (!isCursor(parsed.values.cursor)) {
      return queryInvalid();
    }
    return Object.freeze({ filter: parsed.values.filter, limit: parsed.values.limit, hasCursor: true, cursor: parsed.values.cursor });
  }
  return Object.freeze({ filter: parsed.values.filter, limit: parsed.values.limit, hasCursor: false });
}

function readExactRefForStoredRecord<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function readValidatedSnapshot<K extends string, Definition>(
  input: unknown,
  kind: K,
  owner: OwnerScope,
): AdminSnapshot<K, Definition> | undefined {
  const values = readClosedDataObject(input, SNAPSHOT_KEYS);
  if (!values) {
    return undefined;
  }
  const ref = readExactRefForStoredRecord(values.ref, kind);
  const snapshotOwner = copyOwnerScope(values.owner);
  if (!ref || !snapshotOwner ||
    snapshotOwner.appId !== owner.appId || snapshotOwner.ownerSubjectId !== owner.ownerSubjectId ||
    (values.state !== "active" && values.state !== "disabled") ||
    !isDigest(values.fingerprint) ||
    !isTimestamp(values.createdAtMs) || !isTimestamp(values.updatedAtMs) ||
    values.createdAtMs > values.updatedAtMs) {
    return undefined;
  }
  const copiedValue = copySafeValue(values.value, 4 * 1_048_576);
  if (!copiedValue.ok) {
    return undefined;
  }
  return Object.freeze({
    ref,
    owner: snapshotOwner,
    state: values.state,
    fingerprint: values.fingerprint,
    value: copiedValue.value as Readonly<Definition>,
    createdAtMs: values.createdAtMs,
    updatedAtMs: values.updatedAtMs,
  });
}

function readTombstone<K extends string>(input: unknown, kind: K): Readonly<{ readonly ref: ExactRef<K>; readonly previousRef: ExactRef<K> }> | undefined {
  const values = readClosedDataObject(input, TOMBSTONE_KEYS);
  if (!values || values.schemaVersion !== 1 ||
    !isDigest(values.previousFingerprint) || !isDigest(values.commandFingerprint) || !isDigest(values.tombstoneFingerprint) ||
    (values.policy !== "preserve_frozen_snapshot" && values.policy !== "revoke_on_next_use" && values.policy !== "deny_while_referenced") ||
    typeof values.referenceCountAtCommit !== "number" || !Number.isInteger(values.referenceCountAtCommit) ||
    values.referenceCountAtCommit < 0 || values.referenceCountAtCommit > 2_147_483_647) {
    return undefined;
  }
  const ref = readExactRefForStoredRecord(values.ref, kind);
  const previousRef = readExactRefForStoredRecord(values.previousRef, kind);
  const receiptRef = readExactRefForStoredRecord(values.mutationReceiptRef, "admin-mutation-receipt");
  if (!ref || !previousRef || !receiptRef || ref.id !== previousRef.id || ref.revision <= previousRef.revision) {
    return undefined;
  }
  return Object.freeze({ ref, previousRef });
}

function verifyStoredRecordDigest<K extends string, Definition>(
  record: AdminStoredRecord<K, Definition>,
  expectedDigest: string,
  codec: PreparedStoredRecordCodec<K, Definition>,
): boolean {
  let raw: unknown;
  try {
    raw = Reflect.apply(codec.encode, undefined, [record]);
  } catch {
    return false;
  }
  const copied = copyCanonicalBytes(raw, MAX_STORED_RECORD_BYTES);
  return copied !== undefined && sha256Digest(copied) === expectedDigest;
}

function readStoredRecord<K extends string, Definition>(
  input: unknown,
  envelopeRef: ExactRef<K>,
  owner: OwnerScope,
  expectedDigest: string,
  codec: PreparedStoredRecordCodec<K, Definition>,
): StoredRecordInfo<K, Definition> | undefined {
  const record = input as AdminStoredRecord<K, Definition>;
  const common = readClosedDataObjectWithOptional(input, ["recordType"], ["snapshot", "tombstone"]);
  if (!common || typeof common.values.recordType !== "string") {
    return undefined;
  }
  if (common.values.recordType === "live") {
    const values = readClosedDataObject(input, LIVE_RECORD_KEYS);
    if (!values) {
      return undefined;
    }
    const snapshot = readValidatedSnapshot<K, Definition>(values.snapshot, envelopeRef.kind, owner);
    if (!snapshot || !sameRef(snapshot.ref, envelopeRef) || !verifyStoredRecordDigest(record, expectedDigest, codec)) {
      return undefined;
    }
    return Object.freeze({ recordType: "live" as const, snapshot });
  }
  if (common.values.recordType === "tombstone") {
    const values = readClosedDataObject(input, TOMBSTONE_RECORD_KEYS);
    if (!values) {
      return undefined;
    }
    const tombstone = readTombstone(values.tombstone, envelopeRef.kind);
    if (!tombstone || !sameRef(tombstone.ref, envelopeRef) || !verifyStoredRecordDigest(record, expectedDigest, codec)) {
      return undefined;
    }
    return Object.freeze({
      recordType: "tombstone" as const,
      ref: tombstone.ref,
      previousRef: tombstone.previousRef,
    });
  }
  return undefined;
}

function readStoredEnvelope<K extends string, Definition>(
  input: unknown,
  owner: OwnerScope,
  expectedOwnerDigest: string,
  kind: K,
  codec: PreparedStoredRecordCodec<K, Definition>,
): Readonly<{ readonly ref: ExactRef<K>; readonly record: StoredRecordInfo<K, Definition> }> | undefined {
  const values = readClosedDataObject(input, ENVELOPE_KEYS);
  if (!values || values.ownerDigest !== expectedOwnerDigest || values.codecVersion !== codec.codecVersion || !isDigest(values.valueDigest)) {
    return undefined;
  }
  const ref = readExactRefForStoredRecord(values.ref, kind);
  if (!ref) {
    return undefined;
  }
  const record = readStoredRecord<K, Definition>(values.value, ref, owner, values.valueDigest, codec);
  if (!record) {
    return undefined;
  }
  return Object.freeze({ ref, record });
}

function compareRefOrder<K extends string>(left: ExactRef<K>, right: ExactRef<K>): number {
  if (left.id < right.id) {
    return -1;
  }
  if (left.id > right.id) {
    return 1;
  }
  return left.revision - right.revision;
}

function readStorePage<K extends string, Definition>(
  input: unknown,
  limit: number,
  owner: OwnerScope,
  expectedOwnerDigest: string,
  kind: K,
  codec: PreparedStoredRecordCodec<K, Definition>,
): Readonly<{
  readonly items: readonly Readonly<{ readonly ref: ExactRef<K>; readonly record: StoredRecordInfo<K, Definition> }>[];
  readonly snapshotDigest: string;
  readonly nextCursor?: string;
}> | undefined {
  const page = readClosedDataObjectWithOptional(input, PAGE_REQUIRED_KEYS, PAGE_OPTIONAL_KEYS);
  if (!page || !isDigest(page.values.snapshotDigest) || !Array.isArray(page.values.items)) {
    return undefined;
  }
  if (page.present.nextCursor && !isCursor(page.values.nextCursor)) {
    return undefined;
  }
  const rawItems = page.values.items;
  try {
    if (Object.getPrototypeOf(rawItems) !== Array.prototype || rawItems.length > limit) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(rawItems);
    if (!hasOnlyExpectedKeys(ownKeys, [...Array.from({ length: rawItems.length }, (_, index) => String(index)), "length"])) {
      return undefined;
    }
    const entries: Array<Readonly<{ readonly ref: ExactRef<K>; readonly record: StoredRecordInfo<K, Definition> }>> = [];
    let previous: ExactRef<K> | undefined;
    for (let index = 0; index < rawItems.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(rawItems, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      const envelope = readStoredEnvelope<K, Definition>(
        descriptor.value,
        owner,
        expectedOwnerDigest,
        kind,
        codec,
      );
      if (!envelope || (previous !== undefined && compareRefOrder(previous, envelope.ref) >= 0)) {
        return undefined;
      }
      entries.push(envelope);
      previous = envelope.ref;
    }
    const result: {
      items: readonly Readonly<{ readonly ref: ExactRef<K>; readonly record: StoredRecordInfo<K, Definition> }>[];
      snapshotDigest: string;
      nextCursor?: string;
    } = {
      items: Object.freeze(entries),
      snapshotDigest: page.values.snapshotDigest,
    };
    if (page.present.nextCursor) {
      result.nextCursor = page.values.nextCursor as string;
    }
    return Object.freeze(result);
  } catch {
    return undefined;
  }
}

function reconstructRuntimeHostError(error: unknown): RuntimeHostError {
  if (!(error instanceof Error) || !Object.isFrozen(error)) {
    return createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
  try {
    const name = Object.getOwnPropertyDescriptor(error, "name");
    const message = Object.getOwnPropertyDescriptor(error, "message");
    if (!name || !("value" in name) || name.value !== "RuntimeHostError" ||
      !message || !("value" in message) || typeof message.value !== "string") {
      return createRuntimeHostError("STORAGE_UNAVAILABLE");
    }
    const context: { safeRef?: string; causeRef?: string; currentRevision?: number } = {};
    let code: unknown;
    let retry: unknown;
    let recovery: unknown;
    const enumerableKeys: PropertyKey[] = [];
    for (const key of Reflect.ownKeys(error)) {
      const descriptor = Object.getOwnPropertyDescriptor(error, key);
      if (!descriptor || !descriptor.enumerable) {
        continue;
      }
      enumerableKeys.push(key);
      if (typeof key !== "string" || !("value" in descriptor)) {
        return createRuntimeHostError("STORAGE_UNAVAILABLE");
      }
      const runtimeErrorKey = key as typeof RUNTIME_ERROR_KEYS[number];
      if (!RUNTIME_ERROR_KEYS.includes(runtimeErrorKey)) {
        return createRuntimeHostError("STORAGE_UNAVAILABLE");
      }
      if (runtimeErrorKey === "code") {
        code = descriptor.value;
      } else if (runtimeErrorKey === "retry") {
        retry = descriptor.value;
      } else if (runtimeErrorKey === "recovery") {
        recovery = descriptor.value;
      } else if (runtimeErrorKey === "safeRef") {
        if (typeof descriptor.value !== "string" ||
          utf8Length(descriptor.value) < 1 || utf8Length(descriptor.value) > 256 ||
          !SAFE_RUNTIME_REF_PATTERN.test(descriptor.value)) {
          return createRuntimeHostError("STORAGE_UNAVAILABLE");
        }
        context.safeRef = descriptor.value;
      } else if (runtimeErrorKey === "causeRef") {
        if (typeof descriptor.value !== "string" ||
          utf8Length(descriptor.value) < 1 || utf8Length(descriptor.value) > 256 ||
          !SAFE_RUNTIME_REF_PATTERN.test(descriptor.value)) {
          return createRuntimeHostError("STORAGE_UNAVAILABLE");
        }
        context.causeRef = descriptor.value;
      } else if (typeof descriptor.value !== "number" ||
        !Number.isInteger(descriptor.value) || descriptor.value < 0 || descriptor.value > 2_147_483_647) {
        return createRuntimeHostError("STORAGE_UNAVAILABLE");
      } else {
        context.currentRevision = descriptor.value;
      }
    }
    if (!enumerableKeys.includes("code") || !enumerableKeys.includes("retry") || !enumerableKeys.includes("recovery") ||
      typeof code !== "string" || message.value !== code) {
      return createRuntimeHostError("STORAGE_UNAVAILABLE");
    }
    const rebuilt = createRuntimeHostError(code as RuntimeHostErrorCode, context);
    if (rebuilt.code !== code || rebuilt.retry !== retry || rebuilt.recovery !== recovery) {
      return createRuntimeHostError("STORAGE_UNAVAILABLE");
    }
    return rebuilt;
  } catch {
    return createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
}

function rethrowStoreFailure<K extends string>(error: unknown, kind: K): never {
  const normalized = reconstructRuntimeHostError(error);
  if (normalized.code === "CURSOR_INVALID") {
    throw createAdminError({ code: "CURSOR_INVALID", kind });
  }
  throw normalized;
}

function prepareService<K extends string, Definition, Filter, Summary>(
  input: unknown,
): PreparedService<K, Definition, Filter, Summary> {
  const values = readClosedDataObject(input, SERVICE_OPTION_KEYS);
  if (!values || typeof values.store !== "object" || values.store === null) {
    return contractMismatch();
  }
  const owner = copyValidatedOwner(values.owner);
  const storedRecordCodec = prepareStoredRecordCodec<K, Definition>(values.storedRecordCodec);
  const queryCodec = prepareQueryCodec<K, Definition, Filter, Summary>(values.queryCodec);
  let storeGet: unknown;
  let storeList: unknown;
  try {
    storeGet = Reflect.get(values.store, "get");
    storeList = Reflect.get(values.store, "list");
  } catch {
    return contractMismatch();
  }
  if (typeof storeGet !== "function" || typeof storeList !== "function") {
    return contractMismatch();
  }
  if (storedRecordCodec.codecId !== `admin-stored-record-${queryCodec.kind}`) {
    return contractMismatch();
  }
  return Object.freeze({
    owner: owner.owner,
    ownerDigest: owner.digest,
    store: values.store as AtomicStorePort,
    storeGet: storeGet as AtomicStorePort["get"],
    storeList: storeList as AtomicStorePort["list"],
    storedRecordCodec,
    queryCodec,
  });
}

export function canonicalizeAdminQuery<K extends string, Definition, Filter, Summary>(
  input: Readonly<{
    owner: OwnerScope;
    filter: unknown;
    codec: AdminQueryCodec<K, Definition, Filter, Summary>;
  }>,
): CanonicalAdminQuery<K, Filter> {
  const values = readClosedDataObject(input, CANONICALIZE_INPUT_KEYS);
  if (!values) {
    return queryInvalid();
  }
  const owner = copyValidatedOwner(values.owner);
  const codec = prepareQueryCodec<K, Definition, Filter, Summary>(values.codec);
  return canonicalizePreparedQuery(owner.owner, values.filter, codec);
}

export function createAdminQueryService<K extends string, Definition, Filter, Summary>(
  options: Readonly<{
    owner: OwnerScope;
    store: AtomicStorePort;
    storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>;
    queryCodec: AdminQueryCodec<K, Definition, Filter, Summary>;
  }>,
): AdminQueryService<K, Definition, Filter, Summary> {
  const prepared = prepareService<K, Definition, Filter, Summary>(options);

  const get = async (input: ExactRef<K>): Promise<AdminSnapshot<K, Definition>> => {
    const ref = validateExactRef(input, prepared.queryCodec.kind);
    let envelope: StoredEnvelope<AdminStoredRecord<K, Definition>> | null;
    try {
      envelope = await Reflect.apply(prepared.storeGet, prepared.store, [Object.freeze({
        owner: prepared.owner,
        kind: ref.kind,
        id: ref.id,
        codec: prepared.storedRecordCodec.codec,
      })]);
    } catch (error) {
      return rethrowStoreFailure(error, prepared.queryCodec.kind);
    }
    if (envelope === null) {
      throw createAdminError({ code: "RESOURCE_NOT_FOUND", kind: prepared.queryCodec.kind });
    }
    const stored = readStoredEnvelope<K, Definition>(
      envelope,
      prepared.owner,
      prepared.ownerDigest,
      prepared.queryCodec.kind,
      prepared.storedRecordCodec,
    );
    if (!stored) {
      return storageCorrupt();
    }
    if (stored.record.recordType === "live") {
      if (!sameRef(stored.record.snapshot.ref, ref)) {
        throw createAdminError({ code: "RESOURCE_NOT_FOUND", kind: prepared.queryCodec.kind });
      }
      return stored.record.snapshot;
    }
    if (sameRef(stored.record.ref, ref) || sameRef(stored.record.previousRef, ref)) {
      throw createAdminError({ code: "RESOURCE_TOMBSTONED", kind: prepared.queryCodec.kind, ref });
    }
    throw createAdminError({ code: "RESOURCE_NOT_FOUND", kind: prepared.queryCodec.kind });
  };

  const list = async (input: Readonly<{ filter: Readonly<Filter>; limit: number; cursor?: string }>): Promise<StablePage<Summary>> => {
    const listInput = readListInput(input);
    const query = canonicalizePreparedQuery(prepared.owner, listInput.filter, prepared.queryCodec);
    const request: {
      owner: OwnerScope;
      kind: K;
      queryFingerprint: AdminQueryDigest;
      limit: number;
      codec: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>;
      cursor?: string;
    } = {
      owner: prepared.owner,
      kind: query.kind,
      queryFingerprint: query.queryFingerprint,
      limit: listInput.limit,
      codec: prepared.storedRecordCodec.codec,
    };
    if (listInput.hasCursor) {
      request.cursor = listInput.cursor as string;
    }

    let rawPage: StablePage<StoredEnvelope<AdminStoredRecord<K, Definition>>>;
    try {
      rawPage = await Reflect.apply(prepared.storeList, prepared.store, [Object.freeze(request)]);
    } catch (error) {
      return rethrowStoreFailure(error, prepared.queryCodec.kind);
    }
    const page = readStorePage<K, Definition>(
      rawPage,
      listInput.limit,
      prepared.owner,
      prepared.ownerDigest,
      query.kind,
      prepared.storedRecordCodec,
    );
    if (!page) {
      return storageCorrupt();
    }

    const summaries: Summary[] = [];
    for (const item of page.items) {
      if (item.record.recordType === "tombstone") {
        continue;
      }
      let matches: unknown;
      try {
        matches = Reflect.apply(prepared.queryCodec.matches, undefined, [item.record.snapshot, query.filter]);
      } catch {
        return contractMismatch();
      }
      if (typeof matches !== "boolean") {
        return contractMismatch();
      }
      if (!matches) {
        continue;
      }
      let projected: unknown;
      try {
        projected = Reflect.apply(prepared.queryCodec.projectSummary, undefined, [item.record.snapshot]);
      } catch {
        return contractMismatch();
      }
      const copiedSummary = copySafeValue(projected, prepared.queryCodec.maxCanonicalSummaryBytes * 4);
      if (!copiedSummary.ok) {
        return contractMismatch();
      }
      let firstRaw: unknown;
      let secondRaw: unknown;
      try {
        firstRaw = Reflect.apply(prepared.queryCodec.canonicalSummaryBytes, undefined, [copiedSummary.value as Readonly<Summary>]);
        secondRaw = Reflect.apply(prepared.queryCodec.canonicalSummaryBytes, undefined, [copiedSummary.value as Readonly<Summary>]);
      } catch {
        return contractMismatch();
      }
      const first = copyCanonicalBytes(firstRaw, prepared.queryCodec.maxCanonicalSummaryBytes);
      const second = copyCanonicalBytes(secondRaw, prepared.queryCodec.maxCanonicalSummaryBytes);
      if (!first || !second || !bytesEqual(first, second)) {
        return contractMismatch();
      }
      summaries.push(copiedSummary.value as Summary);
    }

    const output: { items: readonly Summary[]; snapshotDigest: string; nextCursor?: string } = {
      items: Object.freeze(summaries.slice()),
      snapshotDigest: page.snapshotDigest,
    };
    if (page.nextCursor !== undefined) {
      output.nextCursor = page.nextCursor;
    }
    return Object.freeze(output);
  };

  return Object.freeze({ get, list });
}
