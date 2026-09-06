import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { callOverStdio, openMcpStdio } from "../src/mcp/plugin/stdio.js";
import {
  createRuntime,
  elicitReplyFrom,
  elicitToPending,
  type ElicitReply,
  type ElicitRequest,
  type Runtime,
} from "../src/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "fixtures", "mcp-server.mjs");
const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "elw-proj-"));
  store = mkdtempSync(join(tmpdir(), "elw-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

/**
 * 一条真连接，而且**对方真的会反过来问一句**。
 *
 * `onElicit` 里走的是真等人账本：开一笔 `questionnaire`、按编号答、
 * 把冻住的那个选项取回来——中间没有一处是替身。
 */
async function connected(answer: "accept" | "decline" | "none"): Promise<{
  readonly runtime: Runtime;
  readonly session: Awaited<ReturnType<typeof openMcpStdio>>;
  readonly asked: ElicitRequest[];
}> {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
  });
  const grant = await runtime.workspace.authorize({ path: project });
  const asked: ElicitRequest[] = [];
  const session = await openMcpStdio({
    port: host,
    spec: { rootRef: grant.ref, executable: "node", argv: [SERVER] },
    clientName: "prologue-test",
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: async () => Date.now(),
    ...(answer === "none"
      ? {}
      : {
          onElicit: async (request: ElicitRequest): Promise<ElicitReply> => {
            asked.push(request);
            // **进的是同一个等人账本**，不是这一层自己弹一个问题。
            const pending = runtime.effects.pendings.open(
              elicitToPending(request, 60_000),
              await runtime.readClock(),
            );
            if (answer === "decline") {
              runtime.effects.pendings.cancel(pending.ref);
              return { action: "decline" };
            }
            const outcome = runtime.effects.pendings.answer(
              pending.ref,
              { kind: "questionnaire", answers: [{ question: 0, indexes: [1] }] },
              await runtime.readClock(),
            );
            return elicitReplyFrom(request, outcome.picked ?? []);
          },
        }),
  });
  return { runtime, session, asked };
}

describe("对方发起的征求真的走得通", () => {
  it("**服务端问一句,人答完那次调用才继续**", async () => {
    /*
     * 这一条是这一册的完成门里「**请求由对方发起**」那一半。之前
     * 帧读取那一层把所有服务端请求整个丢掉——对 `sampling/*` 那类
     * 我们不支持的能力是对的，但它把征求也一起丢了，于是这一册的
     * 状态机永远等不到一次真请求。
     */
    const { runtime, session, asked } = await connected("accept");
    try {
      const text = await callOverStdio(session, "deploy", {});
      expect(asked).toHaveLength(1);
      // 人选的是第二个选项。
      expect(text).toContain("deployed to production");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**问过来的那句话已经脱敏**", async () => {
    /*
     * 说明会进等人账本、会显示给人看，而它是外部服务写的——里面
     * 带密钥、路径是常事。
     */
    const { runtime, session, asked } = await connected("accept");
    try {
      await callOverStdio(session, "deploy", {});
      expect(asked[0]?.why).not.toContain("token_abcdefgh12345");
      expect(asked[0]?.why).toContain("Which environment");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**人拒绝的话那次调用就是没做成**", async () => {
    const { runtime, session } = await connected("decline");
    try {
      const text = await callOverStdio(session, "deploy", {});
      expect(text).toContain("not deployed");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**没人可问时明着回一句拒绝,不是沉默**", async () => {
    /*
     * 沉默的话对方那一笔会一直等到自己超时——而它本来只需要知道
     * 「这一次没拿到」。
     */
    const { runtime, session } = await connected("none");
    try {
      const text = await callOverStdio(session, "deploy", {});
      expect(text).toContain("not deployed");
      expect(text).toContain("decline");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**不支持的服务端请求一律不答**", async () => {
    /*
     * fixture 在握手时会发一笔 `sampling/createMessage`（还故意和我们
     * 那一笔撞号）。答它一句「不支持」也是一种答复，而这一册明说那
     * 几样不支持——沉默才是「我们没有这个能力」的样子。
     *
     * 握手能过就证明了：认领错的话，`initialize` 会拿到一份空结果。
     */
    const { runtime, session } = await connected("accept");
    try {
      expect(session.serverName).toBe("fixture");
      expect(session.tools.map((one) => one.name)).toContain("echo");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);
});
