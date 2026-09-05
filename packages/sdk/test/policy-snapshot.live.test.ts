import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PolicyRule, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;
let project: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "snap-store-"));
  project = mkdtempSync(join(tmpdir(), "snap-proj-"));
});
afterEach(() => {
  for (const dir of [store, project]) rmSync(dir, { recursive: true, force: true });
});

const ALLOW_LOCAL: PolicyRule = {
  source: "user",
  effect: "allow",
  kinds: ["mutate-local"],
};

async function ready(rules: readonly PolicyRule[] = []): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules,
  });
}

async function start(runtime: Runtime) {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: `snap-${Math.random()}`.replace(".", "-"), mode: "plan" },
  });
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("权限快照", () => {
  it("一次 Run 拿到一份**可寻址的**快照，带生效的规则和档位", async () => {
    const runtime = await ready([ALLOW_LOCAL]);
    const { policy } = await start(runtime);
    expect(policy.ref.id).toBe(policy.fingerprint);
    expect(policy.rules).toHaveLength(1);
    expect(policy.posture.sandbox).toBe("workspace-write");
    expect(policy.takenAtMs).toBeGreaterThan(0);
  }, 20_000);

  it("**同样的规则同样的档位给同样的指纹**", async () => {
    // 两次 Run 批的是不是同一份，比一下就知道。
    const runtime = await ready([ALLOW_LOCAL]);
    const one = await start(runtime);
    const two = await start(runtime);
    expect(two.policy.fingerprint).toBe(one.policy.fingerprint);
  }, 20_000);

  it("规则不一样，指纹就不一样", async () => {
    const loose = await ready([ALLOW_LOCAL]);
    const strict = await ready([]);
    const one = await start(loose);
    const two = await start(strict);
    expect(two.policy.fingerprint).not.toBe(one.policy.fingerprint);
  }, 20_000);

  it("**档位收窄了，快照跟着变**", async () => {
    // 快照记的是「真正生效的」，不是「配置里写的」。
    const runtime = await ready([ALLOW_LOCAL]);
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const wide = await start(runtime);
    const narrow = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: {
        idempotencyKey: `narrow-${Math.random()}`.replace(".", "-"),
        mode: "plan",
        sandbox: "read-only",
      },
    });
    expect(narrow.policy.posture.sandbox).toBe("read-only");
    expect(narrow.policy.fingerprint).not.toBe(wide.policy.fingerprint);
  }, 20_000);

  it("**重启后按引用取回的内容和当时一致**", async () => {
    const first = await ready([ALLOW_LOCAL]);
    const { policy } = await start(first);

    // 换一个 Runtime，同一个落盘位置。
    const second = await ready([]);
    const back = await second.loadPolicySnapshot(policy.ref.id);
    expect(back.fingerprint).toBe(policy.fingerprint);
    expect(back.rules).toEqual(policy.rules);
    expect(back.posture).toEqual(policy.posture);
    // 新 Runtime 的规则变了，取回来的**还是当时那份**。
    expect(back.rules).toHaveLength(1);
  }, 20_000);

  it("**取不到就是取不到**，不返回一份空的", async () => {
    // 一份空快照看起来像「当时什么都没批」，而实际上是记录丢了。
    const runtime = await ready();
    expect((await failure(() => runtime.loadPolicySnapshot("nope"))).code).toBe(
      "POLICY_SNAPSHOT_NOT_FOUND",
    );
  });

  it("快照是**冻住的**：改不了", async () => {
    const runtime = await ready([ALLOW_LOCAL]);
    const { policy } = await start(runtime);
    expect(Object.isFrozen(policy)).toBe(true);
    expect(Object.isFrozen(policy.rules)).toBe(true);
    expect(Object.isFrozen(policy.posture)).toBe(true);
  }, 20_000);
});
