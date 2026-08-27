import {
  parseFindFilesInput,
  parseGrepFilesInput,
  parseListFilesInput,
} from "../../../agent/adapters/file-port-input.js";
import type {
  GrepResultPage,
  OpaquePathPage,
} from "../../../agent/core/ports/file-port.js";
import {
  createToolBuiltinError,
  readFileReadPort,
} from "./read-file.js";

export interface SearchFilesBuiltin {
  readonly builtinId: "search-files";
  readonly effectClass: "safe_read";
  invoke(input: unknown): Promise<OpaquePathPage | GrepResultPage>;
}

const SEARCH_MODES = Object.freeze(["list", "find", "grep"] as const);
type SearchMode = (typeof SEARCH_MODES)[number];

function isSearchMode(value: unknown): value is SearchMode {
  return value === "list" || value === "find" || value === "grep";
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function splitSearchInput(input: unknown): { mode: SearchMode; rest: Record<string, unknown> } | undefined {
  try {
    if (typeof input !== "object" || input === null) return undefined;
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const rest: Record<string, unknown> = {};
    let mode: SearchMode | undefined;
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      if (key === "mode") {
        if (!isSearchMode(descriptor.value)) return undefined;
        mode = descriptor.value;
        continue;
      }
      Object.defineProperty(rest, key, {
        value: descriptor.value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    if (mode === undefined) return undefined;
    return { mode, rest };
  } catch {
    return undefined;
  }
}

export function createSearchFilesBuiltin(input: unknown): SearchFilesBuiltin {
  const files = readFileReadPort(input);
  if (!files) throw createToolBuiltinError();
  return Object.freeze({
    builtinId: "search-files" as const,
    effectClass: "safe_read" as const,
    async invoke(raw: unknown): Promise<OpaquePathPage | GrepResultPage> {
      const split = splitSearchInput(raw);
      if (!split) throw createToolBuiltinError();
      if (split.mode === "list") {
        const parsed = parseListFilesInput(split.rest);
        if (!parsed) throw createToolBuiltinError();
        return files.list(parsed);
      }
      if (split.mode === "find") {
        const parsed = parseFindFilesInput(split.rest);
        if (!parsed) throw createToolBuiltinError();
        return files.find(parsed);
      }
      const parsed = parseGrepFilesInput(split.rest);
      if (!parsed) throw createToolBuiltinError();
      return files.grep(parsed);
    },
  });
}
