import type {
  CommandPort,
  HostExecuteReceiptV1,
} from "../../../agent/core/ports/command-port.js";

export type RunCommandBuiltinErrorCode =
  | "TOOL_INPUT_INVALID"
  | "TOOL_DISPATCH_UNAVAILABLE";

export type RunCommandBuiltinError = Readonly<{
  readonly name: "ToolBuiltinError";
  readonly code: RunCommandBuiltinErrorCode;
  readonly category: "validation" | "unavailable";
  readonly retryable: false;
  readonly recovery: "none";
}>;

export interface RunCommandBuiltin {
  readonly builtinId: "run-command";
  readonly effectClass: "unknown";
  invoke(input: unknown): Promise<HostExecuteReceiptV1>;
}

const COMMAND_METHODS = Object.freeze(["execute", "cancel"] as const);
const INVOKE_REQUIRED = Object.freeze(["execute"] as const);
const INVOKE_OPTIONAL = Object.freeze(["kind"] as const);
const BLOCKED_KINDS = Object.freeze([
  "write-file",
  "edit-file",
  "script",
  "web-fetch",
  "ask-user",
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

export function createRunCommandBuiltinError(
  code: RunCommandBuiltinErrorCode = "TOOL_INPUT_INVALID",
): RunCommandBuiltinError {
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

export function readCommandPort(input: unknown): CommandPort | undefined {
  const object = readClosedObject(input);
  if (!object || object.keys.length !== 1 || !object.values.has("commands")) return undefined;
  const commands = object.values.get("commands");
  if (typeof commands !== "object" || commands === null) return undefined;
  for (const name of COMMAND_METHODS) {
    const descriptor = Reflect.getOwnPropertyDescriptor(commands, name);
    const method =
      descriptor && isDataDescriptor(descriptor)
        ? descriptor.value
        : (commands as Record<string, unknown>)[name];
    if (typeof method !== "function") return undefined;
  }
  return commands as CommandPort;
}

function parseInvoke(
  input: unknown,
): Readonly<{ blocked: true }> | Readonly<{ blocked: false; execute: unknown }> | undefined {
  const object = readClosedObject(input);
  if (!object) return undefined;
  const allow = new Set<string>([...INVOKE_REQUIRED, ...INVOKE_OPTIONAL]);
  if (extraKey(object.keys, allow) !== undefined) return undefined;
  const kind = object.values.get("kind");
  if (object.values.has("kind") && isBlockedKind(kind)) {
    return Object.freeze({ blocked: true as const });
  }
  if (object.values.has("kind") && kind !== "run-command") return undefined;
  for (const key of INVOKE_REQUIRED) {
    if (!object.values.has(key)) return undefined;
  }
  return Object.freeze({
    blocked: false as const,
    execute: object.values.get("execute"),
  });
}

export function createRunCommandBuiltin(input: unknown): RunCommandBuiltin {
  const commands = readCommandPort(input);
  if (!commands) throw createRunCommandBuiltinError();
  return Object.freeze({
    builtinId: "run-command" as const,
    effectClass: "unknown" as const,
    async invoke(raw: unknown): Promise<HostExecuteReceiptV1> {
      const parsed = parseInvoke(raw);
      if (!parsed) throw createRunCommandBuiltinError();
      if (parsed.blocked) throw createRunCommandBuiltinError("TOOL_DISPATCH_UNAVAILABLE");
      const receipt = await commands.execute(parsed.execute as never);
      return freezeDeep(receipt);
    },
  });
}
