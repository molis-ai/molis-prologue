import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  type CommandReview,
  type ExactRef,
  type ModelEvent,
  type PrologueError,
  type PrologueHost,
  type Runtime,
  type SandboxGrants,
} from "../src/index.js";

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

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

const openaiCall = (id: string, input: Readonly<Record<string, unknown>>) => [
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"run-command","arguments":${JSON.stringify(
    JSON.stringify(input),
  )}}}]}}]}\n`,
  "data: [DONE]\n",
];
const openaiText = (text: string) => [
  `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
  "data: [DONE]\n",
];

/** 模型那条路脚本化；命令那条路是真的进程、真的磁盘。 */
function scriptedNodeHost(storageRoot: string, turns: readonly (readonly string[])[]) {
  const node = createNodeHost({ storageRoot });
  let next = 1;
  let turn = 0;
  const dispatched: (SandboxGrants | undefined)[] = [];
  const host: PrologueHost = {
    ...node,
    async prepareModelNetwork() {
      return { id: `scripted-${(next += 1)}` };
    },
    async executeModelNetwork(input) {
      const frames = turns[turn] ?? [];
      turn += 1;
      for (const frame of frames) input.onFrame(frame);
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
    async runCommand(request) {
      dispatched.push(request.grants);
      return node.runCommand(request);
    },
  };
  return { host, node, dispatched };
}

async function publishedText(runtime: Runtime, ref: ExactRef<"resource">): Promise<string> {
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) break;
  }
  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function until<T extends ModelEvent["type"]>(run: { subscribe: (fn: (event: ModelEvent) => void) => void }, type: T) {
  return new Promise<Extract<ModelEvent, { type: T }>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${type} within 20s`)), 20_000);
    run.subscribe((event) => {
      if (event.type === type) {
        clearTimeout(timer);
        resolve(event as Extract<ModelEvent, { type: T }>);
      }
    });
  });
}

describe("沙箱内点名扩权（真实 Node Host、真实进程）", () => {
  it("点名读一个根外文件：问人 → 点头 → 真进程真的读到了它，Host 收到的和人看到的一字不差", async () => {
    const outside = temp("grants-outside-");
    const secretFile = join(outside, "token.txt");
    writeFileSync(secretFile, "the-outside-secret\n");
    const project = temp("grants-proj-");
    const script = "process.stdout.write(require('fs').readFileSync(process.argv[1], 'utf8'))";
    const { host, dispatched } = scriptedNodeHost(temp("grants-store-"), [
      openaiCall("c1", {
        executable: "node",
        argv: ["-e", script, secretFile],
        grants: { paths: [{ path: secretFile, access: "read" }] },
      }),
      openaiText("done"),
    ]);
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      // 这条命令本来是放行的——点了名才问。
      rules: [{ source: "user", effect: "allow", match: { what: "command", executable: "node" } }],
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
        messages: [{ role: "user", text: "read it" }],
      },
      agent: { idempotencyKey: `grants-live-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    run.subscribe((event) => seen.push(event));

    const awaiting = await until(run, "awaiting-approval");
    expect(dispatched).toHaveLength(0);
    const effect = runtime.effects.get(awaiting.effectRef);
    expect(effect?.decision.reason).toBe("sandbox-grant");
    const review = JSON.parse(await publishedText(runtime, effect!.proposal.reviewRef!)) as CommandReview;
    expect(review.grants).toEqual({ paths: [{ path: secretFile, access: "read" }] });
    expect(runtime.effects.pendings.get(awaiting.pendingRef)?.why).toContain(`read ${secretFile}`);

    const done = until(run, "completed");
    await runtime.effects.pendings.answer(awaiting.pendingRef, { kind: "effect-approval", answer: "allow" }, await runtime.readClock());
    await done;
    expect(dispatched).toEqual([review.grants]);
    const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
    expect(result.outcome).toBe("returned");
    expect(result.text).toContain("the-outside-secret");
  }, 40_000);

  it("绕开 JS 直接给 Host 一份坏声明：它自己拒，零进程、盘上零改动", async () => {
    const project = temp("grants-direct-");
    const marker = join(project, "ran.txt");
    const { node } = scriptedNodeHost(temp("grants-store2-"), []);
    const runtime = await createRuntime({ app: APP, host: node, preset: "local-agent", posture: { sandbox: "workspace-write" } });
    runtimes.push(runtime);
    const grant = await runtime.workspace.authorize({ path: project });
    await node.declareSandbox({ posture: "workspace-write" });
    const attempt = async (grants: unknown) => {
      try {
        await node.runCommand({
          rootRef: grant.ref,
          executable: "touch",
          argv: [marker],
          cwd: ".",
          envAllowlist: ["PATH"],
          timeoutMs: 5_000,
          grants: grants as SandboxGrants,
        });
        return "ran";
      } catch (error) {
        return (error as PrologueError).code;
      }
    };
    expect(await attempt({ paths: [{ path: "../.ssh/id_rsa", access: "read" }] })).toBe("COMMAND_DENIED");
    expect(await attempt({})).toBe("COMMAND_DENIED");
    expect(await attempt({ network: "yes" })).toBe("COMMAND_DENIED");
    expect(existsSync(marker)).toBe(false);
    // 点得清楚的照跑——这台报 `absent`，核过形状之后没有可放开的东西。
    expect(await attempt({ paths: [{ path: project, access: "write" }] })).toBe("ran");
    expect(existsSync(marker)).toBe(true);
  }, 20_000);
});
