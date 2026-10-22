import { createPrologueError, type ClockReading } from "../../kernel/core/index.js";
import type { ModelNetworkHandle, ModelNetworkPort } from "../../host/core/index.js";

/** 一次 Run 的模型能力：只给网络窄口，关口后迟到的准备与帧不能重新派出。 */
export function createAgentNetworkBoundary(input: {
  readonly host: ModelNetworkPort;
  readonly now: () => Promise<ClockReading>;
  readonly deadlineMs: number | undefined;
  /** 检查已经装入请求的引用仍可用；循环插件不能越过实际网络派发口。 */
  readonly beforeDispatch?: () => Promise<void | (() => void)>;
}) {
  const handles = new Map<string, ModelNetworkHandle>();
  let closed = false;
  const assertActive = (): void => {
    if (closed) throw createPrologueError("AGENT_CONTROL_INVALID", "This run's model network is closed.");
  };
  const assertOwned = (handle: ModelNetworkHandle): void => {
    if (!handles.has(handle.id)) throw createPrologueError("AGENT_CONTROL_INVALID", "This model handle does not belong to this run.");
  };
  const expired = () => createPrologueError("AGENT_BUDGET_EXCEEDED", "This run reached its wall-clock budget; no further work was dispatched.");
  const assertOpen = async (): Promise<void> => {
    assertActive();
    if (input.deadlineMs === undefined) return;
    const remaining = input.deadlineMs - (await input.now()).monotonicMs;
    if (remaining <= 0) throw expired();
  };
  const port = Object.freeze<ModelNetworkPort>({
    async prepareModelNetwork(request) {
      if (request.channel !== "model") throw createPrologueError("AGENT_CONTROL_INVALID", "An Agent loop's network port only dispatches model requests.");
      if (request.imageDownloadOf !== undefined) assertOwned(request.imageDownloadOf);
      await assertOpen();
      assertActive();
      // 墙钟归 Agent 统一裁决；Host 的请求超时只保留 App 自己的那一份。
      const handle = await input.host.prepareModelNetwork(request);
      if (closed) {
        await input.host.cancelModelNetwork(handle);
        throw createPrologueError("AGENT_CONTROL_INVALID", "This run ended while its model request was being prepared.");
      }
      handles.set(handle.id, handle);
      return handle;
    },
    async executeModelNetwork(request) {
      await assertOpen();
      const assertCurrent = await input.beforeDispatch?.();
      // No await between the owner's final synchronous version check and Host dispatch.
      assertCurrent?.();
      assertActive();
      assertOwned(request.handle);
      return input.host.executeModelNetwork({
        ...request,
        onFrame: (frame) => { if (!closed) request.onFrame(frame); },
        ...(request.onResponse === undefined ? {} : { onResponse: (info) => { if (!closed) request.onResponse?.(info); } }),
        ...(request.onBytes === undefined ? {} : { onBytes: (bytes) => { if (!closed) request.onBytes?.(bytes); } }),
      });
    },
    async cancelModelNetwork(handle) { assertOwned(handle); return input.host.cancelModelNetwork(handle); },
    async inspectModelNetwork(handle) { assertOwned(handle); return input.host.inspectModelNetwork(handle); },
  });
  return {
    port,
    expired,
    close() {
      if (closed) return;
      closed = true;
      // 取消不能卡住终态；Host 仍是取消与实际网络状态的主人。
      for (const handle of handles.values()) void input.host.cancelModelNetwork(handle).catch(() => undefined);
    },
  };
}
