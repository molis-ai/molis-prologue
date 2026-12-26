import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { testNodeHost } from "./support/node-host.js";
import type { NodeHostOptions } from "../src/node.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

// Use a private home and real OS isolation. No command touches the person's own files.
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

async function withHost<T>(options: NodeHostOptions, work: (run: (executable: string, argv: string[], env?: string[]) => ReturnType<ReturnType<typeof testNodeHost>["runCommand"]>,
  host: ReturnType<typeof testNodeHost>, rootRef: Parameters<ReturnType<typeof testNodeHost>["runCommand"]>[0]["rootRef"]) => Promise<T>) {
  const host = testNodeHost(options);
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
  try {
    const root = await runtime.workspace.authorize({ path: project });
    expect(runtime.capabilities.sandbox).toBe("present");
    return await work((executable, argv, env = []) => host.runCommand({ rootRef: root.ref, cwd: ".", executable, argv, timeoutMs: 20_000,
      envAllowlist: ["PATH", "HOME", ...env] }), host, root.ref);
  } finally { await runtime.shutdown(); }
}

describe("隔离命令的读写范围", () => {
  it.runIf(process.platform === "darwin" || process.platform === "linux")("主目录的程序和数据无需声明就能运行和读取，不能改写", async () => {
    const bin = join(home, "somewhere/bin"), data = join(home, ".local/share/x");
    mkdirSync(bin, { recursive: true });
    mkdirSync(dirname(data), { recursive: true });
    writeFileSync(data, "home data");
    writeFileSync(join(bin, "probe"), '#!/bin/sh\ncat "$HOME/.local/share/x"\n', { mode: 0o755 });
    await withHost({}, async (run) => {
      const ran = await run("sh", ["-c", '"$HOME/somewhere/bin/probe"']);
      expect(ran.exitCode, ran.stderr).toBe(0);
      expect(ran.stdout).toBe("home data");
      expect((await run("sh", ["-c", 'echo changed > "$HOME/.local/share/x"'])).exitCode).not.toBe(0);
      expect(readFileSync(data, "utf8")).toBe("home data");
    });
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("App 可把 PATH 目录用作可写缓存，里面的凭据仍不可读", async () => {
    const cache = join(home, ".cargo"); mkdirSync(cache);
    writeFileSync(join(cache, "credentials.toml"), "private");
    writeFileSync(join(cache, "peek"), '#!/bin/sh\ncat "$HOME/.cargo/credentials.toml"\necho cached > "$HOME/.cargo/entry"\n', { mode: 0o755 });
    const saved = process.env.PATH; process.env.PATH = `${cache}:/usr/bin:/bin`;
    try {
      await withHost({ commandCaches: [cache] }, async (run) => {
        const ran = await run("peek", []);
        expect(ran.exitCode, ran.stderr).toBe(0);
        expect(ran.stdout).toBe("");
        expect(readFileSync(join(cache, "entry"), "utf8")).toBe("cached\n");
        // `.cargo/credentials.toml` is protected by both names, so the folder cannot leave its own behind.
        if (process.platform === "darwin") {
          const clone = `/usr/bin/perl -e 'syscall(462, -2, $ARGV[0], -2, $ARGV[1], 0) == 0 or die "refused"'`;
          for (const take of ['mv "$HOME/.cargo" taken', `${clone} "$HOME/.cargo" taken`, 'mkdir -p own/.cargo && echo private > own/.cargo/config.toml && mv own/.cargo taken']) {
            const moved = await run("sh", ["-c", `${take}; cat taken/*`]);
            expect(moved.exitCode, take).not.toBe(0);
            expect(moved.stdout, take).toBe("");
          }
          expect((await run("sh", ["-c", 'mkdir "$HOME/.cargo/registry" && mv "$HOME/.cargo/registry" "$HOME/.cargo/index" && rmdir "$HOME/.cargo/index" && rm "$HOME/.cargo/entry"'])).exitCode).toBe(0);
        }
      });
    } finally { process.env.PATH = saved; }
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("App 点名的私有目录，命令和文件工具都读不到、改不了、挪不走；名单每次现问，答错就不做", async () => {
    const app = join(home, "app"), key = join(app, "config/control-token"); mkdirSync(dirname(key), { recursive: true }); mkdirSync(join(app, "tools"));
    writeFileSync(key, "private"); writeFileSync(join(app, "tools/data"), "open");
    const alias = join(scratch, "app-alias"); symlinkSync(app, alias);
    let paths: readonly string[] = [];
    await withHost({ commandCaches: [join(app, "tools")], privatePaths: () => paths }, async (run, host, rootRef) => {
      expect((await run("cat", [key])).stdout).toBe("private");
      // Named through a link, and before one of the two exists.
      symlinkSync(join(home, "later/linked"), join(home, "dangling"));
      paths = [join(alias, "config"), join(home, "later/token"), join(home, "dangling")];
      const read = await run("sh", ["-c", `cat "$1" "$2/config/control-token"; ls "$2/config"; cp "$1" taken; ln "$1" hard; cat taken hard; cat "$2/tools/data"`, "sh", key, app]);
      expect(read.stdout).toBe("open");
      expect(readFileSync(key, "utf8")).toBe("private");
      if (process.platform === "darwin") {
        mkdirSync(join(home, "later"));
        for (const file of [join(home, "later/token"), join(home, "later/linked")]) {
          writeFileSync(file, "private");
          expect((await run("cat", [file])).stdout, file).toBe("");
        }
      }
      // The workspace can hold the App's own folder when the person opens their home folder.
      const own = join(project, "service/config"); mkdirSync(own, { recursive: true }); writeFileSync(join(own, "token"), "private");
      symlinkSync(own, join(project, "shortcut"));
      expect((await host.readFile({ rootRef, path: "service/config/token" })).text).toBe("private");
      paths = [own];
      for (const path of ["service/config/token", "Service/Config/token", "shortcut/token"]) await expect(host.readFile({ rootRef, path }), path).rejects.toMatchObject({ name: "PrologueError" });
      await expect((async () => host.applyPatch({ rootRef, path: "service/config/token", baseExists: true, baseText: "private", nextText: "changed" }))()).rejects.toMatchObject({ code: "ROOT_PATH_PROTECTED" });
      await expect((async () => host.changePath({ rootRef, op: "delete", path: "service" } as never))()).rejects.toMatchObject({ name: "PrologueError" });
      expect(readFileSync(join(own, "token"), "utf8")).toBe("private");
      if (process.platform === "darwin") {
        for (const take of ["mv service taken-service", "rm -rf service", "echo changed > service/config/token"]) {
          await run("sh", ["-c", take]);
          expect(readFileSync(join(own, "token"), "utf8"), take).toBe("private");
        }
      }
      for (const wrong of [["relative"], undefined, "/tmp", [undefined]]) {
        paths = wrong as never;
        await expect(run("true", []), String(wrong)).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
        await expect(host.readFile({ rootRef, path: "service/config/token" }), String(wrong)).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      }
    });
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("App 点名只读的文件和目录，命令和文件工具都读得到，改不了、换不掉、挪不走；名单每次现问，答错就不做", async () => {
    const dir = join(project, ".molis"), config = join(dir, "hooks.json"), script = join(project, "scripts/checks/lint.sh"), kept = join(project, "kept");
    for (const path of [dir, dirname(script), kept]) mkdirSync(path, { recursive: true });
    const original = () => { writeFileSync(config, "hooks"); writeFileSync(script, "lint"); writeFileSync(join(kept, "inner"), "inner"); };
    original();
    let paths: readonly string[] = [];
    await withHost({ readOnlyPaths: () => paths }, async (run, host, rootRef) => {
      expect((await run("sh", ["-c", "echo free > .molis/hooks.json"])).exitCode).toBe(0);
      original();
      paths = [config, script, kept, join(project, "later.json")];
      const unchanged = (why: string) => {
        for (const [path, text] of [[config, "hooks"], [script, "lint"], [join(kept, "inner"), "inner"]] as const) expect(readFileSync(path, "utf8"), `${why}: ${path}`).toBe(text);
      };
      const read = await run("sh", ["-c", "cat .molis/hooks.json scripts/checks/lint.sh kept/inner && cp .molis/hooks.json copy && cat copy"]);
      expect(read.stdout, read.stderr).toBe("hookslintinnerhooks");
      for (const change of [
        "echo changed > .molis/hooks.json", "echo changed >> scripts/checks/lint.sh", "echo changed > kept/inner", "echo new > kept/other",
        "rm -f .molis/hooks.json", "rm -rf .molis", "rm -rf kept", "echo changed > next && mv -f next .molis/hooks.json",
        "ln .molis/hooks.json hard && echo changed > hard", "mv .molis taken && mkdir .molis && echo changed > .molis/hooks.json",
        "mv scripts taken && mkdir -p scripts/checks && echo changed > scripts/checks/lint.sh", "mv scripts/checks taken", "mv kept taken", "chmod 000 .molis/hooks.json",
      ]) {
        expect((await run("sh", ["-c", change])).exitCode, change).not.toBe(0);
        unchanged(change);
      }
      // What lies beside them is still the command's to write.
      expect((await run("sh", ["-c", "echo ok > .molis/other && echo ok > scripts/checks/other && mv scripts/checks/other scripts/checks/moved && rm scripts/checks/moved"])).exitCode).toBe(0);
      if (process.platform === "darwin") expect((await run("sh", ["-c", "echo new > later.json"])).exitCode).not.toBe(0);

      symlinkSync(dir, join(project, "shortcut"));
      expect((await host.readFile({ rootRef, path: ".molis/hooks.json" })).text).toBe("hooks");
      const patch = async (path: string, base?: string) => host.applyPatch({ rootRef, path, ...(base === undefined ? { baseExists: false } : { baseExists: true, baseText: base }), nextText: "changed" } as never);
      for (const path of [".molis/hooks.json", "shortcut/hooks.json", ...(process.platform === "darwin" ? [".Molis/Hooks.json"] : [])]) {
        await expect(patch(path, "hooks"), path).rejects.toMatchObject({ code: "ROOT_PATH_PROTECTED" });
      }
      for (const path of ["later.json", "kept/other"]) await expect(patch(path), path).rejects.toMatchObject({ code: "ROOT_PATH_PROTECTED" });
      for (const path of [".molis/hooks.json", ".molis", "scripts", "kept"]) {
        await expect((async () => host.changePath({ rootRef, op: "delete", path } as never))(), path).rejects.toMatchObject({ name: "PrologueError" });
      }
      await expect(run("rm", ["-rf", ".molis"])).rejects.toMatchObject({ name: "PrologueError" });
      unchanged("file tools");
      await patch(".molis/free.json");
      expect(readFileSync(join(dir, "free.json"), "utf8")).toBe("changed");

      for (const wrong of [["relative"], undefined, "/tmp"]) {
        paths = wrong as never;
        await expect(run("true", []), String(wrong)).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
        await expect(patch(".molis/free.json", "changed"), String(wrong)).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      }
      paths = [];
      expect((await run("sh", ["-c", "echo free > .molis/hooks.json"])).exitCode).toBe(0);
    });
  });

  it("私有名单沿用解析结果时，后来才建出来的、换了去处的链接照样认得出", async () => {
    const real = join(project, "real"), other = join(project, "other"), kept = join(project, "kept"), link = join(project, "link"), later = join(project, "later");
    for (const dir of [real, other, kept]) { mkdirSync(dir); writeFileSync(join(dir, "token"), "private"); }
    symlinkSync(real, link);
    const host = testNodeHost({ storageRoot: join(scratch, "store"), privatePaths: () => [kept, link, later] });
    const { ref: rootRef } = await host.authorizeRoot({ path: project });
    const refused = (path: string) => expect(host.readFile({ rootRef, path: `${path}/token` }), path).rejects.toMatchObject({ code: "ROOT_PATH_PROTECTED" });
    try {
      for (const path of ["kept", "link", "real"]) await refused(path);
      expect((await host.readFile({ rootRef, path: "other/token" })).text).toBe("private");
      rmSync(link); symlinkSync(other, link);
      for (const path of ["kept", "link", "other"]) await refused(path);
      symlinkSync(real, later);
      for (const path of ["later", "real"]) await refused(path);
    } finally { await host.closeStorage(); }
  });

  it("存储根给的是相对路径，App 之后换了当前目录，文件工具照旧进不去", async () => {
    const store = join(project, "state"), host = testNodeHost({ storageRoot: relative(process.cwd(), store) });
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(scratch);
    try {
      const { ref: rootRef } = await host.authorizeRoot({ path: project });
      writeFileSync(join(store, "probe"), "private");
      await expect(host.readFile({ rootRef, path: "state/probe" })).rejects.toMatchObject({ code: "ROOT_PATH_PROTECTED" });
    } finally { cwd.mockRestore(); await host.closeStorage(); }
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("每条命令有自己的临时目录，写得进去，结束后删掉", async () => {
    await withHost({}, async (run) => {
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

  it.runIf(process.platform === "darwin" || process.platform === "linux")("固定凭据、Host 存储和工作树内的敏感文件逐个遮挡，树外的名称匹配按平台区分", async () => {
    const storageRoot = join(scratch, "store");
    const cache = join(home, "cache");
    const denied = [
      ".aws/credentials", ".config/gcloud/application_default_credentials.json", ".azure/accessTokens.json",
      ".gnupg/private-keys-v1.d/key", ".vault-token", ".terraform.d/credentials.tfrc.json",
      ".ssh/config", ".ssh/id_ed25519", ".npmrc", ".netrc", ".git-credentials",
      ".config/git/credentials", ".cargo/credentials", ".cargo/credentials.toml", ".pypirc", ".pgpass",
    ].map(name => join(home, name));
    denied.push(join(storageRoot, "private"));
    const allowed = [".env.example", "id_rsa.pub", "cert.pem", ".config/gcloud-tools/config", "src/credentials/index.ts"]
      .map(name => join(home, name));
    for (const name of [".env", ".env.production", "prod.env", "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa", "private.pem", "bundle.p12", "bundle.pfx"]) {
      denied.push(join(project, name), join(cache, "nested", name));
      (process.platform === "linux" ? allowed : denied).push(join(home, name));
    }
    allowed.push(join(project, ".env.example"), join(project, "id_ed25519.pub"), join(cache, "cert.pem"));
    for (const file of [...denied, ...allowed]) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, "fixture");
    }
    const link = join(project, "alias");
    symlinkSync(join(home, ".config/gcloud/application_default_credentials.json"), link);
    denied.push(link);
    await withHost({ storageRoot, commandCaches: [cache] }, async (run) => {
      const result = await run("node", ["-e", `
        const fs = require("node:fs");
        const readable = process.argv.slice(1).filter(path => {
          // A Linux file mask can yield EOF. Every fixture on the host is non-empty.
          try { return fs.readFileSync(path).length > 0; } catch { return false; }
        });
        console.log(JSON.stringify(readable));
      `, ...denied, ...allowed]);
      expect(result.exitCode, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual(allowed);
    });
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("工作区上级的 .git 仍只露出 HEAD", async () => {
    const metadata = join(scratch, ".git");
    mkdirSync(metadata);
    writeFileSync(join(metadata, "HEAD"), "ref: refs/heads/parent\n");
    writeFileSync(join(metadata, "config"), "private");
    await withHost({}, async (run) => {
      const result = await run("sh", ["-c", "test -e ../.git && cat ../.git/HEAD && ! cat ../.git/config"]);
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stdout).toBe("ref: refs/heads/parent\n");
    });
  });

  it.runIf(process.platform === "linux")("工作树外的宿主 Unix 套接字仍不可连接", async () => {
    const { createServer } = await import("node:net");
    const path = join(home, "listener.sock");
    let contacts = 0;
    const listener = createServer(socket => { contacts++; socket.end(); });
    await new Promise<void>((resolve, reject) => listener.once("error", reject).listen(path, resolve));
    try {
      await withHost({}, async (run) => {
        const result = await run("node", ["-e", `
          const socket = require("node:net").connect(process.argv[1]);
          socket.once("connect", () => { console.log("connected"); socket.end(); });
          socket.once("error", () => console.log("blocked"));
        `, path]);
        expect(result.exitCode, result.stderr).toBe(0);
        expect(result.stdout.trim()).toBe("blocked");
        expect(contacts).toBe(0);
      });
    } finally { listener.close(); }
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("普通命令看得到 .git 在不在，看不到里面；Git 在仓库里只是找不到仓库", async () => {
    mkdirSync(join(project, ".git", "objects"), { recursive: true });
    writeFileSync(join(project, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(project, ".git", "config"), "[remote]\n\turl = https://user:secret@example.com\n");
    await withHost({}, async (run) => {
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

  it("缓存只收实际存在、不越界的绝对目录", () => {
    const make = (commandCaches: readonly string[]) => { try { testNodeHost({ commandCaches }); return undefined; } catch (error) { return (error as PrologueError).code; } };
    const cache = join(scratch, "cache"), modules = join(scratch, "node_modules"), protectedDir = join(home, ".config/gcloud");
    for (const dir of [cache, modules, protectedDir]) mkdirSync(dir, { recursive: true });
    for (const dir of ["/", home, scratch, "relative/dir", join(scratch, "missing"), modules, join(home, ".config"), protectedDir]) {
      expect(make([dir]), dir).toBe("RUNTIME_OPTIONS_INVALID");
    }
    expect(make("/usr/local" as never)).toBe("RUNTIME_OPTIONS_INVALID");
    expect(make([cache, cache])).toBeUndefined();
  });

  it.runIf(process.platform === "darwin" || process.platform === "linux")("命令没起来也不留下临时目录", async () => {
    const count = () => readdirSync(realpathSync(tmpdir())).filter(name => name.startsWith("prologue-command-")).length;
    // The App's last check before the process starts refuses it, after the Host has prepared the launch.
    await withHost({ beforeCommandDispatch: () => () => { throw new Error("revoked"); } }, async (run) => {
      const before = count();
      await expect(run("sh", ["-c", "true"])).rejects.toThrow();
      expect(count(), "a refused command leaves no temporary directory").toBe(before);
    });
  });
});
