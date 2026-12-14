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

/** Import and batch controls (stores, signals and callbacks) are never persisted. */
export function readControlEnvelope<T extends object>(value: T, maxKeys: number): T {
  return readMemoryInput(value, { ...DEFAULT_MEMORY_CONTENT_LIMITS, maxContentNodes: maxKeys + 1 }, { envelope: true });
}

/** Stored operation JSON keeps the original command's budget, not a second string encoding. */
export function checkEncodedMemoryContent(encoded: string, limits: MemoryContentLimits): void {
  if (typeof encoded !== "string" || encoded.length > limits.maxContentChars) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "Stored memory input exceeds its content budget.");
  }
  let decoded: unknown;
  try { decoded = JSON.parse(encoded); }
  catch { throw createPrologueError("MEMORY_NOT_ACCEPTED", "Stored memory input must be valid JSON data."); }
  checkMemoryContent(decoded, limits);
}

/** SDK-owned data, including the final merged record. Inspect without allocating a second tree. */
export function checkMemoryContent(value: unknown, limits: MemoryContentLimits): void {
  readMemoryInput(value, limits, { owned: true });
}

/** Detach external JSON once, before enqueueing. Never run user accessors or serializers. */
export function readMemoryInput<T>(value: T, limits: MemoryContentLimits, options: {
  readonly scanSecrets?: boolean;
  readonly signal?: boolean;
  readonly envelope?: boolean;
  readonly entries?: boolean;
  readonly owned?: boolean;
} = {}): T {
  let chars = 0, nodes = 0;
  const ancestors = new Set<object>();
  function fail(): never { throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory content must be bounded plain JSON without hard secret patterns."); }
  const add = (count: number): void => { chars += count; if (chars > limits.maxContentChars) fail(); };
  const text = (item: string): void => {
    // Bound work before regex matching or walking escaped characters.
    if (item.length > limits.maxContentChars - chars) fail();
    if (options.scanSecrets !== false && HARD_SECRET_PATTERNS.some(({ pattern }) => pattern.test(item))) fail();
    add(JSON.stringify(item).length);
  };
  if ((options.envelope || options.signal) && (!value || typeof value !== "object" || Array.isArray(value))) fail();
  type Visit = { readonly item: unknown; readonly depth: number; readonly parent: object; readonly key: string };
  const holder = { value: undefined as unknown };
  const stack: (Visit | { readonly leave: object })[] = [{ item: value, depth: 0, parent: holder, key: "value" }];
  while (stack.length > 0) {
    const task = stack.pop()!;
    if ("leave" in task) { ancestors.delete(task.leave); continue; }
    const { item, depth, parent, key: targetKey } = task;
    if (++nodes > limits.maxContentNodes || depth > limits.maxContentDepth) fail();
    const set = (next: unknown): void => {
      if (!options.owned) (parent as Record<string, unknown>)[targetKey] = next;
    };
    if (item === null) { add(4); set(null); continue; }
    if (typeof item === "string") { text(item); set(item); continue; }
    if (typeof item === "boolean") { add(item ? 4 : 5); set(item); continue; }
    if (typeof item === "number" && Number.isFinite(item)) { add(String(item).length); set(item); continue; }
    if (typeof item !== "object" || item === null || ancestors.has(item)) fail();
    const array = Array.isArray(item);
    if (!options.owned) {
      const prototype = Object.getPrototypeOf(item);
      if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) fail();
    }
    if (array && !options.entries && item.length > limits.maxContentNodes - nodes) fail();
    const keys = options.owned ? Object.keys(item) : Reflect.ownKeys(item);
    if (!options.entries && keys.length > limits.maxContentNodes - nodes + (array ? 1 : 0)) fail();
    ancestors.add(item);
    const result: object = options.owned ? item : array ? [] : Object.create(null) as object;
    set(result); add(2);
    stack.push({ leave: item });
    const from = stack.length;
    let count = 0;
    for (const key of keys) {
      if (typeof key !== "string") fail();
      if (array && key === "length") continue;
      let child: unknown;
      if (options.owned) child = (item as Record<string, unknown>)[key];
      else {
        const property = Object.getOwnPropertyDescriptor(item, key)!;
        if (!("value" in property) || !property.enumerable || key === "toJSON") fail();
        child = property.value;
      }
      if (options.envelope || (depth === 0 && key === "signal" && options.signal)) {
        (result as Record<string, unknown>)[key] = child;
        continue;
      }
      if (array && key !== String(count)) fail();
      if (array && options.entries) {
        (result as unknown[]).push(readMemoryInput(child, limits));
        count++;
        continue;
      }
      if (!array && child === undefined) continue;
      if (count++ > 0) add(1);
      if (!array) { text(key); add(1); }
      stack.push({ item: child, depth: depth + 1, parent: result, key });
    }
    if (array && count !== item.length) fail();
    for (let i = from, j = stack.length - 1; i < j; ++i, --j) {
      const last = stack[j]!;
      stack[j] = stack[i]!;
      stack[i] = last;
    }
  }
  if (options.owned) return value;
  return holder.value as T;
}
