/**
 * **头 + 尾截断**：一段放不下的正文留开头一截和结尾一截，中间换成一行省略说明。
 *
 * 只留开头的话，构建日志、测试输出最要紧的那几行（末尾的报错、汇总）正好被切掉；按字节硬切又会把一个多字节字
 * 劈成两半变成乱码。所以两头各留一截，切口落在字的边界上（UTF-8 计字节时不劈开一个字，按字计时不劈开一对代理项）。
 *
 * 额度怎么分（`maxLines` 行、`maxUnits` 个单位）：
 * - 行：开头 `ceil(maxLines / 2)` 行，结尾 `floor(maxLines / 2)` 行（行数没超就不按行切）。
 * - 单位：开头最多 `ceil(maxUnits / 2)`、结尾最多 `floor(maxUnits / 2)`；一头用不完的额度让给另一头（按字的边界取整之后
 *   剩下的也再让一次）。
 *
 * 省略那一行：`…(N lines, M bytes omitted)…`（按字计时是 `characters`；单数用 `line` / `byte` / `character`）。
 * `M` 是两头之间没露出来的那一段的大小；`N` 是一个字都没露出来的行数（开头、结尾露出一部分的那一行不算省略）。
 */

export interface HeadTailLimits {
  readonly maxLines: number;
  readonly maxUnits: number;
  /** `bytes` 按 UTF-8 字节计，`chars` 按 JS 字符串长度计。 */
  readonly unit: "bytes" | "chars";
}

export interface HeadTailClip {
  readonly head: string;
  readonly tail: string;
  /** 两头之间那一行省略说明。 */
  readonly omission: string;
}

/** 放得下回 `undefined`；放不下回两头和中间那一行。调用方自己拼。 */
export function clipHeadTail(text: string, limits: HeadTailLimits): HeadTailClip | undefined {
  const size = limits.unit === "bytes" ? utf8Size : utf16Size;
  const total = size(text, 0, text.length);
  const lineCount = countNewlines(text, 0, text.length) + 1;
  const maxLines = Math.max(0, Math.floor(limits.maxLines));
  const maxUnits = Math.max(0, Math.floor(limits.maxUnits));
  if (lineCount <= maxLines && total <= maxUnits) return undefined;

  let headEnd = text.length;
  let tailStart = 0;
  if (lineCount > maxLines) {
    const headLines = Math.ceil(maxLines / 2);
    const tailLines = maxLines - headLines;
    headEnd = headLines === 0 ? 0 : nthNewline(text, headLines);
    tailStart = tailLines === 0 ? text.length : nthNewline(text, lineCount - tailLines) + 1;
  }
  const headSize = size(text, 0, headEnd);
  const tailSize = size(text, tailStart, text.length);
  let headBudget = headSize;
  let tailBudget = tailSize;
  if (headSize + tailSize > maxUnits) {
    const halfHead = Math.ceil(maxUnits / 2);
    const halfTail = maxUnits - halfHead;
    if (headSize <= halfHead) tailBudget = maxUnits - headSize;
    else if (tailSize <= halfTail) headBudget = maxUnits - tailSize;
    else {
      headBudget = halfHead;
      tailBudget = halfTail;
    }
  }
  const forward = limits.unit === "bytes" ? utf8Forward : utf16Forward;
  const backward = limits.unit === "bytes" ? utf8Backward : utf16Backward;
  const headLimit = headEnd;
  const tailLimit = tailStart;
  headEnd = forward(text, headLimit, headBudget);
  // 按字的边界取整后一头没用完的额度，再让给另一头一次（例如一半的额度放不下一个四字节的字）。
  if (headSize + tailSize > maxUnits) {
    tailBudget = Math.min(tailSize, Math.max(tailBudget, maxUnits - size(text, 0, headEnd)));
  }
  tailStart = backward(text, tailLimit, tailBudget);
  if (headSize + tailSize > maxUnits) {
    const more = Math.min(headSize, maxUnits - size(text, tailStart, text.length));
    if (more > headBudget) headEnd = forward(text, headLimit, more);
  }

  const head = text.slice(0, headEnd);
  const tail = text.slice(tailStart);
  const omittedUnits = total - size(text, 0, headEnd) - size(text, tailStart, text.length);
  const shownHead = head === "" ? 0 : countNewlines(head, 0, head.length) + (head.endsWith("\n") ? 0 : 1);
  const shownTail = tail === "" ? 0 : countNewlines(tail, 0, tail.length) + (tail.startsWith("\n") ? 0 : 1);
  const omittedLines = Math.max(0, lineCount - shownHead - shownTail);
  const unitName = limits.unit === "bytes" ? "byte" : "character";
  return {
    head,
    tail,
    omission: `…(${plural(omittedLines, "line")}, ${plural(omittedUnits, unitName)} omitted)…`,
  };
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function countNewlines(text: string, from: number, to: number): number {
  let count = 0;
  for (let at = text.indexOf("\n", from); at !== -1 && at < to; at = text.indexOf("\n", at + 1)) count += 1;
  return count;
}

/** 第 `n` 个换行符（从 1 数）的位置。调用方保证它在。 */
function nthNewline(text: string, n: number): number {
  let at = -1;
  for (let seen = 0; seen < n; seen += 1) at = text.indexOf("\n", at + 1);
  return at;
}

const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

/** `at` 处这个字（码位）占几个 JS 字符：一对代理项是 2，其余 1。 */
function width(text: string, at: number): number {
  return isHigh(text.charCodeAt(at)) && isLow(text.charCodeAt(at + 1)) ? 2 : 1;
}

/** `at` 处这个字的 UTF-8 字节数；落单的代理项按 U+FFFD（3 字节）算，和 `TextEncoder` 一致。 */
function utf8Width(text: string, at: number): number {
  const code = text.charCodeAt(at);
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  return width(text, at) === 2 ? 4 : 3;
}

function utf8Size(text: string, from: number, to: number): number {
  let bytes = 0;
  for (let at = from; at < to; at += width(text, at)) bytes += utf8Width(text, at);
  return bytes;
}

function utf16Size(_text: string, from: number, to: number): number {
  return to - from;
}

/** 从开头往后走，不超过 `limit` 也不超过 `budget` 字节，停在字的边界上。 */
function utf8Forward(text: string, limit: number, budget: number): number {
  let at = 0;
  let used = 0;
  while (at < limit) {
    const next = utf8Width(text, at);
    if (used + next > budget) break;
    used += next;
    at += width(text, at);
  }
  return at;
}

/** 从结尾往前走，不早于 `limit` 也不超过 `budget` 字节，停在字的边界上。 */
function utf8Backward(text: string, limit: number, budget: number): number {
  let at = text.length;
  let used = 0;
  while (at > limit) {
    const start = at >= 2 && isLow(text.charCodeAt(at - 1)) && isHigh(text.charCodeAt(at - 2)) ? at - 2 : at - 1;
    const next = utf8Width(text, start);
    if (used + next > budget) break;
    used += next;
    at = start;
  }
  return at;
}

function utf16Forward(text: string, limit: number, budget: number): number {
  let at = Math.min(limit, budget);
  // 不劈开一对代理项：切口落在高位之后、低位之前时往回退一格。
  if (at > 0 && at < text.length && isHigh(text.charCodeAt(at - 1)) && isLow(text.charCodeAt(at))) at -= 1;
  return at;
}

function utf16Backward(text: string, limit: number, budget: number): number {
  let at = Math.max(limit, text.length - budget);
  if (at > 0 && at < text.length && isHigh(text.charCodeAt(at - 1)) && isLow(text.charCodeAt(at))) at += 1;
  return at;
}
