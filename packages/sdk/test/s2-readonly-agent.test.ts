import { mkdtempSync, writeFileSync, symlinkSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type Run,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { testNodeHost } from "./support/node-host.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const FIXTURE = fileURLToPath(new URL("./fixtures/s2-project", import.meta.url));

function waitForTerminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

describe("s2 readonly agent", () => {
  it("reads a file through the agent loop and answers from it", async () => {
    const probe = {};
    const host = createMemoryHost(
      {
        files: { "notes/hidden-token.md": "The project magic token is ORANGE-QUINCE-42.\n" },
        script: {
          turns: [
            {
              frames: [
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read","arguments":""}}]}}]}\n',
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"path\\":\\"notes/hidden-token.md\\"}"}}]}}]}\n',
              ],
            },
            {
              frames: ['data: {"choices":[{"delta":{"content":"ORANGE-QUINCE-42"}}]}\n', "data: [DONE]\n"],
            },
          ],
        },
      },
      probe,
    );
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent" });
    const snapshot = await runtime.credentials.write({
      label: "test",
      secret: { plaintext: new Uint8Array([1]) },
    });
    const grant = await runtime.workspace.authorize({ path: "/tmp/fixture" });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://example.test/v1/chat/completions",
        model: "gpt-test",
        credentialRef: snapshot.ref,
        messages: [{ role: "user", text: "What is the magic token?" }],
      },
      agent: { idempotencyKey: "t-1", mode: "plan" },
    });
    const tools: string[] = [];
    let answer = "";
    run.subscribe((event) => {
      if (event.type === "tool-call") {
        tools.push(event.call.name);
      }
      if (event.type === "text-delta") {
        answer += event.text;
      }
    });
    const terminal = await waitForTerminal(run);
    expect(terminal.type).toBe("completed");
    expect(tools).toEqual(["read"]);
    expect(answer).toBe("ORANGE-QUINCE-42");
    expect(probe).toMatchObject({ toolsInBody: true, authScheme: "bearer" });
  });

  it("parses anthropic tool_use then answers", async () => {
    const host = createMemoryHost({
      files: { "notes/hidden-token.md": "The project magic token is ORANGE-QUINCE-42.\n" },
      script: {
        turns: [
          {
            frames: [
              'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"toolu_1","name":"read","input":{"path":"notes/hidden-token.md"}}}\n',
              'data: {"type":"message_stop"}\n',
            ],
          },
          {
            frames: [
              'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ORANGE-QUINCE-42"}}\n',
              'data: {"type":"message_stop"}\n',
            ],
          },
        ],
      },
    });
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent" });
    const snapshot = await runtime.credentials.write({
      label: "test",
      secret: { plaintext: new Uint8Array([1]) },
    });
    const grant = await runtime.workspace.authorize({ path: "/tmp/fixture" });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://example.test/v1/messages",
        model: "claude-test",
        credentialRef: snapshot.ref,
        messages: [{ role: "user", text: "What is the magic token?" }],
      },
      agent: { idempotencyKey: "t-1", mode: "plan" },
    });
    let answer = "";
    run.subscribe((event) => {
      if (event.type === "text-delta") {
        answer += event.text;
      }
    });
    const terminal = await waitForTerminal(run);
    expect(terminal.type).toBe("completed");
    expect(answer).toBe("ORANGE-QUINCE-42");
  });

  it("denies path escape on the memory host", async () => {
    const host = createMemoryHost({ files: { "notes/hidden-token.md": "secret\n" } });
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: "/tmp/fixture" });
    await expect(host.readFile({ rootRef: grant.ref, path: "../outside.txt" })).rejects.toMatchObject({
      code: "ROOT_PATH_DENIED",
    });
  });

  it("reads and searches a real directory through Node Host", async () => {
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: FIXTURE });
    const listed = await host.listDir({ rootRef: grant.ref, path: "." });
    expect(listed.entries.some((entry) => entry.path === "notes" && entry.kind === "dir")).toBe(true);
    const found = await runtime.workspace.reader(grant.ref, runtime.workspace.ignoreFor(grant.ref)).search({ query: "ORANGE-QUINCE-42", path: "." });
    expect(found.matches.some((match) => match.path === "notes/hidden-token.md")).toBe(true);
    const file = await host.readFile({ rootRef: grant.ref, path: "notes/hidden-token.md" });
    expect(file.text).toContain("ORANGE-QUINCE-42");
    await expect(host.readFile({ rootRef: grant.ref, path: "../hidden-token.md" })).rejects.toMatchObject({
      code: "ROOT_PATH_DENIED",
    });
  });

  it("the search tool matches file contents, never file names: a name that only `list` shows gets \"(no matches)\"", async () => {
    // The `search` tool's description says both halves; this holds them through the tools themselves, on a real disk.
    const root = mkdtempSync(join(tmpdir(), "prologue-s2-names-"));
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "login-form.ts"), "export const fields = 2;\n");
    writeFileSync(join(root, "src", "routes.ts"), "import { fields } from './login-form';\n");
    const runtime = await createRuntime({ app: APP, host: testNodeHost(), network: { model: true }, preset: "local-agent" });
    try {
      const grant = await runtime.workspace.authorize({ path: root });
      const runner = runtime.createSystemToolRunner(grant.ref);
      const abort = { requested: () => false, subscribe: () => () => undefined };
      const call = (name: string, args: Record<string, unknown>) =>
        runner({ registration: runtime.systemTools.find((one) => one.name === name)!.registration, args, abort });
      expect(await call("list", { path: "src" })).toContain("src/login-form.ts");
      // The name as text in another file: that file's line is the one match.
      expect(await call("search", { query: "login-form" })).toBe("src/routes.ts:1:import { fields } from './login-form';");
      expect(await call("search", { query: "(?:login-?)+form", regex: true })).toBe("src/routes.ts:1:import { fields } from './login-form';");
      expect(await call("search", { query: "(?:login-?)+form" })).toBe("(no matches)");
      expect(await call("search", { query: "", regex: true, path: "src/login-form.ts" })).toContain("src/login-form.ts:1:export const");
      await expect(call("search", { regex: true })).rejects.toMatchObject({ code: "TOOL_ARGUMENTS_INVALID" });
      // The name only as a file name: nothing matches, though the file is there.
      expect(await call("search", { query: "login-form.ts" })).toBe("(no matches)");
    } finally {
      await runtime.shutdown();
    }
  });

  it("does not follow a symlink out of the authorized root", async () => {
    const root = mkdtempSync(join(tmpdir(), "prologue-s2-"));
    const outside = mkdtempSync(join(tmpdir(), "prologue-s2-out-"));
    writeFileSync(join(outside, "secret.txt"), "LEAK");
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "ok.txt"), "ok");
    symlinkSync(join(outside, "secret.txt"), join(root, "link.txt"));
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: root });
    await expect(host.readFile({ rootRef: grant.ref, path: "link.txt" })).rejects.toMatchObject({
      code: "ROOT_PATH_DENIED",
    });
    const ok = await host.readFile({ rootRef: grant.ref, path: "src/ok.txt" });
    expect(ok.text).toBe("ok");
  });
});
