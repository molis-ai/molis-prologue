import { describe, expect, it } from "vitest";
import {
  createLineExporter,
  createRuntime,
  isTerminalEventType,
  redactAuditEntry,
  type AuditEntry,
  type AuditExporter,
  type ModelEvent,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const says = (text: string) => ({ frames: [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"] });
const readCall = {
  frames: [
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

async function runOnce(exporter?: AuditExporter) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ script: { turns: [readCall, says("done")] }, files: { "a.ts": "一\n" } }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(exporter === undefined ? {} : { slots: { exporter: { implementation: "test-exporter", version: "1", impl: exporter } } }),
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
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
    agent: { idempotencyKey: `exp-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  const end = await new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => {
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
  await tick();
  return { runtime, end };
}

describe("送出前再脱敏", () => {
  it("绝对路径与密钥样式一律打码；原条目不改", () => {
    const entry: AuditEntry = {
      kind: "ledger-write-failed",
      seq: 3,
      detail: "EACCES /Users/me/proj/.prologue/x.json and C:\\Users\\me\\y token sk-abcdefghijklmnop Bearer eyJhbGciOi.ab_cd",
      code: "STORAGE_WRITE_FAILED",
    };
    const out = redactAuditEntry(entry);
    expect(out.detail).not.toContain("/Users/");
    expect(out.detail).not.toContain("C:\\");
    expect(out.detail).not.toContain("sk-abcdef");
    expect(out.detail).not.toContain("eyJhbGci");
    expect(out.detail).toContain("[redacted-path]");
    expect(out.detail).toContain("[redacted-secret]");
    expect(entry.detail).toContain("/Users/me");
    expect(redactAuditEntry({ kind: "prompt", seq: 1 })).toEqual({ kind: "prompt", seq: 1 });
  });
});

describe("exporter 槽", () => {
  it("不装：装配回执说 unavailable，一次都不调", async () => {
    const { runtime } = await runOnce();
    expect(runtime.assembly.slots.exporter.state).toBe("unavailable");
    expect(runtime.ledgerFailures).toEqual([]);
    await runtime.shutdown();
  });

  it("装了：这一跑的脱敏时间线按 seq 有序成批送到，只是投影不是事件账", async () => {
    const batches: (readonly AuditEntry[])[] = [];
    const { runtime, end } = await runOnce({ export: (entries) => void batches.push(entries) });
    expect(end.type).toBe("completed");
    expect(runtime.assembly.slots.exporter.state).toBe("ready");
    const all = batches.flat();
    const kinds = all.map((one) => one.kind);
    expect(kinds[0]).toBe("run-started");
    expect(kinds).toContain("tool-activity");
    expect(kinds.at(-1)).toBe("run-completed");
    // seq 严格递增；每批不空。
    expect(all.every((one, i) => i === 0 || one.seq > all[i - 1]!.seq)).toBe(true);
    expect(batches.every((one) => one.length > 0)).toBe(true);
    // 投影里没有正文：prompt / text 只记「有」，工具只记名字。
    expect(all.every((one) => (one.detail ?? "").length <= 220)).toBe(true);
    expect(all.some((one) => (one.detail ?? "").includes("一"))).toBe(false);
    await runtime.shutdown();
  });

  it("exporter 炸了：跑照常完成，账上一条 exporter-failed，那一条自己不再导出，下一批照送", async () => {
    let calls = 0;
    const got: AuditEntry[] = [];
    const { runtime, end } = await runOnce({
      export: (entries) => {
        calls += 1;
        if (calls === 1) throw new Error("collector down");
        got.push(...entries);
      },
    });
    expect(end.type).toBe("completed");
    expect(runtime.ledgerFailures.map((one) => one.kind)).toEqual(["exporter-failed"]);
    expect(calls).toBeGreaterThan(1);
    expect(got.some((one) => one.kind === "exporter-failed")).toBe(false);
    await runtime.shutdown();
  });
});

describe("Runtime 自身的失败记录也走同一条出口，而且送出前脱敏", () => {
  it("通知 sink 抛了带裸路径和密钥样式的错：exporter 收到的 notify-failed 已经打码", async () => {
    const got: AuditEntry[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: { turns: [says("done")] } }),
      preset: "local-agent",
      network: { model: true },
      config: { delivery: { notify: "always" } },
      onRunSettled: () => {
        throw new Error("cannot reach /Users/me/hooks/notify.sh with sk-abcdefghijklmnop");
      },
      slots: { exporter: { implementation: "test-exporter", version: "1", impl: { export: (entries) => void got.push(...entries) } } },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: `exp-notify-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (isTerminalEventType(event.type)) resolve();
      });
    });
    await tick();
    const failed = got.filter((one) => one.kind === "notify-failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]?.detail).not.toContain("/Users/");
    expect(failed[0]?.detail).not.toContain("sk-abcdef");
    expect(failed[0]?.detail).toContain("[redacted-path]");
    expect(failed[0]?.detail).toContain("[redacted-secret]");
    await runtime.shutdown();
  });
});

describe("内置的 JSON Lines exporter", () => {
  it("一行一条、带换行、超长截断并标明；I/O 全在 emit 里", async () => {
    const lines: string[] = [];
    const exporter = createLineExporter({ emit: (text) => void lines.push(text), maxLineChars: 60 });
    await exporter.export([
      { kind: "run-started", seq: 1 },
      { kind: "tool-activity", seq: 2, detail: "x".repeat(200) },
    ]);
    await exporter.export([]);
    expect(lines).toHaveLength(1);
    const [first, second, rest] = lines[0]!.split("\n");
    expect(JSON.parse(first!)).toEqual({ kind: "run-started", seq: 1 });
    expect(second!.endsWith("…(truncated)")).toBe(true);
    expect(rest).toBe("");
  });
});
