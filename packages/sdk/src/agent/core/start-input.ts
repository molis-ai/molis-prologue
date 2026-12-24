import { fingerprintJson, fingerprintText, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { boundedTurns } from "./budget.js";
import type { NetworkAllowance } from "../../host/core/index.js";
import { freezeReferenceKinds, type Posture, type QuestionnaireLimits, type SandboxPosture } from "../../effect-policy/core/index.js";
import { validMoney, type ResourceBinding } from "../../model/core/index.js";
import { hasMemoryScene } from "../../character/core/index.js";
import { assertMemoryMeta, freezeMemoryFacts, type MemoryCallerContext, type MemoryScope, type MemoryRecallReference } from "../../memory/core/index.js";
import {
  readAgentMode,
  resolveModeLimits,
  type AgentMode,
  type ModeCapabilities,
  type ModeLimits,
} from "./modes.js";

/** One mounted text. */
export interface MountedText extends ResourceBinding {
  /**
   * The App's own name for it, when it need not vanish with this Run. It then stays in the conversation where it was told, as the
   * same data in the same words, until its resource is revoked or a compaction takes it. No compaction does while a Run that mounts
   * it lasts, also when an earlier Run told it: only what the running one does not mount. Told again only when the text differs from
   * what already stands under this name; the newest one holds, also in Runs that mount nothing under it. To end a state, tell the
   * new one under the same name ("no object is open"). Without it the text is there for this Run alone.
   */
  readonly stays?: string;
}

/**
 * 一次 Agent 开始的输入。
 *
 * **幂等键**：同一键同一内容只产生一次 Run，同一键不同内容冲突。
 * 其余字段都是「可以更窄」的方向——**任一层都不能突破父亲 ∩ Host ∩ 策略**。
 */
export interface AgentStartInput {
  /**
   * 任意非空文字。内部规整成一个寻址片段（{@link agentStartKey}）；`findAgentStart` 给同一串就找得回来。
   * 不给由装配根现铸一个——那样这一次就没有「重发同一个请求」可言。
   */
  readonly idempotencyKey?: string;
  /**
   * 不给：会话装的包要先计划（`planning.planFirst`）就 `read-only`；否则冻住的沙箱可写就 `build`，只读就 `read-only`。
   */
  readonly mode?: string;
  /** 本轮工具名单。**不给表示不限制到更窄**，给了就只有这些能调。 */
  readonly toolNames?: readonly string[];
  /**
   * Tools shown to the model even though the bound character does not list them. Each still has to be in this
   * run's list and ceiling, so it never widens what the run may call. A subagent holding board steps gets the board
   * tools this way: it has to report on its steps whatever role it plays.
   */
  readonly grantedTools?: readonly string[];
  /** 可选。**不绑 Character 也能跑**，走默认执行者。 */
  readonly characterName?: string;
  /**
   * 精确的 Character 引用。
   *
   * 给了就冻住那一份档案，**并且只能收紧**——档案要的工具或沙箱比这一次
   * 的天花板宽，是扩权尝试，创建就失败。不给就是默认执行者。
   */
  readonly characterRef?: ExactRef<"character">;
  /** 想要的出网。只能比 Runtime 的更窄。 */
  readonly network?: NetworkAllowance;
  /** 相对授权根的工作目录。冻住之后转向改不了。 */
  readonly workingDirectory?: string;
  /**
   * 这一跑的四个上限。**四个各管各的**：轮次挡「绕圈子」，token 挡
   * 「话越说越长」，费用挡「换了个贵模型」，墙钟挡「卡住不动了」。
   */
  readonly budget?: {
    readonly maxTurns?: number;
    readonly maxTokens?: number;
    readonly maxCost?: { readonly amount: number; readonly currency: string };
    readonly maxWallClockMs?: number;
    /**
     * 一跑最多调多少次工具。
     *
     * 轮次拦不住它：一轮里可以并排发十几个工具调用，而那十几次都是
     * 真副作用。
     */
    readonly maxToolCalls?: number;
  };
  /**
   * 这一次的沙箱档。**只能更严**——一次开跑要不到 Runtime 没给的档位。
   */
  readonly sandbox?: SandboxPosture;
  /** 本轮 Skill 名单。不给表示不额外收窄。点了这一跑没有的名字：滤掉照跑，装配根记一条 `tool-names-ignored` 开发期诊断。 */
  readonly skillNames?: readonly string[];
  /** 本轮认哪几个 MCP 连接。不给表示不额外收窄。 */
  readonly mcpConnections?: readonly string[];
  /**
   * 这一跑的对象引用题能要哪几类对象。**给了就换掉 Runtime 那一份**（`config.tool.askUserReferenceKinds`）：
   * 模型在这一跑看到的 `refKinds` 只能取这几个名字，名单外的当场失败。同一台 Runtime 上不同项目装的东西不同，
   * 名单跟着项目走，不必为装了一个新插件重建 Runtime。核法与 Runtime 那一份相同；Runtime 没开 `reference`
   * 题型时给了就是 `AGENT_START_INVALID`。派出去的子任务沿用这一份。
   */
  readonly askUserReferenceKinds?: readonly Readonly<{ kind: string; title: string }>[];
  /**
   * 挂上资料源和资产。**挂了才看得见**——不给就一样都不挂。给名单只能是这台 Runtime 上登记过的
   * （点了没登记的是 `AGENT_START_WIDENS_ACCESS`）；给 `"all"` 就是开跑那一刻登记的全部（资料源只算搜得了的：
   * 有就绪索引、没撤销）。一台 Runtime 托管几个空间的 App 不该用 `"all"`：它会挂上别的空间的东西。
   * 子任务照父亲这一跑冻住的那份名单挂。
   */
  readonly mount?: {
    readonly sources?: readonly string[] | "all";
    readonly artifacts?: readonly string[] | "all";
    /**
     * 本 Runtime 已发布的文本资源。**精确引用，不是路径。**
     *
     * 省略或空数组按未提供处理，旧开始形状和指纹不变。
     */
    readonly textResources?: readonly MountedText[];
  };
  /**
   * 记忆注不注。**只能关不能开**：档案说不读，这一次说读，那是扩权。
   *
   * `pinned`：App 按自己的策略（开关、适用情境、授权）挑好的几条，精确引用。Runtime 开跑时逐条重读：
   * 删了的、墓碑的、暂停的、到期的一律不进包；其余按数据档注入、按预算裁，并在 Run 事件里记下用了哪几条、
   * 哪几条没放下。给了它就**不再**做内置召回。
   * `scopes`：内置召回查哪几个格子（不给就是原来的 `app` 那一格），按这一轮的话中文两字切词。
   */
  readonly memory?: {
    /** 可信 App 的调用场景；不是模型可写的授权参数。 */
    readonly consumer?: string;
    readonly currentScene?: string;
    /** Trusted App facts, frozen for this Run; never supplied by a model query. */
    readonly facts?: MemoryCallerContext["facts"];
    readonly readMode?: "explicit" | "task";
    /** Exact resident references; combined with point reads and optional task retrieval. */
    readonly resident?: readonly MemoryRecallReference[];
    readonly task?: boolean;
    /**
     * 开场按什么找记忆。不给就用这一轮的开场消息。
     *
     * 「照上次那个格式」这类短话几乎没有可匹配的词，而 App 手上有这件事的标题、当前对象、已选的引用。
     * 给了就用它代替开场消息去召回，事件里的 `retrieval.queryFrom` 记 `app`。**只影响找哪几条，
     * 不扩大范围或权限**；只在这一跑真会按文本召回时才收。
     */
    readonly taskText?: string;
    /** Skip all automatic opening memory, without changing explicit recollection. */
    readonly skip?: boolean;
    /** Show canonical identity with memory data and retain that entry during this Run. Defaults to false. */
    readonly addressable?: boolean;
    /**
     * What this opening recalls stays in the conversation where it was told: later Runs read it there, as long as that version
     * is still there and may be read, and do not tell it again. Off, it is gone when this Run ends.
     */
    readonly stays?: boolean;
    readonly recall?: boolean;
    readonly write?: boolean;
    readonly pinned?: readonly ExactRef<"memory">[];
    readonly scopes?: readonly { readonly scope: MemoryScope; readonly owner: string }[];
    /**
     * 这一跑只读哪些 namespace 的记忆（`null` 指没有 namespace 的条目）。**只收窄**：开场召回（常驻、任务、单一
     * `readMode`）与跑中按引用展开都按它筛，派出的孩子原样继承，续跑只能再收窄。名单外的条目和不存在一样：
     * 常驻引用点到它时静默拿不到，不报错。空名单一条都不读。点名读取也服从同一名单。
     */
    readonly filter?: { readonly namespace: string | null | readonly (string | null)[] };
    readonly budgetChars?: number;
    readonly budgetTokens?: number;
  };
  /** Optional per-run override merged over `config.agent.repeatNotice` (only notifies, never halts the run). */
  readonly repeatNotice?: Partial<import("./repeat-notice.js").RepeatNoticeLimits>;
  /** 这一轮跑哪几条护栏。不给就是全跑。**给了只能是子集**——关掉一条
   * 护栏是收紧还是放松，取决于护栏本身，所以名单只做交集。点了没装的
   * 名字直接失败（`GUARDRAIL_NOT_FOUND`）：App 以为在核的一条检查其实不在。 */
  readonly guardrailNames?: readonly string[];
}

/** 这一跑读记忆的范围单，冻成名单形状：条目的 namespace（没有就是 `null`）在名单里才读。 */
export interface FrozenMemoryFilter { readonly namespace: readonly (string | null)[] }

/**
 * 范围单只收窄，所以认不出的键不能丢（丢了就是放宽）：只收 `namespace`，别的一律拒。单个值冻成一项的名单；
 * 空名单合法，意思是一条都不读。
 */
export function freezeMemoryFilter(filter: NonNullable<NonNullable<AgentStartInput["memory"]>["filter"]>): FrozenMemoryFilter {
  const invalid = (): never => { throw createPrologueError("AGENT_START_INVALID", "memory.filter takes only namespace: a namespace, null, or a list of them."); };
  if (filter === null || typeof filter !== "object" || Array.isArray(filter) || Object.keys(filter).some((key) => key !== "namespace")) invalid();
  const given: unknown = filter.namespace;
  const values: readonly unknown[] = Array.isArray(given) ? given : given === undefined ? invalid() : [given];
  for (const one of values) {
    if (one === null) continue;
    if (typeof one !== "string") invalid();
    try { assertMemoryMeta({ namespace: one as string }); } catch { invalid(); }
  }
  return Object.freeze({ namespace: Object.freeze([...new Set(values as readonly (string | null)[])]) });
}

function snapshotFacts(memory: NonNullable<AgentStartInput["memory"]>, limits: Parameters<typeof freezeMemoryFacts>[1]): MemoryCallerContext["facts"] {
  const facts = Object.getOwnPropertyDescriptor(memory, "facts");
  if (!facts) return undefined;
  if (!("value" in facts) || !facts.enumerable) throw createPrologueError("AGENT_START_INVALID", "memory.facts must be plain data.");
  try { return freezeMemoryFacts(facts.value as MemoryCallerContext["facts"], limits); }
  catch { throw createPrologueError("AGENT_START_INVALID", "memory.facts must contain bounded applicability identifiers."); }
}

/** Hold the declaration before waiting. Resolve permissions against current authorities at admission. */
export function snapshotAgentRequest(input: AgentStartInput): AgentStartInput {
  const { memory, ...options } = input;
  if (!memory) return structuredClone(input);
  const facts = snapshotFacts(memory, null);
  const { facts: _facts, ...recipe } = memory;
  return { ...structuredClone(options), memory: { ...structuredClone(recipe), ...(facts && { facts }) } };
}

/** 记忆怎么挑，冻进这一次的事实（和指纹）。形状不对直接失败，不静默丢。 */
function freezeMemoryChoice(memory: AgentStartInput["memory"], limits: Parameters<typeof freezeMemoryFacts>[1]): {
  readonly consumer?: string;
  readonly currentScene?: string;
  readonly facts?: MemoryCallerContext["facts"];
  readonly readMode?: "explicit" | "task";
  readonly resident?: readonly MemoryRecallReference[];
  readonly task?: boolean;
  readonly taskText?: string;
  readonly skip?: boolean;
  readonly addressable?: boolean;
  readonly stays?: boolean;
  readonly pinned?: readonly ExactRef<"memory">[];
  readonly scopes?: readonly { readonly scope: MemoryScope; readonly owner: string }[];
  readonly filter?: FrozenMemoryFilter;
  readonly budgetChars?: number;
  readonly budgetTokens?: number;
} {
  if (memory === undefined) return {};
  const out: { consumer?: string; currentScene?: string; facts?: MemoryCallerContext["facts"]; readMode?: "explicit" | "task"; resident?: readonly MemoryRecallReference[]; task?: boolean; taskText?: string; skip?: boolean; addressable?: boolean; stays?: boolean; pinned?: readonly ExactRef<"memory">[]; scopes?: readonly { scope: MemoryScope; owner: string }[]; filter?: FrozenMemoryFilter; budgetChars?: number; budgetTokens?: number } = {};
  const facts = snapshotFacts(memory, limits);
  if (facts !== undefined) out.facts = facts;
  const search = memory.task ?? (memory.resident === undefined && memory.pinned === undefined);
  for (const flag of ["task", "skip", "addressable", "stays"] as const) {
    if (memory[flag] !== undefined) {
      if (typeof memory[flag] !== "boolean") throw createPrologueError("AGENT_START_INVALID", `memory.${flag} must be boolean.`);
      out[flag] = memory[flag];
    }
  }
  if (memory.skip === true && memory.readMode === "explicit") {
    throw createPrologueError("AGENT_START_INVALID", "Explicit recollection cannot be skipped.");
  }
  if (memory.resident !== undefined) out.resident = freezeResidentReferences(memory.resident);
  if (memory.taskText !== undefined) {
    if (typeof memory.taskText !== "string" || !memory.taskText.trim()) {
      throw createPrologueError("AGENT_START_INVALID", "memory.taskText needs nonempty text.");
    }
    if (memory.skip === true || !search) {
      throw createPrologueError("AGENT_START_INVALID", "memory.taskText needs an opening recall that searches by text.");
    }
    out.taskText = memory.taskText;
  }
  if (memory.consumer !== undefined || memory.currentScene !== undefined) {
    if (typeof memory.consumer !== "string" || !memory.consumer.trim()
      || typeof memory.currentScene !== "string" || !memory.currentScene.trim()) {
      throw createPrologueError("AGENT_START_INVALID", "Memory reads need a nonempty consumer and current scene from the App.");
    }
    out.consumer = memory.consumer;
    out.currentScene = memory.currentScene;
  }
  if (memory.readMode !== undefined) {
    if (!["explicit", "task"].includes(memory.readMode)) throw createPrologueError("AGENT_START_INVALID", "Unknown memory read intent.");
    out.readMode = memory.readMode;
  }
  if (memory.pinned !== undefined) {
    if (!Array.isArray(memory.pinned) || memory.pinned.some((ref) => ref?.kind !== "memory" || typeof ref.id !== "string" || !ref.id)) {
      throw createPrologueError("AGENT_START_INVALID", "memory.pinned takes exact memory references.");
    }
    out.pinned = Object.freeze(memory.pinned.map(ref => Object.freeze(validateExactRef(ref, "memory"))));
  }
  if (memory.scopes !== undefined) {
    const allowed: readonly MemoryScope[] = ["user", "app", "character", "session", "project"];
    if (!Array.isArray(memory.scopes) || memory.scopes.some((one) => !allowed.includes(one?.scope) || typeof one.owner !== "string" || !one.owner)) {
      throw createPrologueError("AGENT_START_INVALID", "memory.scopes takes scope and owner pairs.");
    }
    out.scopes = Object.freeze(memory.scopes.map((one) => Object.freeze({ scope: one.scope, owner: one.owner })));
  }
  if (memory.filter !== undefined) {
    out.filter = freezeMemoryFilter(memory.filter);
  }
  if (memory.budgetTokens !== undefined) {
    if (!Number.isSafeInteger(memory.budgetTokens) || memory.budgetTokens < 0) {
      throw createPrologueError("AGENT_START_INVALID", "memory.budgetTokens must be a nonnegative safe integer.");
    }
    out.budgetTokens = memory.budgetTokens;
  }
  if (memory.budgetChars !== undefined) {
    if (!Number.isSafeInteger(memory.budgetChars) || memory.budgetChars < 0) {
      throw createPrologueError("AGENT_START_INVALID", "memory.budgetChars must be a nonnegative safe integer.");
    }
    out.budgetChars = memory.budgetChars;
  }
  return out;
}

const SANDBOX_RANK: Readonly<Record<SandboxPosture, number>> = {
  "read-only": 0,
  "workspace-write": 1,
  "danger-full-access": 2,
};

/** Freeze the exact resident identities before asynchronous Run preparation. */
function freezeResidentReferences(references: readonly MemoryRecallReference[]): readonly MemoryRecallReference[] {
  if (!Array.isArray(references)) throw createPrologueError("AGENT_START_INVALID", "memory.resident requires exact memory references.");
  const scopes: readonly MemoryScope[] = ["user", "app", "character", "session", "project"];
  const seen = new Map<string, MemoryRecallReference>();
  return Object.freeze(references.flatMap((one) => {
    if (one === null || typeof one !== "object" || !scopes.includes(one.scope) || typeof one.owner !== "string" || !one.owner.trim()
      || one.ref?.kind !== "memory" || one.ref.revision !== 1
      || (one.version !== undefined && (!Number.isSafeInteger(one.version) || one.version < 1))) {
      throw createPrologueError("AGENT_START_INVALID", "A resident reference needs a valid scope, owner and canonical version.");
    }
    const ref = Object.freeze(validateExactRef(one.ref, "memory"));
    const fixed = Object.freeze({ scope: one.scope, owner: one.owner, ref, ...(one.version === undefined ? {} : { version: one.version }) });
    const previous = seen.get(ref.id);
    if (previous !== undefined) {
      if (previous.scope !== fixed.scope || previous.owner !== fixed.owner || previous.version !== fixed.version) {
        throw createPrologueError("AGENT_START_INVALID", "One resident reference cannot declare different identities or versions.");
      }
      return [];
    }
    seen.set(ref.id, fixed);
    return [fixed];
  }));
}

/**
 * 名单只能收窄。点了天花板里没有的名字**直接失败**——静默忽略会让人
 * 以为它在名单里，而「以为在名单里」正是最难查的一类错。
 */
function narrowNames(
  wanted: readonly string[] | undefined,
  ceiling: readonly string[],
  what: string,
  code: "AGENT_START_WIDENS_ACCESS" | "GUARDRAIL_NOT_FOUND" = "AGENT_START_WIDENS_ACCESS",
): readonly string[] | undefined {
  if (wanted === undefined) {
    return undefined;
  }
  const available = new Set(ceiling);
  const missing = wanted.filter(name => !available.has(name));
  if (missing.length > 0) {
    throw createPrologueError(
      code,
      `Start input asked for ${what} this run never had: ${missing.sort().join(", ")}.`,
    );
  }
  return Object.freeze([...wanted]);
}

/** 本来就当得了寻址片段的键：落盘层认它。 */
const ADDRESSABLE_KEY = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

/**
 * App 给的开始键规整成一个寻址片段：本来就合法的原样用，别的（中文、空格、斜杠、超长……）换成
 * `h-` 加 128 位摘要。同一串文字永远规整成同一个键，所以重发同一个请求、`findAgentStart` 都找得回来。
 * 摘要不是密码学的：键由同进程可信的 App 给，这里只防偶然撞车。空串报 `AGENT_START_INVALID`。
 */
export function agentStartKey(raw: string): string {
  if (typeof raw !== "string" || raw.length < 1) {
    throw createPrologueError(
      "AGENT_START_INVALID",
      "An Agent start key is non-empty text; leave it out to have one assigned.",
    );
  }
  if (ADDRESSABLE_KEY.test(raw)) return raw;
  return `h-${["a", "b", "c", "d"].map((salt) => fingerprintText(`${salt}|${raw}`)).join("")}`;
}

/** 冻住的这一轮配方。转向和续跑都改不了它。 */
export interface FrozenStart {
  readonly idempotencyKey: string;
  readonly limits: ModeLimits;
  /** 有效工具名单。`undefined` 表示不额外收窄。 */
  readonly toolNames: readonly string[] | undefined;
  readonly characterName: string | undefined;
  readonly network: NetworkAllowance;
  readonly workingDirectory: string;
  readonly maxTurns: number;
  readonly maxTokens: number | undefined;
  /** 这一跑的费用上限。**带币种。** */
  readonly maxCost: { readonly amount: number; readonly currency: string } | undefined;
  /** 这一跑的墙钟上限。 */
  readonly maxWallClockMs: number | undefined;
  /** 这一跑的工具次数上限。**轮次拦不住并排发出去的那十几次。** */
  readonly maxToolCalls: number | undefined;
  /** 这一轮冻住的沙箱档。 */
  readonly sandbox: SandboxPosture;
  /** 有效 Skill 名单。`undefined` 表示不额外收窄。 */
  readonly skillNames: readonly string[] | undefined;
  /** 有效 MCP 连接名单。`undefined` 表示不额外收窄。 */
  readonly mcpConnections: readonly string[] | undefined;
  /** 这一跑自己的对象种类名单。**只有给了才出现**，没给时开始指纹与原来相同。 */
  readonly askUserReferenceKinds?: readonly Readonly<{ kind: string; title: string }>[];
  /** Exact registrations for this Run's source names, independent of the ready index version. */
  readonly mountedSourceRefs?: readonly ExactRef<"source">[];
  /** 挂上的资料源和资产。**没挂的这一轮看不见。** */
  readonly mount: {
    readonly sources: readonly string[];
    readonly artifacts: readonly string[];
    /**
     * 开始时冻住的文本资料引用。**只有非空才出现**——省略或空数组
     * 不进这份对象，旧开始指纹保持原样。正文不在这里。
     */
    readonly textResources?: readonly MountedText[];
  };
  /** 记忆注不注。已经和档案求过交。怎么挑（`pinned` / `scopes` / `budgetChars`）只有给了才出现，旧开始指纹不变。 */
  readonly memory: {
    readonly consumer?: string;
    readonly currentScene?: string;
    /** Trusted App facts, frozen for this Run; never supplied by a model query. */
    readonly facts?: MemoryCallerContext["facts"];
    readonly readMode?: "explicit" | "task";
    /** Exact resident references; combined with point reads and optional task retrieval. */
    readonly resident?: readonly MemoryRecallReference[];
    readonly task?: boolean;
    /** App 给的开场召回文本；只有给了才出现，旧开始指纹不变。 */
    readonly taskText?: string;
    /** Skip all automatic opening memory, without changing explicit recollection. */
    readonly skip?: boolean;
    /** Show canonical identity with memory data and retain that entry during this Run. Defaults to false. */
    readonly addressable?: boolean;
    readonly stays?: boolean;
    readonly recall: boolean;
    readonly write: boolean;
    readonly pinned?: readonly ExactRef<"memory">[];
    readonly scopes?: readonly { readonly scope: MemoryScope; readonly owner: string }[];
    /** 只读哪些 namespace；只有给了才出现，旧开始指纹不变。 */
    readonly filter?: FrozenMemoryFilter;
    readonly budgetChars?: number;
    readonly budgetTokens?: number;
  };
  /** Optional per-run override merged over `config.agent.repeatNotice`. */
  readonly repeatNotice?: Partial<import("./repeat-notice.js").RepeatNoticeLimits>;
  /** 有效护栏名单。`undefined` 表示全跑。 */
  readonly guardrailNames: readonly string[] | undefined;
  /**
   * 这一跑显式获授的子目录上限。不给就是未配置，沿用旧同根用法。
   *
   * **进同一份开始指纹**：相同开始键换目录集合、required 或冻结档位
   * 不能悄悄复用原权限。不含 root 能力、路径或观察回调。
   */
  readonly subagentWorkspaces?: {
    readonly requireWorkspace: boolean;
    readonly parentReads?: true;
    readonly workspaces: readonly {
      readonly id: string;
      readonly rootId: string;
      readonly rootRevision: number;
      readonly posture: SandboxPosture;
    }[];
  };
  /**
   * 这一跑绑的任务图板与开跑时持的节点（`startAgentRun({ collaboration })`）。没绑就没有这一栏，旧指纹不变；
   * 只绑板时没有 `node`。
   *
   * **进同一份开始指纹**：相同开始键换了板或节点，等于换了这一跑能改哪张图，是冲突不是复用。
   * 代次不在这里：它是开尝试那一刻读的，不是配方的一部分。
   */
  readonly collaboration?: { readonly board: string; readonly node?: string };
  /** 内容指纹。幂等键碰撞时用它判「同键不同内容」。 */
  readonly fingerprint: string;
}

/**
 * 同步复制并校验文本资料绑定。**第一次 await 前必须已经冻住**，
 * 调用方事后改传入数组或对象不能换掉这一轮认的引用和身份。
 *
 * 省略或空数组按未提供处理，保持旧开始形状。
 */
function freezeTextResourceBindings(
  input: readonly MountedText[] | undefined,
): readonly MountedText[] | undefined {
  if (input === undefined) {
    return undefined;
  }
  if (!Array.isArray(input)) {
    throw createPrologueError(
      "AGENT_START_INVALID",
      "Mounted text resources must be a list of exact resource bindings.",
    );
  }
  if (input.length === 0) {
    return undefined;
  }
  const copied: MountedText[] = [];
  for (const item of input) {
    if (typeof item !== "object" || item === null) {
      throw createPrologueError(
        "AGENT_START_INVALID",
        "Each mounted text resource needs an exact resource ref and a role.",
      );
    }
    const value = item as { readonly ref?: unknown; readonly as?: unknown; readonly stays?: unknown };
    if (value.as !== "original" && value.as !== "derived") {
      throw createPrologueError(
        "AGENT_START_INVALID",
        'A mounted text resource role must be "original" or "derived".',
      );
    }
    let ref: ExactRef<"resource">;
    try {
      ref = validateExactRef(value.ref, "resource");
    } catch {
      throw createPrologueError(
        "AGENT_START_INVALID",
        "Each mounted text resource needs an exact resource ref.",
      );
    }
    const { stays } = value;
    if (stays !== undefined && (typeof stays !== "string" || !/^[\w.:-]{1,64}$/.test(stays) || copied.some(one => one.stays === stays))) {
      throw createPrologueError(
        "AGENT_START_INVALID",
        "The name a mounted text stays under is 1 to 64 letters, digits, dots, colons, dashes or underscores, and each name is used once.",
      );
    }
    copied.push(
      Object.freeze({
        ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
        as: value.as,
        ...(stays !== undefined && { stays }),
      }),
    );
  }
  return Object.freeze(copied);
}

/** 出网只能求交：开始输入想放开 Runtime 没给的通道，直接失败。 */
function intersectNetwork(wanted: NetworkAllowance | undefined, ceiling: NetworkAllowance): NetworkAllowance {
  if (wanted === undefined) {
    return ceiling;
  }
  for (const channel of ["model", "web", "loopback"] as const) {
    if (wanted[channel] === true && ceiling[channel] !== true) {
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        `Start input asked for "${channel}" egress, which this Runtime never allowed.`,
      );
    }
  }
  return {
    model: wanted.model === true && ceiling.model === true,
    web: wanted.web === true && ceiling.web === true,
    loopback: wanted.loopback === true && ceiling.loopback === true,
  };
}

/**
 * 解析并冻住。
 *
 * 所有「可带字段」都在这里求交一次；求交之后**这一轮的权限就定了**，
 * 转向、续跑都只能在这个范围里走。
 */
export function freezeStart(input: {
  readonly memoryLimits?: Parameters<typeof freezeMemoryFacts>[1];
  readonly start: AgentStartInput;
  readonly posture: Posture;
  readonly assembled: ModeCapabilities;
  /** Runtime 的出网上限。 */
  readonly networkCeiling: NetworkAllowance;
  /**
   * 没点名轮次时用几轮。装配根按 `config.agent.maxTurns` 发下来。
   * 写代码要得多，问一句要得少——所以它是配置。
   */
  readonly defaultMaxTurns: number;
  /** `read-only` 认哪几条只读命令。装配根按 `config.agent.diagnosticCommands` 发下来。 */
  readonly diagnosticCommands?: readonly string[];
  /** 这台 Runtime 开没开对象引用题（`config.tool.askUserQuestionTypes` 含 `reference`）。 */
  readonly referenceQuestions?: boolean;
  /** 问卷上界（`config.tool.questionnaire`）：开跑时给的种类名单和开题、答题按同一份核。不给按缺省。 */
  readonly questionnaireLimits?: QuestionnaireLimits;
  /**
   * 这条会话装的那个包要不要先计划（`planning.planFirst`）。要的话没点名模式时用 `read-only`；
   * 不要（或没装包）时按冻住的沙箱：可写就 `build`，只读就 `read-only`。
   */
  readonly planFirst?: boolean;
  /**
   * 没点名墙钟时用多久。装配根按 `config.agent.maxWallClockMs` 发下来。
   *
   * **有个默认值**：轮次和 token 都拦不住「一次调用挂住不动」，那种
   * 跑法没有墙钟就永远停不下来。
   */
  readonly defaultWallClockMs?: number;
  /** 已装配的工具名单。开始输入点的名字与它求交，不在里面的滤掉。 */
  readonly availableToolNames: readonly string[];
  /** 这一次能挑的 Skill、MCP 连接、护栏、资料源、资产的天花板。 */
  readonly available?: {
    readonly skillNames?: readonly string[];
    readonly mcpConnections?: readonly string[];
    readonly guardrailNames?: readonly string[];
    readonly sources?: readonly string[];
    /**
     * `mount.sources: "all"` 挂哪几个：登记了、而且现在搜得了的（有就绪索引、没撤销）。不给就是 `sources` 那一份。
     * 还没建好索引的不算进「全部」——挂上了搜它会让整次开跑失败。
     */
    readonly searchableSources?: readonly string[];
    readonly artifacts?: readonly string[];
  };
  /**
   * 档案那一层的默认。**开始输入没写就落到这里，再落到 Runtime**——
   * 而且每一层都只能比上一层更窄。
   */
  readonly profile?: {
    readonly sandbox?: SandboxPosture;
    readonly memory?: { readonly recall: boolean; readonly write: boolean };
  };
  /**
   * 父 Run 冻结的子目录权限集合。不给模型开裸根入口；只进开始事实
   * 和幂等比较。档位是开跑当时的上限。
   */
  readonly subagentWorkspaces?: {
    readonly requireWorkspace: boolean;
    readonly parentReads?: true;
    readonly workspaces: readonly {
      readonly id: string;
      readonly rootId: string;
      readonly rootRevision: number;
      readonly posture: SandboxPosture;
    }[];
  };
  /** 绑的任务图板与（可选的）节点；已在准入时冻成只含 board 与 node 的副本。 */
  readonly collaboration?: { readonly board: string; readonly node?: string };
}): FrozenStart {
  const { start } = input;
  // 装配根在没给时已经铸了一个；直接调用这里的得自己给。
  if (start.idempotencyKey === undefined) {
    throw createPrologueError(
      "AGENT_START_INVALID",
      "freezeStart needs an idempotency key; startAgentRun assigns one when the App leaves it out.",
    );
  }
  const idempotencyKey = agentStartKey(start.idempotencyKey);

  const network = intersectNetwork(start.network, input.networkCeiling);

  /*
   * 点了这台 Runtime 没有（或没装配）的工具名：**求交滤掉，照常开跑**。旧名单里留着已退役的工具名、
   * 换包前存下的配置都会走到这里——为一个不存在的名字拒跑整轮不值。装配根另记一条开发期诊断（`tool-names-ignored`）。
   */
  const toolNames: readonly string[] | undefined = start.toolNames === undefined
    ? undefined
    : Object.freeze(start.toolNames.filter((name) => input.availableToolNames.includes(name)));

  const workingDirectory = start.workingDirectory ?? ".";
  if (workingDirectory.startsWith("/") || workingDirectory.split("/").includes("..")) {
    throw createPrologueError(
      "AGENT_START_WIDENS_ACCESS",
      "A working directory must stay inside the authorized root.",
    );
  }

  const available = input.available ?? {};
  const profile = input.profile ?? {};

  /*
   * 沙箱档**三层收窄**：Runtime → 档案 → 这一次。
   *
   * 档案那一层取更严的（`characters.freeze` 已把档案偏好夹到天花板）；
   * 这一次要得更宽则**直接失败**，不是悄悄夹到天花板。
   *
   * 夹住的话，一个写了 `danger-full-access` 的 App 拿到的是 `read-only`
   * 而且永远不知道——和出网那一档同一个道理，所以同一种处理。
   */
  const strictest = (one: SandboxPosture, two: SandboxPosture): SandboxPosture =>
    SANDBOX_RANK[one] <= SANDBOX_RANK[two] ? one : two;
  const ceilingSandbox =
    profile.sandbox === undefined
      ? input.posture.sandbox
      : strictest(input.posture.sandbox, profile.sandbox);
  if (start.sandbox !== undefined) {
    if (!Object.hasOwn(SANDBOX_RANK, start.sandbox)) {
      throw createPrologueError(
        "AGENT_START_INVALID",
        `Unknown sandbox posture "${String(start.sandbox)}".`,
      );
    }
    if (SANDBOX_RANK[start.sandbox] > SANDBOX_RANK[ceilingSandbox]) {
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        `Start input asked for the "${start.sandbox}" sandbox; this run never had more than ` +
          `"${ceilingSandbox}".`,
      );
    }
  }
  const sandbox = start.sandbox ?? ceilingSandbox;

  /*
   * 没点名就用默认那一档：包要先计划就 `read-only`；否则看冻住的沙箱——可写就 `build`（这一跑本来就许写，
   * 默认只读等于叫每个 App 都点一次名），只读就 `read-only`。点了名的照点的算：收窄仍归模式、姿态和档案三层求交。
   */
  const mode: AgentMode = readAgentMode(start.mode ?? (input.planFirst === true || sandbox === "read-only" ? "read-only" : "build"));
  const limits = resolveModeLimits({
    mode,
    posture: { ...input.posture, sandbox },
    assembled: input.assembled,
    ...(input.diagnosticCommands === undefined
      ? {}
      : { diagnosticCommands: input.diagnosticCommands }),
  });

  /*
   * 记忆**只能关不能开**：档案说不读、这一次说读是扩权。上限来自档案（`memoryPolicyOf`：
   * 没写偏好时装了记忆就读）；不绑档案的默认执行者和没写偏好的档案同一条：App 给了场景就读，
   * 永不写（113-7 `A-04`，不带角色的子任务就是助理分身，读的是父亲那份配方）。
   */
  const memoryCeiling = profile.memory ?? { recall: hasMemoryScene(start.memory), write: false };
  const narrowMemory = (want: boolean | undefined, ceiling: boolean, what: string): boolean => {
    if (want === true && !ceiling) {
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        `Start input asked to ${what} memory, which this executor never does.`,
      );
    }
    return want === false ? false : ceiling;
  };

  // 点名要哪几条、查哪几格，也是“读记忆”：档案不读的执行者，点名同样是扩权。
  const memoryChoice = freezeMemoryChoice(start.memory, input.memoryLimits);
  if ((memoryChoice.pinned !== undefined || memoryChoice.scopes !== undefined || memoryChoice.resident !== undefined || memoryChoice.task === true) && !memoryCeiling.recall) {
    throw createPrologueError("AGENT_START_WIDENS_ACCESS", "Start input named memories to recall, which this executor never does.");
  }

  const textResources = freezeTextResourceBindings(start.mount?.textResources);
  if (start.budget?.maxCost !== undefined && !validMoney(start.budget.maxCost)) {
    throw createPrologueError("AGENT_START_INVALID", "budget.maxCost needs a non-negative amount and a currency.");
  }
  const referenceKinds = start.askUserReferenceKinds === undefined ? undefined
    : input.referenceQuestions !== true
      ? (() => { throw createPrologueError("AGENT_START_INVALID", 'askUserReferenceKinds needs this Runtime to ask "reference" questions (config.tool.askUserQuestionTypes).'); })()
      : freezeReferenceKinds(start.askUserReferenceKinds, (detail) => createPrologueError("AGENT_START_INVALID", `askUserReferenceKinds ${detail}`),
        input.questionnaireLimits);
  // 不给就一样都不挂；给名单只能是登记过的；`"all"` 是开跑那一刻登记的全部。
  const mounted = (wanted: readonly string[] | "all" | undefined, ceiling: readonly string[], all: readonly string[], what: string): readonly string[] =>
    wanted === "all" ? Object.freeze([...all]) : narrowNames(wanted, ceiling, what) ?? [];
  const mount = Object.freeze({
    sources: mounted(start.mount?.sources, available.sources ?? [], available.searchableSources ?? available.sources ?? [], "sources"),
    artifacts: mounted(start.mount?.artifacts, available.artifacts ?? [], available.artifacts ?? [], "artifacts"),
    ...(textResources === undefined ? {} : { textResources }),
  });

  const repeatNotice = (() => {
    const raw = start.repeatNotice;
    if (raw === undefined) return undefined;
    const valid = (value: unknown): number | undefined =>
      value === Infinity ? Infinity : typeof value === "number" && Number.isFinite(value) && value >= 1 ? Math.floor(value) : undefined;
    const next: { consecutiveErrors?: number; repeatedCalls?: number; repeatedText?: number } = {};
    const ce = valid(raw.consecutiveErrors);
    const rc = valid(raw.repeatedCalls);
    const rt = valid(raw.repeatedText);
    if (ce !== undefined) next.consecutiveErrors = ce;
    if (rc !== undefined) next.repeatedCalls = rc;
    if (rt !== undefined) next.repeatedText = rt;
    return Object.keys(next).length === 0 ? undefined : Object.freeze(next);
  })();

  const frozen = {
    sandbox,
    ...(repeatNotice === undefined ? {} : { repeatNotice }),
    // 点了这一跑没有的 Skill：滤掉照跑（和工具名单同一条），开发期诊断由装配根记。
    skillNames: start.skillNames === undefined ? undefined
      : Object.freeze(start.skillNames.filter((name) => (available.skillNames ?? []).includes(name))),
    mcpConnections: narrowNames(
      start.mcpConnections,
      available.mcpConnections ?? [],
      "MCP connections",
    ),
    mount,
    ...(referenceKinds === undefined ? {} : { askUserReferenceKinds: referenceKinds }),
    memory: Object.freeze({
      recall: narrowMemory(start.memory?.recall, memoryCeiling.recall, "recall"),
      write: narrowMemory(start.memory?.write, memoryCeiling.write, "write"),
      ...memoryChoice,
    }),
    guardrailNames: narrowNames(
      start.guardrailNames,
      available.guardrailNames ?? [],
      "guardrails",
      "GUARDRAIL_NOT_FOUND",
    ),
    idempotencyKey,
    limits,
    toolNames,
    characterName: start.characterName,
    network,
    workingDirectory,
    maxTurns: boundedTurns(start.budget?.maxTurns, input.defaultMaxTurns),
    maxTokens: start.budget?.maxTokens,
    maxCost: start.budget?.maxCost && Object.freeze({ ...start.budget.maxCost }),
    maxWallClockMs: start.budget?.maxWallClockMs ?? input.defaultWallClockMs,
    maxToolCalls: start.budget?.maxToolCalls,
    ...(input.subagentWorkspaces === undefined
      ? {}
      : { subagentWorkspaces: input.subagentWorkspaces }),
    ...(input.collaboration === undefined ? {} : { collaboration: input.collaboration }),
  };
  /*
   * 指纹里点了 `"all"` 的那一项记 `"all"` 本身，不记展开的名单：同一个键重发时，之后多登记了资料源或资产
   * 不该让它变成「同键不同内容」的冲突（重发按账上那份名单走）。没点 `"all"` 时形状与原来逐字相同。
   */
  const fingerprinted = start.mount?.sources !== "all" && start.mount?.artifacts !== "all" ? frozen : {
    ...frozen,
    mount: { ...mount, ...(start.mount?.sources === "all" ? { sources: "all" } : {}), ...(start.mount?.artifacts === "all" ? { artifacts: "all" } : {}) },
  };
  return Object.freeze({ ...frozen, fingerprint: fingerprintJson(fingerprinted) });
}

/**
 * 这一轮允许调的工具。开始输入给了名单就只有名单里的，
 * **名单之外调用为零**。
 */
export function isToolAllowed(frozen: FrozenStart, name: string): boolean {
  return frozen.toolNames === undefined || frozen.toolNames.includes(name);
}

/**
 * 这一轮调得动这个名字吗：开始输入的名单，**加上延后了东西时的 `find-tools`**。
 *
 * 延后的工具只在 `find-tools` 的名册上有名字，名单没点它就拦它，延后的那几个等于看不见。所以这一轮还有
 * 只列了名字的，它就照收，不看名单；一条都没有时照旧只认名单。和装配根摆不摆出它（`toolSpecs`）同一个判据。
 */
export function isToolCallable(
  round: { readonly frozen: FrozenStart; readonly listedToolNames?: () => readonly string[] },
  name: string,
): boolean {
  return isToolAllowed(round.frozen, name) || (name === "find-tools" && (round.listedToolNames?.().length ?? 0) > 0);
}
