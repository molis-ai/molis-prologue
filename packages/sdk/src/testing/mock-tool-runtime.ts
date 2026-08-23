import {
  createAskUserBuiltin,
  type AskUserBuiltin,
} from "../tool/adapters/builtin/ask-user.js";
import {
  createReadFileBuiltin,
  type ReadFileBuiltin,
} from "../tool/adapters/builtin/read-file.js";
import {
  createRunCommandBuiltin,
  type RunCommandBuiltin,
} from "../tool/adapters/builtin/run-command.js";
import {
  createSearchFilesBuiltin,
  type SearchFilesBuiltin,
} from "../tool/adapters/builtin/search-files.js";
import {
  createWebFetchBuiltin,
  type WebFetchBuiltin,
} from "../tool/adapters/builtin/web-fetch.js";
import {
  createWriteFileBuiltin,
  type WriteFileBuiltin,
} from "../tool/adapters/builtin/write-file.js";

export type MockToolRuntimeV1 = Readonly<{
  readonly readFile: ReadFileBuiltin;
  readonly searchFiles: SearchFilesBuiltin;
  readonly writeFile: WriteFileBuiltin;
  readonly askUser: AskUserBuiltin;
  readonly webFetch: WebFetchBuiltin;
  readonly runCommand: RunCommandBuiltin;
}>;

export type BindMockToolRuntimeResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: MockToolRuntimeV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "files", "pending", "web", "commands"] as const);
const FORBIDDEN = Object.freeze(["origin", "list", "title", "Date", "Grant", "host", "shell"] as const);

function fail(): BindMockToolRuntimeResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(ROOT_KEYS);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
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
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function isPlainObject(value: unknown): value is object {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return false;
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function bindMockToolRuntimeV1(input: unknown): BindMockToolRuntimeResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const files = root.get("files");
    const pending = root.get("pending");
    const web = root.get("web");
    const commands = root.get("commands");
    if (
      !isPlainObject(files) ||
      !isPlainObject(pending) ||
      !isPlainObject(web) ||
      !isPlainObject(commands)
    ) {
      return fail();
    }
    const readFile = createReadFileBuiltin({ files });
    const searchFiles = createSearchFilesBuiltin({ files });
    const writeFile = createWriteFileBuiltin({ files });
    const askUser = createAskUserBuiltin({ pending });
    const webFetch = createWebFetchBuiltin({ web });
    const runCommand = createRunCommandBuiltin({ commands });
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        readFile,
        searchFiles,
        writeFile,
        askUser,
        webFetch,
        runCommand,
      }),
    });
  } catch {
    return fail();
  }
}
