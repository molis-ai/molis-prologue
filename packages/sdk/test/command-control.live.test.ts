import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { boardOf } from "./support/boards.js";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  type CommandReview,
  type ExactRef,
  type ModelEvent,
  type PrologueError,
  type PrologueHost,
  type Run,
  type Runtime,
  type WorkspaceCommandRecord,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const WAIT_MS = 8_000;

type Awaiting = Extract<ModelEvent, { type: "awaiting-approval" }>;

function callTool(id: string, name: string, input: Readonly<Record<string, unknown>>) {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        input,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function say(text: string) {
  return {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

let project: string;
let store: string;
let extra: string[] = [];

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "cmd-ctl-"));
  store = mkdtempSync(join(tmpdir(), "cmd-ctl-store-"));
  extra = [];
});
afterEach(() => {
  for (const dir of [project, store, ...extra]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function publishedText(runtime: Runtime, ref: ExactRef<"resource">): Promise<string> {
  const handle = runtime.resources.inspect(ref);
  if (handle === undefined) {
    throw new Error("review resource unavailable");
  }
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) {
      break;
    }
  }
  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function readCommandReview(runtime: Runtime, ref: ExactRef<"effect">): Promise<CommandReview> {
  const effect = runtime.effects.get(ref);
  if (effect?.proposal.reviewRef === undefined) {
    throw new Error("waiting effect has no reviewRef");
  }
  return JSON.parse(await publishedText(runtime, effect.proposal.reviewRef)) as CommandReview;
}

function withScriptedModel(
  host: PrologueHost,
  turns: readonly { readonly frames: readonly string[] }[],
): PrologueHost & {
  readonly dispatches: { executable: string; argv: readonly string[]; cwd: string; envAllowlist: readonly string[]; timeoutMs: number }[];
  readonly cancels: string[];
} {
  let turn = 0;
  let handleSeq = 0;
  const dispatches: {
    executable: string;
    argv: readonly string[];
    cwd: string;
    envAllowlist: readonly string[];
    timeoutMs: number;
  }[] = [];
  const cancels: string[] = [];
  return {
    ...host,
    dispatches,
    cancels,
    async prepareModelNetwork() {
      return { id: `script-${(handleSeq += 1)}` };
    },
    async executeModelNetwork({ onFrame }) {
      const current = turns[turn];
      turn += 1;
      if (current === undefined) {
        throw new Error("no more scripted turns");
      }
      for (const frame of current.frames) {
        onFrame(frame);
      }
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
    async inspectModelNetwork() {
      return { status: "completed", dispatched: true, retryable: false, retryAfterMs: undefined };
    },
    async runCommand(request) {
      dispatches.push({
        executable: request.executable,
        argv: [...request.argv],
        cwd: request.cwd,
        envAllowlist: [...request.envAllowlist],
        timeoutMs: request.timeoutMs,
      });
      return host.runCommand(request);
    },
    async cancelCommand(commandId) {
      cancels.push(commandId);
      return host.cancelCommand(commandId);
    },
  };
}

async function waitForApproval(run: { subscribe: (fn: (event: ModelEvent) => void) => void }): Promise<{
  readonly seen: ModelEvent[];
  readonly event: Awaiting;
}> {
  const seen: ModelEvent[] = [];
  const event = await new Promise<Awaiting>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no awaiting-approval within ${WAIT_MS}ms`)), WAIT_MS);
    run.subscribe((one) => {
      seen.push(one);
      if (one.type === "awaiting-approval") {
        clearTimeout(timer);
        resolve(one);
      }
    });
  });
  return { seen, event };
}

describe("真实 Node Host 上的命令审查、身份、取消与输出", () => {
  it.each(["stop", "cancel", "answer-in-flight"] as const)("BL-031 %s 未派出就停止，保留一次取消回执，重启后不接受迟到批准", async how => {
    const host = withScriptedModel(createNodeHost({ storageRoot: store }), [
      callTool("write-by-command", "run-command", { executable: "node", argv: ["-e", "require('fs').writeFileSync('not-sent.txt', 'sent')"] }),
      say("a different session"),
    ]);
    const runtime = await createRuntime({
      app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", kinds: ["exec", "external_send"] }],
    });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const grant = await runtime.workspace.authorize({ path: project });
      const launch = async (key: string) => runtime.startAgentRun({
        session: await runtime.sessions.create(), rootRef: grant.ref,
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary", credentialRef: cred.ref, messages: [{ role: "user", text: "run" }] },
        agent: { idempotencyKey: key, mode: "build" },
      });
      const terminal = (run: Run) => new Promise<string>(resolve => run.subscribe(event => {
        if (["cancelled", "failed", "completed"].includes(event.type)) resolve(event.type);
      }));
      const { run, control } = await launch("blocked");
      const { seen, event } = await waitForApproval(run);
      const other = await launch("independent");
      const at = await runtime.readClock();
      const allow = (by: Runtime) => by.effects.answer(event.pendingRef, { kind: "effect-approval", answer: "allow" });
      const racing = how === "answer-in-flight" ? allow(runtime).catch((error: unknown) => error) : undefined;
      if (how === "cancel") await run.cancel();
      else control.stop("cancelled");
      await racing;
      expect(await terminal(run)).toBe("cancelled");
      expect(await terminal(other.run)).toBe("completed");
      expect(seen.filter(e => e.type === "tool-result")).toMatchObject([{ name: "run-command", callId: "write-by-command",
        outcome: "failed", errorCode: "CANCELLED" }]);
      expect(runtime.effects.get(event.effectRef)?.state).toBe("cancelled");
      expect((await runtime.effects.inspectDispatch(event.effectRef)).state).toBe("not-dispatched");
      await expect(allow(runtime)).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
      expect(host.dispatches).toEqual([]);
      expect(existsSync(join(project, "not-sent.txt"))).toBe(false);
      await runtime.shutdown();
      const actual = createNodeHost({ storageRoot: store });
      const reopened = await createRuntime({ app: APP, host: actual, preset: "local-agent" });
      try {
        expect(await reopened.restorePendings()).toEqual([]);
        const stored = (await reopened.effects.readRecovery()).effects.find(e => e.ref.id === event.effectRef.id);
        expect(stored?.state).toBe("cancelled");
        expect((await actual.inspectDispatch({ fingerprint: APP.appId + "~" + stored!.proposal.inputFingerprint })).state).toBe("not-dispatched");
        await expect(allow(reopened)).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
        expect(existsSync(join(project, "not-sent.txt"))).toBe(false);
      } finally {
        await reopened.shutdown();
      }
    } finally {
      await runtime.shutdown();
    }
  });

  it("审查字段对照实际 Host 派出；未批准零派出", async () => {
    writeFileSync(join(project, "ok.txt"), "n=0\n");
    const host = withScriptedModel(createNodeHost({ storageRoot: store }), [
      callTool("c1", "run-command", { executable: "node", argv: ["-e", "require('fs').appendFileSync('ok.txt','n')", "spaced arg"] }),
      say("done"),
    ]);
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", kinds: ["exec", "external_send"] }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "run" }],
      },
      agent: { idempotencyKey: `live-review-${Math.random()}`, mode: "build" },
    });
    const { seen, event } = await waitForApproval(run);
    expect(host.dispatches).toHaveLength(0);
    expect(readFileSync(join(project, "ok.txt"), "utf8")).toBe("n=0\n");
    const review = await readCommandReview(runtime, event.effectRef);
    expect(review.argv).toEqual(["-e", "require('fs').appendFileSync('ok.txt','n')", "spaced arg"]);
    await runtime.effects.cancel(event.effectRef);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("did not end")), WAIT_MS);
      const check = () => {
        if (seen.some((one) => one.type === "completed" || one.type === "failed" || one.type === "cancelled")) {
          clearTimeout(timer);
          resolve();
        }
      };
      run.subscribe(() => check());
      check();
    });
    expect(host.dispatches).toHaveLength(0);
    expect(seen.some(event => event.type === "command-receipt")).toBe(false);
    expect(seen.find(event => event.type === "tool-result")).toMatchObject({ outcome: "failed", errorCode: "CANCELLED" });
    expect(readFileSync(join(project, "ok.txt"), "utf8")).toBe("n=0\n");
    await runtime.shutdown();
  });

  it("同 Run 两次相同命令、新 Run、两个根都各自执行；同一计划最多一次", async () => {
    const counter = join(project, "count.mjs");
    writeFileSync(
      counter,
      "import { appendFileSync } from 'node:fs'; appendFileSync('ran.txt', 'x');",
    );
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const otherDir = mkdtempSync(join(tmpdir(), "cmd-ctl-root2-"));
    extra.push(otherDir);
    writeFileSync(join(otherDir, "count.mjs"), readFileSync(counter, "utf8"));
    const other = await runtime.workspace.authorize({ path: otherDir });
    const now = await runtime.readClock();
    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
    const first = mutator.prepareCommand({
      executable: "node",
      argv: ["count.mjs"],
      operationKey: "run-command:1",
    });
    const second = mutator.prepareCommand({
      executable: "node",
      argv: ["count.mjs"],
      operationKey: "run-command:2",
    });
    expect(first.fingerprint).not.toBe(second.fingerprint);
    await mutator.runCommand(first, now);
    await mutator.runCommand(second, now);
    expect(readFileSync(join(project, "ran.txt"), "utf8")).toBe("xx");
    const replay = await failure(() => mutator.runCommand(first, now));
    expect(replay.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(readFileSync(join(project, "ran.txt"), "utf8")).toBe("xx");

    const again = runtime.createMutator({ rootRef: grant.ref, mode: "build", runId: () => "run-b" });
    const third = again.prepareCommand({ executable: "node", argv: ["count.mjs"] });
    expect(third.fingerprint).not.toBe(first.fingerprint);
    await again.runCommand(third, now);
    expect(readFileSync(join(project, "ran.txt"), "utf8")).toBe("xxx");

    const root2 = runtime.createMutator({ rootRef: other.ref, mode: "build" });
    await root2.runCommand(root2.prepareCommand({ executable: "node", argv: ["count.mjs"] }), now);
    expect(readFileSync(join(otherDir, "ran.txt"), "utf8")).toBe("x");
    expect(readFileSync(join(project, "ran.txt"), "utf8")).toBe("xxx");
    await runtime.shutdown();
  });

  it("Run.cancel 在命令运行中通知 Host，子孙不再写盘；另一 Run 不受影响", async () => {
    writeFileSync(
      join(project, "slow.mjs"),
      `import { writeFileSync } from 'node:fs';
writeFileSync('started.txt', '1');
await new Promise((r) => setTimeout(r, 4000));
writeFileSync('after-cancel.txt', '1');
`,
    );
    const otherDir = mkdtempSync(join(tmpdir(), "cmd-ctl-other-"));
    extra.push(otherDir);
    writeFileSync(join(otherDir, "ok.mjs"), "import { writeFileSync } from 'node:fs'; writeFileSync('kept.txt', '1');");
    const host = withScriptedModel(createNodeHost({ storageRoot: store }), [
      callTool("c1", "run-command", { executable: "node", argv: ["slow.mjs"] }),
      say("done"),
    ]);
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const otherGrant = await runtime.workspace.authorize({ path: otherDir });
    const otherMutator = runtime.createMutator({ rootRef: otherGrant.ref, mode: "build" });
    const otherRun = otherMutator.runCommand(
      otherMutator.prepareCommand({ executable: "node", argv: ["ok.mjs"] }),
      await runtime.readClock(),
    );
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "slow" }],
      },
      agent: { idempotencyKey: `live-cancel-${Math.random()}`, mode: "build" },
    });
    const startedAt = Date.now();
    while (!existsSync(join(project, "started.txt")) && Date.now() - startedAt < WAIT_MS) {
      await sleep(20);
    }
    expect(existsSync(join(project, "started.txt"))).toBe(true);
    expect(host.dispatches.length).toBeGreaterThan(0);
    const cancelsBefore = host.cancels.length;
    await run.cancel();
    expect(host.cancels.length).toBeGreaterThan(cancelsBefore);
    expect(Date.now() - startedAt).toBeLessThan(3_000);
    await sleep(500);
    expect(existsSync(join(project, "after-cancel.txt"))).toBe(false);
    expect((await otherRun).exitCode).toBe(0);
    expect(readFileSync(join(otherDir, "kept.txt"), "utf8")).toBe("1");
    await runtime.shutdown();
  }, 15_000);

  it("control.stop 同样取消前台命令", async () => {
    writeFileSync(
      join(project, "slow.mjs"),
      `import { writeFileSync } from 'node:fs';
writeFileSync('started.txt', '1');
await new Promise((r) => setTimeout(r, 4000));
writeFileSync('after-stop.txt', '1');
`,
    );
    const host = withScriptedModel(createNodeHost({ storageRoot: store }), [
      callTool("c1", "run-command", { executable: "node", argv: ["slow.mjs"] }),
      say("done"),
    ]);
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const { run, control } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "slow" }],
      },
      agent: { idempotencyKey: `live-stop-${Math.random()}`, mode: "build" },
    });
    const startedAt = Date.now();
    while (!existsSync(join(project, "started.txt")) && Date.now() - startedAt < WAIT_MS) {
      await sleep(20);
    }
    control.stop("cancelled");
    const ended = await new Promise<ModelEvent>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("control.stop did not finish")), WAIT_MS);
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          clearTimeout(timer);
          resolve(event);
        }
      });
    });
    expect(ended.type).toBe("cancelled");
    expect(host.cancels.length).toBeGreaterThan(0);
    await sleep(400);
    expect(existsSync(join(project, "after-stop.txt"))).toBe(false);
    await runtime.shutdown();
  }, 15_000);

  it("工具超时会停掉真实命令，双流按字节截断，父进程退出或超时后子孙都不能继续写入", async () => {
    writeFileSync(
      join(project, "late.mjs"),
      `import { writeFileSync } from 'node:fs';
await new Promise((r) => setTimeout(r, 800));
writeFileSync('late.txt', '1');
`,
    );
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store, foregroundOutputBytes: 64 * 1024 }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
    runtime.tools.register({
      name: "slow-run",
      description: "run a long command",
      parameters: {
        type: "object",
        properties: { executable: { type: "string" }, argv: { type: "array", items: { type: "string" } } },
        required: ["executable"],
        additionalProperties: false,
      },
      effectKind: "external_send",
      timeoutMs: 200,
      subjectOf: () => undefined,
    });
    const invoker = runtime.createToolInvoker();
    let stopped:
      | { cancelled: boolean; timedOut: boolean; stopReason?: "cancelled" | "timed-out" }
      | undefined;
    const runner = async ({
        args,
        gate,
        abort,
      }: {
        args: Readonly<Record<string, unknown>>;
        gate?: Parameters<typeof mutator.runCommand>[2];
        abort?: { subscribe(listener: () => void): () => void };
      }) => {
        const plan = mutator.prepareCommand({
          executable: String(args.executable),
          argv: Array.isArray(args.argv) ? args.argv.map(String) : [],
          operationKey: "slow-run:1",
        });
        const stop = abort?.subscribe(() => {
          void mutator.cancelCommand(plan.commandId, "timed-out");
        });
        try {
          const receipt = await mutator.runCommand(plan, await runtime.readClock(), gate);
          stopped = {
            cancelled: receipt.cancelled,
            timedOut: receipt.timedOut,
            ...(receipt.stopReason === undefined ? {} : { stopReason: receipt.stopReason }),
          };
          return JSON.stringify(stopped);
        } finally {
          stop?.();
        }
      };
    const now = await runtime.readClock();
    const error = await failure(() =>
      invoker.invoke({
        request: { name: "slow-run", args: { executable: "node", argv: ["late.mjs"] } },
        run: runner,
        recheck: () => true,
        now,
      }),
    );
    expect(error.code).toBe("TOOL_TIMEOUT");
    const capturedAt = Date.now();
    while (stopped === undefined && Date.now() - capturedAt < WAIT_MS) {
      await sleep(20);
    }
    expect(stopped?.stopReason).toBe("timed-out");
    expect(stopped?.cancelled).toBe(true);
    expect(stopped?.timedOut).toBe(false);
    await sleep(900);
    expect(existsSync(join(project, "late.txt"))).toBe(false);

    const dual = await mutator.runCommand(
      mutator.prepareCommand({
        executable: "node",
        argv: [
          "-e",
          "process.stdout.write('O'.repeat(512*1024)); process.stderr.write('E'.repeat(128*1024));",
        ],
      }),
      await runtime.readClock(),
    );
    expect(dual.timedOut).toBe(false);
    expect(dual.truncated).toBe(true);
    expect(Buffer.byteLength(dual.stdout, "utf8")).toBeLessThanOrEqual(64 * 1024);
    expect(Buffer.byteLength(dual.stderr, "utf8")).toBeLessThanOrEqual(64 * 1024);

    const cjk = await mutator.runCommand(
      mutator.prepareCommand({
        executable: "node",
        argv: ["-e", "process.stdout.write('汉'.repeat(40000)); process.stderr.write('界'.repeat(40000));"],
      }),
      await runtime.readClock(),
    );
    expect(cjk.truncated).toBe(true);
    expect(Buffer.byteLength(cjk.stdout, "utf8")).toBeLessThanOrEqual(64 * 1024);
    expect(Buffer.byteLength(cjk.stderr, "utf8")).toBeLessThanOrEqual(64 * 1024);
    expect(cjk.stdout.includes("\uFFFD")).toBe(false);
    expect(cjk.stderr.includes("\uFFFD")).toBe(false);
    // 留头也留尾（D-20）：去掉中间那行「丢了多少字节」，两头全是原字，切口在完整字符上。
    const withoutOmission = (text: string): string => text.replace(/\n…\[\d+ bytes of output omitted\]…\n/, "");
    expect(cjk.stdout).toMatch(/bytes of output omitted/);
    expect([...withoutOmission(cjk.stdout)].every((one) => one === "汉")).toBe(true);
    expect([...withoutOmission(cjk.stderr)].every((one) => one === "界")).toBe(true);

    const invalid = await mutator.runCommand(
      mutator.prepareCommand({
        executable: "node",
        argv: [
          "-e",
          "process.stdout.write(Buffer.alloc(30000, 255)); process.stderr.write(Buffer.alloc(30000, 254));",
        ],
      }),
      await runtime.readClock(),
    );
    expect(invalid.timedOut).toBe(false);
    expect(invalid.truncated).toBe(true);
    expect(Buffer.byteLength(invalid.stdout, "utf8")).toBeLessThanOrEqual(64 * 1024);
    expect(Buffer.byteLength(invalid.stderr, "utf8")).toBeLessThanOrEqual(64 * 1024);
    expect(invalid.stdout.includes("\uFFFD")).toBe(true);
    expect(invalid.stderr.includes("\uFFFD")).toBe(true);

    const failed = await mutator.runCommand(
      mutator.prepareCommand({ executable: "node", argv: ["-e", "process.exit(3)"] }),
      await runtime.readClock(),
    );
    expect(failed.exitCode).toBe(3);
    expect(failed.cancelled).toBe(false);
    expect(failed.timedOut).toBe(false);
    expect(failed.commandId.startsWith("cmd-")).toBe(true);
    expect(failed.effectRef.kind).toBe("effect");

    writeFileSync(
      join(project, "parent.mjs"),
      `import { spawn } from 'node:child_process';
const child = spawn(process.execPath, ['-e', "setTimeout(()=>require('fs').writeFileSync('late-child.txt','1'),800); setTimeout(()=>process.exit(0),1200);"], { stdio: 'inherit' });
child.unref();
if (process.argv[2] === "hold") setTimeout(() => {}, 1200);
`,
    );
    // Linux 隔离进程组随入口退出直接收回。其余 Host 等待继承管道的后代，仍需超时收回。
    const reapsOnExit = process.platform === "linux" && runtime.capabilities.sandbox === "present";
    if (reapsOnExit) {
      const completed = await mutator.runCommand(
        mutator.prepareCommand({ executable: "node", argv: ["parent.mjs"] }),
        await runtime.readClock(),
      );
      expect(completed).toMatchObject({ timedOut: false, cancelled: false, exitCode: 0 });
    }
    const started = Date.now();
    const orphan = await mutator.runCommand(
      mutator.prepareCommand({
        executable: "node", argv: reapsOnExit ? ["parent.mjs", "hold"] : ["parent.mjs"], timeoutMs: 150,
      }),
      await runtime.readClock(),
    );
    expect(orphan.timedOut).toBe(true);
    expect(orphan.cancelled).toBe(false);
    expect(orphan.exitCode).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(800);
    await sleep(1200);
    expect(existsSync(join(project, "late-child.txt"))).toBe(false);
    await runtime.shutdown();
  }, 20_000);
});


it("任务格只挂自己真实执行过的文件和命令指针，重建后仍可从原回执核对", async () => {
  const host = withScriptedModel(createNodeHost({ storageRoot: store }), [
    callTool("file", "write", { path: "output.txt", text: "original-material" }),
    callTool("check", "run-command", { executable: "node", argv: ["-e", "console.log(require('fs').readFileSync('output.txt','utf8'))"] }),
    say("done"),
  ]);
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true },
    posture: { sandbox: "workspace-write" }, rules: [
      { source: "user", effect: "allow", kinds: ["exec", "external_send", "local_write"] },
      { source: "user", effect: "allow", match: { what: "tool" } },
    ] });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: project });
  const session = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { nodes: [
    { id: "root", title: "Review output", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
  ] });
  const { run } = await runtime.startAgentRun({ session, rootRef: grant.ref, collaboration: { board: board.ref.id, node: "root" },
    start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
      credentialRef: cred.ref, messages: [{ role: "user", text: "write and check" }] },
    agent: { idempotencyKey: "board-receipt", mode: "build" } });
  const seen: ModelEvent[] = [];
  await new Promise<void>(resolve => run.subscribe(event => {
    seen.push(event);
    if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
  }));
  expect(seen.at(-1)?.type).toBe("completed");
  expect(readFileSync(join(project, "output.txt"), "utf8")).toBe("original-material");
  const attempt = (rt: Runtime) => rt.boards.get(board.ref).nodes[0]!.attempts[0]!;
  for (const end = Date.now() + WAIT_MS; attempt(runtime).state === "running" && Date.now() < end;) await sleep(10);
  expect(attempt(runtime)).toMatchObject({ run: run.ref, state: "settled" });
  const saved = attempt(runtime).receipts;
  const command = seen.find(event => event.type === "command-receipt");
  expect(command).toBeDefined();
  expect(saved).toEqual([
    { kind: "file", effectRef: expect.objectContaining({ kind: "effect" }), checkpointId: expect.any(String) },
    { kind: "command", commandId: command!.commandId, effectRef: command!.effectRef, receiptRef: command!.receiptRef },
  ]);
  expect(JSON.stringify(saved)).not.toMatch(/original-material|output\.txt/);
  expect(() => Object.assign(saved![0]!, { checkpointId: "fake" })).toThrow();
  await runtime.shutdown();
  const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }), preset: "local-agent" });
  expect(attempt(second).receipts).toEqual(saved);
  const record = JSON.parse(await publishedText(second, command!.receiptRef)) as WorkspaceCommandRecord;
  expect(record.receipt.stdout).toContain("original-material");
  expect(record.receipt.effectRef).toEqual(command!.effectRef);
  await second.shutdown();
}, 20_000);

describe("命令实际回执的公开持久消费", () => {
  it.each([0, 7, "cancel"] as const)("%s：原资源与事件在重建后仍可核对，零重新派出", async (exit) => {
    writeFileSync(join(project, "receipt.mjs"), exit === "cancel"
      ? "import {writeFileSync} from 'node:fs'; console.log('before-stop'); writeFileSync('ready','yes'); await new Promise(r=>setTimeout(r,10000));"
      : exit === 0 ? "console.log('OUT-0' + 'a'.repeat(100000) + 'MIDDLE-OUTPUT' + '汉'.repeat(50000));console.error('ERR-0');"
      : `console.log('OUT-${exit}'); console.error('ERR-${exit}'); process.exit(${exit});`);
    const host = withScriptedModel(createNodeHost({ storageRoot: store }), [
      callTool("receipt-call", "run-command", { executable: "node", argv: ["receipt.mjs"] }), say("done"),
    ]);
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true },
      posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }] });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: project });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({ session, rootRef: grant.ref,
      start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
        credentialRef: cred.ref, messages: [{ role: "user", text: "run once" }] },
      agent: { idempotencyKey: "receipt", mode: "build" } });
    const seen: ModelEvent[] = [];
    const ended = new Promise<void>((resolve) => run.subscribe(event => {
      seen.push(event);
      if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
    }));
    if (exit === "cancel") {
      const until = Date.now() + WAIT_MS;
      while (!existsSync(join(project, "ready")) && Date.now() < until) await sleep(10);
      expect(existsSync(join(project, "ready"))).toBe(true);
      await run.cancel();
    }
    await ended;
    const receipts = seen.filter((event): event is Extract<ModelEvent, { type: "command-receipt" }> => event.type === "command-receipt");
    expect(receipts).toHaveLength(1);
    const receipt = receipts[0]!;
    expect(receipt.callId).toBe("receipt-call");
    const record = JSON.parse(await publishedText(runtime, receipt.receiptRef)) as WorkspaceCommandRecord;
    expect(record.kind).toBe("workspace-command-receipt");
    expect(record.rootRef).toEqual(grant.ref);
    expect(record.argv).toEqual(["receipt.mjs"]);
    expect(record.receipt.commandId).toBe(receipt.commandId);
    expect(record.receipt.effectRef).toEqual(receipt.effectRef);
    expect(record.receipt.cancelled).toBe(exit === "cancel");
    if (exit !== "cancel") {
      expect(record.receipt.exitCode).toBe(exit);
      expect(record.receipt.stdout).toContain(`OUT-${exit}`);
      if (exit === 0) {
        const full = "OUT-0" + "a".repeat(100000) + "MIDDLE-OUTPUT" + "汉".repeat(50000) + "\n";
        expect(record.receipt.stdout === full).toBe(true);
        expect(record.receipt.truncated).toBe(false);
        const observation = seen.find(event => event.type === "tool-result" && event.resourceRef);
        if (observation?.type !== "tool-result" || !observation.resourceRef) throw Error("missing observation");
        expect((await publishedText(runtime, observation.resourceRef)).includes(full)).toBe(true);
      }
      expect(record.receipt.stderr).toContain(`ERR-${exit}`);
      expect(seen.find(event => event.type === "tool-result")).toMatchObject({ outcome: "returned" });
    } else expect(record.receipt.stdout).toContain("before-stop");
    expect(seen.indexOf(receipt)).toBeLessThan(seen.findIndex(event => ["completed", "cancelled", "failed"].includes(event.type)));
    await runtime.shutdown();
    const secondHost = withScriptedModel(createNodeHost({ storageRoot: store }), []);
    const second = await createRuntime({ app: APP, host: secondHost, preset: "local-agent" });
    const reopened = await second.sessions.open(session.ref);
    const replay = await reopened!.replay(run.ref);
    expect(replay.filter(event => event.type === "command-receipt")).toEqual(receipts);
    expect(JSON.parse(await publishedText(second, receipt.receiptRef))).toEqual(record);
    expect(secondHost.dispatches).toHaveLength(0);
    await second.shutdown();
  }, 15_000);
});

it.each(["storage", "limit"])("%s · 命令已执行但附带记录没存下，保留执行指针、报告失败且不重跑", async failure => {
  const base = createNodeHost({ storageRoot: store });
  let failedWrites = 0;
  const storage = new Proxy(base.storage, { get(target, key) {
    if (failure === "storage" && key === "commitGuarded") return async (...args: Parameters<NonNullable<typeof base.storage.commitGuarded>>) => {
      if (args[0].some(record => record.metadata.label === "command-receipt")) { failedWrites++; throw new Error("receipt disk unavailable"); }
      return target.commitGuarded!(...args);
    };
    if (failure === "storage" && key === "commitBatch") return async (records: Parameters<typeof base.storage.commitBatch>[0]) => {
      if (records.some(record => record.metadata.label === "command-receipt")) { failedWrites++; throw new Error("receipt disk unavailable"); }
      return target.commitBatch(records);
    };
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  } });
  const once = "require('fs').appendFileSync('ran.txt','x')";
  const host = withScriptedModel({ ...base, storage }, [callTool("save-failed", "run-command", { executable: "node", argv: ["-e", failure === "limit" ? once + ";console.log('x'.repeat(7000))" : once] }), say("done")]);
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true },
    config: { resource: { publish: { maxBytes: 4096 } } },
    posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }] });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const root = await runtime.workspace.authorize({ path: project });
  const session = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { nodes: [
    { id: "root", title: "Check", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
  ] });
  const { run, control } = await runtime.startAgentRun({ session, collaboration: { board: board.ref.id, node: "root" }, rootRef: root.ref,
    start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
      credentialRef: cred.ref, messages: [{ role: "user", text: "run once" }] },
    agent: { idempotencyKey: "receipt-save-fails", mode: "build" } });
  const seen: ModelEvent[] = [];
  await new Promise<void>(resolve => run.subscribe(event => {
    seen.push(event);
    if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
  }));
  // The result was in hand: this is not an unknown outcome, so the run is not locked for reconciliation.
  expect(control.state).not.toBe("reconcile-required");
  expect(seen.find(event => event.type === "completed")).toBeDefined();
  const result = seen.find((event): event is Extract<ModelEvent, { type: "tool-result" }> => event.type === "tool-result" && event.callId === "save-failed");
  expect(result?.outcome).not.toBe("failed");
  // The note leads the observation: a truncated observation keeps only its head.
  expect(failedWrites).toBe(failure === "storage" ? 1 : 0);
  expect(result?.text).toMatch(/^receipt: not saved .*do not run it again/);
  expect(result?.text).toContain("exit 0");
  // The App hears about the record that did not land.
  expect(runtime.ledgerFailures.filter(entry => entry.kind === "ledger-write-failed").map(entry => entry.detail))
    .toEqual([expect.stringContaining("(call save-failed) was not saved; the command ran")]);
  expect(seen.filter(event => event.type === "command-receipt")).toEqual([]);
  expect(host.dispatches).toHaveLength(1);
  expect(readFileSync(join(project, "ran.txt"), "utf8")).toBe("x");
  expect(runtime.boards.get(board.ref).nodes[0]!.attempts[0]!.receipts).toEqual([
    { kind: "command", commandId: expect.any(String), effectRef: expect.objectContaining({ kind: "effect" }) },
  ]);
  await runtime.shutdown();
}, 15_000);
