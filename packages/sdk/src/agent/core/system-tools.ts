import { SYSTEM_TOOL_NAMES, type SystemToolName, type ToolRunner } from "../../tool/core/index.js";
import { createToolContext, type SystemToolInput } from "./system-tools-context.js";
import { workspaceTools } from "./system-tools-workspace.js";
import { agentTools } from "./system-tools-agent.js";
import { collaborationTools } from "./system-tools-collaboration.js";
import { outwardTools } from "./system-tools-outward.js";
import { surfaceTools } from "./system-tools-surface.js";

const systemNames = new Set<string>(SYSTEM_TOOL_NAMES);
function isSystemName(name: string): name is SystemToolName {
  return systemNames.has(name);
}

/**
 * 系统工具闭集的**默认执行器**。
 *
 * 这是装配，不是内核：它把闭集里的名字接到这台 Runtime 真有的能力上。
 * **它是插件缝** —— App 可以整个换掉（`createAgentRunner({ tools })`），
 * 换成自己的工具集。换不掉的是它下游那条副作用链：无论谁来执行，
 * 会改外界的动作都由 `ToolInvoker` 送进同一条门。
 *
 * 这里只剩分派：每个名字一条明写的分支，函数体按族放在 `system-tools-*.ts` 里
 * （工作区 / Agent 自己 / 协作 / 往外够 / 界面）。闭集里多一个名字而这里没有分支，
 * `system-tools-closed-set.test.ts` 就红。
 */
export function createSystemToolRunner(input: SystemToolInput): ToolRunner {
  const tool = createToolContext(input);
  const workspace = workspaceTools(tool);
  const agent = agentTools(tool);
  const collaboration = collaborationTools(tool);
  const outward = outwardTools(tool);
  const surface = surfaceTools(tool);

  const run: ToolRunner = async (call) => {
    const name = call.registration.name;
    if (!isSystemName(name)) return outward.callMcpTool(call);
    switch (name) {
      case "list":
        return workspace.list(call);
      case "search":
        return workspace.search(call);
      case "read":
        return workspace.read(call);
      case "write":
        return workspace.write(call);
      case "apply_patch":
        return workspace.editFiles(call);
      case "edit":
        return workspace.edit(call);
      case "run-command":
        return workspace.runCommand(call);
      case "start-command":
        return workspace.startCommand(call);
      case "command-output":
        return workspace.commandOutput(call);
      case "command-input":
        return workspace.commandInput(call);
      case "command-stop":
        return workspace.commandStop(call);
      case "ask-user":
        return agent.askUser(call);
      case "read-image":
        return outward.readImage(call);
      case "fetch-page":
        return outward.fetchPage(call);
      case "update-todo":
        return agent.updateTodo(call);
      case "leave-plan":
        return agent.leavePlan(call);
      case "dispatch-subagent":
        return collaboration.dispatchSubagent(call);
      case "await-subagents":
        return collaboration.awaitSubagents(call);
      case "await-commands":
        return workspace.awaitCommands(call);
      case "steer-subagent":
        return collaboration.steerSubagent(call);
      case "invoke-skill":
        return agent.invokeSkill(call);
      case "find-skills":
        return agent.findSkills(call);
      case "read-skill":
        return agent.readSkill(call);
      case "hand-off":
        return agent.handOff(call);
      case "run-script":
        return agent.runScript(call);
      case "session-list":
      case "session-create":
      case "session-fork":
      case "session-send":
      case "session-wait":
      case "session-archive":
      case "session-inject":
        return collaboration.session(call);
      case "board-plan":
      case "board-read":
      case "board-revise":
      case "board-report":
      case "board-open":
        return collaboration.board(call);
      case "board-wait":
        return collaboration.boardWait(call);
      case "generate-image":
        return outward.generateImage(call);
      case "list-mcp-resources":
        return outward.listMcpResources(call);
      case "read-mcp-resource":
        return outward.readMcpResource(call);
      case "sleep":
        return agent.sleep(call);
      case "context-remaining":
        return agent.contextRemaining();
      case "read-resource":
      case "grep-resource":
        return agent.observation(call);
      case "find-tools":
        return agent.findTools(call);
      case "web-search":
        return outward.webSearch(call);
      case "speak":
        return outward.speak(call);
      case "transcribe":
        return outward.transcribe(call);
      case "surface-list":
      case "surface-observe":
      case "surface-act":
        return surface.operate(call);
      default:
        return name satisfies never;
    }
  };

  /*
   * **写文件、改文件、跑命令这几样交给工作区**，所以门也在那儿：它送进链的是路径和 `executable + argv`，
   * 而那才是硬拒绝名单和路径规则比得上的形状。门落在哪儿由登记的 `subjectOf` 说，不由执行器说。
   */
  return run;
}
