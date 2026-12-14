import { DEFAULT_QUICK_TOOL_TIMEOUT_MS, type ToolRegistration } from "../../tool/core/index.js";
import type { ScenarioPack } from "../core/index.js";

function tool(input: Pick<ToolRegistration, "name" | "description" | "parameters" | "effectKind">): ToolRegistration {
  return {
    ...input,
    timeoutMs: DEFAULT_QUICK_TOOL_TIMEOUT_MS,
    ...(input.effectKind === "read" ? { idempotent: true } : {}),
  };
}

const OBJECT = (properties: Readonly<Record<string, unknown>>, required: readonly string[]) => ({
  type: "object",
  properties,
  required: [...required],
});

/**
 * 官方编码包。
 *
 * App 可按需绑定配套登记项及执行器。
 */
export const OFFICIAL_CODING_PACK: ScenarioPack = {
  id: "prologue.coding",
  name: "Coding",
  // SDK 自己带的样例：只是一个展示标签，和别的包同一道门。
  official: true,
  /*
   * **这个包不写记忆。**
   *
   * 编码剖面要的是「这一次把活干对」，不是「记住这个人」。想记的话
   * 得是一次明写的决定——而那不是这个包的默认。
   */
  memory: { scope: "session", write: "deny" },
  needs: {
    // 编码预设在具备文件与命令能力的 Host 上启用。
    hostCapabilities: ["workspace.read", "workspace.write", "workspace.command"],
  },
  roster: [
    { role: "planner", skills: ["decompose"], writes: false },
    { role: "implementer", skills: ["edit-code", "run-tests"], writes: true },
    // **只读的审查者。** 它看得见全部，改不动任何一行。
    { role: "reviewer", skills: ["read-code"], writes: false },
  ],
  planning: { plannedBy: "planner", planFirst: true },
  skills: ["decompose", "edit-code", "run-tests", "read-code"],
};

export const CODING_TOOLS = {
  git: tool({
    name: "coding.git-status",
    /*
     * **只读，永远不写。**
     *
     * 写 git 和发 PR 是后置口子：一个能 commit 的工具会在某次「顺手
     * 提交一下」里把没人看过的改动推出去。
     */
    description: "Read the current git branch and whether the tree is dirty. Read-only; it never writes.",
    parameters: OBJECT({}, []),
    effectKind: "read",
  }),
  symbols: tool({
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
    effectKind: "read",
  }),
  notebook: tool({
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
    effectKind: "local_write",
  }),
  formatter: tool({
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
    effectKind: "local_write",
  }),
} as const;

/**
 * 官方研究包。
 *
 * 研究角色默认先计划，App 单独选择是否接入网页抽取。
 */
export const OFFICIAL_RESEARCH_PACK: ScenarioPack = {
  id: "prologue.research",
  name: "Research",
  official: true,
  // 抽取要出网，但**出到哪由 App 的资料源决定**，不由这个包点名，所以不另写权限。
  /*
   * 研究剖面**明写才记**：一次调研里读到的东西默认不进长期记忆——
   * 那些是别人写的字，而记下来之后它们会以「我们知道」的身份回来。
   */
  memory: { scope: "session", write: "explicit-only" },
  needs: { hostCapabilities: ["network"] },
  roster: [
    { role: "planner", skills: ["decompose"], writes: false },
    // 探索者带搜索技能集。
    { role: "explorer", skills: ["web-search", "page-extract", "cite"], writes: false },
    // **工人只读。** 研究这个剖面里没有谁需要写。
    { role: "worker", skills: ["read-source"], writes: false },
  ],
  planning: { plannedBy: "planner", planFirst: true },
  skills: ["decompose", "web-search", "page-extract", "cite", "read-source"],
};

export const RESEARCH_TOOLS = {
  extract: tool({
    name: "research.extract-page",
    description: "Extract the parts of a fetched page that answer a prompt. Cites the chunks it used.",
    parameters: OBJECT({ sourceId: { type: "string" }, prompt: { type: "string" } }, [
      "sourceId",
      "prompt",
    ]),
    effectKind: "read",
  }),
} as const;
