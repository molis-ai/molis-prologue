import {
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
  redactPublicText,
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
   * **浏览器：** 这一页从现在起按 `width` 个点宽来排，`mobile` 是照手机的样子排。高度、像素密度归驱动。
   *
   * 排版换了，坐标就全变了，所以换过之后之前的观察一律不作数，和切应用一样。桌面上没有这一种。
   */
  | Readonly<{ what: "viewport"; width: number; mobile: boolean }>
  /**
   * 把本机一个文件交给这台界面。**按段存**，和策略里的路径同一种形状。
   *
   * 它在闭集里的理由和 `wait` 那条一样，但更要紧：一台能上传的驱动
   * 要是没有一种**说得出口**的动作，它只会把上传伪装成点一下文件
   * 选择框——于是这一笔在账上是「点击」，而实际发生的是**把仓库送
   * 出去**。归 `external_send` 也是这个道理。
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
 * - `screen-locked`：屏幕锁着、屏保开着，或者人不在这台机器的控制台前。**界面动作的
 *   前提是有人在看**——锁着的时候那句话不成立，而键盘事件会打进锁屏的密码框。
 * - `outside-target`：这一下会落在目标应用之外——落点被别的窗口盖着、拖出了这个应用、
 *   还没有目标应用就要点。
 * - `capture-password`：截屏/观察画面里出现了未遮罩的密码框，拒绝把画面交出去。
 */
export type SurfaceRefusalReason =
  | "driver-unavailable"
  | "person-present"
  | "screen-locked"
  | "outside-target"
  | "capture-password";

const REFUSAL_REASONS: ReadonlySet<string> = new Set<SurfaceRefusalReason>([
  "driver-unavailable",
  "person-present",
  "screen-locked",
  "outside-target",
  "capture-password",
]);

/** 给 App 看的那一句。**固定文本**——驱动自己的话不跟着走，里面可能有路径和窗口标题。 */
const REFUSAL_MESSAGES: Readonly<Record<SurfaceRefusalReason, string>> = {
  "driver-unavailable":
    "The interface driver is not available right now (not running, or missing a system permission)",
  "person-present": "The person is using the computer right now",
  "screen-locked": "The screen is locked or nobody is at the console",
  "outside-target": "That action would land outside the application this surface targets",
  "capture-password": "An unmasked password field is visible in the capture",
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

/** 广告投放与点击追踪那几个查询参数：只说「从哪儿点进来的」，不改那一页是哪一页。 */
const TRACKING_PARAM = /^(?:utm_[a-z0-9_]+|gclid|gbraid|wbraid|dclid|fbclid|msclkid|yclid|twclid|igshid|mc_cid|mc_eid|_ga|_gl)$/i;

/**
 * 浏览器上那一刻的页面身份**只用来比**，比的时候只放过追踪参数（`utm_*`、`gclid`……）：它们只说「从哪儿点进来的」。
 * 别的照原文比——`?page=1` 和 `?page=2` 是两页，片段（`#…`）也一律照原文：单页应用常拿它当路由（`#inbox`、`#/sent`），
 * 认不出哪段只是锚点。身份不是 http(s) 地址（驱动拿标签页 id 之类当身份）、或者是桌面，一律原文比。
 * 只在这一册自己比的时候用；交给驱动的 `UiExpectedTarget.identity` 仍是原文。
 */
export function sameIdentity(surface: SurfaceKind, seen: string, now: string): boolean {
  if (seen === now) return true;
  if (surface !== "browser") return false;
  const pageOf = (raw: string): string | undefined => {
    if (!URL.canParse(raw)) return undefined;
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    if (url.search !== "") {
      // 两边同一种写法重排一遍：只删了一边的参数时，剩下那几个的编码不会因此对不上。
      url.search = new URLSearchParams([...url.searchParams].filter(([name]) => !TRACKING_PARAM.test(name))).toString();
    }
    return url.href;
  };
  const before = pageOf(seen);
  return before !== undefined && before === pageOf(now);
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
  /**
   * 截图超了字节上限、整张按整数倍缩小过时，那个倍数：图上的坐标乘它才是界面坐标。没缩过就没有这一项。
   */
  readonly shrunkBy?: number;
}

/** Frozen original observation facts. Trusted in-process only; never serialize identity, scope or the guard. */
export interface UiExpectedTarget {
  readonly identity: string;
  readonly scope: string;
  /** Checks this exact call's target epoch and cancellation. Drivers call it at every final read/input fence. */
  assertCurrent(): void;
}

/** An existing pending plan's target, for the trusted approval adapter; not a new permission. */
export interface UiReviewTarget {
  readonly targetRef: ExactRef<"ui-target">;
  readonly expected: UiExpectedTarget;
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
  /** Original in-process authority, checked synchronously at the existing read/write/dispatch fences. Never return a promise. */
  assertCurrent?(): void;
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
  observe(kind: ObservationKind, expected: UiExpectedTarget): Promise<Uint8Array>;
  /**
   * 来看的这一跑，它此刻的模型收不收图。回 `true`，`surface-observe` 的截图（脱敏、缩小之后的那一份）就附在那次工具结果里；
   * 不给、回别的、抛错，模型都只拿到引用。哪个模型看得了图只有 App 知道：发给看不了的，那次请求会被对方拒掉。一台界面
   * 它的子会话也能看，用的可能是另一个模型，所以说明是谁在看。
   */
  showsModel?(asking: { readonly session?: string; readonly run?: string }): boolean;
  /**
   * 真的动一下。**只在过完那条门之后被叫到。**
   *
   * 回 `{ image }` 表示这一步的树不够，附上目标窗口的一张 PNG，下一轮模型调用只在这一步的工具结果里看见它。
   * 不回、或回 `void`，就是没有图。不是每一步都给图。
   *
   * **做不了的动作必须抛错**（例如驱动还不会 `viewport`），不能不做也照常返回：返回就是做成了，模型会照着去看。
   */
  perform(action: UiAction, expected: UiExpectedTarget): Promise<void | UiActPicture>;
  /** 关掉。之后动作次数为零；失败后的显式清理可重试，只清理原目标。成功关闭不再重复调用。 */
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
   * `cmd+return`。**可选**。准备时、进副作用链之前问；说收不回的那一笔归 `external_send`，
   * 摘要里写着收不回。
   *
   * 答不上来（抛了、答得不成形）**按收不回办**：那样多问一次人；直接拒的话，一个时灵时不灵
   * 的判断器会把整台界面拖成不可用。
   */
  assess?(action: UiAction, expected: UiExpectedTarget): Promise<UiAssessment>;
}

/** Internal shared check for driver authority and the public system-tool constructor's captured guard. */
export function assertSurfaceAuthority(check: (() => void) | undefined): void {
  const result: unknown = check?.();
  if (result !== null && (typeof result === "object" || typeof result === "function") && "then" in result && typeof result.then === "function") {
    void Promise.resolve(result).catch(() => undefined);
    throw createPrologueError("UI_TARGET_UNAVAILABLE", "The original interface authority check must be synchronous.");
  }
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
  /**
   * 一次观察新鲜多久。缺省两分钟：模型看一眼、想一想、再点，常常不止十秒；新鲜期只管「旧到不该再照着点」，
   * 页面跳走、切过应用另有两样核，不靠它兜。等人批的那一段不算在里头。
   */
  readonly observationTtlMs: number;
  /**
   * 一次观察最多多少字节。文字类超了整份失败，不给半份；PNG 截图超了先按整数倍缩小到放得下（见
   * `fitScreenshot`），缩不下（不是认得出的 PNG、解开之后超过物理上限）才整份失败。
   */
  readonly maxObservationBytes: number;
}

export const DEFAULT_UI_LIMITS: UiLimits = Object.freeze({
  observationTtlMs: 120_000,
  // The resource store owns capacity. A second size limit only applies when requested.
  maxObservationBytes: Number.POSITIVE_INFINITY,
});

/**
 * 截图怎么办。
 *
 * **默认脱敏。** 桌面截图里可能有另一个窗口的密码框、另一个人的邮件。
 * 没装脱敏器就照实不可用——给一张原图比不给更糟。
 */
export type ScreenshotPolicy = "redact" | "allow-raw";

export interface UiControlDeps {
  readonly chain: EffectChain;
  readonly store: Pick<ResourceStore, "stage">;
  readonly newId: () => string;
  readonly limits?: UiLimits;
  /** 截图策略。**不给就是脱敏。** */
  readonly screenshots?: ScreenshotPolicy;
  /**
   * 截图脱敏器。**App 或插件提供**——SDK 认不出屏幕上哪一块是密码框。
   *
   * 策略是 `redact` 而这个没装：截图**明确不可用**，不是悄悄给原图。
   *
   * **遮罩必须是不透明的覆盖**（把那几个点的颜色换掉、透明度拉满），不能只把透明度调成零：超界截图在脱敏之后
   * 会被缩小，一张只靠透明藏住的底色在别的读法里照样看得见。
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
  /** Exact original pending effect only. Closed, detached, stale, cancelled or non-awaiting plans return undefined. */
  reviewTarget(effectRef: ExactRef<"effect">): UiReviewTarget | undefined;
  /**
   * 看一眼。**正文落进资源库，这里只回引用和时效。**
   *
   * 规则对这一眼说「问」时：给了 `gate.awaitApproval` 和 `now`，就照常问人——这一眼进副作用链成一笔 `read`，
   * 人批了才拿字节（拿字节就是那一笔的执行），人拒了、取消了就一个字节都不拿；不给就和原来一样当场拒。
   */
  observe(input: {
    readonly targetRef: ExactRef<"ui-target">;
    readonly kind: ObservationKind;
    readonly nowMs: number;
    /** This observation only; must synchronously return a boolean. It does not cancel later actions using the observation. */
    readonly cancelled?: () => boolean;
    /** 规则说「问」时停下来等人的那道门（谁在要、外层想收多紧、怎么等）。不给就不问，当场拒。 */
    readonly gate?: EffectGate;
    /** 问人那一笔的准备时刻。和 `gate` 一起给才会问。 */
    readonly now?: ClockReading;
    /** 等完人之后此刻的墙钟：观察的时效从真拿到字节那一刻算。不给就按 `nowMs`。 */
    readonly clockMs?: () => Promise<number>;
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
    /** Retained by this exact plan through approval and dispatch; once observed, cancellation cannot be undone. */
    readonly cancelled?: () => boolean;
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
  /** 最终释放：立即移出清单，取消原未派出动作，并清掉观察与计划索引。重复调用安全。 */
  detach(ref: ExactRef<"ui-target">): Promise<void>;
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
  /*
   * 先过 `redactPublicText` 清掉 userinfo（含密码带 `?`/`#` 的 URL）、Bearer / API Key / JWT / PEM 与本机路径，
   * 再把 URL 截到路径为止剥掉查询串和片段——反过来的话，密码里的 `?`/`#` 会先破坏 `@`，令 userinfo 脱敏失效。
   */
  const redacted = redactPublicText(text).replace(/(https?:\/\/[^\s?#]*)[?#][^\s]*/gi, "$1[redacted query]");
  return redacted
    .split("\n")
    .filter((line) => !/^\s*at\s/.test(line))
    .join("\n")
    .slice(0, 300);
}

/**
 * 哪几种动作归哪一档。**闭集**——归不了类的不该被当成安全的。
 *
 * 在一家网站、一个应用上**动手**（点、打字、跳页、按键、拖动、菜单、切应用）归 `external_send`：一次点击可能就是
 * 提交表单、发出消息，改的是那一家的世界，不是这台机器。策略主体是那一家（浏览器的 origin、桌面的应用身份），所以
 * 人对这一家点一次「允许」并要求记住，之后在同一家上的动作不再问（见 `narrowestMatch`）；换一家照样问。
 * 只看不碰的（悬停、滚动、等、换个宽度看）归 `read`；落到本机磁盘的下载归 `local_write`；上传与驱动说收不回的另算（见
 * `control-operations.ts`）。
 */
export function kindOf(action: UiAction): EffectKind {
  switch (action.what) {
    case "pointer":
    case "key":
    case "text":
    case "navigate":
    case "drag":
    case "menu":
    case "app":
      return "external_send";
    case "hover":
    case "scroll":
    case "wait":
    case "viewport":
      // 只看不碰：同一作用域里默认放行，显式规则（例如「别碰这一家」）照样拦得住它们。
      return "read";
    case "download":
      // 落到本机磁盘上。
      return "local_write";
    case "upload":
      /*
       * **往外送，而且送的是本机的一个文件。** 种类和点击同是 `external_send`，但记住的批准对它按动作记
       * （`narrowestMatch`）：批过「在这一家操作」不等于批过「把本机文件传给这一家」。
       */
      return "external_send";
  }
}

/** `void` 是没有图。有图就必须是一张字节，别的形状停在这一步，不改成每步都发图。 */
export function actPicture(acted: void | UiActPicture): Uint8Array | undefined {
  if (acted === undefined) return undefined;
  if (acted !== null && typeof acted === "object" && acted.image instanceof Uint8Array) return acted.image;
  throw createPrologueError(
    "RESOURCE_PARSE_FAILED",
    "This step returned a picture that is not one window image, so nothing was sent on.",
  );
}

export function labelOf(action: UiAction): string {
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
    case "navigate": {
      try {
        const parsed = new URL(action.url);
        return `navigate to ${parsed.origin}${parsed.pathname}`;
      } catch {
        return "navigate to an invalid URL";
      }
    }
    case "wait":
      return `wait ${String(action.ms)}ms`;
    case "viewport":
      return `lay the page out ${String(action.width)} points wide${action.mobile ? ", as a phone" : ""}`;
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

const finite = (...values: readonly number[]): boolean => values.every((one) => typeof one === "number" && Number.isFinite(one));

/**
 * 动作本身成不成立。**准备之前当场判**，动作次数为零、链上不留一笔。
 *
 * 公开入口上的 App 和工具那条路上的模型都从这里过，所以形状只判这一处——工具那一层另外再
 * 收一道给模型看的上限。
 */
export function assertActionShape(action: UiAction, surface: SurfaceKind): void {
  const bad = (message: string): never => {
    throw createPrologueError("UI_ACTION_INVALID", message);
  };
  switch (action.what) {
    case "wait":
      if (!Number.isFinite(action.ms) || action.ms < 0) bad("A wait needs a non-negative number of milliseconds.");
      return;
    case "viewport":
      if (surface !== "browser") bad("Setting the page width is a browser action; a desktop surface has no page to lay out.");
      if (!Number.isInteger(action.width) || action.width < 1) bad("A page width needs a whole number of points, at least one.");
      if (typeof action.mobile !== "boolean") bad("A page width needs to say whether it is a phone layout.");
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
        action.path.some(
          (title) =>
            typeof title !== "string" ||
            title.trim().length === 0 ||
            /\p{Cc}/u.test(title),
        )
      ) {
        bad("A menu choice needs a path of nonempty titles without control characters.");
      }
      return;
    case "upload":
    case "download": {
      const carried = action.what === "upload" ? action.from : action.to;
      if (
        !Array.isArray(carried) ||
        carried.length === 0 ||
        carried.some(
          (segment) =>
            typeof segment !== "string" ||
            segment.length === 0 ||
            segment === "." ||
            segment === ".." ||
            /[\\/\0]/.test(segment),
        )
      ) {
        bad("A file action needs nonempty path segments without separators or traversal.");
      }
      return;
    }
    case "navigate": {
      if (surface !== "browser") {
        bad("Navigation is a browser action; this desktop surface does not navigate.");
      }
      if (typeof action.url !== "string" || action.url.trim().length === 0) {
        bad("A navigation action needs an http or https URL.");
      }
      let parsed: URL;
      try {
        parsed = new URL(action.url);
      } catch {
        bad("A navigation target must be a valid URL.");
      }
      if (parsed!.protocol !== "http:" && parsed!.protocol !== "https:") {
        bad("Navigation only supports http and https URLs.");
      }
      if (parsed!.username !== "" || parsed!.password !== "") {
        bad("Navigation URLs may not contain embedded credentials.");
      }
      return;
    }
    case "key":
    case "text":
      return;
  }
}

/** 驱动对「现在能用吗」的回答。**答不上来按 `driver-unavailable` 办**——朝关着的方向错。 */
export async function readinessOf(surface: UiSurface): Promise<UiReadiness> {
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
export async function assessmentOf(
  surface: UiSurface,
  action: UiAction,
  expected: UiExpectedTarget,
): Promise<{ readonly irreversible: boolean; readonly why: string | undefined }> {
  if (surface.assess === undefined) return { irreversible: false, why: undefined };
  let said: unknown;
  try {
    said = await surface.assess(action, expected);
    expected.assertCurrent();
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
