import { describe, expect, it } from "vitest";
import { pathSegments, type PolicyRule, type PolicySubject, type Posture } from "../src/index.js";
import { dryRun } from "../src/experimental.js";

const ASKING: Posture = { sandbox: "workspace-write", network: true };

const path = (raw: string): PolicySubject => ({ what: "path", segments: pathSegments(raw) });
const command = (executable: string, ...argv: string[]): PolicySubject => ({
  what: "command",
  executable,
  argv,
});

/** 种类用 `external_send`：没有规则认它时落到默认的「问一声」，和规则放行分得开。 */
function outcomeOf(rules: readonly PolicyRule[], subject: PolicySubject) {
  return dryRun(rules, { kind: "external_send", subject }, ASKING).outcome;
}

/**
 * 这一整册测的是**规则按类型比，不按字符串前缀比**。
 *
 * 每一条底下都是一个字符串前缀会放过去、结构化匹配挡得住的形状。
 */
describe("结构化目标匹配", () => {
  it("路径按段比：允许 `src` 不等于顺带允许 `src-secrets`", () => {
    const rules: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "path", under: ["src"] } },
    ];
    expect(outcomeOf(rules, path("src/a.ts"))).toBe("allow");
    expect(outcomeOf(rules, path("src/deep/b.ts"))).toBe("allow");
    // 字符串前缀会把下面这两个也放进来。
    expect(outcomeOf(rules, path("src-secrets/notes.txt"))).toBe("ask");
    expect(outcomeOf(rules, path("srcfoo"))).toBe("ask");
  });

  it("同一条路径的几种写法归成同一串段", () => {
    const rules: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "path", under: ["src"] } },
    ];
    // `./src/a.ts` 和 `src//a.ts` 指的是同一处；分不清就等于留了两种写法的缝。
    expect(outcomeOf(rules, path("./src/a.ts"))).toBe("allow");
    expect(outcomeOf(rules, path("src//a.ts"))).toBe("allow");
    expect(pathSegments("./src//a.ts")).toEqual(["src", "a.ts"]);
  });

  it("命令按可执行文件的基名比：写全路径绕不过去", () => {
    const rules: PolicyRule[] = [
      { source: "user", effect: "deny", match: { what: "command", executable: "curl" } },
      { source: "user", effect: "allow", match: { what: "command" } },
    ];
    expect(outcomeOf(rules, command("curl", "https://example.com"))).toBe("deny");
    // 字符串前缀 `command:curl` 拦不住写成全路径的同一个程序。
    expect(outcomeOf(rules, command("/usr/bin/curl", "https://example.com"))).toBe("deny");
    expect(outcomeOf(rules, command("echo", "hi"))).toBe("allow");
    // 名字里带 curl 的另一个程序不是它。
    expect(outcomeOf(rules, command("curlx"))).toBe("allow");
  });

  it("命令的 argv 逐个比，不是把命令行拼成一串再比", () => {
    const rules: PolicyRule[] = [
      {
        source: "user",
        effect: "deny",
        match: { what: "command", executable: "git", argvPrefix: ["push"] },
      },
      { source: "user", effect: "allow", match: { what: "command" } },
    ];
    expect(outcomeOf(rules, command("git", "push", "origin", "main"))).toBe("deny");
    expect(outcomeOf(rules, command("git", "status"))).toBe("allow");
    // 参数里出现 `push` 这个字，但第一位不是它。
    expect(outcomeOf(rules, command("git", "log", "--grep", "push"))).toBe("allow");
  });

  it("出网只认完全相等的 origin", () => {
    const rules: PolicyRule[] = [
      {
        source: "user",
        effect: "allow",
        kinds: ["exec", "external_send"],
        match: { what: "network", origin: "https://example.com" },
      },
    ];
    const ask = (origin: string) =>
      dryRun(rules, { kind: "external_send", subject: { what: "network", origin } }, ASKING)
        .outcome;
    expect(ask("https://example.com")).toBe("allow");
    // 前缀比会把这两个都放进来——一个是钓鱼域名，一个是明文。
    expect(ask("https://example.com.evil.com")).toBe("ask");
    expect(ask("http://example.com")).toBe("ask");
    expect(ask("https://example.com:8443")).toBe("ask");
  });

  it("类别对不上就是不认：挑路径的规则匹配不上一条命令", () => {
    const rules: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "path", under: ["src"] } },
    ];
    expect(outcomeOf(rules, command("src", "--go"))).toBe("ask");
  });
});

describe("硬拒绝是一份不可减的分类表", () => {
  const allowEverything: PolicyRule[] = [
    { source: "user", effect: "allow", match: { what: "command" } },
    { source: "user", effect: "allow", match: { what: "path", under: [] } },
  ];
  const dangerous: Posture = { sandbox: "danger-full-access", network: true };
  const deniedIn = (subject: PolicySubject) =>
    dryRun(allowEverything, { kind: "external_send", subject }, dangerous);

  it("整盘删在危险全开下也拒，写全路径、后置标志、归一化根路径或带扩展名都一样", () => {
    expect(deniedIn(command("rm", "-rf", "/")).reason).toBe("hard-deny");
    // 字符串前缀表拦不住这些同义写法。
    expect(deniedIn(command("/bin/rm", "-rf", "/")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm", "-fr", "/")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm", "/", "-rf")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm", "-r", "/", "--force")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm", "-rf", "/.")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm", "-rf", "/tmp/..")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm", "-rf", "//*")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm", "-rf", "/./*")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm.exe", "-rf", "/")).reason).toBe("hard-deny");
    expect(deniedIn(command("C:\\tools\\RM.EXE", "-r", "-f", "/*")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm.cmd", "/", "-rf")).reason).toBe("hard-deny");
    expect(deniedIn(command("rm.bat", "-rf", "/.")).reason).toBe("hard-deny");
  });

  it("禁的是打向根的那一发，不是 `rm` 本身", () => {
    // 全禁 `rm` 的话，工作区里删一个临时文件都得绕路——那会逼人去关闸。
    expect(deniedIn(command("rm", "-rf", "build")).outcome).toBe("allow");
    expect(deniedIn(command("rm", "-rf", "/tmp/build")).outcome).toBe("allow");
    expect(deniedIn(command("rm", "-rf", "dist/*")).outcome).toBe("allow");
    expect(deniedIn(command("rm", "--", "/", "-rf")).outcome).toBe("allow");
  });

  it("敏感路径按段拒，`~/.ssh` 之外同名开头的目录不受连累", () => {
    expect(deniedIn(path("/etc/shadow")).reason).toBe("hard-deny");
    expect(deniedIn(path("home/me/.ssh/id_rsa")).reason).toBe("hard-deny");
    // `.sshconfig` 不是 `.ssh` 目录。
    expect(deniedIn(path("home/me/.sshconfig")).outcome).toBe("allow");
  });
});

describe("按工具输入通配", () => {
  const tool = (name: string, input: string): PolicySubject => ({ what: "tool", name, input });
  const rules: PolicyRule[] = [
    {
      source: "user",
      effect: "allow",
      match: { what: "tool", name: "write", inputGlob: '*"path":"docs/*' },
    },
  ];
  const outcome = (subject: PolicySubject) =>
    dryRun(rules, { kind: "external_send", subject }, ASKING).outcome;

  it("规则按**这次调用的输入**匹配，不是只按工具名", () => {
    expect(outcome(tool("write", '{"path":"docs/a.md"}'))).toBe("allow");
    // 同一个工具，输入不在名单里就还是要问（落到默认那一档）。
    expect(outcome(tool("write", '{"path":"src/a.ts"}'))).toBe("ask");
    // 另一个工具，输入长得像也不算。
    expect(outcome(tool("run", '{"path":"docs/a.md"}'))).toBe("ask");
  });

  it("模式要配**整个**输入，不是在里面找一段", () => {
    const anchored: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "tool", inputGlob: 'docs/*' } },
    ];
    const at = (input: string) =>
      dryRun(anchored, { kind: "external_send", subject: tool("t", input) }, ASKING).outcome;
    expect(at("docs/a.md")).toBe("allow");
    // 不锚两头的话，只要输入里**出现过** `docs/` 就放行了。
    expect(at("src/docs/a.md")).toBe("ask");
    expect(at('{"path":"docs/a.md"}')).toBe("ask");
  });

  it("通配只认 `*`，正则元字符按字面算", () => {
    const literal: PolicyRule[] = [
      { source: "user", effect: "allow", match: { what: "tool", inputGlob: "a.c" } },
    ];
    expect(dryRun(literal, { kind: "external_send", subject: tool("t", "a.c") }, ASKING).outcome).toBe(
      "allow",
    );
    // 当成正则的话 `.` 会配上任意字符，`abc` 就被放进来了。
    expect(dryRun(literal, { kind: "external_send", subject: tool("t", "abc") }, ASKING).outcome).toBe(
      "ask",
    );
  });
});
