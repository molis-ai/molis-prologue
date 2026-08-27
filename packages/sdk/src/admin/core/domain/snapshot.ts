import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { createAdminError } from "./errors.js";
import { canonicalExactRefBytes, validateExactRef } from "./exact-ref.js";

export type AdminResourceState = "active" | "disabled" | "tombstoned";

export interface AdminSnapshot<K extends string, T> {
  readonly ref: ExactRef<K>;
  readonly owner: OwnerScope;
  readonly state: "active" | "disabled";
  readonly fingerprint: `sha256:${string}`;
  readonly value: Readonly<T>;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface AdminSnapshotCodec<K extends string, T> {
  readonly kind: K;
  readonly schemaVersion: string;
  readonly maxCanonicalBytes: number;
  readonly parse: (input: unknown) => T;
  readonly canonicalBytes: (value: Readonly<T>) => Uint8Array;
}

declare const canonicalAdminDefinitionBrand: unique symbol;

export interface CanonicalAdminDefinition<K extends string, T> {
  readonly [canonicalAdminDefinitionBrand]: true;
  readonly kind: K;
  readonly schemaVersion: string;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly value: Readonly<T>;
}

class CanonicalAdminDefinitionIssuer<K extends string, T> implements CanonicalAdminDefinition<K, T> {
  declare readonly [canonicalAdminDefinitionBrand]: true;
  declare readonly kind: K;
  declare readonly schemaVersion: string;
  declare readonly definitionFingerprint: `sha256:${string}`;
  declare readonly value: Readonly<T>;

  #issued(): void {}

  private constructor(
    kind: K,
    schemaVersion: string,
    definitionFingerprint: `sha256:${string}`,
    value: Readonly<T>,
  ) {
    Object.defineProperties(this, {
      kind: { configurable: false, enumerable: true, value: kind, writable: false },
      schemaVersion: { configurable: false, enumerable: true, value: schemaVersion, writable: false },
      definitionFingerprint: { configurable: false, enumerable: true, value: definitionFingerprint, writable: false },
      value: { configurable: false, enumerable: true, value, writable: false },
    });
    Object.setPrototypeOf(this, null);
    Object.freeze(this);
  }

  static issue<K extends string, T>(
    kind: K,
    schemaVersion: string,
    definitionFingerprint: `sha256:${string}`,
    value: Readonly<T>,
  ): CanonicalAdminDefinition<K, T> {
    return new CanonicalAdminDefinitionIssuer(kind, schemaVersion, definitionFingerprint, value);
  }

  static isIssued(value: object): value is CanonicalAdminDefinition<string, unknown> {
    return #issued in value;
  }
}

Object.freeze(CanonicalAdminDefinitionIssuer.prototype);
Object.freeze(CanonicalAdminDefinitionIssuer);

type CodecValues = Readonly<{
  readonly kind: string;
  readonly schemaVersion: string;
  readonly maxCanonicalBytes: number;
  readonly parse: (input: unknown) => unknown;
  readonly canonicalBytes: (value: Readonly<unknown>) => unknown;
}>;

type DefinitionValues = Readonly<{
  readonly kind: string;
  readonly schemaVersion: string;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly value: unknown;
}>;

type SnapshotInputValues = Readonly<{
  readonly ref: unknown;
  readonly owner: unknown;
  readonly state: unknown;
  readonly definition: unknown;
  readonly createdAtMs: unknown;
  readonly updatedAtMs: unknown;
}>;

type SafeCopySuccess = Readonly<{ readonly ok: true; readonly value: unknown }>;
type SafeCopyFailure = Readonly<{ readonly ok: false }>;
type SafeCopyResult = SafeCopySuccess | SafeCopyFailure;

type SafeEntry = Readonly<{ readonly key: string; readonly value: unknown }>;

type SafeContainer = Readonly<{
  readonly source: object;
  readonly target: object;
  readonly entries: readonly SafeEntry[];
}>;

type SafeCopyTask =
  | Readonly<{
    readonly type: "visit";
    readonly source: unknown;
    readonly depth: number;
    readonly parent: object | undefined;
    readonly key: string | undefined;
  }>
  | Readonly<{
    readonly type: "freeze";
    readonly target: object;
  }>;

const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SCHEMA_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$/;
const APP_ID_PATTERN = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const OWNER_SUBJECT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;
const CODEC_KEYS = Object.freeze(["kind", "schemaVersion", "maxCanonicalBytes", "parse", "canonicalBytes"] as const);
const DEFINITION_KEYS = Object.freeze(["kind", "schemaVersion", "definitionFingerprint", "value"] as const);
const SNAPSHOT_INPUT_KEYS = Object.freeze(["ref", "owner", "state", "definition", "createdAtMs", "updatedAtMs"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const MAX_CANONICAL_BYTES = 1_048_576;
const MAX_CONTAINER_DEPTH = 64;
const MAX_VALUE_NODES = 262_144;
const MAX_ARRAY_LENGTH = 65_536;
const MAX_OBJECT_PROPERTIES = 4_096;

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const length = new TextEncoder().encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isExactKind(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 64) && KIND_PATTERN.test(value);
}

function isSchemaVersion(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 64) && SCHEMA_VERSION_PATTERN.test(value);
}

function isMaxCanonicalBytes(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_CANONICAL_BYTES;
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

function hasExactStringKeys(keys: readonly PropertyKey[], expected: readonly string[]): boolean {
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

function readClosedDataValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    if (!hasExactStringKeys(Reflect.ownKeys(input), expectedKeys)) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function readCodecValues(codec: unknown): CodecValues | undefined {
  const values = readClosedDataValues(codec, CODEC_KEYS);
  if (!values) {
    return undefined;
  }
  const kind = values[0];
  const schemaVersion = values[1];
  const maxCanonicalBytes = values[2];
  const parse = values[3];
  const canonicalBytes = values[4];
  if (
    !isExactKind(kind) ||
    !isSchemaVersion(schemaVersion) ||
    !isMaxCanonicalBytes(maxCanonicalBytes) ||
    typeof parse !== "function" ||
    typeof canonicalBytes !== "function"
  ) {
    return undefined;
  }
  return Object.freeze({
    kind,
    schemaVersion,
    maxCanonicalBytes,
    parse: parse as (input: unknown) => unknown,
    canonicalBytes: canonicalBytes as (value: Readonly<unknown>) => unknown,
  });
}

function addTextBudget(total: number, value: string, maximum: number): number | undefined {
  const next = total + new TextEncoder().encode(value).byteLength;
  return next <= maximum ? next : undefined;
}

function inspectArray(value: object, textBytes: number, maximumTextBytes: number): Readonly<{
  readonly entries: readonly SafeEntry[];
  readonly textBytes: number;
}> | undefined {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      typeof lengthDescriptor.writable !== "boolean" ||
      lengthDescriptor.configurable !== false ||
      typeof lengthDescriptor.value !== "number" ||
      !Number.isInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0 ||
      lengthDescriptor.value > MAX_ARRAY_LENGTH
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== length + 1) {
      return undefined;
    }
    for (const key of ownKeys) {
      if (typeof key !== "string") {
        return undefined;
      }
    }
    const entries: SafeEntry[] = [];
    for (let index = 0; index < length; index += 1) {
      const key = String(index);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      entries.push(Object.freeze({ key, value: descriptor.value }));
    }
    return Object.freeze({ entries: Object.freeze(entries), textBytes });
  } catch {
    return undefined;
  }
}

function inspectObject(value: object, textBytes: number, maximumTextBytes: number): Readonly<{
  readonly entries: readonly SafeEntry[];
  readonly textBytes: number;
}> | undefined {
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(value);
    if (keys.length > MAX_OBJECT_PROPERTIES) {
      return undefined;
    }
    const entries: SafeEntry[] = [];
    let nextTextBytes = textBytes;
    for (const key of keys) {
      if (typeof key !== "string") {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      const next = addTextBudget(nextTextBytes, key, maximumTextBytes);
      if (next === undefined) {
        return undefined;
      }
      nextTextBytes = next;
      entries.push(Object.freeze({ key, value: descriptor.value }));
    }
    return Object.freeze({ entries: Object.freeze(entries), textBytes: nextTextBytes });
  } catch {
    return undefined;
  }
}

function inspectSafeContainer(value: object, textBytes: number, maximumTextBytes: number): SafeContainer | undefined {
  const inspection = Array.isArray(value)
    ? inspectArray(value, textBytes, maximumTextBytes)
    : inspectObject(value, textBytes, maximumTextBytes);
  if (!inspection) {
    return undefined;
  }
  const target: object = Array.isArray(value) ? [] : {};
  return Object.freeze({ source: value, target, entries: inspection.entries });
}

function copySafeValue(input: unknown, maxCanonicalBytes: number): SafeCopyResult {
  const maximumTextBytes = 4 * maxCanonicalBytes;
  const seen = new WeakSet<object>();
  const tasks: SafeCopyTask[] = [{
    type: "visit",
    source: input,
    depth: 0,
    parent: undefined,
    key: undefined,
  }];
  let rootSet = false;
  let rootValue: unknown;
  let nodes = 0;
  let textBytes = 0;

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

      nodes += 1;
      if (nodes > MAX_VALUE_NODES) {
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
        const nextTextBytes = addTextBudget(textBytes, value, maximumTextBytes);
        if (nextTextBytes === undefined || !attach(task.parent, task.key, value)) {
          return Object.freeze({ ok: false });
        }
        textBytes = nextTextBytes;
        continue;
      }
      if (typeof value === "number" && Number.isFinite(value)) {
        if (!attach(task.parent, task.key, value)) {
          return Object.freeze({ ok: false });
        }
        continue;
      }
      if (typeof value !== "object" || value === null || task.depth > MAX_CONTAINER_DEPTH || seen.has(value)) {
        return Object.freeze({ ok: false });
      }
      seen.add(value);
      const container = inspectSafeContainer(value, textBytes, maximumTextBytes);
      if (!container || !attach(task.parent, task.key, container.target)) {
        return Object.freeze({ ok: false });
      }
      textBytes = Array.isArray(container.source)
        ? textBytes
        : container.entries.reduce((total, entry) => total + new TextEncoder().encode(entry.key).byteLength, textBytes);
      if (textBytes > maximumTextBytes) {
        return Object.freeze({ ok: false });
      }
      tasks.push({ type: "freeze", target: container.target });
      for (let index = container.entries.length - 1; index >= 0; index -= 1) {
        const entry = container.entries[index];
        if (!entry) {
          return Object.freeze({ ok: false });
        }
        tasks.push({
          type: "visit",
          source: entry.value,
          depth: task.depth + 1,
          parent: container.target,
          key: entry.key,
        });
      }
    }
  } catch {
    return Object.freeze({ ok: false });
  }

  return rootSet ? Object.freeze({ ok: true, value: rootValue }) : Object.freeze({ ok: false });
}

function copyCanonicalBytes(value: unknown, maximumLength: number): Uint8Array | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Uint8Array.prototype || !(value instanceof Uint8Array)) {
      return undefined;
    }
    const buffer = value.buffer;
    if (!(buffer instanceof ArrayBuffer) || Reflect.get(buffer, "resizable") !== false) {
      return undefined;
    }
    const length = value.byteLength;
    if (!Number.isInteger(length) || length < 1 || length > maximumLength) {
      return undefined;
    }
    const copy = new Uint8Array(length);
    copy.set(value);
    return copy;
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
  const output = new Uint8Array(bytes.byteLength + 4);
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
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function definitionFingerprint(kind: string, schemaVersion: string, canonicalBytes: Uint8Array): `sha256:${string}` {
  const encoder = new TextEncoder();
  return sha256Digest(concatenate([
    encoder.encode("prologue-admin-definition-v1\0"),
    frame(encoder.encode(kind)),
    frame(encoder.encode(schemaVersion)),
    frame(canonicalBytes),
  ]));
}

function readDefinitionValues(input: unknown): DefinitionValues | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (
      !CanonicalAdminDefinitionIssuer.isIssued(input) ||
      Object.getPrototypeOf(input) !== null ||
      !Object.isFrozen(input)
    ) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (!hasExactStringKeys(ownKeys, DEFINITION_KEYS)) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of DEFINITION_KEYS) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    const kind = values[0];
    const schemaVersion = values[1];
    const fingerprint = values[2];
    if (!isExactKind(kind) || !isSchemaVersion(schemaVersion) || typeof fingerprint !== "string" || !FINGERPRINT_PATTERN.test(fingerprint)) {
      return undefined;
    }
    return Object.freeze({ kind, schemaVersion, definitionFingerprint: fingerprint as `sha256:${string}`, value: values[3] });
  } catch {
    return undefined;
  }
}

function readOwnerScope(input: unknown): OwnerScope | undefined {
  const values = readClosedDataValues(input, OWNER_KEYS);
  if (!values) {
    return undefined;
  }
  const appId = values[0];
  const ownerSubjectId = values[1];
  if (
    typeof appId !== "string" ||
    !hasUtf8Length(appId, 1, 128) ||
    !APP_ID_PATTERN.test(appId) ||
    typeof ownerSubjectId !== "string" ||
    !hasUtf8Length(ownerSubjectId, 1, 256) ||
    !OWNER_SUBJECT_PATTERN.test(ownerSubjectId)
  ) {
    return undefined;
  }
  return Object.freeze({ appId, ownerSubjectId });
}

function readSnapshotInput(input: unknown): SnapshotInputValues | undefined {
  const values = readClosedDataValues(input, SNAPSHOT_INPUT_KEYS);
  if (!values) {
    return undefined;
  }
  return Object.freeze({
    ref: values[0],
    owner: values[1],
    state: values[2],
    definition: values[3],
    createdAtMs: values[4],
    updatedAtMs: values[5],
  });
}

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

function rejectContract(causeRef: "codec.descriptor" | "codec.value_graph" | "codec.canonical_bytes" | "codec.nondeterministic" | "definition.brand"): never {
  throw createAdminError({ code: "CONTRACT_MISMATCH", causeRef });
}

export function canonicalizeAdminDefinition<K extends string, T>(
  input: unknown,
  codec: AdminSnapshotCodec<K, T>,
): CanonicalAdminDefinition<K, T> {
  const values = readCodecValues(codec);
  if (!values) {
    return rejectContract("codec.descriptor");
  }

  let parsed: unknown;
  try {
    parsed = Reflect.apply(values.parse, undefined, [input]);
  } catch {
    return rejectInput();
  }
  const copiedValue = copySafeValue(parsed, values.maxCanonicalBytes);
  if (!copiedValue.ok) {
    return rejectContract("codec.value_graph");
  }

  let firstRaw: unknown;
  try {
    firstRaw = Reflect.apply(values.canonicalBytes, undefined, [copiedValue.value]);
  } catch {
    return rejectContract("codec.canonical_bytes");
  }
  const first = copyCanonicalBytes(firstRaw, values.maxCanonicalBytes);
  if (!first) {
    return rejectContract("codec.canonical_bytes");
  }

  let secondRaw: unknown;
  try {
    secondRaw = Reflect.apply(values.canonicalBytes, undefined, [copiedValue.value]);
  } catch {
    return rejectContract("codec.canonical_bytes");
  }
  const second = copyCanonicalBytes(secondRaw, values.maxCanonicalBytes);
  if (!second) {
    return rejectContract("codec.canonical_bytes");
  }
  if (!bytesEqual(first, second)) {
    return rejectContract("codec.nondeterministic");
  }

  return CanonicalAdminDefinitionIssuer.issue(
    values.kind as K,
    values.schemaVersion,
    definitionFingerprint(values.kind, values.schemaVersion, first),
    copiedValue.value as Readonly<T>,
  );
}

export function createImmutableAdminSnapshot<K extends string, T>(
  input: Readonly<{
    ref: ExactRef<K>;
    owner: OwnerScope;
    state: "active" | "disabled";
    definition: CanonicalAdminDefinition<K, T>;
    createdAtMs: number;
    updatedAtMs: number;
  }>,
): AdminSnapshot<K, T> {
  const values = readSnapshotInput(input);
  if (!values) {
    return rejectInput();
  }
  const definition = readDefinitionValues(values.definition);
  if (!definition) {
    return rejectContract("definition.brand");
  }
  const copiedValue = copySafeValue(definition.value, MAX_CANONICAL_BYTES);
  if (!copiedValue.ok) {
    return rejectContract("definition.brand");
  }
  const ref = validateExactRef(values.ref, definition.kind as K);
  const owner = readOwnerScope(values.owner);
  if (!owner) {
    return rejectInput();
  }
  if (values.state !== "active" && values.state !== "disabled") {
    return rejectInput();
  }
  if (!isTimestamp(values.createdAtMs)) {
    return rejectInput();
  }
  if (!isTimestamp(values.updatedAtMs) || values.createdAtMs > values.updatedAtMs) {
    return rejectInput();
  }
  const state = values.state;
  const createdAtMs = values.createdAtMs;
  const updatedAtMs = values.updatedAtMs;
  const encoder = new TextEncoder();
  const ownerJson = `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`;
  const factsJson = `{"state":${JSON.stringify(state)},"schemaVersion":${JSON.stringify(definition.schemaVersion)},"createdAtMs":${createdAtMs},"updatedAtMs":${updatedAtMs}}`;
  const fingerprint = sha256Digest(concatenate([
    encoder.encode("prologue-admin-snapshot-v1\0"),
    frame(canonicalExactRefBytes(ref, definition.kind as K)),
    frame(encoder.encode(ownerJson)),
    frame(encoder.encode(factsJson)),
    frame(encoder.encode(definition.definitionFingerprint)),
  ]));
  return Object.freeze({
    ref,
    owner,
    state,
    fingerprint,
    value: copiedValue.value as Readonly<T>,
    createdAtMs,
    updatedAtMs,
  });
}
