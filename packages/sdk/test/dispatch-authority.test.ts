import { existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { type PrologueError } from "../src/index.js";

const ROOT = fileURLToPath(new URL("./.tmp-dispatch", import.meta.url));

/**
 * **「这一笔到底派出去没有」只能由 Host 回答。**
 *
 * 用真实 Node Host 和真实磁盘：栅栏落盘才是这一册的全部意义。放在
 * JavaScript 的内存里，崩溃之后只剩「我准备过」，答不出字节有没有上路。
 */
function host() {
  return createNodeHost({ storageRoot: ROOT });
}

function fresh() {
  if (existsSync(ROOT)) {
    rmSync(ROOT, { recursive: true, force: true });
  }
  return host();
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (caught) {
    return caught as PrologueError;
  }
  throw new Error("这一步本该失败");
}

describe("派出栅栏", () => {
  it("同一指纹第二次派出被 Host 拒绝", async () => {
    const one = fresh();
    const fingerprint = `fence-${Math.random()}`;
    const permit = await one.openDispatch({ fingerprint, policyReceipt: "p1", ttlMs: 60_000 });
    expect(permit.fingerprint).toBe(fingerprint);

    // **第二次一律拒**——不管上一次是成了还是未知。
    const denied = await failure(() =>
      one.openDispatch({ fingerprint, policyReceipt: "p1", ttlMs: 60_000 }),
    );
    expect(denied.code).toBe("EFFECT_ALREADY_DISPATCHED");
  });

  it("指纹里带任意字符也存得下——它先摘成安全段", async () => {
    const one = fresh();
    // 工具的指纹长这样：名字 + 版本 + 参数 JSON。`@` `:` `{` `"` 都在里面。
    const fingerprint = 'write@1:[["path","src/a.ts"],["text","x"]]';
    const permit = await one.openDispatch({ fingerprint, policyReceipt: "p", ttlMs: 60_000 });
    expect(permit.id.length).toBeGreaterThan(0);
    expect((await one.inspectDispatch({ fingerprint })).state).toBe("unknown");
  });
});

describe("准备完就断电：重启后按指纹问得出答案", () => {
  it("开了没收口就是 `unknown`，**换一个 Host 实例照样是**", async () => {
    const one = fresh();
    const fingerprint = `crash-${Math.random()}`;
    await one.openDispatch({ fingerprint, policyReceipt: "p", ttlMs: 60_000 });

    // 换一个 Host 实例 = 重启。栅栏在磁盘上，所以答案还在。
    const two = host();
    const asked = await two.inspectDispatch({ fingerprint });
    expect(asked.state).toBe("unknown");
    // **说不出成没成**——`unknown` 就是说不出。
    expect(asked.ok).toBeUndefined();
  });

  it("压根没开过的指纹是 `not-dispatched`——那才是「确定没上路」", async () => {
    const one = fresh();
    const asked = await one.inspectDispatch({ fingerprint: "never-opened" });
    expect(asked.state).toBe("not-dispatched");
  });

  it("收了口的重启后还是 `dispatched`，回执寻得回来", async () => {
    const one = fresh();
    const fingerprint = `done-${Math.random()}`;
    const permit = await one.openDispatch({ fingerprint, policyReceipt: "p", ttlMs: 60_000 });
    const closed = await one.closeDispatch({ permit, ok: true });
    expect(closed.state).toBe("dispatched");
    expect(closed.receiptId).toBeDefined();

    const two = host();
    const asked = await two.inspectDispatch({ fingerprint });
    expect(asked.state).toBe("dispatched");
    expect(asked.receiptId).toBe(closed.receiptId);
    expect(asked.ok).toBe(true);
  });
});

describe("收口只认两种证明", () => {
  it("Host 自己那份回执收得了口", async () => {
    const one = fresh();
    const fingerprint = `proof-${Math.random()}`;
    const permit = await one.openDispatch({ fingerprint, policyReceipt: "p", ttlMs: 60_000 });
    const closed = await one.closeDispatch({ permit, ok: true });

    // 重开一个 Host（重启），凭回执收口。
    const two = host();
    const settled = await two.settleDispatch({
      fingerprint,
      proof: { kind: "host-receipt", receiptId: closed.receiptId as string },
    });
    expect(settled.state).toBe("dispatched");
  });

  it("别人的回执不算证明——**无效就还是 `unknown`**", async () => {
    const one = fresh();
    const fingerprint = `bogus-${Math.random()}`;
    await one.openDispatch({ fingerprint, policyReceipt: "p", ttlMs: 60_000 });

    const settled = await one.settleDispatch({
      fingerprint,
      proof: { kind: "host-receipt", receiptId: "receipt-from-somewhere-else" },
    });
    // 交了个东西过来不等于收了口。继续对账。
    expect(settled.state).toBe("unknown");
    expect((await one.inspectDispatch({ fingerprint })).state).toBe("unknown");
  });

  it("「已知没发生」要给理由，空理由不是证明", async () => {
    const one = fresh();
    const fingerprint = `why-${Math.random()}`;
    await one.openDispatch({ fingerprint, policyReceipt: "p", ttlMs: 60_000 });

    const blank = await one.settleDispatch({
      fingerprint,
      proof: { kind: "known-not-happened", why: "   " },
    });
    expect(blank.state).toBe("unknown");

    const given = await one.settleDispatch({
      fingerprint,
      proof: { kind: "known-not-happened", why: "the target file still holds the old bytes" },
    });
    expect(given.state).toBe("not-dispatched");
    expect(given.ok).toBe(false);
  });

  it("收过口的不重收", async () => {
    const one = fresh();
    const fingerprint = `once-${Math.random()}`;
    const permit = await one.openDispatch({ fingerprint, policyReceipt: "p", ttlMs: 60_000 });
    await one.closeDispatch({ permit, ok: false });

    // 已经是 `dispatched` 了，再交一份「没发生」的证明也改不了它。
    const settled = await one.settleDispatch({
      fingerprint,
      proof: { kind: "known-not-happened", why: "I think it did not happen" },
    });
    expect(settled.state).toBe("dispatched");
    expect(settled.ok).toBe(false);
  });
});

describe("许可是一次性的", () => {
  it("同一张许可收两次口要失败", async () => {
    const one = fresh();
    const fingerprint = `spent-${Math.random()}`;
    const permit = await one.openDispatch({ fingerprint, policyReceipt: "p", ttlMs: 60_000 });
    await one.closeDispatch({ permit, ok: true });
    // 第二次：那一笔已经不是「开着」的了。
    const denied = await failure(() => one.closeDispatch({ permit, ok: true }));
    expect(denied.code).toBe("CREDENTIAL_USE_TOKEN_SPENT");
  });

  it("过期的许可收不了口", async () => {
    const one = fresh();
    const fingerprint = `expired-${Math.random()}`;
    const permit = await one.openDispatch({ fingerprint, policyReceipt: "p", ttlMs: 0 });
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
    const denied = await failure(() => one.closeDispatch({ permit, ok: true }));
    expect(denied.code).toBe("CREDENTIAL_USE_TOKEN_EXPIRED");
    // 过期之后那一笔还是 `unknown`——**不许当成没发生**。
    expect((await one.inspectDispatch({ fingerprint })).state).toBe("unknown");
  });
});
