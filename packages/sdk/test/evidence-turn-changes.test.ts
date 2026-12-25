import { describe, expect, it } from "vitest";
import { createEvidenceLedger } from "./support/owners.js";
import {  createRuntime, isTerminalEventType, type ModelEvent } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const says = (text: string) => ({
  frames: [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"],
});
const calls = (entries: readonly { id: string; name: string; args: unknown }[]) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[${entries
      .map((one, index) => `{"index":${index},"id":"${one.id}","function":{"name":"${one.name}","arguments":${JSON.stringify(JSON.stringify(one.args))}}}`)
      .join(",")}]}}]}\n`,
    "data: [DONE]\n",
  ],
});
const receipt = (path: string, n: number) => ({ path, byteLength: n, checkpointId: `cp-${path}`, digest: `d-${path}` });

describe("证据账的按轮游标", () => {
  it("取走即清；整跑的清单不受影响；每条带摘要", () => {
    const ledger = createEvidenceLedger();
    ledger.noteChange(receipt("a.ts", 3));
    ledger.noteChange(receipt("b.ts", 4));
    expect(ledger.takeTurnChanges().map((one) => one.path)).toEqual(["a.ts", "b.ts"]);
    expect(ledger.takeTurnChanges()).toEqual([]);
    ledger.noteChange(receipt("c.ts", 5));
    const third = ledger.takeTurnChanges();
    expect(third).toEqual([{ path: "c.ts", byteLength: 5, checkpointId: "cp-c.ts", digest: "d-c.ts" }]);
    expect(ledger.changesSoFar().map((one) => one.path)).toEqual(["a.ts", "b.ts", "c.ts"]);
    expect(ledger.settle(["changed-files"]).changes).toHaveLength(3);
  });
});

describe("每轮工具批次跑完发 turn-changes", () => {
  it("写两个文件的那一轮一条带两项；只读的一轮不发；再写一轮再发一条；回放得出", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            calls([
              { id: "c1", name: "write", args: { path: "a.ts", text: "export const a = 1;\n" } },
              { id: "c2", name: "write", args: { path: "b.ts", text: "export const b = 2;\n" } },
            ]),
            calls([{ id: "c3", name: "read", args: { path: "a.ts" } }]),
            calls([{ id: "c4", name: "edit", args: { path: "a.ts", find: "1", replace: "3" } }]),
            says("done"),
          ].map((one) => ({ frames: [...one.frames] })),
        },
        files: {},
      }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const session = await runtime.sessions.create();
    const seen: ModelEvent[] = [];
    const { run, evidence } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "make two files" }],
      },
      agent: { idempotencyKey: `turn-changes-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (isTerminalEventType(event.type)) resolve(event);
      });
    });
    expect(end.type).toBe("completed");
    const turns = seen.filter((one): one is Extract<ModelEvent, { type: "turn-changes" }> => one.type === "turn-changes");
    expect(turns.map((one) => one.turn)).toEqual([0, 2]);
    expect(turns[0]!.changes.map((one) => one.path).sort()).toEqual(["a.ts", "b.ts"]);
    expect(turns[1]!.changes.map((one) => one.path)).toEqual(["a.ts"]);
    // 摘要和字节数来自回执，不是模型的话。
    for (const change of [...turns[0]!.changes, ...turns[1]!.changes]) {
      expect(change.digest).toMatch(/^[0-9a-f]{64}$/);
      expect(change.byteLength).toBeGreaterThan(0);
      expect(change.checkpointId.length).toBeGreaterThan(0);
    }
    expect(evidence.changesSoFar()).toHaveLength(3);
    // 在事件账上：回放得出同样三项。
    const replayed = await session.replay(run.ref);
    expect(replayed.filter((one) => one.type === "turn-changes")).toHaveLength(2);
    await runtime.shutdown();
  });
});
