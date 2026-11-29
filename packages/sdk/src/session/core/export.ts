import {
  createPrologueError,
  fingerprintText,
  isPrologueError,
  isProviderReason,
  mintRef,
  redactRawPaths,
  redactSecrets,
} from "../../kernel/core/index.js";
import { assertStorageSegment } from "../../host/core/index.js";
import { isModelEvent, isRetiredEvent, type ModelEvent } from "../../model/core/index.js";
import { isTerminalEventType } from "./run.js";
import { assertEntryInput, type EntryLimits, type SessionEntry } from "./entries.js";

/** 包的格式版本。**认不出来就失败**，不猜着读。 */
export const EXPORT_FORMAT_VERSION = 2;

export interface SessionExport {
  readonly formatVersion: number;
  readonly sessionId: string;
  readonly runs: readonly { readonly runId: string; readonly events: readonly ModelEvent[] }[];
  /**
   * App 自有条目。**数据过同一份脱敏**；键是 App 的标识符，不改。
   * 旧包没有这一项——照常读，就是一条都没有。
   */
  readonly entries?: readonly SessionEntry[];
  /** 校验用。导入时对不上就是包坏了。 */
  readonly digest: string;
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
    out[key] = redactStructured(entry);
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

/** 读回一本事件账，把投影过的错误还原成 `Error`。 */
export function deserializeEvents(text: string): readonly ModelEvent[] {
  const parsed: unknown = JSON.parse(text, (_key, value: unknown) => {
    if (value !== null && typeof value === "object" && (value as { __error?: unknown }).__error === true) {
      const held = value as { name: string; message: string; code?: string; safeMessage?: string; status?: unknown };
      const error = new Error(held.message);
      Object.defineProperties(error, {
        name: { value: held.name, enumerable: true },
        ...(held.code === undefined ? {} : { code: { value: held.code, enumerable: true } }),
        ...(held.safeMessage === undefined
          ? {}
          : { safeMessage: { value: held.safeMessage, enumerable: true } }),
        ...(isSafeHttpStatus(held.status) ? { status: { value: held.status, enumerable: true } } : {}),
        ...Object.fromEntries(Object.entries(safeErrorFlags(held)).map(([key, flag]) => [key, { value: flag, enumerable: true }])),
      });
      return error;
    }
    return value;
  });
  const envelope = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as { formatVersion?: unknown; events?: unknown } : undefined;
  const events = Array.isArray(envelope?.events) ? envelope.events.filter((event) => !isRetiredEvent(event)) : undefined;
  if (envelope?.formatVersion !== EXPORT_FORMAT_VERSION || events === undefined || !events.every(isModelEvent)) {
    throw createPrologueError("RUN_NOT_REPLAYABLE", "That run's event ledger is unreadable.");
  }
  return events as readonly ModelEvent[];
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

/** 一个稳定的摘要。**不是加密**——它只回答「这包有没有被改过」。 */
function digestOf(value: unknown): string {
  return fingerprintText(JSON.stringify(value));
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
  const body = {
    formatVersion: EXPORT_FORMAT_VERSION,
    sessionId: input.sessionId,
    runs,
    ...(input.entries === undefined ? {} : { entries: input.entries.map(redactEntry) }),
  };
  return { ...body, digest: digestOf(body) };
}

/**
 * 读一个包。
 *
 * 认不出的版本、对不上的摘要都是**失败**——半懂不懂地导进去，会让人
 * 以为拿回了一份完整的会话。
 */
export function readExport(value: unknown, limits: EntryLimits = { maxEntries: Number.MAX_SAFE_INTEGER, maxEntryBytes: Number.MAX_SAFE_INTEGER }): SessionExport {
  try {
    return validateExport(structuredClone(value), limits);
  } catch (error) {
    if (isPrologueError(error) && error.code === "SESSION_EXPORT_INVALID") throw error;
    throw createPrologueError("SESSION_EXPORT_INVALID", "That session export has invalid contents; nothing was imported.");
  }
}

function validateExport(value: unknown, limits: EntryLimits): SessionExport {
  const held = value as Partial<SessionExport> | null;
  if (held === null || typeof held !== "object") {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That is not a session export package.");
  }
  if (held.formatVersion !== EXPORT_FORMAT_VERSION) {
    throw createPrologueError(
      "SESSION_EXPORT_INVALID",
      `This build reads export format ${EXPORT_FORMAT_VERSION}; that package says ${String(
        held.formatVersion,
      )}.`,
    );
  }
  if (typeof held.sessionId !== "string" || !Array.isArray(held.runs)) {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That export package is missing its contents.");
  }
  if (held.entries !== undefined && !Array.isArray(held.entries)) {
    throw createPrologueError("SESSION_EXPORT_INVALID", "That export package's entries are not a list.");
  }
  const body = {
    formatVersion: held.formatVersion,
    sessionId: held.sessionId,
    runs: held.runs,
    ...(held.entries === undefined ? {} : { entries: held.entries }),
  };
  if (held.digest !== digestOf(body)) {
    throw createPrologueError(
      "SESSION_EXPORT_INVALID",
      "That export package's digest does not match its contents; it was not imported.",
    );
  }
  const ids = new Set<string>();
  /** 每本账去掉退役事件之后的那一份：导入的就是它，这一进程里回放、再导出都不再见到退役的事件种类。 */
  const keptByRun = new Map<string, readonly ModelEvent[]>();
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
    const events = (run as { events?: unknown } | undefined)?.events;
    if (!Array.isArray(events) || events.length === 0) {
      throw createPrologueError(
        "SESSION_EXPORT_INVALID",
        "That export package holds a run without a terminal event; it was not imported.",
      );
    }
    const kept = events.filter((event) => !isRetiredEvent(event));
    if (!kept.every(isModelEvent) || kept.slice(0, -1).some(event => isTerminalEventType(event.type))) {
      throw createPrologueError("SESSION_EXPORT_INVALID", "A run contains an invalid event or events after its terminal.");
    }
    keptByRun.set(run.runId, kept);
    const last = events[events.length - 1] as { type?: unknown } | undefined;
    if (last === undefined || typeof last.type !== "string" || !isTerminalEventType(last.type)) {
      throw createPrologueError(
        "SESSION_EXPORT_INVALID",
        "That export package holds a run without a terminal event; it was not imported.",
      );
    }
  }
  for (const [index, entry] of (held.entries ?? []).entries()) {
    if (entry === null || typeof entry !== "object" || !Number.isInteger(entry.seq) || entry.seq < 1 ||
      !Number.isFinite(entry.atMs)) throw createPrologueError("SESSION_EXPORT_INVALID", "Invalid entry identity or time.");
    assertEntryInput(entry, limits, index);
    if (entry.about !== undefined && !ids.has(entry.about.run.id)) {
      throw createPrologueError("SESSION_EXPORT_INVALID", "An entry refers to a run outside this package.");
    }
  }
  // Own the accepted package across asynchronous writes; caller mutation cannot change it after validation.
  const accepted = { ...held, runs: held.runs.map((run) => ({ ...run, events: keptByRun.get(run.runId) ?? run.events })) };
  return JSON.parse(JSON.stringify(accepted)) as SessionExport;
}
