import {
  decodeExactRefV1,
  encodeCanonicalExactRefV1,
} from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import type { ModelMessageInputV1 } from "../../../kernel/model-input.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ModelInputErrorCode =
  | "MODEL_INPUT_INVALID"
  | "MODEL_INPUT_RESOURCE_STALE"
  | "MODEL_INPUT_RESOURCE_UNSUPPORTED"
  | "MODEL_INPUT_RESOURCE_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";

export type ModelInputErrorRetry = "never" | "same_operation";
export type ModelInputErrorRecovery = "fix_input" | "refresh_ref" | "reconcile";

export interface ModelInputError extends Error {
  readonly name: "ModelDomainError";
  readonly code: ModelInputErrorCode;
  readonly retry: ModelInputErrorRetry;
  readonly recovery: ModelInputErrorRecovery;
}

export interface ModelInputResourceBindingV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly resourceKind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly inputKind: "text" | "image";
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
  readonly useGuardDigest: `sha256:${string}`;
  readonly bindingDigest: `sha256:${string}`;
}

export type ResolvedCanonicalModelPartV1 =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "resource"; binding: ModelInputResourceBindingV1 }>
  | Readonly<{ kind: "tool_call"; toolCallId: string; name: string; argumentsText: string }>
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text?: string;
      resourceBinding?: ModelInputResourceBindingV1;
    }>;

export interface ResolvedCanonicalModelMessageV1 {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly ResolvedCanonicalModelPartV1[];
}

export interface ResolvedModelInputV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly messages: readonly ResolvedCanonicalModelMessageV1[];
  readonly resourceBindings: readonly ModelInputResourceBindingV1[];
  readonly batchGuardDigest: `sha256:${string}`;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly messagesFingerprint: `sha256:${string}`;
}

export interface ModelInputService {
  resolve(input: Readonly<{
    sessionRef: ExactRef<"session">;
    messages: readonly ModelMessageInputV1[];
  }>): Promise<ResolvedModelInputV1>;
}

export type CopiedTextPart = Readonly<{ kind: "text"; text: string }>;
export type CopiedResourcePart = Readonly<{
  kind: "resource";
  ref: ExactRef<"result-resource">;
}>;
export type CopiedToolCallPart = Readonly<{
  kind: "tool_call";
  toolCallId: string;
  name: string;
  argumentsText: string;
}>;
export type CopiedToolResultPart = Readonly<{
  kind: "tool_result";
  toolCallId: string;
  text?: string;
  resourceRef?: ExactRef<"result-resource">;
}>;
export type CopiedModelPart =
  | CopiedTextPart
  | CopiedResourcePart
  | CopiedToolCallPart
  | CopiedToolResultPart;

export interface CopiedModelMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly CopiedModelPart[];
}

export interface CopiedModelInputRequest {
  readonly sessionRef: ExactRef<"session">;
  readonly messages: readonly CopiedModelMessage[];
  readonly uniqueRefs: readonly ExactRef<"result-resource">[];
  readonly messageIntentFingerprint: `sha256:${string}`;
}

type ResourceKind = ModelInputResourceBindingV1["resourceKind"];
type ClosedValues = Readonly<Record<string, unknown>>;
type Cursor = { readonly text: string; index: number };

const TEXT_ENCODER = new TextEncoder();
const EMPTY_PAYLOAD = new Uint8Array(0);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TOOL_CALL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TOOL_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const TEXT_MEDIA_PATTERN = /^text\/[a-z0-9!#$&^_.+-]{1,127}$/;
const IMAGE_MEDIA = Object.freeze(["image/png", "image/jpeg", "image/webp", "image/gif"] as const);
const REQUEST_KEYS = Object.freeze(["sessionRef", "messages"] as const);
const MESSAGE_KEYS = Object.freeze(["role", "parts"] as const);
const TEXT_PART_KEYS = Object.freeze(["kind", "text"] as const);
const RESOURCE_PART_KEYS = Object.freeze(["kind", "ref"] as const);
const TOOL_CALL_KEYS = Object.freeze(["kind", "toolCallId", "name", "argumentsText"] as const);
const TOOL_RESULT_KEYS = Object.freeze(["kind", "toolCallId", "text", "resourceRef"] as const);
const BIND_RESULT_KEYS = Object.freeze(["bindings", "batchGuardDigest"] as const);
const PORT_BINDING_KEYS = Object.freeze([
  "ref",
  "sessionRef",
  "kind",
  "mediaType",
  "byteLength",
  "contentDigest",
  "manifestDigest",
  "useGuardDigest",
] as const);
const MAX_MESSAGES = 1024;
const MAX_PARTS_PER_MESSAGE = 256;
const MAX_TOTAL_PARTS = 4096;
const MAX_TEXT_BYTES = 262_144;
const MAX_UNIQUE_REFS = 32;
const MAX_REF_HITS = 64;
const MAX_CANONICAL_BYTES = 1_048_576;
const MAX_MEDIA_BYTES = 256;

const ERROR_POLICY: Readonly<Record<ModelInputErrorCode, Readonly<{
  retry: ModelInputErrorRetry;
  recovery: ModelInputErrorRecovery;
}>>> = Object.freeze({
  MODEL_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_INPUT_RESOURCE_STALE: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_INPUT_RESOURCE_UNSUPPORTED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_INPUT_RESOURCE_UNAVAILABLE: Object.freeze({ retry: "same_operation", recovery: "reconcile" }),
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }),
});

function invalid(): never {
  throw createModelInputError("MODEL_INPUT_INVALID");
}

function unsupported(): never {
  throw createModelInputError("MODEL_INPUT_RESOURCE_UNSUPPORTED");
}

function reconcile(): never {
  throw createModelInputError("RECONCILIATION_REQUIRED");
}

export function createModelInputError(code: ModelInputErrorCode): ModelInputError {
  const policy = ERROR_POLICY[code];
  if (policy === undefined) return invalid();
  const error = new Error(code) as ModelInputError;
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: true, value: "ModelDomainError", writable: false },
    message: { configurable: false, enumerable: false, value: code, writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: code, writable: false },
    retry: { configurable: false, enumerable: true, value: policy.retry, writable: false },
    recovery: { configurable: false, enumerable: true, value: policy.recovery, writable: false },
  });
  return Object.freeze(error);
}

export function isModelInputError(error: unknown): error is ModelInputError {
  if (typeof error !== "object" || error === null) return false;
  try {
    if (Object.getPrototypeOf(error) !== Error.prototype || !Object.isFrozen(error)) return false;
    const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
    return typeof code === "string" && Object.hasOwn(ERROR_POLICY, code) &&
      Object.getOwnPropertyDescriptor(error, "name")?.value === "ModelDomainError";
  } catch {
    return false;
  }
}

export function projectResourceUseFault(fault: unknown): never {
  const code = ownString(fault, "code");
  if (code === "RESOURCE_NOT_FOUND" || code === "RESOURCE_EXPIRED") {
    throw createModelInputError("MODEL_INPUT_RESOURCE_STALE");
  }
  if (code === "RESOURCE_UNAVAILABLE") {
    throw createModelInputError("MODEL_INPUT_RESOURCE_UNAVAILABLE");
  }
  return reconcile();
}

function ownString(input: unknown, key: string): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "string") return undefined;
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function utf8(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function frame(value: Uint8Array): Uint8Array {
  const output = new Uint8Array(value.byteLength + 4);
  output[0] = (value.byteLength >>> 24) & 0xff;
  output[1] = (value.byteLength >>> 16) & 0xff;
  output[2] = (value.byteLength >>> 8) & 0xff;
  output[3] = value.byteLength & 0xff;
  output.set(value, 4);
  return output;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function decimal(value: number): string {
  return String(value);
}

function isClosedInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum;
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function isUtf8Token(
  value: unknown,
  minimum: number,
  maximum: number,
  pattern?: RegExp,
): value is string {
  if (typeof value !== "string" || hasUnpairedSurrogate(value)) return false;
  const bytes = utf8(value);
  return bytes.byteLength >= minimum &&
    bytes.byteLength <= maximum &&
    (pattern === undefined || pattern.test(value));
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function seenHas(seen: readonly object[], value: object): boolean {
  for (const item of seen) {
    if (item === value) return true;
  }
  return false;
}

function includesText(values: readonly string[], candidate: string): boolean {
  for (const value of values) {
    if (value === candidate) return true;
  }
  return false;
}

function findRefIndex(
  refs: readonly ExactRef<"result-resource">[],
  ref: ExactRef<"result-resource">,
): number {
  for (let index = 0; index < refs.length; index += 1) {
    const item = refs[index];
    if (item && refsEqual(item, ref)) return index;
  }
  return -1;
}

function copyClosedObject(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[],
  seen: readonly object[],
): ClosedValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  if (seenHas(seen, input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(input);
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.includes(key)) return invalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined || descriptor.enumerable !== true ||
        !("value" in descriptor) || descriptor.get !== undefined ||
        descriptor.set !== undefined || descriptor.value === undefined
      ) return invalid();
    }
    for (const key of required) {
      if (!Object.prototype.hasOwnProperty.call(input, key)) return invalid();
    }
    const copy: Record<string, unknown> = {};
    for (const key of allowed) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (descriptor && "value" in descriptor) copy[key] = descriptor.value;
    }
    return Object.freeze(copy);
  } catch {
    return invalid();
  }
}

function copyClosedObjectOrReconcile(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[],
  seen: readonly object[],
): ClosedValues {
  try {
    return copyClosedObject(input, allowed, required, seen);
  } catch (error) {
    if (isModelInputError(error) && error.code === "MODEL_INPUT_INVALID") return reconcile();
    throw error;
  }
}

function copyDenseArray(
  input: unknown,
  maximum: number,
  seen: readonly object[],
): readonly unknown[] {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return invalid();
  if (seenHas(seen, input)) return invalid();
  const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
  if (
    !lengthDescriptor || !("value" in lengthDescriptor) ||
    !isClosedInteger(lengthDescriptor.value, 0, maximum) ||
    lengthDescriptor.enumerable !== false
  ) return invalid();
  const length = lengthDescriptor.value;
  const keys = Reflect.ownKeys(input);
  if (keys.length !== length + 1) return invalid();
  const output: unknown[] = [];
  for (let index = 0; index < length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
    if (
      !descriptor || !("value" in descriptor) || descriptor.enumerable !== true ||
      descriptor.get !== undefined || descriptor.set !== undefined ||
      descriptor.value === undefined
    ) return invalid();
    output.push(descriptor.value);
  }
  return Object.freeze(output);
}

function copyExact<K extends string>(
  input: unknown,
  kind: K,
  onFault: () => never,
): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return onFault();
  return decoded.value;
}

function skipJsonSpace(cursor: Cursor): void {
  const text = cursor.text;
  while (cursor.index < text.length) {
    const code = text.charCodeAt(cursor.index);
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      cursor.index += 1;
      continue;
    }
    return;
  }
}

function takeJsonChar(cursor: Cursor, expected: string): void {
  if (cursor.text[cursor.index] !== expected) return invalid();
  cursor.index += 1;
}

function parseJsonString(cursor: Cursor): string {
  takeJsonChar(cursor, "\"");
  let output = "";
  const text = cursor.text;
  while (cursor.index < text.length) {
    const char = text[cursor.index];
    if (char === "\"") {
      cursor.index += 1;
      return output;
    }
    if (char === "\\") {
      cursor.index += 1;
      const escaped = text[cursor.index];
      cursor.index += 1;
      if (escaped === "\"" || escaped === "\\" || escaped === "/") {
        output += escaped;
        continue;
      }
      if (escaped === "b") { output += "\b"; continue; }
      if (escaped === "f") { output += "\f"; continue; }
      if (escaped === "n") { output += "\n"; continue; }
      if (escaped === "r") { output += "\r"; continue; }
      if (escaped === "t") { output += "\t"; continue; }
      if (escaped === "u") {
        const hex = text.slice(cursor.index, cursor.index + 4);
        if (!/^[0-9A-Fa-f]{4}$/.test(hex)) return invalid();
        output += String.fromCharCode(Number.parseInt(hex, 16));
        cursor.index += 4;
        continue;
      }
      return invalid();
    }
    if (char === undefined) return invalid();
    const code = char.charCodeAt(0);
    if (code < 0x20) return invalid();
    output += char;
    cursor.index += 1;
  }
  return invalid();
}

function parseJsonNumber(cursor: Cursor): void {
  const start = cursor.index;
  const text = cursor.text;
  if (text[cursor.index] === "-") cursor.index += 1;
  const first = text[cursor.index];
  if (first === "0") {
    cursor.index += 1;
  } else if (first !== undefined && first >= "1" && first <= "9") {
    cursor.index += 1;
    while (cursor.index < text.length) {
      const digit = text[cursor.index];
      if (digit === undefined || digit < "0" || digit > "9") break;
      cursor.index += 1;
    }
  } else {
    return invalid();
  }
  if (text[cursor.index] === ".") {
    cursor.index += 1;
    const digit = text[cursor.index];
    if (digit === undefined || digit < "0" || digit > "9") return invalid();
    while (cursor.index < text.length) {
      const next = text[cursor.index];
      if (next === undefined || next < "0" || next > "9") break;
      cursor.index += 1;
    }
  }
  const exp = text[cursor.index];
  if (exp === "e" || exp === "E") {
    cursor.index += 1;
    const sign = text[cursor.index];
    if (sign === "+" || sign === "-") cursor.index += 1;
    const digit = text[cursor.index];
    if (digit === undefined || digit < "0" || digit > "9") return invalid();
    while (cursor.index < text.length) {
      const next = text[cursor.index];
      if (next === undefined || next < "0" || next > "9") break;
      cursor.index += 1;
    }
  }
  const token = text.slice(start, cursor.index);
  if (!Number.isFinite(Number(token))) return invalid();
}

function parseJsonValue(cursor: Cursor): void {
  skipJsonSpace(cursor);
  const char = cursor.text[cursor.index];
  if (char === "\"") {
    parseJsonString(cursor);
    return;
  }
  if (char === "{") {
    parseJsonObject(cursor);
    return;
  }
  if (char === "[") {
    parseJsonArray(cursor);
    return;
  }
  if (char === "t") {
    if (cursor.text.slice(cursor.index, cursor.index + 4) !== "true") return invalid();
    cursor.index += 4;
    return;
  }
  if (char === "f") {
    if (cursor.text.slice(cursor.index, cursor.index + 5) !== "false") return invalid();
    cursor.index += 5;
    return;
  }
  if (char === "n") {
    if (cursor.text.slice(cursor.index, cursor.index + 4) !== "null") return invalid();
    cursor.index += 4;
    return;
  }
  parseJsonNumber(cursor);
}

function parseJsonObject(cursor: Cursor): void {
  takeJsonChar(cursor, "{");
  skipJsonSpace(cursor);
  if (cursor.text[cursor.index] === "}") {
    cursor.index += 1;
    return;
  }
  const keys: string[] = [];
  for (;;) {
    skipJsonSpace(cursor);
    if (cursor.text[cursor.index] !== "\"") return invalid();
    const key = parseJsonString(cursor);
    if (includesText(keys, key)) return invalid();
    keys.push(key);
    skipJsonSpace(cursor);
    takeJsonChar(cursor, ":");
    parseJsonValue(cursor);
    skipJsonSpace(cursor);
    const next = cursor.text[cursor.index];
    if (next === ",") {
      cursor.index += 1;
      continue;
    }
    if (next === "}") {
      cursor.index += 1;
      return;
    }
    return invalid();
  }
}

function parseJsonArray(cursor: Cursor): void {
  takeJsonChar(cursor, "[");
  skipJsonSpace(cursor);
  if (cursor.text[cursor.index] === "]") {
    cursor.index += 1;
    return;
  }
  for (;;) {
    parseJsonValue(cursor);
    skipJsonSpace(cursor);
    const next = cursor.text[cursor.index];
    if (next === ",") {
      cursor.index += 1;
      continue;
    }
    if (next === "]") {
      cursor.index += 1;
      return;
    }
    return invalid();
  }
}

function assertStrictJsonObject(text: string): void {
  const cursor: Cursor = { text, index: 0 };
  skipJsonSpace(cursor);
  if (cursor.text[cursor.index] !== "{") return invalid();
  parseJsonObject(cursor);
  skipJsonSpace(cursor);
  if (cursor.index !== text.length) return invalid();
}

function copySessionRef(input: unknown): ExactRef<"session"> {
  return copyExact(input, "session", invalid);
}

function copyResourceRef(input: unknown): ExactRef<"result-resource"> {
  return copyExact(input, "result-resource", invalid);
}

function rememberRef(
  uniqueRefs: ExactRef<"result-resource">[],
  hits: { count: number },
  ref: ExactRef<"result-resource">,
): void {
  hits.count += 1;
  if (hits.count > MAX_REF_HITS) return invalid();
  if (findRefIndex(uniqueRefs, ref) >= 0) return;
  if (uniqueRefs.length >= MAX_UNIQUE_REFS) return invalid();
  uniqueRefs.push(ref);
}

function copyTextPart(values: ClosedValues): CopiedTextPart {
  if (values.kind !== "text" || !isUtf8Token(values.text, 1, MAX_TEXT_BYTES)) return invalid();
  return Object.freeze({ kind: "text", text: values.text });
}

function copyResourcePart(
  values: ClosedValues,
  uniqueRefs: ExactRef<"result-resource">[],
  hits: { count: number },
): CopiedResourcePart {
  if (values.kind !== "resource") return invalid();
  const ref = copyResourceRef(values.ref);
  rememberRef(uniqueRefs, hits, ref);
  return Object.freeze({ kind: "resource", ref });
}

function copyToolCallPart(values: ClosedValues, pending: string[], consumed: string[]): CopiedToolCallPart {
  if (values.kind !== "tool_call") return invalid();
  if (!isUtf8Token(values.toolCallId, 1, 128, TOOL_CALL_ID_PATTERN)) return invalid();
  if (!isUtf8Token(values.name, 1, 64, TOOL_NAME_PATTERN)) return invalid();
  if (!isUtf8Token(values.argumentsText, 1, MAX_TEXT_BYTES)) return invalid();
  assertStrictJsonObject(values.argumentsText);
  if (includesText(pending, values.toolCallId) || includesText(consumed, values.toolCallId)) {
    return invalid();
  }
  pending.push(values.toolCallId);
  return Object.freeze({
    kind: "tool_call",
    toolCallId: values.toolCallId,
    name: values.name,
    argumentsText: values.argumentsText,
  });
}

function copyToolResultPart(
  values: ClosedValues,
  uniqueRefs: ExactRef<"result-resource">[],
  hits: { count: number },
  pending: string[],
  consumed: string[],
): CopiedToolResultPart {
  if (values.kind !== "tool_result") return invalid();
  if (!isUtf8Token(values.toolCallId, 1, 128, TOOL_CALL_ID_PATTERN)) return invalid();
  const hasText = Object.prototype.hasOwnProperty.call(values, "text");
  const hasRef = Object.prototype.hasOwnProperty.call(values, "resourceRef");
  if (!hasText && !hasRef) return invalid();
  const pendingIndex = pending.indexOf(values.toolCallId);
  if (pendingIndex < 0 || includesText(consumed, values.toolCallId)) return invalid();
  pending.splice(pendingIndex, 1);
  consumed.push(values.toolCallId);
  const part: {
    kind: "tool_result";
    toolCallId: string;
    text?: string;
    resourceRef?: ExactRef<"result-resource">;
  } = { kind: "tool_result", toolCallId: values.toolCallId };
  if (hasText) {
    if (!isUtf8Token(values.text, 1, MAX_TEXT_BYTES)) return invalid();
    part.text = values.text;
  }
  if (hasRef) {
    const ref = copyResourceRef(values.resourceRef);
    rememberRef(uniqueRefs, hits, ref);
    part.resourceRef = ref;
  }
  return Object.freeze(part);
}

function copyPart(
  input: unknown,
  role: CopiedModelMessage["role"],
  seen: readonly object[],
  uniqueRefs: ExactRef<"result-resource">[],
  hits: { count: number },
  pending: string[],
  consumed: string[],
): CopiedModelPart {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
  const kind = kindDescriptor && "value" in kindDescriptor ? kindDescriptor.value : undefined;
  if (role === "system") {
    return copyTextPart(copyClosedObject(input, TEXT_PART_KEYS, TEXT_PART_KEYS, seen));
  }
  if (role === "user") {
    if (kind === "text") {
      return copyTextPart(copyClosedObject(input, TEXT_PART_KEYS, TEXT_PART_KEYS, seen));
    }
    if (kind === "resource") {
      return copyResourcePart(
        copyClosedObject(input, RESOURCE_PART_KEYS, RESOURCE_PART_KEYS, seen),
        uniqueRefs,
        hits,
      );
    }
    return invalid();
  }
  if (role === "assistant") {
    if (kind === "text") {
      return copyTextPart(copyClosedObject(input, TEXT_PART_KEYS, TEXT_PART_KEYS, seen));
    }
    if (kind === "tool_call") {
      return copyToolCallPart(
        copyClosedObject(input, TOOL_CALL_KEYS, TOOL_CALL_KEYS, seen),
        pending,
        consumed,
      );
    }
    return invalid();
  }
  if (kind !== "tool_result") return invalid();
  return copyToolResultPart(
    copyClosedObject(input, TOOL_RESULT_KEYS, ["kind", "toolCallId"], seen),
    uniqueRefs,
    hits,
    pending,
    consumed,
  );
}

function copyMessage(
  input: unknown,
  seen: readonly object[],
  uniqueRefs: ExactRef<"result-resource">[],
  hits: { count: number },
  pending: string[],
  consumed: string[],
  totalParts: { count: number },
): CopiedModelMessage {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  const values = copyClosedObject(input, MESSAGE_KEYS, MESSAGE_KEYS, seen);
  const role = values.role;
  if (role !== "system" && role !== "user" && role !== "assistant" && role !== "tool") {
    return invalid();
  }
  const nextSeen = [...seen, input];
  const rawParts = copyDenseArray(values.parts, MAX_PARTS_PER_MESSAGE, nextSeen);
  if (rawParts.length < 1) return invalid();
  totalParts.count += rawParts.length;
  if (totalParts.count > MAX_TOTAL_PARTS) return invalid();
  const parts: CopiedModelPart[] = [];
  for (const rawPart of rawParts) {
    parts.push(copyPart(rawPart, role, nextSeen, uniqueRefs, hits, pending, consumed));
  }
  return Object.freeze({ role, parts: Object.freeze(parts) });
}

function canonicalUntrustedPartBytes(part: CopiedModelPart): Uint8Array {
  if (part.kind === "text") {
    return concat([frame(utf8("text")), frame(utf8(part.text))]);
  }
  if (part.kind === "resource") {
    const encodedRef = encodeCanonicalExactRefV1(part.ref, "result-resource");
    if (encodedRef.status !== "ok") return invalid();
    return concat([
      frame(utf8("resource")),
      frame(encodedRef.bytes),
    ]);
  }
  if (part.kind === "tool_call") {
    return concat([
      frame(utf8("tool_call")),
      frame(utf8(part.toolCallId)),
      frame(utf8(part.name)),
      frame(utf8(part.argumentsText)),
    ]);
  }
  const encodedResourceRef = part.resourceRef === undefined
    ? undefined
    : encodeCanonicalExactRefV1(part.resourceRef, "result-resource");
  if (encodedResourceRef?.status === "invalid") return invalid();
  return concat([
    frame(utf8("tool_result")),
    frame(utf8(part.toolCallId)),
    frame(part.text === undefined ? EMPTY_PAYLOAD : utf8(part.text)),
    frame(
      part.resourceRef === undefined
        ? EMPTY_PAYLOAD
        : encodedResourceRef!.bytes,
    ),
  ]);
}

function canonicalUntrustedMessageBytes(message: CopiedModelMessage): Uint8Array {
  const parts: Uint8Array[] = [
    frame(utf8(message.role)),
    frame(utf8(decimal(message.parts.length))),
  ];
  for (const part of message.parts) {
    parts.push(frame(canonicalUntrustedPartBytes(part)));
  }
  return concat(parts);
}

function intentPreimage(
  sessionRef: ExactRef<"session">,
  messages: readonly CopiedModelMessage[],
): Uint8Array {
  const encodedSessionRef = encodeCanonicalExactRefV1(sessionRef, "session");
  if (encodedSessionRef.status !== "ok") return invalid();
  const parts: Uint8Array[] = [
    utf8("prologue-model-input-intent-v1\0"),
    frame(encodedSessionRef.bytes),
    frame(utf8(decimal(messages.length))),
  ];
  for (const message of messages) {
    parts.push(frame(canonicalUntrustedMessageBytes(message)));
  }
  return concat(parts);
}

export function computeEmptyBatchGuardDigest(): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-input-resource-batch-v1\0"),
    frame(utf8("0")),
  ]));
}

export function computeResourceBindingDigest(input: Readonly<{
  ref: ExactRef<"result-resource">;
  sessionRef: ExactRef<"session">;
  resourceKind: ResourceKind;
  inputKind: "text" | "image";
  mediaType: string;
  byteLength: number;
  contentDigest: `sha256:${string}`;
  manifestDigest: `sha256:${string}`;
  useGuardDigest: `sha256:${string}`;
}>): `sha256:${string}` {
  const encodedRef = encodeCanonicalExactRefV1(input.ref, "result-resource");
  const encodedSessionRef = encodeCanonicalExactRefV1(input.sessionRef, "session");
  if (encodedRef.status !== "ok" || encodedSessionRef.status !== "ok") return invalid();
  return sha256Digest(concat([
    utf8("prologue-model-input-resource-binding-v1\0"),
    frame(encodedRef.bytes),
    frame(encodedSessionRef.bytes),
    frame(utf8(input.resourceKind)),
    frame(utf8(input.inputKind)),
    frame(utf8(input.mediaType)),
    frame(utf8(decimal(input.byteLength))),
    frame(utf8(input.contentDigest)),
    frame(utf8(input.manifestDigest)),
    frame(utf8(input.useGuardDigest)),
  ]));
}

function canonicalBindingBytes(binding: ModelInputResourceBindingV1): Uint8Array {
  const encodedRef = encodeCanonicalExactRefV1(binding.ref, "result-resource");
  const encodedSessionRef = encodeCanonicalExactRefV1(binding.sessionRef, "session");
  if (encodedRef.status !== "ok" || encodedSessionRef.status !== "ok") return invalid();
  return concat([
    frame(encodedRef.bytes),
    frame(encodedSessionRef.bytes),
    frame(utf8(binding.resourceKind)),
    frame(utf8(binding.inputKind)),
    frame(utf8(binding.mediaType)),
    frame(utf8(decimal(binding.byteLength))),
    frame(utf8(binding.contentDigest)),
    frame(utf8(binding.manifestDigest)),
    frame(utf8(binding.useGuardDigest)),
  ]);
}

function canonicalResolvedPartBytes(part: ResolvedCanonicalModelPartV1): Uint8Array {
  if (part.kind === "text") {
    return concat([frame(utf8("text")), frame(utf8(part.text))]);
  }
  if (part.kind === "resource") {
    return concat([frame(utf8("resource")), frame(canonicalBindingBytes(part.binding))]);
  }
  if (part.kind === "tool_call") {
    return concat([
      frame(utf8("tool_call")),
      frame(utf8(part.toolCallId)),
      frame(utf8(part.name)),
      frame(utf8(part.argumentsText)),
    ]);
  }
  return concat([
    frame(utf8("tool_result")),
    frame(utf8(part.toolCallId)),
    frame(part.text === undefined ? EMPTY_PAYLOAD : utf8(part.text)),
    frame(part.resourceBinding === undefined ? EMPTY_PAYLOAD : canonicalBindingBytes(part.resourceBinding)),
  ]);
}

function canonicalResolvedMessageBytes(message: ResolvedCanonicalModelMessageV1): Uint8Array {
  const parts: Uint8Array[] = [
    frame(utf8(message.role)),
    frame(utf8(decimal(message.parts.length))),
  ];
  for (const part of message.parts) {
    parts.push(frame(canonicalResolvedPartBytes(part)));
  }
  return concat(parts);
}

export function computeMessagesFingerprint(input: Readonly<{
  sessionRef: ExactRef<"session">;
  messages: readonly ResolvedCanonicalModelMessageV1[];
  batchGuardDigest: `sha256:${string}`;
}>): `sha256:${string}` {
  return sha256Digest(messagesPreimage(input));
}

function messagesPreimage(input: Readonly<{
  sessionRef: ExactRef<"session">;
  messages: readonly ResolvedCanonicalModelMessageV1[];
  batchGuardDigest: `sha256:${string}`;
}>): Uint8Array {
  const encodedSessionRef = encodeCanonicalExactRefV1(input.sessionRef, "session");
  if (encodedSessionRef.status !== "ok") return invalid();
  const parts: Uint8Array[] = [
    utf8("prologue-model-input-messages-v1\0"),
    frame(encodedSessionRef.bytes),
    frame(utf8(decimal(input.messages.length))),
  ];
  for (const message of input.messages) {
    parts.push(frame(canonicalResolvedMessageBytes(message)));
  }
  parts.push(frame(utf8(input.batchGuardDigest)));
  return concat(parts);
}

function assertCanonicalSize(bytes: Uint8Array): void {
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_CANONICAL_BYTES) return invalid();
}

function isPortMediaType(value: unknown): value is string {
  if (typeof value !== "string" || hasUnpairedSurrogate(value)) return false;
  const bytes = utf8(value);
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_MEDIA_BYTES) return false;
  for (const unit of bytes) {
    if (unit > 127 || (unit >= 65 && unit <= 90)) return false;
  }
  return true;
}

function isResourceKind(value: unknown): value is ResourceKind {
  return value === "text" || value === "binary" || value === "json" ||
    value === "multimodal" || value === "evidence";
}

function inputKindFor(kind: ResourceKind, mediaType: string): "text" | "image" {
  if (kind === "text" && TEXT_MEDIA_PATTERN.test(mediaType)) return "text";
  if (kind === "binary" || kind === "multimodal") {
    for (const allowed of IMAGE_MEDIA) {
      if (allowed === mediaType) return "image";
    }
  }
  return unsupported();
}

function freezeBinding(binding: ModelInputResourceBindingV1): ModelInputResourceBindingV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ ...binding.ref }),
    sessionRef: Object.freeze({ ...binding.sessionRef }),
    resourceKind: binding.resourceKind,
    inputKind: binding.inputKind,
    mediaType: binding.mediaType,
    byteLength: binding.byteLength,
    contentDigest: binding.contentDigest,
    manifestDigest: binding.manifestDigest,
    useGuardDigest: binding.useGuardDigest,
    bindingDigest: binding.bindingDigest,
  });
}

function copyPortBinding(
  input: unknown,
  expectedRef: ExactRef<"result-resource">,
  sessionRef: ExactRef<"session">,
  seen: readonly object[],
): ModelInputResourceBindingV1 {
  const values = copyClosedObjectOrReconcile(input, PORT_BINDING_KEYS, PORT_BINDING_KEYS, seen);
  const ref = copyExact(values.ref, "result-resource", reconcile);
  const boundSession = copyExact(values.sessionRef, "session", reconcile);
  if (!refsEqual(ref, expectedRef) || !refsEqual(boundSession, sessionRef)) return reconcile();
  if (!isResourceKind(values.kind) || !isPortMediaType(values.mediaType)) return reconcile();
  if (!isClosedInteger(values.byteLength, 0, Number.MAX_SAFE_INTEGER)) return reconcile();
  if (
    !isDigest(values.contentDigest) ||
    !isDigest(values.manifestDigest) ||
    !isDigest(values.useGuardDigest)
  ) return reconcile();
  const inputKind = inputKindFor(values.kind, values.mediaType);
  const binding = Object.freeze({
    schemaVersion: 1 as const,
    ref,
    sessionRef: boundSession,
    resourceKind: values.kind,
    inputKind,
    mediaType: values.mediaType,
    byteLength: values.byteLength,
    contentDigest: values.contentDigest,
    manifestDigest: values.manifestDigest,
    useGuardDigest: values.useGuardDigest,
    bindingDigest: computeResourceBindingDigest({
      ref,
      sessionRef: boundSession,
      resourceKind: values.kind,
      inputKind,
      mediaType: values.mediaType,
      byteLength: values.byteLength,
      contentDigest: values.contentDigest,
      manifestDigest: values.manifestDigest,
      useGuardDigest: values.useGuardDigest,
    }),
  });
  return freezeBinding(binding);
}

function copyPortResult(
  input: unknown,
  uniqueRefs: readonly ExactRef<"result-resource">[],
  sessionRef: ExactRef<"session">,
): Readonly<{
  bindings: readonly ModelInputResourceBindingV1[];
  batchGuardDigest: `sha256:${string}`;
}> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return reconcile();
  const values = copyClosedObjectOrReconcile(input, BIND_RESULT_KEYS, BIND_RESULT_KEYS, []);
  if (!isDigest(values.batchGuardDigest)) return reconcile();
  const rawBindings = (() => {
    try {
      return copyDenseArray(values.bindings, MAX_UNIQUE_REFS, [input]);
    } catch (error) {
      if (isModelInputError(error) && error.code === "MODEL_INPUT_INVALID") return reconcile();
      throw error;
    }
  })();
  if (rawBindings.length !== uniqueRefs.length) return reconcile();
  const bindings: ModelInputResourceBindingV1[] = [];
  for (let index = 0; index < uniqueRefs.length; index += 1) {
    const expected = uniqueRefs[index];
    if (!expected) return reconcile();
    bindings.push(copyPortBinding(rawBindings[index], expected, sessionRef, [input]));
  }
  return Object.freeze({
    bindings: Object.freeze(bindings),
    batchGuardDigest: values.batchGuardDigest,
  });
}

function bindingForRef(
  bindings: readonly ModelInputResourceBindingV1[],
  ref: ExactRef<"result-resource">,
): ModelInputResourceBindingV1 {
  const index = findRefIndex(bindings.map((item) => item.ref), ref);
  const binding = index >= 0 ? bindings[index] : undefined;
  if (!binding) return reconcile();
  return freezeBinding(binding);
}

function resolvePart(
  part: CopiedModelPart,
  bindings: readonly ModelInputResourceBindingV1[],
): ResolvedCanonicalModelPartV1 {
  if (part.kind === "text") return Object.freeze({ kind: "text", text: part.text });
  if (part.kind === "resource") {
    return Object.freeze({ kind: "resource", binding: bindingForRef(bindings, part.ref) });
  }
  if (part.kind === "tool_call") {
    return Object.freeze({
      kind: "tool_call",
      toolCallId: part.toolCallId,
      name: part.name,
      argumentsText: part.argumentsText,
    });
  }
  const resolved: {
    kind: "tool_result";
    toolCallId: string;
    text?: string;
    resourceBinding?: ModelInputResourceBindingV1;
  } = { kind: "tool_result", toolCallId: part.toolCallId };
  if (part.text !== undefined) resolved.text = part.text;
  if (part.resourceRef !== undefined) {
    resolved.resourceBinding = bindingForRef(bindings, part.resourceRef);
  }
  return Object.freeze(resolved);
}

function freezeResolved(input: ResolvedModelInputV1): ResolvedModelInputV1 {
  const messages = input.messages.map((message) => Object.freeze({
    role: message.role,
    parts: Object.freeze(message.parts.map((part) => {
      if (part.kind === "resource") {
        return Object.freeze({ kind: "resource" as const, binding: freezeBinding(part.binding) });
      }
      if (part.kind === "tool_result") {
        const next: {
          kind: "tool_result";
          toolCallId: string;
          text?: string;
          resourceBinding?: ModelInputResourceBindingV1;
        } = { kind: "tool_result", toolCallId: part.toolCallId };
        if (part.text !== undefined) next.text = part.text;
        if (part.resourceBinding !== undefined) next.resourceBinding = freezeBinding(part.resourceBinding);
        return Object.freeze(next);
      }
      return Object.freeze({ ...part });
    })),
  }));
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: Object.freeze({ ...input.sessionRef }),
    messages: Object.freeze(messages),
    resourceBindings: Object.freeze(input.resourceBindings.map(freezeBinding)),
    batchGuardDigest: input.batchGuardDigest,
    messageIntentFingerprint: input.messageIntentFingerprint,
    messagesFingerprint: input.messagesFingerprint,
  });
}

export function copyModelInputRequest(input: unknown): CopiedModelInputRequest {
  const values = copyClosedObject(input, REQUEST_KEYS, REQUEST_KEYS, []);
  const sessionRef = copySessionRef(values.sessionRef);
  const requestSeen = typeof input === "object" && input !== null ? [input] : [];
  const rawMessages = copyDenseArray(values.messages, MAX_MESSAGES, requestSeen);
  if (rawMessages.length < 1) return invalid();
  const uniqueRefs: ExactRef<"result-resource">[] = [];
  const hits = { count: 0 };
  const pending: string[] = [];
  const consumed: string[] = [];
  const totalParts = { count: 0 };
  const messages: CopiedModelMessage[] = [];
  for (const raw of rawMessages) {
    messages.push(copyMessage(raw, requestSeen, uniqueRefs, hits, pending, consumed, totalParts));
  }
  if (pending.length !== 0 || totalParts.count < 1) return invalid();
  const copiedMessages = Object.freeze(messages);
  const intentBytes = intentPreimage(sessionRef, copiedMessages);
  assertCanonicalSize(intentBytes);
  return Object.freeze({
    sessionRef,
    messages: copiedMessages,
    uniqueRefs: Object.freeze(uniqueRefs.slice()),
    messageIntentFingerprint: sha256Digest(intentBytes),
  });
}

export function copyUntrustedModelMessages(input: unknown): readonly CopiedModelMessage[] {
  const seen: object[] = [];
  const rawMessages = copyDenseArray(input, MAX_MESSAGES, seen);
  if (rawMessages.length < 1) return invalid();
  const uniqueRefs: ExactRef<"result-resource">[] = [];
  const hits = { count: 0 };
  const pending: string[] = [];
  const consumed: string[] = [];
  const totalParts = { count: 0 };
  const messages: CopiedModelMessage[] = [];
  for (const raw of rawMessages) {
    messages.push(copyMessage(raw, seen, uniqueRefs, hits, pending, consumed, totalParts));
  }
  if (pending.length !== 0 || totalParts.count < 1) return invalid();
  return Object.freeze(messages);
}

export function computeCodecMessageIntentFingerprint(
  messages: readonly CopiedModelMessage[],
): `sha256:${string}` {
  const parts: Uint8Array[] = [
    utf8("prologue-model-input-intent-codec-v1\0"),
    frame(utf8(decimal(messages.length))),
  ];
  for (const message of messages) {
    parts.push(frame(canonicalUntrustedMessageBytes(message)));
  }
  const bytes = concat(parts);
  assertCanonicalSize(bytes);
  return sha256Digest(bytes);
}

export function buildResolvedModelInput(
  copied: CopiedModelInputRequest,
  portResult: unknown | null,
): ResolvedModelInputV1 {
  const hasRefs = copied.uniqueRefs.length > 0;
  if (!hasRefs && portResult !== null) return reconcile();
  if (hasRefs && portResult === null) return reconcile();
  const projected = hasRefs
    ? copyPortResult(portResult, copied.uniqueRefs, copied.sessionRef)
    : Object.freeze({
        bindings: Object.freeze([] as ModelInputResourceBindingV1[]),
        batchGuardDigest: computeEmptyBatchGuardDigest(),
      });
  const messages = Object.freeze(copied.messages.map((message) => Object.freeze({
    role: message.role,
    parts: Object.freeze(message.parts.map((part) => resolvePart(part, projected.bindings))),
  })));
  const draft = Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: copied.sessionRef,
    messages,
    resourceBindings: projected.bindings,
    batchGuardDigest: projected.batchGuardDigest,
    messageIntentFingerprint: copied.messageIntentFingerprint,
    messagesFingerprint: computeMessagesFingerprint({
      sessionRef: copied.sessionRef,
      messages,
      batchGuardDigest: projected.batchGuardDigest,
    }),
  });
  const first = messagesPreimage(draft);
  const second = messagesPreimage(draft);
  if (!sameBytes(first, second)) return reconcile();
  assertCanonicalSize(first);
  return freezeResolved(draft);
}
