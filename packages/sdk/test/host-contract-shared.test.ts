import { existsSync, rmSync } from "node:fs";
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

    it("「已知没发生」要给理由，空理由不是证明", async () => {
      const host = make();
      const fp = fingerprint();
      await host.openDispatch({ fingerprint: fp, policyReceipt: "p", ttlMs: 60_000 });
      expect(
        (await host.settleDispatch({ fingerprint: fp, proof: { kind: "known-not-happened", why: " " } }))
          .state,
      ).toBe("unknown");
      const given = await host.settleDispatch({
        fingerprint: fp,
        proof: { kind: "known-not-happened", why: "the target file still holds the old bytes" },
      });
      expect(given.state).toBe("not-dispatched");
      expect(given.ok).toBe(false);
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
