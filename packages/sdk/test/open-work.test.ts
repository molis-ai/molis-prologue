import { hostRows, openForInspection, effectOwner } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { listOpenWork, type Runtime } from "../src/index.js";

/**
 * 「派出去了但不知道结果」那种失败。
 *
 * 副作用链按 `code` 认这一档——**不是按消息文本猜**。
 */
function createUnknownOutcome(): unknown {
  const error = new Error("sent, outcome unknown") as Error & { code: string };
  error.code = "EFFECT_RECONCILE_REQUIRED";
  return error;
}
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const HANGS = { frames: [], hang: true };
const SAYS = {
  frames: ['data: {"choices":[{"index":0,"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"],
};

async function ready(script: unknown, allowEffects = false): Promise<Runtime> {
  return openForInspection({
    app: APP,
    host: createMemoryHost({ script: script as never, files: {} }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    // 副作用那一档默认是拒的；要验「派出之后结果未知」就得先让它派出去。
    ...(allowEffects
      ? {
          rules: [
            {
              source: "user" as const,
              effect: "allow" as const,
              kinds: ["exec" as const, "external_send" as const],
            },
          ],
        }
      : {}),
  });
}

async function start(runtime: Runtime) {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: `ow-${Math.random()}`.replace(".", "-"), mode: "plan" },
  });
}

describe("打开中的操作", () => {
  it("没结束的 Run **列得出来，带出处**", async () => {
    // 人拿着一个 id 无从下手——出处要说得出是哪条会话。
    const runtime = await ready(HANGS);
    const { run } = await start(runtime);
    const held = await runtime.listOpenWork();
    const one = held.items.find((item) => item.kind === "run");
    expect(one?.id).toBe(run.ref.id);
    expect(one?.origin.session).toBeDefined();
    expect(one?.origin.startedAtMs).toBeGreaterThan(0);
    await run.cancel();
  }, 20_000);

  it("走到终态之后就不在名单里了", async () => {
    const runtime = await ready(SAYS);
    const { run } = await start(runtime);
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    expect((await runtime.listOpenWork()).items.filter((one) => one.kind === "run")).toEqual([]);
  }, 20_000);

  it("什么都没开着时是**空名单，不是查不到**", async () => {
    const runtime = await ready(SAYS);
    const held = await runtime.listOpenWork();
    expect(held.items).toEqual([]);
    // 三类都查成了。
    expect(held.unavailable).toEqual([]);
  });

  it("**只分类，不自动接着派**", async () => {
    // 列一遍不该让那条挂着的 Run 动起来。
    const runtime = await ready(HANGS);
    const { run } = await start(runtime);
    const before = await runtime.listOpenWork();
    const after = await runtime.listOpenWork();
    expect(after.items.map((one) => one.id)).toEqual(before.items.map((one) => one.id));
    await run.cancel();
  }, 20_000);

  it("模型 Run 也走同一份未结束名单", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({ script: HANGS as never }),
      network: { model: true },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }],
    });
    const held = await runtime.listOpenWork();
    const one = held.items.find((item) => item.kind === "run");
    expect(one?.id).toBe(run.ref.id);
    expect(one?.origin.session).toBe(session.ref.id);
    expect(one?.origin.startedAtMs).toBeGreaterThan(0);
    await run.cancel();
  }, 20_000);
});

describe("结果未知的副作用", () => {
  it("**已经派出、结果未知的列得出来；落定了的不列**", async () => {
    // 这一类不能自动重派，也不能当成没发生过。
    const runtime = await ready(SAYS, true);
    const now = await runtime.readClock();
    const settled = await effectOwner(runtime).prepare(
      {
        kind: "external_send",
        subject: { what: "other", label: "a settled thing" },
        summary: "a settled thing",
        inputFingerprint: "fp-settled",
      },
      now,
    );
    const unknown = await effectOwner(runtime).prepare(
      {
        kind: "external_send",
        subject: { what: "other", label: "an unknown thing" },
        summary: "an unknown thing",
        inputFingerprint: "fp-unknown",
      },
      now,
    );
    // 一笔正常失败（落定了），一笔结果未知（要对账）。
    await effectOwner(runtime)
      .dispatch(settled.ref, {
        recheck: () => true,
        run: async () => {
          throw new Error("plainly failed");
        },
      })
      .catch(() => undefined);
    await effectOwner(runtime)
      .dispatch(unknown.ref, {
        recheck: () => true,
        run: async () => {
          throw createUnknownOutcome();
        },
      })
      .catch(() => undefined);

    const held = await runtime.listOpenWork();
    const effects = held.items.filter((one) => one.kind === "effect");
    // 只有结果未知那一笔。落定的那笔**不该出现**——它已经有结论了。
    expect(effects).toHaveLength(1);
    expect(effects[0]?.origin.fingerprint).toBe("fp-unknown");
    expect(effects[0]?.why).toContain("an unknown thing");
  }, 20_000);
});

describe("查不到和没有打开的分得开", () => {
  it("一类查不成**不影响另外两类**", async () => {
    // 一次落盘损坏不该让整个恢复入口失灵，而那正是最需要它的时候。
    const held = await listOpenWork({
      async runs() {
        throw new Error("the run index is corrupt");
      },
      async pendings() {
        return [
          {
            kind: "pending" as const,
            id: "p1",
            origin: { session: undefined, fingerprint: undefined, startedAtMs: undefined },
            why: "waiting for a person",
          },
        ];
      },
      async effects() {
        return [];
      },
    });
    // 好的那两类照常列出来。
    expect(held.items.map((one) => one.id)).toEqual(["p1"]);
    // 坏的那一类**列在 `unavailable` 里，不当成空的**——混成一个空
    // 列表，人会以为一切干净。
    expect(held.unavailable).toEqual([
      { kind: "run", why: "the run index is corrupt" },
    ]);
  });

  it("三类都查不成时，名单是空的但 `unavailable` 有三条", async () => {
    const boom = async () => {
      throw new Error("nope");
    };
    const held = await listOpenWork({ runs: boom, pendings: boom, effects: boom });
    expect(held.items).toEqual([]);
    expect(held.unavailable.map((one) => one.kind)).toEqual(["run", "pending", "effect"]);
  });

  it("真实 Run 源读失败报 unavailable，不当成空名单", async () => {
    const host = createMemoryHost({ script: SAYS as never, files: {} });
    const original = host.storage.list.bind(host.storage);
    host.storage.list = async (input) => {
      if (String(input.kind).endsWith("~runs") || input.kind === "runs") {
        throw new Error("the run index is corrupt");
      }
      return original(input);
    };
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    const held = await runtime.listOpenWork();
    expect(held.items.filter((item) => item.kind === "run")).toEqual([]);
    expect(held.unavailable).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "run" })]));
  });

  it("身份元数据损坏的那一条 Run 单独列出、不当成空名单，也不让整次读失败（S-02）", async () => {
    const runtime = await ready(HANGS);
    const { run } = await start(runtime);
    const records = (await hostRows(runtime).list({ kind: "runs" })).records.filter((one) => !one.tombstoned);
    const record = records[0];
    if (record === undefined) {
      throw new Error("The started persistent Run did not write a record.");
    }
    await hostRows(runtime).commit({
      kind: "runs",
      id: record.id,
      expectedVersion: record.version,
      metadata: {},
    });
    const report = await runtime.listOpenWork();
    // 读不出的那一条正是这一进程里还在跑的一跑：照常按它列一次，不重复。
    expect(report.unavailable).toEqual([]);
    expect(report.items.filter((item) => item.kind === "run").map((item) => item.id)).toEqual([run.ref.id]);
    expect(report.items.filter((item) => item.kind === "pending" || item.kind === "effect")).toEqual([]);
    await run.cancel();
  }, 20_000);

  it("缺 state 的那一条记录读不出有没有结束：单独列出（带读得出的会话），不让整次读失败（S-02）", async () => {
    const runtime = await ready(SAYS);
    const { run } = await start(runtime);
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    const records = (await hostRows(runtime).list({ kind: "runs" })).records.filter((one) => !one.tombstoned);
    const record = records.find((one) => (one.metadata as { runId?: string }).runId === run.ref.id);
    if (record === undefined) {
      throw new Error("The completed Run did not leave a record.");
    }
    const sessionId = (record.metadata as { sessionId?: string }).sessionId;
    if (typeof sessionId !== "string") {
      throw new Error("The completed Run record lost its session identity.");
    }
    await hostRows(runtime).commit({
      kind: "runs",
      id: record.id,
      expectedVersion: record.version,
      metadata: { sessionId, runId: run.ref.id },
    });
    const report = await runtime.listOpenWork();
    expect(report.unavailable).toEqual([]);
    expect(report.items.filter((item) => item.kind === "run")).toEqual([
      expect.objectContaining({ id: run.ref.id, origin: expect.objectContaining({ session: sessionId }) }),
    ]);
  }, 20_000);
});
