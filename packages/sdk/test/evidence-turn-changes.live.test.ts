import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, isTerminalEventType, type ModelEvent, type PrologueHost, type Runtime } from "../src/index.js";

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
const says = (text: string) => [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];
const writes = [
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"write","arguments":${JSON.stringify(
    JSON.stringify({ path: "src/a.ts", text: "export const a = 1;\n" }),
  )}}},{"index":1,"id":"c2","function":{"name":"write","arguments":${JSON.stringify(JSON.stringify({ path: "README.md", text: "# hi\n" }))}}}]}}]}\n`,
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

describe("Turn 级变更摘要（真实 Node Host、真文件）", () => {
  it("写两个真文件：事件里的摘要等于盘上文件的 SHA-256，字节数等于文件大小", async () => {
    const project = temp("turn-proj-");
    const host = scriptedNodeHost(temp("turn-store-"), [writes, says("done")]);
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
    });
    runtimes.push(runtime);
    const grant = await runtime.workspace.authorize({ path: project });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "write two files" }],
      },
      agent: { idempotencyKey: `turn-live-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (isTerminalEventType(event.type)) resolve(event);
      });
    });
    expect(end.type).toBe("completed");
    const turns = seen.filter((one): one is Extract<ModelEvent, { type: "turn-changes" }> => one.type === "turn-changes");
    expect(turns).toHaveLength(1);
    expect(turns[0]!.changes.map((one) => one.path).sort()).toEqual(["README.md", "src/a.ts"]);
    for (const change of turns[0]!.changes) {
      const bytes = readFileSync(join(project, change.path));
      expect(change.byteLength).toBe(bytes.byteLength);
      expect(change.digest).toBe(createHash("sha256").update(bytes).digest("hex"));
    }
  }, 30_000);
});
