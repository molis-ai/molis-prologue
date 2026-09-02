import type { PrologueHost } from "../../host/core/index.js";
import type { StartRunInput } from "../../model/core/index.js";
import { startRun, type Run } from "./run.js";

export type SessionState = "active";

export interface Session {
  readonly state: SessionState;
  startRun(input: StartRunInput): Promise<Run>;
}

export function createSession(input: { host: PrologueHost }): Session {
  return {
    state: "active",
    async startRun(start: StartRunInput): Promise<Run> {
      return startRun({ host: input.host, start });
    },
  };
}
