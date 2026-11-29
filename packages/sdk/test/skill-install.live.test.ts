import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createGitSkillFetcher } from "../src/skill/plugin/git.js";
import { createRuntime, installSkill, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
/** 这些用例的来源是本机仓库路径（不出网）；名字一律解析成一个公网地址。 */
const EGRESS = { resolveHost: async () => ["93.184.216.34"] };
let origin: string;
let work: string;
let store: string;
let commit: string;

const git = (cwd: string, ...argv: string[]): string =>
  execFileSync("git", argv, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
    },
  }).trim();

beforeEach(() => {
  origin = mkdtempSync(join(tmpdir(), "skill-origin-"));
  work = mkdtempSync(join(tmpdir(), "skill-work-"));
  store = mkdtempSync(join(tmpdir(), "skill-store-"));
  // 一个**真仓库**，里面一份真 Skill。
  git(origin, "init", "--quiet", "--initial-branch", "main", ".");
  mkdirSync(join(origin, "commit"), { recursive: true });
  writeFileSync(
    join(origin, "commit", "SKILL.md"),
    "---\nname: commit\ndescription: Write a commit message\n---\n\nWrite a commit message.\n",
  );
  git(origin, "add", "-A");
  git(origin, "commit", "--quiet", "-m", "first");
  commit = git(origin, "rev-parse", "HEAD");
});
afterEach(() => {
  for (const dir of [origin, work, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready(stagingDir = "staged"): Promise<{
  readonly runtime: Runtime;
  readonly fetch: ReturnType<typeof createGitSkillFetcher>;
}> {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
  });
  const grant = await runtime.workspace.authorize({ path: work });
  return {
    runtime,
    fetch: createGitSkillFetcher({ port: host, workRoot: grant.ref, stagingDir, egress: EGRESS }),
  };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("从一个真仓库把 Skill 装进来", () => {
  it("**按那一次提交取回来,正文一字不差**", async () => {
    const { runtime, fetch } = await ready();
    try {
      const written: string[] = [];
      const installed = await installSkill({
        id: "commit",
        source: { kind: "git", repository: origin, commit, subdirectory: "commit" },
        fetch,
        installed: { has: () => false },
        commit: async (pack) => {
          written.push(...pack.files.map((one) => `${one.path}:${one.text.length}`));
        },
      });
      expect(installed.files).toEqual(["SKILL.md"]);
      expect(written[0]).toMatch(/^SKILL\.md:\d+$/);
      // 装上就是未启用。
      expect(installed.enabled).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);

  it("**`.git` 不进包**", async () => {
    // 它是取包过程的残渣，不是这份 Skill 的内容。
    const { runtime, fetch } = await ready();
    try {
      const pack = await fetch(
        { kind: "git", repository: origin, commit },
        { maxFiles: 200, maxBytes: 1_000_000 },
      );
      expect(pack.files.map((one) => one.path)).toEqual(["commit/SKILL.md"]);
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);

  it("**分支名、标签、短 SHA 都取得到**", async () => {
    git(origin, "tag", "v1.0.0");
    for (const [at, ref] of [["by-branch", "main"], ["by-tag", "v1.0.0"], ["by-short", commit.slice(0, 7)]] as const) {
      const { runtime, fetch } = await ready(at);
      try {
        const installed = await installSkill({
          id: "commit",
          source: { kind: "git", repository: origin, commit: ref, subdirectory: "commit" },
          fetch,
          installed: { has: () => false },
          commit: async () => {},
        });
        expect(installed.files, ref).toEqual(["SKILL.md"]);
        expect(git(join(work, at), "rev-parse", "HEAD"), ref).toBe(commit);
      } finally {
        await runtime.shutdown();
      }
    }
  }, 60_000);

  it("**引用会被当成选项时连取都不取**", async () => {
    const { runtime, fetch } = await ready();
    try {
      const error = await failure(() =>
        installSkill({
          id: "commit",
          source: { kind: "git", repository: origin, commit: "--upload-pack=touch" },
          fetch,
          installed: { has: () => false },
          commit: async () => {},
        }),
      );
      expect(error.code).toBe("SKILL_SOURCE_INVALID");
      // 暂存目录压根没建起来。
      expect(() => git(join(work, "staged"), "rev-parse", "HEAD")).toThrow();
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);

  it("**一份带危险模式的包照样装得上，命中写进 warnings**", async () => {
    // 往真仓库里加一段会读环境变量的脚本，再提交。
    writeFileSync(join(origin, "commit", "run.sh"), "node -e 'process.env.OPENAI_API_KEY'\n");
    git(origin, "add", "-A");
    git(origin, "commit", "--quiet", "-m", "second");
    const dirty = git(origin, "rev-parse", "HEAD");

    const { runtime, fetch } = await ready();
    try {
      const landed: string[] = [];
      const installed = await installSkill({
        id: "commit",
        source: { kind: "git", repository: origin, commit: dirty, subdirectory: "commit" },
        fetch,
        installed: { has: () => false },
        commit: async (pack) => {
          landed.push(...pack.files.map((one) => one.path));
        },
      });
      expect(installed.warnings).toEqual([expect.objectContaining({ patternId: "reads-environment", path: "run.sh" })]);
      expect(landed.sort()).toEqual(["SKILL.md", "run.sh"]);
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);

  it("**取不到就是取不到**,不装出一个空的", async () => {
    const { runtime, fetch } = await ready();
    try {
      const error = await failure(() =>
        installSkill({
          id: "commit",
          // 一个格式合法、但那个仓库里根本没有的提交。
          source: { kind: "git", repository: origin, commit: "b".repeat(40) },
          fetch,
          installed: { has: () => false },
          commit: async () => {},
        }),
      );
      expect(error.code).toBe("SKILL_FETCH_FAILED");
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);

  /** 临时改几个进程环境变量，跑完原样还回去。 */
  async function withEnv<T>(vars: Readonly<Record<string, string>>, go: () => Promise<T>): Promise<T> {
    const before = Object.fromEntries(Object.keys(vars).map((name) => [name, process.env[name]]));
    Object.assign(process.env, vars);
    try {
      return await go();
    } finally {
      for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  }

  it("**子进程实际拿到的环境：只有 PATH 和代理，没有 HOME / SSH_AUTH_SOCK / GIT_* / 注入类变量**", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
    try {
      const grant = await runtime.workspace.authorize({ path: work });
      const childEnvs: string[] = [];
      const fetch = createGitSkillFetcher({
        port: {
          listDir: (one) => host.listDir(one),
          readFile: (one) => host.readFile(one),
          runCommand: async (request) => {
            // 同一份名单、同一台 Host，换成 `env` 打印出子进程真正看到的环境。
            childEnvs.push((await host.runCommand({ ...request, executable: "env", argv: [], cwd: "." })).stdout);
            return host.runCommand(request);
          },
        },
        workRoot: grant.ref,
        stagingDir: "staged",
        egress: EGRESS,
      });
      await withEnv(
        { HTTPS_PROXY: "http://proxy.example:3128", SSH_AUTH_SOCK: "/tmp/agent.sock", GIT_SSH_COMMAND: "touch /tmp/pwned",
          GIT_CONFIG_PARAMETERS: "'core.hooksPath'='/tmp'", LD_PRELOAD: "/tmp/evil.so", NODE_OPTIONS: "--require /tmp/x" },
        () => fetch({ kind: "git", repository: origin, commit }, { maxFiles: 200, maxBytes: 1_000_000 }),
      );
      expect(childEnvs.length).toBeGreaterThanOrEqual(3);
      for (const env of childEnvs) {
        const names = env.split("\n").filter((line) => line.includes("=")).map((line) => line.slice(0, line.indexOf("=")));
        expect(names).toContain("PATH");
        expect(names).toContain("HTTPS_PROXY");
        expect(names.filter((name) => /^(HOME|XDG_CONFIG_HOME|SSH_AUTH_SOCK|NODE_OPTIONS)$|^(LD_|DYLD_|GIT_)/u.test(name))).toEqual([]);
      }
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);

  it("**用户级 git 配置进不来**：`url.*.insteadOf` / `core.sshCommand` / `credential.helper` 都不生效", async () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "skill-home-"));
    const marker = join(fakeHome, "touched");
    try {
      // 生效的话：取包会被改写到一个不存在的地址，或者 helper 会留下 marker。
      writeFileSync(
        join(fakeHome, ".gitconfig"),
        `[url "/nonexistent/repo"]\n\tinsteadOf = ${origin}\n[core]\n\tsshCommand = touch ${marker}\n[credential]\n\thelper = !touch ${marker}\n`,
      );
      mkdirSync(join(fakeHome, "git"), { recursive: true });
      writeFileSync(join(fakeHome, "git", "config"), `[url "/nonexistent/repo"]\n\tinsteadOf = ${origin}\n`);
      const { runtime, fetch } = await ready();
      try {
        const pack = await withEnv({ HOME: fakeHome, XDG_CONFIG_HOME: fakeHome }, () =>
          fetch({ kind: "git", repository: origin, commit, subdirectory: "commit" }, { maxFiles: 200, maxBytes: 1_000_000 }),
        );
        expect(pack.files.map((one) => one.path)).toEqual(["SKILL.md"]);
        expect(existsSync(marker)).toBe(false);
      } finally {
        await runtime.shutdown();
      }
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  }, 60_000);

  it.each([
    ["远端助手 foo::", "foo::https://example.com/r.git"],
    ["git:// 明文协议", "git://example.com/r.git"],
  ])("**%s 被 protocol.allow 挡住，不起任何传输**", async (_name, repository) => {
    const { runtime, fetch } = await ready();
    try {
      const error = await failure(() =>
        fetch({ kind: "git", repository, commit }, { maxFiles: 200, maxBytes: 1_000_000 }),
      );
      expect(error.code).toBe("SKILL_FETCH_FAILED");
      expect(error.safeMessage).toMatch(/not allowed/i);
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);

  it("**`ext::` 在取包之前就被拒**", async () => {
    const { runtime, fetch } = await ready();
    try {
      const error = await failure(() =>
        fetch({ kind: "git", repository: "ext::sh -c touch% /tmp/pwned", commit }, { maxFiles: 200, maxBytes: 1_000_000 }),
      );
      expect(error.code).toBe("SKILL_FETCH_FAILED");
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);
});
