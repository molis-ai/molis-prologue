import { OWNER_GATED_TOOLS, type ToolRunner } from "../../tool/core/index.js";
import { createToolContext, type SystemToolInput } from "./system-tools-context.js";
import { workspaceTools } from "./system-tools-workspace.js";
import { agentTools } from "./system-tools-agent.js";
import { collaborationTools } from "./system-tools-collaboration.js";
import { outwardTools } from "./system-tools-outward.js";
import { surfaceTools } from "./system-tools-surface.js";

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
    switch (call.registration.name) {
      case "list":
        return workspace.list(call);
      case "search":
        return workspace.search(call);
      case "read":
        return workspace.read(call);
      case "write":
        return workspace.write(call);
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
      case "acknowledge-inputs":
        return agent.acknowledgeInputs(call);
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
        return collaboration.board(call);
      case "board-wait":
        return collaboration.boardWait(call);
      case "bounded-script":
        return agent.boundedScript();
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
        return outward.callMcpTool(call);
    }
  };

  /*
   * **写文件、改文件、跑命令这三样交给工作区**，所以门也在那儿：它送
   * 进链的是路径和 `executable + argv`，而那才是硬拒绝名单和路径规则
   * 比得上的形状。别的名字仍由经纪人按工具名过门。
   */
  return Object.assign(run, { ownedTools: OWNER_GATED_TOOLS, asksUser: true as const });
}
