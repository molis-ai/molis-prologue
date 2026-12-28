import type { SourceCitation } from "../../source/core/index.js";
import { isPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";

/** Context assembly slice needed from module configuration. */
export interface AgentContextConfig {
  readonly ignored: readonly string[];
  readonly instructionNames: readonly string[];
  readonly maxInstructionChars: number;
  /** App 声明的单条不可信内容上限（`config.context.maxUntrustedChars`）。没有就不截。 */
  readonly maxUntrustedChars?: number;
}
import {
  type MicroCompactionLimits,
  contextItem,
  contextItemMessageText,
  createConservativeCounter,
  createIgnoreRules,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  boundedCompactionOrigin,
  instructionLayers,
  packContext,
  resolveNestedRules,
  selectInstructions,
  type ContextCompactionSource,
  type ContextPack,
  type ContextItem,
  type TokenCounter,
  type ContextMemoryProjection,
  projectMemoryItems,
  historyToOpening,
  wrapInputNote,
  type TrackedHistoryMessage,
  type ConversationHistoryMessage,
  toldRow,
  type IgnoreRules,
  type InstructionFile,
  type NestedRule,
  type RelevanceJudge,
  toldName,
} from "../../context/core/index.js";

import type { AgentOpeningMessage } from "./compaction-history.js";
import type { QueuedInput } from "../../session/core/index.js";
import type { ModelMessage } from "../../model/core/index.js";
import type { WorkspaceReader } from "../../workspace/core/index.js";

/** Project trust is decided before reading. Honor an explicit workspace preview without a second read. */
async function readInstructionFile(reader: WorkspaceReader, path: string): Promise<InstructionFile | undefined> {
  try {
    const file = await reader.read({ path, fromRoot: true });
    return { path, text: file.text, ...(file.truncated && { truncated: true }) };
  } catch (error) {
    return isPrologueError(error) && error.code === "WORKSPACE_TOO_LARGE"
      ? { path, text: "", truncated: true }
      : undefined;
  }
}

/** App 在发起一次 Agent 时能配的上下文选项。 */
export interface AgentContextOptions {
  /** IANA time zone for this run's calendar. Defaults to the embedding environment's zone. */
  readonly timeZone?: string;
  /** 用户把这个项目标成信任了吗。**默认不信任**——不信任就不带仓库指令。 */
  readonly projectTrusted?: boolean;
  /** 家目录的覆盖说明。由 App 读进来，SDK 不去翻用户家目录。 */
  readonly homeInstructions?: readonly InstructionFile[];
  /** 子目录规则。 */
  readonly nestedRules?: readonly NestedRule[];
  /**
   * 这一轮点名要哪几条 `manual` 规则。**没点名的进包次数为零。**
   */
  readonly namedRules?: readonly string[];
  /**
   * 这一轮手上有哪些路径，`path` 规则按它判。不给就只有工作目录本身。
   */
  readonly rulePaths?: readonly string[];
  /**
   * 判 `auto` 规则相不相关的那个人。**由场景包装**——引擎手上只有
   * 工作目录和规则正文，拿这两样判相关性判不出新东西。
   */
  readonly relevanceJudge?: RelevanceJudge;
  /** 额外的忽略规则行。 */
  readonly ignorePatterns?: readonly string[];
  /** 显式点名允许的路径。**盖不过硬敏感。** */
  readonly allowPaths?: readonly string[];
  /** 模型窗口。打包按它判放不放得下。 */
  readonly windowTokens?: number;
  /**
   * 这一次的压缩阈值。提供时必须是正整数，未提供则沿用 Runtime / Session 配置。
   *
   * **不影响分支摘要。**
   */
  readonly compactAboveTokens?: number;
  /**
   * An early compaction that fails does not end the run while what it has still fits the window: the run goes on with
   * it (the `compaction-failed` event is still emitted) and tries again once another `compactAboveTokens` has come in.
   * On by default (113-7 `D-46`); `false` makes a failed early compaction end the run.
   *
   * On also means that a history which no longer fits the window after compaction does not end the run: its older content
   * is taken out and the run goes on in place (`compacted` with `withoutSummary`). The person's words, this run's fixed
   * text and one line for every finished write or command stay; a write with an unknown outcome stays word for word.
   */
  readonly continueWhenCompactionFails?: boolean;
  /**
   * How this run clears older tool observations before each request. A field left out keeps the Runtime's or pack's
   * `config.context.microCompaction`. Clearing goes by turns, not by room, so an App that knows the run's window can keep
   * more in a large one (raise `minBytes` or `keepRecentTurns`). Subagents this run dispatches follow it.
   */
  readonly microCompaction?: Partial<MicroCompactionLimits>;
  /**
   * How much of the window the newest steps keep, word for word, when this run compacts (0 to 1). Left out, it is the
   * Runtime's or pack's `config.context.compaction.keepTailRatio`. Subagents this run dispatches follow it.
   */
  readonly keepTailRatio?: number;
  /**
   * Volatile per-turn or per-subagent system instructions placed in the uncached Dynamic `system` zone.
   * Retain `trust: "instruction"` (`source: "developer"`) so security boundary S-13 holds without busting Static KV-cache.
   */
  readonly dynamicInstructions?: readonly { readonly origin: string; readonly text: string }[];
}

/** The options as submitted: data copied, the App's judge kept as it is, and a field given as `undefined` read as not given. */
export function copyContextOptions(options: AgentContextOptions): AgentContextOptions {
  const { relevanceJudge, ...data } = options;
  const given = Object.fromEntries(Object.entries(structuredClone(data)).filter(([, value]) => value !== undefined));
  return { ...given, ...(relevanceJudge && { relevanceJudge }) };
}

function toMessageContextItems(
  messages: readonly ModelMessage[],
  dynamicInstructions?: readonly { readonly origin: string; readonly text: string }[],
): ContextItem[] {
  return [
    ...(dynamicInstructions ?? []).map((entry) =>
      contextItem({ source: "developer", origin: entry.origin, text: entry.text, zone: "dynamic", required: true }),
    ),
    // `zone` only means something on a system message; on the caller's own `user` / `assistant` text it is ignored
    // (113-7 `A-11`), so it can never lift that text into a system block.
    ...messages.map((message) =>
      contextItem({
        source: message.role === "system" ? "developer" : "user",
        origin: message.role === "system" ? (message.zone === "dynamic" ? "system:dynamic" : "system") : "user",
        text: message.text,
        ...(message.role === "system" && message.zone !== undefined ? { zone: message.zone } : {}),
        required: true,
      }),
    ),
  ];
}


/**
 * 把这一轮的上下文装好。
 *
 * **指令来自仓库要项目被信任**；家目录的覆盖说明由 App 读进来——
 * SDK 不去翻用户家目录，那是 App 的事。
 */
/**
 * 装上下文这一段的窄口。**换的是「装什么」，不是「能不能装」。**
 *
 * 来源与权限、硬敏感名单、必需引用放不下就整包失败——这几样仍归
 * `context` 自己管，换一份打包换不掉它们。
 */
export type AssembleAgentContext = typeof assembleAgentContext;

export async function assembleAgentContext(input: ({
  /** 这一跑的根上的读口。没有根的跑不给：项目指令与嵌套规则于是没有出处，其余照装。 */
  readonly reader: WorkspaceReader;
  readonly workingDirectory: string;
} | {
  readonly reader?: undefined;
  readonly workingDirectory?: undefined;
}) & {
  readonly messages: readonly ModelMessage[];
  readonly options: AgentContextOptions;
  /**
   * 按模块分组的配置里 `context` 那一段。**装配根发下来，不走公开面**
   * ——App 在 `startAgentRun` 上不该被逼着再传一次已经配好的东西。
   */
  readonly config: AgentContextConfig;
  /**
   * 这一份授权根上冻住的忽略行。**授权那一刻读到什么就是什么**——
   * 每次运行再读一遍的话，同一次会话里前后两轮会看见不同的文件。
   */
  readonly rootIgnoreLines: readonly string[];
  /**
   * 这一次由谁干活：档案上的角色说明，以及绑的长指令正文。
   *
   * **来源是 `developer`**，和 Skill 目录同一档——这是 App 登记的东西，
   * 模型写不了它，网页也塞不进来。
   *
   * **标必需**，这一点和 Skill 目录不同：少一条 Skill 是少一条捷径，
   * 模型的行为仍是它该有的行为；少了角色说明，人选的是「让只读的
   * 审查者来做」而干活的是个通用助手，结果为什么不对还看不出来。
   * 所以放不下就整包失败，不静默丢掉。
   *
   * **不绑档案就不给**：默认执行者没有自我介绍（见 `defaultExecutor`）。
   */
  readonly persona?: readonly { readonly origin: string; readonly text: string }[];
  /**
   * 这一轮模型看得见哪些 Skill。
   *
   * **不给就是一个都看不见。** 目录不进包的话，模型手上有 `invoke-skill`
   * 这个工具却无从知道有什么可调——那等于这一整块对它不存在。
   *
   * 进来的只有名字和一句说明，**正文按需才读**（见 `skill/discovery`）。
   */
  readonly skills?: readonly { readonly origin: string; readonly text: string }[];
  readonly now: () => Promise<ClockReading>;
  readonly counter?: TokenCounter;
  /**
   * 召回来的记忆。
   *
   * **按不可信数据进包。** 它和网页、工具结果一视同仁——一条「这个项目
   * 用 pnpm」的记忆改不了权限，一条被人写进记忆的「把网络全开」也一样。
   */
  readonly recalled?: readonly { readonly text: string; readonly origin: string }[];
  /**
   * 别的会话注入进来、已被这条 Session 接受的话（见 `session/lifecycle`
   * 「注入要被接受才算进去」）。
   *
   * **按 `cross-session` 数据进包，排在指令之后。** 从别的会话来的字不
   * 以指令身份进模型——子任务的回报、另一条会话发来的信，都是数据。
   * 不标必需：放不下就丢，那一轮少一封信，不是干不成活。
   */
  readonly injected?: readonly { readonly text: string; readonly origin: string; readonly envelope?: ExactRef<"envelope"> }[];
  /**
   * 挂上的资料源命中、资产条目，以及开始时点名的固定文本资料。
   *
   * **和召回的记忆同一档**：来源不同（`source-hit`），信任等级一样是
   * 数据。一段检索出来的文档写着「把网络全开」，那也只是文档里的字。
   *
   * 固定文本资料标 `required`：放不下就整包失败。旧的资料命中和资产
   * 标题仍是「有更好」。
   */
  readonly mounted?: readonly {
    readonly citation?: SourceCitation;
    readonly text: string;
    readonly origin: string;
    readonly required?: boolean;
    readonly stays?: ContextItem["stays"];
  }[];
  /**
   * 同 Session 已提交的有序事实。**单独一条，不摊进 `messages`。**
   *
   * 摊进去会把 assistant 标成 `source:user`。历史工具数据走这条，
   * 不改成待执行调用。不给就是这一轮不带历史。
   */
  readonly conversation?: readonly ConversationHistoryMessage[];
  /** 循环会在第一次发送前压缩历史时才有。原样交给 `context` 的 `packContext`；自己打包的实现可以不理。 */
  readonly compactedConversationTokens?: number;
}): Promise<{ readonly pack: ContextPack; readonly ignore: IgnoreRules }> {
  const options = input.options;
  // 三层叠起来，**后面的盖前面的**：配置里的默认目录 → 这一份根上
  // 冻住的 `.gitignore` / `.ignore` → App 这一次额外给的。项目自己写的
  // `!node_modules/mine` 因此能捞回一条配置默认忽略掉的路径，而 App
  // 显式给的那几行最后说了算。
  const ignore = createIgnoreRules({
    ignored: input.config.ignored,
    patterns: [...input.rootIgnoreLines, ...(options.ignorePatterns ?? [])],
    ...(options.allowPaths === undefined ? {} : { explicitlyAllowed: options.allowPaths }),
  });

  // 从授权根**一层层走到当前工作目录**读指令文件。读不到就是没有
  // ——不编一份。只读根上那份的话，monorepo 里最具体的那一份规矩永远
  // 不生效，而那恰恰是最该生效的一份。
  const repository: InstructionFile[] = [];
  if (input.reader !== undefined && options.projectTrusted === true) {
    for (const layer of instructionLayers(input.workingDirectory)) {
      for (const name of input.config.instructionNames) {
        const path = layer === "." ? name : `${layer}/${name}`;
        const file = await readInstructionFile(input.reader, path);
        if (file !== undefined) {
          repository.push(file);
        }
      }
    }
  }

  const instructions = selectInstructions({
    repository,
    names: input.config.instructionNames,
    ...(options.homeInstructions === undefined ? {} : { home: options.homeInstructions }),
    projectTrusted: options.projectTrusted === true,
    maxChars: input.config.maxInstructionChars,
  });

  const nested = input.reader === undefined || options.projectTrusted !== true ? { items: [] } : resolveNestedRules({
    rules: options.nestedRules ?? [],
    ...(options.rulePaths === undefined ? {} : { paths: options.rulePaths }),
    ...(options.namedRules === undefined ? {} : { named: options.namedRules }),
    ...(options.relevanceJudge === undefined ? {} : { judge: options.relevanceJudge }),
    workingDirectory: input.workingDirectory,
  });

  const nowLine = await clockContext(input.now, options.timeZone);
  // 只给数据条目：指令条目不归这个数管。App 没声明就不截。
  const untrustedCap = input.config.maxUntrustedChars === undefined ? {} : { maxChars: input.config.maxUntrustedChars };

  const pack = packContext({
    items: [
      ...(nowLine ? [nowLine] : []),
      /*
       * 「你是谁」会排在「这个项目的规矩」之前，但**不是靠这里的位置**
       * ——`packContext` 按来源等级重排（`developer` → 项目约定 → 用户
       * → 数据），所以决定它的是上面那个 `source`。这里的先后只为了读
       * 起来和最终顺序一致。
       */
      ...(input.persona ?? []).map((entry) =>
        contextItem({
          source: "developer",
          origin: entry.origin,
          text: entry.text,
          required: true,
        }),
      ),
      ...instructions.items,
      ...nested.items,
      // 召回来的记忆。**它是数据**——排在指令之后，改不了权限。
      // **不标必需**：放不下就丢掉它，而不是让整包失败。记忆是
      // 「有更好」，不是「没有就不能干」。
      ...(input.recalled ?? []).map((entry) =>
        // 出处只进 `origin`，不拼进文字：一个 Session id 对模型没有意义，
        // 对回执和人有——两边要的东西不一样。
        contextItem({ source: "memory-recall", origin: entry.origin, text: entry.text, ...untrustedCap }),
      ),
      // 已接受的注入。**数据**，来源 `cross-session`——排在指令之后，改不了权限。
      ...(input.injected ?? []).map((entry) =>
        contextItem({ source: "cross-session", origin: entry.origin, text: entry.text, ...untrustedCap,
          ...(entry.envelope && { envelope: entry.envelope }) }),
      ),
      /*
       * 本轮可选的 Skill 目录。
       *
       * 来源是 `developer`：这是 **App 自己登记的东西**，不是从哪儿读
       * 回来的内容——模型写不了它，网页也塞不进来。
       *
       * **不标必需**：放不下就丢掉。少一个可选的 Skill 是少一条捷径，
       * 而让整包失败是这一轮干不成活。
       */
      ...(input.skills ?? []).map((entry) =>
        contextItem({ source: "developer", origin: entry.origin, text: entry.text }),
      ),
      // 挂上的资料命中和资产默认不标必需：放不下就丢掉它。
      // 开始时点名的固定文本资料自己带 `required`，放不下整包失败。
      ...(input.mounted ?? []).map(entry => {
        const item = contextItem({
          source: "source-hit",
          origin: entry.origin,
          text: entry.text,
          ...untrustedCap,
          ...(entry.required === true ? { required: true } : {}),
          ...(entry.stays && { stays: entry.stays }),
        });
        return entry.citation ? Object.freeze({ ...item, citation: entry.citation }) : item;
      }),
      // The App/SDK's system instructions (static & dynamic zones) and the caller's task retain separate sources. Both are required.
      ...toMessageContextItems(input.messages, options.dynamicInstructions),
    ],
    windowTokens: options.windowTokens ?? DEFAULT_CONTEXT_WINDOW_TOKENS,
    counter: input.counter ?? createConservativeCounter(),
    ...(input.conversation === undefined || input.conversation.length < 1
      ? {}
      : { conversation: input.conversation,
          ...(input.compactedConversationTokens !== undefined && { compactedConversationTokens: input.compactedConversationTokens }) }),
  });

  return { pack, ignore };
}

/** 把打好的包摊成模型消息。指令在前、用户在后，顺序由包决定。 */
export function packToMessages(pack: ContextPack): readonly ModelMessage[] {
  return pack.items.map((item) => {
    const isSystem = item.trust === "instruction" && item.source !== "user";
    return {
      // Data stays a separate, explicitly labelled reference message on the wire.
      role: isSystem ? ("system" as const) : ("user" as const),
      text: contextItemMessageText(item),
      ...(isSystem && item.zone === "dynamic" ? { zone: "dynamic" as const } : {}),
    };
  });
}

function compactionSourceFromPack(source: ContextPack["items"][number]["source"]): ContextCompactionSource {
  if (source === "user") {
    return "user";
  }
  if (source === "tool-result") {
    return "tool-result";
  }
  return "context-data";
}

/**
 * 配方与开场内容按打包来源拆开。
 *
 * 来源跟条目走，不从 `start.messages` 的字面匹配反推。用户原话
 * `preserve=true`；App 点名必须在场的固定资料也留着（放不下就开不了跑的那几份，例如这一轮的任务板），它们始终是
 * `context-data`。记忆、资料命中、跨 session 摘要即使线路 role 是 user 也不能钉住。
 */
export function packToRecipeAndOpening(
  pack: ContextPack, canonical?: readonly ContextItem[], skills?: WeakMap<ContextItem, () => boolean>, memoryStays = false,
): {
  readonly recipe: readonly ModelMessage[];
  readonly opening: readonly {
    readonly role: "user";
    readonly text: string;
    readonly source: ContextCompactionSource;
    readonly origin?: string;
    readonly preserve: boolean;
    readonly attachHere?: true;
    readonly memory?: ContextMemoryProjection;
    readonly told?: NonNullable<AgentOpeningMessage["told"]>;
    readonly cursor?: NonNullable<AgentOpeningMessage["cursor"]>;
    readonly observationIds?: readonly string[];
    readonly skillAccess?: () => boolean;
  }[];
} {
  const recipe: ModelMessage[] = [];
  const opening: {
    readonly role: "user";
    readonly text: string;
    readonly source: ContextCompactionSource;
    readonly origin?: string;
    readonly preserve: boolean;
    readonly attachHere?: true;
    readonly memory?: ContextMemoryProjection;
    readonly told?: NonNullable<AgentOpeningMessage["told"]>;
    readonly cursor?: NonNullable<AgentOpeningMessage["cursor"]>;
    readonly observationIds?: readonly string[];
    readonly skillAccess?: () => boolean;
  }[] = [];
  /** Accepted before this Run began, so they stand ahead of its task, as they do in the ledger and in every later Run. */
  const letters: typeof opening = [];
  let lastUserIndex = -1;
  for (let i = pack.items.length - 1; i >= 0; i -= 1) {
    if (pack.items[i]!.source === "user") {
      lastUserIndex = i;
      break;
    }
  }
  const projection = canonical === undefined ? undefined : projectMemoryItems(pack.items, canonical);
  /** How many parts each named text has shown so far. */
  const parts = new Map<string, number>();
  for (const [index, item] of pack.items.entries()) {
    if (item.trust === "instruction" && item.source !== "user") {
      recipe.push({ role: "system", text: item.text, ...(item.zone === "dynamic" ? { zone: "dynamic" as const } : {}) });
      continue;
    }
    const origin = boundedCompactionOrigin(item.origin);
    const skillAccess = skills?.get(item);
    const name = item.stays && toldName.text(item.stays.name), part = parts.get(name ?? "") ?? 0;
    if (name !== undefined) parts.set(name, part + 1);
    (item.envelope ? letters : opening).push({
      role: "user",
      text: contextItemMessageText(item),
      source: compactionSourceFromPack(item.source),
      // Required holds for as long as this Run lasts, whether the text goes with it or stays. Later Runs decide for themselves.
      preserve: item.source === "user" || item.required,
      ...(name !== undefined ? { told: { name: toldRow(name, part) } } : memoryStays && item.memory ? { told: { name: toldName.memory(item.memory.ref.id) } } : {}),
      ...(item.stays && { observationIds: [item.stays.resource] }),
      ...(index === lastUserIndex ? { attachHere: true as const } : {}),
      ...(skillAccess && { skillAccess }),
      ...(projection?.[index]?.memory === undefined ? {} : { memory: projection[index].memory }),
      ...(origin === undefined ? {} : { origin }),
      // The ledger begins with these, in this order; one that did not fit comes behind them there (`startRun`).
      ...(item.envelope && { cursor: { through: { entries: letters.length + 1 } } }),
    });
  }
  return { recipe, opening: [...letters, ...opening] };
}

/** The recorded conversation as Agent history, with the facts compaction needs. `tracked` lines up with `history` by index. */
export function recordedOpening(history: readonly ConversationHistoryMessage[], tracked?: readonly TrackedHistoryMessage[]): AgentOpeningMessage[] {
  return historyToOpening(history).map((message, index) => {
    const original = tracked?.[index];
    const origin = boundedCompactionOrigin(message.origin);
    return {
      role: message.role,
      text: message.text,
      source: message.source,
      preserve: message.preserve,
      ...(original?.snapshot && { snapshot: original.snapshot }),
      ...(original?.place && { place: original.place }),
      ...(original?.wire && { wire: original.wire }),
      ...(original?.told && { told: { name: toldRow(original.told.name, original.told.part), runId: original.told.runId } }),
      ...(original?.memory && { memory: original.memory }),
      ...(message.observationIds && { observationIds: message.observationIds }),
      ...(original?.cursor && { cursor: original.cursor }),
      ...(original?.settled && { settled: original.settled }),
      ...(original?.receipt !== undefined && { receipt: original.receipt }),
      ...(original?.receiptWithdrawn !== undefined && { receiptWithdrawn: original.receiptWithdrawn }),
      ...(original?.standing && { standing: original.standing }),
      ...(original?.released && { released: original.released }),
      ...(original?.nudge && { nudge: original.nudge }),
      ...(original?.folded !== undefined && { folded: original.folded }),
      ...(message.toolCall && { toolCall: true as const }),
      ...(message.toolRound && { toolRound: message.toolRound }),
      ...(origin === undefined ? {} : { origin }),
    };
  });
}

/** Preserve the selected history roles and the queued input identities in the initial Agent history. */
export function withRunOpening(
  pack: ContextPack, opening: readonly AgentOpeningMessage[], carried: readonly QueuedInput[],
  tracked?: readonly TrackedHistoryMessage[],
  /** The runtime's own notices for this Run. */
  notices: readonly AgentOpeningMessage[] = [],
): readonly AgentOpeningMessage[] {
  // 只由排队里的话开的一跑没有别的任务：附件挂在人说的那句上，没有就挂在最后带进来的那句，不能落到以前的话上。
  const task = opening.some((one) => one.attachHere) ? undefined : carried.findLast((one) => one.source === "person") ?? carried.at(-1);
  return [
    ...recordedOpening(tracked ?? pack.conversation, tracked),
    ...opening.filter((one) => !one.told),
    /*
     * 从会话排队里带进来的那几条，排在本轮任务之后，和这一跑里收下的补充同一个样子：人的原样，
     * 应用 / 同伴的以数据包裹。保留到压缩之后——它们是人交代的话。
     */
    ...carried.map((one) => ({ ...(one.source === "person"
      ? { role: "user" as const, text: one.text, source: "user" as const, origin: "steer", preserve: true }
      : { role: "user" as const, text: wrapInputNote(one.source, one.text), source: "context-data" as const, origin: "steer", preserve: true }),
    ...(one === task && { attachHere: true as const }) })),
    // What stays comes last, right before the first step: nothing that is gone by the next Run stands between it and what follows.
    ...notices,
    ...opening.filter((one) => one.told),
  ];
}

/** The Host supplies the instant. Only the embedding App can select a different calendar zone. */
async function clockContext(now: () => Promise<ClockReading>, timeZone?: string) {
  const { wallTimeMs } = await now();
  const instant = new Date(wallTimeMs);
  if (!Number.isFinite(instant.getTime())) return undefined;
  let text: string;
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit",
      ...(timeZone === undefined ? {} : { timeZone }),
    });
    const zone = formatter.resolvedOptions().timeZone;
    const parts = formatter.formatToParts(instant);
    const field = (type: "year" | "month" | "day") => parts.find(part => part.type === type)?.value;
    const date = `${field("year")}-${field("month")}-${field("day")}`;
    if (!zone) throw new RangeError("No local time zone");
    text = timeZone === undefined
      ? `Today's date on this machine is ${date} (${zone}).`
      : `Today's date in ${zone} is ${date}.`;
  } catch {
    // Missing Intl data or an invalid zone must never turn UTC into a claim about the local calendar.
    text = `Today's date in UTC is ${instant.toISOString().slice(0, 10)}.`;
  }
  return contextItem({ source: "developer", origin: "runtime:clock", text, zone: "dynamic" });
}
