import { createPrologueError } from "../../kernel/core/index.js";
import { HARD_SECRET_PATTERNS } from "../../workspace/core/index.js";

/** Per-command resource bounds, independent of recall/context budgets. */
export interface MemoryContentLimits {
  readonly maxContentChars: number;
  readonly maxContentDepth: number;
  readonly maxContentNodes: number;
}
export const DEFAULT_MEMORY_CONTENT_LIMITS: MemoryContentLimits = Object.freeze({
  maxContentChars: 32768, maxContentDepth: 16, maxContentNodes: 4096,
});

/** Inspect a public envelope without reading accessors or invoking its controls. */
export function memoryDataFields<T extends object>(value: T, maxKeys: number): T {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory input must be a plain data object.");
  }
  const keys = Reflect.ownKeys(value);
  if (keys.length > maxKeys) throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory input exceeds its field budget.");
  const result = Object.create(null) as T;
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(value, key)!;
    if (typeof key !== "string" || key === "toJSON" || !property.enumerable || !("value" in property)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory input cannot contain accessors or serialization hooks.");
    }
    Object.defineProperty(result, key, { value: property.value, enumerable: true });
  }
  return result;
}

/** Stored operation JSON keeps the original command's budget, not a second string encoding. */
export function checkEncodedMemoryContent(encoded: string, limits: MemoryContentLimits): void {
  if (typeof encoded !== "string" || encoded.length > limits.maxContentChars) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "Stored memory input exceeds its content budget.");
  }
  let decoded: unknown;
  try { decoded = JSON.parse(encoded); }
  catch { throw createPrologueError("MEMORY_NOT_ACCEPTED", "Stored memory input must be valid JSON data."); }
  snapshotMemoryContent(memoryDataFields(decoded as object, limits.maxContentNodes), limits);
}

/**
 * Snapshot plain JSON before serialization or any asynchronous work. Descriptors
 * reject accessors without invoking them; toJSON and non-JSON objects never run.
 * This detects the shared hard patterns, not every possible secret. JavaScript
 * Proxy traps are outside this plain-data contract, not an OS sandbox boundary.
 */
export function snapshotMemoryContent<T>(value: T, limits: MemoryContentLimits, options: {
  readonly scanSecrets?: boolean;
  /** Only the root's non-persisted AbortSignal may pass through unchanged. */
  readonly signal?: boolean;
} = {}): T {
  let chars = 0, nodes = 0;
  const ancestors = new Set<object>();
  function fail(): never { throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory content must be bounded plain JSON without hard secret patterns."); }
  const add = (count: number): void => { chars += count; if (chars > limits.maxContentChars) fail(); };
  const text = (item: string): void => {
    // Bound work before regex matching or walking escaped characters.
    if (item.length > limits.maxContentChars - chars) fail();
    if (options.scanSecrets !== false && HARD_SECRET_PATTERNS.some(({ pattern }) => pattern.test(item))) fail();
    add(2);
    for (let at = 0; at < item.length; at += 1) {
      const code = item.charCodeAt(at);
      const loneSurrogate = code >= 0xd800 && code <= 0xdfff
        && (code <= 0xdbff ? !(item.charCodeAt(at + 1) >= 0xdc00 && item.charCodeAt(at + 1) <= 0xdfff)
          : !(item.charCodeAt(at - 1) >= 0xd800 && item.charCodeAt(at - 1) <= 0xdbff));
      add(loneSurrogate ? 6 : code < 32 ? ([8, 9, 10, 12, 13].includes(code) ? 2 : 6) : code === 34 || code === 92 ? 2 : 1);
    }
  };
  type Visit = { readonly item: unknown; readonly depth: number; readonly parent: object; readonly key: string };
  const holder = { value: undefined as unknown };
  const stack: (Visit | { readonly leave: object })[] = [{ item: value, depth: 0, parent: holder, key: "value" }];
  while (stack.length > 0) {
    const task = stack.pop()!;
    if ("leave" in task) { ancestors.delete(task.leave); continue; }
    const { item, depth, parent, key: targetKey } = task;
    if (++nodes > limits.maxContentNodes || depth > limits.maxContentDepth) fail();
    const set = (next: unknown): void => { Object.defineProperty(parent, targetKey, { value: next, enumerable: true, writable: true, configurable: true }); };
    if (item === null) { add(4); set(null); continue; }
    if (typeof item === "string") { text(item); set(item); continue; }
    if (typeof item === "boolean") { add(item ? 4 : 5); set(item); continue; }
    if (typeof item === "number" && Number.isFinite(item)) { add(String(item).length); set(item); continue; }
    if (typeof item !== "object" || item === null || ancestors.has(item)) fail();
    const array = Array.isArray(item);
    const prototype = Object.getPrototypeOf(item);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) fail();
    if (array && item.length > limits.maxContentNodes - nodes) fail();
    const keys = Reflect.ownKeys(item);
    if (keys.length > limits.maxContentNodes - nodes + (array ? 1 : 0)) fail();
    ancestors.add(item);
    const result: object = array ? [] : Object.create(null) as Record<string, unknown>;
    set(result); add(2);
    const children: Visit[] = [];
    let count = 0;
    for (const key of keys) {
      if (typeof key !== "string") fail();
      const descriptor = Object.getOwnPropertyDescriptor(item, key)!;
      if (!("value" in descriptor)) fail();
      if (array && key === "length") continue;
      if (!descriptor.enumerable || key === "toJSON") fail();
      if (depth === 0 && key === "signal" && options.signal === true) {
        Object.defineProperty(result, key, { value: descriptor.value, enumerable: true });
        continue;
      }
      if (array && key !== String(count)) fail();
      if (!array && descriptor.value === undefined) continue;
      if (count++ > 0) add(1);
      if (!array) { text(key); add(1); }
      children.push({ item: descriptor.value, depth: depth + 1, parent: result, key });
    }
    if (array && count !== item.length) fail();
    stack.push({ leave: item });
    for (let at = children.length - 1; at >= 0; at -= 1) stack.push(children[at]!);
  }
  return holder.value as T;
}
