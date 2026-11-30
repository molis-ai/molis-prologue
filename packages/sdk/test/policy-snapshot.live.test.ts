import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createPrologueError,
  createRuntime,
  type PolicyRule,
  type PrologueError,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const ALLOW_LOCAL: PolicyRule = {
  source: "user",
  effect: "allow",
  kinds: ["local_write"],
};

const POLICY_KIND = `${APP.appId}~policy-snapshot`;

function isPolicySnapshotKind(kind: string): boolean {
  return kind === "policy-snapshot" || kind.endsWith("~policy-snapshot");
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

async function startOn(
  runtime: Runtime,
  rootPath: string,
  key: string,
): Promise<Awaited<ReturnType<Runtime["startAgentRun"]>>> {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: rootPath });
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
    agent: { idempotencyKey: key, mode: "plan" },
  });
}

describe("权限快照", () => {
  let store: string;
  let project: string;

  beforeEach(() => {
    store = mkdtempSync(join(tmpdir(), "snap-store-"));
    project = mkdtempSync(join(tmpdir(), "snap-proj-"));
  });
  afterEach(() => {
    for (const dir of [store, project]) rmSync(dir, { recursive: true, force: true });
  });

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
    return startOn(runtime, project, `snap-${Math.random()}`.replace(".", "-"));
  }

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

/**
 * MemoryHost 替身：用来制造 get/commit 真交错和存储故障。
 * 真实 Node 存储上的并发由主会话独立验证，这里不冒充那一档证据。
 */
describe("权限快照保存：同引用并发（MemoryHost 替身）", () => {
  async function memoryRuntime(input: {
    readonly probe?: MemoryHostPrepareProbe;
    readonly host?: ReturnType<typeof createMemoryHost>;
    readonly turns?: number;
  }): Promise<{
    readonly host: ReturnType<typeof createMemoryHost>;
    readonly runtime: Runtime;
  }> {
    const host =
      input.host ??
      createMemoryHost(
        {
          network: { model: true },
          script: {
            turns: Array.from({ length: input.turns ?? 2 }, (_, index) => says(`done-${index}`)),
          },
          files: { "a.ts": "export const a = 1;\n" },
        },
        input.probe,
      );
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [ALLOW_LOCAL],
    });
    return { host, runtime };
  }

  it("两次启动都看见缺失时仍共用一条可加载快照", async () => {
    const host = createMemoryHost({
      network: { model: true },
      script: { turns: [says("one"), says("two")] },
      files: { "a.ts": "export const a = 1;\n" },
    });
    const originalGet = host.storage.get.bind(host.storage);
    let waiting: Array<() => void> = [];
    let released = false;
    host.storage.get = async (input) => {
      if (!isPolicySnapshotKind(input.kind)) {
        return originalGet(input);
      }
      if (released) {
        return originalGet(input);
      }
      const held = await originalGet(input);
      if (held !== undefined) {
        return held;
      }
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
        if (waiting.length >= 2) {
          released = true;
          const ready = waiting;
          waiting = [];
          for (const release of ready) {
            release();
          }
        }
      });
      return undefined;
    };
    const { runtime } = await memoryRuntime({ host });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const [sessionA, sessionB] = await Promise.all([
      runtime.sessions.create(),
      runtime.sessions.create(),
    ]);
    const begin = (session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, key: string) =>
      runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: key, mode: "plan" },
      });
    const [one, two] = await Promise.all([
      begin(sessionA, "snap-concurrent-a"),
      begin(sessionB, "snap-concurrent-b"),
    ]);
    expect(two.policy.ref.id).toBe(one.policy.ref.id);
    expect(two.policy.fingerprint).toBe(one.policy.fingerprint);
    const live = (await host.storage.list({ kind: POLICY_KIND })).records.filter(
      (record) => !record.tombstoned,
    );
    expect(live).toHaveLength(1);
    expect(live[0]?.id).toBe(one.policy.ref.id);
    const loaded = await runtime.loadPolicySnapshot(one.policy.ref.id);
    expect(loaded.rules).toEqual(one.policy.rules);
    expect(loaded.posture).toEqual(one.policy.posture);
    expect(loaded.fingerprint).toBe(one.policy.fingerprint);
    await runtime.shutdown();
  }, 20_000);

  it("非冲突存储失败会挡住启动，零模型请求", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { host, runtime } = await memoryRuntime({ probe });
    const originalCommit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (input) => {
      if (isPolicySnapshotKind(input.kind)) {
        throw createPrologueError("STORAGE_UNAVAILABLE", "policy snapshot disk failed");
      }
      return originalCommit(input);
    };
    const error = await failure(() => startOn(runtime, "/project", "snap-unavailable"));
    expect(error.code).toBe("STORAGE_UNAVAILABLE");
    expect(probe.prepareCount ?? 0).toBe(0);
    expect((await host.storage.list({ kind: POLICY_KIND })).records).toHaveLength(0);
    await runtime.shutdown();
  }, 20_000);

  it("假冲突且没有有效记录时挡住启动，零模型请求", async () => {
    const cases: ReadonlyArray<
      readonly [
        string,
        (
          kind: string,
          id: string,
        ) =>
          | undefined
          | {
              readonly kind: string;
              readonly id: string;
              readonly version: number;
              readonly updatedAtMs: number;
              readonly metadata: Record<string, unknown>;
              readonly hasSecureBody: boolean;
              readonly tombstoned: boolean;
            },
      ]
    > = [
      ["missing", () => undefined],
      [
        "tombstone",
        (kind, id) => ({
          kind,
          id,
          version: 1,
          updatedAtMs: 1,
          metadata: {},
          hasSecureBody: false,
          tombstoned: true,
        }),
      ],
    ];
    for (const [label, reread] of cases) {
      const probe: MemoryHostPrepareProbe = {};
      const { host, runtime } = await memoryRuntime({ probe });
      const originalGet = host.storage.get.bind(host.storage);
      const originalCommit = host.storage.commit.bind(host.storage);
      let policyGets = 0;
      host.storage.get = async (input) => {
        if (!isPolicySnapshotKind(input.kind)) {
          return originalGet(input);
        }
        policyGets += 1;
        if (policyGets === 1) {
          return undefined;
        }
        return reread(input.kind, input.id);
      };
      host.storage.commit = async (input) => {
        if (isPolicySnapshotKind(input.kind)) {
          throw createPrologueError("STORAGE_CONFLICT", `pretend another writer won (${label})`);
        }
        return originalCommit(input);
      };
      const error = await failure(() => startOn(runtime, "/project", `snap-fake-conflict-${label}`));
      expect(error.code, label).toBe("STORAGE_CONFLICT");
      expect(probe.prepareCount ?? 0, label).toBe(0);
      expect((await host.storage.list({ kind: POLICY_KIND })).records, label).toHaveLength(0);
      await runtime.shutdown();
    }
  }, 20_000);

  it("冲突后读失败会挡住启动，零模型请求", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const { host, runtime } = await memoryRuntime({ probe });
    const originalGet = host.storage.get.bind(host.storage);
    const originalCommit = host.storage.commit.bind(host.storage);
    let policyGets = 0;
    host.storage.get = async (input) => {
      if (!isPolicySnapshotKind(input.kind)) {
        return originalGet(input);
      }
      policyGets += 1;
      if (policyGets === 1) {
        return undefined;
      }
      throw createPrologueError("STORAGE_UNAVAILABLE", "policy snapshot re-read failed");
    };
    host.storage.commit = async (input) => {
      if (isPolicySnapshotKind(input.kind)) {
        throw createPrologueError("STORAGE_CONFLICT", "conflict before empty re-read");
      }
      return originalCommit(input);
    };
    const error = await failure(() => startOn(runtime, "/project", "snap-reread-fail"));
    expect(error.code).toBe("STORAGE_UNAVAILABLE");
    expect(probe.prepareCount ?? 0).toBe(0);
    expect((await host.storage.list({ kind: POLICY_KIND })).records).toHaveLength(0);
    await runtime.shutdown();
  }, 20_000);

  it("同一份快照本进程只落一次；临时会话不落盘，本进程里照样取得回（OM-C14）", async () => {
    const { host, runtime } = await memoryRuntime({ turns: 3 });
    let reads = 0;
    let writes = 0;
    const originalGet = host.storage.get.bind(host.storage);
    const originalCommit = host.storage.commit.bind(host.storage);
    host.storage.get = async (input) => {
      if (isPolicySnapshotKind(input.kind)) reads += 1;
      return originalGet(input);
    };
    host.storage.commit = async (input) => {
      if (isPolicySnapshotKind(input.kind)) writes += 1;
      return originalCommit(input);
    };
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const begin = async (key: string, ephemeral: boolean) => runtime.startAgentRun({
      session: await runtime.sessions.create(ephemeral ? { ephemeral: true } : undefined),
      rootRef: grant.ref,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }] },
      agent: { idempotencyKey: key, mode: "plan" },
    });
    // A temporary session first: nothing about its policy reaches the disk.
    const temporary = await begin("snap-ephemeral", true);
    expect([reads, writes]).toEqual([0, 0]);
    expect((await runtime.loadPolicySnapshot(temporary.policy.ref.id)).fingerprint).toBe(temporary.policy.fingerprint);
    expect((await host.storage.list({ kind: POLICY_KIND })).records).toHaveLength(0);
    // The first persisted run writes it once; the next run with the same policy touches no snapshot storage.
    const first = await begin("snap-once-a", false);
    expect([reads, writes]).toEqual([1, 1]);
    const second = await begin("snap-once-b", false);
    expect(second.policy.ref.id).toBe(first.policy.ref.id);
    expect([reads, writes]).toEqual([1, 1]);
    expect((await host.storage.list({ kind: POLICY_KIND })).records).toHaveLength(1);
    await runtime.shutdown();
  }, 20_000);
});
