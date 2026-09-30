import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CHILD = fileURLToPath(new URL("./fixtures/background-exit-child.mjs", import.meta.url));
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe("后台命令不比看着它的进程活得久", () => {
  it("进程退出而 Runtime 没关时，它起的后台命令一起停掉", async () => {
    const temp = mkdtempSync(join(tmpdir(), "bg-exit-"));
    try {
      const child = spawn(process.execPath, [CHILD, temp], { stdio: ["ignore", "pipe", "pipe"] });
      let err = "";
      child.stderr.on("data", (chunk: Buffer) => { err += chunk.toString(); });
      const [code] = await once(child, "exit");
      expect(code, err).toBe(0);
      const pid = Number(readFileSync(join(temp, "project", "pid"), "utf8").trim());
      expect(pid).toBeGreaterThan(0);
      for (let i = 0; i < 50 && alive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 20));
      expect(alive(pid)).toBe(false);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }, 30_000);
});
