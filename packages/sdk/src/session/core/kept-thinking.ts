import type { ModelTarget, NativeContentBlock } from "../../model/core/index.js";
import { utf8ByteLength } from "../../context/core/index.js";

/**
 * **一条会话想过的，留给它的下一跑：只放内存，只有这一处。**
 *
 * 下一跑把前面的步骤原样送回去，对方按前缀缓存的那一段才接得上；有的协议还要求连同思考一起送。所以一跑停下来时，它的历史里
 * 还带着的思考留在这里，按会话、按写下它的那一跑和那次模型调用（`replyKey`）放好，跟着这台 Runtime 走：不进事件账、文件、日志、追踪、导出、错误，
 * 没有哪个 App 接口读得到，重启之后就没有了。会话归档、恢复、清除、交接（`createSessionLifecycle` 的 `onTransition`）和关机时丢掉。
 *
 * 整台 Runtime 一共留 16 MiB，比任何一个模型的窗口都大。超出时从最久没用的会话的最早一步丢起。
 *
 * 什么时候还能带，由 Agent 判（`agent/core/thinking-carry.ts`）；`shown` 是它记的「给模型看过什么」，这里不看。
 */
const MAX_KEPT_BYTES = 16 * 1024 * 1024;

export interface KeptStep {
  /** 那一段回复自己的字。对不上的就不是它，思考和原生内容都不接。 */
  readonly text: string;
  readonly native: readonly NativeContentBlock[];
  /** 对方给思考签了名：签的时候它前面是什么。前面换过一个字，签名就不作数了。 */
  readonly front?: string;
}

export interface KeptThinking<Shown> {
  readonly target: ModelTarget;
  /** 谁读得到这段历史。 */
  readonly readers: string;
  /** 从最早的一步排起。 */
  readonly steps: ReadonlyMap<string, KeptStep>;
  readonly shown: Shown;
}

export interface ThinkingStore<Shown> {
  get(session: string): KeptThinking<Shown> | undefined;
  /** 换掉这条会话原来的那一份，不往上攒。 */
  put(session: string, kept: KeptThinking<Shown>): void;
  drop(session: string): void;
  clear(): void;
}

const sizeOf = (step: KeptStep): number => utf8ByteLength(JSON.stringify(step));
/** 签过名的只拿掉思考，那一步还照原样：换一种写法，它后面的签名就全不作数了。 */
const slimmed = (step: KeptStep): KeptStep | undefined => step.front === undefined ? undefined
  : { ...step, native: step.native.filter(block => block.type === "text" || block.type === "tool_use") };

export function createThinkingStore<Shown>(maxBytes = MAX_KEPT_BYTES): ThinkingStore<Shown> {
  /** 最久没用的在最前。 */
  const sessions = new Map<string, { readonly kept: KeptThinking<Shown>; readonly steps: Map<string, KeptStep>; readonly sizes: Map<string, number> }>();
  let bytes = 0;
  const drop = (session: string): void => {
    for (const size of sessions.get(session)?.sizes.values() ?? []) bytes -= size;
    sessions.delete(session);
  };
  return Object.freeze({
    get: (session: string) => sessions.get(session)?.kept,
    drop,
    clear(): void { sessions.clear(); bytes = 0; },
    put(session: string, kept: KeptThinking<Shown>): void {
      drop(session);
      const steps = new Map(kept.steps);
      const sizes = new Map([...steps].map(([call, step]) => [call, sizeOf(step)]));
      for (const size of sizes.values()) bytes += size;
      sessions.set(session, { kept: { ...kept, steps }, steps, sizes });
      for (const slim of [slimmed, () => undefined]) for (const [owner, held] of sessions) {
        for (const [call, size] of held.sizes) {
          if (bytes <= maxBytes) return;
          const rest = slim(held.steps.get(call)!), left = rest ? sizeOf(rest) : 0;
          if (rest) { held.steps.set(call, rest); held.sizes.set(call, left); }
          else { held.steps.delete(call); held.sizes.delete(call); }
          bytes -= size - left;
        }
        if (held.sizes.size < 1) sessions.delete(owner);
      }
    },
  });
}
