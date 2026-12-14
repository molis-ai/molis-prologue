import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/**
 * App 自己的条目：记在会话上、指向某一次 Run 的事实。
 *
 * 「这一轮的结果用户什么时候看到的」「这条 Run 在界面上折叠了」——这些是
 * App 的事实，不是执行事实。它们随会话落盘、分叉、导出，**但模型永远
 * 看不见**：不进上下文、不进压缩、不进检索。没有工具能写它，也没有
 * 投影会读它。
 *
 * 不塞进 Run 的账：Run 的账到终态就关了，而 App 记的事多半发生在终态
 * 之后。往关了的账里补一条，等于让已结束的 Run 被迟到事件改写。回退
 * 那一册早给了先例——回退也记在会话上。
 */
export type EntryValue =
  | string
  | number
  | boolean
  | null
  | readonly EntryValue[]
  | { readonly [key: string]: EntryValue };

/** 指向这条会话的某一次 Run；`seq` 可选地指向那本账里的某一条。 */
export interface SessionEntryAbout {
  readonly run: ExactRef<"run">;
  readonly seq?: number;
}

export interface SessionEntryInput {
  /** App 自己的分类键。安全片段：字母数字开头，只含字母数字与 `. _ : -`。 */
  readonly key: string;
  /** 纯 JSON。`undefined` 照 `JSON.stringify` 忽略（数组里记成 `null`）；函数、字节串不是数据，拒。 */
  readonly data: EntryValue;
  readonly about?: SessionEntryAbout;
}

export interface SessionEntry {
  /** 这条会话里的序号，从 1 起，只增；超过上限淘汰最老的，序号不复用。分叉与导入后按新会话重新编号。 */
  readonly seq: number;
  /** 记下的时刻，**Host 的钟**。 */
  readonly atMs: number;
  readonly key: string;
  readonly data: EntryValue;
  readonly about?: SessionEntryAbout;
}

/** 上限由装配根按 `config.session` 发下来——换一个场景这两个数会变。条数满了先进先出，单条超字节拒。 */
export interface EntryLimits {
  readonly maxEntries: number;
  readonly maxEntryBytes: number;
}

export const DEFAULT_ENTRY_LIMITS: EntryLimits = Object.freeze({ maxEntries: Number.MAX_SAFE_INTEGER, maxEntryBytes: Number.MAX_SAFE_INTEGER });

/**
 * A configured count or size used as a bound: at least 1, whole; `Infinity` stays unbounded; a value that is not
 * a number (NaN) falls back to the module default. Zero or negative would reuse sequence numbers or slice from the end.
 */
export function boundLimit(value: number, fallback: number): number {
  return typeof value !== "number" || Number.isNaN(value) ? fallback : Math.max(1, Math.floor(value));
}

export const MAX_ENTRY_KEY_CHARS = 64;
const KEY_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

export function assertEntryKey(key: string): string {
  if (typeof key !== "string" || key.length === 0 || key.length > MAX_ENTRY_KEY_CHARS || !KEY_SHAPE.test(key)) {
    throw createPrologueError(
      "SESSION_ENTRY_INVALID",
      `An entry key is 1-${MAX_ENTRY_KEY_CHARS} characters: letters or digits first, then letters, digits, ".", "_", ":" or "-".`,
    );
  }
  return key;
}

const MAX_ENTRY_DEPTH = 64;

/** 跨 realm（vm / iframe）也成立的普通对象判定；Date、Uint8Array、Map、Set 与类实例仍拒。 */
export function isPlainJsonObject(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto === null || proto === Object.prototype) return true;
  return (
    typeof proto === "object" &&
    Object.getPrototypeOf(proto) === null &&
    Object.prototype.toString.call(value) === "[object Object]"
  );
}

/**
 * 纯 JSON 才是数据，并且记下的就是 `JSON.stringify` 会写出的那一份。
 *
 * `undefined` 照 `JSON.stringify` 处理：对象属性上的忽略，数组里的记成 `null`——进程内与落盘读回一致。
 * 函数、字节串、类实例和非有限数仍然拒：它们不是「少一个键」，而是「记了一份和调用方手上不一样的东西」。
 */
export function plainJson(value: unknown, where: string, depth: number, seen: Set<object>, strict = false): EntryValue {
  if (depth > MAX_ENTRY_DEPTH) {
    throw createPrologueError(
      "SESSION_ENTRY_INVALID",
      `${where} exceeds maximum nesting depth (${MAX_ENTRY_DEPTH}).`,
    );
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw createPrologueError("SESSION_ENTRY_INVALID", `${where} is not a finite number.`);
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      throw createPrologueError("SESSION_ENTRY_INVALID", `${where} contains a circular reference.`);
    }
    seen.add(value);
    try {
      return Object.freeze(
        Array.from(value, (one, index) => (one === undefined && !strict ? null : plainJson(one, `${where}[${index}]`, depth + 1, seen, strict))),
      );
    } finally {
      seen.delete(value);
    }
  }
  if (typeof value === "object") {
    if (!isPlainJsonObject(value)) {
      throw createPrologueError("SESSION_ENTRY_INVALID", `${where} is not plain JSON data.`);
    }
    if (seen.has(value)) {
      throw createPrologueError("SESSION_ENTRY_INVALID", `${where} contains a circular reference.`);
    }
    seen.add(value);
    try {
      const out: Record<string, EntryValue> = {};
      for (const [key, one] of Object.entries(value as Record<string, unknown>)) {
        // defineProperty keeps an own `__proto__` key (as `JSON.parse` makes it) a key, not a prototype change.
        if (one !== undefined || strict) {
          Object.defineProperty(out, key, {
            value: plainJson(one, `${where}.${key}`, depth + 1, seen, strict),
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      }
      return Object.freeze(out);
    } finally {
      seen.delete(value);
    }
  }
  throw createPrologueError("SESSION_ENTRY_INVALID", `${where} is not plain JSON data.`);
}

/** 校验一条要记的条目，返回要记下的那份数据。条数上限不在这里：满了由 `retainEntries` 淘汰最老的。 */
export function entryData(input: SessionEntryInput, limits: EntryLimits): EntryValue {
  assertEntryKey(input.key);
  const data = plainJson(input.data, "data", 0, new Set());
  const maxEntryBytes = boundLimit(limits.maxEntryBytes, DEFAULT_ENTRY_LIMITS.maxEntryBytes);
  if (maxEntryBytes < Number.MAX_SAFE_INTEGER) {
    const bytes = new TextEncoder().encode(JSON.stringify(data)).byteLength;
    if (bytes > maxEntryBytes) {
      throw createPrologueError(
        "SESSION_ENTRY_INVALID",
        `An entry's data may not exceed ${maxEntryBytes} bytes; this one is ${bytes}.`,
      );
    }
  }
  if (input.about !== undefined) {
    const run = input.about.run as { kind?: unknown; id?: unknown; revision?: unknown } | undefined;
    if (run == null || run.kind !== "run" || run.revision !== 1 || typeof run.id !== "string" || run.id.length === 0) {
      throw createPrologueError("SESSION_ENTRY_INVALID", "An entry's `about.run` must be a run reference.");
    }
    if (input.about.seq !== undefined && (!Number.isInteger(input.about.seq) || input.about.seq < 0)) {
      throw createPrologueError("SESSION_ENTRY_INVALID", "An entry's `about.seq` must be a non-negative integer.");
    }
  }
  return data;
}

/** Validate and own the annotation before entering the session's serialized writes. */
export function snapshotEntry(input: SessionEntryInput, limits: EntryLimits): SessionEntryInput {
  const { key, data, about } = input;
  const snapshot = { key, data, ...(about === undefined ? {} : {
    about: Object.freeze({ ...about, run: Object.freeze({ ...about.run }) }),
  }) };
  return { ...snapshot, data: entryData(snapshot, limits) };
}

/** 仅 App 显式要求时淘汰最老条目，序号不复用。 */
export function retainEntries(entries: readonly SessionEntry[], limits: EntryLimits): readonly SessionEntry[] {
  const maxEntries = boundLimit(limits.maxEntries, DEFAULT_ENTRY_LIMITS.maxEntries);
  return entries.length > maxEntries ? entries.slice(entries.length - maxEntries) : entries;
}

/** 下一条的序号：接着最后一条，淘汰过也不回头。 */
export function nextEntrySeq(entries: readonly SessionEntry[]): number {
  return (entries[entries.length - 1]?.seq ?? 0) + 1;
}
