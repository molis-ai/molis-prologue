import { describe, expect, it } from "vitest";
import { createRuntime, type PolicySubject, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SUBJECT: PolicySubject = { what: "path", segments: ["src", "a.ts"] };

async function ready() {
  const host = createMemoryHost();
  const runtime = await createRuntime({
    app: APP,
    host,
    rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }],
    posture: { sandbox: "workspace-write" },
  });
  return { host, runtime, now: await runtime.readClock() };
}

function propose(fingerprint: string) {
  return {
    kind: "mutate-local" as const,
    subject: SUBJECT,
    summary: "write a.ts",
    inputFingerprint: fingerprint,
  };
}

/** 一次「结果未知」的失败。 */
const uncertain = () => {
  const error = new Error("the write may or may not have landed") as Error & { code: string };
  error.code = "EFFECT_RECONCILE_REQUIRED";
  return error;
};

/**
 * 结果未知的那一笔**只能凭证明收口**，而真值来源是 Host。
 *
 * JS 侧那个计数器是本进程的记忆——崩溃就没了，所以它答不出
 * 「字节到底上路没有」。
 */
describe("对账凭证明收口", () => {
  it("结果未知就进对账，不自动再做", async () => {
    const { runtime, now } = await ready();
    const effect = runtime.effects.prepare(propose("fp-unknown"), now);
    let ran = 0;
    let failure: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          ran += 1;
          throw uncertain();
        },
      });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(runtime.effects.get(effect.ref)?.state).toBe("reconcile-required");
    // **只跑过一次。** 未知不等于可以再来一次。
    expect(ran).toBe(1);
  });

  it("问 Host 得到 `unknown`——不是「我这边没记录所以大概没发出」", async () => {
    const { runtime, now } = await ready();
    const effect = runtime.effects.prepare(propose("fp-ask"), now);
    await runtime.effects
      .dispatch(effect.ref, { recheck: () => true, run: async () => void (() => { throw uncertain(); })() })
      .catch(() => undefined);
    const asked = await runtime.effects.inspectDispatch(effect.ref);
    // Host 开了这一笔但没等到收口 —— 就是 `unknown`。
    expect(asked.state).toBe("unknown");
    expect(asked.ok).toBeUndefined();
  });

  it("无效证明收不了口——继续对账", async () => {
    const { runtime, now } = await ready();
    const effect = runtime.effects.prepare(propose("fp-bogus"), now);
    await runtime.effects
      .dispatch(effect.ref, { recheck: () => true, run: async () => { throw uncertain(); } })
      .catch(() => undefined);

    const still = await runtime.effects.reconcile(effect.ref, {
      kind: "host-receipt",
      receiptId: "receipt-from-somewhere-else",
    });
    // **交了个东西过来不等于收了口。**
    expect(still.state).toBe("reconcile-required");

    const blank = await runtime.effects.reconcile(effect.ref, {
      kind: "known-not-happened",
      why: "  ",
    });
    expect(blank.state).toBe("reconcile-required");
  });

  it("「已知没发生」的证明把它收成失败", async () => {
    const { runtime, now } = await ready();
    const effect = runtime.effects.prepare(propose("fp-not"), now);
    await runtime.effects
      .dispatch(effect.ref, { recheck: () => true, run: async () => { throw uncertain(); } })
      .catch(() => undefined);

    const settled = await runtime.effects.reconcile(effect.ref, {
      kind: "known-not-happened",
      why: "the target file still holds the old bytes",
    });
    expect(settled.state).toBe("failed");
  });

  it("只有对账中的那一笔能收口", async () => {
    const { runtime, now } = await ready();
    const effect = runtime.effects.prepare(propose("fp-fine"), now);
    await runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => {} });
    expect(runtime.effects.get(effect.ref)?.state).toBe("completed");

    let failure: PrologueError | undefined;
    try {
      await runtime.effects.reconcile(effect.ref, { kind: "known-not-happened", why: "nope" });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    // 一笔已经成了的动作不许被一份「没发生」的证明改写。
    expect(failure?.code).toBe("EFFECT_RECONCILE_REQUIRED");
  });

  it("栅栏的真值在 Host：同一指纹换一笔动作也过不去", async () => {
    const { runtime, now } = await ready();
    const first = runtime.effects.prepare(propose("fp-shared"), now);
    await runtime.effects.dispatch(first.ref, { recheck: () => true, run: async () => {} });

    // 换一个 Effect，但**同一个内容指纹**——Host 那道栅栏认指纹。
    const again = runtime.effects.prepare(propose("fp-shared"), now);
    let failure: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(again.ref, { recheck: () => true, run: async () => {} });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    // 同一键同内容会回原来那一笔，所以这里是「已经用掉了名额」。
    expect(failure?.code).toBe("EFFECT_ALREADY_DISPATCHED");
  });
});
