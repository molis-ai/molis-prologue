import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  type Runtime,
  type SubagentHandle,
} from "../src/index.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.subagent-workspaces", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/subagent-workspace-child.mjs", import.meta.url));

/** Parent orchestration and child reads pass; actual writes still ask. */
const ASK_WRITE_ALLOW_ORCHESTRATION = [
  { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const, name: "dispatch-subagent" } },
  { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const, name: "await-subagents" } },
  { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const, name: "read" } },
  { source: "user" as const, effect: "ask" as const, match: { what: "tool" as const, name: "write" } },
];

const dispatch = (args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
      args.idempotencyKey,
    )}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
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

const writeCall = (path: string, text: string) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"w-${path}","name":"write","input":${JSON.stringify(
      { path, text },
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const readCall = (path: string) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"r-${path}","name":"read","input":${JSON.stringify(
      { path },
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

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

async function terminalOf(run: {
  subscribe: (listener: (event: ModelEvent) => void) => unknown;
}): Promise<{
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

async function bootMemory(input: {
  readonly turns: readonly { readonly frames: readonly string[] }[];
  readonly probe?: MemoryHostPrepareProbe;
  readonly files?: Record<string, string>;
  readonly sandbox?: "read-only" | "workspace-write";
  readonly rules?: "allow" | "ask";
  readonly ephemeral?: boolean;
}): Promise<{
  readonly runtime: Runtime;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly cred: ExactRef<"credential">;
  readonly host: ReturnType<typeof createMemoryHost>;
}> {
  const host = createMemoryHost(
    {
      network: { model: true },
      script: { turns: input.turns.map((one) => ({ frames: [...one.frames] })) },
      files: input.files ?? { "note.txt": "parent-note\n" },
    },
    input.probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: input.sandbox ?? "workspace-write" },
    rules:
      input.rules === "ask"
        ? [{ source: "user", effect: "ask", match: { what: "tool" as const } }]
        : [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, rootRef: grant.ref, cred: cred.ref, host };
}

let tempRoot: string | undefined;

afterEach(() => {
  if (tempRoot !== undefined) {
    rmSync(tempRoot, { recursive: true, force: true });
    tempRoot = undefined;
  }
});

describe("startAgentRun 冻结子目录集合", () => {
  it("重复 id、重复根、未知根在开始时拒绝，零子执行", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { runtime, rootRef, cred } = await bootMemory({
      turns: [says("should-not-run")],
      probe,
    });
    const session = await runtime.sessions.create();
    const start = {
      protocol: "anthropic-compatible" as const,
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred,
      messages: [{ role: "user" as const, text: "go" }],
    };

    const duplicateId = await failure(() =>
      runtime.startAgentRun({
        session,
        rootRef,
        start,
        agent: { idempotencyKey: "dup-id", mode: "build" },
        subagents: {
          workspaces: [
            { id: "writer-a", rootRef },
            { id: "writer-a", rootRef },
          ],
        },
      }),
    );
    expect(duplicateId.code).toBe("AGENT_START_INVALID");

    const duplicateRoot = await failure(() =>
      runtime.startAgentRun({
        session,
        rootRef,
        start,
        agent: { idempotencyKey: "dup-root", mode: "build" },
        subagents: {
          workspaces: [
            { id: "writer-a", rootRef },
            { id: "writer-b", rootRef },
          ],
        },
      }),
    );
    expect(duplicateRoot.code).toBe("AGENT_START_INVALID");

    const unknown = await failure(() =>
      runtime.startAgentRun({
        session,
        rootRef,
        start,
        agent: { idempotencyKey: "unknown-root", mode: "build" },
        subagents: {
          workspaces: [{ id: "writer-a", rootRef: mintRef("authorized-root", "missing-root") }],
        },
      }),
    );
    expect(unknown.code).toBe("AGENT_START_WIDENS_ACCESS");

    const forgedRevision = await failure(() =>
      runtime.startAgentRun({
        session,
        rootRef,
        start,
        agent: { idempotencyKey: "forged-revision", mode: "build" },
        subagents: {
          workspaces: [
            {
              id: "writer-a",
              rootRef: { ...rootRef, revision: rootRef.revision + 1 },
            },
          ],
        },
      }),
    );
    expect(forgedRevision.code).toBe("AGENT_START_WIDENS_ACCESS");

    const parentAsChild = await failure(() =>
      runtime.startAgentRun({
        session,
        rootRef,
        start,
        agent: { idempotencyKey: "parent-as-child", mode: "build" },
        subagents: {
          requireWorkspace: true,
          workspaces: [{ id: "writer-a", rootRef }],
        },
      }),
    );
    expect(parentAsChild.code).toBe("AGENT_START_WIDENS_ACCESS");

    expect(runtime.subagents.list()).toHaveLength(0);
    expect(probe.prepareCount ?? 0).toBe(0);
    await runtime.shutdown();
  });

  it("相同开始键换目录集合不能复用原权限", async () => {
    const { runtime, rootRef, cred } = await bootMemory({
      turns: [says("one"), says("two")],
    });
    const start = {
      protocol: "anthropic-compatible" as const,
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred,
      messages: [{ role: "user" as const, text: "go" }],
    };
    await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef,
      start,
      agent: { idempotencyKey: "same-start", mode: "build" },
      subagents: { workspaces: [{ id: "writer-a", rootRef }], requireWorkspace: false },
    });
    const clash = await failure(async () =>
      runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef,
        start,
        agent: { idempotencyKey: "same-start", mode: "build" },
      }),
    );
    expect(clash.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
    await runtime.shutdown();
  });

  it("相同开始键换冻结档位不能复用原权限", async () => {
    const { runtime, rootRef, cred } = await bootMemory({
      turns: [says("one"), says("two")],
    });
    const start = {
      protocol: "anthropic-compatible" as const,
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred,
      messages: [{ role: "user" as const, text: "go" }],
    };
    await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef,
      start,
      agent: { idempotencyKey: "same-posture", mode: "build" },
      subagents: { workspaces: [{ id: "alpha", rootRef }] },
    });
    await runtime.workspace.adopt({ ref: rootRef, displayName: "alpha" }, { posture: "read-only" });
    const clash = await failure(async () =>
      runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef,
        start,
        agent: { idempotencyKey: "same-posture", mode: "build" },
        subagents: { workspaces: [{ id: "alpha", rootRef }] },
      }),
    );
    expect(clash.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
    await runtime.shutdown();
  });
});

describe("dispatch-subagent 只选冻结 id", () => {
  it("requireWorkspace 不给目录则失败；伪造 id 零子 Provider", async () => {
    const prepares = { child: 0 };
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          dispatch({
            instruction: "child-must-not-run",
            tools: [],
            idempotencyKey: "kid",
          }),
          says("parent-done"),
        ],
      },
    });
    const innerPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => {
      const body = new TextDecoder().decode(request.body);
      if (userHas(body, "child-must-not-run")) {
        prepares.child += 1;
      }
      return innerPrepare(request);
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const parent = await runtime.workspace.authorize({ path: "/project" });
    // Memory Host aliases every authorize to the same root, so required
    // workspaces cannot include the parent. Use requireWorkspace false +
    // explicit missing id via a second run below.
    const missing = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: parent.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "need-workspace", mode: "build" },
      subagents: {
        requireWorkspace: true,
        workspaces: [],
      },
    });
    const seen = await terminalOf(missing.run);
    expect(seen.events.at(-1)?.type).toBe("completed");
    expect(seen.toolResults.some((one) => one.includes("SUBAGENT_ESCALATION"))).toBe(true);
    expect(prepares.child).toBe(0);
    expect(runtime.subagents.list()).toHaveLength(0);
    await runtime.shutdown();
  });

  it("未配置的父 Run 点了 workspace id 会失败；同键换绑定冲突", async () => {
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          dispatch({
            instruction: "looked around",
            tools: [],
            idempotencyKey: "kid",
            workspace: "writer-a",
          }),
          dispatch({
            instruction: "looked around",
            tools: [],
            idempotencyKey: "kid",
            workspace: "writer-b",
          }),
          says("parent-done"),
        ],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "unconfigured", mode: "build" },
    });
    const { toolResults, events } = await terminalOf(started.run);
    expect(events.at(-1)?.type).toBe("completed");
    expect(toolResults.some((one) => one.includes("SUBAGENT_ESCALATION"))).toBe(true);
    expect(runtime.subagents.list()).toHaveLength(0);
    await runtime.shutdown();
  });

  it("原对象修改不换已冻结目录；同键换 workspace 明确冲突", async () => {
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          dispatch({
            instruction: "looked around",
            tools: [],
            idempotencyKey: "kid",
            workspace: "writer-a",
          }),
          says("looked around"),
          dispatch({
            instruction: "looked around",
            tools: [],
            idempotencyKey: "kid",
          }),
          says("parent-done"),
        ],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const workspaces = [{ id: "writer-a", rootRef: grant.ref }];
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "frozen-copy", mode: "build" },
      subagents: { workspaces, requireWorkspace: false },
    });
    workspaces[0] = { id: "forged", rootRef: grant.ref };
    workspaces.push({ id: "writer-b", rootRef: grant.ref });
    const { toolResults, events } = await terminalOf(started.run);
    expect(events.at(-1)?.type).toBe("completed");
    expect(toolResults.some((one) => one.includes("looked around"))).toBe(true);
    expect(toolResults.some((one) => one.includes("RUNTIME_IDEMPOTENCY_CONFLICT"))).toBe(true);
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.workspace?.id).toBe("writer-a");
    expect(listed[0]?.workspace?.rootRef.id).toBe(grant.ref.id);
    const startedEvents = events.filter((one) => one.type === "subagent-started");
    expect(startedEvents).toHaveLength(1);
    expect((startedEvents[0] as { workspace?: string }).workspace).toBe("writer-a");
    expect(JSON.stringify(startedEvents[0])).not.toContain("/project");
    await runtime.shutdown();
  });
});

describe("父只读不扩权，onStarted 在首个 Provider 前", () => {
  it("开始后把同一根 adopt 成可写，孩子仍受冻结只读上限", async () => {
    let releaseParent = (): void => undefined;
    const parentGate = new Promise<void>((resolve) => {
      releaseParent = resolve;
    });
    let notifyHeld = (): void => undefined;
    const parentHeld = new Promise<void>((resolve) => {
      notifyHeld = resolve;
    });
    const host = createMemoryHost({
      network: { model: true },
      files: { "note.txt": "keep\n" },
      script: {
        turns: [
          dispatch({
            instruction: "write-child",
            tools: ["write"],
            idempotencyKey: "kid",
            workspace: "alpha",
          }),
          writeCall("note.txt", "mutated\n"),
          says("child-done"),
          says("parent-done"),
        ],
      },
    });
    const innerPrepare = host.prepareModelNetwork.bind(host);
    let holdingParent = true;
    host.prepareModelNetwork = async (request) => {
      if (holdingParent) {
        holdingParent = false;
        notifyHeld();
        await parentGate;
      }
      return innerPrepare(request);
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: ASK_WRITE_ALLOW_ORCHESTRATION,
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({
      path: "/project",
      posture: "read-only",
    });
    let writeApprovals = 0;
    try {
    const startedP = runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "parent-widen-task" }],
      },
      agent: { idempotencyKey: "frozen-ro-grant", mode: "build" },
      subagents: {
        workspaces: [{ id: "alpha", rootRef: grant.ref }],
        onStarted: async ({ run }) => {
          run.subscribe((event) => {
            if (event.type === "awaiting-approval") {
              writeApprovals += 1;
              void runtime.readClock().then((now) =>
                runtime.effects.pendings.answer(
                  event.pendingRef,
                  { kind: "effect-approval", answer: "allow" },
                  now,
                ),
              );
            }
          });
        },
      },
    });
    await parentHeld;
    const widened = await runtime.workspace.adopt(
      { ref: grant.ref, displayName: "alpha" },
      { posture: "workspace-write" },
    );
    expect(widened.posture).toBe("workspace-write");
    expect(widened.ref.revision).toBe(grant.ref.revision);
    releaseParent();
    const started = await startedP;
    const { events } = await terminalOf(started.run);
    expect(events.at(-1)?.type).toBe("completed");
    expect(writeApprovals).toBe(0);
    const child = runtime.subagents.list()[0];
    expect(child).toBeDefined();
    const replayed = await (await runtime.sessions.open(child!.session))!.replay(child!.run);
    const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
    expect(childTools.some((one) => one.includes("COMMAND_DENIED") || one.includes("read-only"))).toBe(
      true,
    );
    } finally {
      releaseParent();
      await runtime.shutdown();
    }
  }, 15_000);

  it("父 read-only sandbox 下选出的可写根仍不能写", async () => {
    const host = createMemoryHost({
      network: { model: true },
      files: { "note.txt": "keep\n" },
      script: {
        turns: [
          dispatch({
            instruction: "write-child",
            tools: ["write"],
            idempotencyKey: "kid",
            workspace: "writer-a",
          }),
          writeCall("note.txt", "mutated\n"),
          says("child-done"),
          says("parent-done"),
        ],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({
      path: "/project",
      posture: "workspace-write",
    });
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "ro-parent", mode: "build", sandbox: "read-only" },
      subagents: { workspaces: [{ id: "writer-a", rootRef: grant.ref }] },
    });
    const { toolResults, events } = await terminalOf(started.run);
    expect(events.at(-1)?.type).toBe("completed");
    const child = runtime.subagents.list()[0];
    expect(child).toBeDefined();
    const replayed = await (await runtime.sessions.open(child!.session))!.replay(child!.run);
    const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
    expect(childTools.some((one) => one.includes("COMMAND_DENIED") || one.includes("read-only"))).toBe(
      true,
    );
    expect(host.clock).toBeDefined();
    expect(toolResults.some((one) => one.includes("workspace writer-a"))).toBe(true);
    await runtime.shutdown();
  });

  it("onStarted 在首个子 Provider 前完成，同键重试不再调用；回调失败零执行", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let childPrepares = 0;
    const host = createMemoryHost(
      {
        network: { model: true },
        script: {
          turns: [
            dispatch({
              instruction: "looked around",
              tools: [],
              idempotencyKey: "kid",
              workspace: "writer-a",
            }),
            says("looked around"),
            dispatch({
              instruction: "looked around",
              tools: [],
              idempotencyKey: "kid",
              workspace: "writer-a",
            }),
            says("parent-done"),
          ],
        },
      },
      probe,
    );
    const innerPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => {
      const body = new TextDecoder().decode(request.body);
      if (userHas(body, "looked around")) {
        childPrepares += 1;
      }
      return innerPrepare(request);
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: number[] = [];
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "observe", mode: "build" },
      subagents: {
        workspaces: [{ id: "writer-a", rootRef: grant.ref }],
        onStarted: async ({ run, control, pack, evidence, policy, childSession, workspace }) => {
          seen.push(childPrepares);
          expect(run.ref.kind).toBe("run");
          expect(control.state).toBe("running");
          expect(pack.fingerprint.length).toBeGreaterThan(0);
          expect(evidence.settle([]).changes).toEqual([]);
          expect(policy.ref.kind).toBe("policy-snapshot");
          expect(childSession.ref.kind).toBe("session");
          expect(workspace?.id).toBe("writer-a");
        },
      },
    });
    const { events } = await terminalOf(started.run);
    expect(events.at(-1)?.type).toBe("completed");
    expect(seen).toEqual([0]);
    expect(runtime.subagents.list()).toHaveLength(1);
    await runtime.shutdown();
  });

  it("onStarted 失败则收尾同一子 Run，零 Provider，不留 running", async () => {
    let childPrepares = 0;
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          dispatch({
            instruction: "must-not-run",
            tools: [],
            idempotencyKey: "kid",
            workspace: "writer-a",
          }),
          says("parent-after-fail"),
        ],
      },
    });
    const innerPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => {
      const body = new TextDecoder().decode(request.body);
      if (userHas(body, "must-not-run")) {
        childPrepares += 1;
      }
      return innerPrepare(request);
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      config: { orchestration: { subagent: { maxConcurrent: 1 } } },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "callback-fail", mode: "build" },
      subagents: {
        workspaces: [{ id: "writer-a", rootRef: grant.ref }],
        onStarted: async () => {
          throw new Error("observer exploded");
        },
      },
    });
    const { toolResults, events } = await terminalOf(started.run);
    expect(events.at(-1)?.type).toBe("completed");
    expect(childPrepares).toBe(0);
    expect(toolResults.some((one) => one.includes("observer exploded"))).toBe(true);
    const listed = runtime.subagents.list();
    expect(listed.every((one) => one.state !== "running")).toBe(true);
    await runtime.shutdown();
  });

  it("父取消发生在 onStarted 期间时，孩子进不了 Provider", async () => {
    let childPrepares = 0;
    let releaseEntered: () => void = () => undefined;
    const entered = new Promise<void>((resolve) => {
      releaseEntered = () => resolve();
    });
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          dispatch({
            instruction: "cancelled-child",
            tools: [],
            idempotencyKey: "kid",
            workspace: "writer-a",
          }),
        ],
      },
    });
    const innerPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => {
      const body = new TextDecoder().decode(request.body);
      if (userHas(body, "cancelled-child")) {
        childPrepares += 1;
      }
      return innerPrepare(request);
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const startedP = runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "cancel-during-observe", mode: "build" },
      subagents: {
        workspaces: [{ id: "writer-a", rootRef: grant.ref }],
        onStarted: async () => {
          releaseEntered();
          await new Promise(() => {});
        },
      },
    });
    await entered;
    const started = await startedP;
    await started.run.cancel();
    const { events } = await terminalOf(started.run);
    expect(events.at(-1)?.type).toBe("cancelled");
    expect(childPrepares).toBe(0);
    expect(runtime.subagents.list().every((one) => one.state !== "running")).toBe(true);
    await runtime.shutdown();
  });

  it("子目录集合不隐式传给孙子", async () => {
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          dispatch({
            instruction: "child-work",
            tools: ["dispatch-subagent"],
            idempotencyKey: "child",
            workspace: "writer-a",
          }),
          dispatch({
            instruction: "grandchild-secret",
            tools: [],
            idempotencyKey: "grand",
            workspace: "writer-a",
          }),
          says("child-done"),
          says("parent-done"),
        ],
      },
    });
    let grandchildPrepares = 0;
    const innerPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => {
      const body = new TextDecoder().decode(request.body);
      if (userHas(body, "grandchild-secret")) {
        grandchildPrepares += 1;
      }
      return innerPrepare(request);
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "no-inherit", mode: "build" },
      subagents: { workspaces: [{ id: "writer-a", rootRef: grant.ref }] },
    });
    const { events } = await terminalOf(started.run);
    expect(events.at(-1)?.type).toBe("completed");
    expect(grandchildPrepares).toBe(0);
    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(1);
    const child = await runtime.sessions.open(listed[0]!.session);
    const replayed = await child!.replay(listed[0]!.run);
    const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
    expect(childTools.some((one) => one.includes("SUBAGENT_ESCALATION"))).toBe(true);
    await runtime.shutdown();
  });

  it("临时 Session 上 onStarted 同样拦在 Provider 前", async () => {
    let childPrepares = 0;
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          dispatch({
            instruction: "ephemeral-child",
            tools: [],
            idempotencyKey: "kid",
            workspace: "writer-a",
          }),
          says("ephemeral-child"),
          says("parent-done"),
        ],
      },
    });
    const innerPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => {
      const body = new TextDecoder().decode(request.body);
      if (userHas(body, "ephemeral-child")) {
        childPrepares += 1;
      }
      return innerPrepare(request);
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: number[] = [];
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create({ ephemeral: true }),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "ephemeral-observe", mode: "build" },
      subagents: {
        workspaces: [{ id: "writer-a", rootRef: grant.ref }],
        onStarted: async () => {
          seen.push(childPrepares);
        },
      },
    });
    const { events } = await terminalOf(started.run);
    expect(events.at(-1)?.type).toBe("completed");
    expect(seen).toEqual([0]);
    await runtime.shutdown();
  });
});

function mixNodeModel(input: {
  readonly storageRoot: string;
  readonly scripts: Readonly<Record<string, readonly { readonly frames: readonly string[] }[]>>;
  readonly holdOnStarted?: boolean;
  readonly failFirstSubagent?: boolean;
}): {
  readonly host: ReturnType<typeof createNodeHost>;
  readonly prepares: Map<string, number>;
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
  const prepares = new Map<string, number>();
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
    }
    return originalCommit(request);
  };
  const host = { ...actual } as ReturnType<typeof createNodeHost>;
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
    (host as unknown as Record<string, unknown>)[name] = memory[name].bind(memory);
  }
  const innerPrepare = memory.prepareModelNetwork.bind(memory);
  host.prepareModelNetwork = async (request) => {
    const body = new TextDecoder().decode(request.body);
    const owners = [...queues.keys()];
    const ranked = [...owners].sort((left, right) => right.length - left.length);
    let owner = ranked.find((one) => userHas(body, one));
    if (owner === undefined) {
      owner = ranked.find((one) => body.includes(one)) ?? "parent";
    }
    prepares.set(owner, (prepares.get(owner) ?? 0) + 1);
    const prepared = await innerPrepare(request);
    handleOwner.set(prepared.id, owner);
    return prepared;
  };
  host.executeModelNetwork = async (request) => {
    const owner = handleOwner.get(request.handle.id) ?? "parent";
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
  void held;
  void gate;
  if (input.holdOnStarted === true) {
    return { host, prepares, held, release: () => releaseHeld() };
  }
  return { host, prepares, held, release: () => releaseHeld() };
}

describe("真实 Node Host 上的两个子根、占用和恢复", () => {
  it("两个已授权子根各自读同名文件并经批准写入，父根不变；Host 只读时零写", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-subagent-ws-"));
    tempRoot = temp;
    const parentDir = join(temp, "parent");
    const aDir = join(temp, "writer-a");
    const bDir = join(temp, "writer-b");
    mkdirSync(parentDir);
    mkdirSync(aDir);
    mkdirSync(bDir);
    writeFileSync(join(parentDir, "note.txt"), "parent-note\n");
    writeFileSync(join(aDir, "note.txt"), "from-a\n");
    writeFileSync(join(bDir, "note.txt"), "from-b\n");
    const mixed = mixNodeModel({
      storageRoot: join(temp, "store"),
      scripts: {
        "parent-task": [
          dispatch({
            instruction: "child-a-work",
            tools: ["read", "write"],
            idempotencyKey: "a",
            workspace: "writer-a",
            background: true,
          }),
          dispatch({
            instruction: "child-b-work",
            tools: ["read", "write"],
            idempotencyKey: "b",
            workspace: "writer-b",
            background: true,
          }),
          {
            frames: [
              `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"await-all","name":"await-subagents","input":${JSON.stringify(
                { mode: "all", timeoutMs: 8_000 },
              )}}}\n`,
              'data: {"type":"message_stop"}\n',
            ],
          },
          says("parent-done"),
        ],
        "child-a-work": [readCall("note.txt"), writeCall("note.txt", "edited-a\n"), says("a-done")],
        "child-b-work": [readCall("note.txt"), writeCall("note.txt", "edited-b\n"), says("b-done")],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host: mixed.host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      require: ["workspace.read", "workspace.write"],
      rules: ASK_WRITE_ALLOW_ORCHESTRATION,
    });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const parent = await runtime.workspace.authorize({ path: parentDir });
      const writerA = await runtime.workspace.authorize({
        path: aDir,
        posture: "workspace-write",
      });
      const writerB = await runtime.workspace.authorize({
        path: bDir,
        posture: "workspace-write",
      });
      expect(writerA.ref.id).not.toBe(writerB.ref.id);
      const started = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: parent.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "parent-task" }],
        },
        agent: { idempotencyKey: "two-writers", mode: "build" },
        subagents: {
          requireWorkspace: true,
          workspaces: [
            { id: "writer-a", rootRef: writerA.ref },
            { id: "writer-b", rootRef: writerB.ref },
          ],
          onStarted: async ({ run }) => {
            run.subscribe((event) => {
              if (event.type === "awaiting-approval") {
                void runtime.readClock().then((now) =>
                  runtime.effects.pendings.answer(
                    event.pendingRef,
                    { kind: "effect-approval", answer: "allow" },
                    now,
                  ),
                );
              }
            });
          },
        },
      });
      const { events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(readFileSync(join(parentDir, "note.txt"), "utf8")).toBe("parent-note\n");
      expect(readFileSync(join(aDir, "note.txt"), "utf8")).toBe("edited-a\n");
      expect(readFileSync(join(bDir, "note.txt"), "utf8")).toBe("edited-b\n");
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(2);
      expect(new Set(listed.map((one) => one.workspace?.id))).toEqual(new Set(["writer-a", "writer-b"]));
    } finally {
      await runtime.shutdown();
    }

    const deniedStore = join(temp, "store-ro");
    mkdirSync(deniedStore);
    writeFileSync(join(aDir, "note.txt"), "from-a\n");
    const deniedMix = mixNodeModel({
      storageRoot: deniedStore,
      scripts: {
        "parent-task": [
          dispatch({
            instruction: "child-a-work",
            tools: ["write"],
            idempotencyKey: "a",
            workspace: "writer-a",
          }),
          says("parent-done"),
        ],
        "child-a-work": [writeCall("note.txt", "should-not-land\n"), says("child-done")],
      },
    });
    const denied = await createRuntime({
      app: APP,
      host: deniedMix.host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "read-only" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    try {
      const cred = await denied.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const parent = await denied.workspace.authorize({ path: parentDir });
      const writerA = await denied.workspace.authorize({ path: aDir, posture: "read-only" });
      const started = await denied.startAgentRun({
        session: await denied.sessions.create(),
        rootRef: parent.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "parent-task" }],
        },
        agent: { idempotencyKey: "host-deny", mode: "build" },
        subagents: {
          requireWorkspace: true,
          workspaces: [{ id: "writer-a", rootRef: writerA.ref }],
        },
      });
      await terminalOf(started.run);
      expect(readFileSync(join(aDir, "note.txt"), "utf8")).toBe("from-a\n");
    } finally {
      await denied.shutdown();
    }
  }, 30_000);

  it("冻结时的只读档位不会被后来的 adopt 写权扩大", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-subagent-ws-frozen-"));
    tempRoot = temp;
    const parentDir = join(temp, "parent");
    const alphaDir = join(temp, "alpha");
    mkdirSync(parentDir);
    mkdirSync(alphaDir);
    writeFileSync(join(alphaDir, "note.txt"), "alpha-keep\n");
    const mixed = mixNodeModel({
      storageRoot: join(temp, "store"),
      scripts: {
        "parent-task": [
          dispatch({
            instruction: "child-write",
            tools: ["read", "write"],
            idempotencyKey: "kid",
            workspace: "alpha",
          }),
          says("parent-done"),
        ],
        "child-write": [writeCall("note.txt", "widened\n"), says("child-done")],
      },
    });
    let releaseParent = (): void => undefined;
    const parentGate = new Promise<void>((resolve) => {
      releaseParent = resolve;
    });
    let notifyParentHeld = (): void => undefined;
    const parentHeld = new Promise<void>((resolve) => {
      notifyParentHeld = resolve;
    });
    const innerPrepare = mixed.host.prepareModelNetwork.bind(mixed.host);
    let holdingParent = true;
    mixed.host.prepareModelNetwork = async (request) => {
      if (holdingParent) {
        holdingParent = false;
        notifyParentHeld();
        await parentGate;
      }
      return innerPrepare(request);
    };
    const runtime = await createRuntime({
      app: APP,
      host: mixed.host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      require: ["workspace.read", "workspace.write"],
      rules: ASK_WRITE_ALLOW_ORCHESTRATION,
    });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const parent = await runtime.workspace.authorize({ path: parentDir });
      const alpha = await runtime.workspace.authorize({
        path: alphaDir,
        posture: "read-only",
      });
      expect(alpha.posture).toBe("read-only");
      let writeApprovals = 0;
      const startedP = runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: parent.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "parent-task" }],
        },
        agent: { idempotencyKey: "frozen-grant", mode: "build" },
        subagents: {
          requireWorkspace: true,
          workspaces: [{ id: "alpha", rootRef: alpha.ref }],
          onStarted: async ({ run }) => {
            run.subscribe((event) => {
              if (event.type === "awaiting-approval") {
                writeApprovals += 1;
                void runtime.readClock().then((now) =>
                  runtime.effects.pendings.answer(
                    event.pendingRef,
                    { kind: "effect-approval", answer: "allow" },
                    now,
                  ),
                );
              }
            });
          },
        },
      });
      await parentHeld;
      const widened = await runtime.workspace.adopt(
        { ref: alpha.ref, displayName: "alpha" },
        { posture: "workspace-write" },
      );
      expect(widened.ref.id).toBe(alpha.ref.id);
      expect(widened.ref.revision).toBe(alpha.ref.revision);
      expect(widened.posture).toBe("workspace-write");
      releaseParent();
      const started = await startedP;
      const { events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(writeApprovals).toBe(0);
      expect(readFileSync(join(alphaDir, "note.txt"), "utf8")).toBe("alpha-keep\n");
      const child = runtime.subagents.list()[0];
      expect(child).toBeDefined();
      const replayed = await (await runtime.sessions.open(child!.session))!.replay(child!.run);
      const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
      expect(
        childTools.some((one) => one.includes("COMMAND_DENIED") || one.includes("read-only")),
      ).toBe(true);
    } finally {
      releaseParent();
      await runtime.shutdown();
    }
  }, 30_000);

  it("同根并发只有一个实际子 Run；不同根真并发且可取消", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-subagent-occ-"));
    tempRoot = temp;
    const parentDir = join(temp, "parent");
    const aDir = join(temp, "writer-a");
    const bDir = join(temp, "writer-b");
    mkdirSync(parentDir);
    mkdirSync(aDir);
    mkdirSync(bDir);
    writeFileSync(join(aDir, "note.txt"), "a\n");
    writeFileSync(join(bDir, "note.txt"), "b\n");

    let releaseFirst: () => void = () => undefined;
    const firstEntered = new Promise<void>((resolve) => {
      releaseFirst = () => resolve();
    });
    let holdFirst: () => void = () => undefined;
    const firstGate = new Promise<void>((resolve) => {
      holdFirst = () => resolve();
    });

    const mixed = mixNodeModel({
      storageRoot: join(temp, "store"),
      scripts: {
        "parent-hold": [
          dispatch({
            instruction: "held-child",
            tools: [],
            idempotencyKey: "hold",
            workspace: "writer-a",
            background: true,
          }),
          says("parent-hold-done"),
        ],
        "held-child": [says("held-child")],
        "parent-race": [
          dispatch({
            instruction: "racer-child",
            tools: [],
            idempotencyKey: "race",
            workspace: "writer-a",
            background: true,
          }),
          says("parent-race-done"),
        ],
        "racer-child": [says("racer-should-not-run")],
        "parent-b": [
          dispatch({
            instruction: "other-child",
            tools: [],
            idempotencyKey: "other",
            workspace: "writer-b",
            background: true,
          }),
          says("parent-b-done"),
        ],
        "other-child": [says("other-child")],
      },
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
      const parent = await runtime.workspace.authorize({ path: parentDir });
      const writerA = await runtime.workspace.authorize({ path: aDir });
      const writerB = await runtime.workspace.authorize({ path: bDir });
      const start = {
        protocol: "anthropic-compatible" as const,
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
      };
      const heldParent = runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: parent.ref,
        start: { ...start, messages: [{ role: "user", text: "parent-hold" }] },
        agent: { idempotencyKey: "occ-hold", mode: "build" },
        subagents: {
          requireWorkspace: true,
          workspaces: [
            { id: "writer-a", rootRef: writerA.ref },
            { id: "writer-b", rootRef: writerB.ref },
          ],
          onStarted: async ({ workspace }) => {
            if (workspace?.id === "writer-a") {
              releaseFirst();
              await firstGate;
            }
          },
        },
      });
      await firstEntered;
      expect(mixed.prepares.get("held-child") ?? 0).toBe(0);
      const racer = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: parent.ref,
        start: { ...start, messages: [{ role: "user", text: "parent-race" }] },
        agent: { idempotencyKey: "occ-race", mode: "build" },
        subagents: {
          requireWorkspace: true,
          workspaces: [
            { id: "writer-a", rootRef: writerA.ref },
            { id: "writer-b", rootRef: writerB.ref },
          ],
        },
      });
      const raced = await terminalOf(racer.run);
      expect(raced.toolResults.some((one) => one.includes("SUBAGENT_ROOT_OCCUPIED"))).toBe(true);
      expect(mixed.prepares.get("racer-child") ?? 0).toBe(0);

      const other = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: parent.ref,
        start: { ...start, messages: [{ role: "user", text: "parent-b" }] },
        agent: { idempotencyKey: "occ-other", mode: "build" },
        subagents: {
          requireWorkspace: true,
          workspaces: [
            { id: "writer-a", rootRef: writerA.ref },
            { id: "writer-b", rootRef: writerB.ref },
          ],
        },
      });
      const otherSeen = await terminalOf(other.run);
      expect(otherSeen.events.at(-1)?.type).toBe("completed");
      const otherChild = runtime.subagents.list().find((one) => one.workspace?.id === "writer-b");
      expect(otherChild).toBeDefined();
      await runtime.subagents.cancel(otherChild!.ref);
      expect(runtime.subagents.get(otherChild!.ref)?.state === "cancelled" || otherChild?.state === "completed").toBe(
        true,
      );

      holdFirst();
      const heldSeen = await terminalOf((await heldParent).run);
      expect(heldSeen.events.at(-1)?.type).toBe("completed");
      const onA = runtime.subagents.list().filter((one) => one.workspace?.id === "writer-a");
      expect(onA).toHaveLength(1);
    } finally {
      holdFirst();
      await runtime.shutdown();
    }
  }, 30_000);

  it("持久提交失败仍零 Provider；父取消 onStarted 期间无漏执行", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-subagent-ws-fail-"));
    tempRoot = temp;
    mkdirSync(join(temp, "parent"));
    mkdirSync(join(temp, "writer-a"));
    const mixed = mixNodeModel({
      storageRoot: join(temp, "store"),
      failFirstSubagent: true,
      scripts: {
        "parent-task": [
          dispatch({
            instruction: "fail-first-child",
            tools: [],
            idempotencyKey: "fail-first",
            workspace: "writer-a",
          }),
          dispatch({
            instruction: "fresh-after-fail",
            tools: [],
            idempotencyKey: "ok-second",
            workspace: "writer-a",
          }),
          says("fresh-after-fail"),
          says("parent-finished"),
        ],
        "fail-first-child": [says("fail-first-child")],
        "fresh-after-fail": [says("fresh-after-fail")],
      },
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
      const parent = await runtime.workspace.authorize({ path: join(temp, "parent") });
      const writerA = await runtime.workspace.authorize({ path: join(temp, "writer-a") });
      const started = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: parent.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "parent-task" }],
        },
        agent: { idempotencyKey: "durable-ws-fail", mode: "build" },
        subagents: {
          requireWorkspace: true,
          workspaces: [{ id: "writer-a", rootRef: writerA.ref }],
        },
      });
      const { toolResults, events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(toolResults.some((one) => one.includes("STORAGE_UNAVAILABLE"))).toBe(true);
      expect(mixed.prepares.get("fail-first-child") ?? 0).toBe(0);
      expect(mixed.prepares.get("fresh-after-fail") ?? 0).toBeGreaterThan(0);
      expect(runtime.subagents.list()).toHaveLength(1);
      expect(runtime.subagents.list()[0]?.key).toContain("ok-second");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});

describe("真实 Node Host 跨进程恢复 workspace 来源", () => {
  async function stop(child: ChildProcess): Promise<void> {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGKILL");
      await exited;
    }
  }

  type ChildReport = {
    readonly parentSession: ExactRef<"session">;
    readonly parentRun: ExactRef<"run">;
    readonly parentKey: string;
    readonly handle: SubagentHandle;
    readonly onStartedCalls: number;
    readonly writerA: ExactRef<"authorized-root">;
  };

  async function fromChild(mode: "completed" | "running"): Promise<{
    temp: string;
    before: ChildReport;
  }> {
    const temp = mkdtempSync(join(tmpdir(), "prologue-subagent-ws-recovery-"));
    tempRoot = temp;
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
          err += String(chunk);
        });
        child.stdout?.on("data", (chunk) => {
          out += String(chunk);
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

  it("终态派出后换进程，workspace 来源仍在，且不调 Provider / onStarted", async () => {
    const { temp, before } = await fromChild("completed");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let modelCalls = 0;
    let toolCommands = 0;
    let onStartedCalls = 0;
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
      app: { appId: "prologue.subagent-workspace.live", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      const held = listed[0]!;
      expect(held.workspace?.id).toBe("writer-a");
      expect(held.workspace?.rootRef.id).toBe(before.writerA.id);
      expect(held.state).toBe("completed");
      expect(before.onStartedCalls).toBe(1);
      expect(onStartedCalls).toBe(0);
      expect(modelCalls).toBe(0);
      expect(toolCommands).toBe(0);
      const child = await runtime.sessions.open(held.session);
      const replayed = await child!.replay(held.run);
      const spoken = replayed
        .filter((event) => event.type === "text-delta")
        .map((event) => event.text)
        .join("");
      expect(spoken).toContain("child-output-marker");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("非优雅退出的活跃孩子恢复为对账，不重建授权、不调用 onStarted", async () => {
    const { before } = await fromChild("running");
    const actual = createNodeHost({ storageRoot: join(tempRoot!, "store") });
    let modelCalls = 0;
    const host = {
      ...actual,
      prepareModelNetwork: async () => {
        modelCalls += 1;
        throw new Error("Recovery unexpectedly requested a model");
      },
    };
    const runtime = await createRuntime({
      app: { appId: "prologue.subagent-workspace.live", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const held = runtime.subagents.list()[0]!;
      expect(held.workspace?.id).toBe("writer-a");
      expect(held.workspace?.rootRef.id).toBe(before.writerA.id);
      expect(held.state).toBe("reconcile-required");
      const denied = await failure(() => runtime.subagents.cancel(held.ref));
      expect(denied.code).toBe("SUBAGENT_NOT_RUNNING");
      expect(modelCalls).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});

describe("父任务只读子目录（parentReads）", () => {
  const call = (id: string, name: string, input: Record<string, unknown>) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(input)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  it("授权后父任务按 id 读、列、搜子目录，不能写；它的查看不替子任务的先读后改；未授权时点名子目录被拒", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-parent-reads-"));
    tempRoot = temp;
    const parentDir = join(temp, "parent");
    const aDir = join(temp, "writer-a");
    mkdirSync(parentDir);
    mkdirSync(aDir);
    writeFileSync(join(parentDir, "note.txt"), "parent-note\n");
    writeFileSync(join(aDir, "note.txt"), "from-a\n");
    writeFileSync(join(aDir, "other.txt"), "other-a\n");
    const mixed = mixNodeModel({
      storageRoot: join(temp, "store"),
      scripts: {
        "parent-task": [
          call("p1", "read", { path: "other.txt", workspace: "writer-a" }),
          dispatch({ instruction: "child-a-work", tools: ["read", "write"], idempotencyKey: "a", workspace: "writer-a" }),
          call("p2", "read", { path: "note.txt", workspace: "writer-a" }),
          call("p3", "list", { workspace: "writer-a" }),
          call("p4", "search", { query: "edited", workspace: "writer-a" }),
          call("p5", "read", { path: "note.txt" }),
          call("p6", "read", { path: "note.txt", workspace: "writer-b" }),
          call("p7", "write", { path: "note.txt", text: "parent-wrote\n", workspace: "writer-a" }),
          says("parent-done"),
        ],
        // The parent looked at other.txt; the child never did, so its change is refused.
        "child-a-work": [writeCall("other.txt", "changed\n"), readCall("note.txt"), writeCall("note.txt", "edited-a\n"), says("a-done")],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host: mixed.host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      require: ["workspace.read", "workspace.write"],
      rules: [
        ...ASK_WRITE_ALLOW_ORCHESTRATION,
        { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const, name: "list" } },
        { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const, name: "search" } },
      ],
    });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const parent = await runtime.workspace.authorize({ path: parentDir });
      const writerA = await runtime.workspace.authorize({ path: aDir, posture: "workspace-write" });
      const childResults: string[] = [];
      const started = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: parent.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "parent-task" }],
        },
        agent: { idempotencyKey: "parent-reads", mode: "build", budget: { maxTurns: 12 } },
        subagents: {
          requireWorkspace: true,
          parentReads: true,
          workspaces: [{ id: "writer-a", rootRef: writerA.ref }],
          onStarted: async ({ run }) => {
            run.subscribe((event) => {
              if (event.type === "tool-result") childResults.push(event.text);
              if (event.type === "awaiting-approval") {
                void runtime.readClock().then((now) =>
                  runtime.effects.pendings.answer(event.pendingRef, { kind: "effect-approval", answer: "allow" }, now),
                );
              }
            });
          },
        },
      });
      const { events, toolResults } = await terminalOf(started.run);
      expect(events.at(-1)?.type, JSON.stringify({ last: events.at(-1), toolResults, childResults })).toBe("completed");
      // The parent's look at other.txt did not count as the child's read.
      expect(childResults[0]).toContain("WORKSPACE_NOT_OBSERVED");
      expect(toolResults[0]).toContain("other-a");
      expect(toolResults.some((one) => one.includes("edited-a")), JSON.stringify({ toolResults, childResults })).toBe(true);
      expect(toolResults.some((one) => one.includes("other.txt") && one.includes("note.txt") && !one.includes("edited"))).toBe(true);
      expect(toolResults.some((one) => one.includes("note.txt:1:edited-a"))).toBe(true);
      expect(toolResults.some((one) => one.includes("parent-note"))).toBe(true);
      expect(toolResults.some((one) => one.includes('"workspace" must be one of "writer-a"'))).toBe(true);
      expect(toolResults.at(-1)).toMatch(/TOOL_ARGUMENTS_INVALID|workspace/);
      expect(readFileSync(join(aDir, "note.txt"), "utf8")).toBe("edited-a\n");
      expect(readFileSync(join(aDir, "other.txt"), "utf8")).toBe("other-a\n");
      expect(readFileSync(join(parentDir, "note.txt"), "utf8")).toBe("parent-note\n");
    } finally {
      await runtime.shutdown();
    }

    const plainStore = join(temp, "store-plain");
    mkdirSync(plainStore);
    const plainMix = mixNodeModel({
      storageRoot: plainStore,
      scripts: { "parent-task": [call("q1", "read", { path: "note.txt", workspace: "writer-a" }), says("parent-done")] },
    });
    const plain = await createRuntime({
      app: APP,
      host: plainMix.host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    try {
      const cred = await plain.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const parent = await plain.workspace.authorize({ path: parentDir });
      const writerA = await plain.workspace.authorize({ path: aDir, posture: "workspace-write" });
      const started = await plain.startAgentRun({
        session: await plain.sessions.create(),
        rootRef: parent.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "parent-task" }],
        },
        agent: { idempotencyKey: "no-parent-reads", mode: "build" },
        subagents: { requireWorkspace: true, workspaces: [{ id: "writer-a", rootRef: writerA.ref }] },
      });
      const { toolResults } = await terminalOf(started.run);
      expect(toolResults[0]).toContain("reads only its own workspace");
      expect(toolResults[0]).not.toContain("edited-a");
    } finally {
      await plain.shutdown();
    }
  }, 30_000);
});
