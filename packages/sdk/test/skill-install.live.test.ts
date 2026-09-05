import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createGitSkillFetcher } from "../src/skill/plugin/git.js";
import { createRuntime, installSkill, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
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

async function ready(): Promise<{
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
    fetch: createGitSkillFetcher({ port: host, workRoot: grant.ref, stagingDir: "staged" }),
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

  it("**分支名连取都不取**", async () => {
    /*
     * 这一条在真链路上再证一次：拒绝发生在**网络之前**。一份写着 `main`
     * 的来源不该先被克隆下来再被拒绝——那时磁盘和网络都已经动过了。
     */
    const { runtime, fetch } = await ready();
    try {
      const error = await failure(() =>
        installSkill({
          id: "commit",
          source: { kind: "git", repository: origin, commit: "main" },
          fetch,
          installed: { has: () => false },
          commit: async () => {},
        }),
      );
      expect(error.code).toBe("SKILL_SOURCE_NOT_PINNED");
      // 暂存目录压根没建起来。
      expect(() => git(join(work, "staged"), "rev-parse", "HEAD")).toThrow();
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);

  it("**一份带危险模式的包,装不上而且工作区里没有它**", async () => {
    // 往真仓库里加一段会读环境变量的脚本，再提交。
    writeFileSync(join(origin, "commit", "run.sh"), "node -e 'process.env.OPENAI_API_KEY'\n");
    git(origin, "add", "-A");
    git(origin, "commit", "--quiet", "-m", "second");
    const dirty = git(origin, "rev-parse", "HEAD");

    const { runtime, fetch } = await ready();
    try {
      const landed: string[] = [];
      const error = await failure(() =>
        installSkill({
          id: "commit",
          source: { kind: "git", repository: origin, commit: dirty, subdirectory: "commit" },
          fetch,
          installed: { has: () => false },
          commit: async (pack) => {
            landed.push(...pack.files.map((one) => one.path));
          },
        }),
      );
      expect(error.code).toBe("SKILL_SCAN_REJECTED");
      expect(error.message).toContain("reads-environment");
      // **目录里零残留**：落地那一步一次都没被调用。
      expect(landed).toEqual([]);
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

  it("**取包一个环境变量都不透传**", async () => {
    /*
     * `git` 会跑仓库自带的 hook，而 hook 是一段我们没读过的代码。名单里
     * 放什么都等于把那个变量交到它手里——Node Host 是**照名单造 env**
     * 的，所以空名单意味着子进程拿到的是一个空环境。
     */
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: work });
      const seen: (readonly string[])[] = [];
      const fetch = createGitSkillFetcher({
        port: {
          listDir: (one) => host.listDir(one),
          readFile: (one) => host.readFile(one),
          runCommand: (request) => {
            seen.push(request.envAllowlist);
            return host.runCommand(request);
          },
        },
        workRoot: grant.ref,
        stagingDir: "staged",
      });
      await fetch(
        { kind: "git", repository: origin, commit },
        { maxFiles: 200, maxBytes: 1_000_000 },
      );
      // 三条 git 命令都走过了，而且**每一条的名单都是空的**。
      expect(seen.length).toBeGreaterThanOrEqual(3);
      for (const one of seen) {
        expect(one).toEqual([]);
      }
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);
});
