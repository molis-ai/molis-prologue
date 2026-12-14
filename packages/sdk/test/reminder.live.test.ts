import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type ModelEvent, type PrologueHost } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const READS = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};
/**
 * 把**每一次**送上线的请求体记下来。
 *
 * 内存 Host 自带的探针只留最后一次，而这一册要看的正是「第二轮的包里
 * 有没有」——只留最后一次就答不了。
 */
function watched(host: ReturnType<typeof createMemoryHost>, into: string[]) {
  return {
    ...host,
    prepareModelNetwork: (input: Parameters<typeof host.prepareModelNetwork>[0]) => {
      into.push(new TextDecoder().decode(input.body));
      return host.prepareModelNetwork(input);
    },
  };
}

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

/**
 * 跑两轮：第一轮读一个文件，第二轮说完收工。
 *
 * **第二轮的请求包里能不能看见提醒**，就是这一册要证的事。
 */
async function twoTurns(register: (runtime: Awaited<ReturnType<typeof createRuntime>>) => void) {
  const sent: string[] = [];
  const runtime = await createRuntime({
    app: APP,
    host: watched(
      createMemoryHost({
        script: { turns: [READS, says("收工")] },
        files: { "a.ts": "一\n" },
      } as never),
      sent,
    ),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }],
  });
  register(runtime);
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "读一下" }],
    },
    agent: { idempotencyKey: `rm-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      seen.push(event);
      if (["completed", "failed", "cancelled"].includes(event.type)) {
        resolve();
      }
    });
  });
  await runtime.shutdown();
  return { sent, seen };
}

describe("提醒确定性地出现在下一轮", () => {
  it("**新启用的 Skill,模型下一轮就看得见**", async () => {
    const { sent } = await twoTurns((runtime) => {
      runtime.skills.register({
        id: "commit",
        label: "write a commit message",
        tools: [],
        body: "x",
      });
    });
    // 第二轮的请求包里带着它——**不靠模型记得问**。
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain("system-reminder");
    expect(sent[1]).toContain("commit");
  }, 40_000);

  it("**没有可提醒的事就一句都不附**", async () => {
    const { sent } = await twoTurns(() => {});
    expect(sent[1]).not.toContain("system-reminder");
  }, 40_000);

  it("**提醒不进事件账正文**", async () => {
    /*
     * 账上记的是它引用的那些真实事件，重启之后由那些事件重新算得出
     * 来。把提醒写进账里的话，同一件事会在账上出现两次。
     */
    const { sent, seen } = await twoTurns((runtime) => {
      runtime.skills.register({
        id: "commit",
        label: "x",
        tools: [],
        body: "x",
      });
    });
    expect(sent[1]).toContain("system-reminder");
    const results = seen.filter((one) => one.type === "tool-result");
    expect(results.length).toBeGreaterThan(0);
    for (const one of results) {
      expect((one as { text: string }).text).not.toContain("system-reminder");
    }
  }, 40_000);

  it.each([
    { count: 19, expected: [8, 16, 19] },
    { count: 7, limit: 3, expected: [3, 6, 7] },
    { count: 64, limit: Infinity, expected: [64, 64, 64] },
    { count: 7, limit: 0, expected: [0, 0, 0] },
  ])("提醒只消费实际附上的部分 $count / $limit", async ({ count, limit, expected }) => {
    const sent: string[] = [];
    const runtime = await createRuntime({
      app: APP, preset: "local-agent",
      host: watched(createMemoryHost({ script: { turns: [READS, READS, READS, says("done")] }, files: { "a.ts": "x" } }), sent),
      network: { model: true }, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      ...(limit !== undefined && { config: { context: { reminders: { maxCount: limit, maxTotalChars: Infinity } } } }),
    });
    try {
      const ids = Array.from({ length: count }, (_, i) => "translate-" + i);
      for (const id of ids) runtime.skills.register({ id, label: "Translate", tools: [], body: "A" });
      const { ref: rootRef } = await runtime.workspace.authorize({ path: "/project" });
      const { ref: credentialRef } = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const { run } = await runtime.startAgentRun({ session: await runtime.sessions.create(), rootRef,
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
          model: "m", credentialRef, messages: [{ role: "user", text: "read" }] },
        agent: { idempotencyKey: "remind", mode: "build" } });
      await new Promise<void>(resolve => run.subscribe(event => {
        if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
      }));
      const skills = sent.slice(1).map(body => Array.from(body.matchAll(/A skill is now available: (translate-\d+)\./g), match => match[1]));
      expect(skills.map(items => items.length)).toEqual(expected);
      expect(skills.at(-1)?.sort()).toEqual(limit === 0 ? [] : ids.sort());
    } finally { await runtime.shutdown(); }
  });

  it("**报过的不再报**", async () => {
    /*
     * 报全量的话，同一条会跟着每一次工具调用重复出现，几轮之后模型
     * 看到的大半是它已经知道的事。
     */
    const sent: string[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: watched(
        createMemoryHost({
          // 读三次再收工：提醒只该在第一次之后出现一遍。
          script: { turns: [READS, READS, READS, says("收工")] },
          files: { "a.ts": "一\n" },
        } as never),
        sent,
      ),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
      ],
    });
    try {
      runtime.skills.register({
        id: "commit",
        label: "x",
        tools: [],
        body: "x",
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const { run: started } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "读三遍" }],
        },
        agent: { idempotencyKey: "rm-once", mode: "build" },
      });
      await new Promise<void>((resolve) => {
        started.subscribe((event) => {
          if (["completed", "failed", "cancelled"].includes(event.type)) {
            resolve();
          }
        });
      });
      /*
       * 数的是**最后一个请求包里出现了几次**，不是「有几个包提到它」。
       *
       * 前缀本来就会把说过的话带着往下走，所以「第二、三、四个包里都
       * 有它」是对的。要看的是它**只被附上过一次**——三次工具调用各
       * 附一遍的话，同一句话会在同一个包里出现三次。
       */
      const last = sent[sent.length - 1] ?? "";
      expect(last.split("A skill is now available: commit.").length - 1).toBe(1);
      // 提醒块本身也只有一段。
      expect(last.split("system-reminder").length - 1).toBe(2);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});

describe("写完文件之后，检查器报的那几条", () => {
  const RUNS = (cmd: string, flag = "--check") => ({
    frames: [
      `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"run-command","arguments":${JSON.stringify(
        JSON.stringify({ executable: cmd, argv: [flag] }),
      )}}}]}}]}\n`,
      "data: [DONE]\n",
    ],
  });

  async function checked(
    exitCode: number,
    options: { readonly turns?: number; readonly timedOut?: boolean } = {},
  ): Promise<string[]> {
    const sent: string[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: watched(
        createMemoryHost({
          script: {
            turns: [
              /*
               * 每一轮跑的是**不同的一条**。
               *
               * 三次同样的命令会被幂等折成一笔（同一个指纹，回执直接
               * 复用），于是「同一条会不会重复报」根本没机会发生。
               */
              ...Array.from({ length: options.turns ?? 1 }, (_, at) =>
                RUNS("tsc", `--check-${at}`),
              ),
              says("收工"),
            ],
          },
          files: { "a.ts": "一\n" },
          commands: {
            tsc: {
              exitCode,
              stdout: "a.ts(3,1): error TS2304",
              stderr: "",
              ...(options.timedOut === true ? { timedOut: true } : {}),
            },
          },
        } as never),
        sent,
      ),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        {
          source: "user" as const,
          effect: "allow" as const,
          kinds: ["local_write" as const, "exec" as const, "external_send" as const],
        },
      ],
    });
    try {
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const { run: started } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "跑一下检查" }],
        },
        agent: { idempotencyKey: `dg-${Math.random()}`.replace(".", "-"), mode: "build" },
      });
      await new Promise<void>((resolve) => {
        started.subscribe((event) => {
          if (["completed", "failed", "cancelled"].includes(event.type)) {
            resolve();
          }
        });
      });
      return sent;
    } finally {
      await runtime.shutdown();
    }
  }

  it("**检查跑挂了,下一轮确定看得见**", async () => {
    /*
     * 不等模型想起来去看。参考做法是在系统提示里写一句「记得检查
     * 诊断」——那句话在第二十轮上早就被挤没了，而且它是一句请求，
     * 不是一条保证。
     */
    const sent = await checked(2);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain("system-reminder");
    expect(sent[1]).toContain("[diagnostic]");
    expect(sent[1]).toContain(String.raw`\"status\":\"exit 2\"`);
  }, 40_000);

  it("**同一条不跟着每次调用重复**", async () => {
    /*
     * 报全量的话，同一条诊断会跟着每一次工具调用重复出现，几轮之后
     * 模型看到的大半是它已经知道的事。
     */
    const sent = await checked(2, { turns: 3 });
    const last = sent[sent.length - 1] ?? "";
    /*
     * 三条检查、三条诊断，一条对一次。**每次只报那一次的新回执**，
     * 不是把前面报过的又搬一遍（那样会是 1+2+3=6 条）。
     */
    expect(last.split("[diagnostic]").length - 1).toBe(3);
  }, 40_000);

  it("**超时的也算一条诊断**", async () => {
    // 「跑了但没跑完」和「跑完了但失败」对模型是同一件事：那条检查
    // 没有可用的结果，而它多半以为有。
    const sent = await checked(0, { timedOut: true });
    expect(sent[sent.length - 1]).toContain(String.raw`\"status\":\"exit timed-out\"`);
  }, 40_000);

  it("**通过的那次不打扰**", async () => {
    // 通过是好消息，但它不需要模型做什么。
    const sent = await checked(0);
    expect(sent[1]).not.toContain("[diagnostic]");
  }, 40_000);
});

describe("真进程被一个信号结束了（真实 Node Host）", () => {
  it("提醒和工具结果都保留 Host 实际交回的退出状态", async () => {
    const project = mkdtempSync(join(tmpdir(), "rm-signal-"));
    const store = mkdtempSync(join(tmpdir(), "rm-signal-store-"));
    const node = createNodeHost({ storageRoot: store });
    const turns = [
      [
        `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"run-command","arguments":${JSON.stringify(
          JSON.stringify({ executable: "sh", argv: ["-c", "kill -KILL $$"] }),
        )}}}]}}]}\n`,
        "data: [DONE]\n",
      ],
      says("收工").frames,
    ];
    const sent: string[] = [];
    let turn = 0;
    const host: PrologueHost = {
      ...node,
      async prepareModelNetwork(input) {
        sent.push(new TextDecoder().decode(input.body));
        return { id: `scripted-${sent.length}` };
      },
      async executeModelNetwork(exec) {
        for (const frame of turns[turn] ?? []) exec.onFrame(frame);
        turn += 1;
        return "completed";
      },
      async cancelModelNetwork() {
        return;
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const seen: ModelEvent[] = [];
      const { run: started } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "跑一下检查" }],
        },
        agent: { idempotencyKey: `rm-signal-${Math.random()}`.replace(".", "-"), mode: "build" },
      });
      await new Promise<void>((resolve) => {
        started.subscribe((event) => {
          seen.push(event);
          if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
        });
      });
      const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
      const numeric = process.platform === "linux" && runtime.capabilities.sandbox === "present";
      expect(result.text).toBe(numeric ? "exit 137" : "exit none (a signal ended it)");
      expect(sent).toHaveLength(2);
      expect(sent[1]).toContain("[diagnostic]");
      expect(sent[1]).toContain(numeric
        ? String.raw`\"status\":\"exit 137\",\"exitCode\":137`
        : String.raw`\"status\":\"exit none (a signal ended it)\",\"exitCode\":null`);
      expect(sent[1]).not.toContain("exited");
      expect(sent[1]).not.toContain("unknown");
    } finally {
      await runtime.shutdown();
      for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
    }
  }, 40_000);
});
