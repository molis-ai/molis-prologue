import type { MemoryStore } from "../../memory/core/index.js";
/**
 * **一次 Agent 运行的事实与可变格子。**
 *
 * 只有类型。`startAgentRun` 的各段（见 `start-agent-run.ts`）靠它交接，不靠闭包捕获。
 */

import type { AgentControl, AgentStartInput, FrozenStart, InputHandlingLedger, TodoList } from "../../agent/core/index.js";
import type { FrozenCharacter } from "../../character/core/index.js";
import type {
  ContextCompactionSource,
  ContextCompactor,
  ContextPack,
  ConversationHistoryMessage,
  ConversationHistorySource,
  IgnoreRules,
} from "../../context/core/index.js";
import type { EffectChain, PolicySnapshot } from "../../effect-policy/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type {
  ModelEvent,
  ModelMessage,
  ModelParams,
  ModelProtocol,
  ModelTarget,
  PromptCacheMode,
  ResourceBinding,
  StartRunInput,
} from "../../model/core/index.js";
import type { EvidenceLedger } from "../../observability/core/index.js";
import type { QueuedInput, Run, Session } from "../../session/core/index.js";
import type { SkillRegistry } from "../../skill/core/index.js";
import type {
  AcknowledgementTargets,
  DeferredSplit,
  SystemToolName,
  ToolInvoker,
  ToolRegistration,
  ToolRunner,
} from "../../tool/core/index.js";
import type { WorkspaceMutator } from "../../workspace/core/index.js";
import type { AgentCollaboration } from "../../orchestration/core/index.js";
import type { AgentContextOptions } from "./agent-context.js";
import type { CollaborationCell } from "./agent-run-collaboration.js";
import type { AgentRunQueued } from "./agent-run-inputs.js";
import type { AgentRunGrants } from "./agent-permissions.js";
import type { ResolvedConfig } from "./config.js";
import type { SessionPackBinding } from "./session-pack-bindings.js";
import type { FrozenSubagentWorkspaces, SubagentRunOptions } from "./subagent-workspaces.js";
import type { SubagentWriteback } from "./subagent-writeback.js";
import type { subagentDispatcher } from "./surfaces.js";
import type { Runtime } from "./runtime.js";

/** 一次开跑挑中的记忆。只有引用和版本。 */
export interface MemoryChoice {
  readonly retrieval?: NonNullable<Extract<ModelEvent, { type: "memory-recalled" }>["retrieval"]>;
  readonly method: "pinned" | "recall";
  readonly segmentation: "given" | "cjk-bigram";
  readonly injected: readonly { readonly id: string; readonly version: number }[];
  readonly omitted: readonly { readonly id: string; readonly version: number }[];
  readonly unavailable: readonly string[];
}

/** 告诉模型的工具名单：名字、说明、参数形状。 */
type ToolSpecs = readonly { name: string; description: string; parameters: Readonly<Record<string, unknown>> }[];

/**
 * 一次 Agent 运行**这一次的**事实：每一段读它、往里放自己算出来的东西，编排最后拿它收尾。
 *
 * 它不是容器，也不是服务定位器：**成员是固定的、有类型的**，谁往里放什么写在各段的返回类型里
 * （`Pick<AgentLaunch, …>`），谁读什么写在各段开头的解构里。原来这些都是 `startAgentRun` 里的局部
 * `const`，被一千多行闭包捕获着；拆开之后，捕获变成了显式的读取。
 *
 * 约定：
 *  · 放进去就**不再变**——会变的七样在 `RunCells` 里；
 *  · `startInput` 在第一段之前就在；`run`、`packed` 晚一点才有，所以通过带就绪检查的延迟读口在闭包里访问，早读明确失败。
 */
export interface AgentLaunch {
  readonly startInput: Parameters<Runtime["startAgentRun"]>[0];

  // ── 准入
  readonly rootRef: ExactRef<"authorized-root"> | undefined;
  readonly session: Session;
  readonly start: StartRunInput;
  readonly agent: AgentStartInput;
  readonly runTool: ToolRunner | undefined;
  readonly runCompactor: ContextCompactor | undefined;
  readonly input_context: AgentContextOptions | undefined;
  readonly history: "session" | undefined;
  /** App 说的带不带会话排队里的输入。不给按会话设置。 */
  readonly queuedChoice: AgentRunQueued | undefined;
  readonly subagentOptions: SubagentRunOptions | undefined;
  /** 这一跑绑的任务图节点（App 给的，已冻）。没绑就是 `undefined`。 */
  readonly collaboration: AgentCollaboration | undefined;
  readonly noWorkspace: boolean;
  readonly appMode: boolean;
  readonly rootless: boolean;
  readonly grants: AgentRunGrants | undefined;
  readonly installed: SessionPackBinding | undefined;
  readonly appModeAllowed: readonly string[];

  // ── 冻配方
  readonly config: ResolvedConfig;
  readonly heldCompactor: ContextCompactor | undefined;
  readonly compactAboveTokens: number;
  readonly windowTokens: number;
  readonly continueWhenCompactionFails: boolean;
  readonly visibleHere: (name: string) => boolean;
  readonly available: SystemToolName[];
  readonly skillSnapshot: SkillRegistry;
  readonly frozenWorkspaces: FrozenSubagentWorkspaces | undefined;
  readonly resolved: FrozenStart;

  // ── 幂等提交
  readonly historyMessages: readonly ConversationHistoryMessage[] | undefined;
  /** 从会话排队里带进这一跑的那几条（开场即在上下文里）。 */
  readonly carried: readonly QueuedInput[];
  /** 这条会话已知的键：控制面的键表从它起头。 */
  readonly knownKeys: ReadonlyMap<string, { readonly inputId: string; readonly fingerprint: string }>;
  readonly textMounted: readonly {
    readonly text: string;
    readonly origin: string;
    readonly required: true;
  }[];
  readonly frozen: FrozenStart;

  // ── 工具面
  readonly lineageDepth: number;
  readonly scoped: {
    readonly effects: EffectChain;
    readonly revoke: () => void;
  } | undefined;
  readonly runEffects: EffectChain;
  readonly mutator: WorkspaceMutator | undefined;
  readonly visibleCatalog: () => readonly ToolRegistration[];
  readonly ceilingTools: string[];
  readonly splitSpecs: () => {
    readonly all: ToolSpecs;
    readonly split: DeferredSplit;
    /** 这一轮 `acknowledge-inputs` 收哪几种有条件的目标。说明和校验认同一份（见 `requestTools`）。 */
    readonly targets: AcknowledgementTargets;
  };
  readonly toolSpecs: () => ToolSpecs;
  /** 组请求时取的那一份：和 `toolSpecs` 同一份名单，顺手把同一次算出的目标冻进 `runCells.acknowledgementTargets`。 */
  readonly requestTools: () => ToolSpecs;
  /** 这一轮只列了名字的延后工具：请求不带它们的形状，模型照名字调用照收。 */
  readonly listedToolNames: () => readonly string[];

  // ── 上下文与策略快照
  readonly promptMessages: readonly ModelMessage[];
  readonly packFor: (who: FrozenCharacter) => Promise<{
    readonly pack: ContextPack;
    readonly ignore: IgnoreRules;
  }>;
  readonly assembledContext: {
    readonly pack: ContextPack;
    readonly ignore: IgnoreRules;
  };
  readonly runMemory: MemoryStore | undefined;
  readonly memoryUsed: MemoryChoice | undefined;
  readonly assertMemoryCurrent: () => Promise<() => void>;
  readonly splitPack: (one: ContextPack) => {
    readonly recipe: readonly ModelMessage[];
    readonly opening: readonly {
      readonly role: "user";
      readonly text: string;
      readonly source: ContextCompactionSource;
      readonly origin?: string;
      readonly preserve: boolean;
    }[];
  };
  readonly opening: (
      | {
          readonly role: "user";
          readonly text: string;
          readonly source: ContextCompactionSource;
          readonly origin?: string;
          readonly preserve: boolean;
        }
      | {
          origin?: string;
          role: "user" | "assistant";
          text: string;
          source: ConversationHistorySource;
          preserve: false;
        }
    )[];
  readonly policySnapshot: PolicySnapshot;

  // ── 协作者
  readonly control: AgentControl;
  /** 这一跑的输入处理说明账（模型自称怎么处理读到的输入，以及有界提醒）。 */
  readonly inputHandling: InputHandlingLedger;
  readonly evidence: EvidenceLedger;
  readonly judgeAgainstObjective: () => Promise<{
    readonly mayFinish: boolean;
    readonly missing: readonly string[];
    readonly giveUp: boolean;
  }>;
  readonly todo: TodoList;
  readonly invoker: ToolInvoker;
  readonly remindedSkills: Set<string>;
  readonly remindedSubagents: Set<string>;
  readonly writeback: SubagentWriteback;
  readonly parentIntent: {
    isCancelled: () => boolean;
    onCancel: (_listener: () => void) => (() => void);
  };
  readonly dispatchChild: () => ReturnType<typeof subagentDispatcher>;

  // ── 工具执行
  readonly runSignal: {
    current: AbortSignal | undefined;
  };
  readonly executor: ToolRunner;
  readonly packed: {
    params: ModelParams;
    messages: readonly ModelMessage[];
    rootRef?: ExactRef<"authorized-root">;
    protocol: ModelProtocol;
    endpoint: string;
    model: string;
    credentialRef: ExactRef<"credential">;
    fallback?: readonly ModelTarget[];
    timeoutMs?: number;
    attachments?: readonly ResourceBinding[];
    promptCache?: PromptCacheMode;
  };

  // ── 开跑
  readonly run: Run;
}

/**
 * 一次 Run 运行期间会变的十一格。读写都走它，不再是局部变量。
 *
 *  · `currentRunId`：驱动器一开跑就填；工具在循环里跑，所以写盘那一刻必然已填；
 *  · `character`：这一次由哪个角色干活，同 Run 接管换的就是它；
 *  · `currentPrompt`：循环每一轮现取的那份配方（接管后重打一包放到这里，指纹跟着换）；
 *  · `requestRunCancel` / `flushRunProgress` / `emitToRun`：Run 一开跑才有的出口；
 *  · `remindedChecks`：已经报过的检查数，只报新的；
 *  · `foundTools`：`find-tools` 交出过形状的延后工具，之后的请求声明它们；
 *  · `collaboration`：开了尝试之后的绑定位置（见 `agent-run-collaboration.ts`），没绑的跑一直是 `undefined`；
 *  · `hasTodos` / `acknowledgementTargets`：待办清单有没有项，和这一轮请求带出去的 `acknowledge-inputs` 目标种类。
 */
export interface RunCells {
  currentRunId: string | undefined;
  character: FrozenCharacter;
  currentPrompt: { messages: readonly ModelMessage[]; fingerprint: string };
  requestRunCancel: () => Promise<void>;
  flushRunProgress: (() => Promise<void>) | undefined;
  emitToRun: ((event: ModelEvent) => void) | undefined;
  remindedChecks: number;
  /**
   * `find-tools` 交出过形状的延后工具：这一跑之后的请求带上它们的 schema。开跑时从接着的那段历史里的
   * `tools-found` 接上，所以重启、回放之后还是同一份。
   */
  foundTools: Set<string>;
  /** 开了尝试之后才有：这一跑绑定的位置和那次尝试。板工具、`acknowledge-inputs` 都从这里取，不从模型参数读。 */
  collaboration: CollaborationCell | undefined;
  /** 这一跑的待办清单此刻有没有项。清单在协作者那一段才造（`agent-run-collaborators.ts`），造好之前一直是空的。 */
  hasTodos: () => boolean;
  /**
   * 这一轮请求带出去的 `acknowledge-inputs` 目标种类：组请求时冻住（`requestTools`），校验认它。还没组过请求时没有。
   */
  acknowledgementTargets: AcknowledgementTargets | undefined;
}
