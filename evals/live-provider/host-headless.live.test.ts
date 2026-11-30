import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../../packages/sdk/src/node.js";
import { createRuntime, type ModelEvent } from "../../packages/sdk/src/index.js";

const ENV_PATH = fileURLToPath(new URL("../../.env.local", import.meta.url));

function loadKey(): string | undefined {
  const fromEnv = process.env.MINIMAX_API_KEY?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return fromEnv;
  }
  if (!existsSync(ENV_PATH)) {
    return undefined;
  }
  for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("MINIMAX_API_KEY=")) {
      const value = trimmed.slice("MINIMAX_API_KEY=".length).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}

const KEY = loadKey();
const MINIMAX = {
  protocol: "anthropic-compatible" as const,
  endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
  model: "MiniMax-M3",
};

function terminal(run: { subscribe: (l: (e: ModelEvent) => void) => unknown }): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function scratch(): { store: string; work: string } {
  const at = mkdtempSync(join(tmpdir(), "prologue-headless-"));
  const store = join(at, "store");
  const work = join(at, "work");
  mkdirSync(store);
  mkdirSync(work);
  writeFileSync(join(work, "a.ts"), "export const one = 1;\n");
  return { store, work };
}

/**
 * **同一个 Runtime，在无界面 Host 上跑通一次真实 Run。**
 *
 * 「没有密钥时标明未跑，不得用 Mock 充完成」——所以这一组是 `skipIf`。
 * 假 Host 证不了这一条：它证的是状态机，而这一格问的是「CI 那台机器上
 * 真的跑得起来吗」。
 */
describe.skipIf(KEY === undefined)("✅ 无界面 Host 上的一次真实 Run", { retry: 1 }, () => {
  it("**密钥从环境进去,Run 跑完,明文一次都没出来过**", async () => {
    const { store } = scratch();
    const host = createNodeHost({
      detached: true,
      storageRoot: store,
      // 环境注入：CI 里就是 `process.env`，这里点名喂进去好让用例确定。
      env: { MINIMAX_API_KEY: KEY as string },
      envCredentials: { minimax: "MINIMAX_API_KEY" },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "model-only",
      require: ["secrets", "network", "clock"],
    });
    try {
      const ref = host.envCredentials.get("minimax");
      if (ref === undefined || ref === "missing") throw new Error("expected a credential reference");
      const session = await runtime.sessions.create();
      const run = await session.startRun({
        ...MINIMAX,
        credentialRef: ref,
        messages: [{ role: "user", text: "Reply with exactly the word: pineapple" }],
      });
      let text = "";
      run.subscribe((event) => {
        if (event.type === "text-delta") {
          text += event.text;
        }
      });
      const end = await terminal(run);
      expect(end.type).toBe("completed");
      expect(text.toLowerCase()).toContain("pineapple");
      // **明文没顺着回执流出来。** 整串事件序列化一遍也找不到它。
      expect(JSON.stringify(end)).not.toContain(KEY as string);
      expect(
        JSON.stringify(await host.inspectCredential({ ref, label: "minimax" })),
      ).not.toContain(KEY as string);
    } finally {
      await runtime.shutdown();
    }
  }, 90_000);
});
