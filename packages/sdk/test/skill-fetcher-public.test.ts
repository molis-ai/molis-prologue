import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createGitSkillFetcher,
  createRuntime,
  installSkill,
  type PrologueError,
  type SkillFetchPort,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SKILL_TEXT =
  "---\nname: commit\ndescription: Write a commit message\n---\n\nWrite a commit message.\n";
const NESTED_TEXT = "a nested note\n";

let work: string;
let store: string;

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "skill-fetch-dir-"));
  store = mkdtempSync(join(tmpdir(), "skill-fetch-store-"));
  writeFileSync(join(work, "SKILL.md"), SKILL_TEXT);
  mkdirSync(join(work, "nested"));
  writeFileSync(join(work, "nested", "hello.txt"), NESTED_TEXT);
});
afterEach(() => {
  for (const dir of [work, store]) rmSync(dir, { recursive: true, force: true });
});

describe("公开入口把现有取包器交给消费 App", () => {
  it("**目录源相对路径/正文正确,零命令,同一包能装**", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: work });
      const reader = runtime.workspace.reader(grant.ref, runtime.workspace.ignoreFor(grant.ref));
      let commands = 0;
      const port: SkillFetchPort = {
        listDir: ({ path }) => reader.list({ path: path === "" ? "." : path }),
        readFile: async ({ path }) => {
          const file = await reader.read({ path: path === "" ? "." : path });
          return { path: file.path, text: file.text };
        },
        runCommand: async () => {
          commands += 1;
          throw new Error("directory fetch must not run a command");
        },
      };
      const fetch = createGitSkillFetcher({
        port,
        workRoot: grant.ref,
        stagingDir: "staged",
        egress: { resolveHost: async () => { throw new Error("a directory source resolves nothing"); } },
      });
      const source = { kind: "directory" as const, path: "" };
      const pack = await fetch(source, { maxFiles: 200, maxBytes: 1_000_000 });
      expect(Object.fromEntries(pack.files.map((file) => [file.path, file.text]))).toEqual({
        "SKILL.md": SKILL_TEXT,
        "nested/hello.txt": NESTED_TEXT,
      });
      expect(pack.files).toHaveLength(2);
      expect(commands).toBe(0);

      const written: (typeof pack)[] = [];
      const installed = await installSkill({
        id: "commit",
        source,
        fetch: async () => pack,
        installed: { has: () => false },
        commit: async (one) => {
          written.push(one);
        },
      });
      expect(installed.files).toEqual(pack.files.map((file) => file.path));
      expect(installed.enabled).toBe(false);
      expect(written).toEqual([pack]);
    } finally {
      await runtime.shutdown();
    }
  });
});

it.each([".", "sibling/file", "package/sibling/nested", "package/./file"])(
  "does not walk out of the listed directory or cycle through %s", async path => {
    let listed = 0;
    const fetch = createGitSkillFetcher({
      workRoot: mintRef("authorized-root", "test"), stagingDir: "staged",
      egress: { resolveHost: async () => [] },
      port: {
        listDir: async () => {
          if (++listed > 1) throw Error("unexpected descent");
          return { entries: [{ path, kind: "dir" }] };
        },
        readFile: async () => { throw Error("unexpected read"); },
        runCommand: async () => { throw Error("unexpected execution"); },
      },
    });
    await expect(fetch({ kind: "directory", path: "package" }, { maxFiles: 1, maxBytes: 10 }))
      .rejects.toMatchObject({ code: "SKILL_FETCH_FAILED" });
    expect(listed).toBe(1);
  });

it.each(["directory", "git"] as const)("stops before the next Host operation on %s cancellation", async kind => {
  const control = new AbortController();
  const calls: string[] = [];
  let command: string | undefined;
  const fetch = createGitSkillFetcher({
    workRoot: mintRef("authorized-root", "test"), stagingDir: "stage",
    egress: { resolveHost: async () => [] },
    port: {
      listDir: async () => ({ entries: [{ path: "a", kind: "file" }, { path: "b", kind: "file" }] }),
      readFile: async ({ path }) => { calls.push(path); control.abort(); return { path, text: "ok" }; },
      runCommand: async request => {
        calls.push("command"); command = request.commandId; control.abort();
        return { exitCode: 0, stdout: "", stderr: "", timedOut: false };
      },
      cancelCommand: async id => { calls.push(id); return true; },
    },
  });
  const selected = kind === "directory" ? { kind, path: "." } as const : { kind, repository: "local", commit: "main" } as const;
  await expect(fetch(selected, { maxBytes: 20, maxFiles: 4 }, control.signal))
    .rejects.toMatchObject({ code: "CANCELLED" });
  if (kind === "git") expect(command).toBeTruthy();
  expect(calls).toEqual(kind === "git" ? ["command", command] : ["a"]);
});

it.each(["missing", "moved", "partial", "remaining"])("keeps file selection and budget through the Host (%s)", async mode => {
  const reads: unknown[] = [];
  let lists = 0;
  const fetch = createGitSkillFetcher({
    workRoot: mintRef("authorized-root", "test"), stagingDir: "stage",
    egress: { resolveHost: async () => [] },
    port: {
      listDir: async () => {
        lists++;
        return { entries: [{ path: "pkg/a", kind: "file" }, { path: "pkg/b", kind: "file" }] };
      },
      readFile: async ({ path, maxBytes }) => {
        reads.push([path, maxBytes]);
        return { path: mode === "moved" ? "shared/a" : path, text: "中",
          ...(mode === "partial" && { range: { truncated: true } }) };
      },
      runCommand: async () => { throw Error("unexpected execution"); },
    },
  });
  const job = fetch(mode === "missing" ? { kind: "directory" } as never : { kind: "directory", path: "pkg" },
    { maxFiles: 2, maxBytes: 6 });
  if (mode === "remaining") {
    expect((await job).files).toHaveLength(2);
    expect(reads).toEqual([["pkg/a", 6], ["pkg/b", 3]]);
  } else {
    await expect(job).rejects.toMatchObject({ code: mode === "missing" ? "SKILL_MANIFEST_INVALID" : "SKILL_FETCH_FAILED" });
    expect(lists).toBe(mode === "missing" ? 0 : 1);
    expect(reads).toHaveLength(mode === "missing" ? 0 : 1);
  }
});

describe("git 自己连网，连之前过同一把出网地址闸", () => {
  /** 一个记账的假 Host：只记 git 命令，不真连。 */
  function bench(resolved: Readonly<Record<string, readonly string[]>> = {}, loopback = false, stagingDir = "staged") {
    const argvs: (readonly string[])[] = [];
    const resolvedNames: string[] = [];
    const fetch = createGitSkillFetcher({
      port: {
        runCommand: async (request) => {
          argvs.push(request.argv);
          return { exitCode: 0, stdout: "", stderr: "", timedOut: false };
        },
        listDir: async () => ({ entries: [] }),
        readFile: async () => ({ path: "", text: "" }),
      },
      workRoot: mintRef("authorized-root", "work"),
      stagingDir,
      egress: {
        loopback,
        resolveHost: async (name) => {
          resolvedNames.push(name);
          const found = resolved[name];
          if (found === undefined) throw new Error("NXDOMAIN");
          return found;
        },
      },
    });
    const go = (repository: string) =>
      fetch({ kind: "git", repository, commit: "main" }, { maxFiles: 10, maxBytes: 10_000 });
    return { argvs, resolvedNames, go, fetch };
  }

  it.each(["", ".", "./.", "..", "stage/..", "/outside"])(
    "never starts Git for an invalid staging path %s", async stagingDir => {
      const kit = bench({}, false, stagingDir);
      await expect(kit.go("local")).rejects.toMatchObject({ code: "SKILL_FETCH_FAILED" });
      expect(kit.argvs).toEqual([]);
    });

  it("checks direct fetch refs before any command", async () => {
    const kit = bench();
    await expect(kit.fetch({ kind: "git", repository: "local", commit: "" }, { maxBytes: 1, maxFiles: 1 }))
      .rejects.toMatchObject({ code: "SKILL_FETCH_FAILED" });
    expect(kit.argvs).toEqual([]);
  });

  it("uses the selected repository and revision throughout asynchronous resolution", async () => {
    const kit = bench({ "example.com": ["93.184.216.34"] });
    const repository = "https://example.com/skills";
    const source = { kind: "git" as const, repository, commit: "first" };
    const pending = kit.fetch(source, { maxFiles: 1, maxBytes: 1 });
    source.repository = "other";
    source.commit = "second";
    await pending;
    expect(kit.argvs.find(args => args.includes("fetch"))?.slice(-2)).toEqual([repository, "first"]);
  });

  const refused = async (go: () => Promise<unknown>): Promise<PrologueError> => {
    try {
      await go();
    } catch (error) {
      return error as PrologueError;
    }
    throw new Error("expected a refusal");
  };

  it.each([
    ["云元数据（https）", "https://169.254.169.254/latest/meta-data.git"],
    ["私网（https）", "https://10.0.0.5/team/skills.git"],
    ["私网（ssh://）", "ssh://git@192.168.1.20/skills.git"],
    ["私网（scp 写法）", "git@172.16.4.2:team/skills.git"],
    ["链路本地 IPv6（scp 写法）", "git@[fe80::1]:skills.git"],
    ["回环（默认关）", "https://127.0.0.1:8443/skills.git"],
    ["localhost（默认关）", "ssh://localhost/skills.git"],
  ])("**%s → NETWORK_TARGET_DENIED，git 一次都不起**", async (_name, repository) => {
    const kit = bench();
    const error = await refused(() => kit.go(repository));
    expect(error.code).toBe("NETWORK_TARGET_DENIED");
    expect(error.safeMessage).toContain("must be on a public host");
    expect(kit.argvs).toEqual([]);
  });

  it("**名字当下解析到内网 → 拒**；所有地址都核，混一个内网的也拒", async () => {
    const kit = bench({ "git.internal.example": ["10.9.8.7"], "mixed.example": ["93.184.216.34", "169.254.169.254"] });
    expect((await refused(() => kit.go("https://git.internal.example/r.git"))).code).toBe("NETWORK_TARGET_DENIED");
    expect((await refused(() => kit.go("git@mixed.example:r.git"))).code).toBe("NETWORK_TARGET_DENIED");
    expect(kit.resolvedNames).toEqual(["git.internal.example", "mixed.example"]);
    expect(kit.argvs).toEqual([]);
  });

  it("**解析不了 → 拒**，消息说清楚，不回显任何连接输出", async () => {
    const kit = bench();
    const error = await refused(() => kit.go("https://nowhere.invalid/r.git"));
    expect(error.code).toBe("NETWORK_TARGET_DENIED");
    expect(error.safeMessage).toContain("could not be resolved");
    expect(kit.argvs).toEqual([]);
  });

  it("**回环跟 Host 的回环开关走**：打开了就放行", async () => {
    const kit = bench({}, true);
    await kit.go("https://127.0.0.1:8443/skills.git");
    expect(kit.argvs.length).toBeGreaterThan(0);
  });

  it("**公网主机照常取，argv 不变，而且关掉了重定向**", async () => {
    const kit = bench({ "github.com": ["140.82.112.3"] });
    await kit.go("https://github.com/acme/skills.git");
    await kit.go("git@github.com:acme/skills.git");
    const fetches = kit.argvs.filter((argv) => argv.includes("fetch"));
    expect(fetches).toHaveLength(2);
    expect(fetches[0]!.slice(fetches[0]!.indexOf("fetch"))).toEqual(
      ["fetch", "--depth", "1", "--no-tags", "--quiet", "--", "https://github.com/acme/skills.git", "main"],
    );
    for (const argv of kit.argvs) {
      expect(argv).toContain("http.followRedirects=false");
      expect(argv).toContain("protocol.allow=never");
    }
  });

  it("**本机路径不出网，不解析**", async () => {
    const kit = bench();
    await kit.go("/srv/skills/repo");
    await kit.go("file:///srv/skills/repo");
    expect(kit.resolvedNames).toEqual([]);
    expect(kit.argvs.length).toBeGreaterThan(0);
  });

  /** 临时把 `process.platform` 换成另一个值，跑完还回去。 */
  async function onPlatform<T>(platform: string | undefined, go: () => Promise<T>): Promise<T> {
    const before = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { ...before, value: platform });
    try {
      return await go();
    } finally {
      Object.defineProperty(process, "platform", before);
    }
  }

  it.each(["a:repo.git", "git@a:repo.git"])("**单字符主机 `%s` 也过闸**：解析进内网就拒，git 一次都不起", async (repository) => {
    const kit = bench({ a: ["10.1.2.3"] });
    const error = await onPlatform("darwin", () => refused(() => kit.go(repository)));
    expect(error.code).toBe("NETWORK_TARGET_DENIED");
    expect(kit.resolvedNames).toEqual(["a"]);
    expect(kit.argvs).toEqual([]);
  });

  it("**Windows 上 `C:/…` / `C:\\…` 是盘符**：本机路径，不解析", async () => {
    const kit = bench();
    await onPlatform("win32", async () => {
      await kit.go("C:/skills/repo");
      await kit.go("C:\\skills\\repo");
    });
    expect(kit.resolvedNames).toEqual([]);
    expect(kit.argvs.length).toBeGreaterThan(0);
  });

  it("**平台未知时单字符 `a:repo.git` 说不清，直接拒**", async () => {
    const kit = bench({ a: ["93.184.216.34"] });
    const error = await onPlatform(undefined, () => refused(() => kit.go("a:repo.git")));
    expect(error.code).toBe("NETWORK_TARGET_DENIED");
    expect(error.safeMessage).toContain("ambiguous");
    expect(kit.argvs).toEqual([]);
  });
});
