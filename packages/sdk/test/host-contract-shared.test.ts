import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import type { PrologueHost } from "../src/index.js";

const ROOT = fileURLToPath(new URL("./.tmp-contract", import.meta.url));

/**
 * **同一批断言跑每一个 Host。**
 *
 * 派出权威在 `node.ts` 和 `memory-host.ts` 里各有一份实现，而且曾经
 * 逐字相同 92 行。共享实现证明不了什么——测试替身**该**独立实现语义，
 * 否则它只是生产代码的一个别名。但复制粘贴也不是「独立实现」：一侧
 * 修了另一侧不会跟。
 *
 * 正确的收口是这一套：**合同写一遍，每个 Host 各跑一遍**。将来加一个
 * Host（浏览器、服务端）时，它要过的验收标准也在这儿。
 */
const HOSTS: readonly { readonly name: string; readonly make: () => PrologueHost }[] = [
  {
    name: "node（真实磁盘）",
    make: () => {
      if (existsSync(ROOT)) {
        rmSync(ROOT, { recursive: true, force: true });
      }
      return createNodeHost({ storageRoot: ROOT });
    },
  },
  { name: "memory（测试替身）", make: () => createMemoryHost() },
];

for (const { name, make } of HOSTS) {
  describe(`派出权威合同 · ${name}`, () => {
    const fingerprint = () => `fp-${Math.random()}`;

    it("压根没开过 = `not-dispatched`，那才是「确定没上路」", async () => {
      const host = make();
      const asked = await host.inspectDispatch({ fingerprint: "never-opened" });
      expect(asked.state).toBe("not-dispatched");
      expect(asked.ok).toBeUndefined();
    });

    it("开了没收口 = `unknown`，**说不出成没成**", async () => {
      const host = make();
      const fp = fingerprint();
      await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
      const asked = await host.inspectDispatch({ fingerprint: fp });
      expect(asked.state).toBe("unknown");
      expect(asked.ok).toBeUndefined();
    });

    it("栅栏：同一指纹第二次开就拒", async () => {
      const host = make();
      const fp = fingerprint();
      await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
      await expect(
        host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 }),
      ).rejects.toMatchObject({ code: "EFFECT_ALREADY_DISPATCHED" });
    });

    it("指纹里带任意字符也存得下", async () => {
      const host = make();
      // 工具指纹长这样：名字 + 版本 + 参数 JSON。`@` `:` `{` `"` 都在里面。
      const fp = 'write@1:[["path","src/a.ts"],["text","x"]]';
      await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
      expect((await host.inspectDispatch({ fingerprint: fp })).state).toBe("unknown");
    });

    it("收了口 = `dispatched`，回执寻得回来", async () => {
      const host = make();
      const fp = fingerprint();
      const permit = await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
      const closed = await host.closeDispatch({ permit, ok: true });
      expect(closed.state).toBe("dispatched");
      expect(closed.receiptId).toBeDefined();
      const asked = await host.inspectDispatch({ fingerprint: fp });
      expect(asked.receiptId).toBe(closed.receiptId);
      expect(asked.ok).toBe(true);
    });

    it("许可一次性：收过口的不许被同一张许可改写", async () => {
      const host = make();
      const fp = fingerprint();
      const permit = await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
      await host.closeDispatch({ permit, ok: true });
      await expect(host.closeDispatch({ permit, ok: false })).rejects.toMatchObject({
        code: "CREDENTIAL_USE_TOKEN_SPENT",
      });
      // 那一笔仍然是「成功」——不许被改成失败。
      expect((await host.inspectDispatch({ fingerprint: fp })).ok).toBe(true);
    });

    it("别人的回执不算证明——无效就还是 `unknown`", async () => {
      const host = make();
      const fp = fingerprint();
      await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
      const settled = await host.settleDispatch({
        fingerprint: fp,
        proof: { kind: "host-receipt", receiptId: "receipt-from-somewhere-else" },
      });
      expect(settled.state).toBe("unknown");
    });

    it("「已知没发生」理由可省：带不带理由都收成「没派出、失败」", async () => {
      for (const proof of [{ kind: "known-not-happened" }, { kind: "known-not-happened", why: " " },
        { kind: "known-not-happened", why: "the target file still holds the old bytes" }] as const) {
        const host = make();
        const fp = fingerprint();
        await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
        const given = await host.settleDispatch({ fingerprint: fp, proof });
        expect(given.state).toBe("not-dispatched");
        expect(given.ok).toBe(false);
      }
    });

    it("工具跑得比许可久，收口照样成（HP-20：替身和真实 Host 同一条）", async () => {
      const host = make();
      const fp = fingerprint();
      // 负的 ttl：开出来那一刻就已经过了期限。
      const permit = await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: -1 });
      const closed = await host.closeDispatch({ permit, ok: true });
      expect(closed.state).toBe("dispatched");
      expect((await host.inspectDispatch({ fingerprint: fp })).ok).toBe(true);
    });

    it("人确认已经发生：只收口、收成「已派出、成功、无回执 id」，之后不再翻", async () => {
      const host = make();
      const fp = fingerprint();
      await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
      const settled = await host.settleDispatch({ fingerprint: fp, proof: { kind: "person-confirmed-happened" } });
      expect(settled).toEqual({ fingerprint: fp, state: "dispatched", receiptId: undefined, ok: true });
      expect(await host.inspectDispatch({ fingerprint: fp })).toMatchObject({ state: "dispatched", ok: true, receiptId: undefined });
      // 收过口了：一份「没发生」改不了它，栅栏也照旧拦第二次。
      expect((await host.settleDispatch({ fingerprint: fp, proof: { kind: "known-not-happened", why: "late" } }))).toMatchObject({ state: "dispatched", ok: true });
      await expect(host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 })).rejects.toMatchObject({ code: "EFFECT_ALREADY_DISPATCHED" });
    });

    it("收过口的不重收", async () => {
      const host = make();
      const fp = fingerprint();
      const permit = await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
      await host.closeDispatch({ permit, ok: false });
      const settled = await host.settleDispatch({
        fingerprint: fp,
        proof: { kind: "known-not-happened", why: "I think it did not happen" },
      });
      // 已经是 `dispatched` 了，一份「没发生」的证明改不了它。
      expect(settled.state).toBe("dispatched");
      expect(settled.ok).toBe(false);
    });
  });
}

/**
 * 这一条**只有真实 Host 答得出**：内存替身没有「重启」这回事。
 * 所以它不在共享合同里，而是单列。
 */
describe("派出权威 · 只有落盘的 Host 才验得动的那一条", () => {
  it("换一个 Host 实例（= 重启）之后答案还在", async () => {
    if (existsSync(ROOT)) {
      rmSync(ROOT, { recursive: true, force: true });
    }
    const first = createNodeHost({ storageRoot: ROOT });
    const fp = `restart-${Math.random()}`;
    await first.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });

    const second = createNodeHost({ storageRoot: ROOT });
    // **栅栏在磁盘上**，所以重启之后它还拦得住，也还答得出 `unknown`。
    expect((await second.inspectDispatch({ fingerprint: fp })).state).toBe("unknown");
    await expect(
      second.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 }),
    ).rejects.toMatchObject({ code: "EFFECT_ALREADY_DISPATCHED" });
  });
});

/** 替身的读规则和真实 Host 一致（`HP-17`）：`node_modules/` 与 `.git/HEAD` 可读，`.git` 里别的不行。 */
describe("工作区读规则 · memory（测试替身）", () => {
  it("node_modules 与 .git/HEAD 读得到，.git/config 照旧受保护", async () => {
    const host = createMemoryHost({
      files: {
        "node_modules/pkg/index.d.ts": "export {};\n",
        ".git/HEAD": "ref: refs/heads/main\n",
        ".git/config": "[core]\n",
      },
    });
    const root = await host.authorizeRoot({ path: "/fixture" });
    expect((await host.readFile({ rootRef: root.ref, path: "node_modules/pkg/index.d.ts" })).text).toBe("export {};\n");
    expect((await host.readFile({ rootRef: root.ref, path: ".git/HEAD" })).text).toBe("ref: refs/heads/main\n");
    await expect(host.readFile({ rootRef: root.ref, path: ".git/config" })).rejects.toMatchObject({ code: "ROOT_PATH_PROTECTED" });
  });
});

it("内存 Host 的前台、后台和交互命令使用当前实例签发的根", async () => {
  const previous = await createMemoryHost().authorizeRoot({ path: "/project" });
  const host = createMemoryHost({ commands: { fixture: { stdout: "ready" } } });
  const current = await host.authorizeRoot({ path: "/project" });
  const args = { executable: "fixture", argv: [], cwd: ".", envAllowlist: [], timeoutMs: 1000, commandId: "job" };
  const old = { ...args, rootRef: previous.ref };
  const live = { ...args, rootRef: current.ref };
  await expect(host.runCommand(old)).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
  await expect(host.startBackgroundCommand(old)).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
  await expect(host.waitBackgroundCommand("job")).rejects.toMatchObject({ code: "COMMAND_FAILED" });
  await expect(host.openInteractive(old)).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
  await expect(host.writeInteractive({ sessionId: "job", text: "test" })).rejects.toMatchObject({ code: "COMMAND_FAILED" });

  expect((await host.runCommand(live)).stdout).toBe("ready");
  const { commandId } = await host.startBackgroundCommand(live);
  expect((await host.waitBackgroundCommand(commandId)).stdout).toBe("ready");
  const { sessionId } = await host.openInteractive(live);
  await host.closeInteractive(sessionId);
  expect((await host.readInteractive({ sessionId, cursor: 0 })).done).toBe(true);
});

/**
 * 交互进程的收尾（`HP-23`）：**关掉就结束了，关掉之后再读拿得到最后那一段和 `done`，不抛**；
 * 交出 `done` 的那一次读之后这一条不再留着——之后再读同一个 id 就是没有这一条。关两次不是错。
 */
const INTERACTIVE_HOSTS: readonly { readonly name: string; readonly make: () => Promise<{ host: PrologueHost; rootRef: Awaited<ReturnType<PrologueHost["authorizeRoot"]>>["ref"] }> }[] = [
  {
    name: "node（真实进程）",
    make: async () => {
      const host = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "interactive-store-")) });
      await host.declareSandbox({ posture: "workspace-write" });
      return { host, rootRef: (await host.authorizeRoot({ path: mkdtempSync(join(tmpdir(), "interactive-root-")) })).ref };
    },
  },
  {
    name: "memory（测试替身）",
    make: async () => {
      const host = createMemoryHost();
      return { host, rootRef: (await host.authorizeRoot({ path: "/fixture" })).ref };
    },
  },
];

for (const { name, make } of INTERACTIVE_HOSTS) {
  describe(`交互进程收尾合同 · ${name}`, () => {
    it("关掉 → 读到 done（不抛）→ 读到 done 之后这一条不再留着；关两次不是错", async () => {
      const { host, rootRef } = await make();
      const { sessionId } = await host.openInteractive({
        rootRef,
        executable: "cat",
        argv: [],
        cwd: ".",
        envAllowlist: ["PATH"],
        timeoutMs: 5_000,
      });
      await host.closeInteractive(sessionId);
      await host.closeInteractive(sessionId);
      const last = await host.readInteractive({ sessionId, cursor: 0 });
      expect(last.done).toBe(true);
      await expect(host.readInteractive({ sessionId, cursor: last.cursor })).rejects.toMatchObject({ code: "COMMAND_FAILED" });
    });

    it("游标是 stdout 的**字节**位置（`HP-27`），两台一样", async () => {
      const { host, rootRef } = await make();
      const { sessionId } = await host.openInteractive({
        rootRef,
        executable: "cat",
        argv: [],
        cwd: ".",
        envAllowlist: ["PATH"],
        timeoutMs: 5_000,
      });
      try {
        await host.writeInteractive({ sessionId, text: "汉字🌲\n" });
        let seen = "";
        let cursor = 0;
        for (let round = 0; round < 50 && !seen.endsWith("\n"); round += 1) {
          const page = await host.readInteractive({ sessionId, cursor, waitMs: 200 });
          seen += page.stdout;
          cursor = page.cursor;
        }
        expect(seen).toBe("汉字🌲\n");
        expect(cursor).toBe(Buffer.byteLength("汉字🌲\n", "utf8"));
      } finally {
        await host.closeInteractive(sessionId);
      }
    });
  });
}
