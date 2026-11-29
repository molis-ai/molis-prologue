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
 * 人点了头之后，那一笔**在真磁盘上真的落地**。
 *
 * 这条路此前从未在真实 Host 上验过：live 里的审批用例全是问卷，不走
 * 副作用授权。于是「一次动作被两层各准备一笔」这个洞一直没露出来——
 * 内存台子上三笔审批全批完、Run 报 completed，而盘上一个字节没动。
 *
 * `retry: 2` 兜的是模型肯不肯在第一轮就调那个工具，不是兜判据。
 */
describe.skipIf(KEY === undefined)("批准之后真磁盘上真的变了", { retry: 2 }, () => {
  let store: string;
  let project: string;
  let runtime: Runtime;

  beforeEach(async () => {
    store = mkdtempSync(join(tmpdir(), "prologue-lands-store-"));
    project = mkdtempSync(join(tmpdir(), "prologue-lands-project-"));
    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      // 动外界的一律问人。**只写工具名这一种形状**——这正是当初把每一
      // 次写都拒掉的那套规则。
      rules: [{ source: "user", effect: "ask", match: { what: "tool" } }],
    });
  });

  afterEach(async () => {
    rmSync(store, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });

  it("**点头之前零字节，点头之后文件真的在那儿**", { timeout: 180_000 }, async () => {
    const cred = await runtime.credentials.write({
      label: "minimax",
      secret: { plaintext: new TextEncoder().encode(KEY as string) },
    });
    const grant = await runtime.workspace.authorize({ path: project });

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
      agent: { idempotencyKey: `lands-live-${Math.random()}`, mode: "build" },
    });

    const seen: ModelEvent[] = [];
    const asked = await new Promise<Awaiting>((resolve, reject) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "awaiting-approval") {
          resolve(event);
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          reject(new Error(`reached ${event.type} without asking for anything`));
        }
      });
    });

    const note = join(project, "note.md");
    // 点头之前**一个字节都没写**。准备阶段的副作用次数为零。
    expect(existsSync(note)).toBe(false);

    const outcome = await runtime.effects.pendings.answer(
      asked.pendingRef,
      { kind: "effect-approval", answer: "allow" },
      await runtime.readClock(),
    );
    expect(outcome.authorized).toBe(true);

    await new Promise<void>((resolve, reject) => {
      const timer = setInterval(() => {
        const end = seen.find(
          (one) => one.type === "completed" || one.type === "failed" || one.type === "cancelled",
        );
        if (end !== undefined) {
          clearInterval(timer);
          if (end.type === "completed") {
            resolve();
          } else {
            reject(new Error(`the run ${end.type}`));
          }
        }
      }, 20);
    });

    /*
     * 正题：**盘上真的有这个文件**。
     *
     * 不看 Run 报了什么——它之前也报 completed，而盘上什么都没有。
     */
    expect(existsSync(note)).toBe(true);
    expect(readFileSync(note, "utf8")).toContain("hello");

    // 也没在账上留下叫不醒的等待。
    expect(await runtime.restorePendings()).toHaveLength(0);
  });
});
