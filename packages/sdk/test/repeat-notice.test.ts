import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { createRepeatWatch, DEFAULT_REPEAT_NOTICE_LIMITS } from "../src/agent/core/repeat-notice.js";
import { fingerprintText, mintRef } from "../src/kernel/core/index.js";
import { deserializeEvents, EXPORT_FORMAT_VERSION } from "../src/session/core/export.js";
import { isUnfinishedRun, readPersistedRun } from "../src/session/core/run-journal.js";
import { readLedger } from "../src/session/core/records.js";
import { readInputBook } from "../src/session/core/input-queue.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const LIMITS = { consecutiveErrors: 3, repeatedCalls: 3, repeatedText: 3 };

describe("重复提醒的计数", () => {
  it("同一工具同一参数连续失败到阈值提醒一次，之后从头数", () => {
    const watch = createRepeatWatch(LIMITS);
    for (let i = 0; i < 3; i += 1) watch.noteToolCall({ name: "test", args: '{"cmd":"npm test"}', ok: false });
    expect(watch.take()).toEqual({ kind: "repeated-calls", count: 3, tool: "test" });
    // 取走之后不刷屏：同一段不会马上再报一次（连续失败那一档也一起清了）。
    expect(watch.take()).toBeUndefined();
    watch.noteToolCall({ name: "test", args: '{"cmd":"npm test"}', ok: false });
    watch.noteToolCall({ name: "test", args: '{"cmd":"npm test"}', ok: false });
    expect(watch.take()).toBeUndefined();
    watch.noteToolCall({ name: "test", args: '{"cmd":"npm test"}', ok: false });
    expect(watch.take()?.kind).toBe("repeated-calls");
  });

  it("换了参数不算重复调用，但连续失败照样数", () => {
    const watch = createRepeatWatch(LIMITS);
    for (const path of ["a", "b", "c"]) watch.noteToolCall({ name: "read", args: `{"path":"${path}"}`, ok: false });
    expect(watch.take()).toEqual({ kind: "repeated-errors", count: 3, tool: "read" });
  });

  it("成功一次、人给新指示都清零", () => {
    const watch = createRepeatWatch(LIMITS);
    watch.noteToolCall({ name: "read", args: "{}", ok: false });
    watch.noteToolCall({ name: "read", args: "{}", ok: false });
    watch.noteToolCall({ name: "read", args: "{}", ok: true });
    watch.noteToolCall({ name: "read", args: "{}", ok: false });
    watch.noteToolCall({ name: "read", args: "{}", ok: false });
    expect(watch.take()).toBeUndefined();
    watch.noteNewInstruction();
    watch.noteToolCall({ name: "read", args: "{}", ok: false });
    expect(watch.take()).toBeUndefined();
  });

  it("同一段文本重复到阈值提醒；空文本不算", () => {
    const watch = createRepeatWatch(LIMITS);
    for (let i = 0; i < 5; i += 1) watch.noteText("   ");
    expect(watch.take()).toBeUndefined();
    for (let i = 0; i < 3; i += 1) watch.noteText("I will now read the file.");
    expect(watch.take()).toEqual({ kind: "repeated-text", count: 3 });
  });

  it("某一类设成 Infinity 就不提醒那一类", () => {
    const watch = createRepeatWatch({ ...DEFAULT_REPEAT_NOTICE_LIMITS, repeatedCalls: Infinity, consecutiveErrors: Infinity });
    for (let i = 0; i < 50; i += 1) watch.noteToolCall({ name: "read", args: "{}", ok: false });
    expect(watch.take()).toBeUndefined();
  });
});

const failingRead = (id: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"read","arguments":"{\\"path\\":\\"missing.ts\\"}"}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});
const says = (text: string) => ({
  frames: [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"],
});

describe("循环里的重复提醒", () => {
  it("同样的失败调用连着来：只提醒，不停 Run；模型下一次请求里看得见那句事实", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const turns = [...Array.from({ length: 7 }, (_, i) => failingRead(`c${i}`)), says("I changed approach; done.")];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: { turns }, files: {} }, probe),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      config: { agent: { repeatNotice: LIMITS } },
    });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "read it" }],
      },
      agent: { idempotencyKey: `rn-${Math.random()}`.replace(".", "-"), mode: "plan", budget: { maxTurns: 20 } },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled" || event.type === "tripped") resolve();
      });
    });

    expect(run.state).toBe("completed");
    const notices = seen.filter((one): one is Extract<ModelEvent, { type: "repeat-noticed" }> => one.type === "repeat-noticed");
    // 7 次同样的失败、阈值 3：第 3 次之后提醒一次，再连着 3 次之后再提醒一次——不是每轮都报。
    expect(notices).toEqual([
      { type: "repeat-noticed", kind: "repeated-calls", count: 3, tool: "read" },
      { type: "repeat-noticed", kind: "repeated-calls", count: 3, tool: "read" },
    ]);
    // 事件里没有参数正文。
    expect(JSON.stringify(notices)).not.toContain("missing.ts");
    const bodies = probe.bodies ?? [];
    const noted = bodies.map((body) => body.includes("was called with the same arguments 3 times in a row"));
    // 第 4 次请求（第 3 次失败之后）才第一次带上那句话。
    expect(noted.slice(0, 3)).toEqual([false, false, false]);
    expect(noted[3]).toBe(true);
    // 那句话不叫它停。
    expect(bodies[3]).toContain("The run has not been stopped.");
    await runtime.shutdown();
  }, 15_000);
});

// ── 旧盘：D-32 之前落下的 `circuit-tripped` ──────────────────────────────

const OLD_TRIP = { type: "circuit-tripped", reason: "repeated-calls", count: 4, why: "the same call was made 4 times in a row; this run stopped going in circles." };
const OLD_LEDGER = JSON.stringify({
  formatVersion: EXPORT_FORMAT_VERSION,
  events: [{ type: "prompt", role: "user", text: "read it", atMs: 1 }, OLD_TRIP],
});

/** 只够读的那一小块存储：一条记录、一份密文。 */
function oldStore(record: { kind: string; id: string; metadata: Record<string, unknown> }, body: string) {
  return {
    get: async (key: { kind: string; id: string }) =>
      key.kind === record.kind && key.id === record.id ? { ...record, version: 1, tombstoned: false } : undefined,
    readSecure: async () => new TextEncoder().encode(body),
  } as never;
}

describe("旧账里的熔断终态照常读", () => {
  it("落盘状态 circuit-tripped 按 failed 认，不列成未结束", () => {
    const held = readPersistedRun({ sessionId: "s1", runId: "r1", state: "circuit-tripped", startedAtMs: 1 });
    expect(held?.state).toBe("failed");
    expect(isUnfinishedRun(held!)).toBe(false);
  });

  it("旧事件账回放出来是 failed（RUN_INTERRUPTED）终态", async () => {
    const events = deserializeEvents(OLD_LEDGER);
    expect(events.map((one) => one.type)).toEqual(["prompt", "failed"]);
    expect((events[1] as Extract<ModelEvent, { type: "failed" }>).error.code).toBe("RUN_INTERRUPTED");
    const replayed = await readLedger(
      oldStore({ kind: "runs", id: "s1.r1", metadata: { sessionId: "s1", runId: "r1", state: "circuit-tripped" } }, OLD_LEDGER),
      "s1",
      "r1",
    );
    expect(replayed?.at(-1)?.type).toBe("failed");
  });

  it("会话排队里记着「上一跑熔断结束」的那条照常读", async () => {
    const book = JSON.stringify({
      formatVersion: 2,
      inputRecords: [{ id: "i1", state: "queued", text: "next", source: "person", atMs: 2, from: { run: "r1", applied: false, endedBy: { state: "circuit-tripped" } } }],
    });
    const read = await readInputBook(oldStore({ kind: "inputs", id: "s1", metadata: { sessionId: "s1", carry: "ask" } }, book), "s1");
    expect(read.records[0]).toMatchObject({ from: { endedBy: { state: "failed" } } });
  });

  it("旧导出包照常导入，熔断那一跑落成失败", async () => {
    const body = { formatVersion: EXPORT_FORMAT_VERSION, sessionId: "old-session", runs: [{ runId: "r1", events: JSON.parse(OLD_LEDGER).events }] };
    const pack = { ...body, digest: fingerprintText(JSON.stringify(body)) };
    const runtime = await createRuntime({ app: APP, host: createMemoryHost({ files: {} }), require: ["storage"] });
    const imported = await runtime.sessions.import(pack);
    const replayed = await imported.replay(mintRef("run", "r1"));
    expect(replayed.at(-1)?.type).toBe("failed");
    // 导进来之后再导出去也是现役那一份。
    const again = await imported.exportPackage();
    expect(again.runs[0]?.events.map((one) => one.type)).toEqual(["prompt", "failed"]);
    await runtime.shutdown();
  });
});
