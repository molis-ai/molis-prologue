import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { endWithHost } from "../src/node.js";

const CHILD = fileURLToPath(new URL("./fixtures/host-guard-child.mjs", import.meta.url));
const running = (group: number) => { try { process.kill(-group, 0); return true; } catch { return false; } };

describe("an App's own programs end with a process that is killed outright", () => {
  it.skipIf(process.platform === "win32")("the group it named ends, children included; one it took back is left alone", async () => {
    const temp = mkdtempSync(join(tmpdir(), "host-guard-")), file = join(temp, "groups");
    const child = spawn(process.execPath, [CHILD, file], { stdio: ["ignore", "pipe", "inherit"] });
    let groups: { watched: number; forgotten: number } | undefined;
    onTestFinished(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      for (const group of groups ? [groups.watched, groups.forgotten] : []) { try { process.kill(-group, "SIGKILL"); } catch { /* gone */ } }
      rmSync(temp, { recursive: true, force: true });
    });
    await once(child.stdout, "data");
    groups = JSON.parse(readFileSync(file, "utf8")) as { watched: number; forgotten: number };
    const { watched, forgotten } = groups;
    expect([running(watched), running(forgotten)]).toEqual([true, true]);
    child.kill("SIGKILL");
    await once(child, "exit");
    await vi.waitFor(() => expect(running(watched)).toBe(false), { timeout: 8_000 });
    expect(running(forgotten)).toBe(true);
  }, 20_000);

  it("never takes every process, this one or its parent; says so when there is no such group to watch", async () => {
    const attached = spawn("/bin/sh", ["-c", "sleep 30"], { stdio: "ignore" });
    onTestFinished(() => { attached.kill("SIGKILL"); });
    const gone = spawn("/bin/sh", ["-c", "exit 0"], { stdio: "ignore", detached: true });
    await once(gone, "exit");
    for (const group of [0, 1, -1, 1.5, Number.NaN, process.pid, process.ppid]) {
      expect(() => endWithHost(group)).toThrow(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
    }
    expect([endWithHost(attached.pid!), endWithHost(gone.pid!)]).toEqual([false, false]);
  });
});
