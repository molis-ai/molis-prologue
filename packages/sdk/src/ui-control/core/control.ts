import {
  alwaysDenies,
  assertScope,
  DESKTOP_NO_APP_SCOPE,
  type Effect,
  type EffectChain,
  type EffectGate,
  type EffectKind,
  type EffectState,
  type PolicyDecision,
  type SurfaceKind,
} from "../../effect-policy/core/index.js";
import {
  createPrologueError,
  isPrologueError,
  mintRef,
  type ClockReading,
  type ExactRef,
  type PrologueError,
} from "../../kernel/core/index.js";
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

/**
 * 还没有目标应用的桌面界面报的 scope。**定义在 `effect-policy`**（和 `assertScope` 同一个理由），
 * 这里只是把同一个名字露出去，驱动照它报。
 */
export { DESKTOP_NO_APP_SCOPE };

export type ObservationKind = "dom" | "accessibility-tree" | "screenshot" | "window-metadata";

/**
 * 有类型的动作。**不是一段脚本**——脚本没法归档，也没法给人看。
 *
 * 坐标在**驱动观察给出的那个坐标系里**：浏览器是页面视口，桌面由驱动说（例如屏幕上的点）。
 * 这一册不换算坐标，只要求同一台界面的观察和动作说的是同一套。
 */
export type UiAction =
  /** 单击、双击、右键都是它：`button` 加 `clicks`。 */
  | Readonly<{
      what: "pointer";
      x: number;
      y: number;
      button: "left" | "right" | "middle";
      clicks: number;
      /**
       * 辅助功能树上的节点标识。有它时，落点由驱动在注入前按当时的树重算；
       * `x` / `y` 不是落点。没有它时仍按坐标点。
       */
      node?: string;
    }>
  /**
   * 在 (x, y) 处滚 `dx` / `dy` 个点。**正的 `dy` 是「往下看更多」**，正的 `dx` 是「往右看更多」——
   * 说的是人想看到什么，不是滚轮往哪边转（那在各平台上相反，而且跟着「自然滚动」设置变）。
   */
  | Readonly<{ what: "scroll"; x: number; y: number; dx: number; dy: number }>
  /**
   * 从 (x, y) 按下，拖到 (toX, toY) 松开。**两端都必须落在目标应用里**——那是驱动的义务：
   * 一次拖出目标应用的拖动是把东西交给另一个应用（把文件拖进废纸篓、把一段字拖进别人的
   * 聊天框），驱动在动手之前按 `outside-target` 拒。
   */
  | Readonly<{ what: "drag"; x: number; y: number; toX: number; toY: number }>
  /** 把指针移到 (x, y)，什么都不按。人看得见指针在动，悬停菜单、提示会弹出来。 */
  | Readonly<{ what: "hover"; x: number; y: number }>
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
  | Readonly<{ what: "download"; to: readonly string[] }>
  /**
   * **桌面：** 让这台界面以 `app` 这个应用为目标，没开就打开它。`app` 是稳定的应用身份，
   * 和桌面 scope 同一种形状（macOS 的 bundle id、Windows 的 AUMID……）。
   *
   * **这一笔的策略主体按要切过去的那个应用判**，不按眼下这一个——否则一条「别碰钥匙串」的
   * 规则拦不住「切进钥匙串」，一次对 A 的批准也会顺手放过「切到 B」。切过之后，之前的观察
   * 一律不作数。
   *
   * 浏览器上没有这一种：浏览器的 scope 是 origin，「切到某个应用」在它上面说不出主体，所以
   * 这一册当场拒，不交给驱动。
   */
  | Readonly<{ what: "app"; app: string }>
  /**
   * **桌面：** 在目标应用的菜单里按标题路径选一项，例如 `["文件", "导出为 PDF…"]`。
   * 照标题选，不照坐标点——菜单栏的位置随屏幕和语言变，标题就是人读的那一句。
   */
  | Readonly<{ what: "menu"; path: readonly string[] }>;

/**
 * 驱动说「现在不行」的理由。**闭集**，而且每一种模型该怎么办都不一样。
 *
 * - `driver-unavailable`：驱动或它的辅助进程没在跑，或者缺一项系统权限（辅助功能、录屏）。
 * - `person-present`：人正在用鼠标键盘，或者人把电脑拿回去了。注入事件就是跟人抢鼠标。
 * - `screen-locked`：屏幕锁着、屏保开着，或者人不在这台机器的控制台前。**动作归
 *   `user-visible` 的前提是有人在看**——锁着的时候那句话不成立，而键盘事件会打进锁屏的密码框。
 * - `outside-target`：这一下会落在目标应用之外——落点被别的窗口盖着、拖出了这个应用、
 *   还没有目标应用就要点。
 */
export type SurfaceRefusalReason = "driver-unavailable" | "person-present" | "screen-locked" | "outside-target";

const REFUSAL_REASONS: ReadonlySet<string> = new Set<SurfaceRefusalReason>([
  "driver-unavailable",
  "person-present",
  "screen-locked",
  "outside-target",
]);

/** 给 App 看的那一句。**固定文本**——驱动自己的话不跟着走，里面可能有路径和窗口标题。 */
const REFUSAL_MESSAGES: Readonly<Record<SurfaceRefusalReason, string>> = {
  "driver-unavailable":
    "The interface driver is not available right now (not running, or missing a system permission)",
  "person-present": "The person is using the computer right now",
  "screen-locked": "The screen is locked or nobody is at the console",
  "outside-target": "That action would land outside the application this surface targets",
};

/** 驱动说「现在不行」时抛的那个错误。`code` 固定，理由在 `reason` 上。 */
export interface SurfaceRefusal extends PrologueError {
  readonly code: "UI_SURFACE_REFUSED";
  readonly reason: SurfaceRefusalReason;
  /**
   * 可能已经落了一部分：例如一次拖动按下之后人动了鼠标。**这一笔进对账**，不当成没发生，
   * 也不自动再来一次。
   */
  readonly partial: boolean;
}

/**
 * 造一个有类型的拒绝。**驱动在 `observe` / `perform` 中途发现不能再动时抛它**——例如两次
 * 注入的事件之间人动了鼠标。一下都还没落到界面上就不给 `partial`；可能已落了一部分就给
 * `partial: true`，那一笔进对账。
 */
export function createSurfaceRefusal(
  reason: SurfaceRefusalReason,
  options?: { readonly partial?: boolean },
): SurfaceRefusal {
  if (!REFUSAL_REASONS.has(reason)) {
    throw createPrologueError("UI_ACTION_INVALID", "That is not one of the surface refusal reasons.");
  }
  const partial = options?.partial === true;
  const error = createPrologueError(
    "UI_SURFACE_REFUSED",
    `${REFUSAL_MESSAGES[reason]}; ${partial ? "part of that action may already have happened" : "nothing was done"}.`,
  );
  Object.defineProperties(error, {
    reason: { value: reason, enumerable: true },
    partial: { value: partial, enumerable: true },
  });
  return error as SurfaceRefusal;
}

/** 这个错误是不是一次拒绝；是就回它，不是（或理由认不出）就是 `undefined`。 */
export function surfaceRefusalOf(error: unknown): SurfaceRefusal | undefined {
  if (!isPrologueError(error) || error.code !== "UI_SURFACE_REFUSED") return undefined;
  const reason = (error as { reason?: unknown }).reason;
  return typeof reason === "string" && REFUSAL_REASONS.has(reason) ? (error as SurfaceRefusal) : undefined;
}

/** 驱动对「现在能用吗」的回答。 */
export type UiReadiness = "ready" | SurfaceRefusalReason;

/** 驱动对「这一下做了收不回吗」的回答。 */
export interface UiAssessment {
  /** 发送、付款、删除、提交这一类：做了就收不回。 */
  readonly irreversible: boolean;
  /** 一句话说为什么，例如按钮上写的字。**有界、单行**，进摘要之前这一册再脱一遍。 */
  readonly why?: string;
}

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
 *
 * **桌面驱动一次只对一个应用。** 它有一个目标应用：`scope()` 报它的身份（还没有目标时报
 * `DESKTOP_NO_APP_SCOPE`），`observe` 只看它自己的窗口，`perform` 只落在它的窗口里。驱动
 * 的几条义务，这一册判不了屏幕上哪块归谁，所以写在这里：
 *
 * - 落点被别的应用的窗口盖着、拖动的任一端不在目标应用里、还没有目标应用就要点——**动手
 *   之前**抛 `createSurfaceRefusal("outside-target")`。
 * - `{ what: "app" }`：它要激活的那个应用报出来的身份必须**正好等于** `action.app`；大小写
 *   或别名对不上就拒，不替模型猜。规则是精确比的，替它猜等于让一个换了大小写的身份绕过
 *   写好的拒绝。
 * - `{ what: "navigate" }` 在桌面上由驱动拒；`{ what: "menu" }` 在浏览器上由驱动拒。
 * - 注入多个事件的动作（拖动、组合键、打字），**每个事件之前**都要再确认人没有接手、屏幕
 *   没锁；中途发现了就抛 `createSurfaceRefusal(reason, { partial: true })`。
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
  /**
   * 真的动一下。**只在过完那条门之后被叫到。**
   *
   * 回 `{ image }` 表示这一步的树不够，附上目标窗口的一张 PNG，下一轮模型调用只在这一步的工具结果里看见它。
   * 不回、或回 `void`，就是没有图。不是每一步都给图。
   */
  perform(action: UiAction): Promise<void | UiActPicture>;
  /** 关掉。**关掉之后动作次数必须为零。** */
  close(): Promise<void>;
  /**
   * 现在能用吗；不能用是哪一种。**可选**——不给就是一直能用（浏览器驱动多半如此）。
   *
   * 这一册在**拿字节之前**问一次（排在规则那道门后面）、在**动手之前**和另外几样（开着、新鲜、
   * 没切过应用、那一页、那一家）一起再问一次——只有这两处碰屏幕；准备不问。一时的「锁着」
   * 「人在用」不该盖掉一条长期的拒绝。答「不行」时字节数和动作数都是零，理由进回执。答不上来
   * （抛了、答了闭集外的东西）按 `driver-unavailable` 办。`identity()` / `scope()` 答不上来时
   * 也可以直接抛一个拒绝说为什么。
   *
   * 刚在 App 的窗口里点了「允许」的那一下是人在**交还**电脑，不是人在用——驱动可以等一个有
   * 界的片刻让输入安静下来再答，而不是把那一下读成 `person-present`。
   */
  readiness?(): Promise<UiReadiness>;
  /**
   * 这一下做了收不回吗：发送、付款、删除、提交——例如点一个写着「发送」的按钮、按
   * `cmd+return`。**可选**。准备时、进副作用链之前问；说收不回的那一笔归 `mutate-external`，
   * 摘要里写着收不回。
   *
   * 答不上来（抛了、答得不成形）**按收不回办**：那样多问一次人；直接拒的话，一个时灵时不灵
   * 的判断器会把整台界面拖成不可用。
   */
  assess?(action: UiAction): Promise<UiAssessment>;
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

/** 这一步要给模型的一张窗口图。只有树不够时驱动才回它。 */
export interface UiActPicture {
  readonly image: Uint8Array;
}

export interface UiReceipt {
  readonly effectRef: ExactRef<"effect">;
  readonly state: EffectState;
  /** 真的动了几次。**过期、被拒、关掉之后都是零。** */
  readonly actions: number;
  readonly why: string | undefined;
  /**
   * 驱动说「现在不行」的理由，**机器可读**。不是拒绝就没有这一项。
   *
   * 有它的回执永远不是 `completed`；可能已落了一部分的那一笔是 `reconcile-required`。
   * **不自动重试**——人在用、锁着屏，再试一次也只是再跟人抢一次。
   */
  readonly refused?: SurfaceRefusalReason;
  /**
   * 这一步之后要给模型的一张 PNG。没有就是这一步不给图。
   * 字节只活到工具结果把它放进资源；不进事件账正文。
   */
  readonly modelImage?: Uint8Array;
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
   * **绑那次观察**，归档过门（改本机 / 人看得见 / 改外部；驱动说收不回的归改外部）。这一步
   * 目标界面动作次数为零。观察之后切过应用就不准备，抛出来。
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
   * 执行前再核：没放弃、目标还开着、观察还新鲜、观察之后没切过应用、驱动现在能用、那一页还是
   * 那一页、还属于刚才那一家。任何一样对不上，动作次数为零；驱动说不行的，理由在回执的
   * `refused` 上。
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
    case "scroll":
      /*
       * 滚动看起来只是「往下看」，**但它改得了值**：指针底下是一个滑块、一个数字框、一个
       * 下拉菜单时，滚一下就是改一下；无限滚动的页面滚到底会去拉下一页。归只读或「只是人
       * 看得见」的话，一条「让它随便看」的规则就把这些也放过去了。
       */
      return "mutate-local";
    case "drag":
      // 拖动是在搬东西：挪文件、重排、选中一段再拖走。和点击同一档。
      return "mutate-local";
    case "menu":
      // 菜单项什么都可能是：存储、删除、退出。和点击同一档；收不回的那几项由驱动说。
      return "mutate-local";
    case "app":
      /*
       * 切应用会**启动**一个应用（它开起来就在跑它自己的代码、恢复它自己的窗口），也会把
       * 人眼前的那个应用换掉。这是在改这台机器的状态，不是「人看得见」那一档。
       */
      return "mutate-local";
    case "hover":
      /*
       * 移指针什么都不提交——提交要靠点或按键，那几样各自过门。但**人看得见**：指针在他
       * 的屏幕上动，悬停菜单和提示会弹出来。和 `wait` 一样它仍然过门，不留一种能不过门的
       * 动作。
       */
      return "user-visible";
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

/** `void` 是没有图。有图就必须是一张字节，别的形状停在这一步，不改成每步都发图。 */
function actPicture(acted: void | UiActPicture): Uint8Array | undefined {
  if (acted === undefined) return undefined;
  if (typeof acted === "object" && acted.image instanceof Uint8Array) return acted.image;
  throw createPrologueError(
    "RESOURCE_PARSE_FAILED",
    "This step returned a picture that is not one window image, so nothing was sent on.",
  );
}

function labelOf(action: UiAction): string {
  switch (action.what) {
    case "pointer":
      return action.node === undefined
        ? `click (${String(action.clicks)}×${action.button}) at ${String(action.x)},${String(action.y)}`
        : `click node ${action.node} (${String(action.clicks)}×${action.button}); the point is read from the tree at injection`;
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
    case "scroll":
      return `scroll by (${String(action.dx)}, ${String(action.dy)}) points at ${String(action.x)},${String(action.y)}`;
    case "drag":
      // **两端都写。** 「拖一下」里没有人要判断的那件事——拖到哪儿去了才是。
      return `drag from ${String(action.x)},${String(action.y)} to ${String(action.toX)},${String(action.toY)}`;
    case "hover":
      return `move the pointer to ${String(action.x)},${String(action.y)}`;
    case "app":
      // **写哪一个应用。** 「切换应用」这句话里没有人要判断的那件事。
      return `switch to application ${action.app} (launching it if needed)`;
    case "menu":
      return `choose menu ${action.path.join(" > ")}`;
  }
}

/** 菜单路径最多几层、每层最多多长。进摘要和指纹的东西不该是一整篇。 */
const MAX_MENU_DEPTH = 8;
const MAX_MENU_TITLE_CHARS = 200;

const finite = (...values: readonly number[]): boolean => values.every((one) => typeof one === "number" && Number.isFinite(one));

/**
 * 动作本身成不成立。**准备之前当场判**，动作次数为零、链上不留一笔。
 *
 * 公开入口上的 App 和工具那条路上的模型都从这里过，所以形状只判这一处——工具那一层另外再
 * 收一道给模型看的上限。
 */
function assertActionShape(action: UiAction, surface: SurfaceKind): void {
  const bad = (message: string): never => {
    throw createPrologueError("UI_ACTION_INVALID", message);
  };
  switch (action.what) {
    case "wait":
      if (!Number.isFinite(action.ms) || action.ms < 0) bad("A wait needs a non-negative number of milliseconds.");
      return;
    case "pointer":
      if (!finite(action.x, action.y)) bad("A pointer action needs finite coordinates.");
      if (!Number.isInteger(action.clicks) || action.clicks < 1) bad("A pointer action needs a whole number of clicks, at least one.");
      return;
    case "hover":
      if (!finite(action.x, action.y)) bad("A hover needs finite coordinates.");
      return;
    case "scroll":
      if (!finite(action.x, action.y, action.dx, action.dy)) bad("A scroll needs finite coordinates and amounts.");
      if (action.dx === 0 && action.dy === 0) bad("A scroll needs a nonzero amount.");
      return;
    case "drag":
      if (!finite(action.x, action.y, action.toX, action.toY)) bad("A drag needs finite coordinates for both ends.");
      return;
    case "app":
      /*
       * **浏览器上没有这一种。** 它的 scope 是 origin，「切到某个应用」在它上面说不出策略主体；
       * 交给驱动去拒的话，那一笔已经按一个说不清的主体过过门了。
       */
      if (surface !== "desktop") bad("Switching applications is a desktop action; this surface has no applications to switch to.");
      if (typeof action.app !== "string") bad("An app switch needs the application's identity.");
      if (action.app === DESKTOP_NO_APP_SCOPE) bad("An app switch needs a real application, not the no-application scope.");
      // 和桌面 scope 同一种形状、同一处校验：它就是切过去之后的 scope。
      assertScope("desktop", action.app);
      return;
    case "menu":
      if (
        !Array.isArray(action.path) ||
        action.path.length === 0 ||
        action.path.length > MAX_MENU_DEPTH ||
        action.path.some(
          (title) =>
            typeof title !== "string" ||
            title.trim().length === 0 ||
            title.length > MAX_MENU_TITLE_CHARS ||
            /\p{Cc}/u.test(title),
        )
      ) {
        bad(`A menu choice needs a path of 1 to ${String(MAX_MENU_DEPTH)} nonempty titles of at most ${String(MAX_MENU_TITLE_CHARS)} characters.`);
      }
      return;
    case "upload":
    case "download": {
      const carried = action.what === "upload" ? action.from : action.to;
      if (carried.length === 0) bad("A file action needs a path.");
      return;
    }
    case "key":
    case "text":
    case "navigate":
      return;
  }
}

/** 驱动对「现在能用吗」的回答。**答不上来按 `driver-unavailable` 办**——朝关着的方向错。 */
async function readinessOf(surface: UiSurface): Promise<UiReadiness> {
  if (surface.readiness === undefined) return "ready";
  try {
    const said: unknown = await surface.readiness();
    return said === "ready" || (typeof said === "string" && REFUSAL_REASONS.has(said))
      ? (said as UiReadiness)
      : "driver-unavailable";
  } catch (error) {
    return surfaceRefusalOf(error)?.reason ?? "driver-unavailable";
  }
}

/**
 * 驱动对「这一下做了收不回吗」的回答。**答不上来按收不回办。**
 *
 * 朝关着的方向错，但不是直接拒：按收不回办是多问一次人；直接拒的话，一个时灵时不灵的判断
 * 器会把整台界面拖成不可用，而 App 会因此干脆不装它。
 */
async function assessmentOf(
  surface: UiSurface,
  action: UiAction,
): Promise<{ readonly irreversible: boolean; readonly why: string | undefined }> {
  if (surface.assess === undefined) return { irreversible: false, why: undefined };
  let said: unknown;
  try {
    said = await surface.assess(action);
  } catch {
    return { irreversible: true, why: "the driver could not tell whether this can be undone" };
  }
  const answer = said as { irreversible?: unknown; why?: unknown } | null | undefined;
  if (typeof answer !== "object" || answer === null || typeof answer.irreversible !== "boolean") {
    return { irreversible: true, why: "the driver gave no usable answer about whether this can be undone" };
  }
  if (!answer.irreversible) return { irreversible: false, why: undefined };
  /*
   * 理由多半是屏幕上的字（按钮上写的「发送」）——**屏幕上的东西不可信**，所以脱一遍、压成
   * 一行、截短，再进摘要。它只能把这一笔往严里推，推不松。
   */
  const why =
    typeof answer.why === "string" ? redactSurfaceError(answer.why).replace(/\s+/g, " ").trim().slice(0, 120) : "";
  return { irreversible: true, why: why.length > 0 ? why : undefined };
}

export function createUiControl(deps: UiControlDeps): UiControl {
  interface Held {
    readonly ref: ExactRef<"ui-target">;
    readonly surface: UiSurface;
    readonly owner: ExactRef<"session"> | undefined;
    open: boolean;
    /**
     * 这台界面**切过几次应用**。每次派出一笔 `app` 就加一。
     *
     * 观察时记下那一刻的数，准备和执行前对一遍：对不上就是切过了，之前的观察不作数。**这一册
     * 自己记**，不靠驱动的身份变没变——一台切回同一个应用、身份没动的驱动照样拦得住。
     */
    epoch: number;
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
    /** 观察那一刻这台界面切过几次应用。见 `Held.epoch`。 */
    readonly epoch: number;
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
      const entry: Held = { ref: mintRef("ui-target", deps.newId()), surface, owner: options?.owner, open: true, epoch: 0 };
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
      const epoch = target.epoch;
      let identity: string;
      let reported: string;
      try {
        identity = await target.surface.identity();
        reported = await target.surface.scope();
      } catch (error) {
        // 驱动连「这一窗属于谁」都答不上来时可以直接说为什么（例如辅助进程没在跑）。
        const refusal = surfaceRefusalOf(error);
        if (refusal !== undefined) throw createSurfaceRefusal(refusal.reason);
        throw error;
      }
      // **在这一刻定下规则要看的那个值。** 核过形状才收。
      const scope = assertScope(target.surface.kind, reported);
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
      /*
       * **驱动现在能用吗——不能用就一个字节都不拿。**
       *
       * 锁着屏的时候截下来的是锁屏，人在用的时候截下来的是他正在打的字。排在规则那道门**后面**：
       * 一时的「锁着」「人在用」不该盖掉一条长期的「别看」——人回来一看，得知道的是「这个应用
       * 你本来就不许看」，而不是「刚才锁屏了」。两道门都在拿字节之前。
       */
      const ready = await readinessOf(target.surface);
      if (ready !== "ready") {
        throw createSurfaceRefusal(ready);
      }
      let bytes: Uint8Array;
      try {
        bytes = await target.surface.observe(kind);
      } catch (error) {
        /*
         * 驱动拍到一半发现锁屏了、人接手了：**照原理由报，但用这一册自己的话**——驱动的原话
         * 里可能有窗口标题和路径。不是拒绝的错误照原样往上走，和原来一样。
         */
        const refusal = surfaceRefusalOf(error);
        if (refusal !== undefined) throw createSurfaceRefusal(refusal.reason);
        throw error;
      }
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
      observations.set(observation.ref.id, { observation, target, identity, scope, epoch });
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
      if (seen.epoch !== seen.target.epoch) {
        /*
         * **切过应用之后，之前的观察连提案都不给。** 那一眼看的是另一个应用的窗口，照着它算出
         * 来的坐标落在现在这个应用的哪儿，谁都说不清。
         */
        throw createPrologueError(
          "UI_OBSERVATION_STALE",
          "This surface switched applications after that observation; observe again before preparing an action.",
        );
      }
      assertActionShape(action, seen.target.surface.kind);
      const carried = action.what === "upload" ? action.from : action.what === "download" ? action.to : undefined;
      if (carried !== undefined) {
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
      /*
       * **准备不问驱动现在能不能用。** 准备不碰屏幕：它只是判这一笔该不该做、把它摆到人面前。
       * 在这里问的话，一时的「人在用」「锁着」会盖掉一条长期的拒绝——锁屏的时候规则说「别碰
       * 钥匙串」就再也说不出来了。能不能用在拿字节之前和动手之前问，那两处才碰屏幕。
       */
      /*
       * **做了收不回吗——在进链之前问。** 说收不回的那一笔归 `mutate-external`：一条「这个应用
       * 里本机改动都不用问」的批准，写的人想的是「可以帮我改改草稿」，不是「可以替我发出去」。
       */
      const assessed = await assessmentOf(seen.target.surface, action);
      const label = labelOf(action);
      /*
       * **切应用那一笔按要切过去的那个应用判。**
       *
       * 按眼下这一个判的话，一条「别碰钥匙串」的规则只拦得住「已经在钥匙串里了」之后的每一
       * 下，拦不住「切进钥匙串」这一下；而一次对 A 的批准（最窄那条也带着 A）会顺手放过
       * 「从 A 切到 B」。形状在上面 `assertActionShape` 里已经照桌面 scope 核过。
       */
      const scope = action.what === "app" ? action.app : seen.scope;
      const prepared = await deps.chain.prepare(
        {
          kind: assessed.irreversible ? "mutate-external" : kindOf(action),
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
            scope,
            action: action.what,
          },
          summary: assessed.irreversible
            ? `On this ${seen.target.surface.kind}: ${label}. IRREVERSIBLE${assessed.why === undefined ? "" : ` (${assessed.why})`}: this cannot be undone.`
            : `On this ${seen.target.surface.kind}: ${label}.`,
          /*
           * 内容键里有**那一次观察**。
           *
           * 不算的话，一份在旧画面上批过的点击会被当成同一笔——而那
           * 正是「观察旧了就不得再点」要挡的。
           */
          inputFingerprint: `ui:${seen.observation.ref.id}:${label}${action.what === "text" ? `:${action.body.id}` : ""}`,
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
      let modelImage: Uint8Array | undefined;
      /*
       * 驱动说「现在不行」的理由。**执行前那一问和中途抛出来的都记在这儿**，回执上照实报——
       * 「人在用」和「失败了」是模型要分开对待的两件事。
       */
      let refused: { readonly reason: SurfaceRefusalReason; readonly partial: boolean } | undefined;
      try {
        const receipt = await deps.chain.dispatch(effectRef, {
          recheck: async (): Promise<boolean> => {
            /*
             * 执行前再核：没放弃、开着、新鲜、没切过应用、驱动能用、那一页、那一家。
             *
             * 任何一样对不上就不动手，链会把它标成失败，动作次数为零。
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
            if (held.seen.epoch !== held.seen.target.epoch) {
              /*
               * **观察之后切过应用。** 准备时还没切，等人批的那段时间里另一笔 `app` 派出去了——
               * 那一眼看的是另一个应用的窗口。
               */
              return false;
            }
            /*
             * **驱动现在能用吗。** 准备时问过一次，可那之后人可能等了一分钟才批——这中间他可能
             * 锁了屏、拿回了鼠标。这一问排在身份和 scope 前面：驱动没在跑的时候那两样也答不上来，
             * 而「驱动不可用」比「对不上」说得清。
             */
            const ready = await readinessOf(held.seen.target.surface);
            if (ready !== "ready") {
              refused = { reason: ready, partial: false };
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
            } catch (error) {
              const refusal = surfaceRefusalOf(error);
              if (refusal !== undefined) refused = { reason: refusal.reason, partial: false };
              return false;
            }
          },
          run: async (): Promise<void> => {
            if (held.action.what === "app") {
              /*
               * **派出切应用就算切过。** 在叫驱动之前加：一次抛了错的切换也可能已经把前台换掉了，
               * 朝关着的方向错——之前的观察一律不作数，模型再看一眼就是了。
               */
              held.seen.target.epoch += 1;
            }
            try {
              const acted = await held.seen.target.surface.perform(held.action);
              modelImage = actPicture(acted);
            } catch (error) {
              const refusal = surfaceRefusalOf(error);
              if (refusal === undefined) throw error;
              refused = { reason: refusal.reason, partial: refusal.partial };
              /*
               * **中途拒、可能已落了一部分的那一笔进对账**：它不是「明确没发生」，也不能「再来
               * 一次」——拖动按下了一半，再拖一次就是另一件事。一下都没落的就是一次失败。
               */
              throw refusal.partial
                ? createPrologueError(
                    "EFFECT_RECONCILE_REQUIRED",
                    "The surface refused part-way through; part of that action may already have happened.",
                  )
                : createSurfaceRefusal(refusal.reason);
            }
            actions += 1;
          },
        });
        return { effectRef, state: receipt.state, actions, why: undefined, ...(modelImage === undefined ? {} : { modelImage }) };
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
          /*
           * 拒绝用这一册自己的话说（驱动的原话里可能有窗口标题和路径）；别的错误照原来，驱动
           * 那边说的话**脱一遍再走**——它可能带着地址栏和本机路径。
           */
          why:
            refused === undefined
              ? redactSurfaceError(error)
              : createSurfaceRefusal(refused.reason, { partial: refused.partial }).safeMessage,
          ...(refused === undefined ? {} : { refused: refused.reason }),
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
