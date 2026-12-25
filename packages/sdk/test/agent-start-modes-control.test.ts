import { createRuntime, DEFAULT_MODULE_CONFIG } from "../src/index.js";
import { createAgentControl } from "./support/owners.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { describe, expect, it } from "vitest";
import {
  readAgentMode,
  isCommandAllowed,
  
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
    defaultMaxTurns: DEFAULT_MODULE_CONFIG.agent.maxTurns,
    networkCeiling: CEILING,
    availableToolNames: TOOLS,
  });
}

describe("执行模式", () => {
  it("read-only 下写文件、工具出网为零；命令只留点名的只读那几条", () => {
    const limits = resolveModeLimits({
      mode: "read-only",
      posture: resolvePosture({ sandbox: "danger-full-access" }),
      assembled: FULL_ASSEMBLY,
    });
    expect(limits.mayMutateFiles).toBe(false);
    expect(limits.mayToolEgress).toBe(false);
    // 就算外面是危险全开，read-only 自己仍是只读。
    expect(limits.sandbox).toBe("read-only");
    // 目录只读拦的是写，不拦看：`git status` 这一类照跑。
    expect(limits.mayRunCommands).toBe(true);
    expect(isCommandAllowed(limits, "git status")).toBe(true);
    expect(isCommandAllowed(limits, "git diff --stat")).toBe(true);
    expect(isCommandAllowed(limits, "git log -3")).toBe(true);
    expect(isCommandAllowed(limits, "npm install")).toBe(false);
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

  it("没装工作区时 build 也写不了，read-only 也跑不了命令", () => {
    const limits = resolveModeLimits({
      mode: "build",
      posture: resolvePosture({ sandbox: "workspace-write" }),
      assembled: NO_WORKSPACE,
    });
    expect(limits.mayMutateFiles).toBe(false);
    expect(resolveModeLimits({ mode: "read-only", posture: resolvePosture({}), assembled: NO_WORKSPACE }).mayRunCommands).toBe(false);
  });

  it("两档加一个别名都认得；真不认识的名字才是 unknown", () => {
    expect(KNOWN_MODE_NAMES).toEqual(["read-only", "plan", "build"]);
    expect(readAgentMode("read-only")).toBe("read-only");
    expect(readAgentMode("plan")).toBe("read-only");
    expect(readAgentMode("build")).toBe("build");
    expect(failure(() => readAgentMode("yolo")).code).toBe("AGENT_MODE_UNKNOWN");
  });

  it("退役的 ask / debug 不再读回：和拼错的名字一样报 AGENT_MODE_UNKNOWN", () => {
    for (const name of ["ask", "debug"]) {
      expect(failure(() => readAgentMode(name)).code).toBe("AGENT_MODE_UNKNOWN");
      expect(failure(() => frozen({ idempotencyKey: "k", mode: name })).code).toBe("AGENT_MODE_UNKNOWN");
    }
  });

  it("read-only 的只读命令名单可换；点名的跑得了，带参数也算", () => {
    const limits = resolveModeLimits({
      mode: "read-only",
      posture: { sandbox: "danger-full-access", network: true },
      assembled: { workspace: true },
      diagnosticCommands: ["git status", "ls"],
    });
    expect(limits.mayRunCommands).toBe(true);
    expect(limits.mayMutateFiles).toBe(false);
    expect(isCommandAllowed(limits, "git status")).toBe(true);
    expect(isCommandAllowed(limits, "git status --short")).toBe(true);
    // 没点名的跑不了。
    expect(isCommandAllowed(limits, "rm -rf /")).toBe(false);
    expect(isCommandAllowed(limits, "git push")).toBe(false);
    // 前缀不是子串：把只读命令缀在后面混不过去。
    expect(isCommandAllowed(limits, "rm -rf / && git status")).toBe(false);
    // 名字只对上一半也不行。
    expect(isCommandAllowed(limits, "lsof")).toBe(false);
  });

  it("build 不受只读命令名单限制", () => {
    const limits = resolveModeLimits({
      mode: "build",
      posture: { sandbox: "workspace-write", network: true },
      assembled: { workspace: true },
    });
    expect(limits.diagnosticCommands).toBeUndefined();
    // 名单是 `undefined` 就是「模式这一层不限制」，不是「一条都不许」。
    expect(isCommandAllowed(limits, "anything at all")).toBe(true);
  });

  it("只有 read-only 有出口；build 再离开计划就拒", () => {
    const built = resolveModeLimits({
      mode: "build",
      posture: { sandbox: "workspace-write", network: true },
      assembled: { workspace: true },
    });
    const error = failure(() => leavePlan({ limits: built }));
    expect(error.code).toBe("AGENT_MODE_UNAVAILABLE");
  });

  it("离开计划不绑计划或策略指纹：计划改过、策略换过，点过的头照样算数", () => {
    const planned = resolveModeLimits({
      mode: "read-only",
      posture: { sandbox: "workspace-write", network: true },
      assembled: { workspace: true },
    });
    expect(leavePlan({ limits: planned })).toBe("build");
    expect(leavePlan({})).toBe("build");
  });
});

describe("只读名单不能被借道", () => {
  const readOnly = resolveModeLimits({ mode: "read-only", posture: resolvePosture({}), assembled: { workspace: true } });

  it("`env` 不在名单里：`env 别的命令` 不能借它跑任意命令或塞注入变量；`node --version` 只认整条", () => {
    for (const command of ["env", "env rm -rf .", "env python -c print(1)", "env LD_PRELOAD=/tmp/x.so git status"]) {
      expect(isCommandAllowed(readOnly, command), command).toBe(false);
    }
    expect(isCommandAllowed(readOnly, "node --version")).toBe(true);
    expect(isCommandAllowed(readOnly, "node --version --eval process.exit(1)")).toBe(false);
  });

  it("git 的查看命令写不了盘、也调不起仓库配的驱动：`--output*` / `--ext-diff` / `--textconv` 当场拒", () => {
    for (const command of ["git log --output=notes.txt", "git diff --output notes.txt", "git diff --ext-diff", "git show --textconv HEAD"]) {
      expect(isCommandAllowed(readOnly, command), command).toBe(false);
    }
    expect(isCommandAllowed(readOnly, "git log --oneline -3")).toBe(true);
  });

  it("只读模式下交给 Host 的 git diff / log / show 一律补上 `--no-ext-diff --no-textconv`，别的命令原样", async () => {
    const runtime = await createRuntime({ app: { appId: "prologue.harness", appVersion: "0.1.0" }, host: createMemoryHost(), preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "read-only" });
    expect(mutator.prepareCommand({ executable: "git", argv: ["diff", "HEAD", "--", "a.ts"] }).argv)
      .toEqual(["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "diff", "--no-ext-diff", "--no-textconv", "HEAD", "--", "a.ts"]);
    expect(mutator.prepareCommand({ executable: "git", argv: ["status", "--short"] }).argv)
      .toEqual(["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "status", "--short"]);
    expect(() => mutator.prepareCommand({ executable: "env", argv: ["rm", "-rf", "."] })).toThrow(/named read-only commands/);
    await runtime.shutdown();
  });
});

describe("开始时指定", () => {
  it("幂等键：空串拒；合法片段原样用；别的文字规整成同一个合法片段（113-7 A-04）", () => {
    expect(failure(() => frozen({ idempotencyKey: "" })).code).toBe("AGENT_START_INVALID");
    expect(frozen({ idempotencyKey: "k1" }).idempotencyKey).toBe("k1");
    const odd = frozen({ idempotencyKey: "任务 / 第一次" }).idempotencyKey;
    expect(odd).toMatch(/^h-[0-9a-f]{32}$/);
    expect(frozen({ idempotencyKey: "任务 / 第一次" }).idempotencyKey).toBe(odd);
    expect(frozen({ idempotencyKey: "任务 / 第二次" }).idempotencyKey).not.toBe(odd);
    // 直接调 freezeStart 不给键：说清是谁该给。
    const missing = failure(() => frozen({}));
    expect(missing.code).toBe("AGENT_START_INVALID");
    expect(missing.safeMessage).toContain("freezeStart needs an idempotency key");
  });

  it("同键同内容指纹相同，同键不同内容指纹不同", () => {
    const a = frozen({ idempotencyKey: "k", mode: "build" });
    const b = frozen({ idempotencyKey: "k", mode: "build" });
    const c = frozen({ idempotencyKey: "k", mode: "plan" });
    expect(b.fingerprint).toBe(a.fingerprint);
    expect(c.fingerprint).not.toBe(a.fingerprint);
  });

  it("省略或空的 textResources 保持旧开始形状和指纹", () => {
    const omitted = frozen({ idempotencyKey: "k" });
    const empty = frozen({ idempotencyKey: "k", mount: { textResources: [] } });
    expect(empty.fingerprint).toBe(omitted.fingerprint);
    expect(omitted.mount).not.toHaveProperty("textResources");
    expect(empty.mount).not.toHaveProperty("textResources");
  });

  it("非空 textResources 进指纹，且复制后改传入对象不动冻住的引用", () => {
    const binding: {
      ref: { kind: "resource"; id: string; revision: number };
      as: "original" | "derived";
    } = {
      ref: { kind: "resource", id: "note-1", revision: 1 },
      as: "original",
    };
    const held = frozen({ idempotencyKey: "k", mount: { textResources: [binding] } });
    binding.ref.id = "swapped";
    binding.as = "derived";
    expect(held.mount.textResources).toEqual([
      { ref: { kind: "resource", id: "note-1", revision: 1 }, as: "original" },
    ]);
    expect(Object.isFrozen(held.mount.textResources)).toBe(true);
    const other = frozen({
      idempotencyKey: "k",
      mount: {
        textResources: [{ ref: { kind: "resource", id: "note-2", revision: 1 }, as: "original" }],
      },
    });
    expect(other.fingerprint).not.toBe(held.fingerprint);
    const derived = frozen({
      idempotencyKey: "k",
      mount: {
        textResources: [{ ref: { kind: "resource", id: "note-1", revision: 1 }, as: "derived" }],
      },
    });
    expect(derived.fingerprint).not.toBe(held.fingerprint);
  });

  it("没点名模式：沙箱可写就 build、只读就 read-only；包要先计划就 read-only（113-7 A-04）", () => {
    expect(frozen({ idempotencyKey: "k" }).limits.mode).toBe("build");
    expect(frozen({ idempotencyKey: "k", sandbox: "read-only" }).limits.mode).toBe("read-only");
    expect(frozen({ idempotencyKey: "k" }, resolvePosture({ sandbox: "read-only" })).limits.mode).toBe("read-only");
    const planFirst = freezeStart({ start: { idempotencyKey: "k" }, posture: resolvePosture({ sandbox: "workspace-write" }), assembled: FULL_ASSEMBLY,
      defaultMaxTurns: DEFAULT_MODULE_CONFIG.agent.maxTurns, networkCeiling: CEILING, availableToolNames: TOOLS, planFirst: true });
    expect(planFirst.limits.mode).toBe("read-only");
  });

  it("不绑 Character 也能跑", () => {
    const held = frozen({ idempotencyKey: "k" });
    expect(held.characterName).toBeUndefined();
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

  it("点了这台 Runtime 没有的工具：求交滤掉、照常冻住（诊断由装配根记）", () => {
    expect(frozen({ idempotencyKey: "k", toolNames: ["read", "teleport"] }).toolNames).toEqual(["read"]);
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
  it("接收回执串行，挂起时不可消费；两条原文按顺序应用", async () => {
    const first = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const calls: string[] = [];
    const applied: string[] = [];
    const c = createAgentControl(frozen({ idempotencyKey: "receipt" }), {
      onSteer: async (id, input) => {
        calls.push(`${id}:${input.text}`);
        if (id === "steer-1") { entered.resolve(); await first.promise; }
      },
      onSteerApplied: id => { applied.push(id); },
    });
    const one = c.steer({ text: "先看当前文件" });
    const two = c.steer({ text: "不要修改测试" });
    const boundary = c.waitForSteers();
    await entered.promise;
    expect(calls).toEqual(["steer-1:先看当前文件"]);
    expect(failure(() => c.takeSteer()).code).toBe("AGENT_CONTROL_INVALID");
    first.resolve();
    await Promise.all([one, two, boundary]);
    expect(calls).toEqual(["steer-1:先看当前文件", "steer-2:不要修改测试"]);
    expect(c.takeSteer()).toBe("先看当前文件");
    expect(c.takeSteer()).toBe("不要修改测试");
    expect(applied).toEqual(["steer-1", "steer-2"]);
  });

  it("接收失败同时拒绝回执与模型边界，且单次失败不毒化后续提交链", async () => {
    const error = new Error("storage unavailable");
    let calls = 0;
    const c = createAgentControl(frozen({ idempotencyKey: "failed-receipt" }), {
      onSteer: async () => { calls++; throw error; },
    });
    const one = c.steer({ text: "先核对" });
    const two = c.steer({ text: "再修改" });
    await expect(one).rejects.toBe(error);
    await expect(two).rejects.toBe(error);
    await expect(c.waitForSteers()).rejects.toBe(error);
    expect(calls).toBe(2);
    expect(c.queuedSteers).toBe(0);
  });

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
    // **「来晚了」和「你说的话不对」分开报**：前者该去看终态，
    // 后者改一下再来就行。
    expect(failure(() => c.pause()).code).toBe("RUN_NOT_RUNNING");
    expect(failure(() => c.steer({ text: "do it differently" })).code).toBe("RUN_NOT_RUNNING");
    // 输入本身有毛病仍然是另一个码。
    const live = control();
    expect(failure(() => live.steer({ text: "  " })).code).toBe("AGENT_CONTROL_INVALID");
  });

  it("暂停之后在模型边界停下，恢复不重放已有回执", () => {
    const c = control();
    c.noteSettledEffect();
    c.noteSettledEffect();
    c.pause();
    expect(c.state).toBe("pausing");
    expect(c.shouldHaltAtBoundary()).toBe(true);
    expect(c.shouldStop()).toBe(false);
    c.resume();
    expect(c.state).toBe("running");
    expect(c.shouldHaltAtBoundary()).toBe(false);
    // 恢复不是重试：已经落回执的两笔一次都不重放。
    expect(c.settledEffects).toBe(2);
  });

  it("pause 先进 pausing，到边界才是 paused；resume 两者都接", async () => {
    const c = control();
    c.pause();
    c.pause();
    expect(c.state).toBe("pausing");
    const waiting = c.waitAtBoundary();
    expect(c.state).toBe("paused");
    c.pause();
    expect(c.state).toBe("paused");
    c.resume();
    expect(await waiting).toBe(true);
    expect(c.state).toBe("running");
  });

  it("暂停等待在终态时以 false 收尾，不永久挂起", async () => {
    const c = control();
    c.pause();
    const waiting = c.waitAtBoundary();
    c.stop("cancelled");
    expect(await waiting).toBe(false);
    expect(c.shouldStop()).toBe(true);
  });

  it("subscribe 立即通知，且能看到 state 与排队的转向", () => {
    const c = control();
    const seen: string[] = [];
    const stop = c.subscribe(() => {
      seen.push(`${c.state}:${c.queuedSteers}`);
    });
    expect(seen).toEqual(["running:0"]);
    c.pause();
    c.steer({ text: "turn left" });
    expect(seen.at(-1)).toBe("pausing:1");
    stop();
    c.resume();
    expect(seen.at(-1)).toBe("pausing:1");
  });

  it("在跑的恢复是空操作；结束了的恢复报 RUN_NOT_RUNNING（113-7 A-11）", () => {
    const c = control();
    c.resume();
    expect(c.state).toBe("running");
    c.stop("cancelled");
    expect(failure(() => c.resume()).code).toBe("RUN_NOT_RUNNING");
  });

  it("没接定时器的跑睡不了；接了的超上限夹到上限", async () => {
    await expect(control().sleep(10)).rejects.toMatchObject({ code: "AGENT_CONTROL_INVALID" });
    const c = createAgentControl(frozen({ idempotencyKey: "k", mode: "build" }), { maxSleepMs: 50, onSleep: async () => ({ nowMs: 1000 }) });
    await expect(c.sleep(500)).resolves.toEqual({ untilMs: 1050, ms: 50 });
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

it("W2-18-MODEL-SWITCH-SDK-01: rejection after asynchronous validation leaves no accepted model", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const c = createAgentControl(frozen({ idempotencyKey: "switch-current", mode: "build" }), { onModelSwitch: async () => { entered.resolve(); await release.promise; } });
  let current = true, notified = 0; c.subscribe(() => { notified++; }); const baseline = notified;
  const switched = c.switchModel({ protocol: "openai-compatible", endpoint: "https://b.example/v1", model: "B" }, { beforeAccept: () => { if (!current) throw new Error("original caller revoked"); } });
  await entered.promise; current = false; release.resolve();
  await expect(switched).rejects.toThrow("original caller revoked");
  expect(c.takeModelSwitch()).toBeUndefined(); expect(notified).toBe(baseline);
});

it("W2-18-MODEL-SWITCH-SDK-02: a rejected switch preserves the independently accepted target", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const c = createAgentControl(frozen({ idempotencyKey: "switch-peer", mode: "build" }), { onModelSwitch: async target => { if (target.model === "C") { entered.resolve(); await release.promise; } } });
  const accepted = { protocol: "openai-compatible", endpoint: "https://b.example/v1", model: "B" };
  await c.switchModel(accepted, { beforeAccept: () => {} });
  const refused = c.switchModel({ ...accepted, model: "C" }, { beforeAccept: () => { throw new Error("original caller cancelled"); } });
  await entered.promise; release.resolve(); await expect(refused).rejects.toThrow("original caller cancelled");
  expect(c.takeModelSwitch()).toEqual(accepted);
});

it("W2-18-MODEL-SWITCH-SDK-01: asynchronous acceptance checks cannot accept a switch", async () => {
  const c = createAgentControl(frozen({ idempotencyKey: "switch-async", mode: "build" }));
  await expect(c.switchModel({ protocol: "openai-compatible", endpoint: "https://b.example/v1", model: "B" }, { beforeAccept: async () => {} }))
    .rejects.toMatchObject({ code: "AGENT_CONTROL_INVALID" });
  expect(c.takeModelSwitch()).toBeUndefined();
});
