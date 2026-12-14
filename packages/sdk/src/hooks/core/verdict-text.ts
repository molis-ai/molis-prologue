import type { HookVerdict } from "./bus.js";

/**
 * 把外面回来的一段文本读成一个裁决。
 *
 * 三种执行器（命令、HTTP、Prompt）**共用这一份解析**：一条钩子换个
 * 跑法不该换一套说话方式，否则同一个策略搬一次家就得重写。
 *
 * 读不懂**不是放行**。一段读不懂的回复和一次超时是同一类事——我们
 * 不知道那边想说什么，而「不知道」这一侧只能是失败。
 */

const KINDS = ["allow", "ask", "deny", "rewrite", "later"] as const;

/** Optional application bound. The receiving Host owns transport capacity. */
export const MAX_VERDICT_CHARS = Infinity;

/**
 * 整段裹在一对 Markdown 代码围栏里（```json … ``` 或 ``` … ```）就剥掉围栏。
 *
 * 模型回 JSON 时很常这么包一层。只认「整段就是一个围栏块」：围栏外面还有别的话，照旧读不懂。
 */
function unfence(text: string): string {
  const fenced = /^```[A-Za-z0-9_-]*[ \t]*\r?\n([\s\S]*?)\r?\n?```$/.exec(text);
  return fenced === null ? text : (fenced[1] ?? "").trim();
}

export function readVerdict(text: string, maxChars = MAX_VERDICT_CHARS): HookVerdict | undefined {
  if (!(text.length <= maxChars)) return undefined;
  const whole = text.trim();
  const trimmed = unfence(whole);
  if (trimmed.length === 0) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return undefined;
  }
  const record = parsed as Record<string, unknown>;
  const kind = record["kind"];
  if (typeof kind !== "string" || !KINDS.includes(kind as (typeof KINDS)[number])) {
    return undefined;
  }
  const why = typeof record["why"] === "string" ? record["why"] : undefined;
  switch (kind) {
    case "deny":
      /*
       * **`deny` 必须带理由。**
       *
       * 一次没有理由的挡住，在界面上只能显示成「被拦了」，人无从判断
       * 是该改做法还是该改这条钩子。
       */
      return why === undefined ? undefined : { kind: "deny", why };
    case "rewrite": {
      if (!("input" in record)) {
        // 说要改却没给改成什么，等于什么都没说。
        return undefined;
      }
      const stillAsk = record["stillAsk"] === true;
      return {
        kind: "rewrite",
        input: record["input"],
        ...(stillAsk ? { stillAsk: true } : {}),
        ...(why === undefined ? {} : { why }),
      };
    }
    default:
      return { kind: kind as "allow" | "ask" | "later", ...(why === undefined ? {} : { why }) };
  }
}
