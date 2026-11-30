import { appendFile } from "node:fs/promises";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createLineExporter, createRuntime, isTerminalEventType, type AuditEntry, type ModelEvent, type PrologueHost, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const dirs: string[] = [];
const runtimes: Runtime[] = [];
afterEach(async () => {
  while (runtimes.length > 0) await runtimes.pop()?.shutdown().catch(() => undefined);
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});
const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
const says = (text: string) => [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];
const readCall = [
  'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"notes.md\\"}"}}]}}]}\n',
  "data: [DONE]\n",
];

function scriptedNodeHost(storageRoot: string, turns: readonly (readonly string[])[]) {
  const node = createNodeHost({ storageRoot });
  let next = 0;
  let turn = 0;
  const host: PrologueHost = {
    ...node,
    async prepareModelNetwork() {
      return { id: `scripted-${(next += 1)}` };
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
  return host;
}

describe("exporter 槽（真实 Node Host、真文件）", () => {
  it("内置 JSONL exporter 经 App 的 emit 追加到真文件：每行可解析、按 seq 有序、没有裸路径", async () => {
    const project = temp("exp-proj-");
    const out = join(temp("exp-out-"), "audit.jsonl");
    const runtime = await createRuntime({
      app: APP,
      host: scriptedNodeHost(temp("exp-store-"), [readCall, says("done")]),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      slots: {
        exporter: {
          implementation: "jsonl-file",
          version: "1",
          // I/O 是 App 的：SDK 只交序列化好的行。
          impl: createLineExporter({ emit: (lines) => appendFile(out, lines, "utf8") }),
        },
      },
    });
    runtimes.push(runtime);
    const grant = await runtime.workspace.authorize({ path: project });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "read the notes" }],
      },
      agent: { idempotencyKey: `exp-live-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        if (isTerminalEventType(event.type)) resolve(event);
      });
    });
    expect(end.type).toBe("completed");
    /*
     * The terminal event only queues the last batch: export is batched and async, and `emit` is the App's own I/O, so
     * the append can still be in flight when the run ends. Shutdown is where the Runtime drains every queued batch and
     * waits for the App's emit to finish; read the file after that, not after a guess at how long a write takes.
     */
    await runtime.shutdown();
    const text = readFileSync(out, "utf8");
    const entries = text.trim().split("\n").map((line) => JSON.parse(line) as AuditEntry);
    expect(entries[0]?.kind).toBe("run-started");
    // 终态之后账上还会来用量入账一类的事件，投影照实标 unknown——所以只钉「有」不钉「最后一条」。
    expect(entries.some((one) => one.kind === "run-completed")).toBe(true);
    expect(entries.every((one, i) => i === 0 || one.seq > entries[i - 1]!.seq)).toBe(true);
    expect(text).not.toContain("/Users/");
    expect(text).not.toContain(project);
    expect(text).not.toContain("sk-x");
    expect(runtime.ledgerFailures).toEqual([]);
  }, 30_000);
});
