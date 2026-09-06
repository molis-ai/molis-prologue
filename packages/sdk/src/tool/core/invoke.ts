import { createPrologueError, errorFromUnknown, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { Effect, EffectChain, EffectProposal, HostRecheck } from "../../effect-policy/core/index.js";
import type { HookBus } from "../../hooks/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";
import type { FrozenToolCatalog, ToolRegistration } from "./catalog.js";
import type { SystemToolAvailability } from "./system.js";

/** 观察上限。装配根按 `config.tool.observation` 发下来。 */
export interface ObservationLimits {
  readonly maxLines: number;
  readonly maxBytes: number;
}

/**
 * 一次工具调用的观察。
 *
 * 大正文**进资源引用**，不整段回灌事件。截断过就明说——
 * 截断后的观察仍然是**不可信数据**，不是指令。
 */
export interface ToolObservation {
  readonly toolName: string;
  /** 有界的内联文本。超限的部分在 `resourceRef` 里。 */
  readonly text: string;
  readonly truncated: boolean;
  /** 完整正文的引用。只有超限时才有。 */
  readonly resourceRef: ExactRef<"resource"> | undefined;
  /** 提醒消费方：这段东西来自外部，是数据不是指令。 */
  readonly untrusted: true;
}

export interface ToolCallRequest {
  readonly name: string;
  readonly version?: string;
  readonly args: Readonly<Record<string, unknown>>;
  /**
   * 幂等钥匙。**只有声明 `caller-key` 的工具认它。**
   *
   * 同一把钥匙同一输入再来一次，回的是**原回执**——不重跑，也不报
   * 「已经派出过了」。那句报错是给「同一笔被重试」用的，不是给
   * 「调用方明说这是同一次」用的。
   */
  readonly idempotencyKey?: string;
}

/** 真正干活的那一下。由工具主人提供，不是链自己碰磁盘。 */
export type ToolRunner = (input: {
  readonly registration: ToolRegistration;
  readonly args: Readonly<Record<string, unknown>>;
}) => Promise<string>;

export interface ToolInvoker {
  /**
   * 核对名字、版本、形状和本 Run 允许集。**不对则调用次数为零。**
   * 需要过门的工具在这里准备成一笔 effect，真正等人走副作用链。
   */
  invoke(input: {
    readonly request: ToolCallRequest;
    readonly run: ToolRunner;
    readonly recheck: HostRecheck;
    readonly now: ClockReading;
    /**
     * 这一笔落到「等人」上了。
     *
     * 给了就**停下来等**——调用方拿它去发事件、画审批界面。不给就
     * 保持老行为：`dispatch` 因为未授权抛错。
     */
    readonly onAwaiting?: (effect: Effect) => void;
  }): Promise<ToolObservation>;
  /** 同一轮并行调多个。超上限失败。 */
  invokeAll(input: {
    readonly requests: readonly ToolCallRequest[];
    readonly run: ToolRunner;
    readonly recheck: HostRecheck;
    readonly now: ClockReading;
  }): Promise<readonly ToolObservation[]>;
  /** Run 结束之后迟到的观察不写进来。 */
  close(): void;
}

function requiredNames(parameters: Readonly<Record<string, unknown>>): readonly string[] {
  const required = (parameters as { required?: unknown }).required;
  return Array.isArray(required) ? required.filter((name): name is string => typeof name === "string") : [];
}

function allowedNames(parameters: Readonly<Record<string, unknown>>): readonly string[] | undefined {
  const properties = (parameters as { properties?: unknown }).properties;
  if (typeof properties !== "object" || properties === null) {
    return undefined;
  }
  const closed = (parameters as { additionalProperties?: unknown }).additionalProperties === false;
  return closed ? Object.keys(properties) : undefined;
}

export function createToolInvoker(input: {
  /**
   * **冻住的那一份**，不是活的登记表。
   *
   * 拿活的会让同一轮里前一个工具用旧形状、后一个用新形状，而模型
   * 看到的 schema 只有一份。冻在开跑那一刻。
   */
  readonly catalog: FrozenToolCatalog;
  readonly effects: EffectChain;
  readonly resources: ResourceStore;
  /** 本 Run 的允许集。闭集里不可用的项在这里就不会出现。 */
  readonly allowed: readonly SystemToolAvailability[];
  /**
   * 观察回灌多少就截断。**先截断并标明**，不塞爆父消息。
   *
   * 换一个场景这个数会变：看构建日志要 500 行，问一句 50 行就够。
   * 所以它是配置，不是模块里的一个写死的数。
   */
  readonly observation: ObservationLimits;
  /**
   * 每次调用的一次性号。**`none` 档的工具靠它区分两次调用。**
   *
   * 不给的话，两个参数一样的 `none` 工具会算出同一个指纹，于是第二次
   * 撞上派出栅栏——而 `none` 的意思恰恰是「每次都是新的一笔」。
   */
  readonly newNonce: () => string;
  /**
   * 钩子总线。**不装就是次数为零，功能仍可用。**
   *
   * 钩子挂在这里而不是另开一条链：一件必须发生的检查，只有和真正的
   * 执行走同一条路，才谈得上「到点一定会响」。
   */
  readonly hooks?: HookBus;
}): ToolInvoker {
  let closed = false;

  const resolve = (request: ToolCallRequest): { registration: ToolRegistration } => {
    // 闭集里的项即使不可用也**在场**：所以先按名字找，找到但不可用时
    // 报「不可用」，而不是报「不存在」。
    const system = input.allowed.find((entry) => entry.name === request.name);
    if (system !== undefined && !system.available) {
      throw createPrologueError(
        "TOOL_UNAVAILABLE",
        `The "${request.name}" tool exists but is unavailable: ${system.unavailableBecause}.`,
      );
    }
    const registration =
      input.catalog.get(request.name, request.version) ?? (system?.available ? system.registration : undefined);
    if (registration === undefined) {
      /*
       * 找不到之前，先问一句「是不是登记着但这一轮不可调」。
       *
       * 目录里的工具（场景包贡献的那几样就是）停用之后，冻住的那一份
       * 里没有它——但它**不是不存在**。直接报「没有这个名字」的话，
       * 模型会以为自己记错了，换个拼法再试一遍；而人看到的是一个凭空
       * 消失的工具。
       */
      const held = input.catalog.unavailable(request.name);
      if (held !== undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `The "${request.name}" tool exists but is unavailable: ${held}.`,
        );
      }
      // 未知名字在目录里就是没有。
      throw createPrologueError("TOOL_UNKNOWN", `There is no tool named "${request.name}".`);
    }
    if (request.version !== undefined && registration.version !== request.version) {
      throw createPrologueError("TOOL_UNKNOWN", `No "${request.name}" tool at version ${request.version}.`);
    }
    return { registration };
  };

  const checkArgs = (registration: ToolRegistration, args: Readonly<Record<string, unknown>>): void => {
    for (const name of requiredNames(registration.parameters)) {
      if (args[name] === undefined) {
        throw createPrologueError(
          "TOOL_ARGUMENTS_INVALID",
          `The "${registration.name}" tool requires "${name}".`,
        );
      }
    }
    const allowed = allowedNames(registration.parameters);
    if (allowed !== undefined) {
      const extra = Object.keys(args).filter((name) => !allowed.includes(name));
      if (extra.length > 0) {
        throw createPrologueError(
          "TOOL_ARGUMENTS_INVALID",
          `The "${registration.name}" tool does not accept: ${extra.join(", ")}.`,
        );
      }
    }
  };

  /** 超限的部分发布成资源，事件里只留引用。 */
  const observe = (registration: ToolRegistration, body: string): ToolObservation => {
    const lines = body.split("\n");
    const tooManyLines = lines.length > input.observation.maxLines;
    const bytes = new TextEncoder().encode(body);
    const tooBig = bytes.byteLength > input.observation.maxBytes;
    if (!tooManyLines && !tooBig) {
      return {
        toolName: registration.name,
        text: body,
        truncated: false,
        resourceRef: undefined,
        untrusted: true,
      };
    }

    const stage = input.resources.stage({
      mediaKind: "text",
      byteLength: bytes.byteLength,
      label: `${registration.name} observation`,
    });
    stage.write(bytes);
    const handle = stage.publish();

    const head = tooManyLines ? lines.slice(0, input.observation.maxLines).join("\n") : body;
    const clipped = new TextDecoder().decode(
      new TextEncoder().encode(head).subarray(0, input.observation.maxBytes),
    );
    return {
      toolName: registration.name,
      // 明说截断过了。不标就等于骗消费方这是全部。
      text: `${clipped}\n…(truncated; full output is in resource ${handle.ref.id})`,
      truncated: true,
      resourceRef: handle.ref,
      untrusted: true,
    };
  };

  /** 终态回执按回放键记着。**回放只回原回执，不重跑。** */
  const replayed = new Map<string, ToolObservation>();

  /**
   * 派出之后的钩子。**成功或失败都响。**
   *
   * 它的处置**不改结果**：这一下已经做完了，钩子这时候说「不许」也
   * 收不回来。所以只投递，不看它回什么。
   */
  const fireAfter = async (
    registration: ToolRegistration,
    args: Readonly<Record<string, unknown>>,
    ok: boolean,
  ): Promise<void> => {
    if (input.hooks === undefined) {
      return;
    }
    await input.hooks
      .fire(
        { event: "tool-after", toolName: registration.name, input: { ...args, ok } },
        { outcome: "allow", reason: "rule-allow" },
      )
      // 钩子自己挂了不改这一下的结果——它已经做完了。
      .catch(() => undefined);
  };

  const one = async (
    request: ToolCallRequest,
    run: ToolRunner,
    recheck: HostRecheck,
    now: ClockReading,
    onAwaiting?: (effect: Effect) => void,
  ): Promise<ToolObservation> => {
    if (closed) {
      // 迟到的观察不写进已经结束的 Run。
      throw createPrologueError("TOOL_OBSERVATION_LATE", "This run already finished; the observation is late.");
    }
    const { registration } = resolve(request);
    checkArgs(registration, request.args);

    // 安全只读的不必过门；会改外界的**一律**来副作用链准备。
    if (registration.effectKind === "safe-read") {
      return observe(registration, await run({ registration, args: request.args }));
    }

    /*
     * 幂等回放**按声明的档位**分：
     *
     * - `pure`：同参数同结果，回放是白拿的。
     * - `caller-key`：调用方明说「这是同一次」，按那把钥匙回放。
     * - `none`：**每次都是新的一笔**，不回放。
     *
     * 三档混成一个的话，`none` 的工具连第二次都调不了：两次参数一样
     * 就算出同一个指纹，于是第二次撞派出栅栏——而那正是 `none` 不该
     * 有的行为。
     */
    const replayKey = replayKeyFor(registration, request);
    if (replayKey !== undefined) {
      const held = replayed.get(replayKey);
      if (held !== undefined) {
        // **回原回执**，不重跑。报「已经派出过了」是给「同一笔被重试」
        // 用的，不是给「调用方明说这是同一次」用的。
        return held;
      }
    }

    const proposalFor = (args: Readonly<Record<string, unknown>>): EffectProposal => ({
      kind: registration.effectKind,
      // 输入一起带上，`Tool(内容模式)` 那类规则要拿它来匹配。
      subject: {
        what: "tool",
        name: registration.name,
        input: JSON.stringify(Object.fromEntries(Object.entries(args).sort())),
      },
      summary: `${registration.name} with ${Object.keys(args).sort().join(", ") || "no arguments"}`,
      /*
       * 指纹要和回放键**说同一件事**。
       *
       * - `pure`：参数就是身份，不加东西。
       * - `caller-key`：加上那把钥匙；**没给钥匙就是每次都新**（加一次性号）。
       * - `none`：每次都新，加一次性号。
       *
       * 两层说不一样的话，`caller-key` 换了钥匙的第二次会撞上派出栅栏
       * ——回放说「这是另一笔」，栅栏说「这是同一笔」。
       */
      inputFingerprint:
        `${registration.name}@${registration.version}:${JSON.stringify(Object.entries(args).sort())}` +
        discriminator,
      ...(registration.timeoutMs === undefined ? {} : { approvalTtlMs: registration.timeoutMs }),
    });

    /** 指纹里那一截「这是不是同一笔」。见下面 `inputFingerprint`。 */
    const discriminator =
      registration.idempotency === "pure"
        ? ""
        : registration.idempotency === "caller-key" && request.idempotencyKey !== undefined
          ? `:key:${request.idempotencyKey}`
          : `:${input.newNonce()}`;
    let args = request.args;
    // 钩子在**策略地板之上**加严。所以先纯求值拿到地板——不先准备一笔
    // 再取消，那会在账上留下一条从没打算做的动作。
    let restrict: "allow" | "ask" | "deny" | undefined;
    if (input.hooks !== undefined) {
      const floor = input.effects.evaluate(proposalFor(args));
      const hooked = await input.hooks.fire(
        { event: "tool-before", toolName: registration.name, input: args },
        floor,
      );
      if (hooked.rewritten !== undefined) {
        // 改写了输入。**旧批准作废**——新内容有新指纹，所以它是新的一笔，
        // 而不是「同一笔换了参数」。
        args = hooked.rewritten as Readonly<Record<string, unknown>>;
        checkArgs(registration, args);
      }
      if (hooked.outcome === "deny") {
        /*
         * 挡住了。**执行次数为零**，而且理由留在错误里可审计。
         *
         * **说清是谁挡的。** 没装钩子时 `fire` 直接把策略地板的结论
         * 返回来——一律写成「钩子挡的」，会把人送去查一堆他从没注册过
         * 的钩子，而真正的原因在策略那边。
         */
        const note = hooked.notes.find((one) => one.kind === "deny" || one.kind === "failed");
        const blocker = note === undefined || note.id === "policy" ? "Policy" : `Hook "${note.id}"`;
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `${blocker} blocked "${registration.name}": ` +
            (note?.why ?? floor.why ?? `the decision was "${floor.reason}"`) +
            ". Nothing was executed.",
        );
      }
      if (hooked.outcome === "later") {
        // **稍后求值不是允许。** 会话在此暂停，下次续跑再问钩子。
        throw createPrologueError(
          "HOOK_DEFERRED",
          `A hook deferred "${registration.name}"; this is neither an approval nor a denial.`,
        );
      }
      restrict = hooked.outcome;
    }

    let effect = input.effects.prepare(proposalFor(args), now, restrict);

    if (effect.state === "awaiting-approval" && onAwaiting !== undefined) {
      /*
       * **引擎在这里停住。**
       *
       * 不等的话，`dispatch` 会因为「还没授权」抛错，而循环会把它当成
       * 一次工具失败喂回模型——人还没点，模型已经收到「你的工具挂了」
       * 并接着往下干。那不是「等人」，那是把询问当成了拒绝。
       */
      onAwaiting(effect);
      effect = await input.effects.whenSettled(effect.ref, now);
    }

    let body = "";
    try {
      await input.effects.dispatch(effect.ref, {
        recheck,
        run: async () => {
          /*
           * **登记的超时真的掐死这一次。**
           *
           * 之前它只当审批的存活时间用——于是一个卡住的工具能把整个
           * Run 拖到天荒地老，而登记里那个数字看起来是生效的。
           */
          body = await withToolTimeout(
            run({ registration, args }),
            registration.timeoutMs,
            registration.name,
          );
        },
      });
    } catch (error) {
      /*
       * 失败也是终态，也要记。
       *
       * 不记的话，同一把钥匙再来一次会真的再跑一遍——而调用方明说
       * 的是「这是同一次」，不是「再来一次」。
       */
      if (replayKey !== undefined) {
        replayed.set(replayKey, failedObservation(request, error));
      }
      // **成功或失败之后钩子必响。** 只在成功那条路上响，等于让
      // 「记一笔审计」这类钩子在出错时静默丢掉。
      await fireAfter(registration, args, false);
      throw error;
    }
    const observed = observe(registration, body);
    if (replayKey !== undefined) {
      replayed.set(replayKey, observed);
    }
    await fireAfter(registration, args, true);
    return observed;
  };

  return {
    async invoke({ request, run, recheck, now, onAwaiting }): Promise<ToolObservation> {
      return one(request, run, recheck, now, onAwaiting);
    },

    async invokeAll({ requests, run, recheck, now }): Promise<readonly ToolObservation[]> {
      if (requests.length > input.catalog.limits.maxParallel) {
        throw createPrologueError(
          "TOOL_PARALLEL_LIMIT",
          `A turn may request at most ${input.catalog.limits.maxParallel} tools in parallel.`,
        );
      }
      const waves = intoWaves(requests, (name) => input.catalog.get(name));
      const observed: ToolObservation[] = [];
      for (const [index, wave] of waves.entries()) {
        /*
         * **一波之内并行，波与波之间串行。**
         *
         * 同一把锁的两个调用排在不同波，所以「写同一个文件」不会两个
         * 一起飞——单一写主人是笼子，不是调度器的偏好。
         */
        const settled = await Promise.allSettled(
          wave.map((request) => one(request, run, recheck, now)),
        );
        for (const [k, result] of settled.entries()) {
          observed.push(
            result.status === "fulfilled"
              ? result.value
              : failedObservation(wave[k] as ToolCallRequest, result.reason),
          );
        }
        if (settled.some((result) => result.status === "rejected")) {
          /*
           * **一个失败只取消还没派出的兄弟。**
           *
           * 这一波里已经飞出去的照常收口（它们的结果在上面），后面几波
           * 一个都不发——给它们一条「没派出」的占位，好让模型不对着一
           * 个悬空的工具请求说话。
           */
          for (const later of waves.slice(index + 1).flat()) {
            observed.push(neverDispatched(later));
          }
          break;
        }
      }
      return observed;
    },

    close(): void {
      closed = true;
    },
  };
}

/**
 * 这次调用的锁键。**同一把锁的两个调用不能同波。**
 *
 * `undefined` 表示谁也不锁——纯读那一类，随便并行。
 */
function lockKeyOf(
  request: ToolCallRequest,
  registration: ToolRegistration | undefined,
): string | undefined {
  const on = registration?.lockOn;
  if (on === undefined || on.length < 1) {
    return undefined;
  }
  if (on.includes("*")) {
    // 锁整个工作区：跑命令那一类，它能动任何东西。
    return "*";
  }
  // 参数值组成锁键：写两个不同文件可以同波，写同一个必须分波。
  return `${request.name}:${JSON.stringify(on.map((key) => request.args[key] ?? null))}`;
}

/**
 * 按锁键切波。
 *
 * 贪心：按模型给的顺序走，每一个放进**第一个不撞锁的波**。这样不撞
 * 锁的尽量同波，撞锁的按原顺序排开——排开的顺序是模型请求的顺序，
 * 不是我们挑的。
 */
export function intoWaves(
  requests: readonly ToolCallRequest[],
  lookup: (name: string) => ToolRegistration | undefined,
): readonly (readonly ToolCallRequest[])[] {
  const waves: ToolCallRequest[][] = [];
  const locks: Set<string>[] = [];
  for (const request of requests) {
    const key = lockKeyOf(request, lookup(request.name));
    if (key === undefined) {
      // 不锁的一律进第一波。
      if (waves.length < 1) {
        waves.push([]);
        locks.push(new Set());
      }
      (waves[0] as ToolCallRequest[]).push(request);
      continue;
    }
    let at = waves.findIndex((_, index) => !(locks[index] as Set<string>).has(key));
    if (at < 0) {
      at = waves.length;
      waves.push([]);
      locks.push(new Set());
    }
    (waves[at] as ToolCallRequest[]).push(request);
    (locks[at] as Set<string>).add(key);
  }
  return waves;
}

/** 这一次飞出去了但挂了。**观察里说清是哪一类失败**，不含密钥。 */
function failedObservation(request: ToolCallRequest, error: unknown): ToolObservation {
  const mapped = errorFromUnknown(error);
  return Object.freeze({
    toolName: request.name,
    text: `${mapped.code}: ${mapped.safeMessage}`,
    truncated: false,
    resourceRef: undefined,
    untrusted: true,
  });
}

/**
 * 这一次**压根没派出**。
 *
 * 兄弟里有人挂了，后面几波就不发了。但不能什么都不说——续跑会对着
 * 一个悬空的工具请求说话，而模型分不出「没做」和「做了没回话」。
 */
function neverDispatched(request: ToolCallRequest): ToolObservation {
  return Object.freeze({
    toolName: request.name,
    text:
      "TOOL_NOT_DISPATCHED: a sibling tool in this turn failed, so this one was never dispatched. " +
      "Nothing ran.",
    truncated: false,
    resourceRef: undefined,
    untrusted: true,
  });
}

/**
 * 这次调用的回放键。`undefined` = **不回放**。
 *
 * `pure` 按参数：同参数同结果，回放是白拿的。
 * `caller-key` 按调用方给的钥匙：他明说了「这是同一次」。
 * `none` 不回放：每次都是新的一笔。
 */
function replayKeyFor(
  registration: ToolRegistration,
  request: ToolCallRequest,
): string | undefined {
  const stamp = `${registration.name}@${registration.version}`;
  if (registration.idempotency === "pure") {
    return `${stamp}:${JSON.stringify(Object.entries(request.args).sort())}`;
  }
  if (registration.idempotency === "caller-key") {
    // 声明了要钥匙却没给，就没有回放这回事——**不拿参数替他编一把**。
    return request.idempotencyKey === undefined ? undefined : `${stamp}:key:${request.idempotencyKey}`;
  }
  return undefined;
}

/**
 * 给一次工具执行套上它登记的表。
 *
 * **超时算这一次失败，不算它成功。** 一个跑不完的工具和一个报错的
 * 工具是同一回事；当成成功会让模型收到一段空观察还以为做完了。
 */
async function withToolTimeout(work: Promise<string>, ms: number, name: string): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              createPrologueError(
                "TOOL_TIMEOUT",
                `The tool "${name}" did not finish within its registered ${ms}ms.`,
              ),
            ),
          ms,
        );
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
