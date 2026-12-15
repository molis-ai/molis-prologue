import { freezeObjectiveVerifiers } from "../../agent/core/index.js";
import type { CreateRuntimeInput, Runtime } from "./runtime.js";
import { createPrologueError, isPrologueError, mintRef } from "../../kernel/core/index.js";
import { snapshotModuleConfig } from "./config.js";
import { assembleOpening } from "./assemble-opening.js";
import { assembleStorage, assembleCatalogs } from "./assemble-storage.js";
import { assembleAudit, assembleHooksAndMcp, assembleModelSurfaces } from "./assemble-integrations.js";
import {
  assembleSubagents,
  assembleSessionState,
  assembleDeliveryAndWaits,
} from "./assemble-orchestration.js";
import { assembleDomains } from "./assemble-domains.js";
import { restoreDurableState } from "./assemble-recovery.js";
import { assembleToolDeps, assembleMutation } from "./assemble-tooling.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { buildRuntimeHandle } from "./runtime-handle.js";
import { pushLedgerFailure } from "./runtime-support.js";

/**
 * 装配一台 Runtime。
 *
 * 这个函数只负责**把几相按顺序接起来**：握手 → 存储与副作用链 → 各张目录 → 审计、钩子与 MCP →
 * 编排那一侧 → 领域注册表 → 读回落盘的东西 → 工具与写入口的接线 → 句柄。每一相是 `assemble-*.ts` 里
 * 的一个具名函数，读什么、产出什么写在它的签名里（`RuntimeScope` 见 `runtime-scope.ts`）。
 *
 * **顺序不能换**：第一相是整条链上唯一先碰 Host 的；后面每一相只读前面各相已经放进来的东西。
 */
export async function createRuntime(
  input: CreateRuntimeInput,
): Promise<Runtime> {
  return (await assembleRuntime(input)).runtime;
}

/** Assemble the owners before handing the application its public view. */
export async function assembleRuntime(input: CreateRuntimeInput): Promise<RuntimeScope> {
  input = { ...input,
    ...(input.defaults && { defaults: { ...input.defaults,
      ...(input.defaults.retry && { retry: Object.freeze({ ...input.defaults.retry }) }) } }),
    ...(input.config === undefined ? {} : { config: snapshotModuleConfig(input.config) }),
    ...(input.objectiveVerifiers === undefined ? {} : { objectiveVerifiers: freezeObjectiveVerifiers(input.objectiveVerifiers) }),
  };
  let published: Runtime | undefined;
  const opening = { input, ...(await assembleOpening(input)), get runtime(): Runtime {
    if (published === undefined) throw createPrologueError("RUNTIME_NOT_READY", "The Runtime handle is not available during assembly.");
    return published;
  } };
  // Object.assign 的返回交集逐相扩宽；每个阶段只能消费前面已构造的成员。
  let storage: ReturnType<typeof assembleStorage> | undefined;
  let integrations: ReturnType<typeof assembleHooksAndMcp> | undefined;
  let sessionState: ReturnType<typeof assembleSessionState> | undefined;
  let delivery: ReturnType<typeof assembleDeliveryAndWaits> | undefined;
  try {
    const s = Object.assign(opening, (storage = assembleStorage(opening)));
    const catalogs = Object.assign(s, assembleCatalogs(s));
    const audit = Object.assign(catalogs, assembleAudit(catalogs));
    const i = Object.assign(audit, (integrations = assembleHooksAndMcp(audit)));
    const subagents = Object.assign(i, assembleSubagents(i));
    const sessions = Object.assign(subagents, (sessionState = assembleSessionState(subagents)));
    const models = Object.assign(sessions, assembleModelSurfaces(sessions));
    const d = Object.assign(models, (delivery = assembleDeliveryAndWaits(models)));
    const domains = Object.assign(d, assembleDomains(d));
    await restoreDurableState(domains);
    const tools = Object.assign(domains, assembleToolDeps(domains));
    const mutation = Object.assign(tools, assembleMutation(tools));
    published = buildRuntimeHandle(mutation);
    // A parked question answered just before a crash (settled, not yet handed over) is handed over before the handle is out;
    // a failure there is recorded and tried again by the next inspect or answer, and the session refuses new runs meanwhile.
    for (const session of new Set([...mutation.parkedRuns.byRun.values()].map((one) => one.session))) {
      await published.sessions.inspectRecovery(mintRef("session", session)).catch((error: unknown) => {
        pushLedgerFailure(mutation.ledgerFailures, { kind: "run-park-delivery-failed",
          detail: `session ${session}: its parked runs could not be looked at on reopen; the next inspect or answer tries again`,
          ...(isPrologueError(error) ? { code: error.code } : {}) });
      });
    }
    // Continuations that became eligible while nobody was here (or were handed back on reopen) go on now that the handle is
    // out: putting the wait's word into a session goes through the handle's own entries.
    void mutation.continuations.resume().catch(() => undefined);
    mutation.queue.resumeTimers();
    mutation.checkLane.resumeTimers();
    return mutation;
  } catch (error) {
    opening.cells.state = "failed";
    try { sessionState?.queue.detachTimers(); } catch { /* ignore rollback error */ }
    try { delivery?.checkLane.detachTimers(); } catch { /* ignore rollback error */ }
    try { delivery?.waits.close(); } catch { /* ignore rollback error */ }
    try { delivery?.continuations.close(); } catch { /* ignore rollback error */ }
    try { delivery?.detachSubscriptions(); } catch { /* ignore rollback error */ }
    try { storage?.runPermissions?.close(); } catch { /* ignore rollback error */ }
    try { if (integrations && !integrations.mcpShutdown.signal.aborted) integrations.mcpShutdown.abort(); } catch { /* ignore rollback error */ }
    await sessionState?.modelResponses.close().catch(() => undefined);
    await opening.patterns.close().catch(() => undefined);
    try { storage?.store.close(); } catch { /* ignore rollback error */ }
    throw error;
  }
}

/** 每个 scope 名字都由某一相导出——漏一个，下面这行就编译不过。 */
type Assembled = Awaited<ReturnType<typeof assembleOpening>> &
  ReturnType<typeof assembleStorage> &
  ReturnType<typeof assembleCatalogs> &
  ReturnType<typeof assembleAudit> &
  ReturnType<typeof assembleHooksAndMcp> &
  ReturnType<typeof assembleSubagents> &
  ReturnType<typeof assembleSessionState> &
  ReturnType<typeof assembleModelSurfaces> &
  ReturnType<typeof assembleDeliveryAndWaits> &
  ReturnType<typeof assembleDomains> &
  ReturnType<typeof assembleToolDeps> &
  ReturnType<typeof assembleMutation>;
type NotAssembled = Exclude<keyof RuntimeScope, keyof Assembled | "input" | "runtime">;
type AssertTrue<T extends true> = T;
export type EveryNameAssembled = AssertTrue<[NotAssembled] extends [never] ? true : false>;
