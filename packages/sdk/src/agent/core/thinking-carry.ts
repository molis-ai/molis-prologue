/**
 * **上一跑想过的，这一跑还能不能带。** 思考本身留在会话那一处（`session/core/kept-thinking.ts`），这里只判三件事：
 *
 *  · **还是不是同一个读者、同一个对象。** 身份、角色、根、挂载变了，换了模型、端点、协议或凭据，关了思考，都不带，换回来也不恢复；
 *  · **给模型看过的还在不在。** 记忆、资源、存下的输出、用过的方法，有一样撤了、删了，**到此为止的思考全部丢掉**，不只是可能引到它的
 *    那一段——读不出哪一段引过它。所以记着看过什么（只记引用和版本），开跑时、每次发出和压缩前、派出那一刻都再问；
 *  · **停下来时留什么。** 留的就是这一跑下一次请求本来会带的：压缩拿走的、丢掉过的都不在里面。换过角色、挂过资料源的那一跑不留。
 *
 * 分叉、交接出来的会话是另一条，从没有开始；子任务是自己的会话，各留各的。
 */
import { replyKey, type ReplySource, type ThinkingStore } from "../../session/core/index.js";
import type { MemoryReadSnapshot } from "../../memory/core/index.js";
import { sameNativeTarget, type ModelParams, type ModelTarget, type ResourceBinding, type ToolCall } from "../../model/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";
import { isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { memoryAssociation } from "./agent-memory-admission.js";
import type { RunMemoryBinding, RunMemoryContext } from "./agent-memory-context.js";
import { revalidateTextResourceBindings } from "./agent-materials.js";
import { sameCalls, thinkingToKeep, thoughtOver, wantsThinking, type RunThinking } from "./thinking.js";

/** 模型看过、而且以后可能撤掉的。只有引用和版本，没有内容。 */
export interface ShownToModel {
  readonly outputs: Set<string>;
  readonly resources: Map<string, ResourceBinding>;
  readonly memories: Map<string, MemoryReadSnapshot>;
  /** 目录里列给它看过的方法，和当时登记的那一份；`read`：正文也看过。 */
  readonly skills: Map<string, { readonly registered: object; readonly read: boolean }>;
}
const copyOf = (shown?: ShownToModel): ShownToModel => ({ outputs: new Set(shown?.outputs), resources: new Map(shown?.resources),
  memories: new Map(shown?.memories), skills: new Map(shown?.skills) });

/** 按这一跑此刻的权限问：这一样现在还能不能给模型看。 */
export interface MayShow {
  /** 存下的输出，或 {@link sourceName} 起了名的一样。 */
  readonly output: (id: string) => boolean;
  readonly skill: (id: string) => object | undefined;
  /** 方法在目录里那一条写的是什么，取成摘要。 */
  readonly listing: (id: string) => string | undefined;
}

/** 摘要的来源单子跟着检查点落盘，只有字。存下的输出写它的编号，资源和方法的目录另起一个名字。 */
export const sourceName = {
  resource: ({ ref, as }: ResourceBinding): string => `resource:${as}:${String(ref.revision)}:${ref.id}`,
  listing: (id: string, print: string): string => `skill:${print}:${id}`,
};

/** 单子上起了名的那一样还在不在。不是起了名的，不归这里答。 */
export function namedSourceUsable(name: string, by: { readonly resources: Pick<ResourceStore, "assertUsable" | "assertUsableAs">; readonly listing: MayShow["listing"] }, nowMs: number): boolean | undefined {
  const resource = /^resource:(original|derived):(\d+):(.+)$/s.exec(name);
  if (resource) return stillUsable(by.resources, { ref: { kind: "resource", id: resource[3]!, revision: Number(resource[2]) }, as: resource[1] as ResourceBinding["as"] }, nowMs);
  const listed = /^skill:([0-9a-f]+):(.+)$/s.exec(name);
  return listed ? by.listing(listed[2]!) === listed[1] : undefined;
}

function stillUsable(resources: Pick<ResourceStore, "assertUsable" | "assertUsableAs">, binding: ResourceBinding, nowMs: number): boolean {
  try { revalidateTextResourceBindings(resources, [binding], nowMs); return true; } catch { return false; }
}

/** 一跑开始：上一跑留下的还能不能带，带了什么；跑着的时候记下看过什么；停下来时留给下一跑。 */
export async function openThinking(input: {
  readonly store: ThinkingStore<ShownToModel>;
  readonly session: string;
  /** 会话的状态从开跑到现在没变过。 */
  readonly unchanged: () => boolean;
  readonly target: ModelTarget & { readonly params?: ModelParams };
  /** 说不清谁读得到时不给：不带，也不留。 */
  readonly readers: string | undefined;
  /** 这一跑接不接着前面的历史。 */
  readonly continues: boolean;
  readonly resources: Pick<ResourceStore, "assertUsable" | "assertUsableAs">;
  readonly refreshMemory: RunMemoryBinding["refreshReads"] | undefined;
  readonly checkMemory: RunMemoryBinding["checkReads"] | undefined;
  readonly assertVersions: (entries: readonly { readonly id: string; readonly version: number }[]) => void;
  readonly may: (nowMs: number) => MayShow;
  readonly nowMs: number;
}) {
  const { store, session, target, readers } = input;
  const holds = (check: () => void): boolean => { try { check(); return true; } catch { return false; } };

  function gone(shown: ShownToModel, may: MayShow, nowMs: number): (() => void)[] {
    const lost = <T>(of: { keys(): Iterable<string>; delete(key: string): unknown }, still: (key: string) => T): (() => void)[] =>
      [...of.keys()].filter(key => !still(key)).map(key => () => { of.delete(key); });
    return [
      ...lost(shown.outputs, may.output),
      ...lost(shown.skills, id => may.skill(id) === shown.skills.get(id)!.registered),
      ...lost(shown.resources, id => stillUsable(input.resources, shown.resources.get(id)!, nowMs)),
      ...lost(shown.memories, key => holds(() => { const { ref, version } = shown.memories.get(key)!.target; input.assertVersions([{ id: ref.id, version }]); })),
    ];
  }
  /** 版本没变，读的许可也可能收回了：这一句要问记忆那一侧。问不成的当作不能再看。 */
  async function forgetMemory(shown: ShownToModel, inWindow: ReadonlySet<string>, signal?: AbortSignal): Promise<boolean> {
    const asked = [...shown.memories].filter(([key]) => !inWindow.has(key));
    if (asked.length < 1) return false;
    const refused = await input.refreshMemory?.(asked.map(([, snapshot]) => snapshot), signal).catch((error: unknown) => {
      if (isPrologueError(error) && error.code === "CANCELLED") throw error;
      return undefined;
    });
    const lost = asked.filter(([, snapshot]) => refused?.includes(snapshot) ?? true);
    for (const [key] of lost) shown.memories.delete(key);
    return lost.length > 0;
  }

  const kept = input.continues ? store.get(session) : undefined;
  const brings = kept !== undefined && kept.readers === readers && sameNativeTarget(kept.target, target) && target.params?.thinking !== "disabled" &&
    gone(kept.shown, input.may(input.nowMs), input.nowMs).length < 1 && !await forgetMemory(kept.shown, new Set());
  if (kept !== undefined && !brings) store.drop(session);
  const earlier = new Map(brings ? kept.steps : undefined);
  const shown = copyOf(brings ? kept.shown : undefined);

  return {
    /** 这一步能不能照原样送回去：思考在手上，或者它没有、对方也不要。 */
    takes(reply: ReplySource, calls: readonly Pick<ToolCall, "id" | "input">[]): boolean {
      const own = earlier.get(replyKey(reply) ?? "");
      if (own !== undefined) return sameCalls(own.native, calls);
      // Messages 协议的思考账上看得见有没有；私有回传的那一种看不见，不知道就当有。
      return !wantsThinking(target, target.params) || (target.protocol === "anthropic-compatible" && reply.thought !== true);
    },
    showResources(bindings: readonly ResourceBinding[]): void { for (const one of bindings) shown.resources.set(one.ref.id, one); },
    /** `read`：正文给它看了；不然只是目录里列了一条。 */
    showSkill(id: string, registered: object | undefined, read: boolean): void {
      if (registered) shown.skills.set(id, { registered, read: read || shown.skills.get(id)?.read === true });
    },
    /** 开跑之后交给内置循环的那一份。 */
    forRun(run: { readonly id: string; readonly may: (nowMs: number) => MayShow; readonly memory: RunMemoryContext; readonly mayKeep: () => boolean }): RunThinking {
      /** 记忆的许可当场能收回：问过的那一次给的凭据，派出那一刻再问它。 */
      let memoryStands: () => void = () => undefined;
      return {
        run: run.id, earlier,
        async refresh(history, nowMs, signal) {
          const may = run.may(nowMs);
          const inWindow = new Map(history.flatMap(record => record.memory?.sources ?? []).map(source => [memoryAssociation(source), source]));
          const lost = gone(shown, may, nowMs);
          for (const forget of lost) forget();
          const memoryLost = await forgetMemory(shown, new Set(inWindow.keys()), signal);
          for (const record of history) {
            // 早就不在的不算「后来撤了」：记下的都是这一刻还看得到的。
            for (const id of [...record.observationIds ?? [], ...(record.resourceRef ? [record.resourceRef.id] : [])]) {
              if (!shown.outputs.has(id) && may.output(id)) shown.outputs.add(id);
            }
            if (record.imageRef) shown.resources.set(record.imageRef.id, { ref: record.imageRef, as: "original" });
          }
          for (const [key, source] of inWindow) if (!shown.memories.has(key)) shown.memories.set(key, run.memory.admission.snapshot(source));
          memoryStands = () => undefined;
          const quoted = history.some(thoughtOver) ? [...shown.memories.values()] : [];
          if (quoted.length > 0) {
            const granted = await input.checkMemory?.(quoted.map(({ target: { ref, version }, readMode }) => ({ ref: ref as ExactRef<"memory">, version, readMode }))).catch(() => undefined);
            // Taken back since the question just above: nobody can say which, so none of it counts as readable.
            if (granted === undefined) { shown.memories.clear(); return true; }
            memoryStands = granted;
          }
          return lost.length > 0 || memoryLost;
        },
        lost: nowMs => !holds(memoryStands) || gone(shown, run.may(nowMs), nowMs).length > 0,
        quotable(nowMs) {
          const may = run.may(nowMs), listed = [...shown.skills].map(([id, skill]) => skill.read ? undefined : may.listing(id) && sourceName.listing(id, may.listing(id)!));
          if (shown.memories.size > 0 || listed.includes(undefined)) return undefined;
          return [...shown.outputs, ...[...shown.resources.values()].map(sourceName.resource), ...listed.filter(name => name !== undefined)];
        },
        keep(history, last) {
          store.drop(session);
          if (readers === undefined || !input.unchanged() || !run.mayKeep()) return;
          const steps = thinkingToKeep(history, last);
          if (steps.size > 0) store.put(session, { target: last, readers, steps, shown });
        },
      };
    },
  };
}

export type ThinkingCarry = Awaited<ReturnType<typeof openThinking>>;
