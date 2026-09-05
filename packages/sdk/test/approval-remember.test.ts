import { describe, expect, it } from "vitest";
import { createRuntime, narrowestMatch, type PolicySubject } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const A_TS: PolicySubject = { what: "path", segments: ["src", "a.ts"] };
const B_TS: PolicySubject = { what: "path", segments: ["src", "b.ts"] };

async function asking() {
  return createRuntime({
    app: APP,
    host: createMemoryHost(),
    rules: [{ source: "user", effect: "ask", match: { what: "path", under: ["src"] } }],
    posture: { sandbox: "workspace-write" },
  });
}

function propose(subject: PolicySubject, fingerprint: string) {
  return { kind: "mutate-local" as const, subject, summary: "write", inputFingerprint: fingerprint };
}

describe("批准写回", () => {
  it("人点允许并说「记下来」之后，同一笔同类的不再问", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();

    const first = runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    expect(first.decision.outcome).toBe("ask");

    const outcome = runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "session" } },
      now,
    );
    runtime.effects.settle(first.ref, outcome.authorized, outcome.remember);

    // 同一个目标再来一笔（换指纹，所以是新的一笔）——这次不问了。
    const again = runtime.effects.prepare(propose(A_TS, "fp-2"), now);
    expect(again.decision.outcome).toBe("allow");
    expect(again.decision.source).toBe("runtime");
  });

  it("默认取**最窄**的那条：批了 `a.ts` 不等于批了 `b.ts`", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();
    const first = runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    const outcome = runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "session" } },
      now,
    );
    runtime.effects.settle(first.ref, outcome.authorized, outcome.remember);

    // 人点的是「这一次可以」。放宽成「这个目录都可以」得是人自己再说一次。
    expect(runtime.effects.prepare(propose(B_TS, "fp-b"), now).decision.outcome).toBe("ask");
    expect(narrowestMatch(A_TS)).toEqual({ what: "path", under: ["src", "a.ts"] });
  });

  it("人可以点名放宽到一整个目录", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();
    const first = runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    const outcome = runtime.effects.pendings.answer(
      first.pending!.ref,
      {
        kind: "effect-approval",
        answer: "allow",
        remember: { scope: "user", match: { what: "path", under: ["src"] } },
      },
      now,
    );
    runtime.effects.settle(first.ref, outcome.authorized, outcome.remember);
    expect(runtime.effects.prepare(propose(B_TS, "fp-b"), now).decision.outcome).toBe("allow");
  });

  it("没说「记下来」就不记：下一笔照样问", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();
    const first = runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    const outcome = runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow" },
      now,
    );
    expect(outcome.remember).toBeUndefined();
    runtime.effects.settle(first.ref, outcome.authorized, outcome.remember);
    expect(runtime.effects.prepare(propose(A_TS, "fp-2"), now).decision.outcome).toBe("ask");
  });

  it("拒绝、稍后、调整都不写回——那不是一次授权", async () => {
    for (const answer of ["deny", "later"] as const) {
      const runtime = await asking();
      const now = await runtime.readClock();
      const first = runtime.effects.prepare(propose(A_TS, "fp-1"), now);
      const outcome = runtime.effects.pendings.answer(
        first.pending!.ref,
        { kind: "effect-approval", answer, remember: { scope: "session" } },
        now,
      );
      // 一次犹豫不该变成一条长期许可。
      expect(outcome.authorized).toBe(false);
      expect(outcome.remember).toBeUndefined();
      runtime.effects.settle(first.ref, outcome.authorized, outcome.remember);
      expect(runtime.effects.prepare(propose(A_TS, "fp-2"), now).decision.outcome).toBe("ask");
    }
  });

  it("写回压不过组织地板", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: [
        { source: "org", effect: "deny", match: { what: "path", under: ["src", "a.ts"] } },
        { source: "user", effect: "ask", match: { what: "path", under: ["src"] } },
      ],
      posture: { sandbox: "workspace-write" },
    });
    const now = await runtime.readClock();
    // 组织拒了，压根不会走到问人那一步。
    expect(runtime.effects.prepare(propose(A_TS, "fp-1"), now).decision.reason).toBe("floor-deny");

    // 就算硬塞一条写回进去，地板照样赢——人能免掉的只是被问，不是被拦。
    runtime.effects.remember({
      source: "user",
      effect: "approved",
      match: { what: "path", under: ["src", "a.ts"] },
    });
    const after = runtime.effects.prepare(propose(A_TS, "fp-2"), now);
    expect(after.decision.reason).toBe("floor-deny");
  });

  it("写回只写「人批过的」那一档，写拒绝或普通允许都要失败", async () => {
    const runtime = await asking();
    for (const effect of ["deny", "ask", "allow", "hard-deny"] as const) {
      expect(() =>
        runtime.effects.remember({
          source: "user",
          effect,
          match: { what: "path", under: ["src"] },
        }),
      ).toThrowError(/Only a standing approval can be remembered/);
    }
  });

  it("App 拿得到这次运行批出来的规则，好落盘到 user / project", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();
    expect(runtime.effects.remembered()).toEqual([]);

    const first = runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    const outcome = runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "project" } },
      now,
    );
    runtime.effects.settle(first.ref, outcome.authorized, outcome.remember);

    const learned = runtime.effects.remembered();
    expect(learned).toHaveLength(1);
    // 记到 project 就标 project——App 靠这个知道该写进哪一层。
    expect(learned[0]?.source).toBe("project");
    expect(learned[0]?.match).toEqual({ what: "path", under: ["src", "a.ts"] });
  });
});
