import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
const THEIRS = { appId: "someone.else", appVersion: "0.1.0" };

function says(text: string) {
  return [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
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
  store = mkdtempSync(join(tmpdir(), "prologue-cont-store-"));
  project = mkdtempSync(join(tmpdir(), "prologue-cont-proj-"));
  writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
});

afterEach(() => {
  rmSync(store, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
});

describe("真实 Node Host 磁盘上的显式续聊", () => {
  it("关 Runtime 再打开同一 Session，前文还在且不重放执行", async () => {
    const probe: { bodies?: string[]; prepareCount?: number; bodyText?: string } = {};
    const firstHost = scriptedNodeHost(store, [says("TOKEN-BETA"), says("TOKEN-DELTA")], probe);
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
      agent: { idempotencyKey: "live-1", mode: "plan" },
    });
    expect((await terminal(started.run)).type).toBe("completed");
    const persisted = await session.conversation();
    expect(persisted.turns[0]?.user.map((one) => one.text)).toEqual(["TOKEN-ALPHA"]);
    expect(persisted.turns[0]?.assistant).toBe("TOKEN-BETA");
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
    const again = await reopened!.conversation();
    expect(again.turns[0]?.user.map((one) => one.text)).toEqual(["TOKEN-ALPHA"]);
    expect(again.turns[0]?.assistant).toBe("TOKEN-BETA");
    const credential = await second.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const root = await second.workspace.authorize({ path: project });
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
      agent: { idempotencyKey: "live-2", mode: "plan" },
      history: "session",
    });
    const continuedEvents: ModelEvent[] = [];
    continued.run.subscribe((event) => continuedEvents.push(event));
    expect((await terminal(continued.run)).type).toBe("completed");
    expect(spoken(secondProbe.bodies?.[0])).toEqual([
      { role: "user", content: "TOKEN-ALPHA" },
      { role: "assistant", content: "TOKEN-BETA" },
      { role: "user", content: "TOKEN-GAMMA" },
    ]);
    expect(continuedEvents.filter(isUserPrompt).map((event) => event.text)).toEqual(["TOKEN-GAMMA"]);
    expect(continuedEvents.filter((event) => event.type === "tool-call")).toEqual([]);
    await second.shutdown();
  });

  it("同一个存储根，异应用打不开，读不到对话", async () => {
    const probe: { bodies?: string[] } = {};
    const host = scriptedNodeHost(store, [says("TOKEN-BETA")], probe);
    const mine = await createRuntime({
      app: MINE,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    const theirs = await createRuntime({
      app: THEIRS,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    const written = await mine.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await mine.workspace.authorize({ path: project });
    const session = await mine.sessions.create();
    const started = await mine.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "TOKEN-ALPHA" }],
      },
      agent: { idempotencyKey: "live-iso", mode: "plan" },
    });
    await terminal(started.run);
    await session.conversation();
    expect(await theirs.sessions.open(session.ref)).toBeUndefined();
    await mine.shutdown();
    await theirs.shutdown();
  });
});
