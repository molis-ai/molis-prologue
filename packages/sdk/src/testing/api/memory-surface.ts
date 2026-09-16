import { createPrologueError } from "../../kernel/core/index.js";
import type { ObservationKind, SurfaceKind, UiAction, UiSurface } from "../../ui-control/core/index.js";

/**
 * 一台内存里的界面。**认同一份合同**，不具备任何真实能力。
 *
 * 它存在的理由有两个，第二个比第一个要紧：
 *
 * 一、消费 App 要测「看一眼 → 点一下」这条链，而真浏览器不该出现在
 * 单元测试里。
 *
 * 二、**`UiSurface` 那份窄口得有人实现过一遍**。一份没人实现过的
 * 合同看起来总是对的——`scope()` 和 `identity()` 分成两个口这件事，
 * 直到真写一遍才知道驱动那侧说不说得清。
 *
 * **不具备真实安全，不能当任何完成证据。** 真实驱动的行为只由真实
 * 浏览器/桌面证明。
 */
export interface MemorySurfaceScript {
  readonly kind?: SurfaceKind;
  /**
   * 这一页/这一窗是谁。**精确、不透明**——比对照原样走。
   *
   * 不给就按 `scope` 加一个计数编出一个来：**默认让它跟着 `scope` 变**，
   * 因为真实驱动里跳站几乎一定换身份，而一台「身份永远不变」的假驱动
   * 会让消费者写出在真机上过不了的测试。
   */
  readonly identity?: string;
  /** 这一页/这一窗属于谁。浏览器给 origin，桌面给应用身份。 */
  readonly scope?: string;
  /** 每一种观察回什么字节。不给就回一小段占位。 */
  readonly bytes?: Partial<Record<ObservationKind, Uint8Array>>;
  /** 让 `observe` 抛。用来测「看不了的时候动作次数为零」。 */
  readonly observeThrows?: unknown;
  /** 让 `perform` 抛。抛的东西带 `code: "EFFECT_RECONCILE_REQUIRED"` 就是「结果未知」。 */
  readonly performThrows?: unknown;
}

export interface MemorySurface extends UiSurface {
  /** `perform` 真的被叫了几次。**「动作次数为零」得数得出来。** */
  readonly acts: () => number;
  /** `observe` 真的被叫了几次。拒在门上的那些**不算**。 */
  readonly looks: () => number;
  readonly closes: () => number;
  /** 按顺序真的做过哪几件事。 */
  readonly done: () => readonly UiAction[];
  /**
   * 跳到另一处去。**身份一定变；scope 给了才变。**
   *
   * 这是这台假驱动最有用的一个口，因为它把两种跳都模型化了：
   *
   * - `goTo("https://bank.test")`——**跳到另一家**。scope 和身份都变，
   *   于是「判过之后这一家就不许再换」测得动。
   * - `goTo()`——**同一家里翻一页**。scope 不变，身份变。这一种才是
   *   身份必须单独存在的理由：`?page=1` 和 `?page=2` 是同一个 origin，
   *   而按坐标的点击在翻页之后点到的是另一行。
   */
  readonly goTo: (scope?: string) => void;
}

const PLACEHOLDER: Readonly<Record<ObservationKind, string>> = {
  dom: "<html><body>memory surface</body></html>",
  "accessibility-tree": '{"role":"document","name":"memory surface"}',
  screenshot: "not a real image",
  "window-metadata": '{"title":"memory surface"}',
};

export function createMemorySurface(script: MemorySurfaceScript = {}): MemorySurface {
  const kind = script.kind ?? "browser";
  let scope = script.scope ?? (kind === "browser" ? "https://example.test" : "com.example.Memory");
  let moves = 0;
  let acts = 0;
  let looks = 0;
  let closes = 0;
  let open = true;
  const done: UiAction[] = [];

  return {
    kind,
    async identity(): Promise<string> {
      /*
       * **默认跟着 scope 走。**
       *
       * 固定一个不变的身份更好写，但那台假驱动会纵容一类真机上过不了
       * 的测试：跳站之后身份还对得上，于是「观察旧了就不得再点」在假
       * 驱动上永远是绿的。要那种行为得明写 `identity`——那时它测的是
       * 「一台懒驱动」，而那正是 scope 要单独再核一遍的理由。
       */
      return script.identity ?? `${scope}#${String(moves)}`;
    },
    async scope(): Promise<string> {
      return scope;
    },
    async observe(what: ObservationKind): Promise<Uint8Array> {
      if (!open) {
        throw createPrologueError("UI_TARGET_UNAVAILABLE", "This memory surface is closed.");
      }
      looks += 1;
      if (script.observeThrows !== undefined) {
        throw script.observeThrows;
      }
      return script.bytes?.[what] ?? new TextEncoder().encode(PLACEHOLDER[what]);
    },
    async perform(action: UiAction): Promise<void> {
      if (!open) {
        /*
         * **关掉之后动作次数为零**，在驱动这一侧也成立。
         *
         * 假驱动比真驱动宽的话，消费者会写出一条在真机上过不了的测试
         * ——而那比没有测试更坏。
         */
        throw createPrologueError("UI_TARGET_UNAVAILABLE", "This memory surface is closed.");
      }
      acts += 1;
      done.push(action);
      if (script.performThrows !== undefined) {
        throw script.performThrows;
      }
    },
    async close(): Promise<void> {
      closes += 1;
      open = false;
    },
    acts: () => acts,
    looks: () => looks,
    closes: () => closes,
    done: () => Object.freeze([...done]),
    goTo(next): void {
      // **身份一定变**，哪怕还在同一家——翻一页也是另一个画面。
      moves += 1;
      if (next !== undefined) {
        scope = next;
      }
    },
  };
}
