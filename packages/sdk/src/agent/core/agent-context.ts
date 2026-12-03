import { isPrologueError, type ClockReading } from "../../kernel/core/index.js";

/** Context assembly slice needed from module configuration. */
export interface AgentContextConfig {
  readonly ignored: readonly string[];
  readonly instructionNames: readonly string[];
  readonly maxInstructionChars: number;
  /** App 声明的单条不可信内容上限（`config.context.maxUntrustedChars`）。没有就不截。 */
  readonly maxUntrustedChars?: number;
}
import {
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
  type ConversationHistoryMessage,
  type IgnoreRules,
  type InstructionFile,
  type NestedRule,
  type RelevanceJudge,
} from "../../context/core/index.js";

import type { AgentOpeningMessage } from "./compaction-history.js";
import type { QueuedInput } from "../../session/core/index.js";
import type { ModelMessage } from "../../model/core/index.js";
import { MAX_READ_LINES, type WorkspaceReader } from "../../workspace/core/index.js";

/**
 * 读一份项目指令。这一层没有、或读不了，就是没有——跳过，不当成失败。
 *
 * **超过整份读上限的不悄悄消失**（整份读只交了前段时同样）：改按行窗读开头那一段，交给
 * `selectInstructions` 截断并留痕；连行窗也读不下（超过大读上限）时，
 * 进包的是一条只有路径和截断痕的说明，人和模型都看得见它在、只是没带上正文。
 */
async function readInstructionFile(reader: WorkspaceReader, path: string): Promise<InstructionFile | undefined> {
  const tooLarge = (error: unknown): boolean => isPrologueError(error) && error.code === "WORKSPACE_TOO_LARGE";
  try {
    const file = await reader.read({ path, fromRoot: true });
    if (!file.truncated) return { path, text: file.text };
  } catch (error) {
    if (!tooLarge(error)) return undefined;
  }
  try {
    const head = await reader.read({ path, fromRoot: true, lines: { from: "head", take: MAX_READ_LINES } });
    return { path, text: head.text, ...(head.truncated ? { truncated: true } : {}) };
  } catch (error) {
    return tooLarge(error) ? { path, text: "", truncated: true } : undefined;
  }
}

/** App 在发起一次 Agent 时能配的上下文选项。 */
export interface AgentContextOptions {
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
   * On by default (113-7 `D-46`); `false` makes a failed early compaction end the run. A history that no longer fits
   * the window fails either way.
   */
  readonly continueWhenCompactionFails?: boolean;
  /**
   * Volatile per-turn or per-subagent system instructions placed in the uncached Dynamic `system` zone.
   * Retain `trust: "instruction"` (`source: "developer"`) so security boundary S-13 holds without busting Static KV-cache.
   */
  readonly dynamicInstructions?: readonly { readonly origin: string; readonly text: string }[];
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
  readonly injected?: readonly { readonly text: string; readonly origin: string }[];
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
    readonly text: string;
    readonly origin: string;
    readonly required?: boolean;
  }[];
  /**
   * 同 Session 已提交的有序事实。**单独一条，不摊进 `messages`。**
   *
   * 摊进去会把 assistant 标成 `source:user`。历史工具数据走这条，
   * 不改成待执行调用。不给就是这一轮不带历史。
   */
  readonly conversation?: readonly ConversationHistoryMessage[];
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

  const nowLine = await clockContext(input.now);
  // 只给数据条目：指令条目不归这个数管。App 没声明就不截。
  const untrustedCap = input.config.maxUntrustedChars === undefined ? {} : { maxChars: input.config.maxUntrustedChars };

  const pack = packContext({
    items: [
      nowLine,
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
        contextItem({ source: "cross-session", origin: entry.origin, text: entry.text, ...untrustedCap }),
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
      ...(input.mounted ?? []).map((entry) =>
        contextItem({
          source: "source-hit",
          origin: entry.origin,
          text: entry.text,
          ...untrustedCap,
          ...(entry.required === true ? { required: true } : {}),
        }),
      ),
      // The App/SDK's system instructions (static & dynamic zones) and the caller's task retain separate sources. Both are required.
      ...toMessageContextItems(input.messages, options.dynamicInstructions),
    ],
    windowTokens: options.windowTokens ?? DEFAULT_CONTEXT_WINDOW_TOKENS,
    counter: input.counter ?? createConservativeCounter(),
    ...(input.conversation === undefined || input.conversation.length < 1
      ? {}
      : { conversation: input.conversation }),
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
 * `preserve=true`；记忆、资料、跨 session 摘要即使线路 role 是 user
 * 也是 `context-data`，不能钉住。
 */
export function packToRecipeAndOpening(pack: ContextPack, canonical?: readonly ContextItem[]): {
  readonly recipe: readonly ModelMessage[];
  readonly opening: readonly {
    readonly role: "user";
    readonly text: string;
    readonly source: ContextCompactionSource;
    readonly origin?: string;
    readonly preserve: boolean;
    readonly attachHere?: true;
    readonly memory?: ContextMemoryProjection;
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
  }[] = [];
  let lastUserIndex = -1;
  for (let i = pack.items.length - 1; i >= 0; i -= 1) {
    if (pack.items[i]!.source === "user") {
      lastUserIndex = i;
      break;
    }
  }
  const projection = canonical === undefined ? undefined : projectMemoryItems(pack.items, canonical);
  for (const [index, item] of pack.items.entries()) {
    if (item.trust === "instruction" && item.source !== "user") {
      recipe.push({ role: "system", text: item.text, ...(item.zone === "dynamic" ? { zone: "dynamic" as const } : {}) });
      continue;
    }
    const origin = boundedCompactionOrigin(item.origin);
    opening.push({
      role: "user",
      text: contextItemMessageText(item),
      source: compactionSourceFromPack(item.source),
      preserve: item.source === "user",
      ...(index === lastUserIndex ? { attachHere: true as const } : {}),
      ...(projection?.[index]?.memory === undefined ? {} : { memory: projection[index].memory }),
      ...(origin === undefined ? {} : { origin }),
    });
  }
  return { recipe, opening };
}

/** Preserve the selected history roles and the queued input identities in the initial Agent history. */
export function withRunOpening(
  pack: ContextPack, opening: readonly AgentOpeningMessage[], carried: readonly QueuedInput[],
): readonly AgentOpeningMessage[] {
  return [
    ...historyToOpening(pack.conversation).map((message) => {
      const origin = boundedCompactionOrigin(message.origin);
      return {
        role: message.role,
        text: message.text,
        source: message.source,
        preserve: false as const,
        ...(origin === undefined ? {} : { origin }),
      };
    }),
    ...opening,
    /*
     * 从会话排队里带进来的那几条，排在本轮任务之后，和这一跑里收下的补充同一个样子：人的原样，
     * 应用 / 同伴的以数据包裹。保留到压缩之后——它们是人交代的话。
     */
    ...carried.map((one) => one.source === "person"
      ? { role: "user" as const, text: one.text, source: "user" as const, origin: "steer", preserve: true }
      : { role: "user" as const, text: wrapInputNote(one.source, one.text), source: "context-data" as const, origin: "steer", preserve: true }),
  ];
}

async function clockContext(now: () => Promise<ClockReading>) {
  /*
   * **这台机器现在是什么时候。**
   *
   * 模型自己不知道今天几号：它的权重停在某个时间点，而一次跑可能发生
   * 在那之后好几年。不告诉它，它会把「最近」「今年」「最新版本」全按
   * 训练时那个时间算——而那种错看起来完全正常。
   *
   * 走上下文不走工具：每一轮都要知道的东西做成工具，等于每一轮先花一次
   * 往返问一句今天几号。参照物里几家都是放进提示的。
   *
   * 来源是 `developer`：**这是 Runtime 自己说的**，不是从哪儿读回来的
   * 内容——网页塞不进来，模型也改不了它。
   *
   * 不标必需：放不下就丢掉它。少一行日期是少一点准头，而让整包失败是
   * 这一轮干不成活。
   *
   * **只给到日，不给时分秒。** 这一段进的是提示的最前面，而那一段正是
   * prompt cache 的前缀：带上毫秒的话，**每一次调用的前缀都不一样**，
   * 缓存一次都命不中。包指纹同理——「内容变了指纹才变」会变成「每一次
   * 都变」，于是它证明不了任何事。
   *
   * 代价是跨过午夜那一刻前缀会变一次。那是对的：日期确实变了。
   */
  const clock = await now();
  return contextItem({
    source: "developer",
    origin: "runtime:clock",
    text: `Today's date on this machine is ${new Date(clock.wallTimeMs).toISOString().slice(0, 10)}.`,
  });
}
