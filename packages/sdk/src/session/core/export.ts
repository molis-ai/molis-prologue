import {
  createPrologueError,
  isPrologueError,
  isProviderReason,
  mintRef,
  redactRawPaths,
  redactSecrets,
} from "../../kernel/core/index.js";
import { assertStorageSegment } from "../../host/core/index.js";
import { currentEvents, isModelEvent, type ModelEvent } from "../../model/core/index.js";
import { isTerminalEventType } from "./run.js";
import { entryData, isPlainJsonObject, type EntryLimits, type SessionEntry } from "./entries.js";

/** 写包和事件账时盖的格式戳。读回来不按它拒：核心内容缺失或损坏才拒。 */
export const EXPORT_FORMAT_VERSION = 2;

export interface SessionExport {
  readonly formatVersion?: number;
  readonly sessionId: string;
  readonly runs: readonly { readonly runId: string; readonly events: readonly ModelEvent[] }[];
  /**
   * App 自有条目。**数据过同一份脱敏**；键是 App 的标识符，不改。
   * 旧包没有这一项——照常读，就是一条都没有。
   */
  readonly entries?: readonly SessionEntry[];
}

export const REDACTED = "[redacted]";
export const REDACTED_PATH = "[path]";

/**
 * 把一段文字脱敏。
 *
 * 顺序有讲究：**先挡密钥再挡路径**。反过来的话，一个长得像路径的密钥
 * 会先被换成 `[path]`，看起来处理过了，其实换掉的是错的东西。
 *
 * 「本机绝对路径」只有一份定义（kernel `redactRawPaths`），记忆导出和审计用的是同一份：
 * `/api/v1/users`、`https://x.dev/home/feed`、`src/app` 这类技术写法原样保留。
 */
export function redactText(text: string): string {
  const noSecrets = redactSecrets(text, REDACTED, { keepSchemePrefix: true }).text;
  return redactRawPaths(noSecrets, REDACTED_PATH).text;
}

function redactStructured(value: unknown): unknown {
  if (typeof value === "string") return redactText(value);
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Uint8Array) return undefined;
  if (isPrologueError(value)) {
    return {
      name: value.name,
      code: value.code,
      safeMessage: redactText(value.safeMessage),
      ...(value.status === undefined ? {} : { status: value.status }),
      ...safeErrorFlags(value),
    };
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message),
    };
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      if (item instanceof Uint8Array) continue;
      out.push(redactStructured(item));
    }
    return out;
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry instanceof Uint8Array) continue;
    const baseKey = redactText(key);
    let targetKey = baseKey;
    if (Object.hasOwn(out, targetKey)) {
      let suffix = 2;
      while (Object.hasOwn(out, `${baseKey}#${suffix}`)) {
        suffix += 1;
      }
      targetKey = `${baseKey}#${suffix}`;
    }
    Object.defineProperty(out, targetKey, {
      value: redactStructured(entry),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function redactEvent(event: ModelEvent): ModelEvent {
  return redactStructured(event) as ModelEvent;
}

/** 条目的数据过同一份脱敏；键不动——它是 App 的标识符，改了导入就对不上。 */
function redactEntry(entry: SessionEntry): SessionEntry {
  return {
    ...entry,
    data: redactStructured(entry.data) as SessionEntry["data"],
  };
}

/**
 * 记忆召回花了多少毫秒是这台机器这一次的事，不是这一轮的事实：只在实时事件里有，存下来和导出的账不带它，
 * 否则同样的一轮每次落盘的字节都不同。存盘（`serializeEvents`）和导出（`buildExport`）都经过这里：
 * 进程内导出读的是实时形状的缓存，不经过存盘那一步，所以两处各套一次，重启前后导出的字节相同。
 */
function withoutMeasuredTime(event: ModelEvent): ModelEvent {
  if (event.type !== "memory-recalled" || event.retrieval?.cost?.elapsedMs === undefined) return event;
  const { elapsedMs: _measured, ...cost } = event.retrieval.cost;
  return { ...event, retrieval: { ...event.retrieval, cost } };
}

/**
 * 把一本事件账变成能落盘、能读回来的形状。
 *
 * **`Error` 直接 `JSON.stringify` 会变成 `{}`。** `message` 是自有但
 * 不可枚举的属性，序列化时悄悄消失——回放出来的失败事件就只剩
 * `type: "failed"`，说不出为什么失败。所以错误要显式投影。
 */
export function serializeEvents(given: readonly ModelEvent[]): string {
  const events = given.map(withoutMeasuredTime);
  return JSON.stringify({ formatVersion: EXPORT_FORMAT_VERSION, events }, (_key, value: unknown) => {
    if (value instanceof Error) {
      const held = value as Error & { code?: string; safeMessage?: string; status?: unknown };
      return {
        __error: true,
        name: held.name,
        message: held.message,
        ...(held.code === undefined ? {} : { code: held.code }),
        ...(held.safeMessage === undefined ? {} : { safeMessage: held.safeMessage }),
        ...(isSafeHttpStatus(held.status) ? { status: held.status } : {}),
        ...safeErrorFlags(held),
      };
    }
    return value;
  });
}

function reviveProjectedError(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const held = value as {
    __error?: unknown;
    name?: unknown;
    message?: unknown;
    code?: unknown;
    safeMessage?: unknown;
    status?: unknown;
  };
  if (held.__error !== true || typeof held.name !== "string" || typeof held.message !== "string") {
    return value;
  }
  const error = new Error(held.message);
  Object.defineProperties(error, {
    name: { value: held.name, enumerable: true },
    ...(typeof held.code === "string" ? { code: { value: held.code, enumerable: true } } : {}),
    ...(typeof held.safeMessage === "string" ? { safeMessage: { value: held.safeMessage, enumerable: true } } : {}),
    ...(isSafeHttpStatus(held.status) ? { status: { value: held.status, enumerable: true } } : {}),
    ...Object.fromEntries(Object.entries(safeErrorFlags(held)).map(([key, flag]) => [key, { value: flag, enumerable: true }])),
  });
  return error;
}

/** 读回一本事件账，把顶层事件上投影过的 `error` 还原成 `Error`（不误转工具入参等嵌套负载）。 */
export function deserializeEvents(text: string): readonly ModelEvent[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw createPrologueError("RUN_NOT_REPLAYABLE", "That run's event ledger is unreadable.");
  }
  const envelope = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as { events?: unknown } : undefined;
  const rawEvents = Array.isArray(envelope?.events)
    ? envelope.events.map((one: unknown) => {
        if (one !== null && typeof one === "object" && !Array.isArray(one) && "error" in one) {
          const record = one as Record<string, unknown>;
          const revived = reviveProjectedError(record.error);
          return revived === record.error ? one : { ...record, error: revived };
        }
        return one;
      })
    : undefined;
  const events = rawEvents === undefined ? undefined : currentEvents(rawEvents);
  if (events === undefined || !events.every(isModelEvent)) {
    throw createPrologueError("RUN_NOT_REPLAYABLE", "That run's event ledger is unreadable.");
  }
  return events;
}

function isSafeHttpStatus(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 400 && value <= 599;
}

/**
 * 错误上另外两样安全字段：闭集 `providerReason` 与 `retryable: true`。写的时候只投影认得的值，
 * 读的时候同样只认这两种形状——老账里没有就是没有，认不出的值不提升成字段。
 */
function safeErrorFlags(held: object): { providerReason?: string; retryable?: true } {
  const { providerReason, retryable } = held as { providerReason?: unknown; retryable?: unknown };
  return {
    ...(isProviderReason(providerReason) ? { providerReason } : {}),
    ...(retryable === true ? { retryable: true as const } : {}),
  };
}

export function buildExport(input: {
  readonly sessionId: string;
  readonly runs: readonly { readonly runId: string; readonly events: readonly ModelEvent[] }[];
  readonly entries?: readonly SessionEntry[];
}): SessionExport {
  const runs = input.runs.map((run) => ({
    runId: run.runId,
    events: run.events.map(event => redactEvent(withoutMeasuredTime(event))),
  }));
  return {
    formatVersion: EXPORT_FORMAT_VERSION,
    sessionId: input.sessionId,
    runs,
    ...(input.entries === undefined ? {} : { entries: input.entries.map(redactEntry) }),
  };
}

/**
 * 读一个包。
 *
 * 不按格式戳拒，认不得的键忽略（旧包上的 `digest` 也一样）；缺核心内容、账不以唯一终态结尾才是**失败**——
 * 半懂不懂地导进去，会让人以为拿回了一份完整的会话。重排键序、重新格式化的包照常读。
 */
export function readExport(value: unknown, limits: EntryLimits = { maxEntries: Number.MAX_SAFE_INTEGER, maxEntryBytes: Number.MAX_SAFE_INTEGER }): SessionExport {
  try {
    return validateExport(structuredClone(value), limits);
  } catch (error) {
    if (isPrologueError(error) && error.code === "SESSION_EXPORT_INVALID") throw error;
    throw createPrologueError("SESSION_EXPORT_INVALID", "That session export has invalid contents; nothing was imported.");
  }
}

const MAX_EXPORT_DEPTH = 128;

/** 递归校验导出包任意负载只含可 JSON 往返的数据（拒循环引用、BigInt、非有限数及 Date/Map/Set/Uint8Array 等非纯 JSON 对象）。 */
function assertJsonValue(value: unknown, seen: Set<object>, depth: number, allowError: boolean): void {
  if (depth > MAX_EXPORT_DEPTH) {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That session export exceeds maximum nesting depth.");
  }
  if (value === null || value === undefined || typeof value === "string" || typeof value === "boolean") {
    return;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw createPrologueError("SESSION_EXPORT_INVALID", "That session export contains a non-finite number.");
    }
    return;
  }
  if (typeof value !== "object") {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That session export contains a non-JSON value.");
  }
  if (seen.has(value)) {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That session export contains a circular reference.");
  }
  if (Array.isArray(value)) {
    seen.add(value);
    try {
      for (const item of value) {
        assertJsonValue(item, seen, depth + 1, false);
      }
    } finally {
      seen.delete(value);
    }
    return;
  }
  if (!(allowError && isPrologueError(value)) && !isPlainJsonObject(value)) {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That session export contains a non-JSON object.");
  }
  seen.add(value);
  try {
    for (const entry of Object.values(value)) {
      assertJsonValue(entry, seen, depth + 1, false);
    }
  } finally {
    seen.delete(value);
  }
}

function assertJsonExport(held: Record<string, unknown>): void {
  const seen = new Set<object>();
  seen.add(held);
  try {
    for (const [key, value] of Object.entries(held)) {
      if (key === "runs" && Array.isArray(value)) {
        seen.add(value);
        try {
          for (const run of value) {
            if (run === null || typeof run !== "object" || Array.isArray(run) || !isPlainJsonObject(run) || seen.has(run)) {
              throw createPrologueError("SESSION_EXPORT_INVALID", "That session export contains an invalid run object.");
            }
            seen.add(run);
            try {
              for (const [runKey, runVal] of Object.entries(run as Record<string, unknown>)) {
                if (runKey === "events" && Array.isArray(runVal)) {
                  seen.add(runVal);
                  try {
                    for (const event of runVal) {
                      if (event === null || typeof event !== "object" || Array.isArray(event) || !isPlainJsonObject(event) || seen.has(event)) {
                        throw createPrologueError("SESSION_EXPORT_INVALID", "That session export contains an invalid event object.");
                      }
                      seen.add(event);
                      try {
                        for (const [eventKey, eventVal] of Object.entries(event as Record<string, unknown>)) {
                          assertJsonValue(eventVal, seen, 1, eventKey === "error");
                        }
                      } finally {
                        seen.delete(event);
                      }
                    }
                  } finally {
                    seen.delete(runVal);
                  }
                } else {
                  assertJsonValue(runVal, seen, 1, false);
                }
              }
            } finally {
              seen.delete(run);
            }
          }
        } finally {
          seen.delete(value);
        }
      } else {
        assertJsonValue(value, seen, 1, false);
      }
    }
  } finally {
    seen.delete(held);
  }
}

function validateExport(value: unknown, limits: EntryLimits): SessionExport {
  const held = value as Partial<SessionExport> | null;
  if (held === null || typeof held !== "object" || Array.isArray(held) || !isPlainJsonObject(held)) {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That is not a session export package.");
  }
  if (typeof held.sessionId !== "string" || !Array.isArray(held.runs)) {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That export package is missing its contents.");
  }
  if (held.entries !== undefined && !Array.isArray(held.entries)) {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That export package's entries are not a list.");
  }
  assertJsonExport(held as Record<string, unknown>);
  const ids = new Set<string>();
  mintRef("session", held.sessionId);
  // 逐账校验：包自称完整会话，每一本账都必须以终态结尾——
  // 没跑完的账落成 `completed` 就是编造（见 `adoptRun`）。
  for (const run of held.runs) {
    if (run === null || typeof run !== "object" || typeof run.runId !== "string" || ids.has(run.runId)) {
      throw createPrologueError("SESSION_EXPORT_INVALID", "Run identities must be present and unique.");
    }
    mintRef("run", run.runId);
    assertStorageSegment(run.runId, "id");
    if (run.runId.includes("~")) throw createPrologueError("SESSION_EXPORT_INVALID", "Invalid run identity.");
    ids.add(run.runId);
    const given = (run as { events?: unknown } | undefined)?.events;
    // 按换成现役事件的样子核，包本身原样不动（读两遍得一样）；导入落账时才换（`importSession`）。
    const events = Array.isArray(given) ? currentEvents(given) : given;
    if (!Array.isArray(events) || events.length === 0) {
      throw createPrologueError(
        "SESSION_EXPORT_INVALID",
        "That export package holds a run without a terminal event; it was not imported.",
      );
    }
    if (!events.every(isModelEvent) || events.slice(0, -1).some(event => isTerminalEventType(event.type))) {
      throw createPrologueError("SESSION_EXPORT_INVALID", "A run contains an invalid event or events after its terminal.");
    }
    const last = events[events.length - 1] as { type?: unknown } | undefined;
    if (last === undefined || typeof last.type !== "string" || !isTerminalEventType(last.type)) {
      throw createPrologueError(
        "SESSION_EXPORT_INVALID",
        "That export package holds a run without a terminal event; it was not imported.",
      );
    }
  }
  const normalizedEntries: SessionEntry[] | undefined = held.entries === undefined ? undefined : [];
  for (const entry of held.entries ?? []) {
    if (entry === null || typeof entry !== "object" || !Number.isInteger(entry.seq) || entry.seq < 1 ||
      !Number.isFinite(entry.atMs)) throw createPrologueError("SESSION_EXPORT_INVALID", "Invalid entry identity or time.");
    const data = entryData(entry, limits);
    if (entry.about !== undefined && !ids.has(entry.about.run.id)) {
      throw createPrologueError("SESSION_EXPORT_INVALID", "An entry refers to a run outside this package.");
    }
    normalizedEntries!.push({ ...entry, data });
  }
  if (normalizedEntries !== undefined) {
    (held as { entries?: SessionEntry[] }).entries = normalizedEntries;
  }
  // 经过 JSON 往返归一化（剥离 `undefined` 键并保证可被 `serializeEvents` 落盘，不会在 `importSession` 建会话后才炸）。
  return JSON.parse(JSON.stringify(held)) as SessionExport;
}
