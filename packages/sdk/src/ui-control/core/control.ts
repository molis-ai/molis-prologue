import {
  alwaysDenies,
  assertScope,
  type Effect,
  type EffectChain,
  type EffectGate,
  type EffectKind,
  type EffectState,
  type PolicyDecision,
  type SurfaceKind,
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

/**
 * 界面种类。**定义在 `effect-policy`**，这里只是把同一个名字露出去。
 *
 * 它同时是策略词汇里的一项（`{ what: "surface", surface }`），两边各
 * 写一份的话，加第三种界面的人只会记得改一处。
 */
export type { SurfaceKind };

/**
 * scope 的形状校验。**住在 `effect-policy`**，这里只是把同一个名字
 * 露出去——它校的是策略词汇里那一项的形状，而清单那一侧声明「会碰
 * 哪几台界面」时校的是同一件事。各写一份的话，两处迟早会分岔，而分
 * 岔的那一刻是「声明过的界面永远匹配不上真正的规则」。
 */
export { assertScope };

export type ObservationKind = "dom" | "accessibility-tree" | "screenshot" | "window-metadata";

/** 有类型的动作。**不是一段脚本**——脚本没法归档，也没法给人看。 */
export type UiAction =
  | Readonly<{ what: "pointer"; x: number; y: number; button: "left" | "right" | "middle"; clicks: number }>
  | Readonly<{ what: "key"; keys: readonly string[] }>
  /** 要打的字。**长文走资源引用**，不把整段散在意图里。 */
  | Readonly<{ what: "text"; body: ExactRef<"resource"> }>
  | Readonly<{ what: "navigate"; url: string }>
  | Readonly<{ what: "wait"; ms: number }>
  /**
   * 把本机一个文件交给这台界面。**按段存**，和策略里的路径同一种形状。
   *
   * 它在闭集里的理由和 `wait` 那条一样，但更要紧：一台能上传的驱动
   * 要是没有一种**说得出口**的动作，它只会把上传伪装成点一下文件
   * 选择框——于是这一笔在账上是「点击」，而实际发生的是**把仓库送
   * 出去**。归 `mutate-external` 也是这个道理。
   */
  | Readonly<{ what: "upload"; from: readonly string[] }>
  /** 把这台界面上的一份东西落到本机。**按段存**，同上。 */
  | Readonly<{ what: "download"; to: readonly string[] }>;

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
  /**
   * 现在这一页/这一窗**属于谁**。规则按它挑目标。
   *
   * **和 `identity()` 是两样东西，两个方向换都错。**
   *
   * - 拿 `identity` 当 scope：那个 `?token=` 会跟着策略主体进副作用账
   *   和审计投影——刚把它从观察记录上挪走，又从这儿漏出去。
   * - 拿 scope 当 `identity`：origin 在站内跳转时不变，于是
   *   `?page=1` 和 `?page=2` 算成同一页，而那一下按坐标的点击点到的
   *   是另一行。
   *
   * 所以这个口要的是**粗粒度、有含义、进得了回执**的那一个：
   *
   * - 浏览器：**只到 origin**（scheme + host + port）。带路径、查询串
   *   或片段一律当场拒——那几截正是令牌待的地方。
   * - 桌面：**稳定的应用身份**。macOS 的 bundle id、Windows 的 AUMID，
   *   或签名主体加产品名。**不收路径**：按二进制文件在哪儿认应用是
   *   可伪造的，Codex 那边的 Windows 一支特意按签名主体而不按路径，
   *   也是这个理由。
   */
  scope(): Promise<string>;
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
  /**
   * 只给这一条会话用的界面。**不给就是这台 Runtime 上谁都看得见。**
   *
   * 一个 App 常同时开着几件事：给甲项目开的那一页，乙项目那条会话既不该在
   * `surface-list` 里看见，也不该拿得到它的观察去点。归属在挂上的那一刻定，
   * 之后不改。
   */
  readonly owner?: ExactRef<"session">;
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
  /** 挂上一台。给了 `owner` 就只归那一条会话。 */
  attach(surface: UiSurface, options?: { readonly owner?: ExactRef<"session"> }): UiTarget;
  /** 一次观察看的是哪一台。认不出就是没有。 */
  targetOfObservation(ref: ExactRef<"observation">): UiTarget | undefined;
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
    /**
     * 模型那条路上的门：谁在要、能等多久、外层想收多紧，以及**落到等人上时停下来等**。
     *
     * 不给就和原来一样——一笔要问的动作准备好就回来，由 App 自己去问、去批、再 perform。
     * 给了就在这里等到人答复：回来的 `effect` 是答复之后的状态。
     */
    readonly gate?: EffectGate;
    /** 等完之后此刻的墙钟——「观察还新鲜吗」要把等人的这段扣掉。不给就不顺延。 */
    readonly clockMs?: () => Promise<number>;
  }): Promise<UiProposal>;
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
    case "download":
      // 落到本机磁盘上。和上面几样同一档。
      return "mutate-local";
    case "upload":
      /*
       * **`mutate-external`，不是 `mutate-local`。**
       *
       * 上传是把本机的字节送出这台机器——归本机那一档的话，一条
       * 「本机随便改」的规则会顺手把外传也放过去，而写规则的人从没
       * 打算允许这件事。
       */
      return "mutate-external";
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
    case "upload":
      /*
       * **路径写全。** 批准这一笔的人要看见送出去的是哪一个文件——
       * 「上传一个文件」这句话里没有他要判断的那件事。
       */
      return `upload ${action.from.join("/")}`;
    case "download":
      return `download to ${action.to.join("/")}`;
  }
}

export function createUiControl(deps: UiControlDeps): UiControl {
  interface Held {
    readonly ref: ExactRef<"ui-target">;
    readonly surface: UiSurface;
    readonly owner: ExactRef<"session"> | undefined;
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
    /**
     * 那一刻这台界面属于谁。**规则是照着它判的。**
     *
     * 和身份分开记，因为两样管的事不同：身份管「还是那一页吗」，
     * scope 管「这一笔该不该被允许」。执行前两样都再核一遍——**核
     * scope 不是重复**：身份是驱动自己定义的不透明串，一台把标签页
     * id 当身份的驱动在跳站之后照样能对上，而那时候人批的那一家已经
     * 不是眼前这一家了。
     */
    readonly scope: string;
  }
  interface Planned {
    readonly seen: Seen;
    readonly action: UiAction;
    /**
     * 等人批准花掉的时间。**那段时间人正看着那一页、批的是写明了的这一件事**，所以新鲜期顺延这么
     * 久；那一页还是不是那一页、还属不属于那一家，执行前照样逐项核。
     */
    waitedMs: number;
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

  const view = (one: Held): UiTarget => ({ ref: one.ref, kind: one.surface.kind, open: one.open, ...(one.owner === undefined ? {} : { owner: one.owner }) });

  return {
    attach(surface, options): UiTarget {
      const entry: Held = { ref: mintRef("ui-target", deps.newId()), surface, owner: options?.owner, open: true };
      targets.set(entry.ref.id, entry);
      return view(entry);
    },

    targetOfObservation(ref): UiTarget | undefined {
      const seen = observations.get(ref.id);
      return seen === undefined ? undefined : view(seen.target);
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
      const identity = await target.surface.identity();
      // **在这一刻定下规则要看的那个值。** 核过形状才收。
      const scope = assertScope(target.surface.kind, await target.surface.scope());
      /*
       * **看也要过规则——「看得见」和「动得了」是两根轴。**
       *
       * 一张桌面截图里可能有另一个窗口的密码框、另一个人的邮件。只
       * gate 动作的话，规则写得出「别点密码管理器」，写不出「别看
       * 密码管理器」——而看一眼就已经把那一屏收进资源库了。
       *
       * 两处和动作那一侧**故意不一样**：
       *
       * 一、**只求值，不准备一笔。** 一次循环里观察很多次，每一次都
       * 进账会把事件账淹掉，而观察本身不改变世界。
       *
       * 二、**没有规则提到它 = 没意见，不是拒绝。** 观察不是副作用，
       * 拿不到「默认拒绝」那一档——那一档是给改变世界的动作的。真按
       * 默认拒绝办，这一册在一条规则都没写的 Runtime 上连看都看不了，
       * 而这不是这一册原来的合同。判据和工具经纪人那边同一条：
       * 「没有哪条规则提到它」是没意见。
       *
       * 明写的拒绝当然算数——这正是新加的那一半。明写的「问一声」也
       * 按拒绝办：这一层不准备一笔，也就产生不了待批，**朝关着的方向
       * 错**，并且把话说清楚。
       */
      const ruled = deps.chain.evaluate({
        kind: "safe-read",
        subject: { what: "surface", surface: target.surface.kind, scope, action: "observe" },
        summary: `Look at this ${target.surface.kind}.`,
        inputFingerprint: `ui-observe:${scope}:${kind}`,
      });
      if (ruled.reason !== "default-deny" && ruled.outcome !== "allow") {
        throw createPrologueError(
          "UI_OBSERVATION_DENIED",
          ruled.outcome === "ask"
            ? "A rule asks before looking at this surface, but observing raises no approval; allow it outright or leave it alone."
            : "A rule forbids looking at this surface; nothing was captured.",
        );
      }
      /*
       * **规则过完了才真的看。**
       *
       * 反过来的话——先拿字节再问规则——那一屏已经被截下来了，拒绝
       * 只是「截了但不给你」。这一册的完成门写的是**次数为零**，而
       * 那一版的次数是一。
       */
      /*
       * **没脱敏器就连截都不截。**
       *
       * 这道门原来排在 `observe()` 后面，于是那一屏已经拍下来了，拒绝
       * 只是「拍了但不给你」——而错误正文写的正是「nothing was
       * captured」。和上面那道规则门同一个道理：**门要在拿字节之前**。
       *
       * 桌面截图里可能有另一个窗口的密码框、另一个人的邮件。SDK 认不
       * 出屏幕上哪一块该盖掉，所以它不假装认得——给一张原图比不给更糟。
       */
      const redact = kind === "screenshot" && policy === "redact" ? deps.redactScreenshot : undefined;
      if (kind === "screenshot" && policy === "redact" && redact === undefined) {
        throw createPrologueError(
          "UI_OBSERVATION_DENIED",
          "Screenshots are set to be redacted but no redactor is installed; nothing was captured.",
        );
      }
      let bytes = await target.surface.observe(kind);
      if (redact !== undefined) {
        bytes = await redact(bytes);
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
      observations.set(observation.ref.id, { observation, target, identity, scope });
      return observation;
    },

    async prepare({ observationRef, action, now, nowMs, gate, clockMs }): Promise<UiProposal> {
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
      const carried = action.what === "upload" ? action.from : action.what === "download" ? action.to : undefined;
      if (carried !== undefined) {
        if (carried.length === 0) {
          throw createPrologueError("UI_ACTION_INVALID", "A file action needs a path.");
        }
        /*
         * **照那张「任何姿态都拒」的表核一遍本机路径。**
         *
         * 这一笔的策略主体是那一家网站，而那张表管的是路径——两者对
         * 不上，于是一次往外传 `~/.ssh/id_rsa` 的上传根本不会问到
         * `.ssh` 那条地板。核的是**同一张表**（`alwaysDenies` 从
         * `effect-policy` 引过来），不是这一册自己再写一份。
         */
        if (alwaysDenies({ what: "path", segments: carried })) {
          throw createPrologueError(
            "UI_ACTION_DENIED",
            "That path is denied in every posture; nothing was prepared and nothing was transferred.",
          );
        }
      }
      const prepared = await deps.chain.prepare(
        {
          kind: kindOf(action),
          /*
           * **主体里有「对谁动手」。**
           *
           * 上一版是 `{ what: "other", label: "ui:browser:pointer" }`：
           * 界面种类加动作种类，说得出「禁止点桌面」，说不出「可以点
           * 浏览器，但别碰网银」——而后者才是人真正想说的那句。而且
           * `other` 走的是前缀匹配，`https://bank.example` 会吃进
           * `https://bank.example.evil.com`。
           */
          subject: {
            what: "surface",
            surface: seen.target.surface.kind,
            scope: seen.scope,
            action: action.what,
          },
          summary: `On this ${seen.target.surface.kind}: ${labelOf(action)}.`,
          /*
           * 内容键里有**那一次观察**。
           *
           * 不算的话，一份在旧画面上批过的点击会被当成同一笔——而那
           * 正是「观察旧了就不得再点」要挡的。
           */
          inputFingerprint: `ui:${seen.observation.ref.id}:${labelOf(action)}${action.what === "text" ? `:${action.body.id}` : ""}`,
          /*
           * **要打的字就是这一笔的审查正文。** 批准的人得看见准确要输入什么——摘要里故意不放正文
           * （它会跟着回执和事件走），所以正文走审查引用，由 App 的审查界面按引用读出来给人看。
           */
          ...(action.what === "text" ? { reviewRef: action.body } : {}),
          ...(gate?.origin === undefined ? {} : { origin: gate.origin }),
          ...(gate?.approvalTtlMs === undefined ? {} : { approvalTtlMs: gate.approvalTtlMs }),
        },
        now,
        gate?.restrict,
      );
      const plan: Planned = { seen, action, waitedMs: 0 };
      planned.set(prepared.ref.id, plan);
      if (prepared.state !== "awaiting-approval" || gate?.awaitApproval === undefined) {
        return { effect: prepared, decision: prepared.decision, observationRef: seen.observation.ref };
      }
      const effect = await gate.awaitApproval(prepared, now);
      if (clockMs !== undefined) plan.waitedMs = Math.max(0, (await clockMs()) - nowMs);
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
            if (nowMs >= held.seen.observation.expiresAtMs + held.waitedMs) {
              return false;
            }
            try {
              if ((await held.seen.target.surface.identity()) !== held.seen.identity) {
                return false;
              }
              /*
               * **scope 也再核一遍。**
               *
               * 不是重复：身份是驱动自己定义的不透明串，一台拿标签页
               * id 当身份的驱动在跳站之后照样对得上——而那时候人批的
               * 那一家已经不是眼前这一家了。规则是照着 scope 判的，
               * 判过之后它就不许再变。
               */
              return (await held.seen.target.surface.scope()) === held.seen.scope;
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
