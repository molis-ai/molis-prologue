import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { testNodeHost } from "./support/node-host.js";
import type { NodeHostOptions } from "../src/node.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

// Real OS isolation only: what the App lets every command use beyond its workspace (toolchains to read and run, caches to
// read and write), the command's own temporary directory, and the person's Git configuration. Mocks cannot show isolation.
let scratch: string, project: string, home: string, savedHome: string | undefined, savedTmp: string | undefined;

beforeEach(() => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "prologue-command-dirs-")));
  project = join(scratch, "project"); home = join(scratch, "home");
  mkdirSync(project); mkdirSync(home); mkdirSync(join(scratch, "tmp"));
  savedHome = process.env.HOME; savedTmp = process.env.TMPDIR;
  process.env.HOME = home;
  // Command temporary directories are counted below: other files' commands run in parallel, so this file has a system
  // temporary directory of its own.
  process.env.TMPDIR = join(scratch, "tmp");
});

afterEach(() => {
  if (savedHome === undefined) delete process.env.HOME; else process.env.HOME = savedHome;
  if (savedTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = savedTmp;
  rmSync(scratch, { recursive: true, force: true });
});

/** A directory laid out like an installed toolchain: an executable under `bin` and the files it reads beside it. */
function toolchain(name: string, script: string): string {
  const prefix = join(scratch, name), bin = join(prefix, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(prefix, "data.txt"), "toolchain data\n");
  writeFileSync(join(bin, "probe-tool"), `#!/bin/sh\n${script}\n`);
  chmodSync(join(bin, "probe-tool"), 0o755);
  return prefix;
}

async function withHost<T>(options: NodeHostOptions, work: (run: (executable: string, argv: string[], env?: string[]) => ReturnType<ReturnType<typeof testNodeHost>["runCommand"]>, present: boolean) => Promise<T>) {
  const host = testNodeHost(options);
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
  try {
    const root = await runtime.workspace.authorize({ path: project });
    const present = runtime.capabilities.sandbox === "present";
    return await work((executable, argv, env = []) => host.runCommand({ rootRef: root.ref, cwd: ".", executable, argv, timeoutMs: 20_000,
      envAllowlist: ["PATH", "HOME", ...env] }), present);
  } finally { await runtime.shutdown(); }
}

describe("命令可用的工作区外目录：工具目录、缓存、各自的临时目录与 git 配置", () => {
  it.runIf(process.platform === "darwin" || process.platform === "linux")("工具目录只有 App 声明了才能运行、读取，且始终写不了", async () => {
    const prefix = toolchain("tools", `cat "$(dirname "$0")/../data.txt"; echo changed > "$(dirname "$0")/../data.txt" && echo wrote`);
    const path = `${join(prefix, "bin")}:/usr/bin:/bin`;
    const saved = process.env.PATH; process.env.PATH = path;
    try {
      await withHost({}, async (run, present) => {
        if (!present) return;
        const refused = await run("probe-tool", []).catch((error: PrologueError) => error);
        expect("exitCode" in refused ? refused.exitCode : refused.code, "an undeclared toolchain does not run").not.toBe(0);
      });
      await withHost({ commandToolchains: [prefix] }, async (run, present) => {
        if (!present) return;
        const ran = await run("probe-tool", []);
        expect(ran.stdout).toContain("toolchain data");
        expect(ran.stdout, "a toolchain is never written").not.toContain("wrote");
      });
    } finally { process.env.PATH = saved; }
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("缓存目录可读写；cargo 的凭据在声明的目录里照样拦", async () => {
    const cache = join(scratch, "cache"); mkdirSync(cache);
    const cargo = join(scratch, ".cargo"); mkdirSync(join(cargo, "bin"), { recursive: true });
    writeFileSync(join(cargo, "credentials.toml"), "[registry]\ntoken = \"secret\"\n");
    writeFileSync(join(cargo, "bin", "peek"), `#!/bin/sh\ncat "${join(cargo, "credentials.toml")}" && echo leaked\necho cached > "${join(cache, "entry")}" && echo stored\n`);
    chmodSync(join(cargo, "bin", "peek"), 0o755);
    const saved = process.env.PATH; process.env.PATH = `${join(cargo, "bin")}:/usr/bin:/bin`;
    try {
      await withHost({ commandToolchains: [cargo], commandCaches: [cache] }, async (run, present) => {
        if (!present) return;
        const ran = await run("peek", []);
        expect(ran.stdout, "the cache is writable").toContain("stored");
        expect(ran.stdout, "cargo's registry token stays denied").not.toContain("leaked");
        expect(existsSync(join(cache, "entry"))).toBe(true);
      });
    } finally { process.env.PATH = saved; }
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("每条命令有自己的临时目录，写得进去，结束后删掉", async () => {
    await withHost({}, async (run, present) => {
      if (!present) return;
      const before = readdirSync(realpathSync(tmpdir())).filter(name => name.startsWith("prologue-command-")).length;
      const ran = await run("sh", ["-c", `echo x > "$TMPDIR/probe" && cat "$TMPDIR/probe" && echo "$TMPDIR"`], ["TMPDIR"]);
      expect(ran.exitCode, ran.stderr).toBe(0);
      expect(ran.stdout).toContain("prologue-command-");
      const shared = await run("sh", ["-c", `echo x > /tmp/prologue-shared-probe-${process.pid} && echo wrote`]);
      expect(shared.stdout, "the system temporary directory outside the command's own stays closed").not.toContain("wrote");
      const after = readdirSync(realpathSync(tmpdir())).filter(name => name.startsWith("prologue-command-")).length;
      expect(after, "the command's temporary directory is removed once it ends").toBe(before);
    });
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("git 读得到本人的配置，私钥与凭据照旧读不到", async () => {
    writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = Probe Person\n");
    mkdirSync(join(home, ".config", "git"), { recursive: true });
    writeFileSync(join(home, ".config", "git", "ignore"), "*.tmp\n");
    writeFileSync(join(home, ".git-credentials"), "https://user:secret@example.com\n");
    writeFileSync(join(home, ".config", "git", "credentials"), "https://user:secret@example.com\n");
    await withHost({}, async (run, present) => {
      if (!present) return;
      // Repository discovery looks for a .git in the workspace first: seeing it is absent lets Git go on to the global configuration.
      const name = await run("git", ["config", "--global", "--get", "user.name"]);
      expect(name.stdout.trim(), name.stderr).toBe("Probe Person");
      for (const file of [join(home, ".git-credentials"), join(home, ".config", "git", "credentials")]) {
        const credentials = await run("sh", ["-c", `cat "${file}" && echo leaked`]);
        expect(credentials.stdout, file).not.toContain("leaked");
      }
    });
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("普通命令看得到 .git 在不在，看不到里面；Git 在仓库里只是找不到仓库", async () => {
    mkdirSync(join(project, ".git", "objects"), { recursive: true });
    writeFileSync(join(project, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(project, ".git", "config"), "[remote]\n\turl = https://user:secret@example.com\n");
    await withHost({}, async (run, present) => {
      if (!present) return;
      const seen = await run("sh", ["-c", "test -e .git && echo present; cat .git/HEAD"]);
      expect(seen.stdout).toContain("present");
      expect(seen.stdout).toContain("refs/heads/main");
      // macOS refuses the listing; Linux lists the HEAD-only layer over it. Neither shows what is inside.
      const inside = await run("sh", ["-c", "cat .git/config && echo leaked; ls .git"]);
      expect(inside.stdout).not.toContain("leaked");
      expect(inside.stdout).not.toMatch(/config|objects/);
      const git = await run("git", ["rev-parse", "--is-inside-work-tree"]);
      expect(git.exitCode).not.toBe(0);
      expect(git.stderr).toContain("not a git repository");
    });
  });

  it("工具目录与缓存目录只收实际存在、不越界的绝对目录", async () => {
    const make = (options: NodeHostOptions) => { try { testNodeHost(options); return undefined; } catch (error) { return (error as PrologueError).code; } };
    expect(make({ commandToolchains: ["/"] })).toBe("RUNTIME_OPTIONS_INVALID");
    expect(make({ commandToolchains: [home] })).toBe("RUNTIME_OPTIONS_INVALID");
    expect(make({ commandToolchains: ["relative/dir"] })).toBe("RUNTIME_OPTIONS_INVALID");
    expect(make({ commandToolchains: [join(scratch, "missing")] })).toBe("RUNTIME_OPTIONS_INVALID");
    const modules = join(scratch, "node_modules"); mkdirSync(modules);
    expect(make({ commandCaches: [modules] })).toBe("RUNTIME_OPTIONS_INVALID");
    expect(make({ commandToolchains: [modules] })).toBeUndefined();
    expect(make({ commandToolchains: [scratch] }), "nothing holding the home directory").toBe("RUNTIME_OPTIONS_INVALID");
    expect(make({ commandToolchains: "/usr/local" as never })).toBe("RUNTIME_OPTIONS_INVALID");
    const tools = join(scratch, "tools"); mkdirSync(join(tools, "cache"), { recursive: true });
    expect(make({ commandToolchains: [tools], commandCaches: [join(tools, "cache")] }), "a cache never overlaps a toolchain").toBe("RUNTIME_OPTIONS_INVALID");
    expect(make({ commandToolchains: [tools, tools] }), "duplicates are one directory").toBeUndefined();
    mkdirSync(join(home, ".config", "git"), { recursive: true });
    expect(make({ commandCaches: [join(home, ".config")] }), "a cache never holds the person's Git configuration").toBe("RUNTIME_OPTIONS_INVALID");
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("命令没起来也不留下临时目录", async () => {
    const count = () => readdirSync(realpathSync(tmpdir())).filter(name => name.startsWith("prologue-command-")).length;
    // The App's last check before the process starts refuses it, after the Host has prepared the launch.
    await withHost({ beforeCommandDispatch: () => () => { throw new Error("revoked"); } }, async (run, present) => {
      if (!present) return;
      const before = count();
      await expect(run("sh", ["-c", "true"])).rejects.toThrow();
      expect(count(), "a refused command leaves no temporary directory").toBe(before);
    });
  });
});
