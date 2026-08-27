import type {
  FileCommitReceiptV1,
  FileWritePort,
} from "../../../agent/core/ports/file-port.js";

export type WriteFileBuiltinErrorCode =
  | "TOOL_INPUT_INVALID"
  | "TOOL_DISPATCH_UNAVAILABLE";

export type WriteFileBuiltinError = Readonly<{
  readonly name: "ToolBuiltinError";
  readonly code: WriteFileBuiltinErrorCode;
  readonly category: "validation" | "unavailable";
  readonly retryable: false;
  readonly recovery: "none";
}>;

export interface WriteFileBuiltin {
  readonly builtinId: "write-file";
  readonly effectClass: "mutating_local";
  invoke(input: unknown): Promise<FileCommitReceiptV1>;
}

const FILE_METHODS = Object.freeze(["preparePatch", "commitPatch"] as const);
const INVOKE_REQUIRED = Object.freeze(["prepare", "commit"] as const);
const INVOKE_OPTIONAL = Object.freeze(["kind"] as const);
const BLOCKED_KINDS = Object.freeze([
  "edit-file",
  "run-command",
  "script",
  "web-fetch",
] as const);

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return Object.freeze({ keys: Object.freeze(keys), values });
  } catch {
    return undefined;
  }
}

function extraKey(keys: readonly string[], allow: ReadonlySet<string>): string | undefined {
  for (const key of keys) {
    if (!allow.has(key)) return key;
  }
  return undefined;
}

function isBlockedKind(value: unknown): boolean {
  return typeof value === "string" && (BLOCKED_KINDS as readonly string[]).includes(value);
}

export function createWriteFileBuiltinError(
  code: WriteFileBuiltinErrorCode = "TOOL_INPUT_INVALID",
): WriteFileBuiltinError {
  return Object.freeze({
    name: "ToolBuiltinError",
    code,
    category: code === "TOOL_DISPATCH_UNAVAILABLE" ? "unavailable" as const : "validation" as const,
    retryable: false,
    recovery: "none",
  });
}

function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Object.isFrozen(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) freezeDeep(item);
    return Object.freeze(value);
  }
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) freezeDeep(descriptor.value);
  }
  return Object.freeze(value);
}

export function readFileWritePort(input: unknown): FileWritePort | undefined {
  const object = readClosedObject(input);
  if (!object || object.keys.length !== 1 || !object.values.has("files")) return undefined;
  const files = object.values.get("files");
  if (typeof files !== "object" || files === null) return undefined;
  for (const name of FILE_METHODS) {
    const descriptor = Reflect.getOwnPropertyDescriptor(files, name);
    const method =
      descriptor && isDataDescriptor(descriptor)
        ? descriptor.value
        : (files as Record<string, unknown>)[name];
    if (typeof method !== "function") return undefined;
  }
  return files as FileWritePort;
}

function parseInvoke(
  input: unknown,
): Readonly<{ blocked: true }> | Readonly<{ blocked: false; prepare: unknown; commit: unknown }> | undefined {
  const object = readClosedObject(input);
  if (!object) return undefined;
  const allow = new Set<string>([...INVOKE_REQUIRED, ...INVOKE_OPTIONAL]);
  if (extraKey(object.keys, allow) !== undefined) return undefined;
  const kind = object.values.get("kind");
  if (object.values.has("kind") && isBlockedKind(kind)) {
    return Object.freeze({ blocked: true as const });
  }
  if (object.values.has("kind") && kind !== "write-file") return undefined;
  for (const key of INVOKE_REQUIRED) {
    if (!object.values.has(key)) return undefined;
  }
  return Object.freeze({
    blocked: false as const,
    prepare: object.values.get("prepare"),
    commit: object.values.get("commit"),
  });
}

export function createWriteFileBuiltin(input: unknown): WriteFileBuiltin {
  const files = readFileWritePort(input);
  if (!files) throw createWriteFileBuiltinError();
  return Object.freeze({
    builtinId: "write-file" as const,
    effectClass: "mutating_local" as const,
    async invoke(raw: unknown): Promise<FileCommitReceiptV1> {
      const parsed = parseInvoke(raw);
      if (!parsed) throw createWriteFileBuiltinError();
      if (parsed.blocked) throw createWriteFileBuiltinError("TOOL_DISPATCH_UNAVAILABLE");
      await files.preparePatch(parsed.prepare as never);
      const receipt = await files.commitPatch(parsed.commit as never);
      return freezeDeep(receipt);
    },
  });
}
