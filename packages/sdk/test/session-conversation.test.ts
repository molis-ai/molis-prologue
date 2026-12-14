import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import {
  type ModelEvent,
  type PrologueError,
  type Run,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
  type MemoryHostScript,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const OTHER = { appId: "someone.else", appVersion: "0.1.0" };

function says(text: string) {
  return {
    frames: [
      `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
      "data: [DONE]\n",
    ],
  };
}

function terminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled" || event.type === "tripped") {
        resolve(event);
      }
    });
  });
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function agentRuntime(
  script: MemoryHostScript,
  probe: MemoryHostPrepareProbe = {},
  app = APP,
) {
  const host = createMemoryHost(
    {
      script,
      files: { "a.ts": "export const a = 1;\n" },
    },
    probe,
  );
  const runtime = await openForInspection({
    app,
    host,
    preset: "local-agent",
    network: { model: true },
  });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { host, runtime, credentialRef: written.ref, grant, probe };
}

describe("Session.conversation 投影", () => {
  it("新 Session 的历史是空的，不是假的「没有」", async () => {
    const { runtime } = await agentRuntime({ turns: [says("unused")] });
    const session = await runtime.sessions.create();
    const conversation = await session.conversation();
    expect(conversation.sessionRef.id).toBe(session.ref.id);
    expect(conversation.turns).toEqual([]);
  });

  it("未知会话打不开，不返回假的空历史", async () => {
    const { runtime } = await agentRuntime({ turns: [says("unused")] });
    expect(
      await runtime.sessions.open({ kind: "session", id: "missing-session", revision: 0 }),
    ).toBeUndefined();
  });

  it("已提交轮投影出用户原文、模型正文和终态，不含 system / 推理；工具在有序条目里", async () => {
    const { runtime, credentialRef, grant } = await agentRuntime({
      turns: [
        {
          frames: [
            'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
            "data: [DONE]\n",
          ],
        },
        {
          frames: [
            'data: {"choices":[{"index":0,"delta":{"reasoning_content":"hidden-thought"}}]}\n',
            `data: {"choices":[{"index":0,"delta":{"content":"TOKEN-BETA"}}]}\n`,
            "data: [DONE]\n",
          ],
        },
      ],
    });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef,
        messages: [{ role: "user", text: "TOKEN-ALPHA" }],
      },
      agent: { idempotencyKey: "conv-1", mode: "plan" },
    });
    expect((await terminal(run)).type).toBe("completed");
    const conversation = await session.conversation();
    expect(conversation.turns).toHaveLength(1);
    const turn = conversation.turns[0];
    expect(turn?.state).toBe("completed");
    expect(turn?.user.map((one) => one.text)).toEqual(["TOKEN-ALPHA"]);
    expect(turn?.assistant).toBe("TOKEN-BETA");
    expect(JSON.stringify(turn?.user)).not.toContain("hidden-thought");
    expect(JSON.stringify(turn?.assistant)).not.toContain("hidden-thought");
    expect(JSON.stringify(turn?.entries)).not.toContain("hidden-thought");
    expect(turn?.user.some((one) => one.text.includes("You inspect a local project"))).toBe(false);
    expect(turn?.entries.some((entry) => entry.kind === "user" && entry.text === "TOKEN-ALPHA")).toBe(true);
    expect(turn?.entries.some((entry) => entry.kind === "tool-call" && entry.name === "read" && entry.callId === "c1")).toBe(true);
    expect(turn?.entries.some((entry) => entry.kind === "assistant" && entry.text === "TOKEN-BETA")).toBe(true);
    const replayed = await session.replay(turn!.runRef);
    expect(replayed.some((event) => event.type === "tool-call")).toBe(true);
    expect(replayed.some((event) => event.type === "reasoning-delta")).toBe(true);
  });

  it("取消轮保留用户输入和明确终态，不包装成完整答案", async () => {
    const { runtime, credentialRef, grant } = await agentRuntime({ hang: true });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef,
        messages: [{ role: "user", text: "TOKEN-CANCEL" }],
      },
      agent: { idempotencyKey: "conv-cancel", mode: "plan" },
    });
    await run.cancel();
    expect((await terminal(run)).type).toBe("cancelled");
    const conversation = await session.conversation();
    expect(conversation.turns).toHaveLength(1);
    expect(conversation.turns[0]?.state).toBe("cancelled");
    expect(conversation.turns[0]?.user.map((one) => one.text)).toEqual(["TOKEN-CANCEL"]);
    expect(conversation.turns[0]?.assistant).toBeUndefined();
  });

  it("失败轮的部分输出可读，终态是失败", async () => {
    const { runtime, credentialRef, grant } = await agentRuntime({
      fail: { code: "MODEL_HTTP_ERROR", message: "provider failed" },
      failTimes: 1,
      failAfterFrames: 1,
      frames: ['data: {"choices":[{"index":0,"delta":{"content":"PARTIAL-OMEGA"}}]}\n'],
    });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef,
        messages: [{ role: "user", text: "TOKEN-FAIL" }],
      },
      agent: { idempotencyKey: "conv-fail", mode: "plan" },
    });
    expect((await terminal(run)).type).toBe("failed");
    const conversation = await session.conversation();
    expect(conversation.turns[0]?.state).toBe("failed");
    expect(conversation.turns[0]?.user.map((one) => one.text)).toEqual(["TOKEN-FAIL"]);
    expect(conversation.turns[0]?.assistant).toBe("PARTIAL-OMEGA");
  });

  it("提交失败不能当成空历史", async () => {
    const { host, runtime, credentialRef, grant } = await agentRuntime({ turns: [says("TOKEN-BETA")] });
    const original = host.storage.commit.bind(host.storage);
    host.storage.commit = async (input) => {
      if ((String(input.kind).endsWith("~runs") || input.kind === "runs") && input.secureBody !== undefined) {
        const parsed = JSON.parse(new TextDecoder().decode(input.secureBody)) as { events?: unknown };
        const events = parsed?.events;
        if (
          Array.isArray(events) &&
          events.some(
            (event) =>
              event !== null &&
              typeof event === "object" &&
              "type" in event &&
              (event.type === "completed" ||
                event.type === "failed" ||
                event.type === "cancelled" ||
                event.type === "tripped"),
          )
        ) {
          throw Object.assign(new Error("disk full"), { code: "STORAGE_UNAVAILABLE" });
        }
      }
      return original(input);
    };
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef,
        messages: [{ role: "user", text: "TOKEN-ALPHA" }],
      },
      agent: { idempotencyKey: "conv-commit-fail", mode: "plan" },
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Run did not finish internally")), 10_000);
      const check = (): void => {
        if (run.state !== "prepared" && run.state !== "running") {
          clearTimeout(timer);
          resolve();
          return;
        }
        setTimeout(check, 5);
      };
      check();
    });
    const error = await failure(() => session.conversation());
    expect(error.code).toBe("SESSION_LEDGER_COMMIT_FAILED");
    expect(await session.terminalRuns()).toEqual([]);
  });

  it("目录里有 Run 但账读不到，不发明空历史", async () => {
    const { runtime, credentialRef, grant } = await agentRuntime({ turns: [says("TOKEN-BETA")] });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef,
        messages: [{ role: "user", text: "TOKEN-ALPHA" }],
      },
      agent: { idempotencyKey: "conv-missing", mode: "plan" },
    });
    await terminal(run);
    await session.conversation();
    const [runRef] = await session.terminalRuns();
    const id = `${session.ref.id}.${runRef!.id}`;
    const record = await hostRows(runtime).get({ kind: "runs", id });
    expect(record).toBeDefined();
    await hostRows(runtime).remove({ kind: "runs", id, expectedVersion: record!.version });
    await hostRows(runtime).purge({ kind: "runs", id });
    const reopened = await runtime.sessions.open(session.ref);
    expect(reopened).toBeDefined();
    const error = await failure(() => reopened!.conversation());
    expect(error.code).toBe("SESSION_HISTORY_UNAVAILABLE");
  });

  it("异应用打不开别人的 Session，读不到对话", async () => {
    const host = createMemoryHost({ script: { turns: [says("TOKEN-BETA")] } });
    const mine = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    const theirs = await openForInspection({
      app: OTHER,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    const written = await mine.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await mine.workspace.authorize({ path: "/project" });
    const session = await mine.sessions.create();
    const { run } = await mine.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "TOKEN-ALPHA" }],
      },
      agent: { idempotencyKey: "conv-iso", mode: "plan" },
    });
    await terminal(run);
    await session.conversation();
    expect(await theirs.sessions.open(session.ref)).toBeUndefined();
  });
});
