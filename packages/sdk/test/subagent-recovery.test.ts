import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  isPrologueError,
  type ExactRef,
  type ModelEvent,
  type PrologueError,
  type SubagentHandle,
} from "../src/index.js";
import { createPrologueError } from "../src/kernel/core/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.subagent-recovery.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/subagent-recovery-child.mjs", import.meta.url));

let root: string | undefined;

afterEach(() => {
  if (root !== undefined) {
    rmSync(root, { recursive: true, force: true });
    root = undefined;
  }
});

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  }
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    if (isPrologueError(error)) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected this to fail.");
}

type ChildReport = {
  readonly parentSession: ExactRef<"session">;
  readonly parentRun: ExactRef<"run">;
  readonly parentKey: string;
  readonly handle: SubagentHandle;
};

async function fromChild(mode: "completed" | "running"): Promise<{
  temp: string;
  before: ChildReport;
}> {
  const temp = mkdtempSync(join(tmpdir(), "prologue-subagent-recovery-"));
  root = temp;
  mkdirSync(join(temp, "project"));
  const child = spawn(process.execPath, [CHILD, temp, mode], { stdio: ["ignore", "pipe", "pipe"] });
  try {
    const before = await new Promise<ChildReport>((resolve, reject) => {
      let out = "";
      let err = "";
      const timer = setTimeout(
        () => reject(new Error("Producer did not reach its boundary: " + err.slice(-800))),
        20_000,
      );
      child.stderr?.on("data", (chunk) => {
        err += chunk;
      });
      child.stdout?.on("data", (chunk) => {
        out += chunk;
        const end = out.indexOf("\n");
        if (end >= 0) {
          clearTimeout(timer);
          resolve(JSON.parse(out.slice(0, end)) as ChildReport);
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        if (mode === "completed" && out.includes("\n")) {
          return;
        }
        reject(new Error("Producer exited before boundary: " + code + " " + err.slice(-800)));
      });
    });
    if (mode === "running") {
      await stop(child);
    } else {
      await once(child, "exit").catch(() => undefined);
      await stop(child);
    }
    return { temp, before };
  } catch (error) {
    await stop(child);
    throw error;
  }
}

describe("真实 Node Host 跨进程的子任务登记恢复", () => {
  it("终态派出后换进程，list/get 仍能读回精确引用、角色和子输出，且不调 Provider", async () => {
    const { temp, before } = await fromChild("completed");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let modelCalls = 0;
    let toolCommands = 0;
    const host = {
      ...actual,
      prepareModelNetwork: async () => {
        modelCalls += 1;
        throw new Error("Recovery unexpectedly requested a model");
      },
      runCommand: async () => {
        toolCommands += 1;
        throw new Error("Recovery unexpectedly ran a command");
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      const held = listed[0]!;
      expect(runtime.subagents.get(held.ref)?.ref.id).toBe(before.handle.ref.id);
      expect(held.ref.id).toBe(before.handle.ref.id);
      expect(held.key).toBe(before.handle.key);
      expect(held.parent).toBe(before.parentKey);
      expect(held.parentSession.id).toBe(before.parentSession.id);
      expect(held.parentRun.id).toBe(before.parentRun.id);
      expect(held.session.id).toBe(before.handle.session.id);
      expect(held.run.id).toBe(before.handle.run.id);
      expect(held.character?.id).toBe("reviewer@1");
      expect(held.state).toBe("completed");
      const parent = await runtime.sessions.open(held.parentSession);
      const child = await runtime.sessions.open(held.session);
      expect(parent?.ref.id).toBe(before.parentSession.id);
      expect(child?.ref.id).toBe(held.session.id);
      const replayed = await child!.replay(held.run);
      const spoken = replayed
        .filter((event) => event.type === "text-delta")
        .map((event) => event.text)
        .join("");
      expect(spoken).toContain("child-output-marker");
      expect(modelCalls).toBe(0);
      expect(toolCommands).toBe(0);
      await runtime.subagents.cancel(held.ref);
      expect(runtime.subagents.get(held.ref)?.state).toBe("completed");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("非优雅退出留下的活跃孩子恢复为对账，不自动执行，控制给出明确失败", async () => {
    const { temp, before } = await fromChild("running");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let modelCalls = 0;
    const host = {
      ...actual,
      prepareModelNetwork: async () => {
        modelCalls += 1;
        throw new Error("Recovery unexpectedly requested a model");
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      const held = listed[0]!;
      expect(held.ref.id).toBe(before.handle.ref.id);
      expect(held.parentSession.id).toBe(before.parentSession.id);
      expect(held.parentRun.id).toBe(before.parentRun.id);
      expect(held.state).toBe("reconcile-required");
      expect(held.state).not.toBe("running");
      expect(held.state).not.toBe("completed");
      const denied = await failure(() => runtime.subagents.cancel(held.ref));
      expect(denied.code).toBe("SUBAGENT_NOT_RUNNING");
      expect(modelCalls).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("核对并结束孩子被中断的那一轮后，孩子有了终态，不再卡住父会话（不必等下次重启）", async () => {
    const { temp } = await fromChild("running");
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: join(temp, "store") }), preset: "local-agent", network: { model: true } });
    try {
      const held = runtime.subagents.list()[0]!;
      expect(held.state).toBe("reconcile-required");
      const inspected = await runtime.sessions.inspectRecovery(held.session);
      const interrupted = inspected.runs.find((run) => run.ref.id === held.run.id)!;
      expect(interrupted.canClose).toBe(true);
      await runtime.sessions.recoverRun(held.session, held.run, interrupted.version);
      const after = runtime.subagents.list()[0]!;
      expect(after.state).not.toBe("reconcile-required");
      expect(["completed", "failed", "cancelled"]).toContain(after.state);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});

function userHas(body: string, token: string): boolean {
  try {
    const parsed = JSON.parse(body) as { readonly messages?: unknown };
    if (!Array.isArray(parsed.messages)) {
      return false;
    }
    for (const message of parsed.messages) {
      if (typeof message !== "object" || message === null) {
        continue;
      }
      if ((message as { role?: unknown }).role !== "user") {
        continue;
      }
      const content = (message as { content?: unknown }).content;
      if (typeof content === "string" && content.includes(token)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function mixNodeAndScript(input: {
  readonly storageRoot: string;
  readonly turns: readonly { readonly frames: readonly string[] }[];
  readonly holdFirstSubagent?: boolean;
  readonly failFirstSubagent?: boolean;
}): {
  readonly host: ReturnType<typeof createNodeHost>;
  readonly childPrepares: { count: number; failFirst: number };
  readonly held: Promise<void>;
  readonly release: () => void;
} {
  const actual = createNodeHost({ storageRoot: input.storageRoot });
  const memory = createMemoryHost({
    network: { model: true },
    script: { turns: input.turns.map((one) => ({ frames: [...one.frames] })) },
  });
  const childPrepares = { count: 0, failFirst: 0 };
  let notifyHeld: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    notifyHeld = resolve;
  });
  let releaseHeld: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    releaseHeld = resolve;
  });
  let firstSubagent = true;
  const originalCommit = actual.storage.commit.bind(actual.storage);
  actual.storage.commit = async (request) => {
    if (String(request.kind).includes("subagents") && request.expectedVersion === 0 && firstSubagent) {
      firstSubagent = false;
      if (input.failFirstSubagent === true) {
        throw createPrologueError("STORAGE_UNAVAILABLE", "initial subagent relationship commit failed");
      }
      if (input.holdFirstSubagent === true) {
        notifyHeld();
        await gate;
      }
    }
    return originalCommit(request);
  };
  const host = { ...actual };
  for (const name of [
    "writeCredential",
    "replaceCredential",
    "deleteCredential",
    "inspectCredential",
    "prepareModelNetwork",
    "executeModelNetwork",
    "cancelModelNetwork",
    "inspectModelNetwork",
  ] as const) {
    (host as Record<string, unknown>)[name] = memory[name].bind(memory);
  }
  const innerPrepare = memory.prepareModelNetwork.bind(memory);
  host.prepareModelNetwork = async (request) => {
    const body = new TextDecoder().decode(request.body);
    if (userHas(body, "fail-first-child")) {
      childPrepares.failFirst += 1;
    }
    if (userHas(body, "child-output-marker") || userHas(body, "fresh-after-fail")) {
      childPrepares.count += 1;
    }
    return innerPrepare(request);
  };
  return { host, childPrepares, held, release: () => releaseHeld() };
}

function mixNodeRouted(input: {
  readonly storageRoot: string;
  readonly scripts: Readonly<Record<string, readonly { readonly frames: readonly string[] }[]>>;
  readonly holdFirstSubagent?: boolean;
}): {
  readonly host: ReturnType<typeof createNodeHost>;
  readonly executes: Map<string, number>;
  readonly held: Promise<void>;
  readonly release: () => void;
} {
  const actual = createNodeHost({ storageRoot: input.storageRoot });
  const memory = createMemoryHost({
    network: { model: true },
    script: { turns: [{ frames: ['data: {"type":"message_stop"}\n'] }] },
  });
  const queues = new Map<string, { readonly frames: readonly string[] }[]>(
    Object.entries(input.scripts).map(([owner, turns]) => [owner, [...turns]]),
  );
  const handleOwner = new Map<string, string>();
  const executes = new Map<string, number>();
  let notifyHeld: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    notifyHeld = resolve;
  });
  let releaseHeld: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    releaseHeld = resolve;
  });
  let firstSubagent = true;
  const originalCommit = actual.storage.commit.bind(actual.storage);
  actual.storage.commit = async (request) => {
    if (String(request.kind).includes("subagents") && request.expectedVersion === 0 && firstSubagent) {
      firstSubagent = false;
      if (input.holdFirstSubagent === true) {
        notifyHeld();
        await gate;
      }
    }
    return originalCommit(request);
  };
  const host = { ...actual };
  for (const name of [
    "writeCredential",
    "replaceCredential",
    "deleteCredential",
    "inspectCredential",
    "prepareModelNetwork",
    "executeModelNetwork",
    "cancelModelNetwork",
    "inspectModelNetwork",
  ] as const) {
    (host as Record<string, unknown>)[name] = memory[name].bind(memory);
  }
  const innerPrepare = memory.prepareModelNetwork.bind(memory);
  host.prepareModelNetwork = async (request) => {
    const body = new TextDecoder().decode(request.body);
    const owners = [...queues.keys()];
    const ranked = [...owners].sort((left, right) => right.length - left.length);
    let owner = ranked.find((one) => userHas(body, one));
    if (owner === undefined) {
      owner = ranked.find((one) => one.startsWith("parent-") || one === "parent") ?? owners[0] ?? "parent";
    }
    const prepared = await innerPrepare(request);
    handleOwner.set(prepared.id, owner);
    return prepared;
  };
  host.executeModelNetwork = async (request) => {
    const owner = handleOwner.get(request.handle.id) ?? "parent";
    executes.set(owner, (executes.get(owner) ?? 0) + 1);
    const queue = queues.get(owner);
    const turn = queue?.shift();
    const frames = turn?.frames ?? [
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":""}}\n',
      'data: {"type":"message_stop"}\n',
    ];
    for (const frame of frames) {
      request.onFrame(frame);
    }
    return "completed";
  };
  return { host, executes, held, release: () => releaseHeld() };
}

const dispatchThenAnswer = (instruction: string, key: string) => [
  {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c1","name":"dispatch-subagent","input":${JSON.stringify(
        { instruction, tools: [], idempotencyKey: key },
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  },
  {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
        instruction,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  },
  {
    frames: [
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"parent-finished"}}\n',
      'data: {"type":"message_stop"}\n',
    ],
  },
];

describe("真实 Node Host 上派出前落盘", () => {
  it("关系提交成功前孩子进不了 Provider，放开后仍是同一次 Run", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-subagent-durable-"));
    root = temp;
    mkdirSync(join(temp, "project"));
    const mixed = mixNodeAndScript({
      storageRoot: join(temp, "store"),
      holdFirstSubagent: true,
      turns: dispatchThenAnswer("child-output-marker", "kid-1"),
    });
    const runtime = await createRuntime({
      app: APP,
      host: mixed.host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: join(temp, "project") });
      const started = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "Dispatch a child." }],
        },
        agent: { idempotencyKey: "durable-root", mode: "build" },
      });
      const done = new Promise<ModelEvent>((resolve) => {
        started.run.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve(event);
          }
        });
      });
      await mixed.held;
      expect(mixed.childPrepares.count).toBe(0);
      mixed.release();
      expect((await done).type).toBe("completed");
      expect(mixed.childPrepares.count).toBeGreaterThan(0);
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(runtime.subagents.list()[0]?.state).toBe("completed");
    } finally {
      mixed.release();
      await runtime.shutdown();
    }
  }, 30_000);

  it("起始提交失败则零 Provider，名额可再派，不把成功的孩子改写成失败", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-subagent-durable-fail-"));
    root = temp;
    mkdirSync(join(temp, "project"));
    const mixed = mixNodeAndScript({
      storageRoot: join(temp, "store"),
      failFirstSubagent: true,
      turns: [
        {
          frames: [
            `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c1","name":"dispatch-subagent","input":${JSON.stringify(
              { instruction: "fail-first-child", tools: [], idempotencyKey: "fail-first" },
            )}}}\n`,
            'data: {"type":"message_stop"}\n',
          ],
        },
        {
          frames: [
            `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c2","name":"dispatch-subagent","input":${JSON.stringify(
              { instruction: "fresh-after-fail", tools: [], idempotencyKey: "ok-second" },
            )}}}\n`,
            'data: {"type":"message_stop"}\n',
          ],
        },
        {
          frames: [
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"fresh-after-fail"}}\n',
            'data: {"type":"message_stop"}\n',
          ],
        },
        {
          frames: [
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"parent-finished"}}\n',
            'data: {"type":"message_stop"}\n',
          ],
        },
      ],
    });
    const runtime = await createRuntime({
      app: APP,
      host: mixed.host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: join(temp, "project") });
      const started = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "Dispatch a child." }],
        },
        agent: { idempotencyKey: "durable-fail-root", mode: "build" },
      });
      const toolResults: string[] = [];
      const terminal = await new Promise<ModelEvent>((resolve) => {
        started.run.subscribe((event) => {
          if (event.type === "tool-result") {
            toolResults.push(event.text);
          }
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve(event);
          }
        });
      });
      expect(terminal.type).toBe("completed");
      expect(toolResults.some((one) => one.includes("STORAGE_UNAVAILABLE"))).toBe(true);
      expect(mixed.childPrepares.failFirst).toBe(0);
      expect(mixed.childPrepares.count).toBeGreaterThan(0);
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(runtime.subagents.list()[0]?.key).toContain("ok-second");
      expect(runtime.subagents.list()[0]?.state).toBe("completed");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("父取消发生在起始提交期间时，被拦住的孩子进不了 Provider，名额可再派", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-subagent-parent-cancel-"));
    root = temp;
    mkdirSync(join(temp, "project"));
    const mixed = mixNodeRouted({
      storageRoot: join(temp, "store"),
      holdFirstSubagent: true,
      scripts: {
        "parent-cancel-task": [
          {
            frames: [
              `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c1","name":"dispatch-subagent","input":${JSON.stringify(
                {
                  instruction: "cancelled-child-must-not-run",
                  tools: [],
                  idempotencyKey: "held-child",
                },
              )}}}\n`,
              'data: {"type":"message_stop"}\n',
            ],
          },
        ],
        "cancelled-child-must-not-run": [
          {
            frames: [
              'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"cancelled-child-must-not-run"}}\n',
              'data: {"type":"message_stop"}\n',
            ],
          },
        ],
        "follow-up-task": [
          {
            frames: [
              `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c2","name":"dispatch-subagent","input":${JSON.stringify(
                {
                  instruction: "healthy-follow-up-child",
                  tools: [],
                  idempotencyKey: "healthy",
                },
              )}}}\n`,
              'data: {"type":"message_stop"}\n',
            ],
          },
          {
            frames: [
              'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"follow-up-parent-done"}}\n',
              'data: {"type":"message_stop"}\n',
            ],
          },
        ],
        "healthy-follow-up-child": [
          {
            frames: [
              'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"healthy-follow-up-child"}}\n',
              'data: {"type":"message_stop"}\n',
            ],
          },
        ],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host: mixed.host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      config: { orchestration: { subagent: { maxConcurrent: 1 } } },
    });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: join(temp, "project") });
      const started = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "parent-cancel-task" }],
        },
        agent: { idempotencyKey: "cancel-during-commit", mode: "build" },
      });
      const parentDone = new Promise<ModelEvent>((resolve) => {
        started.run.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve(event);
          }
        });
      });
      await mixed.held;
      expect(mixed.executes.get("cancelled-child-must-not-run") ?? 0).toBe(0);
      const cancelling = started.run.cancel();
      mixed.release();
      await cancelling;
      expect((await parentDone).type).toBe("cancelled");
      expect(mixed.executes.get("cancelled-child-must-not-run") ?? 0).toBe(0);

      const follow = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "follow-up-task" }],
        },
        agent: { idempotencyKey: "healthy-follow-up", mode: "build" },
      });
      const followTerminal = await new Promise<ModelEvent>((resolve) => {
        follow.run.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve(event);
          }
        });
      });
      expect(followTerminal.type).toBe("completed");
      expect(mixed.executes.get("cancelled-child-must-not-run") ?? 0).toBe(0);
      expect(mixed.executes.get("healthy-follow-up-child") ?? 0).toBeGreaterThan(0);
      expect(
        runtime.subagents.list().some((one) => one.key.includes("healthy") && one.state === "completed"),
      ).toBe(true);
    } finally {
      mixed.release();
      await runtime.shutdown();
    }
  }, 30_000);
});
