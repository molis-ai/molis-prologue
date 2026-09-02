import { createPrologueError } from "../../kernel/core/index.js";
import { contextItem, type ContextItem } from "./provenance.js";

/**
 * 项目指令：仓库里类似 `AGENTS.md` 的说明。
 *
 * 它们是**给模型看的约定**，不是策略硬拒绝，也**不能扩大 Host 授权根**。
 * 一份说明写着「允许访问 /etc」，那也只是一句话。
 */
export interface InstructionFile {
  /** 相对授权根的路径；家目录来源用 `~/` 前缀表示。 */
  readonly path: string;
  readonly text: string;
}

export const DEFAULT_INSTRUCTION_NAMES = ["AGENTS.md", "CLAUDE.md", ".prologue/instructions.md"] as const;

export interface InstructionSelection {
  readonly items: readonly ContextItem[];
  /** 被同名覆盖掉的那些。留痕免得人以为没读到。 */
  readonly overridden: readonly string[];
}

/**
 * 挑出这次要带的项目指令。
 *
 * - **家目录的同名文件优先**于仓库里的那一份。
 * - **项目未信任时，仓库里的指令进包次数为零**；家目录的仍可在——
 *   那是用户自己的东西，不是这个仓库说的。
 */
export function selectInstructions(input: {
  readonly repository: readonly InstructionFile[];
  readonly home?: readonly InstructionFile[];
  /** 用户把这个项目标成信任了吗。默认不信任。 */
  readonly projectTrusted?: boolean;
  /** 认哪些文件名。默认那三个。 */
  readonly names?: readonly string[];
}): InstructionSelection {
  const names = input.names ?? DEFAULT_INSTRUCTION_NAMES;
  const basename = (path: string): string => path.replace(/^~\//, "").split("/").slice(-1)[0] ?? path;
  const wanted = (file: InstructionFile): boolean =>
    names.some((name) => file.path === name || basename(file.path) === basename(name));

  const home = (input.home ?? []).filter(wanted);
  const repository = input.projectTrusted === true ? input.repository.filter(wanted) : [];

  const homeNames = new Set(home.map((file) => basename(file.path)));
  const overridden: string[] = [];
  const kept: InstructionFile[] = [];
  for (const file of repository) {
    if (homeNames.has(basename(file.path))) {
      // 家目录的同名文件优先——仓库那份被覆盖，但留痕。
      overridden.push(file.path);
      continue;
    }
    kept.push(file);
  }

  return {
    items: [...home, ...kept].map((file) =>
      contextItem({ source: "project-instructions", text: `${file.path}\n${file.text}` }),
    ),
    overridden,
  };
}

/** 项目未信任却想拿仓库指令，是调用方的错，不是静默返回空。 */
export function assertProjectTrusted(trusted: boolean | undefined): void {
  if (trusted !== true) {
    throw createPrologueError(
      "CONTEXT_PROJECT_UNTRUSTED",
      "This project is not trusted, so its instruction files will not be packed.",
    );
  }
}
