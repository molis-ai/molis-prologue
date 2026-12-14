import { repairArguments, type ToolCall, type LiftedRanges } from "../../model/core/index.js";

/**
 * 模型有时候不按协议出工具调用：写成一段 XML、写成一段 JSON 正文、
 * 或者 JSON 里带了 markdown 围栏。
 *
 * **先修，修不好才当失败。** 直接判失败的话，一次本来能干的活变成
 * 一条错误，而模型下一轮多半还这么写——错误没有告诉它哪里错了。
 *
 * 这里认的形状**是窄的、列得出来的**：宽的启发式会把正常回答里提到的
 * 一段 XML 当成一次调用，那比不修还糟。
 */

/**
 * 从一段正文里提升出工具调用。
 *
 * **只认已知工具名**：不认名字的一律不提升。少了这一条，一篇讲 XML 的
 * 回答会被当成一串工具调用。
 *
 * 两种形状：
 * - `<read><path>a.ts</path></read>` —— 标签就是工具名。
 * - 一段 JSON 对象带 `tool`/`name` 和 `arguments`/`parameters`。
 */
export function liftToolCalls(
  text: string,
  knownTools: readonly string[],
  newId: () => string,
): readonly ToolCall[] {
  return readLiftedCalls(text, knownTools, newId).calls;
}

export function readLiftedCalls(text: string, knownTools: readonly string[], newId: () => string): {
  readonly calls: readonly ToolCall[];
  readonly lifted: LiftedRanges;
} {
  const ranges: { start: number; end: number }[] = [];
  const result = () => ({ calls: Object.freeze(lifted), lifted: { sourceChars: text.length, ranges } });
  const uniqueTools = [...new Set(knownTools)];
  const lifted: ToolCall[] = [];
  // 按文档出现顺序从左到右扫描 XML 工具标签，不按 `knownTools` 列表重排，也不从外层标签正文内部误提嵌套标签。
  let pos = 0;
  while (pos < text.length) {
    let best: { readonly start: number; readonly end: number; readonly name: string; readonly body: string } | undefined;
    for (const name of uniqueTools) {
      // 标签名按字面比，不拼进正则——一个带元字符的工具名会把这里变成一条别的表达式。
      const open = `<${name}>`;
      const close = `</${name}>`;
      const at = text.indexOf(open, pos);
      if (at < 0 || (best !== undefined && at >= best.start)) {
        continue;
      }
      const end = text.indexOf(close, at + open.length);
      if (end < 0) {
        continue;
      }
      best = {
        start: at,
        end: end + close.length,
        name,
        body: text.slice(at + open.length, end),
      };
    }
    if (best === undefined) {
      break;
    }
    lifted.push({
      id: newId(),
      name: best.name,
      input: fieldsOf(best.body),
    });
    ranges.push({ start: best.start, end: best.end });
    pos = best.end;
  }
  if (lifted.length > 0) {
    return result();
  }

  for (const block of jsonBlocks(text)) {
    const parsed = repairArguments(text.slice(block.start, block.end));
    if (parsed === undefined) {
      continue;
    }
    const name = typeof parsed["tool"] === "string" ? parsed["tool"] : parsed["name"];
    if (typeof name !== "string" || !uniqueTools.includes(name)) {
      continue;
    }
    // 必须显式带有 arguments / parameters / input 之一，避免把正文里的普通 JSON 对象（如 `{"name":"read"}`）误当成工具调用执行。
    const hasArgs =
      Object.prototype.hasOwnProperty.call(parsed, "arguments") ||
      Object.prototype.hasOwnProperty.call(parsed, "parameters") ||
      Object.prototype.hasOwnProperty.call(parsed, "input");
    if (!hasArgs) {
      continue;
    }
    const rawArgs = parsed["arguments"] ?? parsed["parameters"] ?? parsed["input"];
    const args =
      typeof rawArgs === "object" && rawArgs !== null && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
        : typeof rawArgs === "string"
          ? repairArguments(rawArgs)
          : undefined;
    if (args === undefined) {
      continue;
    }
    ranges.push(block);
    lifted.push({
      id: newId(),
      name,
      input: args,
    });
  }
  return result();
}

/** `<path>a.ts</path>` 这一层。只取一层，不递归。 */
function fieldsOf(body: string): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  const pattern = /<([A-Za-z_][A-Za-z0-9_-]*)>([\s\S]*?)<\/\1>/g;
  for (const match of body.matchAll(pattern)) {
    const key = match[1];
    if (key !== undefined) {
      fields[key] = (match[2] ?? "").trim();
    }
  }
  return fields;
}

/**
 * 正文里那些看着像 JSON 对象的段。
 *
 * 按**括号配平**切，不用正则——嵌套对象用正则切不出来，而工具参数
 * 里嵌一层对象是常事。字符串里的括号不算，转义也认。
 */
function jsonBlocks(text: string): readonly { start: number; end: number }[] {
  const blocks: { start: number; end: number }[] = [];
  let depth = 0;
  let from = -1;
  let inString = false;
  let escaped = false;
  for (let at = 0; at < text.length; at += 1) {
    const ch = text[at];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      if (depth === 0) {
        from = at;
      }
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0 && from >= 0) {
        blocks.push({ start: from, end: at + 1 });
        from = -1;
      }
      if (depth < 0) {
        // 多出来的右括号：从这里重新开始，不让计数变成负数一路带偏。
        depth = 0;
      }
    }
  }
  return Object.freeze(blocks);
}
