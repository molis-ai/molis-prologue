import type { PackTool, ScenarioPack } from "../core/index.js";

/**
 * 两个**官方样例包**。
 *
 * 「不学把 Coding / Research 产品壳打进 SDK」不等于这些能力可以没有。
 * **机制在核心，场景特有的那一层由包贡献、插件出执行器**——所以这两包
 * 落在 `plugin/`，而且它们**只声明**：每一个工具都指着一个插件缝的名字，
 * SDK 自己一个执行器都不带。
 *
 * 少了执行器，工具**留在目录里但报不可用**——闭集语义不因为「这个包没
 * 装」而变。
 */

/** 编码包那四样的执行器缝名。**App 或插件按这几个名字提供实现。** */
export const CODING_EXECUTORS = {
  git: "coding.git-probe",
  symbols: "coding.symbol-index",
  notebook: "coding.notebook-edit",
  formatter: "coding.formatter",
  /** 写后诊断。**可选缝**：缺了只是这一样标不可用，整包照常。 */
  diagnostics: "coding.diagnostics",
} as const;

function tool(input: {
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly effectKind: PackTool["registration"]["effectKind"];
  readonly executor: string;
  readonly lockOn?: readonly string[];
  readonly optional?: boolean;
  readonly afterWriteCheck?: true;
}): PackTool {
  return {
    ...(input.optional === true ? { optional: true } : {}),
    ...(input.afterWriteCheck === true ? { afterWriteCheck: true } : {}),
    registration: {
      name: input.name,
      version: "1",
      description: input.description,
      parameters: input.parameters,
      effectKind: input.effectKind,
      timeoutMs: 30_000,
      idempotency: input.effectKind === "safe-read" ? "pure" : "caller-key",
      ...(input.lockOn === undefined ? {} : { lockOn: input.lockOn }),
    },
    executor: input.executor,
  };
}

const OBJECT = (properties: Readonly<Record<string, unknown>>, required: readonly string[]) => ({
  type: "object",
  properties,
  required: [...required],
  additionalProperties: false,
});

/**
 * 官方编码包。
 *
 * 四样贡献，各自一个工具，**执行器都是插件**；缺了包就是不完整。
 */
export const OFFICIAL_CODING_PACK: ScenarioPack = {
  id: "prologue.coding",
  version: "1.0.0",
  // SDK 自己带的，不是从哪儿取来的。
  source: { kind: "app-embedded" },
  permissions: {
    tools: [
      "coding.git-status",
      "coding.find-symbol",
      "coding.edit-notebook-cell",
      "coding.format-after-write",
      "coding.diagnose-after-write",
    ],
    // 这几样都在本机干活，一个 origin 都不要。
    network: [],
    paths: [],
  },
  /*
   * **这个包不写记忆。**
   *
   * 编码剖面要的是「这一次把活干对」，不是「记住这个人」。想记的话
   * 得是一次明写的决定——而那不是这个包的默认。
   */
  memory: { scope: "session", write: "deny" },
  needs: {
    // 读文件、写补丁、跑格式化——三样都要，缺一样整包不可用。
    hostCapabilities: ["workspace.read", "workspace.write", "workspace.command"],
    executors: [
      CODING_EXECUTORS.git,
      CODING_EXECUTORS.symbols,
      CODING_EXECUTORS.notebook,
      CODING_EXECUTORS.formatter,
    ],
  },
  roster: [
    { role: "planner", skills: ["decompose"], writes: false },
    { role: "implementer", skills: ["edit-code", "run-tests"], writes: true },
    // **只读的审查者。** 它看得见全部，改不动任何一行。
    { role: "reviewer", skills: ["read-code"], writes: false },
  ],
  planning: { plannedBy: "planner", planFirst: true },
  config: {
    // **选值，不改语义。** 这几个数是编码这个剖面的习惯。
    agent: { maxTurns: 60 },
    context: { window: "large" },
  },
  tools: [
    tool({
      name: "coding.git-status",
      /*
       * **只读，永远不写。**
       *
       * 写 git 和发 PR 是后置口子：一个能 commit 的工具会在某次「顺手
       * 提交一下」里把没人看过的改动推出去。
       */
      description: "Read the current git branch and whether the tree is dirty. Read-only; it never writes.",
      parameters: OBJECT({}, []),
      effectKind: "safe-read",
      executor: CODING_EXECUTORS.git,
    }),
    tool({
      name: "coding.find-symbol",
      /*
       * 要认语言，所以是插件而不是通用检索：`foo` 这个名字在注释里、
       * 在字符串里、在另一个作用域里都出现过，而人要的是那个定义。
       */
      description:
        "Find a symbol's definition and references, or list a file's top-level definitions. Language-aware.",
      parameters: OBJECT(
        {
          symbol: { type: "string" },
          path: { type: "string" },
        },
        [],
      ),
      effectKind: "safe-read",
      executor: CODING_EXECUTORS.symbols,
    }),
    tool({
      name: "coding.edit-notebook-cell",
      /*
       * **`.ipynb` 按单元格寻址。**
       *
       * 保住 JSON 结构，而且**输出不能被改到别的单元格名下**——按行改
       * 一个 notebook 会把某个单元格的输出接到另一个单元格上，而那份
       * 文件照样是合法 JSON，看不出错。
       *
       * 通用补丁那一册只负责「认不出格式就拒绝改」。
       */
      description:
        "Replace one addressed cell in a .ipynb, keeping the JSON structure and each cell's own outputs.",
      parameters: OBJECT(
        {
          path: { type: "string" },
          cellId: { type: "string" },
          source: { type: "string" },
        },
        ["path", "cellId", "source"],
      ),
      effectKind: "mutate-local",
      executor: CODING_EXECUTORS.notebook,
      // 同一个文件必须分波：两个单元格改在同一波会互相盖掉。
      lockOn: ["path"],
    }),
    tool({
      name: "coding.format-after-write",
      /*
       * **格式化算这次写入的一部分。**
       *
       * 走同一条副作用链，不是链外补一刀：链外那一刀不过门、不进账，
       * 而它改的是刚落盘的那个文件。
       */
      description:
        "Run the local formatter for a file that was just written. Part of that write, on the same effect chain.",
      parameters: OBJECT({ path: { type: "string" } }, ["path"]),
      effectKind: "mutate-local",
      executor: CODING_EXECUTORS.formatter,
      lockOn: ["path"],
    }),
    /*
     * 写后检查。**SDK 不内置语言服务器**——跑 tsc、eslint 还是 LSP 由执行器定，但执行器**只解析不执行**：
     * 拿到写入的路径，回 JSON 的 `{ "command": { executable, argv, cwd?, timeoutMs? } }`（`executable` 是裸名，Host 按 PATH 找）或
     * `{ "unchecked": "<原因>" }`。它是标了 `afterWriteCheck` 的那一样：会话给了执行器，每次 write / edit 落盘后 SDK 核过这条命令，
     * 再经命令审查去跑，事实拼进这次写入的观察（`composition/core/after-write-check.ts`）。
     * **可选缝**：不在 `needs.executors` 里，缺了就是不查。
     */
    tool({
      name: "coding.diagnose-after-write",
      description:
        "Resolve the App's check command for a file that was just written. The SDK reviews and runs that command after " +
        "each write or edit; calling this directly only returns the command, and nothing runs.",
      parameters: OBJECT({ path: { type: "string" } }, ["path"]),
      effectKind: "safe-read",
      executor: CODING_EXECUTORS.diagnostics,
      optional: true,
      afterWriteCheck: true,
    }),
  ],
  skills: ["decompose", "edit-code", "run-tests", "read-code"],
};

/** 研究包那一样的执行器缝名。 */
export const RESEARCH_EXECUTORS = { extract: "research.page-extract" } as const;

/**
 * 官方研究包。
 *
 * 贡献：网页按提示抽取的默认配置（机制在 `source/extract`）、探索者
 * 角色的搜索技能集、**默认先计划**。
 */
export const OFFICIAL_RESEARCH_PACK: ScenarioPack = {
  id: "prologue.research",
  version: "1.0.0",
  source: { kind: "app-embedded" },
  permissions: {
    tools: ["research.extract-page"],
    // 抽取要出网，但**出到哪由 App 的资料源决定**，不由这个包点名。
    network: [],
    paths: [],
  },
  /*
   * 研究剖面**明写才记**：一次调研里读到的东西默认不进长期记忆——
   * 那些是别人写的字，而记下来之后它们会以「我们知道」的身份回来。
   */
  memory: { scope: "session", write: "explicit-only" },
  needs: { hostCapabilities: ["network"], executors: [RESEARCH_EXECUTORS.extract] },
  roster: [
    { role: "planner", skills: ["decompose"], writes: false },
    // 探索者带搜索技能集。
    { role: "explorer", skills: ["web-search", "page-extract", "cite"], writes: false },
    // **工人只读。** 研究这个剖面里没有谁需要写。
    { role: "worker", skills: ["read-source"], writes: false },
  ],
  planning: { plannedBy: "planner", planFirst: true },
  config: {
    /*
     * 网页按提示抽取的**默认配置**。机制在 `source/extract`——这里只
     * 选值：抽多少、抽不到怎么办（明确失败，不回落成整页注入）。
     */
    source: { extractMaxChars: 4_000, extractOnEmpty: "fail" },
  },
  tools: [
    tool({
      name: "research.extract-page",
      description: "Extract the parts of a fetched page that answer a prompt. Cites the chunks it used.",
      parameters: OBJECT({ sourceId: { type: "string" }, prompt: { type: "string" } }, [
        "sourceId",
        "prompt",
      ]),
      effectKind: "safe-read",
      executor: RESEARCH_EXECUTORS.extract,
    }),
  ],
  skills: ["decompose", "web-search", "page-extract", "cite", "read-source"],
};
