import { armBoundedTimeout, createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import type { EffectOrigin, PolicyDecision, PolicyOutcome } from "../../effect-policy/core/index.js";

/**
 * 钩子挂在哪些点上。
 *
 * **到点一定会响**——不靠模型记得去调用。这是钩子存在的全部理由：
 * 一件必须发生的事，不能取决于模型这一轮想不想干。
 */
export type HookEvent =
  | "tool-before"
  | "tool-after"
  | "tool-failed"
  | "session-start"
  | "session-end"
  /**
   * 一次 Run **正要自然收工**：模型这一轮只写了回答、没有调用工具，目标判断也放行了。
   *
   * `deny` 表示「还不能停」：理由作为运行时提示放回历史，循环在原 Run 预算内继续，每次自然收尾都重新询问。
   * 载荷是 `{ session, run, text }`，`text` 是这次要收工的整段回答。
   */
  | "session-stop"
  | "session-stop-failed"
  /**
   * 人的这一段话**送进模型之前**。
   *
   * 可以注入上下文（`rewrite`），也可以直接拒（`deny`）。放在送进去
   * 之前是关键：送完再挡，那段话已经在对方那边了。
   */
  | "prompt-submit"
  /**
   * 压一次之前 / 之后。
   *
   * **可观察，也可以挡住**——但改不了事件账：压缩换的是下一次请求的
   * 前缀，不是历史，而钩子连那份前缀也不该重写（见下面 `compaction`
   * 那一段的说明）。
   */
  | "compaction-before"
  | "compaction-after"
  /**
   * 子 Agent 起 / 停。
   *
   * **确定性触发**，不靠模型记得说一声：派出去和走到终态各一次，
   * 无论那一次是完成、失败还是被取消。
   */
  | "subagent-start"
  | "subagent-end";

/**
 * 这几个点上**只看不改**。
 *
 * 压缩前后两个点：`rewrite` 在这里一律不认。压的是下一次请求的前缀，
 * 让一个钩子改写它，等于让它在模型看见的历史里塞话——而那条历史正是
 * 事件账的投影，改了它，账和模型看到的就对不上了。挡得住（`deny`），
 * 但改不动。
 *
 * 子 Agent 起停两个点：那时该发生的已经发生了，`rewrite` 无处可去。
 */
export const OBSERVE_ONLY_EVENTS: readonly HookEvent[] = [
  "tool-failed",
  "session-start",
  "session-end",
  "session-stop-failed",
  "compaction-before",
  "compaction-after",
  "subagent-start",
  "subagent-end",
];

/**
 * 这几个点上的钩子**默认不等**（`D-52`）：事已经发生了，钩子只是来看一眼。
 *
 * 没写 `blocking` 的登记在后台按登记顺序跑，`fire` 不等它们回话；它们挂了、超时了、说了什么，都不改这一次的
 * 处置，也不拖慢业务。要它在这几个点上也挡住后续，明写 `blocking: true`——那就和门前那几个点一样，等它回话、
 * 失败按挡住算。
 *
 * 门前那几个点（`tool-before`、`prompt-submit`、`compaction-before`……）**照旧默认挡**：一条写来拦危险调用的
 * 钩子，作者忘了写这个字段、它又正好超时，那次调用就过去了。
 */
const DETACHED_BY_DEFAULT: readonly HookEvent[] = [
  "tool-after",
  "tool-failed",
  "session-start",
  "session-end",
  "session-stop-failed",
  "subagent-end",
];

/**
 * 钩子说什么。
 *
 * - `allow`：放行。**盖不过硬拒绝**——它只是一个 `runtime` 来源的允许，
 *   落在求值顺序最后一档。
 * - `ask`：要问人。**不能把拒绝降成询问。**
 * - `deny`：挡住。安全拒绝**不可吞**。
 * - `rewrite`：改写输入。**旧批准作废**，改过的输入进新提案。
 * - `later`：现在不决定。**这不是允许，也不是拒绝。**
 */
export type HookVerdict =
  | { readonly kind: "allow"; readonly why?: string }
  | { readonly kind: "ask"; readonly why?: string }
  | { readonly kind: "deny"; readonly why: string }
  | {
      readonly kind: "rewrite";
      readonly input: unknown;
      /**
       * 改完之后仍然要问。
       *
       * 需求专门要求支持这一条：**一边改输入、一边仍要求询问**。
       * 改过的输入进新提案，旧批准仍作废，不能在这一步直接放行。
       */
      readonly stillAsk?: boolean;
      readonly why?: string;
    }
  | { readonly kind: "later"; readonly why?: string };

export interface HookContext {
  readonly event: HookEvent;
  /** One failed invocation, shared by tool-after(false) and tool-failed, including outside a Run. */
  readonly invocationId?: string;
  readonly toolName?: string;
  readonly input?: unknown;
  /**
   * **这一次是谁的。** Session / Run / 那一刻的角色。
   *
   * 和副作用那一侧同一份 `EffectOrigin`，同一条规矩：**引擎在触发那
   * 一刻记，不由处理器或调用方声明**——说得出自己是谁就等于能把别人
   * 的一次调用认成自己的。
   *
   * 没有它的时候，归属散在各个触发点的 `input` 载荷里，而且各说各的：
   * `prompt-submit` 带 session 不带 run，`subagent-start` 两样都没有。
   * 一个想问「这一次是不是我的」的处理器，得先认得出每一种载荷的形状
   * ——**多应用隔离于是只能靠约定「处理器自己别看错」**。
   *
   * 只在引擎说得出的时候才有：一次不在 Run 里的工具调用没有 `run`，
   * 没点名角色就没有 `character`。**不编。**
   */
  readonly origin?: EffectOrigin;
  /**
   * 后台跑的那几条（事后观测点上不等的）才有：总线关闭（`close`）时它被掐掉。拿它去停自己起的外部活——内置的
   * 命令型 / HTTP 型 / Prompt 型执行器见它已掐就不再起。
   */
  readonly signal?: AbortSignal;
}

/** 一个钩子实现。**进程内回调**是最基本那种。 */
export type HookHandler = (context: HookContext) => Promise<HookVerdict> | HookVerdict;

export interface HookRegistration {
  readonly id: string;
  readonly event: HookEvent;
  readonly handler: HookHandler;
  /** 超时。**超时按失败算**，不按放行算。缺省 30 秒；超过 JS 定时器上限的夹到上限。 */
  readonly timeoutMs?: number;
  /**
   * **只给这一条会话使。** 不给就是这台 Runtime 上都使。
   *
   * 给了它才是真的隔离：光把归属放进 `HookContext` 只是让处理器**看
   * 得出**这一次是谁的——而那时候它已经看见别人的工具名和参数了。
   * 一个 App 把每个插件放在自己那条 Session 上（消费 App 正是这么
   * 干的），登记时钉上这一项，别人的那几轮就根本不会叫到它。
   *
   * 不给 = 全都使，这是有意的：App 自己那道护栏本来就该是 Runtime
   * 级的。**范围要窄是一次明写的决定**，不是默认。
   */
  readonly forSession?: string;
  /**
   * **只给这几个工具使。** 不给就是这个点上的每一次都使。
   *
   * 按名字精确比对。给了它，说不出工具名的那几次（会话起止、子 Agent 起停）就不叫它——和 `forSession` 同一个
   * 方向：范围要窄是一次明写的决定，没被叫到的不算进 `ran`，也不为它拷一份输入。
   */
  readonly toolFilter?: readonly string[];
  /**
   * 这条钩子挂了要不要挡住后续。
   *
   * **门前那几个点默认挡。** 分册把阻塞写成「登记时声明」，读起来像默认不挡。这里反过来，理由是那个默认的失败
   * 方式太坏：一条写来拦危险调用的钩子，作者忘了写这个字段、它又正好超时，那次调用就过去了——而这恰恰是这块
   * 最不能有的行为（见下面 `catch` 那一段）。想要「只记录」的通知型钩子明着写 `blocking: false`：那是一次有意
   * 的放松，该看得见。
   *
   * **事后那几个点默认不挡也不等**（`tool-after`、`tool-failed`、`session-start`、`session-end`、`session-stop-failed`、`subagent-end`，
   * `D-52`）：在后台跑，挂了只是它自己挂了。要它等、要它失败按挡住算，明写 `blocking: true`。
   */
  readonly blocking?: boolean;
}

/** 登记时怎么对待同 id 的那一条。 */
export interface HookRegisterOptions {
  /**
   * 同 id 的已经在了就**换掉它**（热替换），不报冲突。
   *
   * 同一个点上换的留在原来的位置——执行顺序不因为换了一版就变；换到别的点上的排到那个点的末尾。已经在跑的那一
   * 次用的是它开始那一刻的名单，不受影响。
   */
  readonly replace?: boolean;
}

/** 钩子跑完之后的合并结果。 */
export interface HookOutcome {
  /** 合并出来的处置。 */
  readonly outcome: PolicyOutcome | "later";
  /** 改写过的输入。没改就是 `undefined`。 */
  readonly rewritten: unknown | undefined;
  /**
   * 之前的批准是否作废。
   * **改写一定作废**——批的是旧内容，不是新内容。
   */
  readonly invalidatesApproval: boolean;
  /** 叫了几个钩子（含排进后台、不等回话的那几个）。**未装配时是 0**。 */
  readonly ran: number;
  /**
   * 每一个的说明，按执行顺序。排进后台的那几个记成 `detached`，没有裁决；该排却没排的记成 `skipped` 并说明为什么
   * （后台积压满了、事后钩子一层套一层到了上限、总线已关闭）——不静默丢。
   */
  readonly notes: readonly { readonly id: string; readonly kind: string; readonly why?: string }[];
}

export interface HookBus {
  register(registration: HookRegistration, options?: HookRegisterOptions): void;
  unregister(id: string): void;
  listeners(event: HookEvent): readonly string[];
  /**
   * 触发一个点。
   *
   * `floor` 是**钩子之前**已经定下的处置。钩子只能在它之上加严：
   * 硬拒绝谁也盖不过，`deny` 不会因为某个钩子说 `allow` 而变成放行。
   */
  fire(context: HookContext, floor: PolicyDecision): Promise<HookOutcome>;
  /**
   * 关掉后台那一侧：不再排新的后台钩子，排着没跑的丢掉，在跑的掐掉 `signal`，再等它们收尾，最多等 `waitMs`
   * （缺省 5 秒）。门前那几个点照常。**关过再关不是错误。**
   */
  close?(options?: { readonly waitMs?: number }): Promise<void>;
}

/**
 * 没写 `timeoutMs` 的钩子等多久。
 *
 * 30 秒：Prompt 型钩子是一次模型调用，5 秒常常还没回话就被当成失败。真挂住的仍然会被掐掉、按失败算。
 */
const DEFAULT_TIMEOUT_MS = 30_000;
/** JS 定时器能等的最长毫秒数（32 位有符号）。超过的会被当成 1 毫秒立刻触发——所以夹到这里。 */
const MAX_TIMER_MS = 2_147_483_647;

/** 处置的严厉程度。**只能往严的方向合并。** */
const SEVERITY: Readonly<Record<string, number>> = { allow: 0, ask: 1, deny: 2 };

function stricter(a: PolicyOutcome, b: PolicyOutcome): PolicyOutcome {
  return (SEVERITY[a] ?? 0) >= (SEVERITY[b] ?? 0) ? a : b;
}

/** 同步重入最多几层。**栈深护栏**：一个在处理器里同步再触发自己的钩子不该把栈打爆。 */
const MAX_REENTRANCY_DEPTH = 8;
/**
 * **同一条会话**同时在跑的触发最多几个。递归护栏：一个处理器异步地再触发自己，每一层都等着下一层，这里把那
 * 条链截住。按会话计——别的会话忙不该让这一条会话的工具被挡（`PL-19`）。说不出会话的那几次共用一格。
 */
const MAX_INFLIGHT_FIRES_PER_SESSION = 64;
/**
 * **同一条会话**排在后台（排着 + 在跑）的事后钩子最多几个。防 OOM：一条慢钩子跟不上工具调用的速度时，积压不
 * 能无限长。满了这一次不排、在回执里记 `skipped`；和递归护栏分开计，**积压再多也不挡任何门前的调用**。
 */
const MAX_DETACHED_BACKLOG_PER_SESSION = 256;
/** `close` 缺省等后台钩子收尾多久。 */
const DEFAULT_CLOSE_WAIT_MS = 5_000;

function cloneForHook<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    if (Array.isArray(value)) return value.slice() as T;
    if (typeof value === "object" && value !== null) return { ...value };
    return value;
  }
}

function isValidVerdict(value: unknown): value is HookVerdict {
  if (typeof value !== "object" || value === null) return false;
  const record = value as { kind?: unknown; why?: unknown };
  switch (record.kind) {
    case "allow":
    case "ask":
    case "later":
      return record.why === undefined || typeof record.why === "string";
    case "deny":
      return typeof record.why === "string";
    case "rewrite":
      return "input" in record;
    default:
      return false;
  }
}

function errorWhy(error: unknown): string {
  if (typeof error === "object" && error !== null && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return typeof error === "string" && error.length > 0 ? error : "hook failed";
}

interface FoldState {
  outcome: PolicyOutcome;
  rewritten: unknown | undefined;
  invalidatesApproval: boolean;
  later: boolean;
  input: unknown;
}

function applyVerdict(event: HookEvent, verdict: HookVerdict, state: FoldState): void {
  switch (verdict.kind) {
    case "allow":
      // **只是一个最后一档的允许。** 它加不严也减不松——
      // 已经是 deny 或 ask 的，不会因为它变松。
      break;
    case "ask":
      state.outcome = stricter(state.outcome, "ask");
      break;
    case "deny":
      state.outcome = stricter(state.outcome, "deny");
      break;
    case "rewrite": {
      if (OBSERVE_ONLY_EVENTS.includes(event)) {
        state.outcome = stricter(state.outcome, "deny");
        break;
      }
      const next = cloneForHook(verdict.input);
      state.rewritten = next;
      state.input = next;
      // 批的是旧内容。**改了就作废。**
      state.invalidatesApproval = true;
      if (verdict.stillAsk === true) {
        state.outcome = stricter(state.outcome, "ask");
      }
      break;
    }
    case "later":
      state.later = true;
      break;
    default:
      state.outcome = stricter(state.outcome, "deny");
      break;
  }
}

function matches(registration: HookRegistration, context: HookContext): boolean {
  if (registration.forSession !== undefined && registration.forSession !== context.origin?.session) {
    return false;
  }
  if (registration.toolFilter !== undefined) {
    return context.toolName !== undefined && registration.toolFilter.includes(context.toolName);
  }
  return true;
}

function timeoutOf(registration: HookRegistration): number {
  const asked = registration.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (asked === Number.POSITIVE_INFINITY) return MAX_TIMER_MS;
  return Number.isFinite(asked) ? Math.min(Math.max(1, Math.floor(asked)), MAX_TIMER_MS) : DEFAULT_TIMEOUT_MS;
}

/**
 * 一条后台钩子没好好收场：挂了、超时了、或说了 `deny`（后台那一侧说 `deny` 挡不住任何东西，但 App 该知道它说过）。
 *
 * **只带钩子 id、触发点和结果码**，不带它看到的输入、也不带它给的理由——那些可能是正文或密钥。
 */
export interface DetachedHookTrouble {
  readonly id: string;
  readonly event: HookEvent;
  readonly outcome: "failed" | "timed-out" | "denied";
  /** 有稳定码时带上（超时是 `HOOK_TIMED_OUT`）。 */
  readonly code?: string;
}

/** A transport can throw synchronously too. A recorded outcome can never be undone by an observer. */
type Observation = HookContext & {
  event: "tool-after" | "tool-failed" | "session-start" | "session-end" | "session-stop-failed";
};

/** Execution-local, with no session content. Only the default transport needs this scope. */
export interface ObserverScope {
  current(): number;
  captureStack(): number;
  run<T>(depth: number, action: () => T): T;
  close(): void;
}
const observerScope = Symbol("observer-scope");
interface ScopedBus extends HookBus { readonly [observerScope]?: ObserverScope }

export function captureHookObserver(bus: ScopedBus): (context: Observation) => Promise<void> {
  const scope = bus[observerScope];
  // Native async contexts follow the initiating call, even when the handle is retained or reopened.
  const parent = scope?.captureStack() ?? 0;
  return async context => {
    try {
      const fire = () => bus.fire(context, { outcome: "allow", reason: "rule-allow" });
      await (scope && parent > scope.current() ? scope.run(parent, fire) : fire());
    } catch { /* Best effort. Detached handler failures are reported by the bus. */ }
  };
}

export interface HookBusOptions {
  /**
   * 后台钩子没好好收场时叫一声（装配根把它记进审计）。**它自己抛错不影响任何东西**；总线关闭之后的不再报。
   */
  readonly onDetachedTrouble?: (trouble: DetachedHookTrouble) => void;
}

export function assembleHookBus(options: HookBusOptions, scope: ObserverScope): ScopedBus {
  const byEvent = new Map<HookEvent, HookRegistration[]>();
  const byId = new Map<string, HookRegistration>();
  let syncDepth = 0;
  /** 每条会话在跑几个触发。说不出会话的记在 `""` 那一格。 */
  const inFlight = new Map<string, number>();

  const hold = (key: string): void => {
    inFlight.set(key, (inFlight.get(key) ?? 0) + 1);
  };
  const release = (key: string): void => {
    const left = (inFlight.get(key) ?? 1) - 1;
    if (left <= 0) inFlight.delete(key);
    else inFlight.set(key, left);
  };

  const remove = (id: string): void => {
    const held = byId.get(id);
    if (held === undefined) {
      return;
    }
    byId.delete(id);
    const list = byEvent.get(held.event);
    if (list !== undefined) {
      byEvent.set(
        held.event,
        list.filter((entry) => entry.id !== id),
      );
    }
  };

  /** 叫一个处理器、等它回话（有界）、读成一个裁决。**超时、抛错、回了读不懂的都抛出去。** */
  const runOne = async (registration: HookRegistration, context: HookContext, input: unknown, depth?: number): Promise<HookVerdict> => {
    const handlerContext: HookContext = {
      ...context,
      input: cloneForHook(input),
      ...(context.origin === undefined ? {} : { origin: cloneForHook(context.origin) }),
    };
    let work: Promise<HookVerdict>;
    syncDepth += 1;
    try {
      const call = () => registration.handler(handlerContext);
      work = Promise.resolve(depth === undefined ? call() : scope.run(depth + 1, call));
    } finally {
      syncDepth -= 1;
    }
    const raw: unknown = await withTimeout(work, timeoutOf(registration), registration.id);
    if (!isValidVerdict(raw)) {
      throw new Error(`Hook "${registration.id}" returned an invalid verdict.`);
    }
    return raw;
  };

  /*
   * 后台那一侧。
   *
   * **每条钩子在每条会话上一条队**（`lanes`）：同一条钩子看到的事件按发生顺序一个接一个，记日志、记审计的钩子不会
   * 先看到第二次调用再看到第一次；不同钩子、不同会话互不等。每一条照样有超时；说什么、挂没挂都不回到处置里。
   *
   * **积压按会话计**（`backlog`），和门前那道递归护栏（`inFlight`）分开：后台再忙也不挡任何门前的调用。
   *
   * 观察器调工具或再开 Run，按活跃的处理器代际截断。包括异步的 blocking 处理器。同一总线上独立运行的观察器互不相干。
   */
  interface DetachedJob {
    readonly registration: HookRegistration;
    readonly context: HookContext;
    readonly bucket: string;
    readonly generation: number;
  }
  interface Lane {
    readonly pending: DetachedJob[];
    draining: Promise<void> | undefined;
  }
  const lanes = new Map<string, Lane>();
  const backlog = new Map<string, number>();
  const closing = new AbortController();

  const settleJob = (job: DetachedJob): void => {
    const left = (backlog.get(job.bucket) ?? 1) - 1;
    if (left <= 0) backlog.delete(job.bucket);
    else backlog.set(job.bucket, left);
  };

  const report = (job: DetachedJob, outcome: DetachedHookTrouble["outcome"], code?: string): void => {
    if (closing.signal.aborted || options.onDetachedTrouble === undefined) return;
    try {
      options.onDetachedTrouble({ id: job.registration.id, event: job.context.event, outcome, ...(code === undefined ? {} : { code }) });
    } catch {
      // 记账的那一位坏了，不是钩子的事，更不是业务的事。
    }
  };

  const drain = async (key: string, lane: Lane): Promise<void> => {
    for (let job = lane.pending.shift(); job !== undefined; job = lane.pending.shift()) {
      try {
        if (!closing.signal.aborted) {
          const verdict = await runOne(job.registration, { ...job.context, signal: closing.signal }, job.context.input, job.generation);
          if (verdict.kind === "deny") report(job, "denied");
        }
      } catch (error) {
        // 事已经发生了：一条只来看一眼的钩子挂了，只是它自己挂了——不改业务结果，只记一笔。
        const code = isPrologueError(error) ? error.code : undefined;
        report(job, code === "HOOK_TIMED_OUT" ? "timed-out" : "failed", code);
      } finally {
        settleJob(job);
      }
    }
    lane.draining = undefined;
    lanes.delete(key);
  };

  /** 排一条进后台。排不进就回为什么。 */
  const enqueue = (registration: HookRegistration, context: HookContext, generation: number): string | undefined => {
    if (closing.signal.aborted) return "The hook bus is closed; no new background hooks start.";
    if (generation >= MAX_REENTRANCY_DEPTH) {
      return "Background hooks kept triggering themselves; the chain was cut at the depth limit.";
    }
    const bucket = context.origin?.session ?? "";
    const queued = backlog.get(bucket) ?? 0;
    if (queued >= MAX_DETACHED_BACKLOG_PER_SESSION) {
      return "Too many background hooks are queued for this session; this one was skipped.";
    }
    backlog.set(bucket, queued + 1);
    const key = `${registration.id}\u0000${bucket}`;
    const lane = lanes.get(key) ?? { pending: [], draining: undefined };
    lanes.set(key, lane);
    lane.pending.push({ registration, context, bucket, generation });
    if (lane.draining === undefined) lane.draining = drain(key, lane);
    return undefined;
  };

  return {
    [observerScope]: scope,
    register(registration, options): void {
      const existing = byId.get(registration.id);
      if (existing !== undefined && options?.replace !== true) {
        throw createPrologueError("HOOK_REGISTRATION_CONFLICT", `Hook "${registration.id}" is already registered.`);
      }
      if (existing !== undefined && existing.event === registration.event) {
        // 同一个点上换：**留在原位**，执行顺序不因为换了一版就变。
        byId.set(registration.id, registration);
        byEvent.set(
          registration.event,
          (byEvent.get(registration.event) ?? []).map((entry) => (entry.id === registration.id ? registration : entry)),
        );
        return;
      }
      remove(registration.id);
      byId.set(registration.id, registration);
      const held = byEvent.get(registration.event) ?? [];
      // **按登记顺序执行。** 无序并行会让「谁先改写」变成不确定的。
      held.push(registration);
      byEvent.set(registration.event, held);
    },

    unregister(id): void {
      remove(id);
    },

    listeners(event): readonly string[] {
      return (byEvent.get(event) ?? []).map((entry) => entry.id);
    },

    async fire(context, floor): Promise<HookOutcome> {
      // 先筛再拷：没被叫到的不拷输入；一个都没有就**零拷贝**，地板原样交回。
      const registrations = (byEvent.get(context.event) ?? []).filter((one) => matches(one, context));
      const notes: { id: string; kind: string; why?: string }[] = [];

      // 未装配：**次数为零，功能仍可用**。地板原样返回。
      if (registrations.length === 0) {
        return {
          outcome: floor.outcome,
          rewritten: undefined,
          invalidatesApproval: false,
          ran: 0,
          notes,
        };
      }

      // 硬拒绝在钩子之前就定了。**谁也盖不过**，所以连钩子都不必跑
      // ——跑了也只是给它一个说「允许」的机会。
      if (floor.reason === "hard-deny") {
        return {
          outcome: "deny",
          rewritten: undefined,
          invalidatesApproval: false,
          ran: 0,
          notes: [{ id: "policy", kind: "hard-deny", ...(floor.why === undefined ? {} : { why: floor.why }) }],
        };
      }

      const detachable = DETACHED_BY_DEFAULT.includes(context.event);
      const detached = detachable ? registrations.filter((one) => one.blocking !== true) : [];
      const inline = detachable ? registrations.filter((one) => one.blocking === true) : registrations;

      let ran = 0;
      const generation = detachable ? scope.current() : 0;
      if (detached.length > 0) {
        // 排队那一刻拷一份：调用方之后再改它手里那份，后台看到的仍是发生时的样子。
        const snapshot: HookContext = { ...context, input: cloneForHook(context.input) };
        for (const one of detached) {
          const skipped = enqueue(one, snapshot, generation);
          if (skipped === undefined) {
            ran += 1;
            notes.push({ id: one.id, kind: "detached" });
          } else {
            notes.push({ id: one.id, kind: "skipped", why: skipped });
          }
        }
      }
      if (inline.length === 0) {
        return { outcome: floor.outcome, rewritten: undefined, invalidatesApproval: false, ran, notes };
      }

      const key = context.origin?.session ?? "";
      if (generation >= MAX_REENTRANCY_DEPTH || syncDepth >= MAX_REENTRANCY_DEPTH || (inFlight.get(key) ?? 0) >= MAX_INFLIGHT_FIRES_PER_SESSION) {
        return {
          outcome: "deny",
          rewritten: undefined,
          invalidatesApproval: false,
          ran,
          notes: [...notes, { id: "hook-bus", kind: "failed", why: "Hook reentrancy limit exceeded for this session." }],
        };
      }

      const state: FoldState = {
        outcome: floor.outcome,
        rewritten: undefined,
        invalidatesApproval: false,
        later: false,
        input: context.input,
      };
      hold(key);
      try {
        for (const registration of inline) {
          ran += 1;
          let verdict: HookVerdict;
          try {
            verdict = await runOne(registration, context, state.input, detachable ? generation : undefined);
          } catch (error) {
            // **超时或出错按失败算，不按放行算。** 一个挂掉的钩子把拒绝
            // 变成允许，是这块最不能有的行为。
            notes.push({
              id: registration.id,
              kind: "failed",
              why: errorWhy(error),
            });
            if (registration.blocking !== false) {
              state.outcome = stricter(state.outcome, "deny");
            }
            continue;
          }

          notes.push({
            id: registration.id,
            kind: verdict.kind,
            ...(verdict.kind === "deny" || verdict.why !== undefined ? { why: verdict.why } : {}),
          });
          applyVerdict(context.event, verdict, state);
        }
      } finally {
        release(key);
      }

      return {
        // **稍后求值不是允许。** 它单独是一种状态，会话在此暂停。
        // 但如果已经被拒了，「稍后」不能把拒绝拖成待定。
        outcome: state.later && state.outcome !== "deny" ? "later" : state.outcome,
        rewritten: state.rewritten,
        invalidatesApproval: state.invalidatesApproval,
        ran,
        notes,
      };
    },

    async close(options): Promise<void> {
      if (!closing.signal.aborted) {
        closing.abort();
        scope.close();
        // 排着没跑的不再跑；在跑的拿到已掐的 `signal`。
        for (const lane of lanes.values()) {
          for (const job of lane.pending.splice(0)) settleJob(job);
        }
      }
      const draining = [...lanes.values()].map((lane) => lane.draining).filter((one) => one !== undefined);
      if (draining.length === 0) return;
      const waitMs = Math.min(Math.max(0, options?.waitMs ?? DEFAULT_CLOSE_WAIT_MS), MAX_TIMER_MS);
      const allDraining = Promise.all(draining);
      allDraining.catch(() => undefined);
      let disarm: (() => void) | undefined;
      try {
        await Promise.race([
          allDraining,
          new Promise<void>((resolve) => {
            disarm = armBoundedTimeout(waitMs, resolve);
          }),
        ]);
      } finally {
        disarm?.();
      }
    },
  };
}

/**
 * 投递被关掉之后的那条总线。**装不上钩子，别的照跑。**
 *
 * `disabled` 和 `unavailable` 都得让「用到它的入口」失败，不然状态就
 * 是一句谎话（见 `runtime/core/slots.ts`）。这一槽的入口是**注册**：
 * 关掉之后 `register` 立刻失败，并说清是哪一槽、什么状态。
 *
 * 但 `fire` 不失败，原样把地板交回去——那和「一个钩子都没注册」是
 * 同一种情形，`ran` 同样是 0。让 `fire` 也失败就变成「关掉钩子投递
 * 就不能跑 Agent」，而钩子是可选的加严层，不是主链上的一环。
 *
 * 这里也换不掉笼子：没有钩子就没有人加严，已经定下的处置照原样过，
 * 硬拒绝仍然是硬拒绝。
 */
export function unavailableHookBus(because: string): HookBus {
  return {
    register(): void {
      throw createPrologueError(
        "RUNTIME_MODULE_UNAVAILABLE",
        `Registering a hook needs the "hook-transport" slot, which is ${because}.`,
      );
    },
    // 注册都进不来，也就没有什么可注销的。
    unregister(): void {},
    // 诚实地报空，而不是让调用方以为「有人在听，只是没响」。
    listeners(): readonly string[] {
      return [];
    },
    async fire(_context, floor): Promise<HookOutcome> {
      return { outcome: floor.outcome, rewritten: undefined, invalidatesApproval: false, ran: 0, notes: [] };
    },
  };
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number, id: string): Promise<T> {
  // 防止超时赢得 race 后，仍在途的 work 随后 reject 演变为 UnhandledPromiseRejection。
  work.catch(() => undefined);
  let disarm: (() => void) | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        disarm = armBoundedTimeout(timeoutMs, () => {
          reject(createPrologueError("HOOK_TIMED_OUT", `Hook "${id}" did not answer within ${timeoutMs}ms.`));
        });
      }),
    ]);
  } finally {
    disarm?.();
  }
}
