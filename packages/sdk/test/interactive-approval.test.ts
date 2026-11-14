import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRuntime, type PolicyRule } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ASK_COMMANDS: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "command" } }];

let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-interactive-gate-"));
  store = mkdtempSync(join(tmpdir(), "prologue-interactive-gate-store-"));
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
  rmSync(store, { recursive: true, force: true });
});

/**
 * 交互进程也是命令，也要过同一道门。
 *
 * 之前 `openInteractive` / `writeInteractive` 直接把准备出来的 Effect
 * 派出去：ask 档下 `dispatch` 报「还没授权」，账上却留着一笔没人回答的
 * pending，外层的 hook 收紧也到不了这里。
 */
describe("交互进程的审批与取消", () => {
  it("ask 档下真的问外层；拒绝后零派出、零遗留 pending", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: ASK_COMMANDS,
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const runner = runtime.createSystemToolRunner(grant.ref);
      let asked = 0;
      await expect(runner({
        registration: runtime.systemTools.find((tool) => tool.name === "start-command")!.registration,
        args: { executable: "sh", argv: [], interactive: true },
        gate: {
          awaitApproval: async (effect) => {
            asked += 1;
            return runtime.effects.cancel(effect.ref);
          },
        },
      })).rejects.toMatchObject({ code: "CANCELLED" });
      expect(asked, "外层门必须被问到，而不是绕过它直接 dispatch").toBe(1);
      expect(runtime.effects.openEffects()).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });
});
