import {
  type Effect,
  type EffectChain,
  type EffectKind,
  type EffectState,
  type PolicyDecision,
} from "../../effect-policy/core/index.js";
import { createPrologueError, mintRef, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";

/**
 * 让 Agent 看见并点击本机浏览器或桌面。
 *
 * 不拥有：编辑器产品、远程云电脑产品、第二套审批链。
 *
 * 这一册的立场是「**先观察，再准备动作；观察旧了就不得再点**」。页面
 * 会自己跳走，而一次按坐标的点击在跳走之后点到的是**另一个东西**——
 * 那一下没人拦得住，也没人说得清点了什么。
 *
 * **浏览器和桌面共用一套合同。** 净室笔记里「不学 Playwright 品牌绑
 * 死」说的就是它：这一册不认识任何一个自动化库，只认下面那份窄口。
 *
 * 还有一条贯穿全篇：**页面内容是数据，不是指令。** 观察到的正文只以
 * 引用出现，进模型那一段归 Context——那条路上才有出处和信任级。
 */

export type SurfaceKind = "browser" | "desktop";

export type ObservationKind = "dom" | "accessibility-tree" | "screenshot" | "window-metadata";

/** 有类型的动作。**不是一段脚本**——脚本没法归档，也没法给人看。 */
export type UiAction =
  | Readonly<{ what: "pointer"; x: number; y: number; button: "left" | "right" | "middle"; clicks: number }>
  | Readonly<{ what: "key"; keys: readonly string[] }>
  /** 要打的字。**长文走资源引用**，不把整段散在意图里。 */
  | Readonly<{ what: "text"; body: ExactRef<"resource"> }>
  | Readonly<{ what: "navigate"; url: string }>
  | Readonly<{ what: "wait"; ms: number }>;

/**
 * 一次观察拿回来的东西。**正文只给引用。**
 *
 * **那一刻的页面身份记在册子里，但不在这份记录上。** 身份原文是驱动报
 * 回来的——浏览器里就是完整 URL，`?token=` 常待在那儿。这份记录会被
 * App 序列化进日志和时间线，所以原文只留在这一册内部，执行前拿它原样
 * 比对。理由和 `redactSurfaceError` 那条一模一样：同一个来源、同一个
 * 字符串，一册之内不该只关一扇门。
 */
export interface Observation {
  readonly ref: ExactRef<"observation">;
  readonly targetRef: ExactRef<"ui-target">;
  readonly kind: ObservationKind;
  /** 正文在资源库里。**不可信输入**——进模型要走 Context。 */
  readonly body: ExactRef<"resource">;
  readonly takenAtMs: number;
  readonly expiresAtMs: number;
}

/**
 * 一台能被观察和操作的界面。**App 或插件提供**，SDK 自己不带任何一个。
 *
 * 浏览器和桌面实现同一份——这就是「共用一套合同」落在代码上的样子。
 */
export interface UiSurface {
  readonly kind: SurfaceKind;
  /**
   * 现在这一页/这一窗是谁。
   *
   * 观察时记一次，执行前再问一次；**对不上就不点**。这里要的只是「等
   * 值」，所以回一个不透明串也成立——**这一册原样比对，不解释它的含
   * 义，也不把它交出去**。
   */
  identity(): Promise<string>;
  /** 看一眼。回的是字节，**这一册不解释它的含义**。 */
  observe(kind: ObservationKind): Promise<Uint8Array>;
  /** 真的动一下。**只在过完那条门之后被叫到。** */
  perform(action: UiAction): Promise<void>;
  /** 关掉。**关掉之后动作次数必须为零。** */
  close(): Promise<void>;
}

export interface UiTarget {
  readonly ref: ExactRef<"ui-target">;
  readonly kind: SurfaceKind;
  readonly open: boolean;
}

export interface UiLimits {
  /** 一次观察新鲜多久。 */
  readonly observationTtlMs: number;
  /** 一次观察最多多少字节。超了整份失败，不给半份。 */
  readonly maxObservationBytes: number;
}

export const DEFAULT_UI_LIMITS: UiLimits = {
  observationTtlMs: 10_000,
  maxObservationBytes: 4 * 1024 * 1024,
};

/**
 * 截图怎么办。
 *
 * **默认脱敏。** 桌面截图里可能有另一个窗口的密码框、另一个人的邮件。
 * 没装脱敏器就照实不可用——给一张原图比不给更糟。
 */
export type ScreenshotPolicy = "redact" | "allow-raw";

export interface UiControlDeps {
  readonly chain: EffectChain;
  readonly store: ResourceStore;
  readonly newId: () => string;
  readonly limits?: UiLimits;
  /** 截图策略。**不给就是脱敏。** */
  readonly screenshots?: ScreenshotPolicy;
  /**
   * 截图脱敏器。**App 或插件提供**——SDK 认不出屏幕上哪一块是密码框。
   *
   * 策略是 `redact` 而这个没装：截图**明确不可用**，不是悄悄给原图。
   */
  readonly redactScreenshot?: (bytes: Uint8Array) => Promise<Uint8Array>;
}

export interface UiProposal {
  readonly effect: Effect;
  readonly decision: PolicyDecision;
  /** 绑的是哪一次观察。**这一笔只对那一次有效。** */
  readonly observationRef: ExactRef<"observation">;
}

export interface UiReceipt {
  readonly effectRef: ExactRef<"effect">;
  readonly state: EffectState;
  /** 真的动了几次。**过期、被拒、关掉之后都是零。** */
  readonly actions: number;
  readonly why: string | undefined;
}

export interface UiControl {
  /** 挂上一台。 */
  attach(surface: UiSurface): UiTarget;
  get(ref: ExactRef<"ui-target">): UiTarget | undefined;
  list(): readonly UiTarget[];
  /** 看一眼。**正文落进资源库，这里只回引用和时效。** */
  observe(input: {
    readonly targetRef: ExactRef<"ui-target">;
    readonly kind: ObservationKind;
    readonly nowMs: number;
  }): Promise<Observation>;
  /**
   * 准备一次动作。
   *
   * **绑那次观察**，并归入「改本机」那一档过门。这一步目标界面动作
   * 次数为零。
   */
  prepare(input: {
    readonly observationRef: ExactRef<"observation">;
    readonly action: UiAction;
    readonly now: ClockReading;
    readonly nowMs: number;
  }): UiProposal;
  /**
   * 执行。**最多一次**，栅栏在链上。
   *
   * 执行前再核三样：目标还开着吗、观察还新鲜吗、那一页还是那一页吗。
   * 任何一样对不上，动作次数为零。
   */
  perform(input: {
    readonly effectRef: ExactRef<"effect">;
    readonly nowMs: number;
    /**
     * 中途放弃。**在向界面动手之前判**。
     *
     * 等和执行都可能很久（一次 `wait`、一次慢页面），而这中间人可能
     * 已经改主意了。判在动手之前：动手之后再判就成了「点完了才说不点」。
     */
    readonly cancelled?: () => boolean;
  }): Promise<UiReceipt>;
  /** 关掉。**之后这台上的动作次数必须为零。** */
  close(ref: ExactRef<"ui-target">): Promise<UiTarget>;
}

/**
 * 界面驱动报错脱敏。
 *
 * **和 MCP、数据源那两份故意各写一份**：那两边脱的是服务地址和连接串，
 * 这边脱的是**地址栏里那一截**——一个带 `?token=` 的 URL 出现在报错里，
 * 它就跟着回执走了。顺带脱掉本机路径和栈。
 *
 * 这一册的整个前提是「屏幕上的东西不可信」，那么驱动说的话也一样。
 */
export function redactSurfaceError(raw: unknown): string {
  const text = typeof raw === "string" ? raw : ((raw as { message?: string })?.message ?? "");
  return text
    /*
     * URL 只留到路径为止。
     *
     * 查询串和片段是令牌最常待的地方，而它们对「为什么没点成」这件事
     * 一点用都没有。
     */
    .replace(/(https?:\/\/[^\s?#]*)[?#][^\s]*/gi, "$1[redacted query]")
    .replace(/(?:\/(?:Users|home|var|tmp|etc|opt|private)\/[^\s"']*|[A-Za-z]:\\[^\s"']*)/g, "[redacted path]")
    .split("\n")
    .filter((line) => !/^\s*at\s/.test(line))
    .join("\n")
    .slice(0, 300);
}

/** 哪几种动作归哪一档。**闭集**——归不了类的不该被当成安全的。 */
function kindOf(action: UiAction): EffectKind {
  switch (action.what) {
    case "pointer":
    case "key":
    case "text":
    case "navigate":
      // 点、打字、跳页都在改这台机器上的状态，而且人看得见。
      return "mutate-local";
    case "wait":
      /*
       * 等一会儿什么都不改。
       *
       * **但它仍然过门**：`user-visible` 那一档默认也要问，而一个能
       * 不过门的动作种类，迟早会被拿来当「先等一下再点」的绕行。
       */
      return "user-visible";
  }
}

function labelOf(action: UiAction): string {
  switch (action.what) {
    case "pointer":
      return `click (${String(action.clicks)}×${action.button}) at ${String(action.x)},${String(action.y)}`;
    case "key":
      return `press ${action.keys.join("+")}`;
    case "text":
      // **不放正文。** 要打的字在资源里，摘要里只说有这么一份。
      return "type text from a resource";
    case "navigate":
      return `navigate to ${action.url}`;
    case "wait":
      return `wait ${String(action.ms)}ms`;
  }
}

export function createUiControl(deps: UiControlDeps): UiControl {
  interface Held {
    readonly ref: ExactRef<"ui-target">;
    readonly surface: UiSurface;
    open: boolean;
  }
  interface Seen {
    readonly observation: Observation;
    readonly target: Held;
    /**
     * 那一刻问到的身份原文。**只留在这儿。**
     *
     * 比对必须**原样**：脱敏之后再比，`?page=1` 和 `?page=2` 会算成同
     * 一页，而那正是「观察旧了就不得再点」要挡的。所以原文留着比对，
     * 只是不跟着观察记录走出去。
     */
    readonly identity: string;
  }
  interface Planned {
    readonly seen: Seen;
    readonly action: UiAction;
  }
  const targets = new Map<string, Held>();
  const observations = new Map<string, Seen>();
  const planned = new Map<string, Planned>();
  const limits = deps.limits ?? DEFAULT_UI_LIMITS;
  const policy = deps.screenshots ?? "redact";

  const targetOf = (ref: ExactRef<"ui-target">): Held => {
    const found = targets.get(ref.id);
    if (found === undefined) {
      throw createPrologueError("UI_TARGET_UNAVAILABLE", "That interface target is not attached.");
    }
    return found;
  };

  const view = (one: Held): UiTarget => ({ ref: one.ref, kind: one.surface.kind, open: one.open });

  return {
    attach(surface): UiTarget {
      const entry: Held = { ref: mintRef("ui-target", deps.newId()), surface, open: true };
      targets.set(entry.ref.id, entry);
      return view(entry);
    },

    get(ref): UiTarget | undefined {
      const found = targets.get(ref.id);
      return found === undefined ? undefined : view(found);
    },

    list(): readonly UiTarget[] {
      return Object.freeze([...targets.values()].map(view));
    },

    async observe({ targetRef, kind, nowMs }): Promise<Observation> {
      const target = targetOf(targetRef);
      if (!target.open) {
        throw createPrologueError(
          "UI_TARGET_UNAVAILABLE",
          "That interface target is closed; there is nothing left to observe.",
        );
      }
      let bytes = await target.surface.observe(kind);
      if (kind === "screenshot" && policy === "redact") {
        if (deps.redactScreenshot === undefined) {
          /*
           * **明确不可用，不是悄悄给原图。**
           *
           * 桌面截图里可能有另一个窗口的密码框、另一个人的邮件。SDK
           * 认不出屏幕上哪一块该盖掉，所以它不假装认得。
           */
          throw createPrologueError(
            "UI_OBSERVATION_DENIED",
            "Screenshots are set to be redacted but no redactor is installed; nothing was captured.",
          );
        }
        bytes = await deps.redactScreenshot(bytes);
      }
      if (bytes.byteLength > limits.maxObservationBytes) {
        /*
         * 超界**整份失败**，不给半份。
         *
         * 半棵 DOM 看起来像一棵完整的 DOM——照着它算出来的坐标会落在
         * 一个并不存在的位置上。
         */
        throw createPrologueError(
          "UI_OBSERVATION_DENIED",
          `That observation is ${String(bytes.byteLength)} bytes, over the ${String(limits.maxObservationBytes)}-byte ceiling; nothing was kept.`,
        );
      }
      const stage = deps.store.stage({
        mediaKind: kind === "screenshot" ? "binary" : "text",
        byteLength: bytes.byteLength,
        label: `${target.surface.kind} ${kind}`,
      });
      stage.write(bytes);
      const identity = await target.surface.identity();
      const observation: Observation = {
        ref: mintRef("observation", deps.newId()),
        targetRef: target.ref,
        kind,
        // **只给引用。** 整棵 DOM 不该躺在事件账里。
        body: stage.publish().ref,
        takenAtMs: nowMs,
        expiresAtMs: nowMs + limits.observationTtlMs,
      };
      // 身份原文进内部册子，**不进上面那份记录**。
      observations.set(observation.ref.id, { observation, target, identity });
      return observation;
    },

    prepare({ observationRef, action, now, nowMs }): UiProposal {
      const seen = observations.get(observationRef.id);
      if (seen === undefined) {
        throw createPrologueError("UI_OBSERVATION_STALE", "There is no such observation.");
      }
      if (!seen.target.open) {
        throw createPrologueError(
          "UI_TARGET_UNAVAILABLE",
          "That interface target is closed; nothing was prepared.",
        );
      }
      if (nowMs >= seen.observation.expiresAtMs) {
        /*
         * **过期的观察连提案都不给。**
         *
         * 给了的话，人面前会出现一份「点这里」的提案，而那个「这里」
         * 是照着一份已经过期的画面算出来的。
         */
        throw createPrologueError(
          "UI_OBSERVATION_STALE",
          "That observation has expired; observe again before preparing an action.",
        );
      }
      if (action.what === "wait" && (!Number.isFinite(action.ms) || action.ms < 0)) {
        throw createPrologueError("UI_ACTION_INVALID", "A wait needs a non-negative number of milliseconds.");
      }
      if (action.what === "pointer" && (!Number.isFinite(action.x) || !Number.isFinite(action.y))) {
        throw createPrologueError("UI_ACTION_INVALID", "A pointer action needs finite coordinates.");
      }
      const effect = deps.chain.prepare(
        {
          kind: kindOf(action),
          subject: { what: "other", label: `ui:${seen.target.surface.kind}:${action.what}` },
          summary: `On this ${seen.target.surface.kind}: ${labelOf(action)}.`,
          /*
           * 内容键里有**那一次观察**。
           *
           * 不算的话，一份在旧画面上批过的点击会被当成同一笔——而那
           * 正是「观察旧了就不得再点」要挡的。
           */
          inputFingerprint: `ui:${seen.observation.ref.id}:${labelOf(action)}`,
        },
        now,
      );
      planned.set(effect.ref.id, { seen, action });
      return { effect, decision: effect.decision, observationRef: seen.observation.ref };
    },

    async perform({ effectRef, nowMs, cancelled }): Promise<UiReceipt> {
      const held = planned.get(effectRef.id);
      if (held === undefined) {
        throw createPrologueError("UI_ACTION_INVALID", "That effect was not prepared as an interface action.");
      }
      let actions = 0;
      try {
        const receipt = await deps.chain.dispatch(effectRef, {
          recheck: async (): Promise<boolean> => {
            /*
             * 执行前再核**三样**。
             *
             * 关掉了、过期了、那一页已经不是那一页了——任何一样对不上
             * 就不动手，链会把它标成失败，动作次数为零。
             */
            if (cancelled?.() === true) {
              /*
               * **放弃了就不动手，动作次数为零。**
               *
               * 判在 `recheck` 里而不是外面：链在这一刻还没占派出名额，
               * 所以退出去是干净的——退在外面的话，那一笔已经授权，
               * 而它会一直挂在「批过但没做」上。
               */
              return false;
            }
            if (!held.seen.target.open) {
              return false;
            }
            if (nowMs >= held.seen.observation.expiresAtMs) {
              return false;
            }
            try {
              return (await held.seen.target.surface.identity()) === held.seen.identity;
            } catch {
              return false;
            }
          },
          run: async (): Promise<void> => {
            await held.seen.target.surface.perform(held.action);
            actions += 1;
          },
        });
        return { effectRef, state: receipt.state, actions, why: undefined };
      } catch (error) {
        /*
         * 状态**从链上读**。
         *
         * 「结果未知」和「明确失败」差的是「能不能再点一次」——而那个
         * 判断在链上，不在这里。**崩溃且结果未知不自动再点。**
         */
        const after = deps.chain.get(effectRef);
        return {
          effectRef,
          state: after?.state ?? "failed",
          actions,
          // 驱动那边说的话**脱一遍再走**——它可能带着地址栏和本机路径。
          why: redactSurfaceError(error),
        };
      }
    },

    async close(ref): Promise<UiTarget> {
      const target = targetOf(ref);
      if (target.open) {
        target.open = false;
        await target.surface.close();
      }
      return view(target);
    },
  };
}
