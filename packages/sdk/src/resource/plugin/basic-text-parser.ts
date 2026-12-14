import { createPrologueError } from "../../kernel/core/index.js";
import { resolveParseLimits, isHighSurrogate } from "../core/parse.js";
import type { DocumentParser } from "../core/index.js";

/**
 * 官方可选默认件：**纯文本 / Markdown / JSON 基础解析器**（`D-46`）。
 *
 * App 显式装进 `slots["document-parser"].impl` 才有；不装，`document-parser` 照旧 `unavailable`、解析次数为零。
 *
 * - UTF-8 解码：开头的 BOM 去掉；坏的字节序列换成替换字符（U+FFFD），不抛。
 * - 上限：只解码够用的那一段开头；超过 `maxChars` 时多交一个字，让解析那一层看得出被截过、
 *   按它的规矩截断并标 `truncated`——解析器自己截到正好 `maxChars` 的话，截断就成了悄悄的。
 * - **整份**只有空白（含空文件、只有 BOM）：按 `DocumentParser` 合同抛 `RESOURCE_PARSE_FAILED`，不交回空文本。
 *   「这份是空的」和「没解析出来」对调用方必须是两句话。只是开头那一段全是空白、后面有字的，照常交回
 *   （截断标明）——判据看整份，不看截断窗口。
 *
 * 认类型不归它：类型由 Host 读文件 / 资源库嗅字节时给出，它只接自己点了名的那几种。
 * 文件按 Host 后缀分派，未知类型中的有效 UTF-8 文本仍由 text/plain 承接。
 */
export function createBasicTextDocumentParser(): DocumentParser {
  return {
    // JSON 原样当文本读，不重排。
    mediaTypes: ["text/plain", "text/markdown", "application/json"],
    async parse({ bytes, maxChars }) {
      // 一个 UTF-16 码元最多 3 个字节；多留两个码元的余量，末尾被切开的那个字落在要交的范围之外。BOM 另算 3 字节。
      const { maxChars: limit } = resolveParseLimits({ maxChars });
      const window = (limit + 2) * 3 + 3;
      const whole = bytes.byteLength <= window;
      const text = new TextDecoder("utf-8").decode(whole ? bytes : bytes.subarray(0, window));
      // 窗口全是空白时才去看整份：少见，且字节已在内存里（受 `maxBytes` 约束）。
      if (text.trim().length < 1 && (whole || new TextDecoder("utf-8").decode(bytes).trim().length < 1)) {
        throw createPrologueError(
          "RESOURCE_PARSE_FAILED",
          "This document has no text in it (empty or whitespace only); nothing was published.",
        );
      }
      // Keep one complete overflow character so the caller can distinguish a cut from an exact fit.
      const end = isHighSurrogate(text.charCodeAt(limit)) ? limit + 2 : limit + 1;
      return { text: text.slice(0, end) };
    },
  };
}
