import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTauriHost } from "../src/tauri.js";
import type { PrologueError } from "../src/index.js";

const invoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args?: Record<string, unknown>) => invoke(cmd, args),
  Channel: class Channel {
    onmessage: ((message: string) => void) | null = null;
  },
}));

const PLUGIN = "plugin:prologue-host-tauri";

const LEASE = {
  id: "lease-1",
  resource: "patch:/a.ts",
  holder: "pid-1",
  expiresAtMs: 1_700_000_000_000,
};

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
}

describe("Tauri adapter：租约走真实命令名和键", () => {
  beforeEach(() => {
    invoke.mockReset();
    (globalThis as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__ = {
      invoke,
    };
  });

  afterEach(() => {
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("acquire 调用 lease_acquire，并把回执解出来", async () => {
    invoke.mockResolvedValue(LEASE);
    const host = createTauriHost();
    const held = await host.acquireLease({ resource: "patch:/a.ts", ttlMs: 30_000 });
    expect(invoke).toHaveBeenCalledWith(`${PLUGIN}|lease_acquire`, {
      resource: "patch:/a.ts",
      ttlMs: 30_000,
    });
    expect(held).toEqual(LEASE);
  });

  it("renew / release / list 走对应命令", async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd.endsWith("lease_renew")) {
        return { ...LEASE, expiresAtMs: LEASE.expiresAtMs + 1 };
      }
      if (cmd.endsWith("lease_list")) {
        return [{ ...LEASE, expired: false }];
      }
      return null;
    });
    const host = createTauriHost();
    const renewed = await host.renewLease({ leaseId: "lease-1", ttlMs: 10_000 });
    await host.releaseLease("lease-1");
    const listed = await host.listLeases();
    expect(invoke).toHaveBeenCalledWith(`${PLUGIN}|lease_renew`, {
      leaseId: "lease-1",
      ttlMs: 10_000,
    });
    expect(invoke).toHaveBeenCalledWith(`${PLUGIN}|lease_release`, { leaseId: "lease-1" });
    expect(invoke).toHaveBeenCalledWith(`${PLUGIN}|lease_list`, {});
    expect(renewed.expiresAtMs).toBe(LEASE.expiresAtMs + 1);
    expect(listed).toEqual([{ ...LEASE, expired: false }]);
  });

  it("被占是 LEASE_HELD，丢了是 LEASE_LOST", async () => {
    const host = createTauriHost();
    invoke.mockRejectedValue({ code: "LEASE_HELD", message: "\"patch:/a.ts\" is held by pid-2." });
    expect((await failure(() => host.acquireLease({ resource: "patch:/a.ts", ttlMs: 1000 }))).code).toBe(
      "LEASE_HELD",
    );
    invoke.mockRejectedValue({
      code: "LEASE_LOST",
      message: "That lease is gone; whatever it was protecting is no longer safe.",
    });
    expect((await failure(() => host.renewLease({ leaseId: "lease-1", ttlMs: 1000 }))).code).toBe(
      "LEASE_LOST",
    );
  });

  it("存储失败安全失败，不把它读成空闲", async () => {
    invoke.mockRejectedValue({
      code: "STORAGE_UNAVAILABLE",
      message: "The lease store could not be used.",
    });
    const host = createTauriHost();
    expect((await failure(() => host.acquireLease({ resource: "patch:/a.ts", ttlMs: 1000 }))).code).toBe(
      "STORAGE_UNAVAILABLE",
    );
  });

  it("**排队走 lease_wait**，带资源、时长、超时和一个用来取消的 waitId", async () => {
    invoke.mockResolvedValue(LEASE);
    const host = createTauriHost();
    const held = await host.waitLease({ resource: "patch:/a.ts", ttlMs: 30_000, timeoutMs: 5_000 });
    expect(held).toEqual(LEASE);
    const [name, args] = invoke.mock.calls[0] as [string, Record<string, unknown>];
    expect(name).toBe(`${PLUGIN}|lease_wait`);
    expect(args).toMatchObject({ resource: "patch:/a.ts", ttlMs: 30_000, timeoutMs: 5_000 });
    expect(typeof args.waitId).toBe("string");
    // 没取消就不发取消。
    expect(invoke.mock.calls.some(([cmd]) => String(cmd).endsWith("lease_wait_cancel"))).toBe(false);
  });

  it("**取消：发 lease_wait_cancel 给同一个 waitId，当场 CANCELLED**", async () => {
    let releaseWait: (value: unknown) => void = () => undefined;
    invoke.mockImplementation((cmd: string) => {
      if (cmd.endsWith("lease_wait")) {
        return new Promise((resolve) => {
          releaseWait = resolve;
        });
      }
      return Promise.resolve(null);
    });
    const host = createTauriHost();
    const controller = new AbortController();
    const waited = failure(() =>
      host.waitLease({ resource: "patch:/a.ts", ttlMs: 30_000, timeoutMs: 5_000, signal: controller.signal }),
    );
    // `call` 先等 IPC 就绪再 invoke——让 lease_wait 真正发出去之后再取消。
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    // 拒绝是当场的；取消命令经同一条 IPC 随后发出。
    expect((await waited).code).toBe("CANCELLED");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const waitArgs = invoke.mock.calls.find(([cmd]) => String(cmd).endsWith("lease_wait"))?.[1] as Record<string, unknown>;
    expect(invoke).toHaveBeenCalledWith(`${PLUGIN}|lease_wait_cancel`, { waitId: waitArgs.waitId });
    // 原生那边取消之前刚建出了租约：**当场放开**，不留一份没人要的。
    releaseWait({ ...LEASE, id: "lease-late" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(invoke).toHaveBeenCalledWith(`${PLUGIN}|lease_release`, { leaseId: "lease-late" });
  });

  it("等到头是 LEASE_WAIT_TIMEOUT，原样交回", async () => {
    invoke.mockRejectedValue({
      code: "LEASE_WAIT_TIMEOUT",
      message: "\"patch:/a.ts\" did not become available in time; the wait was withdrawn.",
    });
    const host = createTauriHost();
    expect(
      (await failure(() => host.waitLease({ resource: "patch:/a.ts", ttlMs: 1000, timeoutMs: 100 }))).code,
    ).toBe("LEASE_WAIT_TIMEOUT");
  });

  it("形状不对的回执是 HOST_RESPONSE_INVALID", async () => {
    const host = createTauriHost();
    invoke.mockResolvedValue({ resource: "patch:/a.ts" });
    expect((await failure(() => host.acquireLease({ resource: "patch:/a.ts", ttlMs: 1000 }))).code).toBe(
      "HOST_RESPONSE_INVALID",
    );
    invoke.mockResolvedValue("not-an-array");
    expect((await failure(() => host.listLeases())).code).toBe("HOST_RESPONSE_INVALID");
    invoke.mockResolvedValue([{ ...LEASE }]);
    expect((await failure(() => host.listLeases())).code).toBe("HOST_RESPONSE_INVALID");
  });
});
