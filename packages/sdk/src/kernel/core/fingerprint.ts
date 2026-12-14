/**
 * 一句话的指纹：**只回答「变没变」**。
 *
 * 十来个地方要这件事——冻住的开始输入、装配回执、上下文包、技能名单、
 * 会话导出、记忆批次、策略快照。它们此前各写了一份同样的六行，还分成
 * 两派：一派在循环里 `>>> 0`，一派在 `return` 时才 `>>> 0`。两派的输出
 * 其实一模一样（`^` 和 `Math.imul` 都只看低 32 位的位模式，符号只影响
 * JS 怎么显示这个数），但**要确认这件事得把两份都读一遍**——所以合成
 * 一份，省的不是那六行，是那次确认。
 *
 * 用 FNV-1a 而不是加密哈希，因为这里要的是变更检测，不是防伪：
 * 谁都可以照着算出同一个值，我们也不拿它证明「流程正确」。真正需要
 * 内容完整性的地方（产品协议、安全边界、发布产物）另说。
 *
 * 32 位定长十六进制，永远 8 个字符——好当键、好比对、好放进事件。
 */
export function fingerprintText(text: string): string {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    hash ^= text.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * 把一个值 `JSON.stringify` 之后取指纹。
 *
 * **键按插入顺序走**，所以只适合键序由代码里的字面量固定下来的值（冻住的开始
 * 输入、一笔提案的形状）。要「同一份东西不管谁先被赋值都算出同一个指纹」，
 * 用下面的 `stableStringify`——**两者算出的值不同，不能互换**，换了会让已经
 * 落盘的指纹对不上。
 *
 * 四个模块各写过一份一模一样的这一行，合在这里。
 */
export function fingerprintJson(value: unknown): string {
  return fingerprintText(JSON.stringify(value));
}

/**
 * 先把对象拍成**跟键顺序无关**的一句话，再交给上面那个。
 *
 * `JSON.stringify` 按键的插入顺序走，所以 `{a:1,b:2}` 和 `{b:2,a:1}`
 * 会算出两个指纹——而它们是同一份东西。指纹一变，「这份提案准备过了」
 * 「这个形状没改」这类判断就全部失效，凭的却只是谁先被赋值。
 *
 * `undefined` 的键直接不写：`JSON.stringify` 本来也会丢掉它们，留着
 * 会让「有这个键但没值」和「没这个键」算出不同的指纹。
 */
export function stableStringify(value: unknown): string {
  if (value !== null && typeof value === "object" && typeof (value as { toJSON?: unknown }).toJSON === "function") {
    value = (value as { toJSON(): unknown }).toJSON();
  }
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, held]) => held !== undefined && typeof held !== "function" && typeof held !== "symbol")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${stableStringify(held)}`).join(",")}}`;
}

/** For already copied data at a JSON boundary. Shared references are fine, cycles and lossy values are not. */
export function isJsonData(value: unknown): boolean {
  const parents = new Set<object>();
  const check = (item: unknown): boolean => {
    if (item === null || typeof item === "string" || typeof item === "boolean") return true;
    if (typeof item === "number") return Number.isFinite(item);
    if (typeof item !== "object" || parents.has(item)) return false;
    if (Array.isArray(item)) {
      if (Object.keys(item).length !== item.length) return false;
    } else if (Object.prototype.toString.call(item) !== "[object Object]") return false;
    parents.add(item);
    for (const child of Array.isArray(item) ? item : Object.values(item)) {
      if (!check(child)) return false;
    }
    parents.delete(item);
    return true;
  };
  return check(value);
}

/** Bind one owner's fixed-shape JSON operation without exposing the original in a receipt. */
export async function operationDigest(input: object | string): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}
