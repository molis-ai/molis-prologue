import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { DEFAULT_POSTURE, effectKindOf, freezeRules, resolvePosture, type Effect, type PolicyRule, type PrologueError } from "../src/index.js";
import { dryRun } from "../src/experimental.js";
import { createEffectChain } from "../src/effect-policy/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const FULL = resolvePosture({ sandbox: "danger-full-access" });
/** 最松的审批组合：命令默认放行、从不询问（问一律变拒绝）。 */
const NEVER = { tier: "auto", neverPrompt: true } as const;
const ASKING = resolvePosture({ sandbox: "workspace-write" });

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function asyncFailure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("沙箱档位", () => {
  it("默认只读、无网", () => {
    expect(DEFAULT_POSTURE).toEqual({ sandbox: "read-only", network: false });
    expect(resolvePosture()).toEqual({ sandbox: "read-only", network: false });
  });

  it("workspace-write 默认不开网络", () => {
    expect(resolvePosture({ sandbox: "workspace-write" }).network).toBe(false);
  });

  it("不再拒任何组合：问不问人归审批档，和沙箱互不牵制", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      approvalPolicy: { neverPrompt: true },
    });
    expect(runtime.posture.sandbox).toBe("workspace-write");
    expect(runtime.approval.neverPrompt).toBe(true);
    await runtime.shutdown();
  });

  it("认不得的档位夹到只读，不放宽磁盘", () => {
    expect(resolvePosture({ sandbox: "wide-open" as never }).sandbox).toBe("read-only");
  });

  it("档位冻住了改不动", () => {
    const posture = resolvePosture({ sandbox: "workspace-write" });
    expect(Object.isFrozen(posture)).toBe(true);
  });
});

describe("规则求值", () => {
  const target = { kind: "local_write" as const, subject: { what: "path" as const, segments: ["src", "a.ts"] } };

  it("没有规则时同一作用域里的本机写默认放行，带 `via: scope_default`", () => {
    expect(dryRun([], target, ASKING)).toMatchObject({ outcome: "allow", reason: "scope-default", via: "scope_default" });
  });

  it("危险命令在「几乎不问」和危险全开下仍被拒", () => {
    const dangerous = { kind: "external_send" as const, subject: { what: "command" as const, executable: "rm", argv: ["-rf", "/"] } };
    // 危险全开 + 几乎不问，是最松的组合。
    expect(dryRun([], dangerous, FULL, NEVER)).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    // 就算显式 allow 也盖不过。
    const allowAll: PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "command" as const, executable: "rm" } }];
    expect(dryRun(allowAll, dangerous, FULL, NEVER)).toMatchObject({ outcome: "deny", reason: "hard-deny" });
  });

  it("硬拒绝命令表对 dd/shutdown 做大小写与 Windows 后缀归一化，并拦截 Windows 盘符根删除而不误伤子路径", () => {
    const allowAllCommands: PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "command" } }];
    const cmd = (executable: string, ...argv: string[]) =>
      dryRun(allowAllCommands, { kind: "external_send", subject: { what: "command", executable, argv } }, FULL);

    for (const exe of ["shutdown", "SHUTDOWN", "shutdown.exe", "SHUTDOWN.EXE", "shutdown.cmd", "shutdown.bat", "/sbin/shutdown"]) {
      expect(cmd(exe, "--help"), exe).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    }
    // `dd` 只在 `of=` 打向块设备或系统根时才是硬拒绝，可执行文件名照样做大小写与后缀归一化。
    for (const exe of ["dd", "DD", "dd.exe", "DD.EXE", "dd.cmd", "dd.bat", "/bin/dd", "C:\\tools\\DD.EXE"]) {
      expect(cmd(exe, "if=image.iso", "of=/dev/sda", "bs=4M"), exe).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    }
    for (const target of [
      "/dev/disk2", "/dev/rdisk2", "/dev/nvme0n1", "/dev/../dev/sdb", "\\\\.\\PhysicalDrive0", "/", "/boot/vmlinuz", "/etc/passwd",
      "C:\\Windows\\System32\\x.dll", "/private/etc/hosts", "/proc/sysrq-trigger", "/sys/block/sda", "/var/db/x", "/Library/x", "C:",
      // 相对路径：命令主体里没有工作目录，按落在最坏处判。
      "sda", "./out.img", "out/copy.img", "C:foo",
    ]) {
      expect(cmd("dd", "if=/dev/zero", `of=${target}`), target).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    }
    for (const argv of [
      ["--help"],
      ["if=/dev/zero", "of=/dev/null", "bs=1M", "count=1"],
      ["if=/dev/urandom", "of=/Users/me/project/build/random.bin", "count=4"],
      ["if=disk.img", "of=/tmp/copy.img"],
      ["if=/dev/zero", "of=/dev/shm/scratch", "count=1"],
      ["if=/dev/zero", "of=/dev/pts/3", "count=1"],
      ["if=/dev/sda", "bs=512", "count=1"],
      ["if=/dev/zero", "of=/dev/fd/3"],
    ]) {
      expect(cmd("dd", ...argv).outcome, argv.join(" ")).toBe("allow");
    }
    expect(cmd("ddclient", "--daemon").outcome).toBe("allow");
    expect(cmd("shutdown-hook", "--status").outcome).toBe("allow");

    for (const [exe, argv] of [
      ["rm", ["-rf", "C:\\"]],
      ["rm", ["-rf", "C:/"]],
      ["rm", ["-rf", "c:\\*"]],
      ["rm.exe", ["-rf", "C:\\*"]],
      ["rm", ["-rf", "C:\\tmp\\.."]],
      ["rm", ["-rf", "C:\\tmp\\..\\*"]],
      ["rm", ["-rf", "C:\\."]],
      ["C:\\tools\\RM.EXE", ["-r", "-f", "D:\\a\\b\\..\\.."]],
    ] as const) {
      expect(cmd(exe, ...argv), `${exe} ${argv.join(" ")}`).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    }
    for (const [exe, argv] of [
      ["rm", ["-rf", "C:\\tmp\\build"]],
      ["rm", ["-rf", "C:\\project\\dist\\*"]],
      ["rm.exe", ["-rf", "D:\\workspace\\tmp\\*"]],
    ] as const) {
      expect(cmd(exe, ...argv).outcome, `${exe} ${argv.join(" ")}`).toBe("allow");
    }
  });

  it("组织地板的拒绝，用户规则加不回来", () => {
    const rules: PolicyRule[] = [
      { source: "org", effect: "deny", match: { what: "path" as const, under: ["src"] } },
      { source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } },
    ];
    expect(dryRun(rules, target, ASKING)).toMatchObject({ outcome: "deny", reason: "floor-deny" });
  });

  it("钩子的允许（runtime 来源）盖不过硬拒绝", () => {
    const rules: PolicyRule[] = [
      { source: "project", effect: "deny", floor: true, match: { what: "path" as const, under: ["src"] } },
      { source: "runtime", effect: "allow", match: { what: "path" as const, under: ["src"] } },
    ];
    expect(dryRun(rules, target, ASKING)).toMatchObject({ outcome: "deny", reason: "hard-deny" });
  });

  it("neverPrompt 只把询问变成拒绝，变不出允许", () => {
    const rules: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }];
    expect(dryRun(rules, target, ASKING).outcome).toBe("ask");
    expect(dryRun(rules, target, FULL, NEVER)).toMatchObject({ outcome: "deny", reason: "rule-ask" });
  });

  it("归不了类的按往外送算：默认问，不能当只读放行", () => {
    const unknown = { kind: "unknown" as never, subject: { what: "path" as const, segments: ["src", "a.ts"] } };
    expect(dryRun([], unknown, ASKING)).toMatchObject({ outcome: "ask", reason: "external-default" });
    expect(dryRun([], unknown, FULL, NEVER).outcome).toBe("deny");
  });

  it("认不得的种类按往外送、认不得的结论按拒绝读（0.1.0-rc 之前的旧词汇也一样，不再映射）", () => {
    for (const raw of ["safe-read", "mutate-local", "unknown", 7]) expect(effectKindOf(raw)).toBe("external_send");
    expect(effectKindOf("exec")).toBe("exec");
    const legacy = freezeRules([
      { source: "user", effect: "approved" as never, kinds: ["safe-read" as never], match: { what: "path", under: ["src"] } },
      { source: "user", effect: "hard-deny" as never, match: { what: "path", under: ["vault"] } },
    ]);
    // 一条认不得结论的规则不能变成放行：旧的 `approved` 不再读成人批过的允许。
    expect(legacy[0]).toMatchObject({ effect: "deny", kinds: ["external_send"] });
    expect(legacy[0]).not.toHaveProperty("standing");
    expect(legacy[1]).toMatchObject({ effect: "deny" });
    expect(legacy[1]).not.toHaveProperty("floor");
    expect(dryRun(legacy, { kind: "external_send", subject: { what: "path", segments: ["src", "a"] } }, ASKING).outcome).toBe("deny");
  });

  it("明确允许才允许", () => {
    const rules: PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }];
    expect(dryRun(rules, target, ASKING)).toMatchObject({ outcome: "allow", reason: "rule-allow" });
  });

  it("预演与真求值一致，且预演零副作用", async () => {
    const rules: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }];
    const host = createMemoryHost();
    const runtime = await openForInspection({
      app: APP,
      host,
      rules,
      posture: { sandbox: "workspace-write" },
    });
    const before = host.commandCount();
    const rehearsed = dryRun(rules, target, runtime.posture);
    // 预演不碰 Host，也不留下动作。
    expect(host.commandCount()).toBe(before);

    // 真准备一次，决定必须和预演一样。
    const effect = await effectOwner(runtime).prepare(
      { ...PROPOSAL, inputFingerprint: "fp-dry" },
      await runtime.readClock(),
    );
    expect(effect.decision.outcome).toBe(rehearsed.outcome);
    expect(effect.decision.reason).toBe(rehearsed.reason);
  });

  it("App 可以注册不挑目标的通配 allow（同域默认放行），但硬拒绝地板仍然赢", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "allow" }],
      posture: { sandbox: "workspace-write" },
    });
    const now = await runtime.readClock();
    const local = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-wild-local" }, now);
    expect(local.decision).toMatchObject({ outcome: "allow", reason: "rule-allow" });
    const ssh = await effectOwner(runtime).prepare(
      { ...PROPOSAL, subject: { what: "path", segments: ["home", "me", ".ssh", "id_ed25519"] }, inputFingerprint: "fp-wild-ssh" },
      now,
    );
    expect(ssh.state).toBe("denied");
    expect(ssh.decision).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    const wipe = dryRun(
      [{ source: "user", effect: "allow" }],
      { kind: "external_send", subject: { what: "command", executable: "rm", argv: ["-rf", "/"] } },
      FULL,
      NEVER,
    );
    expect(wipe).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    await runtime.shutdown();
  });

  it("显式拒绝照样压过通配 allow / 人批过的允许，地板拒绝也一样", () => {
    for (const standing of [undefined, true] as const) {
      const wildcard: PolicyRule = { source: "user", effect: "allow", ...(standing === undefined ? {} : { standing }) };
      const userDeny: PolicyRule[] = [
        wildcard,
        { source: "user", effect: "deny", match: { what: "path", under: ["src"] } },
      ];
      expect(dryRun(userDeny, target, ASKING)).toMatchObject({ outcome: "deny", reason: "rule-deny" });
      const floorDeny: PolicyRule[] = [
        wildcard,
        { source: "org", effect: "deny", match: { what: "path", under: ["src"] } },
      ];
      expect(dryRun(floorDeny, target, ASKING)).toMatchObject({ outcome: "deny", reason: "floor-deny", source: "org" });
    }
  });

  it("记住的允许先于询问规则生效；逃出沙箱 / 点名多要只认批过那种能力的批准", () => {
    const command = { what: "command" as const, executable: "pytest", argv: ["-q"] };
    const approved: PolicyRule[] = [
      { source: "user", effect: "ask", kinds: ["exec", "external_send"] },
      { source: "runtime", effect: "allow", standing: true, match: { what: "command", executable: "pytest" } },
    ];
    expect(dryRun(approved, { kind: "external_send", subject: command }, ASKING)).toMatchObject({
      outcome: "allow",
      reason: "standing-approval",
    });
    // 沙箱里批过的不替人批沙箱外、也不替人批多要的出网。
    expect(dryRun(approved, { kind: "external_send", subject: command, escalation: true }, ASKING).reason).toBe("sandbox-escalation");
    expect(dryRun(approved, { kind: "external_send", subject: command, grants: { network: true } }, ASKING).reason).toBe("sandbox-grant");
    const escalated: PolicyRule[] = [
      approved[0]!,
      { source: "runtime", effect: "allow", standing: true, match: { what: "command", executable: "pytest" }, escalation: true },
    ];
    for (const extra of [{}, { escalation: true }, { grants: { network: true } }]) {
      expect(dryRun(escalated, { kind: "external_send", subject: command, ...extra }, ASKING)).toMatchObject({
        outcome: "allow",
        reason: "standing-approval",
      });
    }
    // 没人批过：询问规则照问。
    expect(dryRun(approved.slice(0, 1), { kind: "external_send", subject: command }, ASKING)).toMatchObject({
      outcome: "ask",
      reason: "rule-ask",
    });
  });

  it("地板只能加严：组织 / 项目要问的，用户或 Runtime 记过的批准（窄的、通配的）都免不掉", () => {
    const command = { what: "command" as const, executable: "pytest", argv: ["-q"] };
    for (const source of ["org", "project"] as const) {
      for (const approved of [
        { source: "user", effect: "allow", standing: true, match: { what: "command", executable: "pytest" } },
        { source: "runtime", effect: "allow", standing: true },
      ] as const) {
        const rules: PolicyRule[] = [{ source, effect: "ask", match: { what: "command", executable: "pytest" } }, approved];
        expect(dryRun(rules, { kind: "external_send", subject: command }, ASKING)).toMatchObject({ outcome: "ask", reason: "rule-ask", source });
      }
    }
    // 用户自己的询问，自己的批准免得掉。
    const own: PolicyRule[] = [
      { source: "user", effect: "ask", match: { what: "command", executable: "pytest" } },
      { source: "user", effect: "allow", standing: true, match: { what: "command", executable: "pytest" } },
    ];
    expect(dryRun(own, { kind: "external_send", subject: command }, ASKING).reason).toBe("standing-approval");
  });

  it("真凭据路径（和工作区藏起来的是同一份名单）是硬拒绝：通配允许、批准都盖不过", () => {
    const everything: PolicyRule[] = [{ source: "user", effect: "allow" }, { source: "user", effect: "allow", standing: true, escalation: true }];
    for (const segments of [
      [".env"], ["app", ".env.local"], ["home", "me", ".ssh", "config"], ["home", "me", ".aws", "credentials"],
      ["keys", "id_rsa"], ["keys", "id_ed25519"], ["certs", "server.pem"], ["certs", "bundle.p12"], ["home", "me", ".npmrc"],
    ]) {
      expect(dryRun(everything, { kind: "local_write", subject: { what: "path", segments } }, FULL), segments.join("/")).toMatchObject({
        outcome: "deny",
        reason: "hard-deny",
      });
    }
    expect(dryRun(everything, { kind: "local_write", subject: { what: "path", segments: ["src", "env.ts"] } }, FULL).outcome).toBe("allow");
  });

  it("点名里有真凭据路径的整笔硬拒绝：批过的 `/` 点名也盖不住 `~/.ssh`", () => {
    const command = { what: "command" as const, executable: "pytest", argv: ["-q"] };
    const rootGranted: PolicyRule[] = [
      { source: "user", effect: "allow", standing: true, match: { what: "command", executable: "pytest" }, grants: { paths: [{ path: "/", access: "write" }] } },
    ];
    const target = (path: string) => ({ kind: "external_send" as const, subject: command, grants: { paths: [{ path, access: "read" as const }] } });
    expect(dryRun(rootGranted, target("/home/me/project/data"), ASKING).reason).toBe("standing-approval");
    for (const path of ["/home/me/.ssh/id_ed25519", "/home/me/project/.env", "/home/me/.aws/config"]) {
      expect(dryRun(rootGranted, target(path), ASKING), path).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    }
  });
});

const PROPOSAL = {
  kind: "local_write" as const,
  subject: { what: "path" as const, segments: ["src", "a.ts"] },
  summary: "replace one line in src/a.ts",
  inputFingerprint: "fp-1",
};

async function chained(rules: readonly PolicyRule[], posture = { sandbox: "workspace-write" as const }) {
  const host = createMemoryHost();
  const runtime = await openForInspection({ app: APP, host, rules, posture });
  const now = await runtime.readClock();
  return { host, runtime, now };
}

describe("副作用链", () => {
  it("准备阶段目标副作用次数为零，也不签发派出名额", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = await effectOwner(runtime).prepare(PROPOSAL, now);
    expect(effect.state).toBe("awaiting-approval");
    // 还没批准就派出——直接拒，且 run 一次没跑。
    const error = await asyncFailure(() =>
      effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
    );
    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(ran).toBe(0);
  });

  it("同一输入指纹只准备一次，不新长版本", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }]);
    const first = await effectOwner(runtime).prepare(PROPOSAL, now);
    const again = await effectOwner(runtime).prepare(PROPOSAL, now);
    expect(again.ref.id).toBe(first.ref.id);
  });

  it("拒绝之后零执行", async () => {
    const { runtime, now } = await chained([{ source: "org", effect: "deny", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = await effectOwner(runtime).prepare(PROPOSAL, now);
    expect(effect.state).toBe("denied");
    await asyncFailure(() =>
      effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
    );
    expect(ran).toBe(0);
  });

  it("the refusal says who refused: a person, a rule, or an approval nobody answered", async () => {
    const match = { what: "path" as const, under: ["src"] };
    const refusal = async (rule: PolicyRule, settle?: (runtime: Awaited<ReturnType<typeof chained>>["runtime"], effect: Effect) => Promise<unknown>) => {
      const { runtime, now } = await chained([rule]);
      const effect = await effectOwner(runtime).prepare({ ...PROPOSAL, approvalTtlMs: 1_000 }, now);
      await settle?.(runtime, effect);
      const error = await asyncFailure(() => effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => undefined }));
      expect(error.safeMessage).not.toMatch(/rule-|tier-|hard-/);
      return { by: runtime.effects.get(effect.ref)?.deniedBy, errorBy: error.deniedBy, said: error.safeMessage };
    };
    const ask: PolicyRule = { source: "user", effect: "ask", match };
    expect(await refusal(ask, (runtime, effect) => runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "deny" })))
      .toMatchObject({ by: "person", errorBy: "person", said: expect.stringContaining("The person declined this action.") });
    expect(await refusal(ask, async (runtime) => {
      const now = await runtime.readClock();
      await effectOwner(runtime).pendings.sweep({ ...now, monotonicMs: now.monotonicMs + 5_000, wallTimeMs: now.wallTimeMs + 5_000 });
    })).toMatchObject({ by: "policy", errorBy: "policy", said: expect.stringContaining("closed without an answer") });
    expect(await refusal({ source: "org", effect: "deny", match, why: "src is frozen." }))
      .toMatchObject({ by: "policy", errorBy: "policy", said: "Nothing was executed. Policy blocked this action: src is frozen." });
    expect(await refusal({ source: "org", effect: "deny", match }))
      .toMatchObject({ by: "policy", said: "Nothing was executed. Policy blocked this action: no reason was given." });
  });

  it("批准之后执行一次，且不能再派第二次", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = await effectOwner(runtime).prepare(PROPOSAL, now);
    const pending = effect.pending;
    expect(pending?.kind).toBe("effect-approval");

    const outcome = await runtime.effects.answer(pending!.ref, { kind: "effect-approval", answer: "allow" });
    expect(outcome.authorized).toBe(true);
    expect(runtime.effects.get(effect.ref)?.state).toBe("authorized");

    const receipt = await effectOwner(runtime).dispatch(effect.ref, {
      recheck: () => true,
      run: async () => void (ran += 1),
    });
    expect(receipt.state).toBe("completed");
    expect(receipt.dispatches).toBe(1);
    expect(ran).toBe(1);

    // 派出栅栏：同一批准被重试不变成第二次执行。
    const error = await asyncFailure(() =>
      effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
    );
    expect(error.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(ran).toBe(1);
  });

  it("Host 复核不过就不执行，执行次数为零", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = await effectOwner(runtime).prepare(PROPOSAL, now);
    const error = await asyncFailure(() =>
      effectOwner(runtime).dispatch(effect.ref, { recheck: () => false, run: async () => void (ran += 1) }),
    );
    expect(error.code).toBe("POLICY_DENIED");
    expect(ran).toBe(0);
  });

  it("结果未知进对账，不自动再做", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }]);
    let ran = 0;
    const effect = await effectOwner(runtime).prepare(PROPOSAL, now);
    await asyncFailure(() =>
      effectOwner(runtime).dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          ran += 1;
          throw Object.assign(new Error("unknown"), { code: "EFFECT_RECONCILE_REQUIRED" });
        },
      }),
    );
    expect(runtime.effects.get(effect.ref)?.state).toBe("reconcile-required");
    expect(ran).toBe(1);
    // 对账状态不得自动再执行。
    const again = await asyncFailure(() =>
      effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
    );
    expect(again.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(ran).toBe(1);
  });

  it("取消尚未派出的可以；已派出的不能用取消冒充没执行", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }]);
    const a = await effectOwner(runtime).prepare(PROPOSAL, now);
    expect((await runtime.effects.cancel(a.ref)).state).toBe("cancelled");

    const b = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-2" }, now);
    await effectOwner(runtime).dispatch(b.ref, { recheck: () => true, run: async () => {} });
    expect((await asyncFailure(() => runtime.effects.cancel(b.ref))).code).toBe("EFFECT_ALREADY_DISPATCHED");
  });
});

function latch() {
  let notifyEntered!: () => void;
  let notifyRelease!: () => void;
  const entered = new Promise<void>((resolve) => {
    notifyEntered = resolve;
  });
  const hold = new Promise<void>((resolve) => {
    notifyRelease = resolve;
  });
  return {
    entered,
    hold,
    arrive: () => notifyEntered(),
    release: () => notifyRelease(),
  };
}

describe("派出等待与取消", () => {
  it("复核等待期间取消：零登记、零执行，状态仍是 cancelled", async () => {
    const inner = createMemoryHost();
    let opens = 0;
    const host = {
      ...inner,
      openDispatch: async (input: Parameters<typeof inner.openDispatch>[0]) => {
        opens += 1;
        return inner.openDispatch(input);
      },
    };
    const runtime = await openForInspection({
      app: APP,
      host,
      rules: [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    const gate = latch();
    let ran = 0;
    const effect = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-recheck-cancel" }, await runtime.readClock());
    const work = effectOwner(runtime).dispatch(effect.ref, {
      recheck: async () => {
        gate.arrive();
        await gate.hold;
        return true;
      },
      run: async () => {
        ran += 1;
      },
    });
    await gate.entered;
    expect((await runtime.effects.cancel(effect.ref)).state).toBe("cancelled");
    gate.release();
    const error = await asyncFailure(() => work);
    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(opens).toBe(0);
    expect(ran).toBe(0);
    expect(runtime.effects.get(effect.ref)?.state).toBe("cancelled");
    await runtime.shutdown();
  });

  it("复核拒绝时若已取消，不得用 failed 盖掉 cancelled", async () => {
    const { runtime, now } = await chained([{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }]);
    const gate = latch();
    let ran = 0;
    const effect = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-recheck-false-cancel" }, now);
    const work = effectOwner(runtime).dispatch(effect.ref, {
      recheck: async () => {
        gate.arrive();
        await gate.hold;
        return false;
      },
      run: async () => {
        ran += 1;
      },
    });
    await gate.entered;
    expect((await runtime.effects.cancel(effect.ref)).state).toBe("cancelled");
    gate.release();
    const error = await asyncFailure(() => work);
    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(ran).toBe(0);
    expect(runtime.effects.get(effect.ref)?.state).toBe("cancelled");
    await runtime.shutdown();
  });

  it("Host 登记在途时取消必须拒绝，且这一次目标仍会执行", async () => {
    const inner = createMemoryHost();
    const gate = latch();
    let opens = 0;
    const host = {
      ...inner,
      openDispatch: async (input: Parameters<typeof inner.openDispatch>[0]) => {
        opens += 1;
        gate.arrive();
        await gate.hold;
        return inner.openDispatch(input);
      },
    };
    const runtime = await openForInspection({
      app: APP,
      host,
      rules: [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    let ran = 0;
    const effect = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-open-cancel" }, await runtime.readClock());
    const work = effectOwner(runtime).dispatch(effect.ref, {
      recheck: () => true,
      run: async () => {
        ran += 1;
      },
    });
    await gate.entered;
    expect((await asyncFailure(() => runtime.effects.cancel(effect.ref))).code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(runtime.effects.get(effect.ref)?.state).toBe("dispatching");
    gate.release();
    const receipt = await work;
    expect(receipt.state).toBe("completed");
    expect(opens).toBe(1);
    expect(ran).toBe(1);
    expect(runtime.effects.get(effect.ref)?.state).toBe("completed");
    expect((await asyncFailure(() => runtime.effects.cancel(effect.ref))).code).toBe("EFFECT_ALREADY_DISPATCHED");
    await runtime.shutdown();
  });

  it("两次同 Effect 派出交错：只有一次登记和一次执行", async () => {
    const inner = createMemoryHost();
    const gate = latch();
    let opens = 0;
    const host = {
      ...inner,
      openDispatch: async (input: Parameters<typeof inner.openDispatch>[0]) => {
        opens += 1;
        gate.arrive();
        await gate.hold;
        return inner.openDispatch(input);
      },
    };
    const runtime = await openForInspection({
      app: APP,
      host,
      rules: [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    let ran = 0;
    const effect = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-compete" }, await runtime.readClock());
    const first = effectOwner(runtime).dispatch(effect.ref, {
      recheck: () => true,
      run: async () => {
        ran += 1;
      },
    });
    await gate.entered;
    const second = await asyncFailure(() =>
      effectOwner(runtime).dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          ran += 1;
        },
      }),
    );
    expect(second.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(opens).toBe(1);
    expect(ran).toBe(0);
    gate.release();
    const receipt = await first;
    expect(receipt.state).toBe("completed");
    expect(opens).toBe(1);
    expect(ran).toBe(1);
    await runtime.shutdown();
  });

  it("没有 Host 权威时，同一 Effect 仍只能进入一次派出窗口", async () => {
    let n = 0;
    const chain = createEffectChain({
      newId: () => `e${(n += 1)}`,
      rules: [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }],
      posture: resolvePosture({ sandbox: "workspace-write" }),
    });
    const effect = await chain.prepare({ ...PROPOSAL, inputFingerprint: "fp-no-authority" }, { wallTimeMs: 1, monotonicMs: 1 });
    let ran = 0;
    const results = await Promise.allSettled([
      chain.dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
      chain.dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
    ]);
    const fulfilled = results.filter((one) => one.status === "fulfilled");
    const rejected = results.filter((one) => one.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "EFFECT_ALREADY_DISPATCHED" });
    expect(ran).toBe(1);
    expect(chain.get(effect.ref)?.state).toBe("completed");
  });
});

describe("关联审批一次提交", () => {
  it("允许回答提交后 Effect 已授权，不能再补一次任意布尔 settle", async () => {
    const { runtime, now } = await chained([
      { source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } },
    ]);
    const effect = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-linked-allow" }, now);
    const outcome = await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" });
    expect(outcome.authorized).toBe(true);
    expect(runtime.effects.get(effect.ref)).toMatchObject({ state: "authorized", pending: { state: "settled" } });
    expect("settle" in runtime.effects).toBe(false);
  });

  it("稍后只留一笔等待且期限不延长；调整后旧批准不能派出", async () => {
    const { runtime, now } = await chained([
      { source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } },
    ]);
    const effect = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-later-adjust" }, now);
    const later = await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "later" });
    expect(later.authorized).toBe(false);
    expect(later.reopened?.expiresAtMs).toBe(effect.pending?.expiresAtMs);
    expect(runtime.effects.get(effect.ref)).toMatchObject({
      state: "awaiting-approval",
      pending: { ref: later.reopened?.ref, state: "open" },
    });
    expect(
      (await asyncFailure(() =>
        runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" }),
      )).code,
    ).toBe("PENDING_ALREADY_SETTLED");
    const adjusted = await runtime.effects.answer(later.reopened!.ref, { kind: "effect-approval", answer: "adjust", adjusted: { text: "revised" } });
    expect(adjusted.authorized).toBe(false);
    expect(runtime.effects.get(effect.ref)?.state).toBe("denied");
    let ran = 0;
    expect(
      (await asyncFailure(() =>
        effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
      )).code,
    ).toBe("EFFECT_NOT_AUTHORIZED");
    expect(ran).toBe(0);
  });

  it("并发允许与拒绝只能留下一套事实", async () => {
    const { runtime, now } = await chained([
      { source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } },
    ]);
    const effect = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-compete-answer" }, now);
    const allowing = runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" });
    const denying = runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "deny" });
    const results = await Promise.allSettled([allowing, denying]);
    const fulfilled = results.filter((one) => one.status === "fulfilled") as PromiseFulfilledResult<{
      authorized: boolean;
    }>[];
    const rejected = results.filter((one) => one.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
    expect(runtime.effects.get(effect.ref)?.state).toBe(fulfilled[0]?.value.authorized ? "authorized" : "denied");
    expect(runtime.effects.pendings.get(effect.pending!.ref)?.state).toBe("settled");
  });

  it("策略单调性：默认放行叠加 restrict=ask 收紧为待批，allow 叠加 restrict=ask 在 neverPrompt 下收紧为 denied", async () => {
    const askingChain = createEffectChain({
      newId: () => "mono-1",
      rules: [],
      posture: ASKING,
    });
    const clock = { wallTimeMs: 100, monotonicMs: 100 };
    const tightenedDefault = await askingChain.prepare({ ...PROPOSAL, inputFingerprint: "fp-mono-default" }, clock, "ask");
    expect(tightenedDefault.state).toBe("awaiting-approval");
    expect(tightenedDefault.decision).toMatchObject({ outcome: "ask", reason: "hook-restricted" });
    expect(tightenedDefault.pending).toBeDefined();

    let seq = 0;
    const neverChain = createEffectChain({
      newId: () => `mono-never-${(seq += 1)}`,
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }],
      posture: FULL,
      approval: NEVER,
    });
    const tightenedAllow = await neverChain.prepare({ ...PROPOSAL, inputFingerprint: "fp-mono-never-allow" }, clock, "ask");
    expect(tightenedAllow.state).toBe("denied");
    expect(tightenedAllow.decision).toMatchObject({ outcome: "deny", reason: "hook-restricted" });
    expect(tightenedAllow.pending).toBeUndefined();

    // 同一指纹先以 allow 缓存，再在 approval=never 下带 restrict="ask" 复查必须拒绝复用。
    const allowedFirst = await neverChain.prepare({ ...PROPOSAL, inputFingerprint: "fp-mono-never-cached" }, clock);
    expect(allowedFirst.state).toBe("authorized");
    const cachedRefused = await asyncFailure(() =>
      neverChain.prepare({ ...PROPOSAL, inputFingerprint: "fp-mono-never-cached" }, clock, "ask"),
    );
    expect(cachedRefused.code).toBe("POLICY_DENIED");

    // 无命中规则（默认放行）在 neverPrompt 下叠加 restrict="ask"：收紧出来的那句问变成拒绝。
    const neverDefaultDenied = await neverChain.prepare(
      { ...PROPOSAL, subject: { what: "path", segments: ["other", "x.ts"] }, inputFingerprint: "fp-mono-never-default" },
      clock,
      "ask",
    );
    expect(neverDefaultDenied.state).toBe("denied");
    expect(neverDefaultDenied.decision).toMatchObject({ outcome: "deny", reason: "hook-restricted" });
  });

  it("准备提交被拒绝时不公布提案，并沿用 pending-store-failed 审计", async () => {
    const inner = createMemoryHost();
    let rejectNext = false;
    const host = {
      ...inner,
      storage: new Proxy(inner.storage, {
        get(target, key, receiver) {
          if (key === "commit" || key === "commitBatch") {
            const write = Reflect.get(target, key, receiver) as (...input: never[]) => Promise<unknown>;
            return async (...args: never[]) => {
              if (rejectNext) {
                throw Object.assign(new Error("required commit rejected"), { code: "STORAGE_CONFLICT" });
              }
              return write.apply(target, args);
            };
          }
          const value = Reflect.get(target, key, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
    };
    const runtime = await openForInspection({
      app: APP,
      host,
      rules: [{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    rejectNext = true;
    const rejectedAt = await runtime.readClock();
    expect(
      (
        await asyncFailure(() =>
          effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-prepare-reject" }, rejectedAt),
        )
      ).code,
    ).toBe("STORAGE_CONFLICT");
    expect(runtime.effects.find("fp-prepare-reject")).toBeUndefined();
    expect(runtime.ledgerFailures).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "pending-store-failed" })]),
    );
    rejectNext = false;
    const next = await effectOwner(runtime).prepare({ ...PROPOSAL, inputFingerprint: "fp-prepare-ok" }, await runtime.readClock());
    expect(next.state).toBe("awaiting-approval");
    await runtime.shutdown();
  });
});

describe("恢复查询", () => {
  it("无存储同进程模式也返回已有取消事实，且不把结束等待装回可回答集合", async () => {
    let n = 0;
    const chain = createEffectChain({
      newId: () => `mem${(n += 1)}`,
      rules: [{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }],
      posture: resolvePosture({ sandbox: "workspace-write" }),
    });
    const effect = await chain.prepare(
      { ...PROPOSAL, inputFingerprint: "fp-memory-cancel", origin: { session: "s-memory" } },
      { wallTimeMs: 10, monotonicMs: 10 },
    );
    const pendingRef = effect.pending!.ref;
    await chain.pendings.cancel(pendingRef);
    const report = await chain.readRecovery();
    expect(report.unavailable).toEqual([]);
    expect(report.effects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ref: effect.ref,
          state: "cancelled",
          preparedAtMs: 10,
          proposal: expect.objectContaining({ origin: { session: "s-memory" } }),
          pending: expect.objectContaining({
            ref: pendingRef,
            state: "cancelled",
            origin: { session: "s-memory" },
            preparedAtMs: 10,
          }),
        }),
      ]),
    );
    const recovered = report.effects[0];
    if (recovered?.proposal.subject.what === "path") {
      (recovered.proposal.subject.segments as string[]).push("mutated");
    }
    expect(chain.get(effect.ref)?.proposal.subject).toEqual({
      what: "path",
      segments: ["src", "a.ts"],
    });
    expect(chain.pendings.get(pendingRef)?.state).toBe("cancelled");
    expect(
      (await asyncFailure(() =>
        chain.pendings.answer(pendingRef, { kind: "effect-approval", answer: "allow" }, { wallTimeMs: 11, monotonicMs: 11 }),
      )).code,
    ).toBe("PENDING_ALREADY_SETTLED");
    let ran = 0;
    expect(
      (
        await asyncFailure(() =>
          chain.dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }),
        )
      ).code,
    ).toBe("EFFECT_NOT_AUTHORIZED");
    expect(ran).toBe(0);
  });
});
