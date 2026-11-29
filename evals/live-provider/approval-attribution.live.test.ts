import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../../packages/sdk/src/node.js";
import { createRuntime, type ModelEvent, type Runtime } from "../../packages/sdk/src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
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

type Awaiting = Extract<ModelEvent, { type: "awaiting-approval" }>;

/**
 * 真实模型要一次写盘的权限，**人看到的那句话说得出是谁在要**。
 *
 * 这一条走真磁盘和真 Provider：等待账落在 Host 存储上，而「重启之后
 * 那排待批还认得出是谁要的」只有真的写进过磁盘才算证过。
 *
 * `retry: 2` 兜的是模型肯不肯在第一轮就调那个工具，不是兜判据——判据
 * 一旦跑到就是确定的。
 */
describe.skipIf(KEY === undefined)("真实模型要权限时说得出是谁在要", { retry: 2 }, () => {
  let store: string;
  let project: string;
  let runtime: Runtime;

  beforeEach(async () => {
    store = mkdtempSync(join(tmpdir(), "prologue-attr-store-"));
    project = mkdtempSync(join(tmpdir(), "prologue-attr-project-"));
    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      // 动外界的一律问人。**这条测的正是「问」那一刻带了什么。**
      rules: [{ source: "user", effect: "ask", match: { what: "tool" } }],
    });
  });

  afterEach(async () => {
    rmSync(store, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });

  it("**问的那一刻带着角色名，落到真磁盘上也还带着**", { timeout: 180_000 }, async () => {
    const cred = await runtime.credentials.write({
      label: "minimax",
      secret: { plaintext: new TextEncoder().encode(KEY as string) },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const guard = runtime.characters.create({
      id: "guard",
      version: 1,
      name: "Guard",
      role: "writes notes when asked",
      tools: ["write"],
    });
    runtime.characters.publish(guard.ref);

    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        ...MINIMAX,
        credentialRef: cred.ref,
        messages: [
          {
            role: "user",
            text:
              "Use the write tool right now to create a file. " +
              'Set path to exactly "note.md" and text to exactly "hello". ' +
              "Do not reply with text before that tool call.",
          },
        ],
      },
      agent: {
        idempotencyKey: `attr-live-${Math.random()}`,
        mode: "build",
        characterRef: guard.ref,
      },
    });

    const seen: ModelEvent[] = [];
    const asked = await new Promise<Awaiting>((resolve, reject) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "awaiting-approval") {
          resolve(event);
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          // 一次没要权限就走到终态，说明它没调那个工具——判据没跑到。
          reject(new Error(`reached ${event.type} without asking for anything`));
        }
      });
    });

    // 正题：人看到的那一刻，这句话说得出是谁在要。
    expect(asked.character).toBe("guard@1");
    // 确认之前**一个字节都没写**。
    expect(existsSync(join(project, "note.md"))).toBe(false);

    /*
     * 真磁盘上的那份账也带着它。
     *
     * 这一条和内存台子上那条不是同一件事：`restorePendings` 走的是
     * Host 存储，**归属要真的序列化过一遍**才在这里出现——人重启回来
     * 看到的就是这一份。
     */
    const open = await runtime.restorePendings();
    const same = open.find((one) => one.ref.id === asked.pendingRef.id);
    expect(same?.origin?.character).toBe("guard@1");
    expect(same?.origin?.run).toBe(run.ref.id);

    /*
     * **这一条到此为止：它管的是「问的时候说得出是谁」。**
     *
     * 「点头之后那一笔真的落地」是另一册的事，在
     * `approval-lands.live.test.ts` 里单独验。
     */
  });
});
