import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

async function ready() {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ files: { "a.ts": "一\n" } }),
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
  });
  const origin = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, origin };
}
const code = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run();
  } catch (error) {
    return (error as PrologueError).code;
  }
  return "no error";
};

describe("隔离副本：第二份授权根即副本", () => {
  it("登记血缘、继承原根档位、列得出来；副本仍是独立的一份根", async () => {
    const { runtime, origin } = await ready();
    // 内存 Host 给每次授权同一个 id；副本用 Host 签发的另一份授权经 adopt 登记（真实目录见 live）。
    const copy = await runtime.workspace.adopt(
      { ref: mintRef("authorized-root", "root-copy-a"), displayName: "copy-a" },
      { copyOf: origin.ref },
    );
    expect(copy.copyOf).toEqual(origin.ref);
    expect(copy.posture).toBe(origin.posture);
    expect(copy.ref.id).not.toBe(origin.ref.id);
    expect(runtime.workspace.copiesOf(origin.ref).map((one) => one.ref.id)).toEqual([copy.ref.id]);
    expect(runtime.workspace.copiesOf(copy.ref)).toEqual([]);
    expect(runtime.workspace.get(origin.ref)?.copyOf).toBeUndefined();
    await runtime.shutdown();
  });

  it("副本可以更窄，不可以更宽；宽了零登记", async () => {
    const { runtime, origin } = await ready();
    const narrower = await runtime.workspace.authorize({ path: "/project-copy-ro", copyOf: origin.ref, posture: "read-only" });
    expect(narrower.posture).toBe("read-only");
    const before = runtime.workspace.roots().length;
    expect(await code(() => runtime.workspace.authorize({ path: "/project-copy-wide", copyOf: origin.ref, posture: "danger-full-access" }))).toBe(
      "ROOT_COPY_INVALID",
    );
    expect(runtime.workspace.roots()).toHaveLength(before);
    await runtime.shutdown();
  });

  it("原根不在这台 Runtime 上：明确失败，零登记", async () => {
    const { runtime, origin } = await ready();
    const before = runtime.workspace.roots().length;
    expect(await code(() => runtime.workspace.authorize({ path: "/x", copyOf: { ...origin.ref, id: "nope" } }))).toBe("ROOT_COPY_INVALID");
    expect(runtime.workspace.roots()).toHaveLength(before);
    await runtime.shutdown();
  });
});
