import { createPrologueError, errorFromUnknown, type ClockReading } from "../../kernel/core/index.js";
import type { ModelAuthScheme, PrologueHost } from "../../host/core/index.js";
import {
  decidePromptCache,
  estimateTokens,
  prepareWire,
  unknownUsage,
  type ProtocolAdapter,
  type ResourceBinding,
  type UsageLedger,
  type WireRequest,
} from "../../model/core/index.js";
import type {
  ModelEvent,
  StartRunInput,
  StreamParser,
  ToolCall,
  ToolSpec,
  WireMessage,
} from "../../model/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import type { ToolInvoker, ToolRunner } from "../../tool/core/index.js";
import { isToolAllowed, type FrozenStart } from "./start-input.js";
import type { AgentControl } from "./control.js";

const SYSTEM =
  "You inspect a local project with list, search, and read. Use those tools before answering questions about files. Stay inside the project.";

/**
 * 单 Agent 的轮次循环。
 *
 * 它**只编排**：调模型、把工具请求交给 `ToolInvoker`、把观察回灌、再调模型。
 * 它不直接读文件、不持有密钥、不自己批准写入——真正动手在工具执行器和
 * 副作用链那一侧。
 *
 * 已有工具结果时**直接续跑**，不插入假的用户消息。
 */
export async function runAgentLoop(input: {
  host: PrologueHost;
  start: StartRunInput;
  /** 这一轮冻住的配方：轮次上限、工具名单、模式限制。 */
  frozen: FrozenStart;
  /** 人对这次运行的控制：停止、暂停、转向。 */
  control: AgentControl;
  /** 工具调用器。核对、过门、观察有界都在它那边。 */
  invoker: ToolInvoker;
  /** 真正干活的执行器——**插件缝**，App 可以整个换掉。 */
  runTool: ToolRunner;
  /** 告诉模型有哪些工具可用。已经按可用性和名单筛过。 */
  toolSpecs: readonly ToolSpec[];
  /** 这次调用走哪条协议线。由装配根挑好传进来——循环不认识具体协议。 */
  adapter: ProtocolAdapter;
  /** 和单次调用同一个解析器。血缘核对在它里面。 */
  bindAttachments: (bindings: readonly ResourceBinding[], nowMs: number) => BoundAttachments;
  /** 跨次预算。**每一轮都要问**，不是开始时问一次。 */
  usage: UsageLedger;
  previousFingerprint?: string;
  now: () => Promise<ClockReading>;
  emit: (event: ModelEvent) => void;
  isCancelled: () => boolean;
  setHandleId: (id: string | undefined) => void;
}): Promise<void> {
  const transcript: WireMessage[] = [
    { kind: "text", role: "system", text: SYSTEM },
    ...input.start.messages.map((message) => ({
      kind: "text" as const,
      role: message.role,
      text: message.text,
    })),
  ];

  for (let turn = 0; turn < input.frozen.maxTurns; turn += 1) {
    // 人按了暂停/停止就停在模型边界，不是掐在半路。
    if (input.control.shouldHaltAtBoundary()) {
      input.emit({ type: "cancelled" });
      return;
    }
    // 转向在**下一个模型边界**生效：当轮已经冻住的东西一律不动。
    const steer = input.control.takeSteer();
    if (steer !== undefined) {
      transcript.push({ kind: "text", role: "user", text: steer });
    }
    if (input.isCancelled()) {
      input.emit({ type: "cancelled" });
      return;
    }
    const pending: ToolCall[] = [];
    let turnText = "";
    let failed = false;
    const parserEmit = (event: ModelEvent): void => {
      if (event.type === "tool-call") {
        pending.push(event.call);
        input.emit(event);
        return;
      }
      if (event.type === "text-delta") {
        turnText += event.text;
        input.emit(event);
        return;
      }
      if (event.type === "failed") {
        failed = true;
        input.emit(event);
      }
    };
    // 准备阶段也在保护里。循环里抛出来没人接的话，Run 会停在半路——
    // 既没结束也没失败，和单次调用那边是同一个坑。
    let bound: BoundAttachments;
    let wired: WireRequest;
    try {
      // 附件走和单次调用**同一道门**。循环里另开一条路就等于给自己留了
      // 个绕过核对的暗门——第一轮过了不代表后面每一轮都过，中途被撤或
      // 过期要立刻生效。
      bound = input.bindAttachments(
        input.start.attachments ?? [],
        (await input.now()).wallTimeMs,
      );
      // 协议怎么走线由 adapter 说了算；这里只管「这一轮要发什么」。
      // 预算先问。**上限已到就一轮也不发。** 循环里每一轮都要问——
      // 第一轮还在预算里不代表第十轮还在。
      input.usage.assertCanDispatch();
      const cache = decidePromptCache({
        state: { mode: input.start.promptCache ?? "off", fingerprint: input.previousFingerprint },
        // 循环里前缀每轮都在长，所以指纹按当前 transcript 算。
        fingerprint: `${transcript.length}`,
        providerSupports: input.adapter.supportsPromptCache,
      });
      // 旋钮不支持或体积超限也在这一步失败——**出网次数为零**。
      wired = prepareWire(
        input.adapter,
        {
          model: input.start.model,
          messages: input.start.messages,
          params: input.start.params ?? {},
          tools: input.toolSpecs,
          transcript,
          attachments: bound.wire,
          cache: { useCache: cache.useCache },
        },
        parserEmit,
      );
    } catch (error) {
      input.emit({ type: "failed", error: errorFromUnknown(error) });
      return;
    }
    try {
      const handle = await input.host.prepareModelNetwork({
    channel: "model",
        endpoint: input.start.endpoint,
        credentialRef: input.start.credentialRef,
        body: wired.body,
        attachments: bound.substitutions,
        timeoutMs: input.start.timeoutMs ?? 60_000,
        authScheme: wired.authScheme,
        extraHeaders: wired.extraHeaders,
      });
      input.setHandleId(handle.id);
      if (input.isCancelled()) {
        await input.host.cancelModelNetwork(handle);
        input.emit({ type: "cancelled" });
        return;
      }
      let frameBytes = 0;
      const outcome = await input.host.executeModelNetwork({
        handle,
        onFrame: (chunk) => {
          frameBytes += chunk.length;
          wired.parser.push(chunk);
        },
      });
      wired.parser.finish(outcome);
      // 每一轮记一笔。**来源是 `estimated`**——没解析对方回的头寸。
      input.usage.record({
        ...unknownUsage(),
        input: estimateTokens(wired.body.byteLength),
        output: estimateTokens(frameBytes),
      });
      if (outcome === "cancelled") {
        input.emit({ type: "cancelled" });
        return;
      }
    } catch (error) {
      if (input.isCancelled()) {
        input.emit({ type: "cancelled" });
        return;
      }
      wired.parser.fail(mapNetworkError(error));
    }
    input.setHandleId(undefined);
    if (failed) {
      return;
    }
    if (input.isCancelled()) {
      input.emit({ type: "cancelled" });
      return;
    }
    if (pending.length < 1) {
      input.emit({ type: "completed" });
      return;
    }
    transcript.push({ kind: "assistant-tools", text: turnText, calls: pending });
    for (const call of pending) {
      if (input.isCancelled()) {
        input.emit({ type: "cancelled" });
        return;
      }
      let text: string;
      try {
        // 开始输入给了名单就只有名单里的能调。**名单之外调用为零**——
        // 在这里就拦住，连 invoker 都不进。
        if (!isToolAllowed(input.frozen, call.name)) {
          throw createPrologueError(
            "AGENT_TOOL_NOT_ALLOWED",
            `"${call.name}" is not in this run's tool list.`,
          );
        }
        const observed = await input.invoker.invoke({
          request: { name: call.name, args: call.input },
          run: input.runTool,
          // 派出前再确认这一轮的模式限制没变。
          recheck: () => !input.control.shouldHaltAtBoundary(),
          now: await input.now(),
        });
        text = observed.text;
      } catch (error) {
        const mapped = errorFromUnknown(error);
        text = `${mapped.code}: ${mapped.safeMessage}`;
      }
      input.emit({ type: "tool-result", callId: call.id, name: call.name, text });
      transcript.push({ kind: "tool-result", callId: call.id, name: call.name, text });
    }
  }
  input.emit({
    type: "failed",
    error: createPrologueError("TOOL_FAILED", "The agent stopped after too many tool turns."),
  });
}


function mapNetworkError(error: unknown): import("../../kernel/core/index.js").PrologueError {
  const mapped = errorFromUnknown(error);
  if (
    mapped.code === "CANCELLED" ||
    mapped.code === "MODEL_HTTP_ERROR" ||
    mapped.code === "MODEL_NETWORK_FAILED"
  ) {
    return mapped;
  }
  return createPrologueError("MODEL_NETWORK_FAILED", mapped.safeMessage);
}
