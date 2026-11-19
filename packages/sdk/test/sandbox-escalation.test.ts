import { describe, expect, it } from "vitest";
import { createRuntime, freezeRules, type PolicyRule, type Posture } from "../src/index.js";
import { dryRun } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ASKING: Posture = { sandbox: "workspace-write", approval: "on-request", network: true };

const RM = { what: "command" as const, executable: "pytest" };
const subject = { what: "command" as const, executable: "pytest", argv: ["-q"] };

function outcome(rules: readonly PolicyRule[], escalation: boolean, posture = ASKING) {
  return dryRun(
    freezeRules(rules),
    { kind: "mutate-external", subject, ...(escalation ? { escalation: true } : {}) },
    posture,
  );
}

/**
 * 人上次批的是「**在沙箱里**跑这个」，不是「在沙箱外跑」。
 * 拿那次批准放行这一次，等于替人做了他没做过的决定。
 */
describe("逃出沙箱要再问一次", () => {
  it("站着的批准盖不过它", () => {
    const remembered: PolicyRule[] = [{ source: "user", effect: "approved", match: RM }];
    // 沙箱里：上次批过，这次不问。
    expect(outcome(remembered, false).reason).toBe("standing-approval");
    // 沙箱外：**再问一次。**
    expect(outcome(remembered, true).outcome).toBe("ask");
    expect(outcome(remembered, true).reason).toBe("sandbox-escalation");
  });

  it("一条明确的允许也盖不过它", () => {
    const allowed: PolicyRule[] = [{ source: "user", effect: "allow", match: RM }];
    expect(outcome(allowed, false).outcome).toBe("allow");
    expect(outcome(allowed, true).outcome).toBe("ask");
  });

  it("但拒绝照样拒——问不出一条出路", () => {
    for (const effect of ["hard-deny", "deny"] as const) {
      const denied: PolicyRule[] = [
        { source: "org", effect, match: RM },
        { source: "user", effect: "approved", match: RM },
      ];
      expect(outcome(denied, true).outcome).toBe("deny");
    }
  });

  it("「几乎不问」档下逃出沙箱直接拒，不是静默放行", () => {
    const never: Posture = { sandbox: "danger-full-access", approval: "never", network: true };
    const remembered: PolicyRule[] = [{ source: "user", effect: "approved", match: RM }];
    // 关掉询问只能把询问变成拒绝，变不出允许。
    expect(outcome(remembered, true, never).outcome).toBe("deny");
    expect(outcome(remembered, true, never).reason).toBe("posture-never-denies");
  });
});

describe("逃出沙箱在工作区那条真链上", () => {
  async function ready() {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      // 这个命令上次批过了，以后不再问。
      rules: [{ source: "user", effect: "approved", match: RM }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    return { runtime, rootRef: grant.ref };
  }

  it("沙箱内不问，沙箱外要问——而且是**两笔**不同的动作", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const inside = mutator.prepareCommand({ executable: "pytest", argv: ["-q"] });
    const outside = mutator.prepareCommand({ executable: "pytest", argv: ["-q"], escalate: true });

    // 指纹不同：不是「同一笔换了个开关」，所以沙箱内那次的批准落不到它头上。
    expect(outside.fingerprint).not.toBe(inside.fingerprint);

    const now = await runtime.readClock();
    const insideEffect = await runtime.effects.prepare(
      {
        kind: "mutate-external",
        subject,
        summary: "pytest -q",
        inputFingerprint: inside.fingerprint,
      },
      now,
    );
    expect(insideEffect.decision.reason).toBe("standing-approval");

    const outsideEffect = await runtime.effects.prepare(
      {
        kind: "mutate-external",
        subject,
        escalation: true,
        summary: "pytest -q (outside the sandbox)",
        inputFingerprint: outside.fingerprint,
      },
      now,
    );
    expect(outsideEffect.decision.reason).toBe("sandbox-escalation");
    expect(outsideEffect.state).toBe("awaiting-approval");
    expect(outsideEffect.pending?.why).toContain("outside the sandbox");
  });
});
