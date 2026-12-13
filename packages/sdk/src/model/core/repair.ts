/**
 * 模型有时候不按协议写工具参数：外面裹一层 markdown 围栏、留个尾随
 * 逗号、或者整份再被包成一个字符串。
 *
 * **先修，修不好才当失败。** 直接判失败的话，一次本来能干的活变成
 * 一条错误，而模型下一轮多半还这么写——错误没有告诉它哪里错了。
 */

/**
 * 参数字符串修一修再解析。
 *
 * 认三种：markdown 围栏包着的 JSON、尾随逗号、整份被再包了一层字符串。
 * **不猜字段**——补一个模型没写的参数，等于替它做决定。
 */
export function repairArguments(raw: string): Record<string, unknown> | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  const inner = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)?.[1] ?? trimmed;
  const valid = asObject(inner);
  if (valid || !inner.includes(",")) return valid;
  // A comma inside a literal (including a path or a patch) is user data.
  let quoted = false, start = 0, fixed = "";
  for (let i = 0; i < inner.length; i++) {
    if (quoted && inner[i] === "\\") i++;
    else if (inner[i] === '"') quoted = !quoted;
    else if (!quoted && inner[i] === ",") {
      let j = i + 1;
      while (j < inner.length && /\s/.test(inner[j]!)) j++;
      if (inner[j] === "}" || inner[j] === "]") {
        fixed += inner.slice(start, i);
        start = i + 1;
      }
    }
  }
  return start ? asObject(fixed + inner.slice(start)) : undefined;
}

function asObject(text: string): Record<string, unknown> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
  // 整份被再包了一层字符串：`"{\"path\":\"a.ts\"}"`。**只拆一层**——
  // 无限拆下去就成了一个能被喂任意深度的循环。
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      return undefined;
    }
  }
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : undefined;
}
