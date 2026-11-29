/**
 * 收响应这一段的两件小事：计时器，和对方拒绝时读多少、怎么归类。
 *
 * 拥有：连接表 / 空闲表的有界定时、拒绝正文的有界读取与闭集归类。
 * 不拥有：派出、许可、重定向与状态记账（`node-network.ts`）。
 *
 * 拒绝正文只活在这里：读至多 `PROVIDER_REJECTION_READ_BYTES` 字节，本机归类，其余 `cancel()`；
 * 交出去的错误只带状态码和闭集 `providerReason`，对方原文不进消息、事件或日志。
 */

import { createPrologueError, type PrologueError, type ProviderReason } from "../../kernel/core/index.js";
import { classifyProviderRejection, PROVIDER_REJECTION_READ_BYTES } from "../core/index.js";

/** 这几种拒绝的正文说得出「为什么」（窗口装不下、参数不认……），值得读一小截归类。 */
const REASON_READ_STATUSES: ReadonlySet<number> = new Set([400, 413, 422]);

/** JS 定时器的物理上限（约 24.8 天）。超过它 Node 会当 1ms 立刻触发。 */
const MAX_TIMER_MS = 2_147_483_647;

/** 一张可重置的表：`arm` 从现在起重新计时，`clear` 撤掉。不把进程钉住不退出。 */
export interface ResponseTimer {
  arm(): void;
  clear(): void;
}

export function responseTimer(ms: number, onFire: () => void): ResponseTimer {
  let timer: NodeJS.Timeout | undefined;
  const clear = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    arm() {
      clear();
      timer = setTimeout(onFire, Math.min(Math.max(0, ms), MAX_TIMER_MS));
      timer.unref?.();
    },
    clear,
  };
}

async function readRejectionReason(
  body: ReadableStream<Uint8Array> | null,
  onChunk: () => void,
): Promise<ProviderReason | undefined> {
  if (body === null) return undefined;
  const reader = body.getReader();
  const bytes = new Uint8Array(PROVIDER_REJECTION_READ_BYTES);
  let filled = 0;
  try {
    while (filled < bytes.byteLength) {
      const { done, value } = await reader.read();
      if (done) break;
      onChunk();
      const take = Math.min(value.byteLength, bytes.byteLength - filled);
      bytes.set(value.subarray(0, take), filled);
      filled += take;
    }
  } catch {
    // 读不动就是没归上类。
    return undefined;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return classifyProviderRejection(new TextDecoder().decode(bytes.subarray(0, filled)));
}

/**
 * 不交给调用方处理的非 2xx：可归类的读一小截归类，其余直接 `cancel()`，交回要抛的那个错误。
 * 读的时候空闲表照走——对方回了头却不给正文，不能把这一次拖住。
 */
export async function providerRejection(response: Response, idle: ResponseTimer): Promise<PrologueError> {
  let providerReason: ProviderReason | undefined;
  try {
    idle.arm();
    providerReason = REASON_READ_STATUSES.has(response.status)
      ? await readRejectionReason(response.body, idle.arm)
      : await response.body?.cancel().then(() => undefined, () => undefined);
  } finally {
    idle.clear();
  }
  return createPrologueError(
    "MODEL_HTTP_ERROR",
    `The model provider rejected the request (${response.status}${providerReason === undefined ? "" : `, ${providerReason}`}).`,
    { status: response.status, ...(providerReason === undefined ? {} : { providerReason }) },
  );
}
