import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTauriHost } from "../src/tauri.js";
import { createRuntime, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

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

describe("Tauri adapter：线上的形状照原生那侧报的读", () => {
  const holder = globalThis as { __TAURI_INTERNALS__?: unknown };

  beforeEach(() => {
    invoke.mockReset();
    holder.__TAURI_INTERNALS__ = { invoke };
  });

  afterEach(() => {
    delete holder.__TAURI_INTERNALS__;
  });

  it("临时凭据不发送持久写入字段，拒绝后不重试普通写入", async () => {
    const host = createTauriHost();
    const sent: unknown[] = [];
    invoke.mockImplementation(async (_command, args) => {
      sent.push(JSON.parse(JSON.stringify(args)));
      throw { code: "CREDENTIAL_WRITE_FAILED", message: "Unavailable" };
    });
    for (const temporary of [true, false]) {
      const bytes = new Uint8Array([1, 2, 3]);
      const error = await failure(() => host.writeCredential({
        label: "fixture", secret: { plaintext: bytes }, ...(temporary ? { temporary: true } : {}),
      }));
      expect(error.code).toBe("CREDENTIAL_WRITE_FAILED");
      expect([...bytes]).toEqual([0, 0, 0]);
    }
    expect(sent).toEqual([
      { label: "fixture", temporarySecret: [1, 2, 3] },
      { label: "fixture", secret: [1, 2, 3] },
    ]);
  });

  const root = { kind: "authorized-root" as const, id: "r", revision: 1 };
  const receipt = (manifest: Record<string, unknown>) => ({
    ownerSubjectId: "u",
    runtimeInstanceId: "r",
    hostInstanceId: "h",
    clockBaseline: { wallTimeMs: 1, monotonicMs: 1 },
    manifest: {
      schemaVersion: 1,
      protocol: { major: 5, minor: 0 },
      hostInstanceId: "h",
      platform: "macos",
      capabilities: Object.fromEntries(
        ["secrets", "network", "clock", "storage", "sandbox", "workspace.read", "workspace.write", "workspace.command", "resource.intake"]
          .map((name) => [name, "present"]),
      ),
      ...manifest,
    },
  });

  it("区分存储密钥授权、正文校验与普通存储错误，只传递约定的原因", async () => {
    const host = createTauriHost();
    const denied = { code: "STORAGE_ENCRYPTION_UNAVAILABLE", message: "Unavailable", storageKeyAccessDenied: true };
    const read = () => host.storage.readSecure({ kind: "notes", id: "a" });
    invoke.mockRejectedValueOnce(denied);
    const issue = await failure(read);
    expect(issue.code).toBe(denied.code);
    expect(issue.reason).toBe("storage-key-access-denied");
    expect(issue.bodyRejected).toBeUndefined();
    invoke.mockRejectedValueOnce({ ...denied, bodyRejected: true });
    const rejected = await failure(read);
    expect(rejected.bodyRejected).toBe(true);
    expect(rejected.reason).toBeUndefined();
    invoke.mockRejectedValueOnce({ ...denied, code: "STORAGE_UNAVAILABLE" });
    expect((await failure(read)).reason).toBeUndefined();
    invoke.mockRejectedValueOnce({ ...denied, storageKeyAccessDenied: "yes", reason: "arbitrary" });
    expect((await failure(read)).reason).toBeUndefined();
  });

  it("凭据列表保留不可访问的引用和两侧可用项，下次读取重新核实", async () => {
    const ref = (id: string) => ({ kind: "credential", id, revision: 1 });
    const first = { ref: ref("a"), label: "first", state: "ready", version: 2 };
    const blocked = { ref: ref("b"), label: "", state: "unavailable", version: 0 };
    const last = { ref: ref("c"), label: "last", state: "ready", version: 1 };
    const restored = { ref: ref("b"), label: "middle", state: "ready", version: 3 };
    const host = { ...createMemoryHost(), listCredentials: createTauriHost().listCredentials };
    const runtime = await createRuntime({ host, app: { appId: "test.credentials", appVersion: "1.0.0" }, preset: "model-only" });
    try {
      invoke.mockResolvedValueOnce([first, blocked, last]);
      await expect(runtime.credentials.list()).resolves.toEqual([first, blocked, last]);
      expect(invoke).toHaveBeenCalledWith("plugin:prologue-host-tauri|credential_list", {});
      invoke.mockRejectedValueOnce({ code: "STORAGE_UNAVAILABLE", message: "Index unavailable." });
      await expect(runtime.credentials.list()).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      invoke.mockResolvedValueOnce([first, restored, last]);
      await expect(runtime.credentials.list()).resolves.toEqual([first, restored, last]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("不可访问的条目仍须遵守凭据元数据边界", async () => {
    invoke.mockResolvedValueOnce([{
      ref: { kind: "credential", id: "b", revision: 1 }, label: "", state: "unavailable", version: 0, secret: "fixture",
    }]);
    await expect(createTauriHost().listCredentials()).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
  });

  it("rejects a shell that would ignore the requested window before any workspace command", async () => {
    invoke.mockResolvedValueOnce(receipt({ protocol: { major: 3, minor: 0 } }));
    await expect(createTauriHost().handshake({ app: { appId: "a", appVersion: "1" } }))
      .rejects.toMatchObject({ code: "HOST_PROTOCOL_MISMATCH" });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("requires native acknowledgement only when a request carries address restrictions", async () => {
    const host = createTauriHost();
    const input = { channel: "mcp" as const, authScheme: "none" as const, endpoint: "https://login.example/token", body: new Uint8Array(), timeoutMs: 500 };
    const addressPolicy = { loopback: false, privateNetwork: false };
    invoke.mockResolvedValueOnce({ id: "scoped", addressPolicyApplied: true });
    await expect(host.prepareModelNetwork({ ...input, addressPolicy })).resolves.toEqual({ id: "scoped" });
    expect(invoke).toHaveBeenLastCalledWith("plugin:prologue-host-tauri|model_network_prepare", {
      request: expect.objectContaining({ addressPolicy }),
    });

    invoke.mockResolvedValueOnce({ id: "older-shell" }).mockResolvedValueOnce(undefined);
    await expect(host.prepareModelNetwork({ ...input, addressPolicy })).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
    expect(invoke).toHaveBeenLastCalledWith("plugin:prologue-host-tauri|model_network_cancel", { handle: { id: "older-shell" } });

    invoke.mockResolvedValueOnce({ id: "ordinary" });
    await expect(host.prepareModelNetwork(input)).resolves.toEqual({ id: "ordinary" });
  });

  it("授权回执保留单次句柄、调用方的权限 id 和物理目录的租约标识", async () => {
    const grant = { ref: root, displayName: "notes", durableKey: "notes-policy", leaseKey: "root-canonical" };
    invoke.mockResolvedValueOnce(grant);
    const received = await createTauriHost().authorizeRoot({ path: "/notes", id: "notes-policy" });
    expect(received).toEqual(grant);
    expect(invoke).toHaveBeenCalledWith("plugin:prologue-host-tauri|workspace_authorize", { path: "/notes", id: "notes-policy" });
  });

  it("握手里的出网声明和 detached 来自原生那侧，不在 JS 里写死", async () => {
    invoke.mockResolvedValueOnce(receipt({ enterpriseNetwork: { proxy: "system", trust: "bundled+extra" }, detached: true }));
    const shook = await createTauriHost().handshake({ app: { appId: "a", appVersion: "1" } });
    expect(shook.manifest.enterpriseNetwork).toEqual({ proxy: "system", trust: "bundled+extra" });
    expect(shook.manifest.detached).toBe(true);
    // 读不出来就没有，不猜。
    invoke.mockResolvedValueOnce(receipt({ enterpriseNetwork: { proxy: "socks", trust: "bundled" } }));
    const unclear = await createTauriHost().handshake({ app: { appId: "a", appVersion: "1" } });
    expect(unclear.manifest.enterpriseNetwork).toBeUndefined();
    expect(unclear.manifest.detached).toBe(false);
  });

  it("钩子通道的放行跟着过线；按字节读走 base64；搜索读取统一走目录与原文口", async () => {
    const host = createTauriHost();
    invoke.mockResolvedValueOnce(undefined);
    await host.allowNetwork({ hook: true });
    expect(invoke).toHaveBeenLastCalledWith("plugin:prologue-host-tauri|network_allow", {
      model: false, web: false, mcp: false, hook: true, loopback: false,
    });
    const file = { path: "file", current: null, restored: "0".repeat(64), byteLengths: { current: null, restored: 0 } };
    const preview = (item: unknown) => {
      invoke.mockResolvedValueOnce({ checkpointId: "checkpoint", fingerprint: "sample", files: [item] });
      return host.previewRewind({ rootRef: root, checkpointId: "checkpoint" });
    };
    expect((await preview(file)).files[0]?.byteLengths).toEqual(file.byteLengths);
    await expect(preview({ ...file, byteLengths: { restored: -1 } })).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    invoke.mockResolvedValueOnce({ bytes: "AP8=", totalBytes: 2, digest: "d", mediaType: null });
    const read = await host.readBytes({ rootRef: root, path: "a.bin", offset: 0, length: 2 });
    expect([...read.bytes]).toEqual([0, 255]);
    invoke.mockResolvedValueOnce({ bytes: [0, 255], totalBytes: 2, digest: "d" });
    await expect(host.readBytes({ rootRef: root, path: "a.bin", offset: 0, length: 2 }))
      .rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    invoke.mockResolvedValueOnce({ entries: [{ path: "a.ts", kind: "file" }] });
    const dir = await host.listDir({ rootRef: root, path: "." });
    const path = dir.entries[0]!.path;
    expect(path).toBe("a.ts");
    invoke.mockResolvedValueOnce({ path, text: "line one\nx", digest: "content" });
    expect((await host.readFile({ rootRef: root, path })).text).toBe("line one\nx");
  });

  it("模型答复的点名字段原样过线，静默掐断也报；壳交回认不出的形状就说清楚", async () => {
    holder.__TAURI_INTERNALS__ = { invoke };
    const host = createTauriHost();
    invoke.mockResolvedValueOnce({ id: "call-1" });
    const handle = await host.prepareModelNetwork({ channel: "model", endpoint: "https://api.example.com/v1", body: new Uint8Array(), timeoutMs: 1000, authScheme: "none",
      answerFields: { headers: ["X-Max"], rejection: ["code"] } });
    expect(invoke.mock.lastCall![1]).toMatchObject({ request: { answerFields: { headers: ["x-max"], rejection: ["code"] } } });
    const known = { status: "failed", dispatched: true, retryable: true, retryAfterMs: 1000 };
    const answer = { status: 503, headers: { "x-max": "1" }, rejection: { code: "busy", retryable: true } };
    invoke.mockResolvedValueOnce({ ...known, answer });
    expect(await host.inspectModelNetwork(handle)).toEqual({ ...known, answer });
    invoke.mockResolvedValueOnce({ ...known, retryable: false, idleTimedOut: true });
    expect(await host.inspectModelNetwork(handle)).toEqual({ ...known, retryable: false, idleTimedOut: true });
    invoke.mockResolvedValueOnce({ ...known, answer: { status: 503, headers: { "x-max": ["1"] }, rejection: {} } });
    await expect(host.inspectModelNetwork(handle)).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    await expect(host.prepareModelNetwork({ channel: "model", endpoint: "https://api.example.com/v1", body: new Uint8Array(), timeoutMs: 1000, authScheme: "none",
      answerFields: { headers: ["set-cookie"] } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  });
});
