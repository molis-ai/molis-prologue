import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRuntime, type PolicyRule } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ASK_PATHS: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path" } }];

let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-change-gate-"));
  store = mkdtempSync(join(tmpdir(), "prologue-change-gate-store-"));
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
  rmSync(store, { recursive: true, force: true });
});

/** 删 / 挪也走同一条门；ask 档下必须真的问外层，拒绝后零派出。 */
describe("路径改动的审批", () => {
  it("ask 档下把 gate 递到链上，取消后零改动", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: ASK_PATHS,
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
      let asked = 0;
      await expect(mutator.changePath({ path: "missing.txt" }, await runtime.readClock(), {
        gate: {
          awaitApproval: async (effect) => {
            asked += 1;
            return runtime.effects.cancel(effect.ref);
          },
        },
      })).rejects.toMatchObject({ code: "CANCELLED" });
      expect(asked, "外层门必须被问到").toBe(1);
      expect(runtime.effects.openEffects()).toEqual([]);
      await expect(mutator.changePath({ path: "missing.txt" }, await runtime.readClock(), {
        gate: {
          awaitApproval: async (effect) => {
            await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "deny" });
            return runtime.effects.get(effect.ref)!;
          },
        },
      })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED", deniedBy: "person" });
    } finally {
      await runtime.shutdown();
    }
  });
});
