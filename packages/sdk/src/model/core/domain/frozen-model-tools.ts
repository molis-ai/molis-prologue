import {
  decodeExactRefV1,
  encodeCanonicalExactRefV1,
} from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type FrozenModelToolsErrorCode =
  | "MODEL_INPUT_INVALID"
  | "MODEL_TOOL_DEFINITION_STALE"
  | "MODEL_TOOL_CHOICE_UNAVAILABLE";

export type FrozenModelToolsError = Error & Readonly<{
  readonly name: "ModelDomainError";
  readonly code: FrozenModelToolsErrorCode;
  readonly retry: "never";
  readonly recovery: "fix_input";
}>;

export type FrozenModelToolChoiceV1 =
  | Readonly<{ readonly kind: "auto" | "none" | "required" }>
  | Readonly<{ readonly kind: "exact_tool"; readonly toolRef: ExactRef<"tool"> }>;

export type ProjectedFrozenModelToolsV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly toolDefinitionsFingerprint: `sha256:${string}`;
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly receiptDigest: `sha256:${string}`;
  readonly count: number;
}>;

const TEXT_ENCODER = new TextEncoder();
const ROOT_REQUIRED = Object.freeze(["bundle", "tools"] as const);
const ROOT_OPTIONAL = Object.freeze(["toolChoice"] as const);
const BUNDLE_KEYS = Object.freeze([
  "schemaVersion",
  "bundleRef",
  "receiptDigest",
  "capabilityContextDigest",
  "entries",
] as const);
const ENTRY_KEYS = Object.freeze([
  "ref",
  "revision",
  "name",
  "description",
  "inputSchemaFingerprint",
  "outputSchemaFingerprint",
  "snapshotDigest",
  "useDigest",
] as const);
const TOOL_KEYS = Object.freeze([
  "ref",
  "name",
  "description",
  "inputSchemaFingerprint",
  "outputSchemaFingerprint",
] as const);
const CHOICE_AUTO_KEYS = Object.freeze(["kind"] as const);
const CHOICE_EXACT_KEYS = Object.freeze(["kind", "toolRef"] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TOOL_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const MAX_TOOLS = 128;
const DESCRIPTION_MAX_UTF8 = 4096;

type ClosedValues = ReadonlyMap<string, unknown>;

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

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[],
): ClosedValues | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set(allowed);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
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

function readClosedArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const items: unknown[] = [];
    for (const key of Reflect.ownKeys(input)) {
      if (key === "length") continue;
      if (typeof key !== "string") return undefined;
      const index = Number(key);
      if (!Number.isInteger(index) || String(index) !== key || index < 0 || index >= input.length) {
        return undefined;
      }
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items[index] = descriptor.value;
    }
    if (items.length !== input.length) return undefined;
    return items;
  } catch {
    return undefined;
  }
}

export function createFrozenModelToolsError(
  code: FrozenModelToolsErrorCode,
): FrozenModelToolsError {
  const error = new Error(code) as FrozenModelToolsError;
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: true, value: "ModelDomainError", writable: false },
    message: { configurable: false, enumerable: false, value: code, writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: code, writable: false },
    retry: { configurable: false, enumerable: true, value: "never", writable: false },
    recovery: { configurable: false, enumerable: true, value: "fix_input", writable: false },
  });
  return Object.freeze(error);
}

function invalid(): never {
  throw createFrozenModelToolsError("MODEL_INPUT_INVALID");
}

function stale(): never {
  throw createFrozenModelToolsError("MODEL_TOOL_DEFINITION_STALE");
}

function choiceUnavailable(): never {
  throw createFrozenModelToolsError("MODEL_TOOL_CHOICE_UNAVAILABLE");
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid();
  return decoded.value;
}

function refKey(ref: ExactRef<string>): string {
  return `${ref.kind}:${ref.id}:${ref.revision}`;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

type ToolRow = Readonly<{
  readonly ref: ExactRef<"tool">;
  readonly name: string;
  readonly description: string;
  readonly inputSchemaFingerprint: `sha256:${string}`;
  readonly outputSchemaFingerprint: `sha256:${string}`;
}>;

type BundleEntry = ToolRow & Readonly<{
  readonly revision: number;
  readonly snapshotDigest: `sha256:${string}`;
  readonly useDigest: `sha256:${string}`;
}>;

function copyTool(input: unknown): ToolRow {
  const values = readClosedObject(input, TOOL_KEYS, TOOL_KEYS);
  if (!values) return invalid();
  const ref = copyRef(values.get("ref"), "tool");
  const name = values.get("name");
  const description = values.get("description");
  const inputSchemaFingerprint = values.get("inputSchemaFingerprint");
  const outputSchemaFingerprint = values.get("outputSchemaFingerprint");
  if (typeof name !== "string" || !TOOL_NAME_PATTERN.test(name)) return invalid();
  if (typeof description !== "string" || utf8Length(description) > DESCRIPTION_MAX_UTF8) {
    return invalid();
  }
  if (!isDigest(inputSchemaFingerprint) || !isDigest(outputSchemaFingerprint)) return invalid();
  return Object.freeze({
    ref,
    name,
    description,
    inputSchemaFingerprint,
    outputSchemaFingerprint,
  });
}

function copyEntry(input: unknown): BundleEntry {
  const values = readClosedObject(input, ENTRY_KEYS, ENTRY_KEYS);
  if (!values) return invalid();
  const ref = copyRef(values.get("ref"), "tool");
  const revision = values.get("revision");
  const name = values.get("name");
  const description = values.get("description");
  const inputSchemaFingerprint = values.get("inputSchemaFingerprint");
  const outputSchemaFingerprint = values.get("outputSchemaFingerprint");
  const snapshotDigest = values.get("snapshotDigest");
  const useDigest = values.get("useDigest");
  if (!Number.isInteger(revision) || revision !== ref.revision) return invalid();
  if (typeof name !== "string" || !TOOL_NAME_PATTERN.test(name)) return invalid();
  if (typeof description !== "string" || utf8Length(description) > DESCRIPTION_MAX_UTF8) {
    return invalid();
  }
  if (
    !isDigest(inputSchemaFingerprint) ||
    !isDigest(outputSchemaFingerprint) ||
    !isDigest(snapshotDigest) ||
    !isDigest(useDigest)
  ) {
    return invalid();
  }
  return Object.freeze({
    ref,
    revision: ref.revision,
    name,
    description,
    inputSchemaFingerprint,
    outputSchemaFingerprint,
    snapshotDigest,
    useDigest,
  });
}

function copyBundle(input: unknown): Readonly<{
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly receiptDigest: `sha256:${string}`;
  readonly entries: readonly BundleEntry[];
}> {
  const values = readClosedObject(input, BUNDLE_KEYS, BUNDLE_KEYS);
  if (!values) return invalid();
  if (values.get("schemaVersion") !== 1) return invalid();
  const bundleRef = copyRef(values.get("bundleRef"), "frozen-resource-bundle");
  const receiptDigest = values.get("receiptDigest");
  const capabilityContextDigest = values.get("capabilityContextDigest");
  if (!isDigest(receiptDigest) || !isDigest(capabilityContextDigest)) return invalid();
  const rawEntries = readClosedArray(values.get("entries"));
  if (!rawEntries) return invalid();
  if (rawEntries.length < 1 || rawEntries.length > MAX_TOOLS) return invalid();
  const entries = Object.freeze(rawEntries.map(copyEntry));
  return Object.freeze({ bundleRef, receiptDigest, entries });
}

function copyTools(input: unknown): readonly ToolRow[] {
  const raw = readClosedArray(input);
  if (!raw) return invalid();
  if (raw.length < 1 || raw.length > MAX_TOOLS) return invalid();
  const tools = Object.freeze(raw.map(copyTool));
  const refs = new Set<string>();
  const names = new Set<string>();
  for (const tool of tools) {
    const key = refKey(tool.ref);
    if (refs.has(key) || names.has(tool.name)) return invalid();
    refs.add(key);
    names.add(tool.name);
  }
  return tools;
}

function copyChoice(input: unknown): FrozenModelToolChoiceV1 {
  const auto = readClosedObject(input, CHOICE_AUTO_KEYS, CHOICE_AUTO_KEYS);
  if (auto) {
    const kind = auto.get("kind");
    if (kind === "auto" || kind === "none" || kind === "required") {
      return Object.freeze({ kind });
    }
    return invalid();
  }
  const exact = readClosedObject(input, CHOICE_EXACT_KEYS, CHOICE_EXACT_KEYS);
  if (!exact || exact.get("kind") !== "exact_tool") return invalid();
  return Object.freeze({
    kind: "exact_tool" as const,
    toolRef: copyRef(exact.get("toolRef"), "tool"),
  });
}

function toolsFingerprint(tools: readonly ToolRow[]): `sha256:${string}` {
  const parts: Uint8Array[] = [
    utf8("prologue-model-call-tools-v1\0"),
    frame(utf8(String(tools.length))),
  ];
  for (const tool of tools) {
    const encodedRef = encodeCanonicalExactRefV1(tool.ref, "tool");
    if (encodedRef.status !== "ok") return invalid();
    parts.push(frame(encodedRef.bytes));
    parts.push(frame(utf8(tool.name)));
    parts.push(frame(utf8(tool.description)));
    parts.push(frame(utf8(tool.inputSchemaFingerprint)));
  }
  return sha256Digest(concat(parts));
}

function sameTool(tool: ToolRow, entry: BundleEntry): boolean {
  return (
    refKey(tool.ref) === refKey(entry.ref) &&
    tool.name === entry.name &&
    tool.description === entry.description &&
    tool.inputSchemaFingerprint === entry.inputSchemaFingerprint &&
    tool.outputSchemaFingerprint === entry.outputSchemaFingerprint
  );
}

export function projectFrozenModelToolsForCallV1(input: unknown): ProjectedFrozenModelToolsV1 {
  const root = readClosedObject(input, [...ROOT_REQUIRED, ...ROOT_OPTIONAL], ROOT_REQUIRED);
  if (!root) return invalid();
  const bundle = copyBundle(root.get("bundle"));
  const tools = copyTools(root.get("tools"));
  if (tools.length !== bundle.entries.length) return stale();
  for (let index = 0; index < tools.length; index += 1) {
    const tool = tools[index];
    const entry = bundle.entries[index];
    if (tool === undefined || entry === undefined || !sameTool(tool, entry)) return stale();
  }
  if (root.has("toolChoice")) {
    const choice = copyChoice(root.get("toolChoice"));
    if (choice.kind === "exact_tool") {
      const hits = bundle.entries.filter((entry) => refKey(entry.ref) === refKey(choice.toolRef));
      if (hits.length !== 1) return choiceUnavailable();
    }
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    toolDefinitionsFingerprint: toolsFingerprint(tools),
    bundleRef: bundle.bundleRef,
    receiptDigest: bundle.receiptDigest,
    count: tools.length,
  });
}
