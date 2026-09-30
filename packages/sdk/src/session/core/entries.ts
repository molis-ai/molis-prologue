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
  /** 纯 JSON。函数、`undefined`、字节串都不是数据——`JSON.stringify` 会悄悄丢掉它们。 */
  readonly data: EntryValue;
  readonly about?: SessionEntryAbout;
}

export interface SessionEntry {
  /** 这条会话里的序号，从 1 起，只增。分叉与导入后按新会话重新编号。 */
  readonly seq: number;
  /** 记下的时刻，**Host 的钟**。 */
  readonly atMs: number;
  readonly key: string;
  readonly data: EntryValue;
  readonly about?: SessionEntryAbout;
}

/** 上限由装配根按 `config.session` 发下来——换一个场景这两个数会变。 */
export interface EntryLimits {
  readonly maxEntries: number;
  readonly maxEntryBytes: number;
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

/**
 * 纯 JSON 才是数据。
 *
 * 不靠 `JSON.stringify` 一次过：它遇到函数和 `undefined` 属性会**悄悄丢掉**，
 * 遇到 `Uint8Array` 会写成一张下标表——三种都不是「记错了」，是「记了
 * 一份和调用方手上不一样的东西」。
 */
function assertPlainJson(value: unknown, where: string): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw createPrologueError("SESSION_ENTRY_INVALID", `${where} is not a finite number.`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((one, index) => assertPlainJson(one, `${where}[${index}]`));
    return;
  }
  if (typeof value === "object") {
    const proto = Object.getPrototypeOf(value) as unknown;
    if (proto !== Object.prototype && proto !== null) {
      throw createPrologueError("SESSION_ENTRY_INVALID", `${where} is not plain JSON data.`);
    }
    for (const [key, one] of Object.entries(value as Record<string, unknown>)) {
      assertPlainJson(one, `${where}.${key}`);
    }
    return;
  }
  throw createPrologueError("SESSION_ENTRY_INVALID", `${where} is not plain JSON data.`);
}

/** 校验一条要记的条目。`held` 是这条会话已经有几条。 */
export function assertEntryInput(input: SessionEntryInput, limits: EntryLimits, held: number): void {
  assertEntryKey(input.key);
  if (held >= limits.maxEntries) {
    throw createPrologueError(
      "SESSION_ENTRY_INVALID",
      `This session already holds ${limits.maxEntries} entries; nothing was recorded.`,
    );
  }
  assertPlainJson(input.data, "data");
  const bytes = new TextEncoder().encode(JSON.stringify(input.data)).byteLength;
  if (bytes > limits.maxEntryBytes) {
    throw createPrologueError(
      "SESSION_ENTRY_INVALID",
      `An entry's data may not exceed ${limits.maxEntryBytes} bytes; this one is ${bytes}.`,
    );
  }
  if (input.about !== undefined) {
    const run = input.about.run as { kind?: unknown; id?: unknown } | undefined;
    if (run === undefined || run.kind !== "run" || typeof run.id !== "string" || run.id.length === 0) {
      throw createPrologueError("SESSION_ENTRY_INVALID", "An entry's `about.run` must be a run reference.");
    }
    if (input.about.seq !== undefined && (!Number.isInteger(input.about.seq) || input.about.seq < 0)) {
      throw createPrologueError("SESSION_ENTRY_INVALID", "An entry's `about.seq` must be a non-negative integer.");
    }
  }
}
