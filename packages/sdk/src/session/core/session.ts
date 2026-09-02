import type { PrologueHost } from "../../host/core/index.js";
import type { StartRunInput } from "../../model/core/index.js";
import { assertAssembled, type AssembledModules } from "../../runtime/core/index.js";
import { startRun, type Run } from "./run.js";

export type SessionState = "active";

export interface Session {
  readonly state: SessionState;
  startRun(input: StartRunInput): Promise<Run>;
}

export function createSession(input: {
  host: PrologueHost;
  assembled: AssembledModules;
  /** Runtime 追踪本 Session 开出去的 Run，关闭时要排空。 */
  track: (run: Run) => void;
}): Session {
  return {
    state: "active",
    async startRun(start: StartRunInput): Promise<Run> {
      assertAssembled(input.assembled, "model", "Starting a model run");
      // 带授权根就是 Agent 那条路：要装了 Agent 和工作区才有。
      // 未装配时这里失败，出网和读盘次数都为零。
      if (start.rootRef !== undefined) {
        assertAssembled(input.assembled, "agent", "Running an Agent over a project");
        assertAssembled(input.assembled, "workspace", "Reading a project");
      }
      const run = startRun({ host: input.host, start });
      input.track(run);
      return run;
    },
  };
}
