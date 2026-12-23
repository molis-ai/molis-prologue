import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  DEFAULT_MAX_STALLED_TURNS,
  type ModelEvent,
  type ObjectiveCondition,
  type PrologueError,
  type Runtime,
  type Session,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const reads = (path: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"r1","function":{"name":"read","arguments":${JSON.stringify(
      JSON.stringify({ path }),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});
const writes = (path: string, text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"write","arguments":${JSON.stringify(
      JSON.stringify({ path, text }),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

async function ready(
  turns: readonly { frames: readonly string[] }[],
  commands?: Record<string, { exitCode?: number; timedOut?: boolean }>,
) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
      files: { "a.ts": "一\n", "b.ts": "壹\n" },
      ...(commands === undefined ? {} : { commands }),
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      {
        source: "user" as const,
        effect: "allow" as const,
        // 跑命令是 `mutate-external`：不放行的话命令根本不会跑，
        // 「非零退出不算达成」就会因为**压根没有回执**而假绿。
        kinds: ["local_write" as const, "exec" as const, "external_send" as const],
      },
    ],
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, rootRef: grant.ref, session: await runtime.sessions.create() };
}

async function turn(
  runtime: Runtime,
  session: Session,
  rootRef: Parameters<typeof runtime.createMutator>[0]["rootRef"],
): Promise<readonly ModelEvent[]> {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session,
    rootRef,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "干活" }],
    },
    agent: { idempotencyKey: `ob-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  return seen;
}

const CHANGED: ObjectiveCondition = { kind: "changed-files" };

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("会话目标", () => {
  it("**模型自述完成但缺回执时循环不收工**", async () => {
    /*
     * 这是这一册的完成判据。参考引擎里的「keep going until done」多数
     * 只是提示词里的一句话，模型说停就停；这里它是引擎的状态。
     */
    const { runtime, rootRef, session } = await ready([
      says("我做完了"),
      // 第二轮才真的动手。
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("这回真做完了"),
    ]);
    await session.setObjective({ description: "把 a.ts 改掉", conditions: [CHANGED] });

    const seen = await turn(runtime, session, rootRef);
    // 头一轮它说完了，但那时一份写入回执都没有——循环没收，接着跑。
    expect(seen.filter((one) => one.type === "tool-call")).not.toHaveLength(0);
    expect(seen.at(-1)?.type).toBe("completed");
    expect((await session.objective())?.state).toBe("met");
  }, 40_000);

  it("没登记目标就照常收工", async () => {
    // 绝大多数会话没有目标，这时这一整段等于不存在。
    const { runtime, rootRef, session } = await ready([says("做完了")]);
    const seen = await turn(runtime, session, rootRef);
    expect(seen.filter((one) => one.type === "tool-call")).toHaveLength(0);
    expect(seen.at(-1)?.type).toBe("completed");
  }, 30_000);

  it("**卡死到上限就停下来说明卡在哪，不假装完成**", async () => {
    const { runtime, rootRef, session } = await ready([
      says("做完了"),
      says("真的做完了"),
      says("我说了做完了"),
      says("还没完？"),
      says("还没完？"),
    ]);
    await session.setObjective({
      description: "跑通测试",
      conditions: [{ kind: "checks-passed", executable: "npm" }],
      maxStalledTurns: 2,
    });

    const seen = await turn(runtime, session, rootRef);
    const last = seen.at(-1);
    // 发 `completed` 是最坏的收场：人会以为目标达成了。
    expect(last?.type).toBe("failed");
    expect(last?.type === "failed" ? last.error.code : "").toBe("SESSION_OBJECTIVE_STALLED");
    // 说清还差什么。
    expect(last?.type === "failed" ? last.error.safeMessage : "").toContain("npm");
    expect((await session.objective())?.state).toBe("stalled");
  }, 40_000);

  it("**重启后目标还在，卡死计数不清零**", async () => {
    // 不然一次崩溃就等于把它抹平，而那正是「无限烧预算」的入口。
    const root = mkdtempSync(join(tmpdir(), "obj-"));
    try {
      const disk = createNodeHost({ storageRoot: root });
      const scripted = createMemoryHost({ script: { turns: [says("first"), says("second")] } });
      const first = await createRuntime({ app: APP, host: { ...scripted, storage: disk.storage },
        preset: "local-agent", network: { model: true } });
      const session = await first.sessions.create();
      const description = "甲".repeat(500) + "别发布";
      const argv = ["test"];
      const held = await session.setObjective({
        description,
        conditions: [{ kind: "checks-passed", executable: "npm", argv }],
      });
      argv[0] = "run";
      expect(held).toMatchObject({ description, descriptionPreview: { text: "甲".repeat(500), truncated: true } });
      expect(held.maxStalledTurns).toBe(DEFAULT_MAX_STALLED_TURNS);
      const credentialRef = (await first.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test") } })).ref;
      const { run } = await first.startAgentRun({ session, agent: { mode: "plan", idempotencyKey: "twice",
        budget: { maxTurns: 2 } }, start: { protocol: "openai-compatible", model: "local", credentialRef,
          endpoint: "https://api.example.com/chat", messages: [{ role: "user", text: "Check the project" }] } });
      const results: string[] = [];
      await new Promise<void>(resolve => run.subscribe(event => {
        if (event.type === "objective-checked") results.push(event.status);
        if (["failed", "cancelled", "completed"].includes(event.type)) resolve();
      }));
      expect(results).toEqual(["continue", "continue"]);
      await first.shutdown();

      const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
      const reopened = await second.sessions.open(session.ref);
      const back = await reopened!.objective();
      expect(back?.description).toBe(description);
      expect(back?.descriptionPreview).toEqual(held.descriptionPreview);
      expect(back?.conditions).toEqual([{ kind: "checks-passed", executable: "npm", argv: ["test"] }]);
      expect(back?.conditions[0]?.kind === "checks-passed" && Object.isFrozen(back.conditions[0].argv)).toBe(true);
      expect(back?.stalledTurns).toBe(2);
      expect(back?.state).toBe("open");
      await second.shutdown();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("**人随时能关**；关掉之后循环照常收工", async () => {
    const { runtime, rootRef, session } = await ready([says("做完了")]);
    await session.setObjective({ description: "改点什么", conditions: [CHANGED] });
    await session.closeObjective();
    expect((await session.objective())?.state).toBe("closed");

    const seen = await turn(runtime, session, rootRef);
    expect(seen.filter((one) => one.type === "tool-call")).toHaveLength(0);
    expect(seen.at(-1)?.type).toBe("completed");
  }, 30_000);

  it("**跑过不等于过了**：非零退出不算达成", async () => {
    const { runtime, rootRef, session } = await ready([says("做完了"), says("做完了")]);
    await session.setObjective({
      description: "跑通测试",
      conditions: [{ kind: "checks-passed", executable: "npm", argv: ["test"] }],
      maxStalledTurns: 1,
    });
    const seen = await turn(runtime, session, rootRef);
    // 一次命令回执都没有，所以第一轮就判卡死并交给人。
    expect(seen.at(-1)?.type).toBe("failed");
  }, 30_000);

  it("**跑过不等于过了**：命令回执非零就不算达成", async () => {
    const runs = (executable: string, argv: readonly string[]) => ({
      frames: [
        `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"k1","function":{"name":"run-command","arguments":${JSON.stringify(
          JSON.stringify({ executable, argv }),
        )}}}]}}]}\n`,
        "data: [DONE]\n",
      ],
    });
    const { runtime, rootRef, session } = await ready(
      [runs("npm", ["test"]), says("跑过了"), says("真跑过了")],
      { npm: { exitCode: 1 } },
    );
    await session.setObjective({
      description: "跑通测试",
      conditions: [{ kind: "checks-passed", executable: "npm", argv: ["test"] }],
      maxStalledTurns: 1,
    });
    const seen = await turn(runtime, session, rootRef);
    // 命令**真跑了**，回执也真在账上——但退出码是 1，**不算达成**。
    // 这一句是这条用例的地基：没有回执的话，它会因为「什么都没跑」
    // 而假绿，而那正好把要测的东西绕过去了。
    const result = seen.find((one) => one.type === "tool-result");
    expect(result?.type === "tool-result" ? result.text : "").toContain("exit 1");
    expect(seen.at(-1)?.type).toBe("failed");
  }, 40_000);

  it("退出码 0 就**真算达成**", async () => {
    // 没有这一条的话，「非零不算」也可能只是因为这个条件永远算不成。
    const runs = {
      frames: [
        `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"k1","function":{"name":"run-command","arguments":${JSON.stringify(
          JSON.stringify({ executable: "npm", argv: ["test"] }),
        )}}}]}}]}\n`,
        "data: [DONE]\n",
      ],
    };
    const { runtime, rootRef, session } = await ready([runs, says("跑过了")], {
      npm: { exitCode: 0 },
    });
    await session.setObjective({
      description: "跑通测试",
      conditions: [{ kind: "checks-passed", executable: "npm", argv: ["test"] }],
      maxStalledTurns: 1,
    });
    const seen = await turn(runtime, session, rootRef);
    expect(seen.at(-1)?.type).toBe("completed");
    expect((await session.objective())?.state).toBe("met");
  }, 40_000);

  it("**argv 也要对得上**", async () => {
    const runs = {
      frames: [
        `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"k1","function":{"name":"run-command","arguments":${JSON.stringify(
          JSON.stringify({ executable: "npm", argv: ["run", "lint"] }),
        )}}}]}}]}\n`,
        "data: [DONE]\n",
      ],
    };
    const { runtime, rootRef, session } = await ready([runs, says("跑过了"), says("跑过了")], {
      npm: { exitCode: 0 },
    });
    // 条件要的是 `npm test`，它跑的是 `npm run lint`——不顶数。
    await session.setObjective({
      description: "跑通测试",
      conditions: [{ kind: "checks-passed", executable: "npm", argv: ["test"] }],
      maxStalledTurns: 1,
    });
    const seen = await turn(runtime, session, rootRef);
    expect(seen.at(-1)?.type).toBe("failed");
  }, 40_000);

  it("**超时了就不算过**，哪怕退出码是 0", async () => {
    /*
     * `CommandReceipt` 没有把 `exitCode` 和 `timedOut` 绑死，Host 完全
     * 可以两样都报——比如命令自己写完就退了 0，而包着它的那层因为有个
     * 子进程还占着管道而超时。那一笔的退出码不该被当成结论。
     */
    const runs = {
      frames: [
        `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"k1","function":{"name":"run-command","arguments":${JSON.stringify(
          JSON.stringify({ executable: "npm", argv: ["test"] }),
        )}}}]}}]}\n`,
        "data: [DONE]\n",
      ],
    };
    const { runtime, rootRef, session } = await ready([runs, says("跑过了"), says("跑过了")], {
      npm: { exitCode: 0, timedOut: true },
    });
    await session.setObjective({
      description: "跑通测试",
      conditions: [{ kind: "checks-passed", executable: "npm", argv: ["test"] }],
      maxStalledTurns: 1,
    });
    const seen = await turn(runtime, session, rootRef);
    expect(seen.at(-1)?.type).toBe("failed");
  }, 40_000);

  it("**点了名的文件才算**：改了别的不顶数", async () => {
    const { runtime, rootRef, session } = await ready([
      reads("b.ts"),
      writes("b.ts", "贰\n"),
      says("改好了"),
      says("再说一遍"),
    ]);
    await session.setObjective({
      description: "改 a.ts",
      conditions: [{ kind: "changed-files", paths: ["a.ts"] }],
      maxStalledTurns: 1,
    });
    const seen = await turn(runtime, session, rootRef);
    // 它改的是 b.ts，条件要的是 a.ts——不顶数。
    expect(seen.at(-1)?.type).toBe("failed");
    expect((await session.objective())?.state).toBe("stalled");
  }, 40_000);

  it.each([["结果一样", 1, "stalled"], ["结果变了", 0, "open"]] as const)("反复跑同一条命令，%s", async (_what, second, state) => {
    const runs = (id: string) => ({ frames: [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id,
      type: "function", function: { name: "run-command", arguments: JSON.stringify({ executable: "npm", argv: ["test"] }) } }] } }] })}\n`, "data: [DONE]\n"] });
    const codes = [1, second];
    const { runtime, rootRef, session } = await ready([runs("k1"), says("还没过"), runs("k2"), says("还没过"), says("停在这里")], {
      // Read once for each start of the command.
      npm: { get exitCode() { return codes.length > 1 ? codes.shift() : codes[0]; } } as { exitCode: number },
    });
    await session.setObjective({ description: "改好 a.ts", conditions: [{ kind: "changed-files", paths: ["a.ts"] }], maxStalledTurns: 1 });
    await turn(runtime, session, rootRef);
    const after = await session.objective();
    // 第一次跑是进展，第二次跑出同样的结果不是：到上限就停。结果变了的那次要再说一遍才停。
    expect(after?.state).toBe("stalled");
    expect((await session.replay((await session.terminalRuns())[0]!)).filter((event) => event.type === "objective-checked")).toHaveLength(state === "stalled" ? 2 : 3);
  }, 40_000);

  it("**在往前走就不算卡死**，哪怕还没达成", async () => {
    /*
     * 按轮数一律加卡死计数的话，一个正在稳步干活的循环也会被判成卡死
     * ——人看到的是一个进展良好却被掐掉的任务。
     */
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("改了一个"),
      reads("b.ts"),
      writes("b.ts", "贰\n"),
      says("两个都改了"),
    ]);
    await session.setObjective({
      description: "改两个文件",
      conditions: [{ kind: "changed-files", minimum: 2 }],
      // 卡一轮就放弃——所以「有没有在往前走」判错了这次就会失败。
      maxStalledTurns: 1,
    });
    const seen = await turn(runtime, session, rootRef);
    expect(seen.at(-1)?.type).toBe("completed");
    expect((await session.objective())?.state).toBe("met");
  }, 40_000);

  it("**没有关闭条件的目标当场拒绝**", async () => {
    /*
     * 它关不掉，只会一路跑到卡死上限然后以「卡住了」收场——而真正的
     * 毛病是登记的时候就没说清「做成」长什么样。
     */
    const { session } = await ready([says("x")]);
    expect((await failure(() => session.setObjective({ description: "做完", conditions: [] }))).code).toBe(
      "SESSION_OBJECTIVE_INVALID",
    );
    expect(
      (await failure(() => session.setObjective({ description: "  ", conditions: [CHANGED] }))).code,
    ).toBe("SESSION_OBJECTIVE_INVALID");
    expect(
      (
        await failure(() =>
          session.setObjective({ description: "做完", conditions: [CHANGED], maxStalledTurns: 0 }),
        )
      ).code,
    ).toBe("SESSION_OBJECTIVE_INVALID");
    // 一样都没登记进去。
    expect(await session.objective()).toBeUndefined();
  }, 30_000);
});
