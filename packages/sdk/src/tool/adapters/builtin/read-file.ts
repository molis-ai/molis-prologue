import {
  parseReadTextInput,
} from "../../../agent/adapters/file-port-input.js";
import type {
  BoundedText,
  FileReadPort,
} from "../../../agent/core/ports/file-port.js";

export type ToolBuiltinError = Readonly<{
  readonly name: "ToolBuiltinError";
  readonly code: "TOOL_INPUT_INVALID";
  readonly category: "validation";
  readonly retryable: false;
  readonly recovery: "none";
}>;

export interface ReadFileBuiltin {
  readonly builtinId: "read-file";
  readonly effectClass: "safe_read";
  invoke(input: unknown): Promise<BoundedText>;
}

const FILE_METHODS = Object.freeze(["list", "find", "grep", "readText"] as const);

export function createToolBuiltinError(): ToolBuiltinError {
  return Object.freeze({
    name: "ToolBuiltinError",
    code: "TOOL_INPUT_INVALID",
    category: "validation",
    retryable: false,
    recovery: "none",
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(value: unknown): ReadonlyMap<string, unknown> | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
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
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

export function readFileReadPort(input: unknown): FileReadPort | undefined {
  const values = readClosedObject(input);
  if (!values || values.size !== 1 || !values.has("files")) return undefined;
  const files = values.get("files");
  if (typeof files !== "object" || files === null) return undefined;
  for (const name of FILE_METHODS) {
    const descriptor = Reflect.getOwnPropertyDescriptor(files, name);
    const method =
      descriptor && isDataDescriptor(descriptor)
        ? descriptor.value
        : (files as Record<string, unknown>)[name];
    if (typeof method !== "function") return undefined;
  }
  return files as FileReadPort;
}

export function createReadFileBuiltin(input: unknown): ReadFileBuiltin {
  const files = readFileReadPort(input);
  if (!files) throw createToolBuiltinError();
  return Object.freeze({
    builtinId: "read-file" as const,
    effectClass: "safe_read" as const,
    async invoke(raw: unknown): Promise<BoundedText> {
      const parsed = parseReadTextInput(raw);
      if (!parsed) throw createToolBuiltinError();
      return files.readText(parsed);
    },
  });
}
