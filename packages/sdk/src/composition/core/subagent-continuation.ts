/**
 * **继续一个结束的子代理：同一子任务的新尝试。**
 *
 * 沿原来的父子关系开在同一个子会话上；权限按登记时留下的那份求交——请求
 * 比它宽就拒，不静默削。旧结果留在各自那一跑里，不覆盖。
 */
import type { Runtime } from "./runtime.js";
import type { SubagentRegistry } from "../../orchestration/core/index.js";
import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { AgentControl, AgentStartInput } from "../../agent/core/index.js";
import type { StartRunInput } from "../../model/core/index.js";
import type { Run } from "../../session/core/index.js";

export async function continueSubagent(input: {
  readonly runtime: Runtime;
  readonly registry: SubagentRegistry;
  readonly child: ExactRef<"subagent">;
  readonly start: StartRunInput;
  readonly agent: AgentStartInput;
}): Promise<{ readonly run: Run; readonly control: AgentControl }> {
  const handle = input.registry.get(input.child);
  if (handle === undefined) {
    throw createPrologueError("SUBAGENT_NOT_FOUND", `Subagent "${input.child.id}" is not registered.`);
  }
  if (handle.state === "running") {
    throw createPrologueError("SUBAGENT_NOT_RUNNING", `Subagent "${input.child.id}" is still running; wait for it or stop it before continuing.`);
  }
  if (handle.tools === undefined) {
    throw createPrologueError("SUBAGENT_ESCALATION", `Subagent "${input.child.id}" has no recorded permission envelope; it was dispatched before continuations were recorded, so nothing was started.`);
  }
  const allowed = handle.tools;
  const asked = input.agent.toolNames ?? [];
  const outside = asked.filter((name) => !allowed.includes(name));
  if (outside.length > 0) {
    throw createPrologueError("SUBAGENT_ESCALATION", `A continuation cannot widen the subagent's permissions: ${outside.sort().join(", ")} ${outside.length === 1 ? "is" : "are"} outside the set it was dispatched with.`);
  }
  const session = await input.runtime.sessions.open(handle.session);
  if (session === undefined) {
    throw createPrologueError("SESSION_NOT_ACTIVE", "That subagent's session is not available; nothing was started.");
  }
  const started = await input.runtime.startAgentRun({
    session,
    ...(handle.root === undefined ? { workspace: "app" as const } : { rootRef: handle.root }),
    start: input.start,
    agent: {
      ...input.agent,
      toolNames: [...asked],
      ...(handle.character === undefined ? {} : { characterRef: handle.character }),
    },
  });
  input.registry.recordAttempt(input.child, started.run.ref);
  /*
   * 这一跑收工时把登记表带回终态：续跑也是同一个子任务的一次尝试，它的
   * 结果同样要落得下。正文只留最后一段助手发言——和派出的回报同一条口径。
   */
  let summary = "";
  started.run.subscribe((event) => {
    if (event.type === "tool-call") summary = "";
    else if (event.type === "text-delta") summary += event.text;
    else if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
      input.registry.recordContinuationEnd(input.child, {
        sessionRef: handle.session,
        state: event.type,
        summary,
        refs: [],
        terminal: true,
      });
    }
  });
  return { run: started.run, control: started.control };
}
