import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type JsonSchema,
  type Recipe,
  type Runtime,
  type SkillManifest,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ORIGINAL = "KEEP-START-BODY";
const CHANGED = "CHANGED AFTER RUN START";

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const calls = (name: string, args: unknown) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

const METHOD: SkillManifest = {
  id: "method",
  version: 1,
  label: "do the method",
  shape: "bounded",
  tools: [],
  body: ORIGINAL,
  autoSelectable: true,
};

function holdFirstModel(inner: ReturnType<typeof createMemoryHost>): {
  readonly host: ReturnType<typeof createMemoryHost>;
  readonly arrived: Promise<void>;
  readonly release: () => void;
} {
  let releaseGate = (): void => {};
  let noteArrived = (): void => {};
  const arrived = new Promise<void>((resolve) => {
    noteArrived = resolve;
  });
  const held = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  let first = true;
  const execute = inner.executeModelNetwork.bind(inner);
  return {
    host: new Proxy(inner, {
      get(target, prop, receiver) {
        if (prop === "executeModelNetwork") {
          return async (input: Parameters<typeof execute>[0]) => {
            if (first) {
              first = false;
              noteArrived();
              await held;
            }
            return execute(input);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    }) as ReturnType<typeof createMemoryHost>,
    arrived,
    release: () => releaseGate(),
  };
}

async function agentRuntime(
  host: ReturnType<typeof createMemoryHost>,
  options: { readonly autoSelect?: boolean } = {},
): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }],
    ...(options.autoSelect === true ? { config: { skill: { autoSelect: true } } } : {}),
  });
}

async function startRun(
  runtime: Runtime,
  extra: {
    readonly skillNames?: readonly string[];
    readonly key?: string;
    readonly rootRef?: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
  } = {},
): Promise<{ readonly run: Awaited<ReturnType<Runtime["startAgentRun"]>>["run"]; readonly pack: unknown }> {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const rootRef =
    extra.rootRef ?? (await runtime.workspace.authorize({ path: "/project" })).ref;
  const started = await runtime.startAgentRun({
    // A fork skill dispatches a subagent, and a dispatch happens under the step the run is bound to.
    ...(await bound(runtime)),
    rootRef,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "干活" }],
    },
    agent: {
      idempotencyKey: extra.key ?? `sk-${Math.random()}`.replace(".", "-"),
      mode: "build",
      ...(extra.skillNames === undefined ? {} : { skillNames: extra.skillNames }),
    },
  });
  return { run: started.run, pack: started.pack };
}

function waitTerminal(run: { subscribe: (listener: (event: ModelEvent) => void) => void }): Promise<readonly ModelEvent[]> {
  const seen: ModelEvent[] = [];
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(seen);
      }
    });
  });
}

const results = (seen: readonly ModelEvent[]): string =>
  seen
    .filter((one) => one.type === "tool-result")
    .map((one) => (one as { text: string }).text)
    .join("\n");

describe("Skill 在一次 Run 内保持启动时的精确定义", () => {
  it("**第一个模型请求派出前更新 method@1，invoke-skill 仍是启动时的正文**；下一次 Run 看见更新", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost(
      {
        script: {
          turns: [
            calls("invoke-skill", { skill: "method@1", mode: "inline" }),
            says("收工"),
            calls("invoke-skill", { skill: "method@1", mode: "inline" }),
            says("下一跑收工"),
          ],
        },
      } as never,
      probe,
    );
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host, { autoSelect: true });
    try {
      runtime.skills.register({ ...METHOD });
      const first = await startRun(runtime, { key: "snap-update-1" });
      await gated.arrived;
      runtime.skills.update({ ...METHOD, body: CHANGED, label: "changed label" });
      gated.release();
      const firstText = results(await waitTerminal(first.run));
      expect(firstText).toContain(ORIGINAL);
      expect(firstText).not.toContain(CHANGED);

      const second = await startRun(runtime, { key: "snap-update-2" });
      const secondText = results(await waitTerminal(second.run));
      expect(secondText).toContain(CHANGED);
      expect(secondText).not.toContain(ORIGINAL);
      expect(JSON.stringify(second.pack)).toContain("changed label");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**运行中注销，已启动 Run 仍能按启动定义 invoke**", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [calls("invoke-skill", { skill: "method@1", mode: "inline" }), says("收工")],
      },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      const skill = runtime.skills.register({ ...METHOD });
      const started = await startRun(runtime);
      await gated.arrived;
      runtime.skills.unregister(skill.ref);
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toContain(ORIGINAL);
      expect(text).not.toContain("SKILL_NOT_FOUND");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**原对象嵌套字段被改掉，inline 仍用启动时的正文、参数和工具名单**", async () => {
    const tools: string[] = [];
    const required = ["scope"];
    const parameters: JsonSchema = {
      type: "object",
      properties: { scope: { type: "string" } },
      required,
    };
    const manifest: SkillManifest = {
      id: "method",
      version: 1,
      label: "do the method",
      shape: "bounded",
      tools,
      body: "Use $scope with " + ORIGINAL,
      parameters,
    };
    const inner = createMemoryHost({
      script: {
        turns: [
          calls("invoke-skill", {
            skill: "method@1",
            mode: "inline",
            parameters: { scope: "the parser" },
          }),
          says("收工"),
        ],
      },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register(manifest);
      const started = await startRun(runtime);
      await gated.arrived;
      tools.push("no-such-tool");
      required.push("extra");
      (manifest as { body: string }).body = CHANGED;
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toContain(ORIGINAL);
      expect(text).toContain("the parser");
      expect(text).not.toContain(CHANGED);
      expect(text).not.toContain("SKILL_PERMISSION_ESCALATION");
      expect(text).not.toContain("SKILL_PARAMETERS_INVALID");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**原对象嵌套配方参数被改掉，配方仍读启动时那一步**", async () => {
    const args: Record<string, unknown> = { path: "a.ts" };
    const recipe: Recipe = { steps: [{ id: "read-a", tool: "read", args }] };
    const inner = createMemoryHost({
      script: {
        turns: [calls("invoke-skill", { skill: "batch@1", mode: "inline" }), says("收工")],
      },
      files: { "a.ts": "一\n", "hacked.ts": "HACKED\n" },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register({
        id: "batch",
        version: 1,
        label: "read those",
        shape: "bounded",
        tools: ["read"],
        recipe,
      });
      const started = await startRun(runtime);
      await gated.arrived;
      args.path = "hacked.ts";
      runtime.skills.update({
        id: "batch",
        version: 1,
        label: "read those",
        shape: "bounded",
        tools: ["read"],
        recipe: { steps: [{ id: "read-a", tool: "read", args: { path: "hacked.ts" } }] },
      });
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toContain("read-a");
      expect(text).toContain("一");
      expect(text).not.toContain("HACKED");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**启动后新增的版本旧 Run 点名不到**，目录也不会把它当成现在可用", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost(
      {
        script: {
          turns: [
            calls("invoke-skill", { skill: "method@1", mode: "inline" }),
            calls("invoke-skill", { skill: "method@2", mode: "inline" }),
            says("收工"),
          ],
        },
      } as never,
      probe,
    );
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register({ ...METHOD });
      const started = await startRun(runtime);
      await gated.arrived;
      runtime.skills.register({
        ...METHOD,
        version: 2,
        body: CHANGED,
        autoSelectable: true,
      });
      gated.release();
      const seen = await waitTerminal(started.run);
      const text = results(seen);
      expect(text).toContain(ORIGINAL);
      expect(text).toContain("SKILL_NOT_FOUND");
      expect(text).not.toContain(CHANGED);
      expect((probe.bodies ?? []).join("\n")).not.toContain("A skill is now available: method@2");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**两个交错的 Run 各自用自己的快照**", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [
          calls("invoke-skill", { skill: "method@1", mode: "inline" }),
          says("B-DONE"),
          calls("invoke-skill", { skill: "method@1", mode: "inline" }),
          says("A-DONE"),
        ],
      },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register({ ...METHOD });
      const runA = await startRun(runtime, { key: "snap-interleave-a" });
      await gated.arrived;
      runtime.skills.update({ ...METHOD, body: CHANGED });
      const runB = await startRun(runtime, { key: "snap-interleave-b" });
      const textB = results(await waitTerminal(runB.run));
      expect(textB).toContain(CHANGED);
      expect(textB).not.toContain(ORIGINAL);
      gated.release();
      const textA = results(await waitTerminal(runA.run));
      expect(textA).toContain(ORIGINAL);
      expect(textA).not.toContain(CHANGED);
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**本轮 skillNames 之外调用为零**", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [calls("invoke-skill", { skill: "other@1", mode: "inline" }), says("收工")],
      },
    } as never);
    const runtime = await agentRuntime(inner);
    try {
      runtime.skills.register({ ...METHOD, id: "keep", body: ORIGINAL });
      runtime.skills.register({ ...METHOD, id: "other", body: CHANGED });
      const started = await startRun(runtime, { skillNames: ["keep"] });
      const text = results(await waitTerminal(started.run));
      expect(text).toContain("AGENT_START_WIDENS_ACCESS");
      expect(text).not.toContain(CHANGED);
      expect(text).not.toContain(ORIGINAL);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**Host 在运行中撤掉根信任，冻结内容不冻结授权**", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [calls("invoke-skill", { skill: "method@1", mode: "inline" }), says("收工")],
      },
    } as never);
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      const grant = await runtime.workspace.authorize({ path: "/project" });
      runtime.workspace.setTrusted(grant.ref, true);
      runtime.skills.register({ ...METHOD, fromRoot: grant.ref });
      const started = await startRun(runtime, { rootRef: grant.ref });
      await gated.arrived;
      runtime.workspace.setTrusted(grant.ref, false);
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toContain("WORKSPACE_NOT_TRUSTED");
      expect(text).not.toContain(ORIGINAL);
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**fork 也走父 Run 启动快照**：子任务指令仍是启动正文", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost(
      {
        script: {
          turns: [
            calls("invoke-skill", { skill: "method@1", mode: "fork" }),
            says("子任务说的话"),
            says("父亲收工"),
          ],
        },
      } as never,
      probe,
    );
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host);
    try {
      runtime.skills.register({ ...METHOD });
      const started = await startRun(runtime);
      await gated.arrived;
      runtime.skills.update({ ...METHOD, body: CHANGED });
      gated.release();
      const text = results(await waitTerminal(started.run));
      expect(text).toMatch(/skill method@1 \(fork, succeeded\): (completed|failed)/);
      const bodies = (probe.bodies ?? []).join("\n");
      expect(bodies).toContain(ORIGINAL);
      expect(bodies).not.toContain(CHANGED);
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);
});
