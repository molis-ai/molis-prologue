import { filterHistory, type HistoryEntry, type HistoryFilterKind } from "./handoff.js";
import { sameNativeTarget } from "../../model/core/index.js";
import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import {
  conservativeTokensForBytes,
  createConservativeCounter,
  contextMemoryReference,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  DEFAULT_WORKING_WINDOW,
  projectSnapshotPart,
  type SnapshotPart,
  type ProjectedSnapshotPart,
  observationReference,
  asContextCompactionResult,
  boundedCompactionOrigin,
  utf8ByteLength,
  validateContextCompactionExcerpts,
  wrapInputNote,
  type ContextCompactionRecord,
  type ContextCompactionResult,
  type ContextCompactionSource,
  type ContextMemoryProjection,
  type MemoryMessageProjection,
  type TokenCounter,
} from "../../context/core/index.js";
import type {
  ModelProtocol,
  NativeContentBlock,
  SteerSource,
  ToolCall,
  ToolSpec,
  WireMessage,
} from "../../model/core/index.js";

/** 这一次模型调用里一条工具结果带的窗口图：占位串和图的类型。只服务这一次调用，不写进历史。 */
export type WindowPicture = NonNullable<Extract<WireMessage, { kind: "tool-result" }>["image"]>;

/**
 * 循环自己的历史。元数据只活在这里，送上线时剥掉——**不改 WireMessage**。
 *
 * `preserve` 保护用户证据和不可重读的完整工具批次。上一份快照只供下次融合，
 * 不再固定。仅在接受时包装一次，授权复核、计数和模型读取同一份数据。
 */
export type NativeContinuationTarget = {
  readonly protocol: ModelProtocol;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef?: ExactRef<"credential">;
};

/** Carried only in live history. Neither the protocol adapter nor checkpoints receive a callback. */
export const dispatchReceipt = Symbol("dispatchReceipt");
type Dispatchable = { readonly [dispatchReceipt]?: { acknowledge?: () => void } };

export type AgentHistoryRecord = WireMessage & Dispatchable & {
  readonly source?: ContextCompactionSource;
  readonly memory?: ContextMemoryProjection;
  readonly origin?: string;
  readonly preserve?: boolean;
  readonly toolRound?: string;
  readonly toolCall?: true;
  readonly observationIds?: readonly string[];
  readonly cursor?: { readonly runId?: string; readonly through: number | "end" };
  /** Run-local. Skill data is never carried into another Run by replay. */
  readonly skillAccess?: () => boolean;
  readonly snapshot?: ProjectedSnapshotPart;
  readonly failed?: true;
  readonly resourceRef?: ExactRef<"resource">;
  /** Permanent anchor for `start.attachments` on this run's original user task record. */
  readonly attachHere?: true;
  /** 工具观察：`false` 表示它是改世界那一笔的回执（或结果未知），微压缩不收。见 `MicroCompactible.rereadable`。 */
  readonly rereadable?: boolean;
  /**
   * 产出这组原生块的目标。换协议/地址/模型时不能把旧思考当新目标原生内容。
   */
  readonly reminderStart?: number;
  readonly reminder?: true;
  readonly nativeTarget?: NativeContinuationTarget;
  /** 这一步的窗口图。送上线时换成当次占位串，不把字节留在历史里。 */
  readonly imageRef?: ExactRef<"resource">;
};

export type AgentOpeningMessage = {
  readonly skillAccess?: () => boolean;
  readonly snapshot?: SnapshotPart;
  readonly role: "system" | "user" | "assistant";
  readonly text: string;
  readonly source?: ContextCompactionSource;
  readonly memory?: ContextMemoryProjection;
  readonly origin?: string;
  readonly preserve?: boolean;
  readonly toolRound?: string;
  readonly toolCall?: true;
  readonly observationIds?: readonly string[];
  readonly cursor?: { readonly runId?: string; readonly through: number | "end" };
  readonly attachHere?: true;
};

type CompactCandidate =
  | { readonly kind: "skip" }
  | {
      readonly kind: "next";
      readonly history: readonly AgentHistoryRecord[];
      readonly replaced: number;
    };

function isProtected(record: AgentHistoryRecord): boolean {
  return record.preserve === true || record.attachHere === true || isAddressableMemory(record);
}

/** This association was validated against this Run's canonical context before compaction. */
function isAddressableMemory(record: AgentHistoryRecord): boolean {
  return record.memory?.form === "entry" && record.memory.sources.length === 1
    && record.memory.sources[0]?.modelIdentity !== undefined;
}

function toolOrigin(name: string, callId: string): string | undefined {
  return boundedCompactionOrigin(`${name}:${callId}`);
}

/**
 * 直接旧 loop 调用：没标来源的真实 user 默认保护。材料必须显式标
 * `context-data` 且 `preserve=false`，不能靠线路 role=user 钉住。
 */
export function openingToHistory(
  opening: readonly (AgentOpeningMessage & Dispatchable)[],
  options?: { readonly assignAnchor?: boolean },
): AgentHistoryRecord[] {
  const assignAnchor = options?.assignAnchor !== false;
  const hasExplicitAnchor = opening.some((message) => message.attachHere === true);
  let fallbackAnchor = -1;
  if (assignAnchor && !hasExplicitAnchor) {
    for (let i = opening.length - 1; i >= 0; i -= 1) {
      const message = opening[i]!;
      const source: ContextCompactionSource =
        message.source ??
        (message.role === "assistant" ? "assistant" : message.role === "user" ? "user" : "runtime");
      const preserve = message.preserve ?? source === "user";
      if (message.role === "user" && source === "user" && preserve) {
        fallbackAnchor = i;
        break;
      }
    }
  }
  return opening.map((message, index) => {
    const source: ContextCompactionSource =
      message.source ??
      (message.role === "assistant" ? "assistant" : message.role === "user" ? "user" : "runtime");
    const preserve = message.preserve ?? source === "user";
    const origin = boundedCompactionOrigin(message.origin);
    const attachHere = message.attachHere === true || index === fallbackAnchor;
    return {
      kind: "text" as const,
      role: message.role,
      text: message.text,
      source,
      ...(origin === undefined ? {} : { origin }),
      preserve,
      ...(message.snapshot !== undefined && { text: message.snapshot.text, snapshot: { part: message.snapshot, visible: message.text } }),
      ...(message[dispatchReceipt] && { [dispatchReceipt]: message[dispatchReceipt] }),
      ...(message.skillAccess && { skillAccess: message.skillAccess }),
      ...(message.observationIds && { observationIds: message.observationIds }),
      ...(message.cursor && { cursor: message.cursor }),
      ...(message.toolCall && { toolCall: true as const }),
      ...(message.toolRound && { toolRound: message.toolRound }),
      ...(attachHere ? { attachHere: true as const } : {}),
      ...(message.memory === undefined ? {} : { memory: copyMemoryProjection(message.memory) }),
    };
  });
}

function toWireMessage(
  record: AgentHistoryRecord,
  target?: NativeContinuationTarget,
  images?: ReadonlyMap<AgentHistoryRecord | string, WindowPicture>,
): WireMessage {
  if (record.kind === "assistant-tools") {
    const native =
      record.native !== undefined &&
      record.native.length > 0 &&
      record.nativeTarget !== undefined &&
      target !== undefined &&
      sameNativeTarget(record.nativeTarget, target)
        ? record.native
        : undefined;
    return {
      kind: "assistant-tools",
      text: record.text,
      calls: record.calls,
      ...(native === undefined ? {} : { native }),
    };
  }
  if (record.kind === "tool-result") {
    if (record.imageRef === undefined) {
      return { kind: "tool-result", callId: record.callId, name: record.name, text: record.text,
        ...(record.toolReferences && { toolReferences: record.toolReferences }) };
    }
    const picture = images?.get(record) ?? images?.get(record.callId);
    if (picture === undefined) {
      throw createPrologueError(
        "RESOURCE_NOT_PUBLISHED",
        "This step's window picture could not be attached, so the turn stops without sending a picture on every step.",
      );
    }
    return {
      kind: "tool-result",
      callId: record.callId,
      name: record.name,
      text: record.text,
      image: { placeholder: picture.placeholder, mediaType: picture.mediaType },
    };
  }
  return {
    kind: "text",
    role: record.role,
    text: record.snapshot?.visible ?? record.text,
    ...(record.attachHere === true ? { attachHere: true as const } : {}),
  };
}

export function historyToWire(
  history: readonly AgentHistoryRecord[],
  target?: NativeContinuationTarget,
  images?: ReadonlyMap<AgentHistoryRecord | string, WindowPicture>,
): readonly WireMessage[] {
  return history.map((record) => toWireMessage(record, target, images));
}

/** Snapshot the actual wire messages and their provenance together, after all text wrappers. */
export function historyToRequest(
  prefix: readonly WireMessage[],
  history: readonly AgentHistoryRecord[],
  target?: NativeContinuationTarget,
  images?: ReadonlyMap<AgentHistoryRecord | string, WindowPicture>,
): { readonly transcript: readonly WireMessage[]; readonly messages: readonly MemoryMessageProjection[] } {
  const sent = historyToWire(history, target, images);
  return {
    transcript: [...prefix, ...sent],
    messages: Object.freeze([
      ...prefix.map((message) => Object.freeze({ text: wireMessageVisible(message) })),
      ...sent.map((message, index) => {
        const memory = history[index]?.memory;
        return Object.freeze({ text: wireMessageVisible(message),
          ...(memory === undefined ? {} : { memory: copyMemoryProjection(memory) }) });
      }),
    ]),
  };
}

function copyMemoryProjection(memory: ContextMemoryProjection): ContextMemoryProjection {
  return Object.freeze({ form: memory.form, sources: Object.freeze(memory.sources.map(contextMemoryReference)) });
}

/** Switching away invalidates opaque history even if a later turn switches back. */
/** Project only this run's model history. The immutable event ledger remains untouched. */
export function filterRunHistory(history: AgentHistoryRecord[], dropped: readonly HistoryFilterKind[]): void {
  if (!dropped.length) return;
  const tools = dropped.includes("tool-results");
  const reminders = dropped.includes("reminders");
  const projected: (HistoryEntry & { record: AgentHistoryRecord })[] = [];
  for (let record of history) {
    // A fused summary may include native reasoning as well as observations or reminders.
    if (record.snapshot) continue;
    if (record.kind === "assistant-tools") {
      if (tools) {
        if (!record.text) continue;
        record = { kind: "text", text: record.text, role: "assistant", source: "assistant" };
      } else if (record.native && (dropped.includes("reasoning") || record.native.some(one => one.type === "compaction"))) {
        // Reconstruct the same calls from their typed representation, never split a signed provider group.
        const { native: _private, nativeTarget: _target, ...portable } = record;
        record = portable;
      }
    }
    if (reminders && record.reminderStart !== undefined) {
      const { reminderStart, [dispatchReceipt]: _unreported, ...plain } = record;
      record = { ...plain, text: record.text.slice(0, reminderStart) };
    }
    const kind = record.kind === "tool-result" || record.source === "tool-result" || record.toolCall
      ? "tool-result" : record.reminder ? "reminder" : "text";
    projected.push({ kind, text: record.text, record });
  }
  const next = filterHistory(projected, dropped);
  history.length = 0;
  for (const { record } of next) history.push(record);
}

export function forgetForeignState(history: AgentHistoryRecord[], target: NativeContinuationTarget): boolean {
  let changed = false;
  for (const [index, record] of history.entries()) {
    if (record.kind === "assistant-tools" && record.nativeTarget && !sameNativeTarget(record.nativeTarget, target)) {
      const { native: _native, nativeTarget: _target, ...portable } = record;
      history[index] = portable;
      changed = true;
    }
  }
  return changed;
}

export function toCompactionRecord(record: AgentHistoryRecord, maxOriginChars?: number): ContextCompactionRecord {
  const origin = boundedCompactionOrigin(record.origin, maxOriginChars);
  return {
    role: record.kind === "text" ? record.role : record.kind,
    text: record.text,
    ...(record.source === undefined ? {} : { source: record.source }),
    ...(origin === undefined ? {} : { origin }),
  };
}

function wireMessageVisible(message: WireMessage): string {
  if (message.kind === "text") {
    return message.text;
  }
  if (message.kind === "tool-result") {
    return [message.name, message.callId, message.text].join("\n");
  }
  const calls = message.calls.map((call) =>
    JSON.stringify({ id: call.id, name: call.name, arguments: call.input }),
  );
  return [message.text, ...calls].join("\n");
}

/** Opaque replay data affects the model window, not memory, summaries or App token counters. */
function privateBytes(history: readonly AgentHistoryRecord[]): number {
  let total = 0;
  for (const record of history) {
    if (record.kind !== "assistant-tools" || !record.native) continue;
    for (const block of record.native) {
      switch (block.type) {
        case "thinking":
          total += utf8ByteLength(block.thinking) + utf8ByteLength(block.signature);
          break;
        case "reasoning_content":
          total += utf8ByteLength(block.content);
          break;
        case "redacted_thinking":
          total += utf8ByteLength(block.data);
          break;
        case "reasoning":
        case "compaction":
          total += utf8ByteLength(block.encrypted_content);
          if (block.type === "reasoning") for (const part of block.summary) total += utf8ByteLength(part.text);
          break;
      }
    }
  }
  return total;
}

function historyRecordVisible(record: AgentHistoryRecord): string {
  if (record.kind === "assistant-tools") {
    return wireMessageVisible({ kind: "assistant-tools", text: record.text, calls: record.calls });
  }
  if (record.kind === "tool-result") {
    return wireMessageVisible({
      kind: "tool-result",
      callId: record.callId,
      name: record.name,
      text: record.text,
    });
  }
  return record.snapshot?.visible ?? record.text;
}

function toolSpecVisible(spec: ToolSpec): string {
  return JSON.stringify({
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters,
  });
}

/**
 * 模型这一次真正看见的结构化载荷：正文、工具调用含参数、本轮工具定义。
 * 缩短和窗口用同一份，不走协议序列化。
 */
export function modelVisibleText(
  prefix: readonly WireMessage[],
  history: readonly AgentHistoryRecord[],
  tools: readonly ToolSpec[] = [],
): string {
  return [
    ...prefix.map(wireMessageVisible),
    ...history.map(historyRecordVisible),
    ...tools.map(toolSpecVisible),
  ].join("\n");
}

export function windowTokensUsed(
  prefix: readonly WireMessage[], history: readonly AgentHistoryRecord[], tools: readonly ToolSpec[] = [],
  counter: TokenCounter = createConservativeCounter(),
): number {
  return counter.count(modelVisibleText(prefix, history, tools)).tokens + conservativeTokensForBytes(privateBytes(history));
}

function modelVisibleUtf8Bytes(
  prefix: readonly WireMessage[],
  history: readonly AgentHistoryRecord[],
  tools: readonly ToolSpec[] = [],
): number {
  return utf8ByteLength(modelVisibleText(prefix, history, tools)) + privateBytes(history);
}

function windowTokensFit(input: {
  readonly note?: AgentHistoryRecord | undefined;
  readonly prefix: readonly WireMessage[];
  readonly history: readonly AgentHistoryRecord[];
  readonly windowTokens: number;
  readonly tools?: readonly ToolSpec[];
  readonly counter?: TokenCounter | undefined;
}): boolean {
  return windowTokensUsed(input.prefix, input.note ? [...input.history, input.note] : input.history, input.tools, input.counter) <= input.windowTokens;
}

export function resolvedWindowTokens(value: number | undefined): number {
  return value ?? DEFAULT_CONTEXT_WINDOW_TOKENS;
}

export function assertWindowFits(input: {
  readonly note?: AgentHistoryRecord | undefined;
  readonly prefix: readonly WireMessage[];
  readonly history: readonly AgentHistoryRecord[];
  readonly windowTokens: number;
  readonly tools?: readonly ToolSpec[];
  readonly counter?: TokenCounter | undefined;
}): void {
  if (windowTokensFit(input)) {
    return;
  }
  throw createPrologueError(
    "CONTEXT_BUDGET_EXCEEDED",
    `Required context does not fit in a ${input.windowTokens}-token window under this Run's counter.`,
  );
}

/** Replace the content only. Optional reminders have their own origin and lifetime. */
export function referenceObservation(record: AgentHistoryRecord, ref: ExactRef<"resource">): AgentHistoryRecord {
  const text = observationReference(ref);
  if (record.reminderStart === undefined) return { ...record, text };
  return { ...record, reminderStart: text.length, text: text + record.text.slice(record.reminderStart) };
}

/** Build without mutating live history. Even a single protected receipt anchors its entire round. A failed read that may be
 * repeated changed nothing: it is summarized with its round instead of anchoring every other result there. */
export function compactionProjection(history: readonly AgentHistoryRecord[]): AgentHistoryRecord[] {
  const view = history.slice();
  for (let index = 0; index < history.length; index += 1) {
    if (view[index]?.kind !== "assistant-tools") continue;
    const start = index;
    let protectedBatch = false;
    while (index + 1 < history.length && view[index + 1]?.kind === "tool-result") {
      const record = view[++index]!;
      if ((record.failed && record.rereadable !== true) || record.skillAccess || record.rereadable === false || isProtected(record)) protectedBatch = true;
    }
    for (let i = start; i <= index; i += 1) {
      const record = view[i]!;
      if (protectedBatch) {
        view[i] = { ...record, preserve: true };
      } else if (record.resourceRef && record.rereadable) {
        const referenced = referenceObservation(record, record.resourceRef);
        if (referenced.text.length < record.text.length) view[i] = referenced;
      }
    }
  }
  return view;
}

/** Count backwards in complete units. A tiny tail budget still keeps the entire newest round.
 * On provider overflow our local window may be too optimistic. Bound the target by the
 * observed history in that case, otherwise the entire failing request could be kept. */
export function compactTailCut(history: readonly AgentHistoryRecord[], windowTokens: number,
  ratio: number = DEFAULT_WORKING_WINDOW.keepTailRatio, counter?: TokenCounter, threshold?: number, overflow = false): number | undefined {
  let cut = history.length;
  let kept = 0;
  const basis = overflow
    ? Math.min(windowTokens, windowTokensUsed([], history, [], counter))
    : threshold !== undefined && threshold <= windowTokens * ratio ? threshold : windowTokens;
  const target = Math.floor(basis * ratio);
  while (cut > 0) {
    let start = cut - 1;
    while (start > 0 && history[start]?.kind === "tool-result") start -= 1;
    const replay = history[start]?.toolRound;
    if (replay) while (start > 0 && history[start - 1]?.toolRound === replay) start -= 1;
    const first = history[start]!;
    if (first.snapshot || first.source === "generated-summary") break;
    const tokens = windowTokensUsed([], history.slice(start, cut), [], counter);
    const separator = cut < history.length ? 1 : 0;
    if (cut < history.length && kept + tokens + separator > target) break;
    kept += tokens + separator;
    cut = start;
  }
  return cut > 0 && cut < history.length ? cut : undefined;
}

export function partitionCompactible(input: {
  readonly history: readonly AgentHistoryRecord[];
  readonly cut: number;
}): {
  readonly older: readonly AgentHistoryRecord[];
  readonly olderIndexes: readonly number[];
  readonly instructions: readonly string[];
  readonly retained: readonly AgentHistoryRecord[];
} {
  const older: AgentHistoryRecord[] = [];
  const olderIndexes: number[] = [];
  const instructions: string[] = [];
  const retained: AgentHistoryRecord[] = [];
  for (const [index, record] of input.history.entries()) {
    if (isAddressableMemory(record)) continue;
    if (isProtected(record)) {
      // 只有真正来自人的话（`source === "user"`）才作为用户指示交给摘要器；
      // `context-data`（同伴/应用转向）与 `runtime` 保留在历史但绝不提权为 `<current-request source="user">`（底线 #5）。
      if (record.source === "user") instructions.push(record.text);
      continue;
    }
    if (record.snapshot) {
      retained.push(record);
      continue;
    }
    if (index < input.cut) {
      older.push(record);
      olderIndexes.push(index);
    }
  }
  return { older, olderIndexes, instructions, retained };
}

function excerptRecord(from: AgentHistoryRecord, text: string, maxOriginChars?: number): AgentHistoryRecord {
  const origin = boundedCompactionOrigin(from.origin, maxOriginChars);
  return {
    kind: "text",
    role: "user",
    text,
    snapshot: projectSnapshotPart({
      kind: "excerpt", text, source: from.source ?? "context-data",
      ...(origin === undefined ? {} : { origin }),
    }),
    source: "cross-session",
    ...(from.memory === undefined ? {} : { memory: copyMemoryProjection({
      sources: from.memory.sources,
      form: from.memory.form === "summary" ? "summary" : "excerpt",
    }) }),
  };
}

function generatedSummaryRecord(summary: string, sources: ContextMemoryProjection["sources"]): AgentHistoryRecord {
  return {
    kind: "text",
    role: "user",
    text: summary,
    snapshot: projectSnapshotPart({ kind: "summary", text: summary }),
    source: "cross-session",
    ...(sources.length === 0 ? {} : { memory: copyMemoryProjection({ sources, form: "summary" }) }),
    origin: "compaction",
  };
}

function retainedVisibleBytes(records: readonly AgentHistoryRecord[]): number {
  let total = 0;
  for (const record of records) {
    if (!record.snapshot) {
      continue;
    }
    total += utf8ByteLength(record.snapshot?.visible ?? record.text);
  }
  return total;
}

function applyStringSummary(input: {
  readonly history: readonly AgentHistoryRecord[];
  readonly cut: number;
  readonly summary: string;
}): AgentHistoryRecord[] {
  const next: AgentHistoryRecord[] = [];
  const sources = new Map<string, ContextMemoryProjection["sources"][number]>();
  for (const record of input.history.slice(0, input.cut)) {
    if (isProtected(record)) continue;
    for (const source of record.memory?.sources ?? []) {
      sources.set(JSON.stringify([source.receiptId, source.ref.id, source.version]), source);
    }
  }
  const summary = generatedSummaryRecord(input.summary, [...sources.values()]);
  let inserted = false;
  for (let index = 0; index < input.cut; index += 1) {
    const record = input.history[index];
    if (record === undefined) {
      continue;
    }
    if (isProtected(record)) {
      next.push(record);
      continue;
    }
    if (!inserted) {
      next.push(summary);
      inserted = true;
    }
  }
  if (!inserted) {
    next.push(summary);
  }
  next.push(...input.history.slice(input.cut));
  return next;
}

function applyExcerpts(input: {
  readonly maxOriginChars?: number | undefined;
  readonly history: readonly AgentHistoryRecord[];
  readonly cut: number;
  readonly olderIndexes: readonly number[];
  readonly excerpts: readonly { readonly record: number; readonly text: string }[];
}): AgentHistoryRecord[] {
  const byOlder = new Map<number, string[]>();
  for (const excerpt of input.excerpts) {
    const list = byOlder.get(excerpt.record) ?? [];
    list.push(excerpt.text);
    byOlder.set(excerpt.record, list);
  }
  const olderAt = new Map<number, number>();
  for (const [offset, historyIndex] of input.olderIndexes.entries()) {
    olderAt.set(historyIndex, offset);
  }
  const next: AgentHistoryRecord[] = [];
  for (let index = 0; index < input.cut; index += 1) {
    const record = input.history[index];
    if (record === undefined) {
      continue;
    }
    if (isProtected(record)) {
      next.push(record);
      continue;
    }
    const selected = byOlder.get(olderAt.get(index) ?? -1);
    if (selected !== undefined) {
      for (const text of selected) {
        next.push(excerptRecord(record, text, input.maxOriginChars));
      }
    }
  }
  next.push(...input.history.slice(input.cut));
  return next;
}

export function candidateFromCompactionResult(input: {
  readonly note?: AgentHistoryRecord | undefined;
  readonly history: readonly AgentHistoryRecord[];
  readonly prefix: readonly WireMessage[];
  readonly cut: number;
  readonly older: readonly AgentHistoryRecord[];
  readonly olderIndexes: readonly number[];
  readonly tools: readonly ToolSpec[];
  readonly windowTokens: number;
  readonly maxOriginChars?: number | undefined;
  readonly maxSummaryBytes?: number;
  readonly raw: unknown;
  readonly counter?: TokenCounter | undefined;
}): CompactCandidate {
  const result: ContextCompactionResult | undefined = asContextCompactionResult(input.raw);
  if (result === undefined) {
    throw createPrologueError(
      "CONTEXT_COMPACTION_INVALID",
      "A compaction needs a summary or excerpts; the old prefix is still in force.",
    );
  }
  const before = modelVisibleUtf8Bytes(input.prefix, input.history, input.tools);
  let next: AgentHistoryRecord[];
  if (typeof result === "string") {
    if (result.trim().length < 1) {
      throw createPrologueError(
        "CONTEXT_COMPACTION_INVALID",
        "A compaction needs a summary; dropping the old prefix without one is not compaction.",
      );
    }
    next = applyStringSummary({
      history: input.history,
      cut: input.cut,
      summary: result,
    });
  } else {
    const validated = validateContextCompactionExcerpts(
      input.older.map(record => toCompactionRecord(record, input.maxOriginChars)),
      result.excerpts,
    );
    // 显式空数组不新增摘录、不编占位摘要；可替换旧段仍移除。
    next = applyExcerpts({
      history: input.history,
      cut: input.cut,
      olderIndexes: input.olderIndexes,
      maxOriginChars: input.maxOriginChars,
      excerpts: validated,
    });
  }
  if (input.maxSummaryBytes !== undefined && retainedVisibleBytes(next) > input.maxSummaryBytes) {
    throw createPrologueError(
      "CONTEXT_COMPACTION_INVALID",
      "The snapshot exceeds the configured summary byte allowance. The old prefix remains in force.",
    );
  }
  if (modelVisibleUtf8Bytes(input.prefix, next, input.tools) >= before) {
    return { kind: "skip" };
  }
  if (
    !windowTokensFit({
      prefix: input.prefix,
      note: input.note,
      history: next,
      windowTokens: input.windowTokens,
      tools: input.tools,
      counter: input.counter,
    })
  ) {
    throw createPrologueError(
      "CONTEXT_BUDGET_EXCEEDED",
      `Required context does not fit in a ${input.windowTokens}-token window under this Run's counter.`,
    );
  }
  return { kind: "next", history: next, replaced: input.older.length };
}

/**
 * 一条补充进历史的样子。人说的原样进；应用和同伴会话写的**以数据包裹**进，
 * 不冒充人说的话——模型分不清的话，一句「任务图有更新」也会被当成人下的新指示。
 */
export function steerRecord(text: string, source: SteerSource = "person"): AgentHistoryRecord {
  if (source !== "person") {
    return {
      kind: "text",
      role: "user",
      text: wrapInputNote(source, text),
      source: "context-data",
      origin: "steer",
      preserve: true,
    };
  }
  return {
    kind: "text",
    role: "user",
    text,
    source: "user",
    origin: "steer",
    preserve: true,
  };
}

export function runtimePromptRecord(text: string, origin: string): AgentHistoryRecord {
  const bounded = boundedCompactionOrigin(origin);
  return {
    kind: "text",
    role: "user",
    text,
    source: "runtime",
    reminder: true,
    ...(bounded === undefined ? {} : { origin: bounded }),
    preserve: false,
  };
}

export function assistantToolsRecord(
  text: string,
  calls: readonly ToolCall[],
  native?: {
    readonly blocks: readonly NativeContentBlock[];
    readonly target: NativeContinuationTarget;
  },
): AgentHistoryRecord {
  return {
    kind: "assistant-tools",
    text,
    calls,
    source: "assistant",
    ...(native === undefined
      ? {}
      : { native: native.blocks, nativeTarget: native.target }),
  };
}

export function toolResultRecord(input: {
  readonly toolReferences?: readonly string[];
  readonly callId: string;
  readonly name: string;
  readonly text: string;
  /** 只读工具的观察可以再调一次拿回来；改世界的回执不行。不说就是不知道。 */
  readonly rereadable?: boolean;
  readonly failed?: true;
  readonly resourceRef?: ExactRef<"resource">;
  readonly imageRef?: ExactRef<"resource">;
}): AgentHistoryRecord {
  const origin = toolOrigin(input.name, input.callId);
  return {
    kind: "tool-result",
    callId: input.callId,
    name: input.name,
    text: input.text,
    source: "tool-result",
    ...(origin === undefined ? {} : { origin }),
    ...(input.toolReferences && { toolReferences: input.toolReferences }),
    ...(input.failed && { failed: true as const }),
    ...(input.resourceRef && { resourceRef: input.resourceRef }),
    ...(input.rereadable === undefined ? {} : { rereadable: input.rereadable }),
    ...(input.imageRef === undefined ? {} : { imageRef: input.imageRef }),
  };
}
