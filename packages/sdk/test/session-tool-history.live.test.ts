import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  type ModelEvent,
  type PrologueHost,
  type Run,
} from "../src/index.js";

const MINE = { appId: "prologue.harness", appVersion: "0.1.0" };

function says(text: string) {
  return [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ];
}

function readCall(id: string, path: string) {
  return [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":${JSON.stringify(id)},"function":{"name":"read","arguments":${JSON.stringify(JSON.stringify({ path }))}}}]}}]}\n`,
    "data: [DONE]\n",
  ];
}

function dialogue(body: string | undefined): { role: string; content: string }[] {
  if (body === undefined) {
    return [];
  }
  const parsed = JSON.parse(body) as { messages?: { role?: unknown; content?: unknown }[] };
  const out: { role: string; content: string }[] = [];
  for (const message of parsed.messages ?? []) {
    if (message.role === "user" || message.role === "assistant") {
      out.push({
        role: message.role,
        content: typeof message.content === "string" ? message.content : "",
      });
    }
  }
  return out;
}

function spoken(body: string | undefined): { role: string; content: string }[] {
  return dialogue(body).filter((row) => !row.content.startsWith("[historical "));
}

function historicalFacts(body: string | undefined): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const row of dialogue(body)) {
    const match = /^\[historical (\S+) (\S+)\]\n([\s\S]*)$/.exec(row.content);
    if (match?.[3] === undefined) {
      continue;
    }
    out.push(JSON.parse(match[3]) as Record<string, unknown>);
  }
  return out;
}

function nativePendingTools(body: string | undefined): boolean {
  if (body === undefined) {
    return false;
  }
  const parsed = JSON.parse(body) as {
    messages?: { role?: unknown; tool_calls?: unknown }[];
  };
  return (parsed.messages ?? []).some((message) => message.role === "tool" || message.tool_calls !== undefined);
}

function terminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

function isUserPrompt(
  event: ModelEvent,
): event is Extract<ModelEvent, { type: "prompt" }> & { readonly role: "user" } {
  return event.type === "prompt" && event.role === "user";
}

function scriptedNodeHost(
  storageRoot: string,
  frames: readonly (readonly string[])[],
  probe: { bodies?: string[]; prepareCount?: number; bodyText?: string },
): PrologueHost {
  const node = createNodeHost({ storageRoot });
  let turn = 0;
  let next = 1;
  return {
    ...node,
    async prepareModelNetwork(input) {
      const bodyText = new TextDecoder().decode(input.body);
      probe.bodyText = bodyText;
      probe.bodies = [...(probe.bodies ?? []), bodyText];
      probe.prepareCount = (probe.prepareCount ?? 0) + 1;
      return { id: `scripted-${next++}` };
    },
    async executeModelNetwork(input) {
      const current = frames[turn] ?? [];
      turn += 1;
      for (const frame of current) {
        input.onFrame(frame);
      }
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
    async inspectModelNetwork() {
      return { status: "completed", dispatched: true, retryable: false, retryAfterMs: undefined };
    },
  };
}

let store: string;
let project: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "prologue-tool-hist-store-"));
  project = mkdtempSync(join(tmpdir(), "prologue-tool-hist-proj-"));
  writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
});

afterEach(() => {
  rmSync(store, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
});

describe("真实 Node Host 磁盘上的工具事实续聊", () => {
  it("关 Runtime 再打开同一 Session，下一请求仍含工具事实且不重放执行", async () => {
    const probe: { bodies?: string[]; prepareCount?: number; bodyText?: string } = {};
    const firstHost = scriptedNodeHost(
      store,
      [readCall("c-live", "a.ts"), says("TOKEN-BETA"), says("TOKEN-DELTA")],
      probe,
    );
    const first = await createRuntime({
      app: MINE,
      host: firstHost,
      preset: "local-agent",
      network: { model: true },
    });
    const written = await first.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await first.workspace.authorize({ path: project });
    const session = await first.sessions.create();
    const started = await first.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "TOKEN-ALPHA" }],
      },
      agent: { idempotencyKey: "live-tool-1", mode: "plan" },
    });
    expect((await terminal(started.run)).type).toBe("completed");
    const persisted = await session.conversation();
    expect(persisted.turns[0]?.entries.some((entry) => entry.kind === "tool-call" && entry.callId === "c-live")).toBe(
      true,
    );
    const before = readFileSync(join(project, "a.ts"), "utf8");
    const sessionRef = session.ref;
    await first.shutdown();

    const secondProbe: { bodies?: string[]; prepareCount?: number; bodyText?: string } = {};
    const secondHost = scriptedNodeHost(store, [says("TOKEN-DELTA")], secondProbe);
    const second = await createRuntime({
      app: MINE,
      host: secondHost,
      preset: "local-agent",
      network: { model: true },
    });
    const reopened = await second.sessions.open(sessionRef);
    expect(reopened).toBeDefined();
    const credential = await second.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const root = await second.workspace.authorize({ path: project });
    const continuedEvents: ModelEvent[] = [];
    const continued = await second.startAgentRun({
      session: reopened!,
      rootRef: root.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: credential.ref,
        messages: [{ role: "user", text: "TOKEN-GAMMA" }],
      },
      agent: { idempotencyKey: "live-tool-2", mode: "plan" },
      history: "session",
    });
    continued.run.subscribe((event) => continuedEvents.push(event));
    expect((await terminal(continued.run)).type).toBe("completed");
    expect(secondProbe.prepareCount).toBe(1);
    expect(nativePendingTools(secondProbe.bodies?.[0])).toBe(false);
    expect(spoken(secondProbe.bodies?.[0])).toEqual([
      { role: "user", content: "TOKEN-ALPHA" },
      { role: "assistant", content: "TOKEN-BETA" },
      { role: "user", content: "TOKEN-GAMMA" },
    ]);
    expect(
      historicalFacts(secondProbe.bodies?.[0]).some(
        (fact) => fact.kind === "tool-call" && fact.callId === "c-live" && fact.name === "read",
      ),
    ).toBe(true);
    expect(
      historicalFacts(secondProbe.bodies?.[0]).some(
        (fact) => fact.kind === "tool-result" && fact.callId === "c-live" && String(fact.text).includes("export const a = 1"),
      ),
    ).toBe(true);
    expect(continuedEvents.filter(isUserPrompt).map((event) => event.text)).toEqual(["TOKEN-GAMMA"]);
    expect(continuedEvents.filter((event) => event.type === "tool-call")).toEqual([]);
    expect(continuedEvents.filter((event) => event.type === "tool-result")).toEqual([]);
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe(before);
    await second.shutdown();
  });
});
