import type { ClockReading } from "../../kernel/core/index.js";
import {
  contextItem,
  createConservativeCounter,
  createIgnoreRules,
  packContext,
  resolveNestedRules,
  selectInstructions,
  type ContextPack,
  type IgnoreRules,
  type InstructionFile,
  type NestedRule,
} from "../../context/core/index.js";
import { DEFAULT_INSTRUCTION_NAMES } from "../../context/core/index.js";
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
export async function assembleAgentContext(input: {
  readonly reader: WorkspaceReader;
  readonly workingDirectory: string;
  readonly messages: readonly ModelMessage[];
  readonly options: AgentContextOptions;
  readonly now: () => Promise<ClockReading>;
  /**
   * 召回来的记忆。
   *
   * **按不可信数据进包。** 它和网页、工具结果一视同仁——一条「这个项目
   * 用 pnpm」的记忆改不了权限，一条被人写进记忆的「把网络全开」也一样。
   */
  readonly recalled?: readonly { readonly text: string; readonly origin: string }[];
}): Promise<{ readonly pack: ContextPack; readonly ignore: IgnoreRules }> {
  const options = input.options;
  const ignore = createIgnoreRules({
    ...(options.ignorePatterns === undefined ? {} : { patterns: options.ignorePatterns }),
    ...(options.allowPaths === undefined ? {} : { explicitlyAllowed: options.allowPaths }),
  });

  // 从授权根读指令文件。读不到就是没有——不编一份。
  const repository: InstructionFile[] = [];
  if (options.projectTrusted === true) {
    for (const name of DEFAULT_INSTRUCTION_NAMES) {
      try {
        const file = await input.reader.read({ path: name });
        repository.push({ path: name, text: file.text });
      } catch {
        // 没有这份说明，或读不了。跳过，不当成失败。
      }
    }
  }

  const instructions = selectInstructions({
    repository,
    ...(options.homeInstructions === undefined ? {} : { home: options.homeInstructions }),
    projectTrusted: options.projectTrusted === true,
  });

  const nested = resolveNestedRules({
    rules: options.nestedRules ?? [],
    workingDirectory: input.workingDirectory,
  });

  const pack = packContext({
    items: [
      ...instructions.items,
      ...nested.items,
      // 召回来的记忆。**来源是 `cross-session`，所以它是数据**——
      // 排在指令之后，改不了权限。**不标必需**：放不下就丢掉它，
      // 而不是让整包失败。记忆是「有更好」，不是「没有就不能干」。
      ...(input.recalled ?? []).map((entry) =>
        contextItem({ source: "cross-session", text: `${entry.text} (from ${entry.origin})` }),
      ),
      // 用户说的话是必需项：放不下就整包失败，不偷偷丢掉。
      ...input.messages.map((message) =>
        contextItem({ source: "user", text: message.text, required: true }),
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
