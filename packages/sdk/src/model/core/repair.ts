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
  const attempts: string[] = [];
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {};
  }
  attempts.push(trimmed);

  // ```json … ``` 或 ``` … ```
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  if (fenced?.[1] !== undefined) {
    const inner = fenced[1].trim();
    attempts.push(inner);
    // 组合场景：围栏里同时带尾随逗号。
    attempts.push(inner.replace(/,\s*([}\]])/g, "$1"));
  }
  // 尾随逗号：`{"a":1,}`。
  attempts.push(trimmed.replace(/,\s*([}\]])/g, "$1"));

  for (const attempt of attempts) {
    const parsed = asObject(attempt);
    if (parsed !== undefined) {
      return parsed;
    }
  }
  return undefined;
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
