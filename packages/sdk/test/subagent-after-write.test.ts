import { describe, expect, it } from "vitest";
import {
  CODING_EXECUTORS,
  createRuntime,
  isTerminalEventType,
  OFFICIAL_CODING_PACK,
  type ModelEvent,
  type PolicyRule,
  type ToolRunner,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.child-check", appVersion: "0.1.0" };

const say = (text: string) => ({ frames: [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"] });
const toolCall = (id: string, name: string, args: Readonly<Record<string, unknown>>) => ({
  frames: [
    `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":${JSON.stringify(id)},"function":{"name":${JSON.stringify(name)},"arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

const ALLOW_ALL: readonly PolicyRule[] = [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }];
const NODE = "node";
const NODE_CHECK = { command: { executable: NODE, argv: ["--check", "src/new.ts"] } };

/** 父亲派一个孩子去写一个文件；孩子写完之后，写后检查要真的被问一次（K-1／BL-302）。 */
describe("子 Run 也跑写后检查", () => {
  it("**子任务的写触发同一个会话包里的写后检查**", { timeout: 30_000 }, async () => {
    const asked: unknown[] = [];
    const inputs: Parameters<ToolRunner>[0][] = [];
    const executors: Record<string, ToolRunner> = {
      [CODING_EXECUTORS.git]: async () => "git ran",
      [CODING_EXECUTORS.symbols]: async () => "symbols ran",
      [CODING_EXECUTORS.notebook]: async () => "notebook ran",
      [CODING_EXECUTORS.formatter]: async () => "formatter ran",
      [CODING_EXECUTORS.diagnostics]: async (input) => {
        asked.push(input.args);
        inputs.push(input);
        return JSON.stringify(NODE_CHECK);
      },
    };
    const processes: string[] = [];
    const host = createMemoryHost({
      capabilities: { "workspace.write": "present", "workspace.command": "present" },
      files: { "a.ts": "export const a = 1;\n" },
      script: { turns: [
        toolCall("p1", "dispatch-subagent", { instruction: "write src/new.ts", idempotencyKey: "c1", tools: ["write"] }),
        toolCall("c1", "write", { path: "src/new.ts", text: "export const n: number = 'oops';\n" }),
        say("wrote it"),
        say("done"),
      ] },
      commands: { [NODE]: { exitCode: 1, stderr: "src/new.ts:1:14 error TS2322" } },
    });
    const realRun = host.runCommand.bind(host);
    host.runCommand = async (request) => {
      processes.push(request.commandId ?? "");
      return realRun(request);
    };
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true },
      posture: { sandbox: "workspace-write" }, rules: [...ALLOW_ALL] });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const session = await runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, executors });
    const board = await runtime.boards.admit({ standing: { keepFinished: 5 },
      nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] });
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      collaboration: { board: board.ref.id, node: "root" },
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m",
        credentialRef: cred.ref, messages: [{ role: "user", text: "add a file" }] },
      agent: { idempotencyKey: `child-check-${Math.random()}`, mode: "build" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event: ModelEvent) => {
        if (isTerminalEventType(event.type)) resolve();
      });
    });
    // 父亲自己没有写过文件；这一次检查只能来自孩子的写。
    expect(asked).toHaveLength(1);
    expect(processes).toHaveLength(1);
    // The executor is handed the child's own Session and Run, so an App records the checker on the child's attempt.
    const child = runtime.subagents.list()[0]!;
    expect(inputs[0]!.afterWriteCheck).toMatchObject({ session: child.session, run: child.run });
    await runtime.shutdown();
  });
});
