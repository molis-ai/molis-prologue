/**
 * **怎样够到原生那一侧**：插件名、IPC 的形状、按需加载 `@tauri-apps/api`，以及一条命令的调用和错误归一。
 *
 * Tauri Host 的各块（存储、模型请求、其余命令）都从这里过线，不各自去找全局对象。
 */
import { createPrologueError, errorFromUnknown } from "../../kernel/core/index.js";

export const PLUGIN = "plugin:prologue-host-tauri";

export interface TauriIpc {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
  Channel: new () => { onmessage: ((message: unknown) => void) | null };
}

export async function ipc(): Promise<TauriIpc> {
  const internals = (globalThis as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__;
  if (internals?.invoke === undefined) {
    throw createPrologueError(
      "HOST_TRANSPORT_UNAVAILABLE",
      "Tauri Host is not available. This build must run inside the desktop window, not a browser tab.",
    );
  }
  const mod = (await import("@tauri-apps/api/core")) as {
    invoke: TauriIpc["invoke"];
    Channel: TauriIpc["Channel"];
  };
  return { invoke: mod.invoke, Channel: mod.Channel };
}

export async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  try {
    const api = await ipc();
    return await api.invoke(`${PLUGIN}|${name}`, args);
  } catch (error) {
    throw errorFromUnknown(error);
  }
}
