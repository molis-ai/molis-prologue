import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRuntime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { CommandIsolation } from "../src/host/plugin/node-isolation.js";
import { NodeProcesses } from "../src/host/plugin/node-processes.js";
import { NodeWorkspace } from "../src/host/plugin/node-workspace.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** A Host where OS isolation is missing, whatever this machine has (D-28). On Windows the consented path needs the Job companion. */
const plainLaunch = process.platform !== "win32";
class MissingIsolation extends CommandIsolation {
  override get capability(): "absent" {
    return "absent";
  }
}

let base: string;
beforeEach(() => { base = realpathSync(mkdtempSync(join(tmpdir(), "prologue-consent-"))); });
afterEach(() => { rmSync(base, { recursive: true, force: true }); });

function processesWithout(consent?: "user-approved") {
  const project = join(base, "project"), store = join(base, "store");
  for (const dir of [project, store]) mkdirSync(dir);
  const workspace = new NodeWorkspace([store]);
  const rootRef = workspace.authorize(project).ref;
  const processes = new NodeProcesses(
    (id, rel, opt) => workspace.resolveForWrite(id, rel, opt),
    (id, rel) => workspace.resolveScript(id, rel),
    new MissingIsolation(store, consent),
    4096,
  );
  const command = (argv: readonly string[], commandId?: string) => ({
    rootRef, executable: "node", argv, cwd: ".", envAllowlist: ["PATH"], timeoutMs: 10_000, ...(commandId && { commandId }),
  });
  return { project, processes, command };
}

describe("知情放行在运行中改变（D-28）", () => {
  it.runIf(plainLaunch)("没有隔离时：同意只管之后派出的命令；撤回后之后的命令被拒，正在跑的停下", async () => {
    const { project, processes, command } = processesWithout();
    const write = (name: string) => ["-e", `require('node:fs').writeFileSync(${JSON.stringify(name)}, '1')`];

    await expect(processes.runCommand(command(write("before")))).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
    expect(existsSync(join(project, "before"))).toBe(false);

    await processes.setUnisolatedConsent(true);
    expect((await processes.runCommand(command(write("allowed")))).exitCode).toBe(0);
    expect(existsSync(join(project, "allowed"))).toBe(true);

    const waiting = ["-e", "setTimeout(() => {}, 10000)"];
    const background = await processes.startBackground(command(waiting, "still-running"));
    await processes.setUnisolatedConsent(false);
    expect(await processes.waitBackground(background.commandId)).toMatchObject({ cancelled: true });
    await expect(processes.runCommand(command(write("after")))).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
    expect(existsSync(join(project, "after"))).toBe(false);
  });

  it.runIf(plainLaunch)("没有隔离时：装配时给的同意也能在运行中撤回", async () => {
    const { project, processes, command } = processesWithout("user-approved");
    expect((await processes.runCommand(command(["-e", "require('node:fs').writeFileSync('ran', '1')"]))).exitCode).toBe(0);
    await processes.setUnisolatedConsent(false);
    await expect(processes.runCommand(command(["-e", "require('node:fs').writeFileSync('again', '1')"]))).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
    expect(existsSync(join(project, "ran"))).toBe(true);
    expect(existsSync(join(project, "again"))).toBe(false);
  });

  it("隔离可用时：改同意不改变能力表，也不停正在跑的命令", async (ctx) => {
    const project = join(base, "real");
    mkdirSync(project);
    const host = createNodeHost({ storageRoot: join(base, "state") });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
    try {
      if (runtime.capabilities.sandbox !== "present") ctx.skip();
      const rootRef = (await host.authorizeRoot({ path: project })).ref;
      const background = await host.startBackgroundCommand({ rootRef, executable: "node", cwd: ".", envAllowlist: ["PATH"], timeoutMs: 10_000,
        argv: ["-e", "setTimeout(() => require('node:fs').writeFileSync('done', '1'), 200)"] });
      await host.setSandboxUnavailableConsent(true);
      await host.setSandboxUnavailableConsent(false);
      expect(runtime.capabilities.sandbox).toBe("present");
      expect(await host.waitBackgroundCommand(background.commandId)).toMatchObject({ cancelled: false, exitCode: 0 });
      expect(existsSync(join(project, "done"))).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  });
});
