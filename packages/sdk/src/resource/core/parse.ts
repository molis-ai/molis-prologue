import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 把授权根里的 PDF / PPTX 一类文档抽成**有界文本**，经资源引用进模型。
 *
 * **整份二进制不写进事件。** 一份四十页的 PDF base64 之后是几兆字符，
 * 塞进提示就把这一轮的上下文吃光了，而其中有用的往往是某一页的几行。
 *
 * ## 解析器是插件
 *
 * 这一册**不自动装任何解析器**：PDF 和 PPTX 都要一个不小的第三方库，而
 * 「这台构建认不认 PDF」应该由装配的人决定，不由 SDK 替他决定。可选的
 * 基础文本解析器在 `plugin/basic-text-parser.ts`，App 显式装才有。
 *
 * 没装就**明确不可用，解析次数为零**——不是返回空文本。一份「解析出
 * 来是空的」和一份「根本没解析」在调用方看来是同一句话，而它们该做的
 * 事完全不同。
 */
export interface DocumentParser {
  /** 认哪几种媒体类型。`application/pdf` 这种写法。 */
  readonly mediaTypes: readonly string[];
  /**
   * 解析一份文档。
   *
   * **失败就抛，不返回空文本**：加密的、损坏的、扫描件（没有文本层）
   * 都是失败——把它们当成「这份是空的」，模型会一本正经地说这份文档
   * 什么也没写。
   */
  parse(input: {
    readonly bytes: Uint8Array;
    readonly mediaType: string;
    /** 文本上限。解析器自己截也行，不截由这一层截。 */
    readonly maxChars: number;
  }): Promise<{ readonly text: string; readonly pages?: number }>;
}

export interface ParseLimits {
  /** 抽出来的文本最多多少字。超了截断并标明。 */
  readonly maxChars: number;
  /**
   * 进解析器的字节最多多少。**超了整份失败，不给半份**——半份 PDF
   * 解出来的文字看起来是好的。
   *
   * 这一条和 `maxChars` 管的不是一回事：抽出来的文本再小，解析的
   * 时候原件、文本、解析器自己的中间结构是**同时**在内存里的。
   *
   * 走授权根那条路时这是唯一的上限——文件多大都有可能。走资源引用
   * 那条路时，资源库自己单份的上限一般更紧，这一条只有在被调小到
   * 它以下时才轮得到它说话。
   */
  readonly maxBytes: number;
}

export const DEFAULT_PARSE_LIMITS: ParseLimits = Object.freeze({
  maxChars: 40_000,
  maxBytes: 8 * 1024 * 1024,
});

/** At each public boundary, an unusable budget inherits the last valid layer. */
export function resolveParseLimits(input?: Partial<ParseLimits>, fallback = DEFAULT_PARSE_LIMITS): ParseLimits {
  const { maxChars, maxBytes } = input ?? {};
  return Object.freeze({
    maxChars: maxChars !== undefined && Number.isFinite(maxChars) ? Math.max(1, Math.floor(maxChars)) : fallback.maxChars,
    maxBytes: maxBytes !== undefined && Number.isFinite(maxBytes) ? Math.max(0, Math.floor(maxBytes)) : fallback.maxBytes,
  });
}

export interface ParsedDocument {
  /** 抽出来的文本，已经截过。 */
  readonly text: string;
  /** 超了上限被截过。**说出来**，不是悄悄截断。 */
  readonly truncated: boolean;
  /** 原件有几页。解析器说不出就是 `undefined`，**不猜一个**。 */
  readonly pages: number | undefined;
}

/**
 * 挑一个认得这种类型的解析器。
 *
 * **挑不到就明确不可用**，而且是在读字节**之前**——读完再说不认识，
 * 白读了一份可能几十兆的文件。
 */
export function pickParser(
  parsers: readonly DocumentParser[],
  mediaType: string,
): DocumentParser {
  const held = parsers.find((one) => one.mediaTypes.includes(mediaType));
  if (held === undefined) {
    throw createPrologueError(
      "RESOURCE_PARSER_UNAVAILABLE",
      `Nothing on this build parses ${mediaType}; nothing was parsed. ` +
        "Assemble a parser for it, or read the file some other way.",
    );
  }
  return held;
}

/**
 * 跑一次解析并把结果**截到上限**。
 *
 * 解析器自己可能已经截过；这里再截一次，因为上限是这一层的承诺，
 * 而解析器是外面来的——一个不守上限的解析器不该能把上下文撑爆。
 */
export async function parseDocument(input: {
  readonly parser: DocumentParser;
  readonly bytes: Uint8Array;
  readonly mediaType: string;
  readonly limits?: ParseLimits;
}): Promise<ParsedDocument> {
  const limits = resolveParseLimits(input.limits);
  if (input.bytes.byteLength > limits.maxBytes) {
    throw createPrologueError(
      "RESOURCE_LIMIT_EXCEEDED",
      `This document is larger than the ${limits.maxBytes}-byte parse limit; nothing was parsed.`,
    );
  }
  const held = await input.parser.parse({
    bytes: input.bytes,
    mediaType: input.mediaType,
    maxChars: limits.maxChars,
  });
  if (typeof held?.text !== "string" || held.text.length === 0) {
    // 解析器没给文本。**这是失败，不是「这份是空的」。**
    throw createPrologueError(
      "RESOURCE_PARSE_FAILED",
      `The ${input.mediaType} parser returned no text; nothing was published.`,
    );
  }
  const overLimit = held.text.length > limits.maxChars;
  // 切点落在代理对中间就往回退一个码元：半个 emoji 会变成一个坏字符。
  const cut =
    overLimit && isHighSurrogate(held.text.charCodeAt(limits.maxChars - 1))
      ? limits.maxChars - 1
      : limits.maxChars;
  return Object.freeze({
    text: overLimit
      ? `${held.text.slice(0, cut)}\n…[truncated: this document was cut at ${cut} characters]`
      : held.text,
    truncated: overLimit,
    pages: typeof held.pages === "number" ? held.pages : undefined,
  });
}

export function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}
