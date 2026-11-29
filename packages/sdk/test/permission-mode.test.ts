import { describe, expect, it } from "vitest";
import { createRuntime, expandPermissionMode, freezeRules, pathSegments, type PermissionMode, type PolicyRule, type PolicySubject, type Posture } from "../src/index.js";
import { dryRun } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ASKING: Posture = { sandbox: "workspace-write", approval: "on-request", network: true };

const path = (raw: string): PolicySubject => ({ what: "path", segments: pathSegments(raw) });
const command = (executable: string, ...argv: string[]): PolicySubject => ({
  what: "command",
  executable,
  argv,
});

/** 模式展开出来的规则，和 App 自己的规则一起过同一个求值器。 */
function under(mode: PermissionMode, appRules: readonly PolicyRule[] = []) {
  const rules = freezeRules([...expandPermissionMode(mode), ...appRules]);
  return (kind: "mutate-local" | "mutate-external", subject: PolicySubject) =>
    dryRun(rules, { kind, subject }, ASKING);
}

describe("权限模式", () => {
  it("默认都问：任何允许都盖不过它", () => {
    const at = under({ mode: "ask-always" }, [
      { source: "user", effect: "allow", match: { what: "path", under: ["src"] } },
    ]);
    // App 明说允许了，模式说都问——**问赢**。求值顺序里 ask 排在 allow 前面。
    expect(at("mutate-local", path("src/a.ts")).outcome).toBe("ask");
    expect(at("mutate-external", command("echo", "hi")).outcome).toBe("ask");
  });

  it("越界才问：根内改动不问，跑命令和出网要问", () => {
    const at = under({ mode: "ask-on-escalation" });
    expect(at("mutate-local", path("src/a.ts")).outcome).toBe("allow");
    // 跑命令、出网、对外投递是越界，仍然问。
    expect(at("mutate-external", command("echo", "hi")).outcome).toBe("ask");
    expect(
      at("mutate-external", { what: "network", origin: "https://example.com" }).outcome,
    ).toBe("ask");
  });

  it("自动允许必须是显式名单：没列进来的不放行", () => {
    const at = under({
      mode: "auto-allow",
      allow: [{ what: "command", executable: "echo" }],
    });
    expect(at("mutate-external", command("echo", "hi")).outcome).toBe("allow");
    // 「看起来也很安全」的另一个命令**没在名单里**，就还是拒。
    expect(at("mutate-external", command("ls")).outcome).toBe("deny");
    expect(at("mutate-local", path("src/a.ts")).outcome).toBe("deny");
  });

  it("空名单什么也不放行", () => {
    const at = under({ mode: "auto-allow", allow: [] });
    expect(at("mutate-external", command("echo", "hi")).outcome).toBe("deny");
  });

  it("模式压不过组织和项目下发的拒绝", () => {
    const floors: PolicyRule[] = [
      { source: "org", effect: "deny", match: { what: "command", executable: "curl" } },
      { source: "project", effect: "deny", match: { what: "path", under: ["secrets"] } },
    ];
    const auto = under(
      { mode: "auto-allow", allow: [{ what: "command" }, { what: "path", under: [] }] },
      floors,
    );
    expect(auto("mutate-external", command("curl", "https://x")).reason).toBe("floor-deny");
    expect(auto("mutate-local", path("secrets/key.txt")).reason).toBe("floor-deny");
    // 地板没管到的照样自动允许。
    expect(auto("mutate-external", command("echo")).outcome).toBe("allow");

    // 「越界才问」也一样压不过地板。
    const lenient = under({ mode: "ask-on-escalation" }, floors);
    expect(lenient("mutate-local", path("secrets/key.txt")).reason).toBe("floor-deny");
  });

  it("说得出**是谁的**规则定的", () => {
    const floors: PolicyRule[] = [
      {
        source: "org",
        effect: "deny",
        match: { what: "command", executable: "curl" },
        why: "Ask your administrator.",
      },
    ];
    const at = under({ mode: "auto-allow", allow: [{ what: "command" }] }, floors);
    // 「公司不让」和「你自己设过」是两件事：一个该去找管理员，一个自己就能改。
    expect(at("mutate-external", command("curl")).source).toBe("org");
    expect(at("mutate-external", command("echo")).source).toBe("runtime");
    // 硬编码的分类表不属于任何来源。
    expect(at("mutate-external", command("rm", "-rf", "/")).source).toBeUndefined();
  });

  it("模式的说明排在 App 那条前面，人看到的是这个模式为什么要问", () => {
    const at = under({ mode: "ask-always" }, [
      {
        source: "user",
        effect: "ask",
        match: { what: "command" },
        why: "Your own rule asks about commands.",
      },
    ]);
    const asked = at("mutate-external", command("echo"));
    expect(asked.outcome).toBe("ask");
    // 两条都是 ask，人看到的该是**当前模式**的理由——那才是它被问的原因。
    expect(asked.why).toBe("This runtime asks before every effect.");
    expect(asked.source).toBe("runtime");
  });

  it("模式也盖不过硬拒绝", () => {
    const at = under({ mode: "auto-allow", allow: [{ what: "command" }] });
    expect(at("mutate-external", command("rm", "-rf", "/")).reason).toBe("hard-deny");
  });

  it("不给模式就没有模式：只有 App 的规则说了算", () => {
    expect(expandPermissionMode({ mode: "auto-allow", allow: [] })).toEqual([]);
    const bare = freezeRules([{ source: "user", effect: "allow", match: { what: "command" } }]);
    expect(dryRun(bare, { kind: "mutate-external", subject: command("echo") }, ASKING).outcome).toBe(
      "allow",
    );
  });
});

describe("权限模式接在 createRuntime 上", () => {
  async function runtimeWith(permissionMode: PermissionMode) {
    return createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      permissionMode,
    });
  }

  it("走的是真的装配根：模式在 Runtime 上生效", async () => {
    const runtime = await runtimeWith({
      mode: "auto-allow",
      allow: [{ what: "command", executable: "echo" }],
    });
    // 走 Runtime 真的那条链，不是重新拼一份规则再算一遍。
    expect(
      runtime.effects.evaluate({
        kind: "mutate-external",
        subject: command("echo"),
        summary: "echo",
        inputFingerprint: "fp-echo",
      }).outcome,
    ).toBe("allow");
    expect(
      runtime.effects.evaluate({
        kind: "mutate-external",
        subject: command("ls"),
        summary: "ls",
        inputFingerprint: "fp-ls",
      }).outcome,
    ).toBe("deny");
  });

  it("Runtime 上模式也排在 App 规则前面：人看到的是模式的理由", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      permissionMode: { mode: "ask-always" },
      rules: [
        {
          source: "user",
          effect: "ask",
          match: { what: "command" },
          why: "Your own rule asks about commands.",
        },
      ],
    });
    const asked = runtime.effects.evaluate({
      kind: "mutate-external",
      subject: command("echo"),
      summary: "echo",
      inputFingerprint: "fp-order",
    });
    expect(asked.why).toBe("This runtime asks before every effect.");
    expect(asked.source).toBe("runtime");
  });

  it("默认都问那档在 Runtime 上也盖得住 App 规则", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      permissionMode: { mode: "ask-always" },
      rules: [{ source: "user", effect: "allow", match: { what: "command" } }],
    });
    expect(
      runtime.effects.evaluate({
        kind: "mutate-external",
        subject: command("echo"),
        summary: "echo",
        inputFingerprint: "fp-echo",
      }).outcome,
    ).toBe("ask");
  });
});
