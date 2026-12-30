import { createPrologueError } from "../../kernel/core/index.js";
import {
  assertScope, sameIdentity, type UiExpectedTarget,
  createSurfaceRefusal,
  DESKTOP_NO_APP_SCOPE,
  type ObservationKind,
  type SurfaceKind,
  type UiAction,
  type UiAssessment,
  type UiReadiness,
  type UiSurface,
} from "../../ui-control/core/index.js";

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
  /**
   * 让 `perform` 抛。抛的东西带 `code: "EFFECT_RECONCILE_REQUIRED"` 就是「结果未知」；抛
   * `createSurfaceRefusal(reason, { partial: true })` 就是「动手中途人接手了」。
   */
  readonly performThrows?: unknown;
  /**
   * 一开始能不能用（之后用 `setReadiness` 改）。不给就是能用。
   *
   * **不能用的时候它自己也不看、不动**——真驱动在注入事件之前也会再问一遍，假驱动比它宽的
   * 话，消费者会写出在真机上过不了的测试。
   */
  readonly readiness?: UiReadiness;
  /**
   * 目标应用的窗口占着屏幕上哪一块（浏览器就是视口）。落点不在里面的点击、滚动、悬停，任一端
   * 不在里面的拖动，**按 `outside-target` 拒、不算一次动作**。不给就是 1920×1080 一整块。
   */
  readonly bounds?: Readonly<{ x: number; y: number; width: number; height: number }>;
  /**
   * 桌面：这台机器上**有哪些应用**（精确的身份）。给了就照它判 `app`：名单里没有、大小写对不
   * 上的都拒——真驱动的义务是「激活的那个应用的身份正好等于动作里写的」。不给就谁都切得过去。
   */
  readonly apps?: readonly string[];
  /** 桌面：目标应用有哪几条菜单路径。给了就照它判 `menu`，不在里面的拒。 */
  readonly menus?: readonly (readonly string[])[];
  /** 这一下做了收不回吗：回一句理由就是收不回。不给就是都收得回。 */
  readonly irreversible?: (action: UiAction) => string | undefined;
  /** 让 `assess` 抛。用来测「判不出来按收不回办」。 */
  readonly assessThrows?: unknown;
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
  /** 改「现在能不能用」：人拿回了鼠标、锁了屏、驱动掉了。 */
  readonly setReadiness: (next: UiReadiness) => void;
  /** `assess` 被叫了几次。 */
  readonly assessments: () => number;
}

const PLACEHOLDER: Readonly<Record<ObservationKind, string>> = {
  dom: "<html><body>memory surface</body></html>",
  "accessibility-tree": '{"role":"document","name":"memory surface"}',
  screenshot: "not a real image",
  "window-metadata": '{"title":"memory surface"}',
};

const DEFAULT_BOUNDS = { x: 0, y: 0, width: 1920, height: 1080 } as const;

export function createMemorySurface(script: MemorySurfaceScript = {}): MemorySurface {
  const kind = script.kind ?? "browser";
  let scope = script.scope ?? (kind === "browser" ? "https://example.test" : "com.example.Memory");
  let moves = 0;
  let acts = 0;
  let looks = 0;
  let closes = 0;
  let assessments = 0;
  let open = true;
  let readiness: UiReadiness = script.readiness ?? "ready";
  const done: UiAction[] = [];
  const bounds = script.bounds ?? DEFAULT_BOUNDS;

  /**
   * 这一点在不在目标应用的窗口里。**桌面上还没有目标应用时，哪儿都不在**——这时只有切应用
   * 和等一会儿做得了。
   */
  const inside = (x: number, y: number): boolean =>
    !(kind === "desktop" && scope === DESKTOP_NO_APP_SCOPE) &&
    x >= bounds.x &&
    y >= bounds.y &&
    x < bounds.x + bounds.width &&
    y < bounds.y + bounds.height;

  /** 动手之前驱动这一侧自己核的那几样。**任何一样不过就不算一次动作。** */
  const refuseBeforeActing = (action: UiAction): void => {
    switch (action.what) {
      case "pointer":
      case "hover":
      case "scroll":
        if (!inside(action.x, action.y)) throw createSurfaceRefusal("outside-target");
        return;
      case "drag":
        // **两端都核。** 一次拖出目标应用的拖动是把东西交给了另一个应用。
        if (!inside(action.x, action.y) || !inside(action.toX, action.toY)) {
          throw createSurfaceRefusal("outside-target");
        }
        return;
      case "navigate":
        if (kind === "desktop") throw createPrologueError("UI_ACTION_INVALID", "A desktop surface does not navigate.");
        return;
      case "app":
        if (kind !== "desktop") throw createPrologueError("UI_ACTION_INVALID", "A browser surface has no applications to switch to.");
        // **身份正好相等才切。** 大小写对不上不替它猜——规则是精确比的。
        if (script.apps !== undefined && !script.apps.includes(action.app)) {
          throw createPrologueError("UI_ACTION_INVALID", "No application has exactly that identity.");
        }
        return;
      case "menu":
        if (kind !== "desktop") throw createPrologueError("UI_ACTION_INVALID", "A browser surface has no application menus.");
        if (scope === DESKTOP_NO_APP_SCOPE) throw createSurfaceRefusal("outside-target");
        if (
          script.menus !== undefined &&
          !script.menus.some((one) => one.length === action.path.length && one.every((title, at) => title === action.path[at]))
        ) {
          throw createPrologueError("UI_ACTION_INVALID", "The target application has no such menu item.");
        }
        return;
      case "key":
      case "text":
        // 按键和打字落在前台那个应用上——**没有目标应用时就落在目标之外**。
        if (kind === "desktop" && scope === DESKTOP_NO_APP_SCOPE) throw createSurfaceRefusal("outside-target");
        return;
      case "wait":
      case "viewport":
      case "upload":
      case "download":
        return;
    }
  };

  const identity = () => script.identity ?? `${scope}${kind === "browser" ? "/?view=" : "#"}${String(moves)}`;
  function check(expected: UiExpectedTarget): void {
    expected.assertCurrent();
    if (!sameIdentity(kind, expected.identity, identity()) || expected.scope !== assertScope(kind, scope)) {
      throw createSurfaceRefusal("outside-target");
    }
  }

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
       *
       * 浏览器上换页记在查询串里（`?view=N`）：这一册比身份时只放过追踪参数、片段照原文比，查询串里的
       * 换页和真浏览器翻页是同一种差别。
       */
      return identity();
    },
    async scope(): Promise<string> {
      return scope;
    },
    async readiness(): Promise<UiReadiness> {
      return readiness;
    },
    async assess(action: UiAction): Promise<UiAssessment> {
      assessments += 1;
      if (script.assessThrows !== undefined) {
        throw script.assessThrows;
      }
      const why = script.irreversible?.(action);
      return why === undefined ? { irreversible: false } : { irreversible: true, why };
    },
    async observe(what: ObservationKind, expected: UiExpectedTarget): Promise<Uint8Array> {
      check(expected);
      if (!open) {
        throw createPrologueError("UI_TARGET_UNAVAILABLE", "This memory surface is closed.");
      }
      // **不能用的时候不看**——拒在门上的不算一次。
      if (readiness !== "ready") {
        throw createSurfaceRefusal(readiness);
      }
      looks += 1;
      if (script.observeThrows !== undefined) {
        throw script.observeThrows;
      }
      return script.bytes?.[what] ?? new TextEncoder().encode(PLACEHOLDER[what]);
    },
    async perform(action: UiAction, expected: UiExpectedTarget): Promise<void> {
      check(expected);
      if (!open) {
        /*
         * **关掉之后动作次数为零**，在驱动这一侧也成立。
         *
         * 假驱动比真驱动宽的话，消费者会写出一条在真机上过不了的测试
         * ——而那比没有测试更坏。
         */
        throw createPrologueError("UI_TARGET_UNAVAILABLE", "This memory surface is closed.");
      }
      /*
       * **真驱动在注入之前自己还会再问一遍**：Prologue 那一问和这一下之间人可能已经拿回了鼠标。
       * 不能用、落在目标之外、认不出的应用和菜单——都拒在这里，不算一次动作。
       */
      if (readiness !== "ready") {
        throw createSurfaceRefusal(readiness);
      }
      refuseBeforeActing(action);
      acts += 1;
      done.push(action);
      if (action.what === "app") {
        // 切过去之后 scope 就是那个应用，身份也跟着换。
        scope = action.app;
        moves += 1;
      }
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
    setReadiness(next): void {
      readiness = next;
    },
    assessments: () => assessments,
    goTo(next): void {
      // **身份一定变**，哪怕还在同一家——翻一页也是另一个画面。
      moves += 1;
      if (next !== undefined) {
        scope = next;
      }
    },
  };
}
