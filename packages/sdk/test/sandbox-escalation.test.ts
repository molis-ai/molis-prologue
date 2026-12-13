import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { freezeRules, type PolicyRule, type Posture } from "../src/index.js";
import { dryRun } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ASKING: Posture = { sandbox: "workspace-write", network: true };

const RM = { what: "command" as const, executable: "pytest" };
const subject = { what: "command" as const, executable: "pytest", argv: ["-q"] };

const NEVER_PROMPT = { tier: "ask-external", neverPrompt: true } as const;

function outcome(rules: readonly PolicyRule[], escalation: boolean, posture = ASKING, approval?: Parameters<typeof dryRun>[3]) {
  return dryRun(
    freezeRules(rules),
    { kind: "exec", subject, ...(escalation ? { escalation: true } : {}) },
    posture,
    approval,
  );
}

/**
 * 沙箱里批过的是「**在沙箱里**跑这个」，不是「在沙箱外跑」——那是另一种能力。
 * 只有对逃出沙箱的那一笔批过（批准带 `escalation`）才免得掉这一问。
 */
describe("逃出沙箱：只认对逃出沙箱批过的", () => {
  it("沙箱里批过的批准盖不过它", () => {
    const remembered: PolicyRule[] = [{ source: "user", effect: "allow", standing: true, match: RM }];
    expect(outcome(remembered, false).reason).toBe("standing-approval");
    expect(outcome(remembered, true)).toMatchObject({ outcome: "ask", reason: "sandbox-escalation" });
  });

  it("对逃出沙箱批过的批准先于这一问生效，沙箱里那一笔也盖得住", () => {
    const remembered: PolicyRule[] = [{ source: "user", effect: "allow", standing: true, match: RM, escalation: true }];
    expect(outcome(remembered, true)).toMatchObject({ outcome: "allow", reason: "standing-approval" });
    expect(outcome(remembered, false)).toMatchObject({ outcome: "allow", reason: "standing-approval" });
  });

  it("没人批过时再问一次", () => {
    expect(outcome([], true)).toMatchObject({ outcome: "ask", reason: "sandbox-escalation" });
  });

  it("一条明确的允许也盖不过它", () => {
    const allowed: PolicyRule[] = [{ source: "user", effect: "allow", match: RM }];
    expect(outcome(allowed, false).outcome).toBe("allow");
    expect(outcome(allowed, true).outcome).toBe("ask");
  });

  it("但拒绝照样拒——问不出一条出路", () => {
    for (const floor of [true, undefined] as const) {
      const denied: PolicyRule[] = [
        { source: "org", effect: "deny", ...(floor === undefined ? {} : { floor }), match: RM },
        { source: "user", effect: "allow", standing: true, match: RM },
      ];
      expect(outcome(denied, true).outcome).toBe("deny");
    }
  });

  it("「几乎不问」档下没人批过的逃出沙箱直接拒，不是静默放行", () => {
    const never: Posture = { sandbox: "danger-full-access", network: true };
    const allowed: PolicyRule[] = [
      { source: "user", effect: "allow", match: RM },
      { source: "user", effect: "allow", standing: true, match: RM },
    ];
    // 关掉询问只能把询问变成拒绝，变不出允许；沙箱里批过的也不算。
    expect(outcome(allowed, true, never, NEVER_PROMPT).outcome).toBe("deny");
    expect(outcome(allowed, true, never, NEVER_PROMPT).reason).toBe("sandbox-escalation");
  });
});

describe("逃出沙箱在工作区那条真链上", () => {
  async function ready() {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      // App 允许在沙箱里跑这个命令；沙箱外没人批过。
      rules: [{ source: "user", effect: "allow", match: RM }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    return { runtime, rootRef: grant.ref };
  }

  it("沙箱内不问，沙箱外要问——而且是**两笔**不同的动作", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const inside = mutator.prepareCommand({ executable: "pytest", argv: ["-q"] });
    const outside = mutator.prepareCommand({ executable: "pytest", argv: ["-q"], escalate: true });

    // 指纹不同：不是「同一笔换了个开关」，所以沙箱内那次的授权落不到它头上。
    expect(outside.fingerprint).not.toBe(inside.fingerprint);

    const now = await runtime.readClock();
    const insideEffect = await effectOwner(runtime).prepare(
      {
        kind: "external_send",
        subject,
        summary: "pytest -q",
        inputFingerprint: inside.fingerprint,
      },
      now,
    );
    expect(insideEffect.decision.reason).toBe("rule-allow");

    const outsideEffect = await effectOwner(runtime).prepare(
      {
        kind: "external_send",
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

describe("记住的允许带着它批过的沙箱能力", () => {
  async function asking() {
    return openForInspection({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: RM }],
    });
  }

  async function approveAndRemember(runtime: Awaited<ReturnType<typeof asking>>, escalation: boolean, fingerprint: string) {
    const now = await runtime.readClock();
    const effect = await effectOwner(runtime).prepare(
      { kind: "external_send", subject, ...(escalation ? { escalation: true } : {}), summary: "pytest -q", inputFingerprint: fingerprint },
      now,
    );
    expect(effect.state).toBe("awaiting-approval");
    await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "session" } });
  }

  it("沙箱里记住的批准：下一次逃出沙箱照样问", async () => {
    const runtime = await asking();
    await approveAndRemember(runtime, false, "fp-in-1");
    expect(runtime.effects.remembered()[0]?.escalation).toBeUndefined();
    const now = await runtime.readClock();
    const inside = await effectOwner(runtime).prepare({ kind: "external_send", subject, summary: "pytest -q", inputFingerprint: "fp-in-2" }, now);
    expect(inside.decision.reason).toBe("standing-approval");
    const outside = await effectOwner(runtime).prepare(
      { kind: "external_send", subject, escalation: true, summary: "pytest -q (outside)", inputFingerprint: "fp-out-1" },
      now,
    );
    expect(outside.state).toBe("awaiting-approval");
    expect(outside.decision.reason).toBe("sandbox-escalation");
    await runtime.shutdown();
  });

  it("对逃出沙箱记住的批准：同样逃出沙箱的下一笔不再问", async () => {
    const runtime = await asking();
    await approveAndRemember(runtime, true, "fp-out-1");
    expect(runtime.effects.remembered()[0]?.escalation).toBe(true);
    const again = await effectOwner(runtime).prepare(
      { kind: "external_send", subject, escalation: true, summary: "pytest -q (outside)", inputFingerprint: "fp-out-2" },
      await runtime.readClock(),
    );
    expect(again.state).toBe("authorized");
    expect(again.decision.reason).toBe("standing-approval");
    await runtime.shutdown();
  });
});
