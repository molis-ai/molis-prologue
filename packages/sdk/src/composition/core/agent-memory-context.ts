import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import {
  DEFAULT_MEMORY_POLICY_BUDGETS, type MemoryModelOrigin, type MemoryStore, type MemoryReadMode, type MemoryContextItem,
  type RecallHit, type RecallResult, type RecallQuery, type MemoryReadSnapshot,
} from "../../memory/core/index.js";
import {
  contextItem, createConservativeCounter, fitMemoryItems, measureMemoryMessages, packContext,
  type ContextItem, type ContextPack, type ContextMemoryReference, type MemoryMessageProjection,
  type MemoryMessageMeasurement, type TokenCounter,
} from "../../context/core/index.js";
import type { FrozenStart } from "../../agent/core/index.js";
import type { ModelMessage } from "../../model/core/index.js";
import type { MemoryPhaseRecorder } from "../../observability/core/index.js";
import type { MemoryChoice } from "./agent-run-launch.js";
import { RunMemoryAdmission, memoryAssociation as association } from "./agent-memory-admission.js";

/** Internal binding; the App's public MemoryStore does not acquire this use gate. */
export interface RunMemoryBinding {
  readonly memory: MemoryStore;
  readonly checkReads: (entries: readonly { readonly ref: ExactRef<"memory">; readonly version: number; readonly readMode: MemoryReadMode }[]) => Promise<() => void>;
  readonly captureReads: (entries: Parameters<RunMemoryBinding["checkReads"]>[0]) => readonly MemoryReadSnapshot[];
  readonly refreshReads: (snapshots: readonly MemoryReadSnapshot[], signal?: AbortSignal) => Promise<readonly MemoryReadSnapshot[]>;
  readonly contextItems: (entries: Parameters<RunMemoryBinding["checkReads"]>[0], budgetChars: number) => Promise<readonly MemoryContextItem[]>;
}
interface SelectedMemoryRead { readonly reference: ContextMemoryReference; readonly snapshot: MemoryReadSnapshot }
export interface SelectedRunMemory {
  readonly items: readonly ContextItem[];
  readonly reads: readonly SelectedMemoryRead[];
  readonly budgetTokens: number;
  readonly choices: readonly { readonly receiptId: string; readonly choice: MemoryChoice }[];
}
interface MemorySelection {
  readonly receiptId: string;
  readonly readMode: MemoryReadMode;
  readonly hits: readonly RecallHit[];
  readonly choice: MemoryChoice;
}
interface MemorySelectionInput {
  readonly modelOrigin: MemoryModelOrigin;
  readonly frozen: FrozenStart;
  readonly memory: RunMemoryBinding;
  readonly receiptId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly recordMemoryPhase: MemoryPhaseRecorder;
  readonly appId: string;
  readonly messages: readonly ModelMessage[];
}

/** Observe the actual task Promise before its result is converted into opening selection. */
async function recallOpeningTask(input: MemorySelectionInput, query: RecallQuery): Promise<RecallResult> {
  const identity = { sessionRef: input.sessionRef, openingReceiptId: input.receiptId, phase: "taskRecall" as const, receiptId: query.receiptId };
  input.recordMemoryPhase({ ...identity, boundary: "begin" });
  try {
    const result = await input.memory.memory.recall(query);
    input.recordMemoryPhase({ ...identity, boundary: "end", settlement: "resolved", outcome: result.outcome }, result.errorCode);
    return result;
  } catch (error) {
    input.recordMemoryPhase({ ...identity, boundary: "end", settlement: "rejected" }, error);
    throw error;
  }
}

function recalled(result: RecallResult): MemorySelection {
  if (result.outcome === "cancelled") throw createPrologueError("CANCELLED", "Memory recall was cancelled.");
  return { receiptId: result.receiptId, readMode: result.readMode, hits: result.hits,
    choice: { method: "recall", segmentation: result.segmentation,
      retrieval: { receiptId: result.receiptId, outcome: result.outcome,
        ...(result.errorCode === undefined ? {} : { errorCode: result.errorCode }) },
      injected: [], omitted: [], unavailable: [] } };
}

/** Preserve the old recipe; new sources deliberately use the bounded reference path. */
async function selectOpeningMemory(input: MemorySelectionInput): Promise<readonly MemorySelection[]> {
  const { memory: recipe } = input.frozen;
  const notRun = () => input.recordMemoryPhase({ sessionRef: input.sessionRef, openingReceiptId: input.receiptId,
    phase: "taskRecall", boundary: "not-run", reason: "recipe" });
  if (recipe.skip === true) { notRun(); return [{ receiptId: input.receiptId, readMode: "task", hits: [],
    choice: { method: "recall", segmentation: "given", injected: [], omitted: [], unavailable: [],
      retrieval: { receiptId: input.receiptId, outcome: "skip" } } }]; }
  const scopes = recipe.scopes ?? [{ scope: "app" as const, owner: input.appId }];
  const memory = input.memory.memory;
  const text = input.messages.map((message) => message.text).join(" ");
  if (recipe.resident !== undefined || recipe.task !== undefined) {
    const selections: MemorySelection[] = [];
    if (recipe.resident !== undefined) selections.push(recalled(await memory.recall({
      receiptId: `${input.receiptId}:resident`, scopes, references: recipe.resident, readMode: "resident",
    })));
    if (recipe.task === true) selections.push(recalled(await recallOpeningTask(input, {
      receiptId: `${input.receiptId}:task`, scopes, text, readMode: "task",
    })));
    else notRun();
    return selections;
  }
  const readMode = recipe.readMode ?? "task";
  if (recipe.pinned === undefined) {
    const query = { receiptId: input.receiptId, scopes, text, readMode };
    if (readMode === "task") return [recalled(await recallOpeningTask(input, query))];
    notRun();
    return [recalled(await memory.recall(query))];
  }
  notRun();
  const hits: RecallHit[] = [], unavailable: string[] = [];
  for (const ref of recipe.pinned) {
    const entry = await memory.get(ref, { readMode });
    if (entry === undefined) unavailable.push(ref.id);
    else hits.push({ entry, score: 1, by: "reference" });
  }
  return [{ receiptId: input.receiptId, readMode, hits,
    choice: { method: "pinned", segmentation: "given", injected: [], omitted: [], unavailable } }];
}

export async function chooseMemory(input: MemorySelectionInput): Promise<SelectedRunMemory> {
  const selections = await selectOpeningMemory(input);
  const items: ContextItem[] = [], reads: SelectedMemoryRead[] = [];
  const choices: { receiptId: string; choice: MemoryChoice }[] = [];
  const seen = new Set<string>();
  const requested = selections.flatMap((selection) => selection.hits.map(({ entry }) => ({
    ref: entry.ref, version: entry.version, readMode: selection.readMode,
  })));
  // The owner intersects every selected policy before allocating any source's payload.
  // An empty/skip selection must not perform canonical rereads.
  const packed = requested.length === 0 ? [] : await input.memory.contextItems(requested, input.frozen.memory.budgetChars ?? 2000);
  const snapshots = input.memory.captureReads(requested.filter((one) => packed.some((entry) => entry.ref.id === one.ref.id)));
  const byId = new Map(packed.map((entry) => [entry.ref.id, entry]));
  let budgetTokens = input.frozen.memory.budgetTokens ?? Number.MAX_SAFE_INTEGER;
  for (const selection of selections) {
    const injected: MemoryChoice["injected"][number][] = [];
    for (const hit of selection.hits) {
      const entry = byId.get(hit.entry.ref.id);
      if (entry === undefined || seen.has(entry.ref.id)) continue;
      budgetTokens = Math.min(budgetTokens, entry.budgetTokens ?? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens);
      seen.add(entry.ref.id);
      const reference = { receiptId: selection.receiptId, ref: entry.ref, version: entry.version };
      items.push(contextItem({ source: "memory-recall", text: entry.text, origin: input.modelOrigin === "label" ? "memory" : entry.origin, memory: reference }));
      reads.push(Object.freeze({ reference: Object.freeze(reference),
        snapshot: snapshots.find((one) => one.target.ref.id === entry.ref.id && one.readMode === selection.readMode)! }));
      injected.push({ id: entry.ref.id, version: entry.version });
    }
    const omitted = selection.hits.filter(({ entry }) => !injected.some((one) => one.id === entry.ref.id && one.version === entry.version))
      .map(({ entry }) => ({ id: entry.ref.id, version: entry.version }));
    choices.push(Object.freeze({ receiptId: selection.receiptId, choice: Object.freeze({ ...selection.choice,
      injected: Object.freeze(injected), omitted: Object.freeze(omitted) }) }));
  }
  return Object.freeze({ items: Object.freeze(items), reads: Object.freeze(reads), choices: Object.freeze(choices),
    budgetTokens: Math.min(budgetTokens, items.length === 0 ? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens : Number.MAX_SAFE_INTEGER) });
}

/** One Run's canonical selection and final-use gate. It owns no persistent ledger. */
export function createRunMemoryContext(input: {
  readonly selected: SelectedRunMemory | undefined;
  readonly checkReads: RunMemoryBinding["checkReads"] | undefined;
  readonly refreshReads: RunMemoryBinding["refreshReads"] | undefined;
  readonly counter?: TokenCounter;
  readonly budgetTokens?: number;
  readonly assertVersions: (entries: readonly { readonly id: string; readonly version: number }[]) => void;
}) {
  const counting = input.counter ?? createConservativeCounter();
  const counter = Object.freeze({ basis: counting.basis, count: counting.count.bind(counting) });
  const admission = new RunMemoryAdmission(input.selected, counter, input.budgetTokens);
  const fitted = fitMemoryItems({ items: input.selected?.items ?? [], counter, budgetTokens: admission.budgetTokens });
  const measure = (messages: readonly MemoryMessageProjection[], budget = admission.budgetTokens) =>
    measureMemoryMessages({ messages, canonical: admission.canonical, counter, budgetTokens: budget });
  const authorizeCurrent = async (measurement: MemoryMessageMeasurement): Promise<() => void> => {
    const carried = measurement.references.map((one) => {
      const readMode = admission.mode(one);
      return { ref: one.ref, version: one.version, readMode };
    });
    let granted: (() => void) | undefined;
    if (carried.length > 0) {
      if (input.checkReads === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Current memory authorization is unavailable.");
      granted = await input.checkReads(carried);
    }
    return () => { granted?.(); input.assertVersions(carried.map((one) => ({ id: one.ref.id, version: one.version }))); };
  };
  return Object.freeze({
    get canonical() { return admission.canonical; }, counter,
    get budgetTokens() { return admission.budgetTokens; }, measure, admission,
    async assertCurrent(measurement: MemoryMessageMeasurement): Promise<() => void> {
      const fence = await authorizeCurrent(measurement);
      return () => {
        if (measurement.tokens > admission.budgetTokens) throw createPrologueError("CONTEXT_BUDGET_EXCEEDED", "This prepared request exceeds the current Run memory allowance.");
        fence();
      };
    },
    async refresh(messages: readonly MemoryMessageProjection[], signal?: AbortSignal): Promise<readonly ContextMemoryReference[]> {
      // Validate even summaries against this Run before inspecting any current state.
      const carried = measure(messages, Number.MAX_SAFE_INTEGER).references;
      if (carried.length === 0) return [];
      if (input.refreshReads === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Current memory inspection is unavailable.");
      const snapshots = carried.map((one) => admission.snapshot(one));
      const invalid = await input.refreshReads(snapshots, signal);
      if (signal?.aborted) throw createPrologueError("CANCELLED", "Memory context preparation was cancelled.");
      const retired = carried.filter((_one, index) => invalid.includes(snapshots[index]!));
      admission.retire(retired);
      return Object.freeze(retired);
    },
    async checkBeforeCompaction(messages: readonly MemoryMessageProjection[]): Promise<void> {
      (await authorizeCurrent(measure(messages, Number.MAX_SAFE_INTEGER)))();
    },
    pack(pack: ContextPack, windowTokens: number): ContextPack {
      // A replaceable pack sees no canonical memory. Attach Runtime-owned entries afterwards.
      if (pack.items.some((item) => item.source === "memory-recall" || item.memory !== undefined)) {
        throw createPrologueError("CONTEXT_SOURCE_MISSING", "A context pack cannot create memory provenance.");
      }
      const result = packContext({ items: [...pack.items, ...admission.opening(fitted.items)], conversation: pack.conversation,
        windowTokens, counter });
      admission.initialize(result.items);
      return Object.freeze({ ...result, omitted: Object.freeze([...pack.omitted, ...fitted.omitted.map((one) => one.item), ...result.omitted]) });
    },
    choices(pack: ContextPack): readonly MemoryChoice[] {
      const present = new Set(pack.items.flatMap((item) => item.memory === undefined ? [] : [association(item.memory)]));
      return Object.freeze((input.selected?.choices ?? []).map(({ receiptId, choice }) => {
        const kept = (one: { id: string; version: number }) => present.has(JSON.stringify([receiptId, one.id, one.version]));
        return Object.freeze({ ...choice, injected: Object.freeze(choice.injected.filter(kept)),
          omitted: Object.freeze([...choice.omitted, ...choice.injected.filter((one) => !kept(one))]) });
      }));
    },
  });
}
export type RunMemoryContext = ReturnType<typeof createRunMemoryContext>;
