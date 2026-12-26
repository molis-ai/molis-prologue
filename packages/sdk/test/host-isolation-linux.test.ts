import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { linuxLaunch } from "../src/host/plugin/node-isolation-linux.js";

// Exercise the real Linux argument builder on a private filesystem tree, including on macOS.
// Stop a regression before it can enumerate the test runner's disk.
const walked = vi.hoisted(() => [] as string[]);
const sockets = vi.hoisted(() => ({ table: "" }));
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return {
    ...fs,
    readFile: (path: string) => {
      if (path !== "/proc/net/unix") throw new Error("unexpected file read");
      return Promise.resolve(sockets.table);
    },
    readdir: (path: string, options: { withFileTypes: true }) => {
      walked.push(path);
      if (path === "/") throw new Error("unexpected root walk");
      return fs.readdir(path, options);
    },
  };
});
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return { ...fs, lstatSync: vi.fn(fs.lstatSync) };
});

const command = { executable: "/usr/bin/true", argv: [] };
let base: string, home: string, root: string, store: string;

function file(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "fixture");
  return path;
}

describe.skipIf(process.platform === "win32")("Linux 命令启动前的路径检查", () => {
  beforeEach(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), "prologue-linux-mounts-")));
    home = join(base, "home");
    root = join(base, "repo", "project");
    store = join(base, "state");
    for (const dir of [home, root, store]) mkdirSync(dir, { recursive: true });
    vi.stubEnv("HOME", home);
    expect(homedir()).toBe(home);
    walked.length = 0;
    sockets.table = "";
    vi.mocked(lstatSync).mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(base, { recursive: true, force: true });
  });

  it("工作区和可写目录只走一次，不遍历只读授权、主目录、链接、node_modules 或被遮住的目录", async () => {
    const cache = join(home, ".cargo"), temp = join(base, "tmp"), extra = join(base, "extra");
    const readOnly = join(base, "read-only"), nested = join(root, "sub"), modules = join(nested, "node_modules");
    const grantedFile = file(join(base, "out"));
    const outside = file(join(readOnly, ".env"));
    const skipped = file(join(modules, "lib", ".env"));
    const elsewhere = join(extra, "node_modules");
    mkdirSync(elsewhere, { recursive: true });
    const masks = [join(root, ".env"), join(nested, "prod.env"), join(cache, "credentials.toml"),
      join(cache, "sub", "id_rsa"), join(temp, ".env.local"), join(extra, "private.pem")].map(file);
    file(join(nested, ".ssh", "key"));
    file(join(nested, ".git", "config"));
    const head = file(join(dirname(root), ".git", "HEAD"));
    const config = file(join(dirname(root), ".git", "config"));
    symlinkSync(readOnly, join(root, "link"), "dir");
    const { argv } = await linuxLaunch(root, root, store, command, new AbortController().signal, { paths: [
      { path: extra, access: "write" }, { path: readOnly, access: "read" }, { path: grantedFile, access: "write" },
    ] }, undefined, [cache, nested, cache], temp);
    expect(walked.sort()).toEqual([root, nested, cache, join(cache, "sub"), temp, extra].sort());
    const mounted = argv.join("\n");
    for (const path of masks) expect(mounted.split(`--ro-bind\n/dev/null\n${path}\n`), path).toHaveLength(2);
    expect(mounted, "the workspace's own dependencies are the command's to change").not.toContain(`--ro-bind\n${modules}\n`);
    expect(mounted, "another tree's are not").toContain(`--ro-bind\n${elsewhere}\n${elsewhere}\n`);
    expect(mounted).toContain(`--tmpfs\n${dirname(head)}\n--ro-bind\n${head}\n${head}\n--remount-ro\n${dirname(head)}\n`);
    for (const path of [outside, skipped, config]) expect(argv).not.toContain(path);
    expect(argv).toContain(join(nested, ".git"));
    expect(argv).toContain(join(nested, ".ssh"));
    expect(argv.indexOf(join(cache, "credentials.toml"))).toBeGreaterThan(argv.lastIndexOf(cache));
  });

  it("App 点名只读的路径在可写树里只读挂回，上面每一级自己成为挂载点；树外的、还没有的、链接不挂，敏感文件照样遮在最后", async () => {
    const config = file(join(root, ".molis", "hooks.json")), script = file(join(root, "scripts", "checks", "lint.sh"));
    const secret = file(join(root, ".molis", ".env"));
    const outside = file(join(base, "elsewhere", "file")), missing = join(root, "later.json"), link = join(root, "link.json");
    symlinkSync(config, link);
    const { argv } = await linuxLaunch(root, root, store, command, new AbortController().signal, undefined, undefined, [], undefined, [], undefined,
      [script, config, outside, missing, link]);
    const mounted = argv.join("\n");
    const at = (kind: string, path: string) => mounted.indexOf(`${kind}\n${path}\n${path}\n`);
    const order = [at("--bind", root), at("--bind", join(root, "scripts")), at("--bind", join(root, "scripts", "checks")), at("--ro-bind", script)];
    expect(order.every((value, index) => value >= 0 && (index === 0 || value > order[index - 1]!)), mounted).toBe(true);
    expect(at("--ro-bind", config)).toBeGreaterThan(at("--bind", join(root, ".molis")));
    expect(mounted.indexOf(`--ro-bind\n/dev/null\n${secret}\n`)).toBeGreaterThan(at("--bind", join(root, ".molis")));
    for (const path of [outside, missing, link]) expect(argv).not.toContain(path);
  });

  it("每个固定位置只检查一次，按实际类型遮挡，工作区内的多段名称照常匹配", async () => {
    const dirs = [".ssh", ".aws", ".config/gcloud", ".azure", ".gnupg", ".terraform.d"].map(name => join(home, name));
    const files = [".vault-token", ".npmrc", ".netrc", ".git-credentials", ".config/git/credentials", ".cargo/credentials",
      ".cargo/credentials.toml", ".pypirc", ".pgpass"].map(name => file(join(home, name)));
    for (const dir of dirs) file(join(dir, "fixture"));
    const nested = file(join(root, "src", ".config", "git", "credentials"));
    const visible = [file(join(root, ".env.example")), file(join(home, ".env.production")), file(join(root, "id_rsa.pub")),
      file(join(home, "notes")), file(join(root, "src", "credentials", "index.ts"))];
    const { argv } = await linuxLaunch(root, root, store, command, new AbortController().signal);
    const mounted = argv.join("\n");
    for (const path of [store, ...dirs, ...files]) {
      expect(vi.mocked(lstatSync).mock.calls.filter(([input]) => input === path), path).toHaveLength(1);
    }
    for (const path of [store, ...dirs]) expect(mounted).toContain(`--tmpfs\n${path}\n--remount-ro\n${path}\n`);
    for (const path of [...files, nested]) expect(mounted).toContain(`--ro-bind\n/dev/null\n${path}\n`);
    for (const path of visible) expect(argv).not.toContain(path);
  });

  it("Git 诊断仍检查只读工作区，每次启动重新发现文件，保留本仓库的元数据", async () => {
    const metadata = join(root, ".git");
    file(join(metadata, "HEAD"));
    const launch = () => linuxLaunch(root, root, store, command, new AbortController().signal, undefined,
      { metadata, diagnosticArgv: ["status"] });
    const env = join(root, ".env");
    expect((await launch()).argv).not.toContain(env);
    file(env);
    const { argv } = await launch();
    expect(walked).toEqual([root, root]);
    expect(argv).toContain(env);
    expect(argv).not.toContain(metadata);
    expect(argv.join("\n")).toContain(`--ro-bind\n${root}\n${root}\n`);
  });

  it("固定凭据链接遮住真实目标，悬空链接和不存在的多段位置不影响启动", async () => {
    const dir = join(home, "cloud");
    file(join(dir, "key"));
    const login = file(join(home, "login"));
    symlinkSync(dir, join(home, ".aws"), "dir");
    symlinkSync(login, join(home, ".netrc"));
    symlinkSync(join(base, "gone"), join(home, ".vault-token"));
    file(join(home, ".cargo"));
    const { argv } = await linuxLaunch(root, root, store, command, new AbortController().signal);
    expect(walked).toEqual([root]);
    expect(argv.join("\n")).toContain(`--tmpfs\n${dir}\n--remount-ro\n${dir}\n`);
    expect(argv.join("\n")).toContain(`--ro-bind\n/dev/null\n${login}\n`);
    expect(argv).not.toContain(join(home, ".vault-token"));
  });

  it("把受保护目录内的子目录选为工作区也不会遍历它或开放写入", async () => {
    for (const name of [".git", ".env", ".ssh"]) {
      const path = join(root, name, "child");
      mkdirSync(path, { recursive: true });
      await expect(linuxLaunch(path, path, store, command, new AbortController().signal))
        .rejects.toMatchObject({ code: "COMMAND_DENIED" });
    }
    const path = join(root, "node_modules", "lib");
    mkdirSync(path, { recursive: true });
    const { argv } = await linuxLaunch(path, path, store, command, new AbortController().signal);
    expect(argv.join("\n")).toContain(`--ro-bind\n${path}\n${path}\n`);
    expect(walked).toEqual([]);
  });

  it("沙箱建好、命令真正开始之前先在 4 号描述符上报一声，再原样换成命令本身", async () => {
    const launch = await linuxLaunch(root, root, store, { executable: "/usr/bin/env", argv: ["a b", "$HOME"] }, new AbortController().signal);
    expect(launch.announcesStart).toBe(true);
    expect(launch.argv.slice(launch.argv.indexOf("--seccomp"))).toEqual(["--seccomp", "3", "--",
      "/bin/sh", "-c", 'printf . >&4 && exec 4>&- && exec "$@"', "sh", "/usr/bin/env", "a b", "$HOME"]);
  });

  it("通过内核表遮住其他命令的宿主套接字，不列出它所在的目录", async () => {
    const socket = join(home, "host socket");
    const server = createServer();
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
    try {
      const row = "0000000000000000: 00000002 00000000 00010000 0001 01  1948 ";
      sockets.table = [socket, socket, "@abstract", file(join(home, "regular")), join(home, "gone")].map(name => row + name).join("\n");
      const { argv } = await linuxLaunch(root, root, store, command, new AbortController().signal);
      expect(argv.join("\n").split(`--ro-bind\n/dev/null\n${socket}\n`)).toHaveLength(2);
      expect(argv).not.toContain(join(home, "regular"));
      expect(walked).toEqual([root]);
    } finally { server.close(); }
  });
});
