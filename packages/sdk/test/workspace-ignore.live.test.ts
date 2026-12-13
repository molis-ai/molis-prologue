import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { testNodeHost } from "./support/node-host.js";
import {
  createIgnoreRules,
  createRuntime,
  DEFAULT_MODULE_CONFIG,
  type PrologueError,
} from "../src/index.js";

function project(): string {
  const at = mkdtempSync(join(tmpdir(), "ignore-"));
  writeFileSync(join(at, "a.ts"), "export const a = 1;\n");
  writeFileSync(join(at, ".env"), "SECRET_TOKEN=must-not-be-seen\n");
  mkdirSync(join(at, "node_modules"));
  writeFileSync(join(at, "node_modules", "dep.js"), "module.exports = 2;\n");
  mkdirSync(join(at, "notes"));
  writeFileSync(join(at, "notes", "plan.md"), "the plan\n");
  // `coverage` 在默认忽略名单里，但**不在 Host 的遍历自保名单里**
  // ——所以它能验出「检索这一侧真的过滤了」。
  mkdirSync(join(at, "coverage"));
  writeFileSync(join(at, "coverage", "report.js"), "module.exports = 3;\n");
  return at;
}

async function reader(ignored?: readonly string[]) {
  const at = project();
  const runtime = await createRuntime({
    app: { appId: "prologue.harness", appVersion: "0.1.0" },
    host: testNodeHost(),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const grant = await runtime.workspace.authorize({ path: at });
  const rules = createIgnoreRules(ignored === undefined ? {} : { ignored });
  return { runtime, read: runtime.workspace.reader(grant.ref, rules) };
}

/**
 * **忽略是策略，不是 Host 的事。**
 *
 * Host 硬编码几个目录名的话，App 配的忽略规则永远轮不上，而模型看到
 * 的清单是哪来的也说不清。Host 管的是「不许越出授权根」。
 */
describe("忽略规则真正参与", () => {
  it("不给规则时，Host 不替域层决定——`node_modules` 看得见", async () => {
    const { read } = await reader();
    const listed = await read.list({ path: "." });
    expect(listed.entries.map((one) => one.path)).toContain("node_modules");
  });

  it("给了默认名单，同一次列举里它就没了", async () => {
    const { read } = await reader(DEFAULT_MODULE_CONFIG.context.ignored);
    const listed = await read.list({ path: "." });
    expect(listed.entries.map((one) => one.path)).not.toContain("node_modules");
    // 没被忽略的照常在。
    expect(listed.entries.map((one) => one.path)).toContain("a.ts");
  });

  it("硬敏感的**空规则也看不见**——那一份配不掉", async () => {
    const { read } = await reader();
    const listed = await read.list({ path: "." });
    // 一份写错的配置不该让 `.env` 进模型上下文。
    expect(listed.entries.map((one) => one.path)).not.toContain(".env");
  });

  it("点名也读不到，而且说得出为什么", async () => {
    const { read } = await reader();
    let failure: PrologueError | undefined;
    await read.read({ path: ".env" }).catch((caught) => {
      failure = caught as PrologueError;
    });
    /*
     * 过滤列表还不够：模型可以直接说出一个路径。静默返回空会让它
     * 以为文件是空的。
     */
    expect(failure?.code).toBe("WORKSPACE_PATH_HIDDEN");
    expect(failure?.safeMessage.length).toBeGreaterThan(10);
  });

  it("真私钥、真 `.env`、`.ssh` 读不到；模板、公钥、credentials 源码照常能读能改", async () => {
    const at = project();
    mkdirSync(join(at, ".ssh"));
    writeFileSync(join(at, ".ssh", "id_rsa"), "-----BEGIN OPENSSH PRIVATE KEY-----\n");
    mkdirSync(join(at, "keys"));
    writeFileSync(join(at, "keys", "id_ed25519"), "-----BEGIN OPENSSH PRIVATE KEY-----\n");
    writeFileSync(join(at, "keys", "id_ed25519.pub"), "ssh-ed25519 AAAA public\n");
    writeFileSync(join(at, ".env.production"), "SECRET_TOKEN=must-not-be-seen\n");
    writeFileSync(join(at, "keys", "id_ecdsa"), "-----BEGIN OPENSSH PRIVATE KEY-----\n");
    writeFileSync(join(at, ".netrc"), "machine example.com login me password must-not-be-seen\n");
    writeFileSync(join(at, ".git-credentials"), "https://me:must-not-be-seen@github.com\n");
    for (const name of [".env.example", ".env.sample", ".env.template"]) {
      writeFileSync(join(at, name), "API_KEY=\n");
    }
    mkdirSync(join(at, "src", "credentials"), { recursive: true });
    writeFileSync(join(at, "src", "credentials", "store.ts"), "export const store = 1;\n");
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: testNodeHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
    });
    try {
      const grant = await runtime.workspace.authorize({ path: at });
      const read = runtime.workspace.reader(grant.ref, runtime.workspace.ignoreFor(grant.ref));
      for (const path of [".env", ".env.production", ".ssh/id_rsa", "keys/id_ed25519", "keys/id_ecdsa", ".netrc", ".git-credentials"]) {
        await expect(read.read({ path }), path).rejects.toMatchObject({ code: "WORKSPACE_PATH_HIDDEN" });
      }
      for (const path of [".env.example", ".env.sample", ".env.template", "src/credentials/store.ts", "keys/id_ed25519.pub"]) {
        await expect(read.read({ path }), path).resolves.toMatchObject({ text: expect.any(String) });
      }
      const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
      for (const [path, nextText] of [[".env.example", "API_KEY=\nREGION=\n"], ["src/credentials/store.ts", "export const store = 2;\n"]] as const) {
        const plan = await mutator.preparePatch({ path, nextText });
        await mutator.applyPatch(plan, await runtime.readClock());
        expect(readFileSync(join(at, path), "utf8")).toBe(nextText);
      }
    } finally {
      await runtime.shutdown();
    }
  });

  it("被忽略的目录里的东西，检索也不回", async () => {
    /*
     * 用 `coverage` 而不是 `node_modules`：后者在 Host 的**遍历自保**
     * 名单里，根本走不到，于是验不出「检索这一侧真的过滤了」。
     */
    const raw = await reader();
    expect((await raw.read.search({ query: "module.exports" })).matches.map((one) => one.path)).toContain(
      "coverage/report.js",
    );

    const { read } = await reader(DEFAULT_MODULE_CONFIG.context.ignored);
    const found = await read.search({ query: "module.exports" });
    expect(found.matches.map((one) => one.path)).not.toContain("coverage/report.js");
  });

  it("没被忽略的照常读得到", async () => {
    const { read } = await reader(DEFAULT_MODULE_CONFIG.context.ignored);
    expect((await read.read({ path: "notes/plan.md" })).text).toContain("the plan");
  });

  it("W-01：被忽略的点名照读；硬敏感点名仍读不到（C-03）", async () => {
    const { read } = await reader(DEFAULT_MODULE_CONFIG.context.ignored);
    expect((await read.read({ path: "coverage/report.js" })).text).toBe("module.exports = 3;\n");
    expect((await read.read({ path: "node_modules/dep.js" })).text).toBe("module.exports = 2;\n");
    await expect(read.read({ path: ".env" })).rejects.toMatchObject({ code: "WORKSPACE_PATH_HIDDEN" });
  });

  it("W-01：`includeIgnored` 让列举、检索带上被忽略的，硬敏感照样不带", async () => {
    const { read } = await reader(DEFAULT_MODULE_CONFIG.context.ignored);
    const listed = (await read.list({ path: ".", includeIgnored: true })).entries.map((one) => one.path);
    expect(listed).toContain("coverage");
    expect(listed).toContain("node_modules");
    expect(listed).not.toContain(".env");
    const literal = await read.search({ query: "module.exports", includeIgnored: true });
    expect(literal.matches.map((one) => one.path)).toContain("coverage/report.js");
    const regex = await read.search({ query: "module\\.exports = \\d", regex: true, includeIgnored: true });
    expect(regex.matches.map((one) => one.path)).toContain("coverage/report.js");
    const secret = await read.search({ query: "SECRET_TOKEN", includeIgnored: true });
    expect(secret.matches).toEqual([]);
    // 不点就是默认集合。
    expect((await read.list({ path: "." })).entries.map((one) => one.path)).not.toContain("coverage");
  });
});

/**
 * **忽略规则从授权根上的文件来，不只是硬编码的目录名。**
 *
 * 只按配置里那份名单过滤的话，项目自己写的 `.gitignore` 等于没写：
 * 一个把生成目录叫 `gen/` 的仓库，模型照样会去翻它。
 */
describe("授权根上的忽略文件", () => {
  async function rooted(files: Record<string, string>) {
    const at = mkdtempSync(join(tmpdir(), "ignore-files-"));
    writeFileSync(join(at, "keep.ts"), "export const keep = 1;\n");
    mkdirSync(join(at, "gen"));
    writeFileSync(join(at, "gen", "out.ts"), "export const generated = 1;\n");
    mkdirSync(join(at, "vendor"));
    writeFileSync(join(at, "vendor", "lib.ts"), "export const vendored = 1;\n");
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(at, name), text);
    }
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: testNodeHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: at });
    return { runtime, grant, at };
  }

  const names = async (
    runtime: Awaited<ReturnType<typeof rooted>>["runtime"],
    grant: Awaited<ReturnType<typeof rooted>>["grant"],
    path = ".",
  ) => {
    const read = runtime.workspace.reader(grant.ref, runtime.workspace.ignoreFor(grant.ref));
    return (await read.list({ path })).entries.map((one) => one.path);
  };

  it("still applies a rule after 150000 prior lines in a multi-megabyte ignore file", async () => {
    const { runtime, grant } = await rooted({ ".gitignore": "# a project comment\n".repeat(150_000) + "gen/\n" });
    try {
      const listed = await names(runtime, grant);
      expect(listed).not.toContain("gen");
      expect(listed).toContain("keep.ts");
    } finally { await runtime.shutdown(); }
  });

  it("`.gitignore` 里写的目录真的不出现", async () => {
    const { runtime, grant } = await rooted({ ".gitignore": "gen/\n" });
    const listed = await names(runtime, grant);
    expect(listed).toContain("keep.ts");
    expect(listed).not.toContain("gen");
    // 没写进去的照常在。
    expect(listed).toContain("vendor");
  });

  it("`.ignore` 也算，而且**排在 `.gitignore` 之后**", async () => {
    // 后面的盖前面的：`.ignore` 的 `!` 能把 `.gitignore` 忽略掉的捞回来。
    const { runtime, grant } = await rooted({
      ".gitignore": "gen/\nvendor/\n",
      ".ignore": "!vendor/\n",
    });
    const listed = await names(runtime, grant);
    expect(listed).not.toContain("gen");
    expect(listed).toContain("vendor");
  });

  it("`!` 捞不回硬敏感", async () => {
    // 一份写错的忽略文件不该让 `.env` 进模型上下文。
    const { runtime, grant, at } = await rooted({ ".gitignore": "!.env\n" });
    writeFileSync(join(at, ".env"), "SECRET_TOKEN=must-not-be-seen\n");
    expect(await names(runtime, grant)).not.toContain(".env");
  });

  it("W-07：越根的那一行跳过，授权照常成立、其余行照常生效", async () => {
    // 根外本来就不在这份授权里（越根由 Host 硬拦）；一行写坏不该让整个项目打不开。
    const { runtime, grant } = await rooted({ ".gitignore": "../secrets\ngen/\n!../vendor\n" });
    expect(runtime.workspace.get(grant.ref)?.ignoreLines).toEqual(["gen/", ""]);
    const listed = await names(runtime, grant);
    expect(listed).not.toContain("gen");
    expect(listed).toContain("vendor");
  });

  it("没有忽略文件不算失败", async () => {
    // 绝大多数项目没有 `.ignore`。当成失败会让一次正常的运行起不来。
    const { runtime, grant } = await rooted({});
    expect(await names(runtime, grant)).toContain("keep.ts");
  });

  it("注释和空行不当规则", async () => {
    // 注释行**连越根检查都不该过**——一条被注掉的 `../secrets` 只是
    // 一行字，让它把授权顶掉，等于注释还在生效。
    const { runtime, grant } = await rooted({
      ".gitignore": "# see build/../secrets for why\n\n   \nvendor/\n",
    });
    const listed = await names(runtime, grant);
    expect(listed).toContain("gen");
    expect(listed).not.toContain("vendor");
  });

  it("授权那一刻冻住——之后改文件不影响这一份根", async () => {
    // 同一次会话里前后两轮看见不同的文件，就说不清模型能看见什么了。
    const { runtime, grant, at } = await rooted({ ".gitignore": "gen/\n" });
    writeFileSync(join(at, ".gitignore"), "vendor/\n");
    const listed = await names(runtime, grant);
    expect(listed).not.toContain("gen");
    expect(listed).toContain("vendor");
    // 重新授权才认新的那份。
    const again = await runtime.workspace.authorize({ path: at });
    const after = await names(runtime, again);
    expect(after).toContain("gen");
    expect(after).not.toContain("vendor");
  });
});
