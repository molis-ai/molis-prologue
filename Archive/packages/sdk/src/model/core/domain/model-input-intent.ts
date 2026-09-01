import type { ExactRef } from "../../../kernel/identity.js";
import type { ModelMessageInputV1 } from "../../../kernel/model-input.js";
import {
  computeCodecMessageIntentFingerprint,
  copyUntrustedModelMessages,
  isModelInputError,
  type CopiedModelMessage,
  type CopiedModelPart,
} from "./resolved-model-input.js";

export interface CompiledModelInputIntentV1 {
  readonly schemaVersion: 1;
  readonly messages: readonly ModelMessageInputV1[];
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly canonicalUtf8Bytes: number;
  readonly canonicalBytes: Uint8Array;
}

export type ModelInputIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: CompiledModelInputIntentV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

const COMPILE_KEYS = Object.freeze(["schemaVersion", "messages"] as const);
const PARSE_KEYS = Object.freeze(["source", "expectedMessageIntentFingerprint"] as const);
const COMPILE_FORBIDDEN = Object.freeze([
  "callback",
  "builder",
  "sourceHex",
  "sessionRef",
  "execute",
  "Date",
] as const);
const PARSE_FORBIDDEN = Object.freeze([
  "callback",
  "builder",
  "messages",
  "schemaVersion",
  "execute",
  "Date",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const MAX_CANONICAL_BYTES = 1048576;

function invalid(): ModelInputIntentResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
  forbidden: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function encodeRef(ref: ExactRef<string>): string {
  return `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${ref.revision}}`;
}

function encodePart(part: CopiedModelPart): string {
  if (part.kind === "text") {
    return `{"kind":"text","text":${JSON.stringify(part.text)}}`;
  }
  if (part.kind === "resource") {
    return `{"kind":"resource","ref":${encodeRef(part.ref)}}`;
  }
  if (part.kind === "tool_call") {
    return `{"kind":"tool_call","toolCallId":${JSON.stringify(part.toolCallId)},"name":${JSON.stringify(part.name)},"argumentsText":${JSON.stringify(part.argumentsText)}}`;
  }
  let body = `{"kind":"tool_result","toolCallId":${JSON.stringify(part.toolCallId)}`;
  if (part.text !== undefined) body += `,"text":${JSON.stringify(part.text)}`;
  if (part.resourceRef !== undefined) body += `,"resourceRef":${encodeRef(part.resourceRef)}`;
  return `${body}}`;
}

function encodeEnvelope(messages: readonly CopiedModelMessage[]): Uint8Array {
  const encoded = messages.map((message) => {
    const parts = message.parts.map((part) => encodePart(part)).join(",");
    return `{"role":${JSON.stringify(message.role)},"parts":[${parts}]}`;
  });
  return TEXT_ENCODER.encode(`{"schemaVersion":1,"messages":[${encoded.join(",")}]}`);
}

function compiledFromMessages(messages: readonly CopiedModelMessage[]): ModelInputIntentResultV1 {
  const fingerprint = computeCodecMessageIntentFingerprint(messages);
  const canonicalBytes = encodeEnvelope(messages);
  if (canonicalBytes.byteLength < 1 || canonicalBytes.byteLength > MAX_CANONICAL_BYTES) {
    return invalid();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      messages: messages as readonly ModelMessageInputV1[],
      messageIntentFingerprint: fingerprint,
      canonicalUtf8Bytes: canonicalBytes.byteLength,
      canonicalBytes,
    }),
  });
}

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

function skipSpace(text: string, index: number): number {
  while (index < text.length) {
    const code = text.charCodeAt(index);
    if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) break;
    index += 1;
  }
  return index;
}

function parseJsonString(text: string, start: number): Readonly<{ value: string; index: number }> | undefined {
  if (text[start] !== "\"") return undefined;
  let index = start + 1;
  let output = "";
  while (index < text.length) {
    const char = text[index];
    if (char === "\"") return { value: output, index: index + 1 };
    if (char === "\\") {
      const escaped = text[index + 1];
      if (escaped === "\"" || escaped === "\\" || escaped === "/") {
        output += escaped;
        index += 2;
        continue;
      }
      if (escaped === "b") { output += "\b"; index += 2; continue; }
      if (escaped === "f") { output += "\f"; index += 2; continue; }
      if (escaped === "n") { output += "\n"; index += 2; continue; }
      if (escaped === "r") { output += "\r"; index += 2; continue; }
      if (escaped === "t") { output += "\t"; index += 2; continue; }
      if (escaped === "u") {
        const hex = text.slice(index + 2, index + 6);
        if (!/^[0-9A-Fa-f]{4}$/.test(hex)) return undefined;
        output += String.fromCharCode(Number.parseInt(hex, 16));
        index += 6;
        continue;
      }
      return undefined;
    }
    if (char === undefined || char.charCodeAt(0) < 0x20) return undefined;
    output += char;
    index += 1;
  }
  return undefined;
}

function parseJsonNumber(text: string, start: number): Readonly<{ value: number; index: number }> | undefined {
  let index = start;
  if (text[index] === "-") index += 1;
  if (text[index] === "0") {
    index += 1;
  } else if (text[index] !== undefined && text[index]! >= "1" && text[index]! <= "9") {
    index += 1;
    while (index < text.length && text[index]! >= "0" && text[index]! <= "9") index += 1;
  } else {
    return undefined;
  }
  if (text[index] === "." || text[index] === "e" || text[index] === "E") return undefined;
  const token = text.slice(start, index);
  const value = Number(token);
  if (!Number.isInteger(value) || !Number.isSafeInteger(value) || Object.is(value, -0)) {
    return undefined;
  }
  return { value, index };
}

function parseJsonValue(text: string, start: number): Readonly<{ value: JsonValue; index: number }> | undefined {
  const index = skipSpace(text, start);
  const char = text[index];
  if (char === "\"") {
    const parsed = parseJsonString(text, index);
    return parsed === undefined ? undefined : { value: parsed.value, index: parsed.index };
  }
  if (char === "{") return parseJsonObject(text, index);
  if (char === "[") return parseJsonArray(text, index);
  if (text.slice(index, index + 4) === "true") return { value: true, index: index + 4 };
  if (text.slice(index, index + 5) === "false") return { value: false, index: index + 5 };
  if (text.slice(index, index + 4) === "null") return { value: null, index: index + 4 };
  return parseJsonNumber(text, index);
}

function parseJsonObject(text: string, start: number): Readonly<{ value: { [key: string]: JsonValue }; index: number }> | undefined {
  if (text[start] !== "{") return undefined;
  let index = skipSpace(text, start + 1);
  if (text[index] === "}") return { value: {}, index: index + 1 };
  const record: { [key: string]: JsonValue } = {};
  const keys: string[] = [];
  for (;;) {
    const keyParsed = parseJsonString(text, index);
    if (keyParsed === undefined || keys.includes(keyParsed.value)) return undefined;
    keys.push(keyParsed.value);
    index = skipSpace(text, keyParsed.index);
    if (text[index] !== ":") return undefined;
    const valueParsed = parseJsonValue(text, index + 1);
    if (valueParsed === undefined) return undefined;
    record[keyParsed.value] = valueParsed.value;
    index = skipSpace(text, valueParsed.index);
    if (text[index] === ",") {
      index = skipSpace(text, index + 1);
      continue;
    }
    if (text[index] === "}") return { value: record, index: index + 1 };
    return undefined;
  }
}

function parseJsonArray(text: string, start: number): Readonly<{ value: JsonValue[]; index: number }> | undefined {
  if (text[start] !== "[") return undefined;
  let index = skipSpace(text, start + 1);
  if (text[index] === "]") return { value: [], index: index + 1 };
  const items: JsonValue[] = [];
  for (;;) {
    const parsed = parseJsonValue(text, index);
    if (parsed === undefined) return undefined;
    items.push(parsed.value);
    index = skipSpace(text, parsed.index);
    if (text[index] === ",") {
      index = skipSpace(text, index + 1);
      continue;
    }
    if (text[index] === "]") return { value: items, index: index + 1 };
    return undefined;
  }
}

function parseStrictJsonRoot(text: string): JsonValue | undefined {
  const parsed = parseJsonValue(text, 0);
  if (parsed === undefined) return undefined;
  if (skipSpace(text, parsed.index) !== text.length) return undefined;
  return parsed.value;
}

function reviveEnvelope(value: JsonValue): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return value;
}

export function compileModelInputIntentV1(input: unknown): ModelInputIntentResultV1 {
  const root = readClosed(input, COMPILE_KEYS, COMPILE_FORBIDDEN);
  if (!root || root.get("schemaVersion") !== 1) return invalid();
  try {
    const messages = copyUntrustedModelMessages(root.get("messages"));
    return compiledFromMessages(messages);
  } catch (error) {
    if (isModelInputError(error) && error.code === "MODEL_INPUT_INVALID") return invalid();
    return invalid();
  }
}

export function parseModelInputIntentV1(input: unknown): ModelInputIntentResultV1 {
  const root = readClosed(input, PARSE_KEYS, PARSE_FORBIDDEN);
  if (!root) return invalid();
  const source = root.get("source");
  const expected = root.get("expectedMessageIntentFingerprint");
  if (!(source instanceof Uint8Array) || typeof expected !== "string" || !DIGEST_PATTERN.test(expected)) {
    return invalid();
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(source);
  } catch {
    return invalid();
  }
  const parsed = parseStrictJsonRoot(text);
  const envelope = parsed === undefined ? undefined : reviveEnvelope(parsed);
  if (envelope === undefined) return invalid();
  const compiled = compileModelInputIntentV1(envelope);
  if (compiled.status !== "ok" || compiled.value.messageIntentFingerprint !== expected) {
    return invalid();
  }
  return compiled;
}
