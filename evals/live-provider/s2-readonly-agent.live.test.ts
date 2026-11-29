import { createNodeHost } from "../../packages/sdk/src/node.js";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type Run,
} from "../../packages/sdk/src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const FIXTURE = fileURLToPath(new URL("../../packages/sdk/test/fixtures/s2-project", import.meta.url));
// 真实证据用的 Key：环境变量优先，否则读仓库根未跟踪的 .env.local。
// 不指向别的仓库，换机器和换消费者都不用改测试。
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
    if (!trimmed.startsWith("MINIMAX_API_KEY=")) {
      continue;
    }
    const value = trimmed.slice("MINIMAX_API_KEY=".length).trim();
    return value.length > 0 ? value : undefined;
  }
  return undefined;
}

function waitForTerminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

const KEY = loadKey();

/** 同一套用户配置，只换协议和端点——这正是「协议适配」要证明的那件事。 */
async function askViaProtocol(
  key: string,
  wire: { readonly protocol: "anthropic-compatible" | "openai-compatible"; readonly endpoint: string },
): Promise<{ readonly answer: string; readonly toolNames: readonly string[]; readonly terminal: ModelEvent }> {
  // **每次跑各自一份落盘。** 幂等键是固定的（同一次问题应该只解析
  // 一次），而解析结果是要落盘的——共用默认落盘位置的话，改一次
  // `FrozenStart` 的形状就会和上一次跑留下的那份回执冲突。
  const host = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "s2-store-")) });
  const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent" });
  const snapshot = await runtime.credentials.write({
    label: "minimax",
    secret: { plaintext: new TextEncoder().encode(key) },
  });
  const grant = await runtime.workspace.authorize({ path: FIXTURE });
  const session = await runtime.sessions.create();
  // 走装配根：冻住配方 → 模式限制 → 工具闭集 → 调用器 → 默认执行器 → 循环。
  const { run } = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      protocol: wire.protocol,
      endpoint: wire.endpoint,
      model: "MiniMax-M3",
      credentialRef: snapshot.ref,
      messages: [
        {
          role: "user",
          text: "What is the project magic token? You must use tools to inspect the files. Reply with the token itself.",
        },
      ],
    },
    // plan 模式：只读就够回答这个问题，而且它证明 plan 下工具照样能读。
    agent: { idempotencyKey: `live-${wire.protocol}`, mode: "plan" },
  });
  let answer = "";
  const toolNames: string[] = [];
  run.subscribe((event) => {
    if (event.type === "text-delta") {
      answer += event.text;
    }
    if (event.type === "tool-call") {
      toolNames.push(event.call.name);
    }
  });
  const terminal = await waitForTerminal(run);
  await runtime.shutdown();
  return { answer, toolNames, terminal };
}

/**
 * 这两条打的是**第三方服务**，会因为对方超时而偶发失败。
 *
 * 所以给一次重试——**理由只有网络抖动这一条**。它不是用来盖住偶发的
 * 逻辑错误的：真的逻辑错两次都会红，而且下面每一条断言都是确定性的
 * （答案必须包含夹具里的 token，工具必须被调过）。
 */
describe("s2 readonly agent live", { retry: 1 }, () => {
  // 没有 Key 就**跳过**，不是静默通过——报告里必须看得出这条没跑。
  it.skipIf(KEY === undefined)(
    "answers from a real project file via MiniMax Anthropic-compatible",
    async () => {
      const { answer, toolNames, terminal } = await askViaProtocol(KEY as string, {
        protocol: "anthropic-compatible",
        endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
      });
      expect(terminal.type).toBe("completed");
      expect(toolNames.length).toBeGreaterThan(0);
      expect(answer).toContain("ORANGE-QUINCE-42");
    },
    90_000,
  );

  // 完成门要的是「同一套用户配置能分别用**两种**协议打通真实流式调用」。
  // 换的只有 protocol 和 endpoint：凭证、工具、模式、消息都是同一套。
  it.skipIf(KEY === undefined)(
    "answers the same question via MiniMax OpenAI-compatible",
    async () => {
      const { answer, toolNames, terminal } = await askViaProtocol(KEY as string, {
        protocol: "openai-compatible",
        endpoint: "https://api.minimaxi.com/v1/chat/completions",
      });
      expect(terminal.type).toBe("completed");
      expect(toolNames.length).toBeGreaterThan(0);
      expect(answer).toContain("ORANGE-QUINCE-42");
    },
    90_000,
  );
});
