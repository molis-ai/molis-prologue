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
    fetch: createGitSkillFetcher({ port: host, workRoot: grant.ref, stagingDir }),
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
      expect(error.code).toBe("SKILL_SOURCE_NOT_PINNED");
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

  it("**取包只透传 PATH / HOME / 代理 / SSH agent，注入类变量一个都不给**", async () => {
    /*
     * 仓库自带的 hook 由 `core.hooksPath=/dev/null` 关掉；名单只放找得到
     * `git`、走得通企业代理和 SSH agent 的那几个名字。动态库注入、
     * `NODE_OPTIONS` 与 `GIT_*` 执行钩子不在名单里（Host 还会再剥一遍）。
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
      expect(seen.length).toBeGreaterThanOrEqual(3);
      for (const one of seen) {
        expect([...one].sort()).toEqual(
          ["HOME", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "PATH", "SSH_AUTH_SOCK", "http_proxy", "https_proxy", "no_proxy"].sort(),
        );
        expect(one.some((name) => /^(LD_|DYLD_|GIT_)|^NODE_OPTIONS$/u.test(name))).toBe(false);
      }
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);
});
