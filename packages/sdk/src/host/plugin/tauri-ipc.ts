/**
 * **怎样够到原生那一侧**：插件名、IPC 的形状、按需加载 `@tauri-apps/api`，以及一条命令的调用和错误归一。
 *
 * Tauri Host 的各块（存储、模型请求、其余命令）都从这里过线，不各自去找全局对象。
 */
import { createPrologueError, errorFromUnknown, isProviderReason, type PrologueError } from "../../kernel/core/index.js";

export const PLUGIN = "plugin:prologue-host-tauri";

export interface TauriIpc {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
  Channel: new () => { onmessage: ((message: unknown) => void) | null };
}

// Execution and immediate cancellation can enter this loader in the same tick.
// Share only the in-flight import, not the Host, credentials or capability check.
let loading: Promise<TauriIpc> | undefined;
export async function ipc(): Promise<TauriIpc> {
  const internals = (globalThis as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__;
  if (internals?.invoke === undefined) {
    throw createPrologueError(
      "HOST_TRANSPORT_UNAVAILABLE",
      "Tauri Host is not available. This build must run inside the desktop window, not a browser tab.",
    );
  }
  loading ??= import("@tauri-apps/api/core").finally(() => { loading = undefined; });
  const mod = await loading;
  return { invoke: mod.invoke, Channel: mod.Channel };
}

export async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  try {
    const api = await ipc();
    return await api.invoke(`${PLUGIN}|${name}`, args);
  } catch (error) {
    throw hostError(error);
  }
}

/** 原生那侧只在出网错误上带细节（`HostErrorDetail`）。别的码一概不读这几个键。 */
const NETWORK_ERROR_CODES: ReadonlySet<string> = new Set(["MODEL_HTTP_ERROR", "MODEL_NETWORK_FAILED"]);

/**
 * 原生 Host 的错误信封 → `PrologueError`。码和消息照 `errorFromUnknown` 归一；出网错误上另按白名单读三样有界的
 * 细节：`status`（400–599）、闭集 `providerReason`、只认 `true` 的 `retryable`——对方原文从来不在信封上，
 * 别的键一概不看。**只在这条线上读**：工具、插件抛的带码对象保持它们自己的形状。
 */
export function hostError(raw: unknown): PrologueError {
  const base = errorFromUnknown(raw);
  if (base.code === "STORAGE_ENCRYPTION_UNAVAILABLE" && typeof raw === "object" && raw !== null &&
      "bodyRejected" in raw && raw.bodyRejected === true)
    return createPrologueError(base.code, base.safeMessage, { bodyRejected: true });
  if (base.code === "STORAGE_ENCRYPTION_UNAVAILABLE" && typeof raw === "object" && raw !== null &&
      "storageKeyAccessDenied" in raw && raw.storageKeyAccessDenied === true)
    return createPrologueError(base.code, base.safeMessage, { reason: "storage-key-access-denied" });
  if (base === raw || typeof raw !== "object" || raw === null || !NETWORK_ERROR_CODES.has(base.code)) return base;
  const held = raw as { status?: unknown; providerReason?: unknown; retryable?: unknown };
  const detail = {
    ...(typeof held.status === "number" ? { status: held.status } : {}),
    ...(isProviderReason(held.providerReason) ? { providerReason: held.providerReason } : {}),
    ...(held.retryable === true ? { retryable: true } : {}),
  };
  return Object.keys(detail).length === 0 ? base : createPrologueError(base.code, base.safeMessage, detail);
}
