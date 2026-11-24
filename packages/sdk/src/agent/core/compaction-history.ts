import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import {
  createConservativeCounter,
  contextMemoryReference,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  MAX_COMPACTION_SUMMARY_BYTES,
  asContextCompactionResult,
  boundedCompactionOrigin,
  utf8ByteLength,
  validateContextCompactionExcerpts,
  wrapGeneratedSummary,
  wrapInputNote,
  wrapRetainedExcerpt,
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

/**
 * 压缩之后留几条最近的原文。
 *
 * 太少的话正在做的那件事会被收进摘要，模型下一轮不知道自己刚才在干
 * 什么；太多的话压了等于没压。实际切点还要避开工具批次中间：同一次
 * `assistant-tools` 和它的全部 `tool-result` 必须一起留或一起进旧段。
 */
const KEEP_RECENT_MESSAGES = 6;

/**
 * 循环自己的历史。元数据只活在这里，送上线时剥掉——**不改 WireMessage**。
 *
 * `preserve` 只给本 Run 的原始用户输入和已生效 steer。`retained` 是已经
 * 提交的原文摘录：之后压缩不可再改写，也不能借返回 string 删掉。
 */
export type NativeContinuationTarget = {
  readonly protocol: ModelProtocol;
  readonly endpoint: string;
  readonly model: string;
};

export type AgentHistoryRecord = WireMessage & {
  readonly source?: ContextCompactionSource;
  readonly memory?: ContextMemoryProjection;
  readonly origin?: string;
  readonly preserve?: boolean;
  readonly retained?: boolean;
  /** Permanent anchor for `start.attachments` on this run's original user task record. */
  readonly attachHere?: true;
  /** 工具观察：`false` 表示它是改世界那一笔的回执（或结果未知），微压缩不收。见 `MicroCompactible.rereadable`。 */
  readonly rereadable?: boolean;
  /**
   * 产出这组原生块的目标。换协议/地址/模型时不能把旧思考当新目标原生内容。
   */
  readonly nativeTarget?: NativeContinuationTarget;
  /** 这一步的窗口图。送上线时换成当次占位串，不把字节留在历史里。 */
  readonly imageRef?: ExactRef<"resource">;
};

export type AgentOpeningMessage = {
  readonly role: "system" | "user" | "assistant";
  readonly text: string;
  readonly source?: ContextCompactionSource;
  readonly memory?: ContextMemoryProjection;
  readonly origin?: string;
  readonly preserve?: boolean;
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
  return record.preserve === true || record.retained === true || isAddressableMemory(record);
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
  opening: readonly AgentOpeningMessage[],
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
      ...(attachHere ? { attachHere: true as const } : {}),
      ...(message.memory === undefined ? {} : { memory: copyMemoryProjection(message.memory) }),
    };
  });
}

function toWireMessage(
  record: AgentHistoryRecord,
  target?: NativeContinuationTarget,
  images?: ReadonlyMap<string, string>,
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
      return { kind: "tool-result", callId: record.callId, name: record.name, text: record.text };
    }
    const placeholder = images?.get(record.callId);
    if (placeholder === undefined) {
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
      image: { placeholder, mediaType: "image/png" },
    };
  }
  if (record.retained === true) {
    return {
      kind: "text",
      role: record.role,
      text: wrapRetainedExcerpt({
        text: record.text,
        ...(record.source === undefined ? {} : { source: record.source }),
        ...(record.origin === undefined ? {} : { origin: record.origin }),
      }),
      ...(record.attachHere === true ? { attachHere: true as const } : {}),
    };
  }
  return {
    kind: "text",
    role: record.role,
    text: record.text,
    ...(record.attachHere === true ? { attachHere: true as const } : {}),
  };
}

export function historyToWire(
  history: readonly AgentHistoryRecord[],
  target?: NativeContinuationTarget,
  images?: ReadonlyMap<string, string>,
): readonly WireMessage[] {
  return history.map((record) => toWireMessage(record, target, images));
}

/** Snapshot the actual wire messages and their provenance together, after all text wrappers. */
export function historyToRequest(
  prefix: readonly WireMessage[],
  history: readonly AgentHistoryRecord[],
  target?: NativeContinuationTarget,
  images?: ReadonlyMap<string, string>,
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

function sameNativeTarget(left: NativeContinuationTarget, right: NativeContinuationTarget): boolean {
  return left.protocol === right.protocol && left.endpoint === right.endpoint && left.model === right.model;
}

export function toCompactionRecord(record: AgentHistoryRecord): ContextCompactionRecord {
  const origin = boundedCompactionOrigin(record.origin);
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
  if (message.native !== undefined && message.native.length > 0) {
    return nativeBlocksVisible(message.native);
  }
  const calls = message.calls.map((call) =>
    JSON.stringify({ id: call.id, name: call.name, arguments: call.input }),
  );
  return [message.text, ...calls].join("\n");
}

function nativeBlocksVisible(blocks: readonly NativeContentBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case "thinking":
        parts.push(block.thinking, block.signature);
        break;
      case "redacted_thinking":
        parts.push(block.data);
        break;
      case "text":
        parts.push(block.text);
        break;
      case "tool_use":
        parts.push(JSON.stringify({ id: block.id, name: block.name, arguments: block.input }));
        break;
    }
  }
  return parts.join("\n");
}

function historyRecordVisible(record: AgentHistoryRecord): string {
  if (record.kind === "assistant-tools") {
    if (record.native !== undefined && record.native.length > 0) {
      return nativeBlocksVisible(record.native);
    }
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
  if (record.retained === true) {
    return wrapRetainedExcerpt({
      text: record.text,
      ...(record.source === undefined ? {} : { source: record.source }),
      ...(record.origin === undefined ? {} : { origin: record.origin }),
    });
  }
  return record.text;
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

function modelVisibleUtf8Bytes(
  prefix: readonly WireMessage[],
  history: readonly AgentHistoryRecord[],
  tools: readonly ToolSpec[] = [],
): number {
  return utf8ByteLength(modelVisibleText(prefix, history, tools));
}

function windowTokensFit(input: {
  readonly prefix: readonly WireMessage[];
  readonly history: readonly AgentHistoryRecord[];
  readonly windowTokens: number;
  readonly tools?: readonly ToolSpec[];
  readonly counter?: TokenCounter | undefined;
}): boolean {
  const tokens = (input.counter ?? createConservativeCounter()).count(
    modelVisibleText(input.prefix, input.history, input.tools ?? []),
  ).tokens;
  return tokens <= input.windowTokens;
}

export function resolvedWindowTokens(value: number | undefined): number {
  return value ?? DEFAULT_CONTEXT_WINDOW_TOKENS;
}

export function assertWindowFits(input: {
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

/**
 * 压缩时尾巴从哪条开始留。
 *
 * 至少留最近 `KEEP_RECENT_MESSAGES` 条。切点落在 `tool-result` 上时，
 * 回退到这一批 `assistant-tools`，避免请求里出现没有对应调用的结果。
 * 为了对齐批次把尾巴拉长之后，旧段必须还够被一份摘要真正缩短（至少
 * 两条）；否则这次不压，沿调用方既有的预算/溢出语义处理。
 *
 * `compactOnce` 只在模型边界、工具批次已经收尾时运行，所以这里不处理
 * 半截批次。
 */
export function compactTailCut(history: readonly AgentHistoryRecord[]): number | undefined {
  if (history.length <= KEEP_RECENT_MESSAGES + 1) {
    return undefined;
  }
  let cut = history.length - KEEP_RECENT_MESSAGES;
  while (cut > 0 && history[cut]?.kind === "tool-result") {
    cut -= 1;
  }
  if (cut <= 1) {
    return undefined;
  }
  return cut;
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
    if (record.preserve === true) {
      // 运行时的编号说明（`inputIdRecord`）要压缩后仍在，但它不是人交代的话：不当作「必须记住的指示」交给摘要器。
      if (record.source !== "runtime") instructions.push(record.text);
      continue;
    }
    if (record.retained === true) {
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

function wireRoleForExcerpt(record: AgentHistoryRecord): "system" | "user" | "assistant" {
  if (record.kind === "text") {
    return record.role;
  }
  if (record.kind === "assistant-tools") {
    return "assistant";
  }
  return "user";
}

function excerptRecord(from: AgentHistoryRecord, text: string): AgentHistoryRecord {
  const origin = boundedCompactionOrigin(from.origin);
  return {
    kind: "text",
    role: wireRoleForExcerpt(from),
    text,
    ...(from.source === undefined ? {} : { source: from.source }),
    ...(origin === undefined ? {} : { origin }),
    retained: true,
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
    text: wrapGeneratedSummary(summary),
    source: "generated-summary",
    ...(sources.length === 0 ? {} : { memory: copyMemoryProjection({ sources, form: "summary" }) }),
    origin: "compaction",
  };
}

function retainedVisibleBytes(records: readonly AgentHistoryRecord[]): number {
  let total = 0;
  for (const record of records) {
    if (record.retained !== true) {
      continue;
    }
    total += utf8ByteLength(
      wrapRetainedExcerpt({
        text: record.text,
        ...(record.source === undefined ? {} : { source: record.source }),
        ...(record.origin === undefined ? {} : { origin: record.origin }),
      }),
    );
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
        next.push(excerptRecord(record, text));
      }
    }
  }
  next.push(...input.history.slice(input.cut));
  return next;
}

export function candidateFromCompactionResult(input: {
  readonly history: readonly AgentHistoryRecord[];
  readonly prefix: readonly WireMessage[];
  readonly cut: number;
  readonly older: readonly AgentHistoryRecord[];
  readonly olderIndexes: readonly number[];
  readonly tools: readonly ToolSpec[];
  readonly windowTokens: number;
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
    const wrapped = wrapGeneratedSummary(result);
    if (utf8ByteLength(wrapped) > MAX_COMPACTION_SUMMARY_BYTES) {
      throw createPrologueError(
        "CONTEXT_COMPACTION_INVALID",
        "A compaction summary must fit in 64 KiB UTF-8; the old prefix is still in force.",
      );
    }
    next = applyStringSummary({
      history: input.history,
      cut: input.cut,
      summary: result,
    });
  } else {
    const validated = validateContextCompactionExcerpts(
      input.older.map(toCompactionRecord),
      result.excerpts,
    );
    // 显式空数组不新增摘录、不编占位摘要；可替换旧段仍移除。
    next = applyExcerpts({
      history: input.history,
      cut: input.cut,
      olderIndexes: input.olderIndexes,
      excerpts: validated,
    });
    const newRetained = next.filter((record) => record.retained === true);
    if (retainedVisibleBytes(newRetained) > MAX_COMPACTION_SUMMARY_BYTES) {
      throw createPrologueError(
        "CONTEXT_COMPACTION_INVALID",
        "A compaction summary must fit in 64 KiB UTF-8; the old prefix is still in force.",
      );
    }
  }
  if (modelVisibleUtf8Bytes(input.prefix, next, input.tools) >= before) {
    return { kind: "skip" };
  }
  if (
    !windowTokensFit({
      prefix: input.prefix,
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

/** 编号说明的正文。开场带进来的排队输入（装配根）和边界取走的补充（循环）用同一句。 */
export function inputIdText(steerId: string): string {
  return `[input id] The input just above has the id ${steerId}. Use it to refer to that input in acknowledge-inputs.`;
}

/**
 * 一条输入放进上下文之后紧跟的编号说明：**只有编号，不带输入正文**。模型凭它在
 * `acknowledge-inputs` 里点名「我说的是哪一条」。保留到压缩之后——否则压缩一过模型就认不出编号了。
 * 人的原文一个字不改（它在这条说明前面）。
 */
export function inputIdRecord(steerId: string): AgentHistoryRecord {
  return {
    kind: "text",
    role: "user",
    text: inputIdText(steerId),
    source: "runtime",
    origin: "runtime:input-id",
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
  readonly callId: string;
  readonly name: string;
  readonly text: string;
  /** 只读工具的观察可以再调一次拿回来；改世界的回执不行。不说就是不知道。 */
  readonly rereadable?: boolean;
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
    ...(input.rereadable === undefined ? {} : { rereadable: input.rereadable }),
    ...(input.imageRef === undefined ? {} : { imageRef: input.imageRef }),
  };
}
