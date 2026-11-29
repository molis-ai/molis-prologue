import { describe, expect, it } from "vitest";
import {
  createRuntime,
  createToolCatalog,
  type ModelEvent,
  type PrologueError,
  type ToolRegistration,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createToolInvoker, resolveSystemTools, scopeFrozenToolCatalog } from "../src/tool/core/index.js";
import { resolvePreset } from "../src/runtime/core/index.js";

const ENTRY: ToolRegistration = {
  name: "custom",
  description: "a custom tool",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  effectKind: "safe-read",
  timeoutMs: 1000,
  idempotent: true,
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

    // 之后改形状（同名热重载，合法）。
    catalog.update({ ...ENTRY, description: "changed" });
    catalog.register({ ...ENTRY, name: "added" });
    catalog.setDisabled("custom", true);

    // **那一份快照一点没动。**
    expect(frozen.get("custom")?.description).toBe("a custom tool");
    expect(frozen.list().map((one) => one.name)).toEqual(["custom"]);
    // 新登记的不在里面——它是冻住之后才加的。
    expect(frozen.get("added")).toBeUndefined();
  });

  it("再冻一份才看得到新的", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    const before = catalog.freeze();
    catalog.register({ ...ENTRY, name: "added" });
    const after = catalog.freeze();
    expect(before.list()).toHaveLength(1);
    expect(after.list()).toHaveLength(2);
    // 指纹跟着变——「当时用的是哪一套」要证得出来。
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it("快照的指纹认得出名字和形状，不是只数个数", () => {
    const one = createToolCatalog();
    one.register(ENTRY);
    const two = createToolCatalog();
    two.register({ ...ENTRY, description: "another shape" });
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

describe("停用", () => {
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

  it("停用能撤", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.setDisabled("custom", true);
    catalog.setDisabled("custom", false);
    expect(catalog.get("custom")).toBeDefined();
  });
});

/**
 * **没有版本号，没有墓碑。** 同名就是同一样工具：改形状直接 update，注销之后名字空出来，
 * 热重载、重装都能再登记。持久授权按稳定的工具名认，不因为换了形状作废。
 */
describe("注销释放名字，同名热重载", () => {
  it("注销之后同一个名字可以重新登记，形状不同也行", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.unregister("custom");
    expect(catalog.get("custom")).toBeUndefined();
    expect(catalog.register({ ...ENTRY, description: "different" }).description).toBe("different");
  });

  it("同名改形状直接 update，不用升什么号", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    for (const changed of [
      { description: "different" },
      { timeoutMs: 999 },
      { effectKind: "mutate-local" as const },
      { parameters: { type: "object", properties: { x: { type: "string" } } } },
    ]) {
      expect(catalog.update({ ...ENTRY, ...changed })).toMatchObject(changed);
    }
  });

  it("注销之后停用标记也跟着清掉，重新登记出来就是能调的", () => {
    const catalog = createToolCatalog();
    catalog.register(ENTRY);
    catalog.setDisabled("custom", true);
    catalog.unregister("custom");
    catalog.register(ENTRY);
    expect(catalog.get("custom")).toBeDefined();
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
    catalog.unregister("gone");
    const frozen = catalog.freeze();

    // 能调的：没有「为什么不可调」这回事。
    expect(frozen.unavailable(ENTRY.name)).toBeUndefined();
    // 没登记过的：也不是「不可用」，是根本没有。
    expect(frozen.unavailable("never-registered")).toBeUndefined();
    // 停用的是「不可用」；注销了的就是没有了。
    expect(frozen.unavailable("off")).toContain("disabled");
    expect(frozen.unavailable("gone")).toBeUndefined();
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

describe("持久授权按稳定的工具名认", () => {
  it("**热重载、加一个可选参数之后，按名字的放行照样生效**", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool", name: "app-write" } }],
    });
    const call = async () =>
      runtime.createToolInvoker().invoke({
        request: { name: "app-write", args: {} },
        run: async () => "ran",
        recheck: () => true,
        now: await runtime.readClock(),
      });
    const { idempotent: _replayable, ...writeEntry } = ENTRY;
    const WRITE: ToolRegistration = { ...writeEntry, name: "app-write", effectKind: "mutate-local" };
    runtime.tools.register(WRITE);
    expect((await call()).text).toContain("ran");
    // 同名换形状：多了一个可选参数。没有版本号，也就没有什么让那条放行作废。
    runtime.tools.update({ ...WRITE, parameters: { type: "object", properties: { note: { type: "string" } } } });
    expect((await call()).text).toContain("ran");
    // 注销再登记（重装）也一样。
    runtime.tools.unregister("app-write");
    runtime.tools.register(WRITE);
    expect((await call()).text).toContain("ran");
    await runtime.shutdown();
  });
});

describe("一次 Run 的目录视野", () => {
  it("**这一跑看不见的目录登记答不了调用**：同名的系统工具照常由系统登记答、过它自己的门", () => {
    const catalog = createToolCatalog();
    // 目录里有一条盖住 `fetch-page` 的登记（比系统那份更严，目录收得下）——当它是别的会话的包贡献的。
    catalog.register({ ...ENTRY, name: "fetch-page", effectKind: "unknown" });
    const system = resolveSystemTools({ assembled: resolvePreset("local-agent", []) });
    const make = (visible?: (name: string) => boolean) =>
      createToolInvoker({
        catalog: scopeFrozenToolCatalog(catalog.freeze(), visible === undefined ? {} : { visible }),
        effects: undefined as never,
        resources: undefined as never,
        allowed: system,
        observation: { maxLines: 10, maxBytes: 1_000 },
        newNonce: () => "n",
      });
    expect(make().registrationOf!("fetch-page")?.effectKind).toBe("unknown");
    // 看不见：这一跑的 `fetch-page` 是系统那一份。
    const own = make((name) => name !== "fetch-page").registrationOf!("fetch-page");
    expect(own?.effectKind).toBe("mutate-external");
    expect(own?.description).not.toBe(ENTRY.description);
  });

  it("**看不见的也不报「不可用」**，名单里也没有它", () => {
    const catalog = createToolCatalog();
    catalog.register({ ...ENTRY, name: "theirs" });
    catalog.setDisabled("theirs", true);
    catalog.register({ ...ENTRY, name: "other" });
    const scoped = scopeFrozenToolCatalog(catalog.freeze(), { visible: (name) => !["theirs", "other"].includes(name) });
    expect(scoped.unavailable("theirs")).toBeUndefined();
    expect(scoped.get("other")).toBeUndefined();
    expect(scoped.list()).toEqual([]);
  });

  it("**自己会话包里的登记钉在绑包那一刻那一份**：目录热重载过，这一跑仍拿钉住的那份配自己的执行器", () => {
    const catalog = createToolCatalog();
    catalog.register({ ...ENTRY, name: "pack-tool", description: "reloaded elsewhere", effectKind: "mutate-external" });
    catalog.register({ ...ENTRY, name: "gone-off" });
    catalog.setDisabled("gone-off", true);
    const pinned = scopeFrozenToolCatalog(catalog.freeze(), {
      pinned: [
        { ...ENTRY, name: "pack-tool", description: "as bound" },
        // 目录里停用着、或者已经没有的，不因为钉住而变回来。
        { ...ENTRY, name: "gone-off" },
        { ...ENTRY, name: "removed" },
      ],
    });
    expect(pinned.get("pack-tool")?.description).toBe("as bound");
    expect(pinned.get("pack-tool")?.effectKind).toBe("safe-read");
    expect(pinned.get("gone-off")).toBeUndefined();
    expect(pinned.unavailable("gone-off")).toContain("disabled");
    expect(pinned.get("removed")).toBeUndefined();
    expect(pinned.list().map((one) => one.description)).toEqual(["as bound"]);
  });
});
