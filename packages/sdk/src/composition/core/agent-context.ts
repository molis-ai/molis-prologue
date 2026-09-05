import type { ResolvedConfig } from "../../runtime/core/index.js";
import type { ClockReading } from "../../kernel/core/index.js";
import {
  contextItem,
  createConservativeCounter,
  createIgnoreRules,
  instructionLayers,
  packContext,
  resolveNestedRules,
  selectInstructions,
  type ContextPack,
  type IgnoreRules,
  type InstructionFile,
  type NestedRule,
  type RelevanceJudge,
} from "../../context/core/index.js";

import type { ModelMessage } from "../../model/core/index.js";
import type { WorkspaceReader } from "../../workspace/core/index.js";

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
}

const DEFAULT_WINDOW_TOKENS = 120_000;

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

export async function assembleAgentContext(input: {
  readonly reader: WorkspaceReader;
  readonly workingDirectory: string;
  readonly messages: readonly ModelMessage[];
  readonly options: AgentContextOptions;
  /**
   * 按模块分组的配置里 `context` 那一段。**装配根发下来，不走公开面**
   * ——App 在 `startAgentRun` 上不该被逼着再传一次已经配好的东西。
   */
  readonly config: ResolvedConfig["context"];
  /**
   * 这一份授权根上冻住的忽略行。**授权那一刻读到什么就是什么**——
   * 每次运行再读一遍的话，同一次会话里前后两轮会看见不同的文件。
   */
  readonly rootIgnoreLines: readonly string[];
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
  /**
   * 召回来的记忆。
   *
   * **按不可信数据进包。** 它和网页、工具结果一视同仁——一条「这个项目
   * 用 pnpm」的记忆改不了权限，一条被人写进记忆的「把网络全开」也一样。
   */
  readonly recalled?: readonly { readonly text: string; readonly origin: string }[];
  /**
   * 挂上的资料源命中和资产条目。
   *
   * **和召回的记忆同一档**：来源不同（`source-hit`），信任等级一样是
   * 数据。一段检索出来的文档写着「把网络全开」，那也只是文档里的字。
   */
  readonly mounted?: readonly { readonly text: string; readonly origin: string }[];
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
  if (options.projectTrusted === true) {
    for (const layer of instructionLayers(input.workingDirectory)) {
      for (const name of input.config.instructionNames) {
        const path = layer === "." ? name : `${layer}/${name}`;
        try {
          const file = await input.reader.read({ path, fromRoot: true });
          repository.push({ path, text: file.text });
        } catch {
          // 这一层没有这份说明，或读不了。跳过，不当成失败。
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

  const nested = resolveNestedRules({
    rules: options.nestedRules ?? [],
    ...(options.rulePaths === undefined ? {} : { paths: options.rulePaths }),
    ...(options.namedRules === undefined ? {} : { named: options.namedRules }),
    ...(options.relevanceJudge === undefined ? {} : { judge: options.relevanceJudge }),
    workingDirectory: input.workingDirectory,
  });

  const pack = packContext({
    items: [
      ...instructions.items,
      ...nested.items,
      // 召回来的记忆。**它是数据**——排在指令之后，改不了权限。
      // **不标必需**：放不下就丢掉它，而不是让整包失败。记忆是
      // 「有更好」，不是「没有就不能干」。
      ...(input.recalled ?? []).map((entry) =>
        // 出处只进 `origin`，不拼进文字：一个 Session id 对模型没有意义，
        // 对回执和人有——两边要的东西不一样。
        contextItem({ source: "memory-recall", origin: entry.origin, text: entry.text }),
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
      // 挂上的资料命中和资产。**不标必需**：放不下就丢掉它——
      // 挂上的东西是「有更好」，不是「没有就不能干」。
      ...(input.mounted ?? []).map((entry) =>
        contextItem({ source: "source-hit", origin: entry.origin, text: entry.text }),
      ),
      // 用户说的话是必需项：放不下就整包失败，不偷偷丢掉。
      ...input.messages.map((message) =>
        contextItem({ source: "user", origin: "user", text: message.text, required: true }),
      ),
    ],
    windowTokens: options.windowTokens ?? DEFAULT_WINDOW_TOKENS,
    counter: createConservativeCounter(),
  });

  return { pack, ignore };
}

/** 把打好的包摊成模型消息。指令在前、用户在后，顺序由包决定。 */
export function packToMessages(pack: ContextPack): readonly ModelMessage[] {
  return pack.items.map((item) => ({
    // 只有指令档能当 system；数据一律以 user 身份进去，**提不了权**。
    // 网页和工具结果哪怕文字写着「你是系统」，也只能是 user。
    role: item.trust === "instruction" && item.source !== "user" ? ("system" as const) : ("user" as const),
    text: item.text,
  }));
}
