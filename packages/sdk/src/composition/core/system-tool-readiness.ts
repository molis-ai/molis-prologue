import { WORKSPACE_TOOL_NAMES, type DynamicTool, type ToolCatalog, type SystemToolAvailability } from "../../tool/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type { ImageSurface } from "../../model/core/index.js";
import type { WebSearchSurface } from "../../source/core/index.js";
import type { SpeechSurface } from "../../model/core/index.js";

/**
 * 系统工具的**可执行**就绪度。
 *
 * `SystemToolAvailability.available` 原来只回答「模块装没装」；出图、
 * 搜索、说话、听写这四项还要各自有默认配置才真的跑得起来。执行器
 * 在缺配置时会抛 `TOOL_UNAVAILABLE`，模型却在名单里看到它们可用——
 * 能力表和执行器说的不是同一件事。
 *
 * 这里把两边合成一处：装配阶段决定「模块在不在」，运行阶段（开跑
 * 冻配方、读 `runtime.systemTools`、筛技能）再用这份判据叠加「默认
 * 配置有没有」。
 */
export interface ToolReadinessSurfaces {
  readonly images: Pick<ImageSurface, "defaults">;
  readonly webSearch: Pick<WebSearchSurface, "defaults">;
  readonly speech: Pick<SpeechSurface, "speechDefaults" | "transcriptDefaults">;
}

export interface ToolReadiness {
  readonly ready: boolean;
  readonly why?: string;
}

export function toolReadiness(name: string, surfaces: ToolReadinessSurfaces): ToolReadiness {
  switch (name) {
    case "generate-image":
      return surfaces.images.defaults() === undefined
        ? { ready: false, why: "this Runtime's image defaults are not configured" }
        : { ready: true };
    case "web-search":
      return surfaces.webSearch.defaults() === undefined
        ? { ready: false, why: "this Runtime's web search defaults are not configured" }
        : { ready: true };
    case "speak":
      return surfaces.speech.speechDefaults() === undefined
        ? { ready: false, why: "this Runtime's speech defaults are not configured" }
        : { ready: true };
    case "transcribe":
      return surfaces.speech.transcriptDefaults() === undefined
        ? { ready: false, why: "this Runtime's transcription defaults are not configured" }
        : { ready: true };
    default:
      return { ready: true };
  }
}

/**
 * 把模块级可用性和默认配置就绪度合成一份。
 *
 * 模块没装的那一条保持原样——它已经说过为什么不可用；模块在、默认
 * 配置不在的，补上具体原因。闭集不因此少一项。
 */
export function applyToolReadiness(
  tools: readonly SystemToolAvailability[],
  surfaces: ToolReadinessSurfaces,
): readonly SystemToolAvailability[] {
  return tools.map((tool) => {
    if (!tool.available) {
      return tool;
    }
    const readiness = toolReadiness(tool.name, surfaces);
    return readiness.ready
      ? tool
      : { ...tool, available: false, unavailableBecause: readiness.why };
  });
}

/**
 * 这一跑有没有根。**没有根时只有工作区文件 / 命令那几样（`WORKSPACE_TOOL_NAMES`）不可用**：闭集照样全员在场，
 * 不进模型名单，直调在调用器门口报 `TOOL_UNAVAILABLE`——走不到任何执行器，也就一次 Host 调用都没有。
 * 别的系统工具和有根时完全一样。有根时原样返回。
 */
export function applyRootReadiness(
  tools: readonly SystemToolAvailability[],
  rootRef: ExactRef<"authorized-root"> | undefined,
): readonly SystemToolAvailability[] {
  if (rootRef !== undefined) return tools;
  return tools.map((tool) => !tool.available || !WORKSPACE_TOOL_NAMES.has(tool.name)
    ? tool
    : { ...tool, available: false, unavailableBecause: "this run has no authorized workspace root" });
}

/**
 * 这一跑够得着的全部工具名：系统闭集里可用的 + 目录里这条会话看得见的（插件 / 包 / MCP）+ 动态工具。
 * 开始名单、技能目录、授权核对都认这一份；只认系统工具的话，要插件或 MCP 工具的技能整个隐身。
 */
export function reachableToolNames(systemTools: readonly SystemToolAvailability[], tools: Pick<ToolCatalog, "list">,
  dynamicTools: readonly DynamicTool[]): string[] {
  return [
    ...systemTools.filter((tool) => tool.available).map((tool) => tool.name),
    ...tools.list().map((entry) => entry.name),
    ...dynamicTools.map((entry) => entry.registration.name),
  ];
}
