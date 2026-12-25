/**
 * 收响应这一段的两件小事：计时器，和对方拒绝时读多少、怎么归类。
 *
 * 拥有：连接表 / 空闲表的有界定时、拒绝正文的有界读取与闭集归类。
 * 不拥有：派出、许可、重定向与状态记账（`node-network.ts`）。
 *
 * 拒绝正文只活在这里：读至多 `PROVIDER_REJECTION_READ_BYTES` 字节，本机归类，其余 `cancel()`；
 * 交出去的错误只带状态码和闭集 `providerReason`，对方原文不进消息、事件或日志。App 点了名的那几个字段
 * （`answerFields`）另外交回，也只有那几个。
 */

import { armBoundedTimeout, createPrologueError, type PrologueError, type ProviderReason } from "../../kernel/core/index.js";
import { classifyProviderRejection, PROVIDER_REJECTION_READ_BYTES, type ModelAnswerFields } from "../core/index.js";

/** 这几种拒绝的正文说得出「为什么」（窗口装不下、额度用完、模型不存在、鉴权失败……），值得读一小截归类。 */
const REASON_READ_STATUSES: ReadonlySet<number> = new Set([400, 401, 403, 404, 413, 422, 429]);

/** 一张可重置的表：`arm` 从现在起重新计时，`clear` 撤掉。不把进程钉住不退出；超长时长按 JS 定时器上限分段。 */
export interface ResponseTimer {
  arm(): void;
  clear(): void;
}

export function responseTimer(ms: number, onFire: () => void): ResponseTimer {
  let disarm: (() => void) | undefined;
  const clear = (): void => {
    disarm?.();
    disarm = undefined;
  };
  return {
    arm() {
      clear();
      disarm = armBoundedTimeout(ms, onFire);
    },
    clear,
  };
}

async function readRejection(
  body: ReadableStream<Uint8Array> | null,
  onChunk: () => void,
): Promise<string | undefined> {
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
  return new TextDecoder().decode(bytes.subarray(0, filled));
}

/**
 * 不交给调用方处理的非 2xx：可归类的、App 点了字段的读一小截，其余直接 `cancel()`，交回要抛的那个错误。
 * 读的时候空闲表照走——对方回了头却不给正文，不能把这一次拖住。
 */
export async function providerRejection(response: Response, idle: ResponseTimer,
  asked?: { readonly fields: ModelAnswerFields; readonly read: (body: string | undefined) => void }): Promise<PrologueError> {
  let providerReason: ProviderReason | undefined;
  try {
    idle.arm();
    const classified = REASON_READ_STATUSES.has(response.status);
    if (classified || asked?.fields.rejection?.length) {
      const body = await readRejection(response.body, idle.arm);
      if (classified && body !== undefined) providerReason = classifyProviderRejection(body);
      asked?.read(body);
    } else await response.body?.cancel().catch(() => undefined);
  } finally {
    idle.clear();
  }
  return createPrologueError(
    "MODEL_HTTP_ERROR",
    `The model provider rejected the request (${response.status}${providerReason === undefined ? "" : `, ${providerReason}`}).`,
    { status: response.status, ...(providerReason === undefined ? {} : { providerReason }) },
  );
}
