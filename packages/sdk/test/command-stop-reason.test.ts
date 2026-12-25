import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { createEvidenceLedger } from "./support/owners.js";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  
  createIgnoreRules,
  createSystemToolRunner,
  type PrologueError,
  type Runtime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const WAIT_MS = 8_000;

let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "cmd-stop-"));
  store = mkdtempSync(join(tmpdir(), "cmd-stop-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function ready(): Promise<{
  runtime: Runtime;
  mutator: ReturnType<Runtime["createMutator"]>;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await openForInspection({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return {
    runtime,
    mutator: runtime.createMutator({ rootRef: grant.ref, mode: "build" }),
    rootRef: grant.ref,
  };
}

function writeSlow(name: string, afterFile: string, delayMs = 4_000): void {
  writeFileSync(
    join(project, name),
    `import { writeFileSync } from 'node:fs';
writeFileSync('started.txt', '1');
await new Promise((r) => setTimeout(r, ${delayMs}));
writeFileSync(${JSON.stringify(afterFile)}, '1');
`,
  );
}

async function waitUntil(path: string): Promise<void> {
  const startedAt = Date.now();
  while (!existsSync(path) && Date.now() - startedAt < WAIT_MS) {
    await sleep(20);
  }
  expect(existsSync(path)).toBe(true);
}

describe("命令停止原因：执行层区分期限与人工取消", () => {
  it("工具期限经 cancelCommand(timed-out) 停掉真实进程；Host cancelled 仍为真", async () => {
    writeSlow("slow.mjs", "after-timeout.txt");
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "node", argv: ["slow.mjs"], timeoutMs: 60_000 });
    const running = mutator.runCommand(plan, await runtime.readClock());
    await waitUntil(join(project, "started.txt"));
    expect(await mutator.cancelCommand(plan.commandId, "timed-out")).toBe(true);
    const receipt = await running;
    expect(receipt.stopReason).toBe("timed-out");
    expect(receipt.cancelled).toBe(true);
    expect(receipt.timedOut).toBe(false);
    expect(receipt.exitCode).toBeUndefined();
    await sleep(400);
    expect(existsSync(join(project, "after-timeout.txt"))).toBe(false);
    await runtime.shutdown();
  }, 15_000);

  it("省略 reason 仍是人工取消；后续独立命令不受影响", async () => {
    writeSlow("slow.mjs", "after-cancel.txt");
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "node", argv: ["slow.mjs"], timeoutMs: 60_000 });
    const running = mutator.runCommand(plan, await runtime.readClock());
    await waitUntil(join(project, "started.txt"));
    expect(await mutator.cancelCommand(plan.commandId)).toBe(true);
    const receipt = await running;
    expect(receipt.stopReason).toBe("cancelled");
    expect(receipt.cancelled).toBe(true);
    expect(receipt.timedOut).toBe(false);
    await sleep(400);
    expect(existsSync(join(project, "after-cancel.txt"))).toBe(false);

    const ok = await mutator.runCommand(
      mutator.prepareCommand({ executable: "node", argv: ["-e", "process.stdout.write('next')"] }),
      await runtime.readClock(),
    );
    expect(ok.exitCode).toBe(0);
    expect(ok.stdout).toBe("next");
    expect(ok.stopReason).toBeUndefined();
    expect(ok.cancelled).toBe(false);
    await runtime.shutdown();
  }, 15_000);

  it("abortForeground 记下 cancelled；与迟到期限交错时第一次接受的留下", async () => {
    writeSlow("slow.mjs", "after-abort.txt");
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "node", argv: ["slow.mjs"], timeoutMs: 60_000 });
    const running = mutator.runCommand(plan, await runtime.readClock());
    await waitUntil(join(project, "started.txt"));
    const aborting = mutator.abortForeground();
    const lateDeadline = mutator.cancelCommand(plan.commandId, "timed-out");
    await Promise.all([aborting, lateDeadline]);
    const receipt = await running;
    expect(receipt.stopReason).toBe("cancelled");
    expect(receipt.cancelled).toBe(true);
    expect(receipt.timedOut).toBe(false);
    await sleep(400);
    expect(existsSync(join(project, "after-abort.txt"))).toBe(false);
    await runtime.shutdown();
  }, 15_000);

  it("工具期限先到、人工取消后到：重叠的 Host 取消仍保留 timed-out", async () => {
    writeSlow("slow.mjs", "after-first.txt");
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "node", argv: ["slow.mjs"], timeoutMs: 60_000 });
    const running = mutator.runCommand(plan, await runtime.readClock());
    await waitUntil(join(project, "started.txt"));
    const deadline = mutator.cancelCommand(plan.commandId, "timed-out");
    const user = mutator.cancelCommand(plan.commandId, "cancelled");
    await Promise.all([deadline, user]);
    const receipt = await running;
    expect(receipt.stopReason).toBe("timed-out");
    expect(receipt.cancelled).toBe(true);
    expect(receipt.timedOut).toBe(false);
    await runtime.shutdown();
  }, 15_000);

  it("正常完成和非零退出不因迟到信号带上 stopReason", async () => {
    const { runtime, mutator } = await ready();
    const okPlan = mutator.prepareCommand({
      executable: "node",
      argv: ["-e", "process.stdout.write('ok')"],
    });
    const ok = await mutator.runCommand(okPlan, await runtime.readClock());
    expect(ok.exitCode).toBe(0);
    expect(ok.cancelled).toBe(false);
    expect(ok.timedOut).toBe(false);
    expect(ok.stopReason).toBeUndefined();
    expect(await mutator.cancelCommand(okPlan.commandId, "timed-out")).toBe(false);
    expect(ok.stopReason).toBeUndefined();

    const failed = await mutator.runCommand(
      mutator.prepareCommand({ executable: "node", argv: ["-e", "process.exit(3)"] }),
      await runtime.readClock(),
    );
    expect(failed.exitCode).toBe(3);
    expect(failed.cancelled).toBe(false);
    expect(failed.timedOut).toBe(false);
    expect(failed.stopReason).toBeUndefined();

    const native = await mutator.runCommand(
      mutator.prepareCommand({
        executable: "node",
        argv: ["-e", "setTimeout(() => {}, 5000)"],
        timeoutMs: 150,
      }),
      await runtime.readClock(),
    );
    expect(native.timedOut).toBe(true);
    expect(native.cancelled).toBe(false);
    expect(native.stopReason).toBeUndefined();
    await runtime.shutdown();
  }, 15_000);

  it("期限在未派出阶段触发：零进程，也不把取消做成成功", async () => {
    writeSlow("late.mjs", "late.txt", 800);
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "node", argv: ["late.mjs"] });
    expect(await mutator.cancelCommand(plan.commandId, "timed-out")).toBe(false);
    const now = await runtime.readClock();
    const error = await failure(() => mutator.runCommand(plan, now));
    expect(error.code).toBe("CANCELLED");
    await sleep(900);
    expect(existsSync(join(project, "late.txt"))).toBe(false);
    expect(existsSync(join(project, "started.txt"))).toBe(false);
    const replay = await failure(() => mutator.runCommand(plan, now));
    expect(replay.code).toBe("CANCELLED");
    await runtime.shutdown();
  }, 15_000);

  it("does not lose a live process when a concurrent retry ends before the original", async () => {
    writeSlow("retry.mjs", "after-abort.txt", 1800);
    const { runtime, mutator } = await ready();
    try {
      const plan = mutator.prepareCommand({ executable: "node", argv: ["retry.mjs"] });
      const first = mutator.runCommand(plan, await runtime.readClock());
      await waitUntil(join(project, "started.txt"));
      const replay = await failure(async () => mutator.runCommand(plan, await runtime.readClock()));
      expect(replay.code).toBe("EFFECT_ALREADY_DISPATCHED");
      await mutator.abortForeground();
      const result = await first;
      expect.soft(existsSync(join(project, "after-abort.txt"))).toBe(false);
      expect(result).toMatchObject({ cancelled: true, stopReason: "cancelled" });
    } finally { await runtime.shutdown(); }
  }, 15000);

  it("closing an unstarted interactive handle cannot forget an existing plan's stop reason", async () => {
    const { runtime, mutator } = await ready();
    try {
      writeFileSync(join(project, "marker.mjs"), "import { writeFileSync } from 'node:fs';writeFileSync('started.txt', '1');");
      const plan = mutator.prepareCommand({ executable: "node", argv: ["marker.mjs"] });
      await mutator.cancelCommand(plan.commandId);
      await mutator.closeInteractive(plan.commandId);
      for (let attempt = 0; attempt < 2; attempt++) {
        await expect(mutator.runCommand(plan, await runtime.readClock())).rejects.toMatchObject({ code: "CANCELLED" });
        expect(existsSync(join(project, "started.txt"))).toBe(false);
      }
    } finally { await runtime.shutdown(); }
  });

  it.each([false, true])("keeps pre-dispatch stops live across other still-reachable plans, already checked = %s", async checked => {
    const { runtime, mutator } = await ready();
    try {
      writeFileSync(join(project, "marker.mjs"), "import { writeFileSync } from 'node:fs';writeFileSync('started.txt', '1');");
      const plans = Array.from({ length: 4098 }, (_, i) => mutator.prepareCommand({ executable: "node", argv: ["marker.mjs", String(i)] }));
      const now = await runtime.readClock();
      for (const plan of plans) {
        await mutator.cancelCommand(plan.commandId, "timed-out");
        if (checked) await expect(mutator.runCommand(plan, now)).rejects.toMatchObject({ code: "CANCELLED" });
      }
      for (const plan of [plans[0]!, plans.at(-1)!, plans[0]!]) {
        await expect(mutator.runCommand(plan, now)).rejects.toMatchObject({ code: "CANCELLED" });
        expect(existsSync(join(project, "started.txt"))).toBe(false);
      }
    } finally { await runtime.shutdown(); }
  }, 15_000);

  it("系统执行器把 ToolAbort 标成 timed-out，观察和证据一致，后台取消不含 stopReason", async () => {
    writeSlow("slow.mjs", "after-tool.txt");
    const { runtime, mutator, rootRef } = await ready();
    const evidence = createEvidenceLedger();
    const runner = createSystemToolRunner({
      workspace: runtime.workspace,
      rootRef,
      mutator,
      pendings: effectOwner(runtime).pendings,
      ignore: createIgnoreRules(),
      now: () => runtime.readClock(),
      evidence,
    });
    const registration = runtime.systemTools.find((one) => one.name === "run-command")?.registration;
    expect(registration).toBeDefined();
    let fire: (() => void) | undefined;
    let requested = false;
    const observed = runner({
      registration: registration!,
      args: { executable: "node", argv: ["slow.mjs"] },
      abort: {
        requested: () => requested,
        subscribe(listener) {
          fire = () => {
            requested = true;
            listener();
          };
          return () => {
            fire = undefined;
          };
        },
      },
    });
    await waitUntil(join(project, "started.txt"));
    fire?.();
    const text = await observed;
    if (typeof text !== "string") throw new Error("a command result is text");
    expect(text.startsWith("exit timed-out")).toBe(true);
    const check = evidence.checksSoFar()[0];
    expect(check?.stopReason).toBe("timed-out");
    expect(check?.cancelled).toBe(true);
    expect(check?.timedOut).toBe(false);
    expect(check?.stdout).toBeDefined();
    await sleep(400);
    expect(existsSync(join(project, "after-tool.txt"))).toBe(false);

    const background = mutator.prepareCommand({
      executable: "node",
      argv: ["-e", "setTimeout(() => {}, 4000)"],
    });
    const handle = await mutator.startBackground(background, await runtime.readClock());
    expect(await mutator.cancelCommand(handle.commandId)).toBe(true);
    const waited = await mutator.waitBackground(handle.commandId);
    expect(waited.cancelled).toBe(true);
    expect(waited.timedOut).toBe(false);
    expect("stopReason" in waited).toBe(false);
    await runtime.shutdown();
  }, 15_000);
});

it("a process that fails to enter the outliving task list is stopped before returning the error", async () => {
  const { runtime, mutator, rootRef } = await ready();
  let handle: string | undefined;
  try {
    let released = 0;
    writeSlow("registration.mjs", "after-registration.txt", 650);
    const runner = createSystemToolRunner({
      workspace: runtime.workspace, rootRef, mutator, pendings: effectOwner(runtime).pendings, ignore: createIgnoreRules(),
      now: () => runtime.readClock(), evidence: createEvidenceLedger(),
      background: { outlive: true, admit() { return () => { released++; }; }, async started(id) { handle = id; throw new Error("clock unavailable"); },
        find: () => undefined, wait: async () => { throw new Error("unexpected wait"); }, stop: async () => false },
    });
    const registration = runtime.systemTools.find(one => one.name === "start-command")!.registration;
    await expect(runner({ registration, args: { executable: "node", argv: ["registration.mjs"] } })).rejects.toThrow();
    expect(handle).toBeTruthy();
    const receipt = await mutator.waitBackground(handle!);
    expect(released).toBe(1);
    expect.soft(existsSync(join(project, "after-registration.txt"))).toBe(false);
    expect(receipt.cancelled).toBe(true);
  } finally {
    if (handle) await mutator.cancelCommand(handle);
    await runtime.shutdown();
  }
}, 15000);
