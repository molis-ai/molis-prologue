import { describe, expect, it } from "vitest";
import { createRuntime, narrowestMatch, type PolicySubject, type RuleMatcher } from "../src/index.js";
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
  return { kind: "local_write" as const, subject, summary: "write", inputFingerprint: fingerprint };
}

describe("批准写回", () => {
  it("人点允许并说「记下来」之后，同一笔同类的不再问", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();

    const first = await runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    expect(first.decision.outcome).toBe("ask");

    const outcome = await runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "session" } },
      now,
    );
    expect(outcome.authorized).toBe(true);

    // 同一个目标再来一笔（换指纹，所以是新的一笔）——这次不问了。
    const again = await runtime.effects.prepare(propose(A_TS, "fp-2"), now);
    expect(again.decision.outcome).toBe("allow");
    expect(again.decision.source).toBe("runtime");
  });

  it("默认取**最窄**的那条：批了 `a.ts` 不等于批了 `b.ts`", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();
    const first = await runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    const outcome = await runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "session" } },
      now,
    );
    expect(outcome.authorized).toBe(true);

    // 人点的是「这一次可以」。放宽成「这个目录都可以」得是人自己再说一次。
    expect((await runtime.effects.prepare(propose(B_TS, "fp-b"), now)).decision.outcome).toBe("ask");
    expect(narrowestMatch(A_TS)).toEqual({ what: "path", under: ["src", "a.ts"] });
  });

  it("人可以点名放宽到一整个目录", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();
    const first = await runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    const outcome = await runtime.effects.pendings.answer(
      first.pending!.ref,
      {
        kind: "effect-approval",
        answer: "allow",
        remember: { scope: "user", match: { what: "path", under: ["src"] } },
      },
      now,
    );
    expect(outcome.authorized).toBe(true);
    expect((await runtime.effects.prepare(propose(B_TS, "fp-b"), now)).decision.outcome).toBe("allow");
  });

  it("没说「记下来」就不记：下一笔照样问", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();
    const first = await runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    const outcome = await runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow" },
      now,
    );
    expect(outcome.remember).toBeUndefined();
    expect((await runtime.effects.prepare(propose(A_TS, "fp-2"), now)).decision.outcome).toBe("ask");
  });

  it("拒绝、稍后、调整都不写回——那不是一次授权", async () => {
    for (const answer of ["deny", "later"] as const) {
      const runtime = await asking();
      const now = await runtime.readClock();
      const first = await runtime.effects.prepare(propose(A_TS, "fp-1"), now);
      const outcome = await runtime.effects.pendings.answer(
        first.pending!.ref,
        { kind: "effect-approval", answer, remember: { scope: "session" } },
        now,
      );
      // 一次犹豫不该变成一条长期许可。
      expect(outcome.authorized).toBe(false);
      expect(outcome.remember).toBeUndefined();
      expect((await runtime.effects.prepare(propose(A_TS, "fp-2"), now)).decision.outcome).toBe("ask");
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
    expect((await runtime.effects.prepare(propose(A_TS, "fp-1"), now)).decision.reason).toBe("floor-deny");

    // 就算硬塞一条写回进去，地板照样赢——人能免掉的只是被问，不是被拦。
    runtime.effects.remember({
      source: "user",
      effect: "allow", standing: true,
      match: { what: "path", under: ["src", "a.ts"] },
    });
    const after = await runtime.effects.prepare(propose(A_TS, "fp-2"), now);
    expect(after.decision.reason).toBe("floor-deny");
  });

  it("写回只写「人批过的」那一档，写拒绝或普通允许都要失败", async () => {
    const runtime = await asking();
    for (const rule of [{ effect: "deny" }, { effect: "ask" }, { effect: "allow" }, { effect: "deny", floor: true }] as const) {
      expect(() =>
        runtime.effects.remember({
          source: "user",
          ...rule,
          match: { what: "path", under: ["src"] },
        }),
      ).toThrowError(/Only a standing approval can be remembered/);
    }
  });

  it("App 拿得到这次运行批出来的规则，好落盘到 user / project", async () => {
    const runtime = await asking();
    const now = await runtime.readClock();
    expect(runtime.effects.remembered()).toEqual([]);

    const first = await runtime.effects.prepare(propose(A_TS, "fp-1"), now);
    const outcome = await runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "project" } },
      now,
    );
    expect(outcome.authorized).toBe(true);

    const learned = runtime.effects.remembered();
    expect(learned).toHaveLength(1);
    // 记到 project 就标 project——App 靠这个知道该写进哪一层。
    expect(learned[0]?.source).toBe("project");
    expect(learned[0]?.match).toEqual({ what: "path", under: ["src", "a.ts"] });
  });
});

describe("记住的允许：工具按名字，命令按整条 argv 作前缀", () => {
  async function askingExternal() {
    return createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "ask", kinds: ["exec", "external_send"] }],
      posture: { sandbox: "workspace-write" },
    });
  }

  function external(subject: PolicySubject, fingerprint: string) {
    return { kind: "external_send" as const, subject, summary: "run", inputFingerprint: fingerprint };
  }

  async function rememberedFrom(runtime: Awaited<ReturnType<typeof askingExternal>>, subject: PolicySubject, fingerprint: string, match?: RuleMatcher) {
    const now = await runtime.readClock();
    const first = await runtime.effects.prepare(external(subject, fingerprint), now);
    expect(first.decision.outcome).toBe("ask");
    await runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "session", ...(match === undefined ? {} : { match }) } },
      now,
    );
  }

  it("命令按整条 argv 作前缀记：只有末尾多加的参数照样命中", async () => {
    const runtime = await askingExternal();
    const now = await runtime.readClock();
    const npm = (argv: string[]): PolicySubject => ({ what: "command", executable: "npm", argv });
    await rememberedFrom(runtime, npm(["test"]), "fp-n1");
    expect(runtime.effects.remembered()[0]?.match).toEqual({ what: "command", executable: "npm", argvPrefix: ["test"] });
    expect((await runtime.effects.prepare(external(npm(["test", "--watch"]), "fp-n2"), now)).decision.reason).toBe("standing-approval");
  });

  it.each([
    [["publish", "--dry-run"], ["publish"]],
    [["clean", "-n"], ["clean", "-fdx"]],
    [["reset", "--soft", "HEAD~1"], ["reset", "--hard", "HEAD~1"]],
    [["push", "-u", "origin", "feat"], ["push", "--force", "origin", "main"]],
    [[".", "-name", "x"], [".", "-exec", "rm", "{}", ";"]],
  ])("批了 %j 不替人批 %j——一个开关就能把试跑变成真删", async (approvedArgv, laterArgv) => {
    const runtime = await askingExternal();
    const now = await runtime.readClock();
    const executable = approvedArgv[0] === "." ? "find" : approvedArgv[0] === "publish" ? "npm" : "git";
    await rememberedFrom(runtime, { what: "command", executable, argv: approvedArgv }, "fp-a");
    const later = await runtime.effects.prepare(external({ what: "command", executable, argv: laterArgv }, "fp-b"), now);
    expect(later.decision.outcome).toBe("ask");
  });

  it("人给的匹配器盖不住这一笔时，记下的是最窄的那条（连同类别），不是那条无关的规则", async () => {
    const runtime = await askingExternal();
    const commit: PolicySubject = { what: "command", executable: "git", argv: ["commit", "-m", "x"] };
    await rememberedFrom(runtime, commit, "fp-m1", { what: "command", executable: "rm" });
    const learned = runtime.effects.remembered()[0];
    expect(learned?.match).toEqual({ what: "command", executable: "git", argvPrefix: ["commit", "-m", "x"] });
    expect(learned?.kinds).toEqual(["external_send"]);
    const now = await runtime.readClock();
    expect((await runtime.effects.prepare(external({ what: "command", executable: "rm", argv: ["-rf", "build"] }, "fp-m2"), now)).decision.outcome).toBe("ask");
    // 盖得住的照收：人自己说的范围。
    const wider = await askingExternal();
    await rememberedFrom(wider, commit, "fp-m3", { what: "command", executable: "git", argvPrefix: ["commit"] });
    expect(wider.effects.remembered()[0]?.match).toEqual({ what: "command", executable: "git", argvPrefix: ["commit"] });
  });

  it("工具：多传一个可选参数不让记住的允许失效；别的工具照样问", async () => {
    const runtime = await askingExternal();
    const now = await runtime.readClock();
    const tool = (name: string, input: Readonly<Record<string, unknown>>): PolicySubject => ({ what: "tool", name, input: JSON.stringify(input) });
    const first = await runtime.effects.prepare(external(tool("post-note", { text: "hi" }), "fp-t1"), now);
    await runtime.effects.pendings.answer(
      first.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "session" } },
      now,
    );
    expect(narrowestMatch(tool("post-note", { text: "hi" }))).toEqual({ what: "tool", name: "post-note" });
    const again = await runtime.effects.prepare(external(tool("post-note", { text: "hi", pinned: true }), "fp-t2"), now);
    expect(again.decision).toMatchObject({ outcome: "allow", reason: "standing-approval" });
    expect((await runtime.effects.prepare(external(tool("delete-note", { id: "1" }), "fp-t3"), now)).decision.outcome).toBe("ask");
  });
});
