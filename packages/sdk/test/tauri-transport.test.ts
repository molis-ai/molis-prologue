import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTauriHost } from "../src/tauri.js";
import type { PrologueError } from "../src/index.js";

/*
 * 没有 Tauri 桥（不在桌面窗口里）时，Host 必须**明确不可用**，不能静默退化成
 * 「什么都没发生」。`HOST_TRANSPORT_UNAVAILABLE` 是「不可用」类错误码里此前唯一
 * 没有测试引用的一个。
 */
const invoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args?: Record<string, unknown>) => invoke(cmd, args),
  Channel: class Channel {
    onmessage: ((message: string) => void) | null = null;
  },
}));

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
}

describe("Tauri adapter：没有桌面窗口里的桥时明确不可用", () => {
  const holder = globalThis as { __TAURI_INTERNALS__?: unknown };
  let saved: unknown;

  beforeEach(() => {
    invoke.mockReset();
    saved = holder.__TAURI_INTERNALS__;
    delete holder.__TAURI_INTERNALS__;
  });

  afterEach(() => {
    if (saved === undefined) {
      delete holder.__TAURI_INTERNALS__;
    } else {
      holder.__TAURI_INTERNALS__ = saved;
    }
  });

  it("任何一次 Host 调用都报 HOST_TRANSPORT_UNAVAILABLE，说得出该在桌面窗口里跑，一次 IPC 都没发", async () => {
    const host = createTauriHost();
    const error = await failure(() => host.readClock());
    expect(error.code).toBe("HOST_TRANSPORT_UNAVAILABLE");
    expect(error.message).toContain("desktop window");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("桥在但没有 invoke 也一样：不是半截可用", async () => {
    holder.__TAURI_INTERNALS__ = {};
    const host = createTauriHost();
    const error = await failure(() => host.readClock());
    expect(error.code).toBe("HOST_TRANSPORT_UNAVAILABLE");
    expect(invoke).not.toHaveBeenCalled();
  });
});
