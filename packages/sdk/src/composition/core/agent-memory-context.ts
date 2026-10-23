import { createPrologueError, mintRef } from "../../kernel/core/index.js";
import { DEFAULT_MEMORY_POLICY_BUDGETS, type MemoryStore, type MemoryEntry } from "../../memory/core/index.js";
import {
  contextItem, fitMemoryItems, measureMemoryMessages, packContext,
  type ContextItem, type ContextPack, type MemoryMessageProjection,
  type MemoryMessageMeasurement, type TokenCounter,
} from "../../context/core/index.js";
import type { FrozenStart } from "../../agent/core/index.js";
import type { ModelMessage } from "../../model/core/index.js";
import type { MemoryChoice } from "./agent-run-launch.js";

export interface SelectedRunMemory {
  readonly items: readonly ContextItem[];
  readonly budgetTokens: number;
  readonly choice: MemoryChoice;
}

export async function chooseMemory(input: {
  readonly frozen: FrozenStart;
  readonly memory: MemoryStore;
  readonly receiptId: string;
  readonly appId: string;
  readonly messages: readonly ModelMessage[];
}): Promise<SelectedRunMemory> {
  const budget = input.frozen.memory.budgetChars ?? 2000;
  const unavailable: string[] = [];
  let entries: MemoryEntry[] = [];
  let segmentation: MemoryChoice["segmentation"] = "given";
  let retrieval: MemoryChoice["retrieval"];
  if (input.frozen.memory.pinned !== undefined) {
    for (const ref of input.frozen.memory.pinned) {
      const entry = await input.memory.get(ref, { readMode: input.frozen.memory.readMode ?? "task" });
      if (entry === undefined) unavailable.push(ref.id);
      else entries.push(entry);
    }
  } else {
    const text = input.messages.map((message) => message.text).join(" ");
    const result = await input.memory.recall({
      receiptId: input.receiptId,
      scopes: input.frozen.memory.scopes ?? [{ scope: "app", owner: input.appId }], text,
      readMode: input.frozen.memory.readMode ?? "task",
    });
    if (result.outcome === "cancelled") throw createPrologueError("CANCELLED", "Memory recall was cancelled.");
    // Recall is optional task context. Failed retrieval contributes no body and
    // remains distinguishable from an ordinary empty result in the Run event.
    retrieval = { receiptId: result.receiptId, outcome: result.outcome,
      ...(result.errorCode === undefined ? {} : { errorCode: result.errorCode }) };
    entries = result.hits.map((hit) => hit.entry);
    segmentation = result.segmentation;
  }
  // pinned 与跨范围合并也经过 Memory 的 canonical 重读、去重和整批预算求交。
  const packed = await input.memory.toContextItems({
    hits: entries.map((entry) => ({ entry, score: 1, by: "keyword" as const })),
    readMode: input.frozen.memory.readMode ?? "task",
  }, budget);
  const injected = packed.map((entry) => ({ id: entry.ref.id, version: entry.version }));
  const selected = new Set(injected.map((entry) => entry.id));
  const omitted = [...new Map(entries.filter((entry) => !selected.has(entry.ref.id))
    .map((entry) => [entry.ref.id, { id: entry.ref.id, version: entry.version }])).values()];
  const items = packed.map((entry) => contextItem({ source: "memory-recall", text: entry.text, origin: entry.origin,
    memory: { receiptId: input.receiptId, ref: entry.ref, version: entry.version } }));
  return {
    items,
    budgetTokens: Math.min(packed.length === 0 ? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens : Number.MAX_SAFE_INTEGER,
      ...packed.map((entry) => entry.budgetTokens ?? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens),
      input.frozen.memory.budgetTokens ?? Number.MAX_SAFE_INTEGER),
    choice: {
      method: input.frozen.memory.pinned !== undefined ? "pinned" : "recall",
      segmentation,
      ...(retrieval === undefined ? {} : { retrieval }),
      injected: Object.freeze(injected),
      omitted: Object.freeze(omitted),
      unavailable: Object.freeze(unavailable),
    },
  };
}


/** One Run's canonical selection and final-use gate. It owns no persistent ledger. */
export function createRunMemoryContext(input: {
  readonly selected: SelectedRunMemory | undefined;
  readonly memory: MemoryStore | undefined;
  readonly counter: TokenCounter;
  readonly budgetTokens?: number;
  readonly readMode: "explicit" | "task";
  readonly assertVersions: (entries: readonly { readonly id: string; readonly version: number }[]) => void;
}) {
  const canonical = input.selected?.items ?? [];
  const budgetTokens = Math.min(input.selected?.budgetTokens ?? 0, input.budgetTokens ?? Number.MAX_SAFE_INTEGER);
  const fitted = fitMemoryItems({ items: canonical, counter: input.counter, budgetTokens });
  const measure = (messages: readonly MemoryMessageProjection[], budget = budgetTokens) =>
    measureMemoryMessages({ messages, canonical, counter: input.counter, budgetTokens: budget });
  const assertCurrent = async (measurement: MemoryMessageMeasurement): Promise<() => void> => {
    const carried = measurement.references.map((one) => ({ id: one.ref.id, version: one.version }));
    const entries = carried.length === 0 ? [] : await input.memory?.getMany(carried.map((one) => mintRef("memory", one.id)), { readMode: input.readMode });
    for (const used of carried) {
      if (!entries?.some((one) => one.ref.id === used.id && one.version === used.version)) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory carried by this model request is no longer current or authorized.");
      }
    }
    return () => input.assertVersions(carried);
  };
  return Object.freeze({
    canonical, counter: input.counter, budgetTokens, measure, assertCurrent,
    async checkBeforeCompaction(messages: readonly MemoryMessageProjection[]): Promise<void> {
      // Compaction may reduce an over-budget history, but may not receive revoked sources.
      (await assertCurrent(measure(messages, Number.MAX_SAFE_INTEGER)))();
    },
    pack(pack: ContextPack, windowTokens: number): ContextPack {
      // A replaceable pack sees no canonical memory. Reject invented associations;
      // attach Runtime-owned entries afterwards and remeasure all real wrappers.
      if (pack.items.some((item) => item.source === "memory-recall" || item.memory !== undefined)) {
        throw createPrologueError("CONTEXT_SOURCE_MISSING", "A context pack cannot create memory provenance.");
      }
      const result = packContext({ items: [...pack.items, ...fitted.items], conversation: pack.conversation,
        windowTokens, counter: input.counter });
      return Object.freeze({ ...result, omitted: Object.freeze([...pack.omitted, ...fitted.omitted.map((one) => one.item), ...result.omitted]) });
    },
    choice(pack: ContextPack): MemoryChoice | undefined {
      const choice = input.selected?.choice;
      if (choice === undefined) return undefined;
      const ids = new Set(pack.items.flatMap((item) => item.memory === undefined ? [] : [item.memory.ref.id]));
      return Object.freeze({ ...choice,
        injected: Object.freeze(choice.injected.filter((one) => ids.has(one.id))),
        omitted: Object.freeze([...choice.omitted, ...choice.injected.filter((one) => !ids.has(one.id))]),
      });
    },
  });
}
export type RunMemoryContext = ReturnType<typeof createRunMemoryContext>;
