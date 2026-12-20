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
  /** 读口已经只交出了开头那一段（整份超过 Host 的读取上限）。进包时照样留痕。 */
  readonly truncated?: boolean;
}

/**
 * 从授权根走到当前工作目录，**每一层都算一层**。
 *
 * 只读根上那一份的话，一个 monorepo 里 `packages/sdk/AGENTS.md` 写的
 * 规矩永远不会生效——而那正是最具体、最该生效的一份。
 *
 * 由浅到深返回：深的排在后面，模型按「越往后越具体」读。
 */
export function instructionLayers(workingDirectory: string): readonly string[] {
  const parts = workingDirectory
    .replace(/^\.\//, "")
    .split("/")
    .filter((part) => part !== "" && part !== ".");
  // **越根的工作目录不产生层**，直接当根——授权根之外没有「上一层」。
  if (parts.includes("..")) {
    throw createPrologueError(
      "CONTEXT_PROJECT_UNTRUSTED",
      `A working directory may not point outside the authorized root: "${workingDirectory}".`,
    );
  }
  const layers = ["."];
  let at = "";
  for (const part of parts) {
    at = at === "" ? part : `${at}/${part}`;
    layers.push(at);
  }
  return Object.freeze(layers);
}

/**
 * 一份说明默认最多带多少字。超了截断并留痕——正文有界是这一册的要求。
 * 默认给足一份长约定的量；App 按 `config.context.maxInstructionChars` 改。
 */
export const MAX_INSTRUCTION_CHARS = 100_000;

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
  /**
   * 项目指令文件叫什么。由装配根按 `config.context.instructionNames`
   * 发下来。**没有模块内默认**——写死一份就是要求所有人改成我们的叫法。
   */
  readonly names: readonly string[];
  /** 一份说明最多带多少字。不给用 `MAX_INSTRUCTION_CHARS`。 */
  readonly maxChars?: number;
}): InstructionSelection {
  // 按相对路径**后缀**比，以整段为界：`.prologue/instructions.md` 认
  // `pkg/.prologue/instructions.md`，不认 `src/instructions.md`。
  const relative = (path: string): string => path.replace(/^~\//, "").replace(/^\.\//, "");
  const matchedName = (file: InstructionFile): string | undefined => {
    const path = relative(file.path);
    return input.names.find((name) => {
      const wanted = relative(name);
      return path === wanted || path.endsWith(`/${wanted}`);
    });
  };
  const wanted = (file: InstructionFile): boolean => matchedName(file) !== undefined;

  const home = (input.home ?? []).filter(wanted);
  const repository = input.projectTrusted === true ? input.repository.filter(wanted) : [];

  const homeNames = new Set(home.map(matchedName));
  const overridden: string[] = [];
  const kept: InstructionFile[] = [];
  for (const file of repository) {
    if (homeNames.has(matchedName(file))) {
      // 家目录的同名文件优先——仓库那份被覆盖，但留痕。
      overridden.push(file.path);
      continue;
    }
    kept.push(file);
  }

  const limit = input.maxChars ?? MAX_INSTRUCTION_CHARS;
  const bounded = (file: InstructionFile): string => {
    if (file.text.length > limit) {
      return `${file.text.slice(0, limit)}\n…[truncated: this instruction file was cut at ${limit} characters]`;
    }
    return file.truncated === true
      ? `${file.text}\n…[truncated: this instruction file is larger than the Host read limit and was cut]`
      : file.text;
  };

  return {
    items: [...home, ...kept].map((file) => {
      const cutByMaxChars = file.text.length > limit;
      const cutByHost = !cutByMaxChars && file.truncated === true;
      // 路径既进 `origin`（回执和人用）又留在文字里（模型用）：
      // 「这条规矩是 AGENTS.md 说的」对模型是有意义的信息。
      return contextItem({
        source: "project-instructions",
        origin: file.path,
        text: `${file.path}\n${bounded(file)}`,
        ...(cutByMaxChars
          ? { truncated: true, truncatedBy: "max-chars" as const }
          : cutByHost
            ? { truncated: true, truncatedBy: "host-read-limit" as const }
            : {}),
      });
    }),
    overridden,
  };
}
