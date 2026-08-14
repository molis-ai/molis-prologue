import type { CanonicalJson } from "./contract-schema.js";

export interface CanonicalJsonEncodingLimitsV1 {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxObjectProperties: number;
  readonly maxArrayItems: number;
  readonly maxStringUtf8Bytes: number;
  readonly maxCanonicalBytes: number;
}

export type CanonicalJsonEncodingIssueCodeV1 =
  | "CANONICAL_JSON_CALL_INVALID"
  | "CANONICAL_JSON_LIMIT_INVALID"
  | "CANONICAL_JSON_SHAPE_INVALID"
  | "CANONICAL_JSON_NUMBER_UNSAFE"
  | "CANONICAL_JSON_UNICODE_INVALID"
  | "CANONICAL_JSON_DEPTH_EXCEEDED"
  | "CANONICAL_JSON_NODES_EXCEEDED"
  | "CANONICAL_JSON_OBJECT_PROPERTIES_EXCEEDED"
  | "CANONICAL_JSON_ARRAY_ITEMS_EXCEEDED"
  | "CANONICAL_JSON_STRING_BYTES_EXCEEDED"
  | "CANONICAL_JSON_BYTES_EXCEEDED";

export type CanonicalJsonEncodingResultV1 =
  | Readonly<{
      status: "valid";
      value: CanonicalJson;
      bytes: Readonly<Uint8Array>;
      canonicalJsonUtf8Bytes: number;
    }>
  | Readonly<{
      status: "invalid";
      issue: Readonly<{
        code: CanonicalJsonEncodingIssueCodeV1;
        path: string;
      }>;
    }>;

const WRAPPER_KEYS = ["schemaVersion", "value", "limits"] as const;
const LIMIT_FIELDS = [
  "maxDepth",
  "maxNodes",
  "maxObjectProperties",
  "maxArrayItems",
  "maxStringUtf8Bytes",
  "maxCanonicalBytes",
] as const;
const HARD_MAXIMA: Readonly<Record<(typeof LIMIT_FIELDS)[number], number>> = {
  maxDepth: 256,
  maxNodes: 1_000_000,
  maxObjectProperties: 100_000,
  maxArrayItems: 100_000,
  maxStringUtf8Bytes: 8_388_608,
  maxCanonicalBytes: 16_777_216,
};
const HEX = "0123456789abcdef";

class EncodingFailure {
  readonly code: CanonicalJsonEncodingIssueCodeV1;
  readonly path: string;

  constructor(code: CanonicalJsonEncodingIssueCodeV1, path: string) {
    this.code = code;
    this.path = path;
  }
}

type CopyContext = {
  readonly limits: CanonicalJsonEncodingLimitsV1;
  nodes: number;
  readonly active: WeakSet<object>;
};

function fail(code: CanonicalJsonEncodingIssueCodeV1, path: string): never {
  throw new EncodingFailure(code, boundPath(path));
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8ByteLength(value: string): number {
  let total = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x7f) total += 1;
    else if (code <= 0x7ff) total += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      total += 4;
      index += 1;
    } else {
      total += 3;
    }
  }
  return total;
}

function pointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function boundPath(path: string): string {
  if (!hasUnpairedSurrogate(path) && utf8ByteLength(path) <= 256) return path;
  const cut = path.lastIndexOf("/");
  if (cut <= 0) return "";
  return boundPath(path.slice(0, cut));
}

function childPath(parent: string, segment: string): string {
  if (hasUnpairedSurrogate(segment)) return parent;
  const next = `${parent}/${pointerSegment(segment)}`;
  return utf8ByteLength(next) > 256 ? parent : next;
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return descriptor.enumerable === true
    && Object.prototype.hasOwnProperty.call(descriptor, "value")
    && typeof descriptor.get !== "function"
    && typeof descriptor.set !== "function";
}

function safePrototype(value: object): object | null | undefined {
  try {
    return Object.getPrototypeOf(value);
  } catch {
    return undefined;
  }
}

function safeOwnKeys(value: object): Array<string | symbol> | undefined {
  try {
    return Reflect.ownKeys(value);
  } catch {
    return undefined;
  }
}

function safeDescriptor(value: object, key: PropertyKey): PropertyDescriptor | undefined | null {
  try {
    return Object.getOwnPropertyDescriptor(value, key);
  } catch {
    return null;
  }
}

function safeIsArray(value: object): boolean | undefined {
  try {
    return Array.isArray(value);
  } catch {
    return undefined;
  }
}

function parseArrayIndex(key: string): number | null {
  if (key === "0") return 0;
  if (key.length === 0 || key[0] === "0") return null;
  let value = 0;
  for (let index = 0; index < key.length; index += 1) {
    const character = key[index];
    if (character === undefined || character < "0" || character > "9") return null;
    value = (value * 10) + (character.charCodeAt(0) - 0x30);
    if (!Number.isSafeInteger(value)) return null;
  }
  return value;
}

function inspectClosedOwnData(
  value: unknown,
  failCode: CanonicalJsonEncodingIssueCodeV1,
  path: string,
): object {
  if (value === null || typeof value !== "object") fail(failCode, path);
  const objectValue = value;
  const isArray = safeIsArray(objectValue);
  if (isArray === undefined) fail(failCode, path);
  if (isArray) fail(failCode, path);
  if (safePrototype(objectValue) !== Object.prototype) fail(failCode, path);
  const keys = safeOwnKeys(objectValue);
  if (keys === undefined) fail(failCode, path);
  for (const key of keys) {
    if (typeof key !== "string") fail(failCode, path);
    const fieldPath = childPath(path, key);
    const descriptor = safeDescriptor(objectValue, key);
    if (descriptor === null || descriptor === undefined || !isDataDescriptor(descriptor)) {
      fail(failCode, fieldPath === path ? path : fieldPath);
    }
  }
  return objectValue;
}

function ownStringKeys(value: object, failCode: CanonicalJsonEncodingIssueCodeV1, path: string): string[] {
  const keys = safeOwnKeys(value);
  if (keys === undefined) fail(failCode, path);
  const stringKeys: string[] = [];
  for (const key of keys) {
    if (typeof key !== "string") fail(failCode, path);
    stringKeys.push(key);
  }
  return stringKeys;
}

function ownDataValue(value: object, key: string, failCode: CanonicalJsonEncodingIssueCodeV1, path: string): unknown {
  const descriptor = safeDescriptor(value, key);
  if (descriptor === null || descriptor === undefined || !isDataDescriptor(descriptor)) {
    fail(failCode, path);
  }
  return descriptor.value;
}

function readWrapper(input: unknown): { value: unknown; limits: CanonicalJsonEncodingLimitsV1 } {
  const wrapper = inspectClosedOwnData(input, "CANONICAL_JSON_CALL_INVALID", "");
  const keys = ownStringKeys(wrapper, "CANONICAL_JSON_CALL_INVALID", "");
  const extras = keys.filter((key) => !(WRAPPER_KEYS as readonly string[]).includes(key)).sort(compareCodeUnits);
  if (extras.length > 0) fail("CANONICAL_JSON_CALL_INVALID", childPath("", extras[0]!));
  for (const required of WRAPPER_KEYS) {
    if (!keys.includes(required)) fail("CANONICAL_JSON_CALL_INVALID", `/${required}`);
  }
  const schemaVersion = ownDataValue(wrapper, "schemaVersion", "CANONICAL_JSON_CALL_INVALID", "/schemaVersion");
  if (schemaVersion !== 1) fail("CANONICAL_JSON_CALL_INVALID", "/schemaVersion");

  const limitsRaw = ownDataValue(wrapper, "limits", "CANONICAL_JSON_CALL_INVALID", "/limits");
  const limitsObject = inspectClosedOwnData(limitsRaw, "CANONICAL_JSON_LIMIT_INVALID", "/limits");
  const limitKeys = ownStringKeys(limitsObject, "CANONICAL_JSON_LIMIT_INVALID", "/limits");
  const extraLimits = limitKeys.filter((key) => !(LIMIT_FIELDS as readonly string[]).includes(key)).sort(compareCodeUnits);
  if (extraLimits.length > 0) fail("CANONICAL_JSON_LIMIT_INVALID", childPath("/limits", extraLimits[0]!));
  for (const field of LIMIT_FIELDS) {
    if (!limitKeys.includes(field)) fail("CANONICAL_JSON_LIMIT_INVALID", `/limits/${field}`);
  }
  const limits = {} as Record<(typeof LIMIT_FIELDS)[number], number>;
  for (const field of LIMIT_FIELDS) {
    const fieldPath = `/limits/${field}`;
    const fieldValue = ownDataValue(limitsObject, field, "CANONICAL_JSON_LIMIT_INVALID", fieldPath);
    if (
      typeof fieldValue !== "number"
      || !Number.isSafeInteger(fieldValue)
      || fieldValue < 1
      || fieldValue > HARD_MAXIMA[field]
    ) {
      fail("CANONICAL_JSON_LIMIT_INVALID", fieldPath);
    }
    limits[field] = fieldValue;
  }

  const value = ownDataValue(wrapper, "value", "CANONICAL_JSON_CALL_INVALID", "/value");
  return { value, limits: limits as CanonicalJsonEncodingLimitsV1 };
}

function copyValue(entry: unknown, path: string, depth: number, ctx: CopyContext): CanonicalJson {
  if (depth > ctx.limits.maxDepth) fail("CANONICAL_JSON_DEPTH_EXCEEDED", path);
  if (ctx.nodes >= ctx.limits.maxNodes) fail("CANONICAL_JSON_NODES_EXCEEDED", path);
  ctx.nodes += 1;

  if (entry === null || typeof entry === "boolean") return entry;
  if (typeof entry === "number") {
    if (!Number.isFinite(entry) || Object.is(entry, -0) || Math.abs(entry) > Number.MAX_SAFE_INTEGER) {
      fail("CANONICAL_JSON_NUMBER_UNSAFE", path);
    }
    return entry;
  }
  if (typeof entry === "string") {
    if (hasUnpairedSurrogate(entry)) fail("CANONICAL_JSON_UNICODE_INVALID", path);
    if (utf8ByteLength(entry) > ctx.limits.maxStringUtf8Bytes) {
      fail("CANONICAL_JSON_STRING_BYTES_EXCEEDED", path);
    }
    return entry;
  }
  if (entry === undefined || typeof entry !== "object") fail("CANONICAL_JSON_SHAPE_INVALID", path);

  const objectEntry = entry;
  const isArray = safeIsArray(objectEntry);
  if (isArray === undefined) fail("CANONICAL_JSON_SHAPE_INVALID", path);
  const prototype = safePrototype(objectEntry);
  if (prototype === undefined) fail("CANONICAL_JSON_SHAPE_INVALID", path);
  if (ctx.active.has(objectEntry)) fail("CANONICAL_JSON_SHAPE_INVALID", path);
  ctx.active.add(objectEntry);
  try {
    if (isArray) {
      if (prototype !== Array.prototype) fail("CANONICAL_JSON_SHAPE_INVALID", path);
      return copyArray(objectEntry, path, depth, ctx);
    }
    if (prototype !== Object.prototype) fail("CANONICAL_JSON_SHAPE_INVALID", path);
    return copyObject(objectEntry, path, depth, ctx);
  } finally {
    ctx.active.delete(objectEntry);
  }
}

function copyArray(entry: object, path: string, depth: number, ctx: CopyContext): CanonicalJson[] {
  const lengthDescriptor = safeDescriptor(entry, "length");
  if (
    lengthDescriptor === null
    || lengthDescriptor === undefined
    || !Object.prototype.hasOwnProperty.call(lengthDescriptor, "value")
    || typeof lengthDescriptor.get === "function"
  ) {
    fail("CANONICAL_JSON_SHAPE_INVALID", path);
  }
  const length = lengthDescriptor.value;
  if (typeof length !== "number" || !Number.isSafeInteger(length) || length < 0) {
    fail("CANONICAL_JSON_SHAPE_INVALID", path);
  }
  if (length > ctx.limits.maxArrayItems) {
    fail("CANONICAL_JSON_ARRAY_ITEMS_EXCEEDED", childPath(path, String(ctx.limits.maxArrayItems)));
  }

  const keys = safeOwnKeys(entry);
  if (keys === undefined) fail("CANONICAL_JSON_SHAPE_INVALID", path);
  for (const key of keys) {
    if (typeof key !== "string") fail("CANONICAL_JSON_SHAPE_INVALID", path);
    if (key === "length") continue;
    const numeric = parseArrayIndex(key);
    if (numeric === null || numeric >= length) fail("CANONICAL_JSON_SHAPE_INVALID", childPath(path, key));
  }

  const values: unknown[] = [];
  for (let index = 0; index < length; index += 1) {
    const key = String(index);
    const itemPath = childPath(path, key);
    if (hasUnpairedSurrogate(key)) fail("CANONICAL_JSON_UNICODE_INVALID", itemPath);
    if (utf8ByteLength(key) > ctx.limits.maxStringUtf8Bytes) {
      fail("CANONICAL_JSON_STRING_BYTES_EXCEEDED", itemPath);
    }
    const descriptor = safeDescriptor(entry, key);
    if (descriptor === null || descriptor === undefined || !isDataDescriptor(descriptor)) {
      fail("CANONICAL_JSON_SHAPE_INVALID", itemPath);
    }
    values.push(descriptor.value);
  }

  const output: CanonicalJson[] = [];
  for (let index = 0; index < values.length; index += 1) {
    output.push(copyValue(values[index], childPath(path, String(index)), depth + 1, ctx));
  }
  return output;
}

function copyObject(entry: object, path: string, depth: number, ctx: CopyContext): Record<string, CanonicalJson> {
  const keys = safeOwnKeys(entry);
  if (keys === undefined) fail("CANONICAL_JSON_SHAPE_INVALID", path);
  const stringKeys: string[] = [];
  for (const key of keys) {
    if (typeof key !== "string") fail("CANONICAL_JSON_SHAPE_INVALID", path);
    stringKeys.push(key);
  }
  if (stringKeys.length > ctx.limits.maxObjectProperties) {
    const sorted = stringKeys.slice().sort(compareCodeUnits);
    const overflow = sorted[ctx.limits.maxObjectProperties];
    fail(
      "CANONICAL_JSON_OBJECT_PROPERTIES_EXCEEDED",
      overflow === undefined ? path : childPath(path, overflow),
    );
  }

  const sorted = stringKeys.slice().sort(compareCodeUnits);
  const entries: Array<readonly [string, unknown]> = [];
  for (const key of sorted) {
    const keyPath = childPath(path, key);
    if (hasUnpairedSurrogate(key)) fail("CANONICAL_JSON_UNICODE_INVALID", keyPath);
    if (utf8ByteLength(key) > ctx.limits.maxStringUtf8Bytes) {
      fail("CANONICAL_JSON_STRING_BYTES_EXCEEDED", keyPath);
    }
    const descriptor = safeDescriptor(entry, key);
    if (descriptor === null || descriptor === undefined || !isDataDescriptor(descriptor)) {
      fail("CANONICAL_JSON_SHAPE_INVALID", keyPath);
    }
    entries.push([key, descriptor.value]);
  }

  const output: Record<string, CanonicalJson> = {};
  for (const [key, value] of entries) {
    Object.defineProperty(output, key, {
      value: copyValue(value, childPath(path, key), depth + 1, ctx),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return output;
}

function encodedStringByteLength(value: string): number {
  let total = 2;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (
      code === 0x08
      || code === 0x09
      || code === 0x0a
      || code === 0x0c
      || code === 0x0d
      || code === 0x22
      || code === 0x5c
    ) {
      total += 2;
    } else if (code < 0x20) {
      total += 6;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      total += 4;
      index += 1;
    } else if (code <= 0x7f) {
      total += 1;
    } else if (code <= 0x7ff) {
      total += 2;
    } else {
      total += 3;
    }
  }
  return total;
}

function ownCanonical(record: object, key: string): CanonicalJson {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor !== undefined && Object.prototype.hasOwnProperty.call(descriptor, "value")
    ? descriptor.value as CanonicalJson
    : null;
}

function objectKeys(record: object): string[] {
  const keys = Reflect.ownKeys(record);
  const stringKeys: string[] = [];
  for (const key of keys) {
    if (typeof key === "string") stringKeys.push(key);
  }
  return stringKeys.sort(compareCodeUnits);
}

function countNode(value: CanonicalJson, path: string, used: { total: number }, limit: number): void {
  const add = (count: number, at: string): void => {
    if (used.total + count > limit) fail("CANONICAL_JSON_BYTES_EXCEEDED", at);
    used.total += count;
  };
  if (value === null) {
    add(4, path);
    return;
  }
  if (value === true) {
    add(4, path);
    return;
  }
  if (value === false) {
    add(5, path);
    return;
  }
  if (typeof value === "number") {
    add(JSON.stringify(value).length, path);
    return;
  }
  if (typeof value === "string") {
    add(encodedStringByteLength(value), path);
    return;
  }
  if (Array.isArray(value)) {
    add(1, path);
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) add(1, path);
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      const child = descriptor !== undefined && Object.prototype.hasOwnProperty.call(descriptor, "value")
        ? descriptor.value as CanonicalJson
        : null;
      countNode(child, childPath(path, String(index)), used, limit);
    }
    add(1, path);
    return;
  }
  const record = value as object;
  const keys = objectKeys(record);
  add(1, path);
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]!;
    const keyPath = childPath(path, key);
    if (index > 0) add(1, path);
    add(encodedStringByteLength(key), keyPath);
    add(1, keyPath);
    countNode(ownCanonical(record, key), keyPath, used, limit);
  }
  add(1, path);
}

function putByte(output: Uint8Array, offset: number, byte: number): number {
  output[offset] = byte;
  return offset + 1;
}

function writeUtf8CodePoint(output: Uint8Array, offset: number, point: number): number {
  if (point <= 0x7f) return putByte(output, offset, point);
  if (point <= 0x7ff) {
    offset = putByte(output, offset, 0xc0 | (point >> 6));
    return putByte(output, offset, 0x80 | (point & 0x3f));
  }
  if (point <= 0xffff) {
    offset = putByte(output, offset, 0xe0 | (point >> 12));
    offset = putByte(output, offset, 0x80 | ((point >> 6) & 0x3f));
    return putByte(output, offset, 0x80 | (point & 0x3f));
  }
  offset = putByte(output, offset, 0xf0 | (point >> 18));
  offset = putByte(output, offset, 0x80 | ((point >> 12) & 0x3f));
  offset = putByte(output, offset, 0x80 | ((point >> 6) & 0x3f));
  return putByte(output, offset, 0x80 | (point & 0x3f));
}

function writeAscii(output: Uint8Array, offset: number, text: string): number {
  for (let index = 0; index < text.length; index += 1) {
    offset = putByte(output, offset, text.charCodeAt(index));
  }
  return offset;
}

function writeString(output: Uint8Array, offset: number, value: string): number {
  offset = putByte(output, offset, 0x22);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0x08) {
      offset = putByte(output, offset, 0x5c);
      offset = putByte(output, offset, 0x62);
      continue;
    }
    if (code === 0x09) {
      offset = putByte(output, offset, 0x5c);
      offset = putByte(output, offset, 0x74);
      continue;
    }
    if (code === 0x0a) {
      offset = putByte(output, offset, 0x5c);
      offset = putByte(output, offset, 0x6e);
      continue;
    }
    if (code === 0x0c) {
      offset = putByte(output, offset, 0x5c);
      offset = putByte(output, offset, 0x66);
      continue;
    }
    if (code === 0x0d) {
      offset = putByte(output, offset, 0x5c);
      offset = putByte(output, offset, 0x72);
      continue;
    }
    if (code < 0x20) {
      offset = putByte(output, offset, 0x5c);
      offset = putByte(output, offset, 0x75);
      offset = putByte(output, offset, 0x30);
      offset = putByte(output, offset, 0x30);
      offset = putByte(output, offset, HEX.charCodeAt((code >> 4) & 0x0f));
      offset = putByte(output, offset, HEX.charCodeAt(code & 0x0f));
      continue;
    }
    if (code === 0x22 || code === 0x5c) {
      offset = putByte(output, offset, 0x5c);
      offset = putByte(output, offset, code);
      continue;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      const point = 0x10000 + ((code - 0xd800) * 0x400) + (next - 0xdc00);
      index += 1;
      offset = writeUtf8CodePoint(output, offset, point);
      continue;
    }
    offset = writeUtf8CodePoint(output, offset, code);
  }
  return putByte(output, offset, 0x22);
}

function writeNode(value: CanonicalJson, output: Uint8Array, offset: number): number {
  if (value === null) return writeAscii(output, offset, "null");
  if (value === true) return writeAscii(output, offset, "true");
  if (value === false) return writeAscii(output, offset, "false");
  if (typeof value === "number") return writeAscii(output, offset, JSON.stringify(value));
  if (typeof value === "string") return writeString(output, offset, value);
  if (Array.isArray(value)) {
    offset = putByte(output, offset, 0x5b);
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) offset = putByte(output, offset, 0x2c);
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      const child = descriptor !== undefined && Object.prototype.hasOwnProperty.call(descriptor, "value")
        ? descriptor.value as CanonicalJson
        : null;
      offset = writeNode(child, output, offset);
    }
    return putByte(output, offset, 0x5d);
  }
  const record = value as object;
  const keys = objectKeys(record);
  offset = putByte(output, offset, 0x7b);
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]!;
    if (index > 0) offset = putByte(output, offset, 0x2c);
    offset = writeString(output, offset, key);
    offset = putByte(output, offset, 0x3a);
    offset = writeNode(ownCanonical(record, key), output, offset);
  }
  return putByte(output, offset, 0x7d);
}

function deepFreeze(value: CanonicalJson): CanonicalJson {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (descriptor !== undefined && Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        deepFreeze(descriptor.value as CanonicalJson);
      }
    }
    return Object.freeze(value);
  }
  const record = value as object;
  for (const key of Reflect.ownKeys(record)) {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    if (descriptor !== undefined && Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      deepFreeze(descriptor.value as CanonicalJson);
    }
  }
  return Object.freeze(value);
}

function validResult(value: CanonicalJson, bytes: Uint8Array): CanonicalJsonEncodingResultV1 {
  return Object.freeze({
    status: "valid" as const,
    value: deepFreeze(value),
    bytes,
    canonicalJsonUtf8Bytes: bytes.byteLength,
  });
}

function invalidResult(
  code: CanonicalJsonEncodingIssueCodeV1,
  path: string,
): CanonicalJsonEncodingResultV1 {
  return Object.freeze({
    status: "invalid" as const,
    issue: Object.freeze({ code, path: boundPath(path) }),
  });
}

export function encodeCanonicalJsonValueV1(input: unknown): CanonicalJsonEncodingResultV1 {
  try {
    const call = readWrapper(input);
    const detached = copyValue(call.value, "/value", 1, {
      limits: call.limits,
      nodes: 0,
      active: new WeakSet<object>(),
    });
    const used = { total: 0 };
    countNode(detached, "/value", used, call.limits.maxCanonicalBytes);
    const bytes = new Uint8Array(used.total);
    const written = writeNode(detached, bytes, 0);
    if (written !== used.total || bytes.byteOffset !== 0) {
      return invalidResult("CANONICAL_JSON_SHAPE_INVALID", "/value");
    }
    return validResult(detached, bytes);
  } catch (error) {
    if (error instanceof EncodingFailure) return invalidResult(error.code, error.path);
    return invalidResult("CANONICAL_JSON_CALL_INVALID", "");
  }
}
