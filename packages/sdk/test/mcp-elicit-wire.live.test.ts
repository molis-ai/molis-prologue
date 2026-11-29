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
            const pending = await runtime.effects.pendings.open(
              elicitToPending(request, 60_000),
              await runtime.readClock(),
            );
            if (answer === "decline") {
              await runtime.effects.pendings.cancel(pending.ref);
              return { action: "decline" };
            }
            const outcome = await runtime.effects.pendings.answer(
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

/**
 * 同一件事，但**从 App 真正会用的那个入口**连上。
 *
 * `deploy` 是 `mutate-external`，所以规则里要放行——不放行的话这一条
 * 会停在策略上，而不是停在征求上，那就验不到想验的东西了。
 */
async function connectedRuntime(
  onElicit: ((request: ElicitRequest) => Promise<ElicitReply>) | undefined,
): Promise<{
  readonly runtime: Runtime;
  readonly rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] },
    ],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  const connection = runtime.mcp.add({
    id: "fixture",
    transport: "stdio",
    label: "the fixture server",
    protocolMajor: 1,
  });
  await runtime.connectMcp({
    ref: connection.ref,
    transport: {
      kind: "stdio",
      rootRef: grant.ref,
      executable: "node",
      argv: [SERVER],
      ...(onElicit === undefined ? {} : { onElicit }),
    },
  });
  runtime.adoptMcpTools(connection.ref);
  return { runtime, rootRef: grant.ref };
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

  it("**装配好的 Runtime 上也接得住**——公开入口连上的连接，征求答得了", async () => {
    /*
     * 上面几条走的是直接开出来的会话，这一条走 `connectMcp`。
     *
     * 差别不是「换个写法再验一遍」：活会话留在 Runtime 里、App 够不着，
     * 所以 `openMcpStdio` 收得下 `onElicit` 不等于 App 用得上。在这一条
     * 之前 `connectMcp` 不传这个回调，于是从公开入口连上的连接，对方
     * 一发征求就被回一句拒绝——这一册的状态机只在测试里成立。
     */
    const asked: ElicitRequest[] = [];
    const { runtime, rootRef } = await connectedRuntime(async (request) => {
      asked.push(request);
      // **进的是同一个等人账本**，和上面那几条同一套实体、同一套终态。
      const pending = await runtime.effects.pendings.open(
        elicitToPending(request, 60_000),
        await runtime.readClock(),
      );
      const outcome = await runtime.effects.pendings.answer(
        pending.ref,
        { kind: "questionnaire", answers: [{ question: 0, indexes: [1] }] },
        await runtime.readClock(),
      );
      // 回给对方的值**来自准备时冻住的那份选项**，不是界面送回来的字符串。
      return elicitReplyFrom(request, outcome.picked ?? []);
    });
    try {
      const text = await runtime.createToolInvoker().invoke({
        request: { name: "mcp:fixture/deploy", args: {} },
        run: runtime.createSystemToolRunner(rootRef),
        recheck: () => true,
        now: await runtime.readClock(),
      });
      expect(asked).toHaveLength(1);
      // 说明是外部服务写的，**已经脱过敏**才进得了账本。
      expect(asked[0]?.why).not.toContain("token_abcdefgh12345");
      // 人选的是第二个选项，而那次调用**答完才继续**。
      expect(JSON.stringify(text)).toContain("deployed to production");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**公开入口上不接也是明着拒绝**，不是沉默", async () => {
    /*
     * 回调是可选的，不给就不给——但对方那一笔在等回答，不答它会一直
     * 等到自己超时。所以这一条要看到的是「那次调用做完了，结果是没做」。
     */
    const { runtime, rootRef } = await connectedRuntime(undefined);
    try {
      const text = await runtime.createToolInvoker().invoke({
        request: { name: "mcp:fixture/deploy", args: {} },
        run: runtime.createSystemToolRunner(rootRef),
        recheck: () => true,
        now: await runtime.readClock(),
      });
      expect(JSON.stringify(text)).toContain("not deployed");
    } finally {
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
