import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const dirs: string[] = [];
const runtimes: Runtime[] = [];
afterEach(async () => {
  while (runtimes.length > 0) await runtimes.pop()?.shutdown().catch(() => undefined);
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});
const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};

describe("隔离副本（真实 Node Host、真目录）", () => {
  it("两份副本各写同一路径互不影响、原根不动；回写原根走队列与基础核对，基础变了不覆盖", async () => {
    const origin = temp("copy-origin-");
    mkdirSync(join(origin, "src"));
    writeFileSync(join(origin, "src", "a.ts"), "export const a = 1;\n");
    const copyA = join(temp("copy-a-"), "wt");
    const copyB = join(temp("copy-b-"), "wt");
    // 副本由 App / 编码包做（这里是复制；真实里是 git worktree）。SDK 只登记。
    cpSync(origin, copyA, { recursive: true });
    cpSync(origin, copyB, { recursive: true });

    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: temp("copy-store-") }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["mutate-local"] }],
    });
    runtimes.push(runtime);
    const root = await runtime.workspace.authorize({ path: origin });
    const a = await runtime.workspace.authorize({ path: copyA, copyOf: root.ref });
    const b = await runtime.workspace.authorize({ path: copyB, copyOf: root.ref });
    expect(runtime.workspace.copiesOf(root.ref).map((one) => one.ref.id).sort()).toEqual([a.ref.id, b.ref.id].sort());

    // 并行：两份副本各自改同一相对路径。
    const now = await runtime.readClock();
    const ma = runtime.createMutator({ rootRef: a.ref, mode: "build" });
    const mb = runtime.createMutator({ rootRef: b.ref, mode: "build" });
    await Promise.all([
      (async () => ma.applyPatch(await ma.preparePatch({ path: "src/a.ts", nextText: "export const a = 'A';\n" }), now))(),
      (async () => mb.applyPatch(await mb.preparePatch({ path: "src/a.ts", nextText: "export const a = 'B';\n" }), now))(),
    ]);
    expect(readFileSync(join(copyA, "src", "a.ts"), "utf8")).toBe("export const a = 'A';\n");
    expect(readFileSync(join(copyB, "src", "a.ts"), "utf8")).toBe("export const a = 'B';\n");
    expect(readFileSync(join(origin, "src", "a.ts"), "utf8")).toBe("export const a = 1;\n");

    // 回写原根：先准备（读到基础 1），中途原根被别人改了，应用时不覆盖。
    const mo = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mo.preparePatch({ path: "src/a.ts", nextText: "export const a = 'A';\n" });
    writeFileSync(join(origin, "src", "a.ts"), "export const a = 'someone else';\n");
    let failed: string | undefined;
    try {
      await mo.applyPatch(plan, await runtime.readClock());
    } catch (error) {
      failed = (error as PrologueError).code;
    }
    expect(failed).toBe("PATCH_BASE_CHANGED");
    expect(readFileSync(join(origin, "src", "a.ts"), "utf8")).toBe("export const a = 'someone else';\n");

    // 重新准备（基础已是新的）再回写：成功。
    const fresh = await mo.preparePatch({ path: "src/a.ts", nextText: "export const a = 'A';\n" });
    await mo.applyPatch(fresh, await runtime.readClock());
    expect(readFileSync(join(origin, "src", "a.ts"), "utf8")).toBe("export const a = 'A';\n");
  }, 30_000);
});
