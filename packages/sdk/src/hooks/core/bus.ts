import { createPrologueError } from "../../kernel/core/index.js";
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
   * `deny` 表示「还不能停」：理由作为运行时提示放回历史，循环接着跑（一次 Run 最多挡两次）。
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
  "compaction-before",
  "compaction-after",
  "subagent-start",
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
}

/** 一个钩子实现。**进程内回调**是最基本那种。 */
export type HookHandler = (context: HookContext) => Promise<HookVerdict> | HookVerdict;

export interface HookRegistration {
  readonly id: string;
  readonly event: HookEvent;
  readonly handler: HookHandler;
  /** 超时。**超时按失败算**，不按放行算。 */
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
   * 这条钩子挂了要不要挡住后续。**默认挡。**
   *
   * 分册把阻塞写成「登记时声明」，读起来像默认不挡。这里反过来，
   * 理由是那个默认的失败方式太坏：一条写来拦危险调用的钩子，作者
   * 忘了写这个字段、它又正好超时，那次调用就过去了——而这恰恰是
   * 这块最不能有的行为（见下面 `catch` 那一段）。
   *
   * 想要「只记录」的通知型钩子明着写 `blocking: false`：那是一次
   * 有意的放松，该看得见。
   */
  readonly blocking?: boolean;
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
  /** 跑了几个钩子。**未装配时是 0**。 */
  readonly ran: number;
  /** 每一个的说明，按执行顺序。 */
  readonly notes: readonly { readonly id: string; readonly kind: string; readonly why?: string }[];
}

export interface HookBus {
  register(registration: HookRegistration): void
  unregister(id: string): void;
  listeners(event: HookEvent): readonly string[];
  /**
   * 触发一个点。
   *
   * `floor` 是**钩子之前**已经定下的处置。钩子只能在它之上加严：
   * 硬拒绝谁也盖不过，`deny` 不会因为某个钩子说 `allow` 而变成放行。
   */
  fire(context: HookContext, floor: PolicyDecision): Promise<HookOutcome>;
}

const DEFAULT_TIMEOUT_MS = 5_000;

/** 处置的严厉程度。**只能往严的方向合并。** */
const SEVERITY: Readonly<Record<string, number>> = { allow: 0, ask: 1, deny: 2 };

function stricter(a: PolicyOutcome, b: PolicyOutcome): PolicyOutcome {
  return (SEVERITY[a] ?? 0) >= (SEVERITY[b] ?? 0) ? a : b;
}

const MAX_REENTRANCY_DEPTH = 8;
const MAX_INFLIGHT_FIRES = 64;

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

export function createHookBus(): HookBus {
  const byEvent = new Map<HookEvent, HookRegistration[]>();
  const byId = new Map<string, HookRegistration>();
  let syncDepth = 0;
  let inFlight = 0;

  return {
    register(registration): void {
      if (byId.has(registration.id)) {
        throw createPrologueError("HOOK_REGISTRATION_CONFLICT", `Hook "${registration.id}" is already registered.`);
      }
      byId.set(registration.id, registration);
      const held = byEvent.get(registration.event) ?? [];
      // **按登记顺序执行。** 无序并行会让「谁先改写」变成不确定的。
      held.push(registration);
      byEvent.set(registration.event, held);
    },

    unregister(id): void {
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
    },

    listeners(event): readonly string[] {
      return (byEvent.get(event) ?? []).map((entry) => entry.id);
    },

    async fire(context, floor): Promise<HookOutcome> {
      const registrations = (byEvent.get(context.event) ?? []).filter(
        (one) => one.forSession === undefined || one.forSession === context.origin?.session,
      );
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

      if (syncDepth >= MAX_REENTRANCY_DEPTH || inFlight >= MAX_INFLIGHT_FIRES) {
        return {
          outcome: "deny",
          rewritten: undefined,
          invalidatesApproval: false,
          ran: 0,
          notes: [{ id: "hook-bus", kind: "failed", why: "Hook reentrancy limit exceeded." }],
        };
      }

      const state: FoldState = {
        outcome: floor.outcome,
        rewritten: undefined,
        invalidatesApproval: false,
        later: false,
        input: context.input,
      };
      let ran = 0;
      inFlight += 1;
      try {
        for (const registration of registrations) {
          ran += 1;
          let verdict: HookVerdict;
          try {
            const handlerContext: HookContext = {
              ...context,
              input: cloneForHook(state.input),
              ...(context.origin === undefined ? {} : { origin: cloneForHook(context.origin) }),
            };
            let work: Promise<HookVerdict>;
            syncDepth += 1;
            try {
              work = Promise.resolve(registration.handler(handlerContext));
            } finally {
              syncDepth -= 1;
            }
            const raw: unknown = await withTimeout(
              work,
              registration.timeoutMs ?? DEFAULT_TIMEOUT_MS,
              registration.id,
            );
            if (!isValidVerdict(raw)) {
              throw new Error(`Hook "${registration.id}" returned an invalid verdict.`);
            }
            verdict = raw;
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
        inFlight -= 1;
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
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              createPrologueError("HOOK_TIMED_OUT", `Hook "${id}" did not answer within ${timeoutMs}ms.`),
            ),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
