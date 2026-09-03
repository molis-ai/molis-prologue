import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { EffectChain, EffectProposal, HostRecheck } from "../../effect-policy/core/index.js";
import type { HookBus } from "../../hooks/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";
import type { ToolCatalog, ToolRegistration } from "./catalog.js";
import type { SystemToolAvailability } from "./system.js";

/** 观察的硬上限。**先截断并标明**，不塞爆父消息。 */
export const OBSERVATION_LIMITS = { maxLines: 200, maxBytes: 32 * 1024 } as const;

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
  readonly catalog: ToolCatalog;
  readonly effects: EffectChain;
  readonly resources: ResourceStore;
  /** 本 Run 的允许集。闭集里不可用的项在这里就不会出现。 */
  readonly allowed: readonly SystemToolAvailability[];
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
    const tooManyLines = lines.length > OBSERVATION_LIMITS.maxLines;
    const bytes = new TextEncoder().encode(body);
    const tooBig = bytes.byteLength > OBSERVATION_LIMITS.maxBytes;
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

    const head = tooManyLines ? lines.slice(0, OBSERVATION_LIMITS.maxLines).join("\n") : body;
    const clipped = new TextDecoder().decode(
      new TextEncoder().encode(head).subarray(0, OBSERVATION_LIMITS.maxBytes),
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

  const one = async (
    request: ToolCallRequest,
    run: ToolRunner,
    recheck: HostRecheck,
    now: ClockReading,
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

    const proposalFor = (args: Readonly<Record<string, unknown>>): EffectProposal => ({
      kind: registration.effectKind,
      target: `tool:${registration.name}`,
      summary: `${registration.name} with ${Object.keys(args).sort().join(", ") || "no arguments"}`,
      inputFingerprint: `${registration.name}@${registration.version}:${JSON.stringify(
        Object.entries(args).sort(),
      )}`,
      ...(registration.timeoutMs === undefined ? {} : { approvalTtlMs: registration.timeoutMs }),
    });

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
        // 挡住了。**执行次数为零**，而且理由留在错误里可审计。
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `A hook blocked "${registration.name}": ` +
            (hooked.notes.find((note) => note.kind === "deny" || note.kind === "failed")?.why ??
              "no reason given") +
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

    const effect = input.effects.prepare(proposalFor(args), now, restrict);

    let body = "";
    await input.effects.dispatch(effect.ref, {
      recheck,
      run: async () => {
        body = await run({ registration, args });
      },
    });
    return observe(registration, body);
  };

  return {
    async invoke({ request, run, recheck, now }): Promise<ToolObservation> {
      return one(request, run, recheck, now);
    },

    async invokeAll({ requests, run, recheck, now }): Promise<readonly ToolObservation[]> {
      if (requests.length > input.catalog.limits.maxParallel) {
        throw createPrologueError(
          "TOOL_PARALLEL_LIMIT",
          `A turn may request at most ${input.catalog.limits.maxParallel} tools in parallel.`,
        );
      }
      return Promise.all(requests.map((request) => one(request, run, recheck, now)));
    },

    close(): void {
      closed = true;
    },
  };
}
