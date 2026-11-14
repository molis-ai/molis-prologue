import { describe, expect, it } from "vitest";
import {
  createRuntime,
  expandPosturePreset,
  type PolicySubject,
  type PrologueError,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const command = (executable: string, ...argv: string[]): PolicySubject => ({
  what: "command",
  executable,
  argv,
});

/**
 * 人在界面上点的是「严格 / 自动 / 危险」，不是
 * 「`workspace-write` × `on-request` × 一串规则」。
 *
 * **名字这一层不另建计算器**——它只展开成已有那几档，然后照原路走。
 */
describe("姿态命名预设", () => {
  it("三个名字各展开成已有那几档的组合", () => {
    expect(expandPosturePreset("strict").posture).toEqual({
      sandbox: "read-only",
      approval: "untrusted",
      network: false,
    });
    expect(expandPosturePreset("auto").posture).toEqual({
      sandbox: "workspace-write",
      approval: "on-request",
      // **自动档默认仍无网**：要出网得显式开。
      network: false,
    });
    expect(expandPosturePreset("dangerous").posture.sandbox).toBe("danger-full-access");
  });

  it("名字是起点不是天花板：拧一个旋钮不用放弃这个名字", () => {
    const opened = expandPosturePreset("auto", { network: true });
    expect(opened.posture.network).toBe(true);
    // 没说的那几档还是这个名字的。
    expect(opened.posture.sandbox).toBe("workspace-write");
    expect(opened.posture.approval).toBe("on-request");
  });

  it("写 `undefined` 是「我没意见」，不是「这里不许有值」", () => {
    const kept = expandPosturePreset("auto", { network: undefined } as never);
    expect(kept.posture.network).toBe(false);
  });

  it("危险档不给一张空白通行证", () => {
    const mode = expandPosturePreset("dangerous").permissionMode;
    // 自动允许必须是**显式名单**。空名单什么也不放行。
    expect(mode).toEqual({ mode: "auto-allow", allow: [] });
  });

  it("不认识的名字要失败，不静默回落到某一档", () => {
    let failure: PrologueError | undefined;
    try {
      expandPosturePreset("yolo" as never);
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("RUNTIME_OPTIONS_INVALID");
  });
});

describe("预设接在 createRuntime 上", () => {
  async function ready(preset: "strict" | "auto" | "dangerous") {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posturePreset: preset,
    });
    const now = await runtime.readClock();
    return {
      runtime,
      ask: (subject: PolicySubject) =>
        runtime.effects.evaluate({
          kind: "mutate-external",
          subject,
          summary: "x",
          inputFingerprint: `fp-${Math.random()}`,
        }),
      now,
    };
  }

  it("严格档：什么都问", async () => {
    const { ask } = await ready("strict");
    // 「默认都问」那个模式真的展开了——不是只改了姿态两个字段。
    expect(ask(command("echo")).outcome).toBe("ask");
    expect(ask(command("echo")).source).toBe("runtime");
  });

  it("自动档：越界才问", async () => {
    const { ask, runtime } = await ready("auto");
    const localWrite = runtime.effects.evaluate({
      kind: "mutate-local",
      subject: { what: "path", segments: ["src", "a.ts"] },
      summary: "x",
      inputFingerprint: "fp-local",
    });
    // 根内改动不问；跑命令是越界，要问。
    expect(localWrite.outcome).toBe("allow");
    expect(ask(command("echo")).outcome).toBe("ask");
  });

  it("危险档仍受硬拒绝约束——它不是「什么都行」", async () => {
    const { ask } = await ready("dangerous");
    // `never` 把询问变成拒绝，**变不出允许**：这一档快，不是宽。
    expect(ask(command("rm", "-rf", "/")).reason).toBe("hard-deny");
  });

  it("显式给的 `posture` / `permissionMode` 盖掉展开出来的那一份", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posturePreset: "strict",
      // 严格档展开是「都问」，这里明说自动允许 echo。
      permissionMode: { mode: "auto-allow", allow: [{ what: "command", executable: "echo" }] },
    });
    const decision = runtime.effects.evaluate({
      kind: "mutate-external",
      subject: command("echo"),
      summary: "x",
      inputFingerprint: "fp-over",
    });
    expect(decision.outcome).toBe("allow");
  });

  it("预设展开后的沙箱档真的下发给 Host，而不是只看 JS 那份", async () => {
    const inner = createMemoryHost();
    const declared: string[] = [];
    const host = {
      ...inner,
      async declareSandbox(input: Parameters<typeof inner.declareSandbox>[0]): Promise<void> {
        declared.push(input.posture);
        await inner.declareSandbox(input);
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posturePreset: "dangerous",
    });
    try {
      expect(declared).toEqual(["danger-full-access"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("非法组合仍在创建时拒——那道判据只有一处", async () => {
    let failure: PrologueError | undefined;
    try {
      await createRuntime({
        app: APP,
        host: createMemoryHost(),
        // 「几乎不问」叠在只读沙箱上是非法的。名字之上拧出来的也要拒。
        posturePreset: "dangerous",
        posture: { sandbox: "read-only" },
      });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure).toBeDefined();
  });
});
