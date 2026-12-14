import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import {
  freezeRules,
  pathSegments,
  resolveApprovalPolicy,
  type ApprovalPolicy,
  type EffectKind,
  type PolicyRule,
  type PolicySubject,
  type Posture,
} from "../src/index.js";
import { dryRun } from "../src/experimental.js";
import { approvalPolicyRules } from "../src/effect-policy/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const WRITABLE: Posture = { sandbox: "workspace-write", network: true };

const path = (raw: string): PolicySubject => ({ what: "path", segments: pathSegments(raw) });
const command = (executable: string, ...argv: string[]): PolicySubject => ({ what: "command", executable, argv });
const remote: PolicySubject = { what: "network", origin: "https://example.com" };

/** 审批配置展开出来的名单和 App 自己的规则一起过同一个求值器。 */
function under(policy: ApprovalPolicy, appRules: readonly PolicyRule[] = []) {
  const rules = freezeRules([...approvalPolicyRules(policy), ...appRules]);
  const stance = resolveApprovalPolicy(policy);
  return (kind: EffectKind, subject: PolicySubject) => dryRun(rules, { kind, subject }, WRITABLE, stance);
}

describe("没人提到时按种类和审批档定", () => {
  it("默认档（ask-external）：读和本机写同域放行，命令按档问，往外送和破坏问", () => {
    const at = under({});
    expect(at("read", path("src/a.ts"))).toMatchObject({ outcome: "allow", reason: "scope-default", via: "scope_default" });
    expect(at("local_write", path("src/a.ts"))).toMatchObject({ outcome: "allow", reason: "scope-default", via: "scope_default" });
    expect(at("exec", command("npm", "test"))).toMatchObject({ outcome: "ask", reason: "tier-default", via: "tier_default" });
    expect(at("external_send", remote)).toMatchObject({ outcome: "ask", reason: "external-default" });
    expect(at("destructive", remote)).toMatchObject({ outcome: "ask", reason: "external-default" });
  });

  it("ask-all：本机写也问，读照样不问", () => {
    const at = under({ tier: "ask-all" });
    expect(at("read", path("src/a.ts")).outcome).toBe("allow");
    expect(at("local_write", path("src/a.ts"))).toMatchObject({ outcome: "ask", reason: "tier-default" });
    expect(at("exec", command("npm", "test")).outcome).toBe("ask");
  });

  it("auto：命令也放行，往外送和破坏仍然问", () => {
    const at = under({ tier: "auto" });
    expect(at("exec", command("npm", "test"))).toMatchObject({ outcome: "allow", reason: "tier-default", via: "tier_default" });
    expect(at("external_send", remote).outcome).toBe("ask");
    expect(at("destructive", remote).outcome).toBe("ask");
  });

  it("认不得的档位夹回默认档，不把询问关掉", () => {
    expect(resolveApprovalPolicy({ tier: "yolo" as never })).toEqual({ tier: "ask-external", neverPrompt: false });
  });
});

describe("名单与 neverPrompt", () => {
  it("允许名单放行它点名的那一样，没点名的照默认走", () => {
    const at = under({ allow: [{ what: "command", executable: "echo" }] });
    expect(at("exec", command("echo", "hi"))).toMatchObject({ outcome: "allow", reason: "rule-allow" });
    expect(at("exec", command("ls")).outcome).toBe("ask");
    expect(at("external_send", remote).outcome).toBe("ask");
  });

  it("拒绝名单拒它点名的那一样，连只读都拦", () => {
    const at = under({ deny: [{ what: "path", under: ["secrets"] }] });
    expect(at("read", path("secrets/a.txt"))).toMatchObject({ outcome: "deny", reason: "rule-deny" });
    expect(at("read", path("src/a.ts")).outcome).toBe("allow");
  });

  it("neverPrompt 把每一句问变成拒绝，变不出允许", () => {
    const at = under({ neverPrompt: true });
    expect(at("exec", command("npm", "test")).outcome).toBe("deny");
    expect(at("external_send", remote).outcome).toBe("deny");
    expect(at("local_write", path("src/a.ts")).outcome).toBe("allow");
  });

  it("neverPrompt 可以配在可写沙箱上：两根轴互不牵制", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      approvalPolicy: { neverPrompt: true },
    });
    expect(runtime.approval).toEqual({ tier: "ask-external", neverPrompt: true });
    await runtime.shutdown();
  });

  it("地板压得过名单：组织和项目的拒绝、硬拒绝表都盖不过", () => {
    const at = under(
      { tier: "auto", allow: [{ what: "command" }, { what: "path", under: [] }] },
      [{ source: "org", effect: "deny", match: { what: "command", executable: "curl" } }],
    );
    expect(at("exec", command("curl", "https://x"))).toMatchObject({ outcome: "deny", reason: "floor-deny", source: "org" });
    expect(at("exec", command("rm", "-rf", "/"))).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    expect(at("read", path(".ssh/id_rsa"))).toMatchObject({ outcome: "deny", reason: "hard-deny" });
  });

  it("人记住的批准先于按档询问，地板询问它免不掉", () => {
    const standing: PolicyRule = { source: "user", effect: "allow", standing: true, match: { what: "command", executable: "npm" } };
    expect(under({}, [standing])("exec", command("npm", "test"))).toMatchObject({ outcome: "allow", reason: "standing-approval", via: "persistent_grant" });
    const floorAsk: PolicyRule = { source: "project", effect: "ask", match: { what: "command", executable: "npm" } };
    expect(under({}, [standing, floorAsk])("exec", command("npm", "test"))).toMatchObject({ outcome: "ask", reason: "rule-ask" });
  });
});

describe("审批配置接在 createRuntime 上", () => {
  it("走的是真的装配根：档位和名单在 Runtime 那条链上生效", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      approvalPolicy: { tier: "auto", deny: [{ what: "command", executable: "ls" }] },
    });
    const evaluate = (subject: PolicySubject) =>
      effectOwner(runtime).evaluate({ kind: "exec", subject, summary: "cmd", inputFingerprint: `fp-${JSON.stringify(subject)}` });
    expect(evaluate(command("echo")).outcome).toBe("allow");
    expect(evaluate(command("ls")).outcome).toBe("deny");
    expect(runtime.approval).toEqual({ tier: "auto", neverPrompt: false });
    await runtime.shutdown();
  });
});
