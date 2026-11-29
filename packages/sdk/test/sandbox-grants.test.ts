import { describe, expect, it } from "vitest";
import { createRuntime, freezeRules, type CommandReview, type ExactRef, type ModelEvent, type PolicyRule, type Posture, type PrologueError, type Runtime, type SandboxGrants } from "../src/index.js";
import { dryRun } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ASKING: Posture = { sandbox: "workspace-write", approval: "on-request", network: false };
const RM = { what: "command" as const, executable: "pytest" };
const subject = { what: "command" as const, executable: "pytest", argv: ["-q"] };
const READ_NPMRC: SandboxGrants = { paths: [{ path: "/home/me/.npmrc", access: "read" }] };
const NETWORK: SandboxGrants = { network: true };

function outcome(rules: readonly PolicyRule[], grants: SandboxGrants | undefined, posture = ASKING) {
  return dryRun(
    freezeRules(rules),
    { kind: "mutate-external", subject, ...(grants === undefined ? {} : { grants }) },
    posture,
  );
}

/**
 * 一条按命令写的允许说的是「沙箱里已有的那些」，不是「外加这几条路径 / 这次出网」。
 * 和逃出沙箱同一条理，但它是**另一件事**：命令仍在沙箱里。人批过、要求记住的同一主体
 * 是已有授权，排在这一问前面。
 */
describe("沙箱内点名多要的：没人批过才再问", () => {
  it("站着的批准先于点名多要生效——「记住允许」命中，不再重弹", () => {
    const remembered: PolicyRule[] = [{ source: "user", effect: "approved", match: RM }];
    expect(outcome(remembered, undefined).reason).toBe("standing-approval");
    expect(outcome(remembered, READ_NPMRC)).toMatchObject({ outcome: "allow", reason: "standing-approval" });
  });

  it("没人批过时问一次，理由是 sandbox-grant 而不是 escalation", () => {
    const asked = outcome([], READ_NPMRC);
    expect(asked.outcome).toBe("ask");
    expect(asked.reason).toBe("sandbox-grant");
    expect(asked.why).toContain("read /home/me/.npmrc");
    expect(asked.why).not.toContain("outside the sandbox");
  });

  it("一条明确的允许也盖不过它", () => {
    const allowed: PolicyRule[] = [{ source: "user", effect: "allow", match: RM }];
    expect(outcome(allowed, undefined).outcome).toBe("allow");
    expect(outcome(allowed, NETWORK).outcome).toBe("ask");
    expect(outcome(allowed, NETWORK).why).toContain("network");
  });

  it("但拒绝照样拒——点名问不出一条出路", () => {
    for (const effect of ["hard-deny", "deny"] as const) {
      const denied: PolicyRule[] = [
        { source: "org", effect, match: RM },
        { source: "user", effect: "approved", match: RM },
      ];
      expect(outcome(denied, READ_NPMRC).outcome).toBe("deny");
    }
  });

  it("「几乎不问」档下，没人批过的档位外点名直接拒，不是静默放行", () => {
    // 全开沙箱但显式关网：网络就是档位里没有的那一样。
    const never: Posture = { sandbox: "danger-full-access", approval: "never", network: false };
    const allowed: PolicyRule[] = [{ source: "user", effect: "allow", match: RM }];
    expect(outcome(allowed, NETWORK, never).outcome).toBe("deny");
    expect(outcome(allowed, NETWORK, never).reason).toBe("posture-never-denies");
  });

  it("点名要的已经在冻住的档位里就不算多要：照原路走", () => {
    const allowed: PolicyRule[] = [{ source: "user", effect: "allow", match: RM }];
    // 全开档：路径没有边界、网络已开——两样都在档位里。
    const open: Posture = { sandbox: "danger-full-access", approval: "on-request", network: true };
    expect(outcome(allowed, { ...READ_NPMRC, network: true }, open).reason).toBe("rule-allow");
    // 工作区可写但已开网：只要网络不算多要；要路径就还是多要。
    const wired: Posture = { sandbox: "workspace-write", approval: "on-request", network: true };
    expect(outcome(allowed, NETWORK, wired).reason).toBe("rule-allow");
    expect(outcome(allowed, { ...READ_NPMRC, network: true }, wired).reason).toBe("sandbox-grant");
    expect(outcome(allowed, { ...READ_NPMRC, network: true }, wired).why).not.toContain("network");
  });
});

describe("准备时的形状与指纹", () => {
  async function ready() {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "approved", match: RM }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    return { runtime, mutator: runtime.createMutator({ rootRef: grant.ref, mode: "build" }) };
  }

  it("带点名的是另一笔：指纹和沙箱内、沙箱外都不同；顺序和重复不改指纹", async () => {
    const { mutator } = await ready();
    const plain = mutator.prepareCommand({ executable: "pytest", argv: ["-q"] });
    const outside = mutator.prepareCommand({ executable: "pytest", argv: ["-q"], escalate: true });
    const named = mutator.prepareCommand({
      executable: "pytest",
      argv: ["-q"],
      grants: { paths: [{ path: "/b", access: "read" }, { path: "/a", access: "write" }] },
    });
    const reordered = mutator.prepareCommand({
      executable: "pytest",
      argv: ["-q"],
      grants: {
        paths: [
          { path: "/a/", access: "read" },
          { path: "/b", access: "read" },
          { path: "/a/./x/..", access: "write" },
        ],
      },
    });
    expect(named.fingerprint).not.toBe(plain.fingerprint);
    expect(named.fingerprint).not.toBe(outside.fingerprint);
    expect(reordered.fingerprint).toBe(named.fingerprint);
    // 正规化：排好序、去重、同一条路径取更宽的那档。
    expect(named.grants).toEqual({ paths: [{ path: "/a", access: "write" }, { path: "/b", access: "read" }] });
    expect(reordered.grants).toEqual(named.grants);
  });

  it("出沙箱和点名不能同给；相对路径、空声明、多余字段都拒，零准备", async () => {
    const { mutator } = await ready();
    const code = (fn: () => unknown): string => {
      try {
        fn();
      } catch (error) {
        return (error as PrologueError).code;
      }
      return "no error";
    };
    expect(code(() => mutator.prepareCommand({ executable: "pytest", escalate: true, grants: NETWORK }))).toBe(
      "COMMAND_DENIED",
    );
    expect(
      code(() => mutator.prepareCommand({ executable: "pytest", grants: { paths: [{ path: "../.ssh", access: "read" }] } })),
    ).toBe("COMMAND_DENIED");
    expect(code(() => mutator.prepareCommand({ executable: "pytest", grants: {} }))).toBe("COMMAND_DENIED");
    expect(code(() => mutator.prepareCommand({ executable: "pytest", grants: { network: false } }))).toBe(
      "COMMAND_DENIED",
    );
    expect(
      code(() =>
        mutator.prepareCommand({ executable: "pytest", grants: { escalate: true } as unknown as SandboxGrants }),
      ),
    ).toBe("COMMAND_DENIED");
    expect(
      code(() =>
        mutator.prepareCommand({
          executable: "pytest",
          grants: { paths: [{ path: "/x", access: "execute" }] } as unknown as SandboxGrants,
        }),
      ),
    ).toBe("COMMAND_DENIED");
  });

  it("重启之后提案上的点名还在", async () => {
    const host = createMemoryHost();
    const boot = () =>
      createRuntime({
        app: APP,
        host,
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: RM }],
      });
    const first = await boot();
    const opened = await first.effects.prepare(
      { kind: "mutate-external", subject, grants: READ_NPMRC, summary: "pytest -q (+ read /home/me/.npmrc)", inputFingerprint: "fp-grants" },
      await first.readClock(),
    );
    expect(opened.state).toBe("awaiting-approval");
    expect(opened.decision.reason).toBe("sandbox-grant");
    await first.shutdown();

    const second = await boot();
    await second.restorePendings();
    const back = second.effects.get(opened.ref);
    expect(back?.proposal.grants).toEqual(READ_NPMRC);
    expect(back?.decision.reason).toBe("sandbox-grant");
  });
});

/* ---------- 经 run-command 走完整条：模型点名 → 问人 → 点头 → Host 收到同一份 ---------- */

function callTool(id: string, name: string, input: Readonly<Record<string, unknown>>) {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        input,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}
const say = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

async function publishedText(runtime: Runtime, ref: ExactRef<"resource">): Promise<string> {
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) break;
  }
  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function until<T extends ModelEvent["type"]>(run: { subscribe: (fn: (event: ModelEvent) => void) => void }, type: T) {
  return new Promise<Extract<ModelEvent, { type: T }>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${type} within 4s`)), 4_000);
    run.subscribe((event) => {
      if (event.type === type) {
        clearTimeout(timer);
        resolve(event as Extract<ModelEvent, { type: T }>);
      }
    });
  });
}

async function agentRun(input: {
  readonly grants: unknown;
  readonly posture?: Posture;
  readonly rules?: readonly PolicyRule[];
}) {
  const inner = createMemoryHost({
    network: { model: true },
    script: {
      turns: [
        callTool("c1", "run-command", { executable: "pytest", argv: ["-q"], grants: input.grants }),
        say("done"),
      ],
    },
    files: { "a.ts": "export const a = 1;\n" },
    commands: { pytest: { exitCode: 0, stdout: "1 passed\n" } },
  });
  const dispatched: (SandboxGrants | undefined)[] = [];
  const host = {
    ...inner,
    runCommand: async (request: Parameters<typeof inner.runCommand>[0]) => {
      dispatched.push(request.grants);
      return inner.runCommand(request);
    },
  };
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: input.posture ?? { sandbox: "workspace-write" },
    rules: input.rules ?? [{ source: "user", effect: "allow", match: RM }],
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "run it" }],
    },
    agent: { idempotencyKey: `grants-${Math.random()}`, mode: "build" },
  });
  run.subscribe((event) => seen.push(event));
  return { runtime, run, seen, dispatched };
}

describe("模型经 run-command 点名", () => {
  it("一条 allow 规则下：点了名就问人，人看到的和 Host 收到的一字不差", async () => {
    const { runtime, run, seen, dispatched } = await agentRun({
      grants: { paths: [{ path: "/home/me/.npmrc", access: "read" }], network: true },
    });
    const awaiting = await until(run, "awaiting-approval");
    expect(dispatched).toHaveLength(0);
    const pending = runtime.effects.pendings.get(awaiting.pendingRef);
    expect(pending?.why).toContain("read /home/me/.npmrc");
    expect(pending?.why).toContain("network");
    const effect = runtime.effects.get(awaiting.effectRef);
    expect(effect?.decision.reason).toBe("sandbox-grant");
    expect(effect?.proposal.summary).toBe("pytest -q (+ read /home/me/.npmrc, network)");
    const review = JSON.parse(await publishedText(runtime, effect!.proposal.reviewRef!)) as CommandReview;
    expect(review.escalate).toBe(false);
    expect(review.grants).toEqual({ paths: [{ path: "/home/me/.npmrc", access: "read" }], network: true });

    const done = until(run, "completed");
    await runtime.effects.pendings.answer(awaiting.pendingRef, { kind: "effect-approval", answer: "allow" }, await runtime.readClock());
    await done;
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]).toEqual(review.grants);
    expect(seen.some((one) => one.type === "tool-result" && one.outcome === "returned")).toBe(true);
    await runtime.shutdown();
  });

  it("坏声明在准备那一步就拒：账上零动作、零派出，模型收到的是一条失败", async () => {
    const { runtime, run, seen, dispatched } = await agentRun({
      grants: { paths: [{ path: "relative/.npmrc", access: "read" }] },
    });
    await until(run, "completed");
    expect(dispatched).toHaveLength(0);
    expect(seen.some((one) => one.type === "awaiting-approval")).toBe(false);
    const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
    expect(result.outcome).toBe("failed");
    expect(result.errorCode).toBe("COMMAND_DENIED");
    expect(result.text).toContain("absolute path");
    await runtime.shutdown();
  });

  it("「几乎不问」档下档位外的点名是拒绝：零派出", async () => {
    const { runtime, run, seen, dispatched } = await agentRun({
      grants: { network: true },
      posture: { sandbox: "danger-full-access", approval: "never", network: false },
      rules: [{ source: "user", effect: "allow", match: RM }],
    });
    await until(run, "completed");
    expect(dispatched).toHaveLength(0);
    const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
    expect(result.outcome).toBe("failed");
    expect(result.errorCode).toBe("EFFECT_NOT_AUTHORIZED");
    await runtime.shutdown();
  });
});
