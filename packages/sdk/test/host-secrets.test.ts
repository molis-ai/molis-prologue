import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const KEY = "sk-test-do-not-log-me";

/** 密钥只能以 SecretIngress 交出去：交出即从调用方手里拿走。 */
function ingress(text: string): { plaintext: Uint8Array } {
  return { plaintext: new TextEncoder().encode(text) };
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function ready() {
  const host = createMemoryHost();
  const runtime = await createRuntime({ app: APP, host, require: ["secrets"], network: { model: true } });
  return { host, runtime };
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("密钥：只进不出", () => {
  it("写入之后只看到引用和状态，回执里没有明文", async () => {
    const { runtime } = await ready();
    const snapshot = await runtime.credentials.write({ label: "minimax", secret: ingress(KEY) });
    expect(snapshot.state).toBe("ready");
    expect(snapshot.ref.kind).toBe("credential");
    // 整个回执序列化后不能出现那串字符——日志和测试输出都靠这条。
    expect(JSON.stringify(snapshot)).not.toContain(KEY);
    expect(Object.values(snapshot)).not.toContain(KEY);
  });

  it("查状态不返回明文", async () => {
    const { runtime } = await ready();
    const written = await runtime.credentials.write({ label: "minimax", secret: ingress(KEY) });
    const looked = await runtime.credentials.inspect(written.ref, "minimax");
    expect(looked.state).toBe("ready");
    expect(JSON.stringify(looked)).not.toContain(KEY);
  });

  /*
   * 这一条以前是**假绿**：它没先写一把钥匙，只断言「拿空字节去写，回来的
   * state 是 missing」。而当时的实现 mint 一个全新的引用、删一个根本不存在
   * 的 id，然后回 `missing`——**原来那把钥匙一点没动**，断言照样过。
   *
   * 现在分成两条真的判据。
   */
  it("拿空字节去写新钥匙是错误——没有引用就没有「哪一把」可清", async () => {
    const { runtime } = await ready();
    await expect(runtime.credentials.write({ label: "minimax", secret: ingress("") })).rejects.toThrow(
      /empty secret/i,
    );
  });

  it("清除是按引用清那一把：清完原来那把真的没了", async () => {
    const { runtime } = await ready();
    const made = await runtime.credentials.write({ label: "minimax", secret: ingress("sk-live") });
    expect((await runtime.credentials.inspect(made.ref, "minimax")).state).toBe("ready");

    const cleared = await runtime.credentials.replace({ ref: made.ref, secret: ingress("") });
    expect(cleared.state).toBe("missing");
    // **原来那把**现在查出来也是 missing——这才是「清掉了」。
    expect((await runtime.credentials.inspect(made.ref, "minimax")).state).toBe("missing");
  });

  it("删一把之后再写一把，新的不会撞上还活着的那把", async () => {
    const { runtime } = await ready();
    const a = await runtime.credentials.write({ label: "a", secret: ingress("AAA") });
    const b = await runtime.credentials.write({ label: "b", secret: ingress("BBB") });
    await runtime.credentials.destroy(a.ref);
    const c = await runtime.credentials.write({ label: "c", secret: ingress("CCC") });
    // 发号器要是按 size 算，这里就会撞上 b 并把它悄悄盖掉。
    expect(c.ref.id).not.toBe(b.ref.id);
    expect((await runtime.credentials.inspect(b.ref, "b")).state).toBe("ready");
  });

  it("替换按版本做 CAS：对不上就一个字节都不换", async () => {
    const { runtime } = await ready();
    const made = await runtime.credentials.write({ label: "k", secret: ingress("v1") });
    expect(made.version).toBe(1);
    const rolled = await runtime.credentials.replace({
      ref: made.ref, secret: ingress("v2"), expectedVersion: 1,
    });
    expect(rolled.version).toBe(2);
    // 拿旧版本再换：冲突，且那把仍然是 ready（没被清掉也没被换）。
    await expect(
      runtime.credentials.replace({ ref: made.ref, secret: ingress("v3"), expectedVersion: 1 }),
    ).rejects.toThrow(/moved on/i);
    expect((await runtime.credentials.inspect(made.ref, "k")).version).toBe(2);
  });

  it("毁钥要 Host 明说 destroyed，删完查状态是 missing", async () => {
    const { runtime } = await ready();
    const made = await runtime.credentials.write({ label: "k", secret: ingress("v1") });
    const proof = await runtime.credentials.destroy(made.ref);
    expect(proof.destroyed).toBe(true);
    expect((await runtime.credentials.inspect(made.ref, "k")).state).toBe("missing");
  });

  it("缺 label 是调用方的错，不是密钥的错", async () => {
    const { runtime } = await ready();
    const error = await failure(() => runtime.credentials.write({ label: "", secret: ingress(KEY) }));
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
  });
});

describe("密钥：一次性许可", () => {
  it("同一次 prepare 不能派出两次——许可用过即废", async () => {
    const { host, runtime } = await ready();
    const written = await runtime.credentials.write({ label: "minimax", secret: ingress(KEY) });
    const handle = await host.prepareModelNetwork({
      channel: "model",
      endpoint: "https://example.invalid/v1/messages",
      credentialRef: written.ref,
      body: bytes("{}"),
      timeoutMs: 1000,
      authScheme: "x-api-key",
    });

    const first = await host.executeModelNetwork({ handle, onFrame: () => {} });
    expect(first).toBe("completed");

    const error = await failure(() => host.executeModelNetwork({ handle, onFrame: () => {} }));
    expect(error.code).toBe("CREDENTIAL_USE_TOKEN_SPENT");
  });

  it("许可过期就不能再用来出网", async () => {
    const { host, runtime } = await ready();
    const written = await runtime.credentials.write({ label: "minimax", secret: ingress(KEY) });
    const handle = await host.prepareModelNetwork({
      channel: "model",
      endpoint: "https://example.invalid/v1/messages",
      credentialRef: written.ref,
      body: bytes("{}"),
      timeoutMs: 1000,
      authScheme: "x-api-key",
    });

    // 拨过存活时间。许可是「这一次请求」的，不是可重放的密钥。
    host.clock.advance(60_001);
    const error = await failure(() => host.executeModelNetwork({ handle, onFrame: () => {} }));
    expect(error.code).toBe("CREDENTIAL_USE_TOKEN_EXPIRED");
  });
});
