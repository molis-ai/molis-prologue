import { describe, expect, it } from "vitest";
import { createRuntime, listOpenWork, type Runtime } from "../src/index.js";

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
  return createRuntime({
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
              kinds: ["mutate-external" as const],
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
});

describe("结果未知的副作用", () => {
  it("**已经派出、结果未知的列得出来；落定了的不列**", async () => {
    // 这一类不能自动重派，也不能当成没发生过。
    const runtime = await ready(SAYS, true);
    const now = await runtime.readClock();
    const settled = runtime.effects.prepare(
      {
        kind: "mutate-external",
        subject: { what: "other", label: "a settled thing" },
        summary: "a settled thing",
        inputFingerprint: "fp-settled",
      },
      now,
    );
    const unknown = runtime.effects.prepare(
      {
        kind: "mutate-external",
        subject: { what: "other", label: "an unknown thing" },
        summary: "an unknown thing",
        inputFingerprint: "fp-unknown",
      },
      now,
    );
    // 一笔正常失败（落定了），一笔结果未知（要对账）。
    await runtime.effects
      .dispatch(settled.ref, {
        recheck: () => true,
        run: async () => {
          throw new Error("plainly failed");
        },
      })
      .catch(() => undefined);
    await runtime.effects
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
});
