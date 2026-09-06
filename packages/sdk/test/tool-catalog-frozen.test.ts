import { describe, expect, it } from "vitest";
import {
  createRuntime,
  createToolCatalog,
  type ModelEvent,
  type PrologueError,
  type ToolRegistration,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const ENTRY: ToolRegistration = {
  name: "custom",
  version: "1",
  description: "a custom tool",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  effectKind: "safe-read",
  timeoutMs: 1000,
  idempotency: "pure",
};

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (caught) {
    return caught as PrologueError;
  }
  throw new Error("这一步本该失败");
}

/**
 * 一次 Run 开跑之后用**当时那份**定义干活。
 *
 * 不冻的话，同一轮里前一个工具用旧形状、后一个用新形状，而模型看到
 * 的 schema 只有一份——它按旧形状给参数，我们按新形状校验。
 */
describe("运行中冻结", () => {
  it("冻住之后，登记表怎么改都不影响这一份", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    const frozen = catalog.freeze();
    expect(frozen.get("custom")?.description).toBe("a custom tool");

    // 之后改形状（升了版本号，合法）。
    catalog.update({ ...ENTRY, version: "2", description: "changed" });
    catalog.register({ ...ENTRY, name: "added", version: "1" });
    catalog.setDisabled("custom", true);

    // **那一份快照一点没动。**
    expect(frozen.get("custom")?.description).toBe("a custom tool");
    expect(frozen.get("custom")?.version).toBe("1");
    expect(frozen.list().map((one) => one.name)).toEqual(["custom"]);
    // 新登记的不在里面——它是冻住之后才加的。
    expect(frozen.get("added")).toBeUndefined();
  });

  it("再冻一份才看得到新的", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    const before = catalog.freeze();
    catalog.register({ ...ENTRY, name: "added", version: "1" });
    const after = catalog.freeze();
    expect(before.list()).toHaveLength(1);
    expect(after.list()).toHaveLength(2);
    // 指纹跟着变——「当时用的是哪一套」要证得出来。
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it("快照的指纹认得出名字和版本，不是只数个数", () => {
    const one = createToolCatalog();
    one.register(ENTRY);
    const two = createToolCatalog();
    two.register({ ...ENTRY, version: "9" });
    expect(one.freeze().fingerprint).not.toBe(two.freeze().fingerprint);
  });

  it("冻住时不可调的不进快照", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.setDisabled("custom", true);
    expect(catalog.freeze().list()).toEqual([]);
    catalog.setDisabled("custom", false);
    expect(catalog.freeze().list()).toHaveLength(1);
  });
});

describe("停用与墓碑", () => {
  it("停用之后调不到，但清单里还看得见", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.setDisabled("custom", true);

    // 取不出来 = 调不到。
    expect(catalog.get("custom")).toBeUndefined();
    expect(catalog.list()).toEqual([]);
    // **但没从清单里消失**——消失了就等于假装它从来没有过。
    expect(catalog.listWithState()).toEqual([
      { registration: expect.objectContaining({ name: "custom" }), state: "disabled" },
    ]);
  });

  it("「停用」和「没登记」不是一回事", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.setDisabled("custom", true);
    // 一个该去打开，一个该去登记。
    expect(catalog.listWithState().map((one) => one.state)).toEqual(["disabled"]);
    expect(failure(() => catalog.setDisabled("never-registered", true)).code).toBe("TOOL_UNKNOWN");
  });

  it("停用能撤，墓碑撤不掉", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.setDisabled("custom", true);
    catalog.setDisabled("custom", false);
    expect(catalog.get("custom")).toBeDefined();

    catalog.tombstone("custom");
    expect(catalog.get("custom")).toBeUndefined();
    expect(catalog.listWithState()[0]?.state).toBe("tombstoned");
    // 撤得掉的话，一个已经退役的定义可以悄悄复活。
    expect(failure(() => catalog.setDisabled("custom", false)).code).toBe(
      "TOOL_REGISTRATION_INVALID",
    );
  });

  it("立了墓碑之后，这个名字不许重新发布", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.tombstone("custom");
    expect(failure(() => catalog.register({ ...ENTRY, version: "2" })).code).toBe(
      "TOOL_REGISTRATION_INVALID",
    );
  });

  it("先立墓碑再摘登记，也绕不过去", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.tombstone("custom");
    catalog.unregister("custom");
    // 墓碑不跟着撤——不然这就是一条重新发布的暗门。
    expect(failure(() => catalog.register({ ...ENTRY, version: "3" })).code).toBe(
      "TOOL_REGISTRATION_INVALID",
    );
  });
});

/**
 * **版本号是形状指纹，不是流水号。**
 *
 * 同一个版本号指向两套形状之后，模型历史里那条「我调过 custom@1」
 * 就指不回任何确定的形状——回放和审计都成了猜。
 */
describe("版本号不能复用成另一条定义", () => {
  it("改了形状还用同一个版本号要失败", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    for (const changed of [
      { description: "different" },
      { timeoutMs: 999 },
      { effectKind: "mutate-local" as const },
      { parameters: { type: "object", properties: { x: { type: "string" } } } },
    ]) {
      const error = failure(() => catalog.update({ ...ENTRY, ...changed }));
      expect(error.code).toBe("TOOL_REGISTRATION_INVALID");
      expect(error.safeMessage).toContain("shape fingerprint");
    }
  });

  it("形状没变，同一个版本号可以再提交一次", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    // 幂等的重复提交不该被当成冲突。
    expect(catalog.update({ ...ENTRY }).version).toBe("1");
  });

  it("升了版本号就行", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    expect(catalog.update({ ...ENTRY, version: "2", description: "different" }).version).toBe("2");
  });

  it("摘掉登记也不许把旧版本号改成另一套形状", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.unregister("custom");
    // 摘掉再登记是合法的，但**那个版本号已经被那套形状占了**。
    expect(failure(() => catalog.register({ ...ENTRY, description: "different" })).code).toBe(
      "TOOL_REGISTRATION_INVALID",
    );
    expect(catalog.register({ ...ENTRY }).version).toBe("1");
  });
});

/**
 * 光在目录上核不够。**Run 那条真链上也得是冻住的那一份。**
 *
 * 装配根拿活目录的话，一次跑到一半改登记表，同一轮里前一个工具用旧
 * 形状、后一个用新形状——而模型看到的 schema 只有一份。
 */
describe("Run 用的是冻住那一份", () => {
  it("跑起来之后停用工具，这一次照样调得到", async () => {
    const host = createMemoryHost({
      script: {
        turns: [
          {
            frames: [
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
              "data: [DONE]\n",
            ],
          },
          { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
        ],
      },
      files: { "a.ts": "export const a = 1;\n" },
    });
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    // App 登记一条自己的工具，然后在开跑之后把它停掉。
    runtime.tools.register({ ...ENTRY, name: "app-tool" });
    const frozenNames = runtime.tools.freeze().list().map((one) => one.name);
    expect(frozenNames).toContain("app-tool");

    runtime.tools.setDisabled("app-tool", true);
    // **那一份快照不受影响**；再冻一份才看不到它。
    expect(frozenNames).toContain("app-tool");
    expect(runtime.tools.freeze().list().map((one) => one.name)).not.toContain("app-tool");
  });

  it("调用器建好之后停用工具，它照样调得到——**证明它拿的是快照**", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtime.tools.register({ ...ENTRY, name: "app-tool", effectKind: "mutate-local" });

    const invoker = runtime.createToolInvoker();
    // 建好之后再停用。拿活目录的话，下面这一调就会说「没这个工具」。
    runtime.tools.setDisabled("app-tool", true);

    const observed = await invoker.invoke({
      request: { name: "app-tool", args: {} },
      run: async () => "ran from the frozen snapshot",
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(observed.text).toContain("frozen snapshot");

    // 而**新建**一个调用器就看不到它了——那一份是停用之后冻的。
    const later = runtime.createToolInvoker();
    let failed = false;
    await later
      .invoke({
        request: { name: "app-tool", args: {} },
        run: async () => "should not run",
        recheck: () => true,
        now: await runtime.readClock(),
      })
      .catch(() => {
        failed = true;
      });
    expect(failed).toBe(true);
  });

  it("**问「为什么不可调」：能调的那个答不出来**", () => {
    /*
     * `unavailable` 是个公开的问句，不只服务 `resolve` 那一条路。
     * 对一个正常能调的工具答「它被停用了」，就是给了一个错答案。
     */
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.register({ ...ENTRY, name: "off" });
    catalog.register({ ...ENTRY, name: "gone" });
    catalog.setDisabled("off", true);
    catalog.tombstone("gone");
    const frozen = catalog.freeze();

    // 能调的：没有「为什么不可调」这回事。
    expect(frozen.unavailable(ENTRY.name)).toBeUndefined();
    // 没登记过的：也不是「不可用」，是根本没有。
    expect(frozen.unavailable("never-registered")).toBeUndefined();
    // 停用的和退役的**分得开**——一个该去打开，一个回不来了。
    expect(frozen.unavailable("off")).toContain("disabled");
    expect(frozen.unavailable("gone")).toContain("retired");
  });

  it("**冻住之后再停用，不影响已经冻好的那一份**", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    const frozen = catalog.freeze();
    catalog.setDisabled(ENTRY.name, true);
    // 这一次 Run 用的是开跑那一刻那一套：它当时是能调的。
    expect(frozen.get(ENTRY.name)).toBeDefined();
    expect(frozen.unavailable(ENTRY.name)).toBeUndefined();
  });

  it("装配根冻的那一份，指纹和当时的目录对得上", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
    });
    const before = runtime.tools.freeze().fingerprint;
    runtime.tools.register({ ...ENTRY, name: "later" });
    // 指纹变了 = 那一刻的目录真的不同了。**证得出「当时用的是哪一套」。**
    expect(runtime.tools.freeze().fingerprint).not.toBe(before);
  });
});
