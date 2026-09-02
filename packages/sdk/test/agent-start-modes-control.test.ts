import { describe, expect, it } from "vitest";
import {
  assertModeAvailable,
  createAgentControl,
  freezeStart,
  isToolAllowed,
  KNOWN_MODE_NAMES,
  leavePlan,
  resolvePosture,
  resolveModeLimits,
  type PrologueError,
} from "../src/index.js";

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

const FULL_ASSEMBLY = { model: true, typedFunction: true, agent: true, workspace: true } as const;
const NO_WORKSPACE = { model: true, typedFunction: false, agent: true, workspace: false } as const;
const CEILING = { model: true, web: false, loopback: false } as const;
const TOOLS = ["list", "search", "read", "write", "run-command"];

function frozen(start: Parameters<typeof freezeStart>[0]["start"], posture = resolvePosture({ sandbox: "workspace-write" })) {
  return freezeStart({
    start,
    posture,
    assembled: FULL_ASSEMBLY,
    networkCeiling: CEILING,
    availableToolNames: TOOLS,
  });
}

describe("执行模式", () => {
  it("plan 下写文件、命令、工具出网全为零——连 shell 一起禁", () => {
    const limits = resolveModeLimits({
      mode: "plan",
      posture: resolvePosture({ sandbox: "danger-full-access", approval: "never" }),
      assembled: FULL_ASSEMBLY,
    });
    expect(limits.mayMutateFiles).toBe(false);
    expect(limits.mayRunCommands).toBe(false);
    expect(limits.mayToolEgress).toBe(false);
    // 就算外面是危险全开，plan 自己仍是只读。
    expect(limits.sandbox).toBe("read-only");
  });

  it("build 仍和 Host/父亲求交——模式名字不扩大磁盘", () => {
    const readOnly = resolveModeLimits({
      mode: "build",
      posture: resolvePosture({ sandbox: "read-only" }),
      assembled: FULL_ASSEMBLY,
    });
    expect(readOnly.mayMutateFiles).toBe(false);
    expect(readOnly.sandbox).toBe("read-only");

    const writable = resolveModeLimits({
      mode: "build",
      posture: resolvePosture({ sandbox: "workspace-write" }),
      assembled: FULL_ASSEMBLY,
    });
    expect(writable.mayMutateFiles).toBe(true);
    expect(writable.sandbox).toBe("workspace-write");
  });

  it("没装工作区时 build 也写不了", () => {
    const limits = resolveModeLimits({
      mode: "build",
      posture: resolvePosture({ sandbox: "workspace-write" }),
      assembled: NO_WORKSPACE,
    });
    expect(limits.mayMutateFiles).toBe(false);
  });

  it("未装配的模式名字是「明确不可用」，不是「不认识」", () => {
    expect(assertModeAvailable("plan")).toBe("plan");
    for (const name of ["ask", "debug"] as const) {
      const error = failure(() => assertModeAvailable(name));
      expect(error.code, name).toBe("AGENT_MODE_UNAVAILABLE");
      expect(error.safeMessage).toContain("known mode");
    }
    // 真不认识的名字才是 unknown。
    expect(failure(() => assertModeAvailable("yolo")).code).toBe("AGENT_MODE_UNKNOWN");
    expect(KNOWN_MODE_NAMES).toContain("ask");
  });

  it("离开计划绑当前计划和策略指纹", () => {
    const ticket = { planFingerprint: "plan-1", policyFingerprint: "policy-1" };
    expect(
      leavePlan({ ticket, currentPlanFingerprint: "plan-1", currentPolicyFingerprint: "policy-1" }),
    ).toBe("build");
    // 计划变了，旧出口不算数。
    expect(
      failure(() =>
        leavePlan({ ticket, currentPlanFingerprint: "plan-2", currentPolicyFingerprint: "policy-1" }),
      ).code,
    ).toBe("AGENT_LEAVE_PLAN_STALE");
    // 策略变了也一样。
    expect(
      failure(() =>
        leavePlan({ ticket, currentPlanFingerprint: "plan-1", currentPolicyFingerprint: "policy-2" }),
      ).code,
    ).toBe("AGENT_LEAVE_PLAN_STALE");
  });
});

describe("开始时指定", () => {
  it("必带幂等键", () => {
    expect(failure(() => frozen({ idempotencyKey: "" })).code).toBe("AGENT_START_INVALID");
    expect(frozen({ idempotencyKey: "k1" }).idempotencyKey).toBe("k1");
  });

  it("同键同内容指纹相同，同键不同内容指纹不同", () => {
    const a = frozen({ idempotencyKey: "k", mode: "build" });
    const b = frozen({ idempotencyKey: "k", mode: "build" });
    const c = frozen({ idempotencyKey: "k", mode: "plan" });
    expect(b.fingerprint).toBe(a.fingerprint);
    expect(c.fingerprint).not.toBe(a.fingerprint);
  });

  it("默认是 plan——默认不改世界", () => {
    expect(frozen({ idempotencyKey: "k" }).limits.mode).toBe("plan");
  });

  it("不绑 Character 也能跑", () => {
    const held = frozen({ idempotencyKey: "k" });
    expect(held.characterName).toBeUndefined();
    expect(held.limits.mode).toBe("plan");
  });

  it("想靠开始输入扩大网络触达会失败", () => {
    const error = failure(() => frozen({ idempotencyKey: "k", network: { web: true } }));
    expect(error.code).toBe("AGENT_START_WIDENS_ACCESS");
    expect(error.safeMessage).toContain("web");
  });

  it("出网只能求交，不能放开 Runtime 没给的", () => {
    const held = frozen({ idempotencyKey: "k", network: { model: true } });
    expect(held.network).toEqual({ model: true, web: false, loopback: false });
  });

  it("工具名单之外调用为零", () => {
    const held = frozen({ idempotencyKey: "k", toolNames: ["read", "search"] });
    expect(isToolAllowed(held, "read")).toBe(true);
    expect(isToolAllowed(held, "write")).toBe(false);
    // 不给名单就不额外收窄。
    expect(isToolAllowed(frozen({ idempotencyKey: "k2" }), "write")).toBe(true);
  });

  it("点了不存在的工具是配错了，不静默忽略", () => {
    const error = failure(() => frozen({ idempotencyKey: "k", toolNames: ["read", "teleport"] }));
    expect(error.code).toBe("AGENT_START_INVALID");
    expect(error.safeMessage).toContain("teleport");
  });

  it("工作目录不能跳出授权根", () => {
    for (const path of ["../../etc", "/etc"]) {
      expect(failure(() => frozen({ idempotencyKey: "k", workingDirectory: path })).code).toBe(
        "AGENT_START_WIDENS_ACCESS",
      );
    }
  });

  it("冻住之后改不动", () => {
    const held = frozen({ idempotencyKey: "k" });
    expect(Object.isFrozen(held)).toBe(true);
    expect(Object.isFrozen(held.limits)).toBe(true);
  });
});

describe("控制：停止、暂停、转向、重试", () => {
  function control() {
    return createAgentControl(frozen({ idempotencyKey: "k", mode: "build" }));
  }

  it("取消和停止是终态，不写成成功", () => {
    for (const reason of ["stopped", "cancelled"] as const) {
      const c = control();
      c.stop(reason);
      expect(c.state).toBe(reason);
      // 终态不能被改写成另一种终态。
      c.stop(reason === "stopped" ? "cancelled" : "stopped");
      expect(c.state).toBe(reason);
    }
  });

  it("终态之后不能暂停或转向", () => {
    const c = control();
    c.stop("cancelled");
    expect(failure(() => c.pause()).code).toBe("AGENT_CONTROL_INVALID");
    expect(failure(() => c.steer({ text: "do it differently" })).code).toBe("AGENT_CONTROL_INVALID");
  });

  it("暂停之后在模型边界停下，恢复不重放已有回执", () => {
    const c = control();
    c.noteSettledEffect();
    c.noteSettledEffect();
    c.pause();
    expect(c.shouldHaltAtBoundary()).toBe(true);
    c.resume();
    expect(c.state).toBe("running");
    expect(c.shouldHaltAtBoundary()).toBe(false);
    // 恢复不是重试：已经落回执的两笔一次都不重放。
    expect(c.settledEffects).toBe(2);
  });

  it("没暂停就恢复是调用方的错", () => {
    expect(failure(() => control().resume()).code).toBe("AGENT_CONTROL_INVALID");
  });

  it("转向排队到下一模型边界，不改当轮冻住的东西", () => {
    const c = control();
    const before = c.frozen.fingerprint;
    c.steer({ text: "use vitest instead" });
    // 当前轮的配方一点没动。
    expect(c.frozen.fingerprint).toBe(before);
    // 下一轮才消费掉，且只消费一次。
    expect(c.takeSteer()).toBe("use vitest instead");
    expect(c.takeSteer()).toBeUndefined();
  });

  it("空转向是调用方的错", () => {
    expect(failure(() => control().steer({ text: "  " })).code).toBe("AGENT_CONTROL_INVALID");
  });

  it("需要对账时不许重试——不靠再点一次偷偷重做", () => {
    const c = control();
    expect(() => c.assertRetryable()).not.toThrow();

    // 某笔副作用结果未知 → 整个 Run 进对账态。
    c.markReconcileRequired();
    expect(c.state).toBe("reconcile-required");
    expect(failure(() => c.assertRetryable()).code).toBe("AGENT_CONTROL_INVALID");
  });

  it("对账态是终态：取消盖不过它", () => {
    const c = control();
    c.markReconcileRequired();
    // 不知道有没有发生，比「已取消」更要紧——不能被改写成取消。
    c.stop("cancelled");
    expect(c.state).toBe("reconcile-required");
  });
});
