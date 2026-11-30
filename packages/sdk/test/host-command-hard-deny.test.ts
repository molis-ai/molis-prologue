import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";

/**
 * 硬拒绝必须在**每一条起进程的路径**上生效（前台、后台、交互共用同一处判据）。
 *
 * `D-20` 之后：`sudo` / `mkfs` / `dd` / `chown` 一类照旧在所有档位下拒；`rm` / `rmdir` / `chmod`
 * 只在每一个路径操作数都落在授权根里时才放行——越界删、删根本身、删受保护的元数据都拒，文件留着。
 * 根里的本地脚本（`./scripts/x.sh`、`node_modules/.bin/x`）可以直接起；根外的绝对路径不行。
 */
let project: string;
let outside: string;
let store: string;
let victim: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-hard-deny-"));
  outside = mkdtempSync(join(tmpdir(), "prologue-hard-deny-outside-"));
  store = mkdtempSync(join(tmpdir(), "prologue-hard-deny-store-"));
  victim = join(outside, "victim.txt");
  writeFileSync(victim, "must survive");
});

afterEach(() => {
  for (const dir of [project, outside, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready() {
  const host = createNodeHost({ storageRoot: store });
  await host.declareSandbox({ posture: "workspace-write" });
  const grant = await host.authorizeRoot({ path: project });
  const base = { rootRef: grant.ref, cwd: ".", envAllowlist: ["PATH"], timeoutMs: 5_000 } as const;
  return { host, base };
}

function script(path: string, body: string): void {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

describe("命令硬拒绝在所有起进程路径上生效", () => {
  it("前台、后台、交互都拒绝硬拒绝名单、根外的绝对路径和越界删", async () => {
    const { host, base } = await ready();
    const denied: readonly (readonly [string, readonly string[]])[] = [
      ["sudo", ["true"]],
      ["mkfs", []],
      ["chown", ["nobody", "x"]],
      ["/bin/rm", [victim]],
      ["rm", [victim]],
      ["rm", ["-rf", "--", victim]],
      ["rm", ["-rf", "../"]],
      ["rm", ["-rf", "."]],
      ["chmod", ["-x", victim]],
    ];
    for (const [executable, argv] of denied) {
      for (const start of [
        () => host.runCommand({ ...base, executable, argv }),
        () => host.startBackgroundCommand({ ...base, executable, argv }),
        () => host.openInteractive({ ...base, executable, argv }),
      ]) {
        await expect(start(), `${executable} ${argv.join(" ")}`).rejects.toMatchObject({ code: "COMMAND_DENIED" });
      }
    }
    expect(existsSync(victim), "任何一条被拒的路径都不该真的执行").toBe(true);
    expect(statSync(victim).mode & 0o111).toBe(0);
  });

  it("rm 不碰受保护的元数据，也不跟着根里指向根外的符号链接走", async () => {
    const { host, base } = await ready();
    mkdirSync(join(project, ".git"));
    writeFileSync(join(project, ".git", "HEAD"), "ref: refs/heads/main\n");
    symlinkSync(victim, join(project, "link-out"));
    for (const argv of [["-rf", ".git"], [".git/HEAD"], ["link-out"]]) {
      await expect(host.runCommand({ ...base, executable: "rm", argv })).rejects.toMatchObject({ code: "COMMAND_DENIED" });
    }
    expect(existsSync(join(project, ".git", "HEAD"))).toBe(true);
    expect(existsSync(victim)).toBe(true);
  });

  it("rm 的操作数带 `..` 段一律拒：链到根外的目录再退一级，删不到根外的同名文件", async () => {
    const { host, base } = await ready();
    mkdirSync(join(outside, "src"));
    writeFileSync(join(outside, "important"), "must survive");
    writeFileSync(join(project, "important"), "inside");
    symlinkSync(join(outside, "src"), join(project, "shared"));
    for (const argv of [["-rf", "shared/../important"], ["-rf", "./a/../important"]]) {
      await expect(host.runCommand({ ...base, executable: "rm", argv })).rejects.toMatchObject({ code: "COMMAND_DENIED" });
    }
    expect(existsSync(join(outside, "important"))).toBe(true);
    expect(existsSync(join(project, "important"))).toBe(true);
  });

  it("chmod 照 GNU 的读法：`chmod -w u+x` 里 `u+x` 是文件，链到根外就拒", async () => {
    const { host, base } = await ready();
    writeFileSync(join(outside, "target"), "x");
    chmodSync(join(outside, "target"), 0o644);
    symlinkSync(join(outside, "target"), join(project, "u+x"));
    await expect(host.runCommand({ ...base, executable: "chmod", argv: ["-w", "u+x"] })).rejects.toMatchObject({ code: "COMMAND_DENIED" });
    expect(statSync(join(outside, "target")).mode & 0o777).toBe(0o644);
  });

  it("硬拒绝名单按文件名认：根里的 ./tools/sudo 也拒", async () => {
    const { host, base } = await ready();
    mkdirSync(join(project, "tools"));
    script(join(project, "tools", "sudo"), "echo should-not-run");
    script(join(project, "tools", "innocent"), "echo should-not-run");
    rmSync(join(project, "tools", "innocent"));
    symlinkSync(join(project, "tools", "sudo"), join(project, "tools", "innocent"));
    for (const executable of ["./tools/sudo", "tools/sudo", "./tools/innocent"]) {
      await expect(host.runCommand({ ...base, executable, argv: [] }), executable).rejects.toMatchObject({ code: "COMMAND_DENIED" });
    }
  });

  it("根里的 rm / chmod 照常跑：删得掉根里的文件、给根里的脚本加执行位", async () => {
    const { host, base } = await ready();
    mkdirSync(join(project, "build"));
    writeFileSync(join(project, "build", "out.js"), "x");
    writeFileSync(join(project, "run.sh"), "#!/bin/sh\necho ran\n");
    expect(await host.runCommand({ ...base, executable: "rm", argv: ["-rf", "build"] })).toMatchObject({ exitCode: 0 });
    expect(existsSync(join(project, "build"))).toBe(false);
    expect(await host.runCommand({ ...base, executable: "chmod", argv: ["+x", "run.sh"] })).toMatchObject({ exitCode: 0 });
    expect(await host.runCommand({ ...base, executable: "./run.sh", argv: [] })).toMatchObject({ exitCode: 0, stdout: "ran\n" });
  });

  it("根里的本地脚本可以直接起（含 node_modules/.bin），指到根外的、受保护目录里的不行", async () => {
    const { host, base } = await ready();
    mkdirSync(join(project, "scripts"));
    script(join(project, "scripts", "test.sh"), "echo scripted");
    mkdirSync(join(project, "node_modules", ".bin"), { recursive: true });
    script(join(project, "node_modules", ".bin", "tool"), "echo tooled");
    script(join(outside, "evil.sh"), `touch "${join(outside, "pwned")}"`);
    symlinkSync(join(outside, "evil.sh"), join(project, "scripts", "evil.sh"));
    mkdirSync(join(project, ".git", "hooks"), { recursive: true });
    script(join(project, ".git", "hooks", "pre-commit"), "echo hook");

    expect(await host.runCommand({ ...base, executable: "./scripts/test.sh", argv: [] })).toMatchObject({ exitCode: 0, stdout: "scripted\n" });
    expect(await host.runCommand({ ...base, executable: "node_modules/.bin/tool", argv: [] })).toMatchObject({ exitCode: 0, stdout: "tooled\n" });
    await expect(host.runCommand({ ...base, executable: "./scripts/evil.sh", argv: [] })).rejects.toMatchObject({ code: "ROOT_PATH_DENIED" });
    await expect(host.runCommand({ ...base, executable: "../evil.sh", argv: [] })).rejects.toMatchObject({ code: "ROOT_PATH_DENIED" });
    await expect(host.runCommand({ ...base, executable: ".git/hooks/pre-commit", argv: [] })).rejects.toMatchObject({ code: "ROOT_PATH_PROTECTED" });
    expect(existsSync(join(outside, "pwned"))).toBe(false);
  });

  it("裸名本身仍然可以起——拒绝的是名单和越界，不是所有命令", async () => {
    const { host, base } = await ready();
    const started = await host.startBackgroundCommand({ ...base, executable: "true", argv: [] });
    expect(started.commandId).toBeTruthy();
    await expect(host.waitBackgroundCommand(started.commandId)).resolves.toMatchObject({ exitCode: 0 });
  });
});
