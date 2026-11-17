import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ExactRef,
  type ModelEvent,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const dispatch = (args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
      args.idempotencyKey,
    )}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const awaitAll = (timeoutMs = 0) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"await-${timeoutMs}","name":"await-subagents","input":${JSON.stringify(
      { mode: "all", timeoutMs },
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const awaitRefs = (refs: readonly string[]) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"await-refs","name":"await-subagents","input":${JSON.stringify(
      { mode: "all", timeoutMs: 0, refs },
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const steer = (ref: string) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"steer-${ref}","name":"steer-subagent","input":${JSON.stringify(
      { ref, text: "foreign-steer", when: "next" },
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const says = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
      text,
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

type ScriptTurn = {
  readonly frames: readonly string[];
  readonly hang?: boolean;
};

function userTaskTexts(body: string): readonly string[] {
  try {
    const parsed = JSON.parse(body) as { readonly messages?: unknown };
    if (!Array.isArray(parsed.messages)) {
      return [];
    }
    const texts: string[] = [];
    for (const message of parsed.messages) {
      if (typeof message !== "object" || message === null) {
        continue;
      }
      if ((message as { role?: unknown }).role !== "user") {
        continue;
      }
      const content = (message as { content?: unknown }).content;
      if (typeof content === "string") {
        texts.push(content);
        continue;
      }
      if (!Array.isArray(content)) {
        continue;
      }
      for (const block of content) {
        if (typeof block === "string") {
          texts.push(block);
          continue;
        }
        if (typeof block !== "object" || block === null) {
          continue;
        }
        if ((block as { type?: unknown }).type !== "text") {
          continue;
        }
        const text = (block as { text?: unknown }).text;
        if (typeof text === "string") {
          texts.push(text);
        }
      }
    }
    // Peer reports now arrive through the same Session context channel; they do not identify the requester.
    return texts.filter(text => !text.startsWith("[peer note, not the person's words]"));
  } catch {
    return [];
  }
}

function ownerOf(body: string, owners: readonly string[]): string {
  const blob = `${userTaskTexts(body).join("\n")}\n${body}`;
  const ranked = [...owners].sort((left, right) => right.length - left.length);
  const childOwners = ranked.filter(
    (owner) => owner !== "parent" && !owner.startsWith("project-") && owner !== "go",
  );
  const parentTurn = body.includes('"tool_use"') || body.includes("tool_calls");
  if (!parentTurn) {
    for (const owner of childOwners) {
      if (userTaskTexts(body).some((text) => text.includes(owner))) {
        return owner;
      }
    }
  }
  for (const owner of ranked) {
    if (userTaskTexts(body).some((text) => text.includes(owner))) {
      return owner;
    }
  }
  if (owners.includes("parent")) {
    return "parent";
  }
  const namedParent = owners.find((owner) => owner.startsWith("project-"));
  if (namedParent !== undefined && blob.includes(namedParent)) {
    return namedParent;
  }
  return namedParent ?? "parent";
}

function routedHost(input: {
  readonly scripts: Readonly<Record<string, readonly ScriptTurn[]>>;
  readonly files?: Record<string, string>;
  readonly probe?: MemoryHostPrepareProbe;
}): {
  readonly host: ReturnType<typeof createMemoryHost>;
  readonly prepares: Map<string, number>;
  readonly enqueue: (owner: string, turns: readonly ScriptTurn[]) => void;
  readonly release: (handleId?: string) => void;
} {
  const probe = input.probe ?? {};
  const inner = createMemoryHost(
    {
      network: { model: true },
      script: { turns: [{ frames: ['data: {"type":"message_stop"}\n'] }] },
      files: input.files ?? { "src/a.ts": "original\n" },
    },
    probe,
  );
  const queues = new Map<string, ScriptTurn[]>(
    Object.entries(input.scripts).map(([owner, turns]) => [owner, [...turns]]),
  );
  const prepares = new Map<string, number>();
  const handleOwner = new Map<string, string>();
  const handleBody = new Map<string, string>();
  const hanging = new Map<string, () => void>();

  const host = {
    ...inner,
    prepareModelNetwork: async (request: Parameters<typeof inner.prepareModelNetwork>[0]) => {
      const body = new TextDecoder().decode(request.body);
      const owner = ownerOf(body, [...queues.keys()]);
      prepares.set(owner, (prepares.get(owner) ?? 0) + 1);
      const prepared = await inner.prepareModelNetwork(request);
      handleOwner.set(prepared.id, owner);
      handleBody.set(prepared.id, body);
      return prepared;
    },
    executeModelNetwork: async (request: Parameters<typeof inner.executeModelNetwork>[0]) => {
      const owner = handleOwner.get(request.handle.id) ?? "parent";
      const body = handleBody.get(request.handle.id) ?? "";
      const queue = queues.get(owner);
      const turn = queue?.shift();
      const childHang =
        turn?.hang === true ||
        ((body.includes("PRIVATE-A1") ||
          body.includes("PRIVATE-A2") ||
          body.includes("PRIVATE-B1") ||
          body.includes("keep-running")) &&
          !body.includes("tool_use") &&
          !body.includes("tool_calls"));
      if (childHang) {
        await new Promise<void>((resolve) => {
          hanging.set(request.handle.id, resolve);
        });
        await inner.cancelModelNetwork(request.handle);
        return "cancelled";
      }
      const frames = turn?.frames ?? [
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":""}}\n',
        'data: {"type":"message_stop"}\n',
      ];
      for (const frame of frames) {
        request.onFrame(frame);
      }
      return "completed";
    },
    cancelModelNetwork: async (handle: Parameters<typeof inner.cancelModelNetwork>[0]) => {
      hanging.get(handle.id)?.();
      hanging.delete(handle.id);
      return inner.cancelModelNetwork(handle);
    },
  };

  return {
    host,
    prepares,
    enqueue: (owner, turns) => {
      const held = queues.get(owner) ?? [];
      held.push(...turns);
      queues.set(owner, held);
    },
    release: (handleId) => {
      if (handleId !== undefined) {
        hanging.get(handleId)?.();
        hanging.delete(handleId);
        return;
      }
      for (const [id, resolve] of hanging) {
        resolve();
        hanging.delete(id);
      }
    },
  };
}

async function terminalOf(run: { subscribe: (listener: (event: ModelEvent) => void) => unknown }): Promise<{
  readonly events: ModelEvent[];
  readonly toolResults: string[];
}> {
  const events: ModelEvent[] = [];
  const toolResults: string[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      events.push(event);
      if (event.type === "tool-result") {
        toolResults.push(event.text);
      }
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { events, toolResults };
}

async function bootRuntime(input: {
  readonly host: ReturnType<typeof createMemoryHost>;
  readonly maxDepth?: number;
  readonly maxConcurrent?: number;
}): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host: input.host,
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    config: {
      orchestration: {
        subagent: {
          maxDepth: input.maxDepth ?? 3,
          maxConcurrent: input.maxConcurrent ?? 8,
        },
      },
    },
  });
}

async function runParent(input: {
  readonly runtime: Runtime;
  readonly task: string;
  readonly parentKey: string;
  readonly toolNames?: readonly string[];
}): Promise<{
  readonly events: ModelEvent[];
  readonly toolResults: string[];
  readonly runRef: ExactRef<"run">;
}> {
  const cred = await input.runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await input.runtime.workspace.authorize({ path: "/project" });
  const started = await input.runtime.startAgentRun({
    ...(await bound(input.runtime)),
    rootRef: grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: input.task }],
    },
    agent: {
      idempotencyKey: input.parentKey,
      mode: "build",
      ...(input.toolNames === undefined ? {} : { toolNames: [...input.toolNames] }),
    },
  });
  const seen = await terminalOf(started.run);
  return { ...seen, runRef: started.run.ref };
}

async function childToolResults(
  runtime: Runtime,
  handle: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> },
): Promise<readonly string[]> {
  const child = await runtime.sessions.open(handle.session);
  const replayed = await child!.replay(handle.run);
  return replayed.filter((event) => event.type === "tool-result").map((event) => event.text);
}

describe("公开 Runtime 的实际递归深度", () => {
  it("maxDepth=0 不派出，被拒层模型请求与工具副作用为零", async () => {
    const { host, prepares } = routedHost({
      scripts: {
        parent: [
          dispatch({
            instruction: "child-work",
            idempotencyKey: "child",
            tools: ["dispatch-subagent"],
          }),
          says("parent-done"),
        ],
        "child-work": [says("child-should-not-run")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 0 });
    const { toolResults, events } = await runParent({
      runtime,
      task: "go",
      parentKey: "root-zero",
    });
    expect(events.at(-1)?.type).toBe("completed");
    expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(true);
    expect(runtime.subagents.list()).toHaveLength(0);
    expect(prepares.get("child-work") ?? 0).toBe(0);
    await runtime.shutdown();
  });

  it("maxDepth=1 只容许直接孩子，孙子的模型请求与写文件为零", async () => {
    const { host, prepares } = routedHost({
      scripts: {
        parent: [
          dispatch({
            instruction: "child-work",
            idempotencyKey: "child",
            tools: ["dispatch-subagent"],
          }),
          says("parent-done"),
        ],
        "child-work": [
          dispatch({
            instruction: "grandchild-secret",
            idempotencyKey: "grand",
            tools: ["dispatch-subagent", "write"],
          }),
          says("child-done"),
        ],
        "grandchild-secret": [says("grandchild-should-not-run")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 1 });
    const { events } = await runParent({
      runtime,
      task: "go",
      parentKey: "root-one",
    });
    expect(events.at(-1)?.type).toBe("completed");
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.parentSession.kind).toBe("session");
    expect(listed[0]?.parentRun.kind).toBe("run");
    expect(prepares.get("grandchild-secret") ?? 0).toBe(0);
    const rejected = await childToolResults(runtime, listed[0]!);
    expect(rejected.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(true);
    await runtime.shutdown();
  });

  it("maxDepth=2 允许孙子，禁止再下一层", async () => {
    const { host, prepares } = routedHost({
      scripts: {
        parent: [
          dispatch({
            instruction: "child-work",
            idempotencyKey: "child",
            tools: ["dispatch-subagent"],
          }),
          says("parent-done"),
        ],
        "child-work": [
          dispatch({
            instruction: "grandchild-secret",
            idempotencyKey: "grand",
            tools: ["dispatch-subagent"],
          }),
          says("child-done"),
        ],
        "grandchild-secret": [
          dispatch({
            instruction: "great-grandchild-secret",
            idempotencyKey: "great",
            tools: ["dispatch-subagent"],
          }),
          says("grand-done"),
        ],
        "great-grandchild-secret": [says("great-should-not-run")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 2 });
    const { events } = await runParent({
      runtime,
      task: "go",
      parentKey: "root-two",
    });
    expect(events.at(-1)?.type).toBe("completed");
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(2);
    expect(prepares.get("great-grandchild-secret") ?? 0).toBe(0);
    const grandchild = listed.find((one) => one.key.includes("grand"));
    expect(grandchild).toBeDefined();
    const rejected = await childToolResults(runtime, grandchild!);
    expect(rejected.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(true);
    await runtime.shutdown();
  });

  it("带点号的普通根键不误计深度", async () => {
    const { host } = routedHost({
      scripts: {
        parent: [
          dispatch({ instruction: "child-work", idempotencyKey: "child", tools: [] }),
          says("parent-done"),
        ],
        "child-work": [says("child-done")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 1 });
    const { events, toolResults } = await runParent({
      runtime,
      task: "go",
      parentKey: "root.with.dots",
    });
    expect(events.at(-1)?.type).toBe("completed");
    expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(false);
    expect(runtime.subagents.list()).toHaveLength(1);
    expect(runtime.subagents.list()[0]?.parent).toBe("root.with.dots");
    await runtime.shutdown();
  });

  it("同父不同孩子互不串深度，两个无关根运行也不串", async () => {
    const { host } = routedHost({
      scripts: {
        "first-root-task": [
          dispatch({ instruction: "child-a-task", idempotencyKey: "c1", tools: [] }),
          dispatch({ instruction: "child-b-task", idempotencyKey: "c2", tools: [] }),
          says("first-done"),
        ],
        "child-a-task": [says("a-done")],
        "child-b-task": [says("b-done")],
        "second-root-task": [
          dispatch({ instruction: "child-c-task", idempotencyKey: "c3", tools: [] }),
          says("second-done"),
        ],
        "child-c-task": [says("c-done")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 1 });
    const first = await runParent({
      runtime,
      task: "first-root-task",
      parentKey: "first-root",
    });
    expect(first.events.at(-1)?.type).toBe("completed");
    expect(runtime.subagents.list()).toHaveLength(2);
    expect(new Set(runtime.subagents.list().map((one) => one.parent))).toEqual(
      new Set(["first-root"]),
    );

    const second = await runParent({
      runtime,
      task: "second-root-task",
      parentKey: "second-root",
    });
    expect(second.events.at(-1)?.type).toBe("completed");
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(3);
    expect(new Set(listed.map((one) => one.parent))).toEqual(
      new Set(["first-root", "second-root"]),
    );
    expect(listed.filter((one) => one.parent === "second-root")).toHaveLength(1);
    await runtime.shutdown();
  });
});

describe("真实运行中的并发、同键重试和失败后的新键", () => {
  it("同键重试在已达并发上限时仍返回同一孩子，新键被上限挡住", async () => {
    const innerProbe: MemoryHostPrepareProbe = {};
    const { host: routed } = routedHost({
      probe: innerProbe,
      scripts: {
        parent: [
          dispatch({
            instruction: "keep-running",
            idempotencyKey: "same",
            tools: [],
            background: true,
          }),
          dispatch({
            instruction: "keep-running",
            idempotencyKey: "same",
            tools: [],
            background: true,
          }),
          dispatch({ instruction: "fresh-after-limit", idempotencyKey: "other", tools: [] }),
          says("parent-done"),
        ],
        "keep-running": [{ frames: [], hang: true }],
        "fresh-after-limit": [says("should-not-run")],
      },
    });
    const runtime = await bootRuntime({ host: routed, maxDepth: 1, maxConcurrent: 1 });
    const { toolResults } = await runParent({
      runtime,
      task: "go",
      parentKey: "limit-root",
    });
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.key).toContain("same");
    expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(true);
    expect(toolResults.filter((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toHaveLength(1);
    await runtime.shutdown();
  }, 20_000);

  it("一次真实派出失败后新键还能派", async () => {
    const { host } = routedHost({
      scripts: {
        parent: [
          dispatch({
            instruction: "need-wide-role",
            idempotencyKey: "fail-first",
            tools: ["read"],
            character: "reviewer@1",
          }),
          dispatch({ instruction: "fresh-after-fail", idempotencyKey: "ok-second", tools: [] }),
          says("parent-done"),
        ],
        "fresh-after-fail": [says("child-done")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 1, maxConcurrent: 1 });
    const made = runtime.characters.create({
      id: "reviewer",
      name: "Reviewer",
      role: "reads",
      version: 1,
      tools: ["read", "write"],
    });
    runtime.characters.publish(made.ref);
    const { events, toolResults } = await runParent({
      runtime,
      task: "go",
      parentKey: "fail-root",
      toolNames: ["read", "dispatch-subagent"],
    });
    expect(events.at(-1)?.type).toBe("completed");
    expect(toolResults.some((one) => one.includes("CHARACTER_ESCALATION"))).toBe(true);
    expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(false);
    expect(runtime.subagents.list()).toHaveLength(1);
    expect(runtime.subagents.list()[0]?.key).toContain("ok-second");
    await runtime.shutdown();
  });

  it("不能做存储地址的派出键当场被拒，不等审查或落盘，换个合法键就能派", async () => {
    const { host } = routedHost({
      scripts: {
        parent: [
          dispatch({ instruction: "bad-key", idempotencyKey: "写 README/第二份", tools: [] }),
          dispatch({ instruction: "good-key", idempotencyKey: "readme-2", tools: [] }),
          says("parent-done"),
        ],
        "good-key": [says("child-done")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 1, maxConcurrent: 2 });
    const { events, toolResults } = await runParent({ runtime, task: "go", parentKey: "key-root", toolNames: ["dispatch-subagent"] });
    expect(events.at(-1)?.type).toBe("completed");
    expect(toolResults[0]).toContain("TOOL_ARGUMENTS_INVALID");
    expect(toolResults[0]).toContain("1–48 letters, digits, dots, dashes or underscores");
    expect(toolResults.some((one) => one.includes("STORAGE_KEY_INVALID"))).toBe(false);
    expect(runtime.subagents.list()).toHaveLength(1);
    expect(runtime.subagents.list()[0]?.key).toContain("readme-2");
    await runtime.shutdown();
  });
});

describe("模型侧父任务归属", () => {
  it("B 的空列表等待不会泄漏 A 的摘要，显式引用或转向 A 稳定拒绝", async () => {
    const { host } = routedHost({
      scripts: {
        "project-a": [
          dispatch({
            instruction: "FIRST-PROJECT-PRIVATE-EVIDENCE",
            idempotencyKey: "kid-a",
            tools: [],
          }),
          says("a-done"),
        ],
        "FIRST-PROJECT-PRIVATE-EVIDENCE": [says("FIRST-PROJECT-PRIVATE-EVIDENCE")],
        "project-b": [awaitAll(0), says("b-done")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 1 });
    const a = await runParent({
      runtime,
      task: "project-a",
      parentKey: "parent-a",
    });
    expect(a.events.at(-1)?.type).toBe("completed");
    expect(a.toolResults.some((one) => one.includes("FIRST-PROJECT-PRIVATE-EVIDENCE"))).toBe(true);

    const b = await runParent({
      runtime,
      task: "project-b",
      parentKey: "parent-b",
    });
    expect(b.events.at(-1)?.type).toBe("completed");
    expect(b.toolResults.join("\n")).not.toContain("FIRST-PROJECT-PRIVATE-EVIDENCE");
    await runtime.shutdown();
  });

  it("三个同时在跑的孩子里，B 不能等或转向 A 的孩子", async () => {
    const { host, enqueue, release } = routedHost({
      scripts: {
        "project-a": [
          dispatch({
            instruction: "PRIVATE-A1",
            idempotencyKey: "a1",
            tools: [],
            background: true,
          }),
          dispatch({
            instruction: "PRIVATE-A2",
            idempotencyKey: "a2",
            tools: [],
            background: true,
          }),
          awaitAll(0),
          says("a-done"),
        ],
        "PRIVATE-A1": [{ frames: [], hang: true }],
        "PRIVATE-A2": [{ frames: [], hang: true }],
        "PRIVATE-B1": [{ frames: [], hang: true }],
        "project-b": [],
      },
    });
    const runtime = await bootRuntime({ host, maxConcurrent: 8 });
    try {
      const a = await runParent({
        runtime,
        task: "project-a",
        parentKey: "parent-a",
      });
      expect(a.events.at(-1)?.type).toBe("completed");
      const aChildren = runtime.subagents.list().filter((one) => one.parent === "parent-a");
      expect(aChildren, a.toolResults.join("\n")).toHaveLength(2);
      expect(aChildren.map((one) => one.state)).toEqual(["running", "running"]);
      expect(
        a.toolResults.some((one) => one.includes("PRIVATE-A1") || one.includes("PRIVATE-A2")),
      ).toBe(false);
      expect(a.toolResults.join("\n").match(/is still running/g)?.length).toBe(2);
      const foreign = aChildren[0]!.ref.id;

      enqueue("project-b", [
        dispatch({
          instruction: "PRIVATE-B1",
          idempotencyKey: "b1",
          tools: [],
          background: true,
        }),
        awaitAll(0),
        awaitRefs([foreign]),
        steer(foreign),
        says("b-done"),
      ]);
      const b = await runParent({
        runtime,
        task: "project-b",
        parentKey: "parent-b",
      });
      expect(b.events.at(-1)?.type).toBe("completed");
      expect(runtime.subagents.list()).toHaveLength(3);
      expect(b.toolResults.join("\n")).not.toContain("PRIVATE-A1");
      expect(b.toolResults.join("\n")).not.toContain("PRIVATE-A2");
      expect(b.toolResults.filter((one) => one.includes("SUBAGENT_NOT_FOUND"))).toHaveLength(2);
      expect(aChildren.every((one) => runtime.subagents.get(one.ref)?.state === "running")).toBe(
        true,
      );
    } finally {
      release();
      await runtime.shutdown();
    }
  }, 20_000);
});

describe("派出幂等按精确父身份认，不靠展示键拼接", () => {
  it("点号拼接撞车的两个父 Session/Run 各跑自己的孩子", async () => {
    const { host, prepares } = routedHost({
      scripts: {
        "project-alpha": [
          dispatch({
            instruction: "ALPHA-PRIVATE-EVIDENCE",
            idempotencyKey: "child",
            tools: [],
          }),
          says("alpha-done"),
        ],
        "ALPHA-PRIVATE-EVIDENCE": [says("ALPHA-PRIVATE-EVIDENCE")],
        "project-beta": [
          dispatch({
            instruction: "BETA-INDEPENDENT-EVIDENCE",
            idempotencyKey: "with.dots.child",
            tools: [],
          }),
          says("beta-done"),
        ],
        "BETA-INDEPENDENT-EVIDENCE": [says("BETA-INDEPENDENT-EVIDENCE")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 1 });
    try {
      const a = await runParent({
        runtime,
        task: "project-alpha",
        parentKey: "root.with.dots",
      });
      expect(a.events.at(-1)?.type).toBe("completed");
      expect(a.toolResults.some((one) => one.includes("ALPHA-PRIVATE-EVIDENCE"))).toBe(true);
      expect(runtime.subagents.list()).toHaveLength(1);

      const b = await runParent({
        runtime,
        task: "project-beta",
        parentKey: "root",
      });
      expect(b.events.at(-1)?.type).toBe("completed");
      expect(b.toolResults.join("\n")).not.toContain("ALPHA-PRIVATE-EVIDENCE");
      expect(b.toolResults.some((one) => one.includes("BETA-INDEPENDENT-EVIDENCE"))).toBe(true);
      expect(prepares.get("BETA-INDEPENDENT-EVIDENCE") ?? 0).toBeGreaterThan(0);
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(2);
      expect(listed[0]?.key).toBe(listed[1]?.key);
      expect(listed[0]?.parentSession.id).not.toBe(listed[1]?.parentSession.id);
      expect(listed[0]?.parentRun.id).not.toBe(listed[1]?.parentRun.id);
    } finally {
      await runtime.shutdown();
    }
  });

  it("同一父 Session/Run 下带点号的根键仍按子键幂等复用", async () => {
    const { host, prepares } = routedHost({
      scripts: {
        parent: [
          dispatch({
            instruction: "same-dotted-child",
            idempotencyKey: "child",
            tools: [],
            background: true,
          }),
          dispatch({
            instruction: "same-dotted-child",
            idempotencyKey: "child",
            tools: [],
            background: true,
          }),
          says("parent-done"),
        ],
        "same-dotted-child": [says("same-dotted-child")],
      },
    });
    const runtime = await bootRuntime({ host, maxDepth: 1, maxConcurrent: 1 });
    try {
      const seen = await runParent({
        runtime,
        task: "go",
        parentKey: "root.with.dots",
      });
      expect(seen.events.at(-1)?.type).toBe("completed");
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(runtime.subagents.list()[0]?.parent).toBe("root.with.dots");
      expect(seen.toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(false);
      expect(prepares.get("same-dotted-child") ?? 0).toBe(1);
    } finally {
      await runtime.shutdown();
    }
  });
});

it("父任务分页读取原子结果，保留结尾、隔离过程文本并拒绝错误偏移与其他父运行", async () => {
  const report = "逐项核对结果。".repeat(600) + "REPORT_END_SENTINEL";
  const page = (offset: number) => ({ frames: [
    `data: ${JSON.stringify({type:"content_block_start",content_block:{type:"tool_use",id:"page-"+offset,name:"await-subagents",input:{refs:["REPORT_CHILD_REF"],mode:"all",timeoutMs:0,reportOffset:offset}}})}\n`,
    'data: {"type":"message_stop"}\n',
  ] });
  const read = { frames: [
    ...says("PRIVATE_PROGRESS_ONLY").frames.slice(0,-1),
    `data: ${JSON.stringify({type:"content_block_start",content_block:{type:"tool_use",id:"read-child",name:"read",input:{path:"src/a.ts"}}})}\n`,
    'data: {"type":"message_stop"}\n',
  ] };
  const routed = routedHost({ scripts: {
    parent: [dispatch({instruction:"child-report",idempotencyKey:"report",tools:["read"]}),awaitAll(),page(0),page(2000),page(4000),page(99999),page(-1),says("parent-done")],
    "child-report": [read,says(report)],
  }});
  let runtime: Runtime;
  const host = {...routed.host, executeModelNetwork: (input: Parameters<typeof routed.host.executeModelNetwork>[0]) => routed.host.executeModelNetwork({
    ...input, onFrame: frame => input.onFrame(frame.replaceAll("REPORT_CHILD_REF", runtime.subagents.list()[0]?.ref.id ?? "missing")),
  })};
  runtime = await bootRuntime({host});
  try {
    const {toolResults,events} = await runParent({runtime,task:"parent",parentKey:"report-owner"});
    expect(events.at(-1)?.type).toBe("completed");
    expect(toolResults[1]).toContain("bounded summary, not the full report");
    const pages = toolResults.slice(2,5).map(text => JSON.parse(text));
    expect(pages.map(one => one.text).join("")).toBe(report);
    expect(pages.every(one => one.text.length <= 2000)).toBe(true);
    expect(pages.map(one => one.nextReportOffset)).toEqual([2000,4000,null]);
    expect(pages.at(-1).reportComplete).toBe(true);
    expect(pages.every(one => !one.text.includes("PRIVATE_PROGRESS_ONLY"))).toBe(true);
    expect(toolResults[5]).toContain("TOOL_ARGUMENTS_INVALID");
    expect(toolResults[6]).toContain("TOOL_ARGUMENTS_INVALID");
    const childCalls = routed.prepares.get("child-report");
    routed.enqueue("parent",[page(0),says("foreign-ref-rejected")]);
    const foreign = await runParent({runtime,task:"parent",parentKey:"other-report-parent"});
    expect(foreign.toolResults[0]).toContain("SUBAGENT_NOT_FOUND");
    expect(routed.prepares.get("child-report")).toBe(childCalls);
  } finally { await runtime.shutdown(); }
});
