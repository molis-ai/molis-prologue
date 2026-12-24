import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import {
  type CandidateBox,
  DEFAULT_MEMORY_POLICY_BUDGETS, type MemoryModelOrigin, type MemoryStore, type MemoryReadMode, type MemoryContextItem,
  type RecallHit, type RecallResult, type MemoryReadSnapshot, type MemoryRecord,
} from "../../memory/core/index.js";
import {
  contextItem, createConservativeCounter, fitMemoryItems, measureMemoryMessages, packContext,
  type ContextItem, type ContextPack, type ContextMemoryReference, type MemoryMessageProjection,
  type MemoryMessageMeasurement, type TokenCounter,
} from "../../context/core/index.js";
import type { FrozenStart } from "./start-input.js";
import type { ModelEvent, ModelMessage, OpeningTold } from "../../model/core/index.js";
import { RunMemoryAdmission, memoryAssociation as association } from "./agent-memory-admission.js";

/** 一次开跑挑中的记忆。只有引用和版本。 */
export interface MemoryChoice {
  readonly retrieval?: NonNullable<Extract<ModelEvent, { type: "memory-recalled" }>["retrieval"]>;
  readonly method: "pinned" | "recall";
  readonly segmentation: "given" | "cjk-bigram";
  readonly injected: readonly { readonly id: string; readonly version: number }[];
  readonly omitted: readonly { readonly id: string; readonly version: number }[];
  readonly unavailable: readonly string[];
}

/** Internal binding; the App's public MemoryStore does not acquire this use gate. */
export interface RunMemoryBinding {
  readonly formCandidates: CandidateBox["form"];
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
  readonly maxUntrustedChars?: number;
  readonly modelOrigin: MemoryModelOrigin;
  readonly frozen: FrozenStart;
  readonly memory: RunMemoryBinding;
  readonly receiptId: string;
  readonly appId: string;
  readonly messages: readonly ModelMessage[];
}

/** Where an opening text recall took its query from; reference reads have no query. */
type QueryFrom = "app" | "messages";

function recalled(result: RecallResult, queryFrom?: QueryFrom): MemorySelection {
  if (result.outcome === "cancelled") throw createPrologueError("CANCELLED", "Memory recall was cancelled.");
  return { receiptId: result.receiptId, readMode: result.readMode, hits: result.hits,
    choice: { method: "recall", segmentation: result.segmentation,
      retrieval: { receiptId: result.receiptId, outcome: result.outcome, attempts: result.attempts, cost: result.cost,
        ...(result.errorCode === undefined ? {} : { errorCode: result.errorCode }),
        ...(queryFrom === undefined ? {} : { queryFrom }) },
      injected: [], omitted: [], unavailable: [] } };
}

/**
 * An empty resident list names nothing to read, so it is answered without a recall: no storage read and no
 * authorization round, but the same receipt a resident read would leave.
 */
function emptyResident(receiptId: string): MemorySelection {
  return { receiptId, readMode: "resident", hits: [],
    choice: { method: "recall", segmentation: "given", injected: [], omitted: [], unavailable: [],
      retrieval: { receiptId, outcome: "none" } } };
}

/** The scopes and namespaces this Run was narrowed to bind a memory named by reference too. */
function withinRecipe(recipe: FrozenStart["memory"], entry: MemoryRecord): boolean {
  return (recipe.filter === undefined || recipe.filter.namespace.includes(entry.meta.namespace ?? null)) &&
    (recipe.scopes === undefined || recipe.scopes.some(one => one.scope === entry.scope && one.owner === entry.owner));
}

/** All selected sources pass through the same admission and live authority checks. */
async function selectOpeningMemory(input: MemorySelectionInput): Promise<readonly MemorySelection[]> {
  const { memory: recipe } = input.frozen;
  if (recipe.skip === true) return [{ receiptId: input.receiptId, readMode: "task", hits: [],
    choice: { method: "recall", segmentation: "given", injected: [], omitted: [], unavailable: [],
      retrieval: { receiptId: input.receiptId, outcome: "skip" } } }];
  const scopes = recipe.scopes ?? [{ scope: "app" as const, owner: input.appId }];
  // The Run's namespace list narrows every opening recall the same way; absent, nothing is narrowed.
  const filter = recipe.filter === undefined ? {} : { filter: recipe.filter };
  const memory = input.memory.memory;
  // The App's task text, when given, replaces the opening messages as the query; it never widens scopes.
  const queryFrom: QueryFrom = recipe.taskText === undefined ? "messages" : "app";
  const text = recipe.taskText ?? input.messages.map((message) => message.text).join(" ");
  const selections: MemorySelection[] = [];
  if (recipe.resident !== undefined) {
    const receiptId = `${input.receiptId}:resident`;
    selections.push(recipe.resident.length === 0 ? emptyResident(receiptId) : recalled(await memory.recall({
      receiptId, scopes, references: recipe.resident, readMode: "resident", ...filter,
    })));
  }
  const readMode = recipe.readMode ?? "task";
  if (recipe.pinned !== undefined) {
    const hits: RecallHit[] = [], unavailable: string[] = [];
    const records = recipe.pinned.length ? await memory.getMany(recipe.pinned, { readMode }) : [];
    const byId = new Map(records.map(entry => [entry.ref.id, entry]));
    for (const ref of recipe.pinned) {
      const entry = byId.get(ref.id);
      if (!entry || !withinRecipe(recipe, entry)) unavailable.push(ref.id);
      else hits.push({ entry, score: 1, by: "reference" });
    }
    selections.push({ receiptId: input.receiptId, readMode, hits,
      choice: { method: "pinned", segmentation: "given", injected: [], omitted: [], unavailable } });
  }
  if (recipe.task ?? (recipe.resident === undefined && recipe.pinned === undefined)) {
    const receiptId = recipe.task === undefined ? input.receiptId : `${input.receiptId}:task`;
    selections.push(recalled(await memory.recall({receiptId, scopes, text, readMode, ...filter}),queryFrom));
  }
  return selections;
}

/** Only the model projection changes. Canonical reads always keep their authorization snapshot. */
export function projectMemoryEntry(
  input: Pick<MemorySelectionInput, "modelOrigin" | "maxUntrustedChars" | "frozen">,
  entry: MemoryContextItem,
  snapshot: MemoryReadSnapshot,
  receiptId: string,
): ContextItem {
  return contextItem({
    source: "memory-recall", text: entry.text,
    origin: input.modelOrigin === "label" ? "memory" : entry.origin,
    ...(input.maxUntrustedChars === undefined ? {} : { maxChars: input.maxUntrustedChars }),
    memory: { receiptId, ref: entry.ref, version: entry.version,
      ...(input.frozen.memory.addressable === true ? { modelIdentity: { scope: snapshot.target.scope } } : {}) },
  });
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
  const packed = requested.length === 0 ? [] : await input.memory.contextItems(requested, input.frozen.memory.budgetChars ?? Number.MAX_SAFE_INTEGER);
  const byId = new Map(packed.map((entry) => [entry.ref.id, entry]));
  const snapshots = input.memory.captureReads(requested.filter((one) => byId.has(one.ref.id)));
  let budgetTokens = input.frozen.memory.budgetTokens ?? Number.MAX_SAFE_INTEGER;
  for (const selection of selections) {
    const injected: MemoryChoice["injected"][number][] = [];
    const current = new Map(snapshots.filter(one => one.readMode === selection.readMode).map(one => [one.target.ref.id, one]));
    for (const hit of selection.hits) {
      const entry = byId.get(hit.entry.ref.id);
      if (entry === undefined || seen.has(entry.ref.id)) continue;
      budgetTokens = Math.min(budgetTokens, entry.budgetTokens ?? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens);
      seen.add(entry.ref.id);
      const snapshot = current.get(entry.ref.id);
      if (snapshot === undefined || snapshot.target.version !== entry.version) throw createPrologueError("CONTEXT_SOURCE_MISSING", "Canonical memory selection is missing its authorized snapshot.");
      const item = projectMemoryEntry(input, entry, snapshot, selection.receiptId);
      items.push(item);
      reads.push(Object.freeze({ reference: item.memory!, snapshot }));
      injected.push({ id: entry.ref.id, version: entry.version });
    }
    const versions = new Map(injected.map(one => [one.id, one.version]));
    const omitted = selection.hits.filter(({ entry }) => versions.get(entry.ref.id) !== entry.version)
      .map(({ entry }) => ({ id: entry.ref.id, version: entry.version }));
    choices.push(Object.freeze({ receiptId: selection.receiptId, choice: Object.freeze({ ...selection.choice,
      injected: Object.freeze(injected), omitted: Object.freeze(omitted) }) }));
  }
  return Object.freeze({ items: Object.freeze(items), reads: Object.freeze(reads), choices: Object.freeze(choices),
    budgetTokens: Math.min(budgetTokens, items.length === 0 ? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens : Number.MAX_SAFE_INTEGER) });
}

/** A memory told at an earlier opening, as it reads now, with the permission it was read under. */
export interface StandingMemory { readonly item: ContextItem; readonly snapshot: MemoryReadSnapshot }
type ToldMemory = Extract<OpeningTold, { kind: "memory" }>;

/**
 * Read again what earlier openings told and left standing: the ledger holds the reference only. What was changed, deleted, paused or
 * may no longer be read is not among it, and neither is anything when the question cannot be settled.
 */
export async function readStandingMemory(input: Pick<MemorySelectionInput, "modelOrigin" | "maxUntrustedChars" | "frozen" | "memory">,
  told: readonly ToldMemory[]): Promise<readonly StandingMemory[]> {
  if (told.length < 1) return [];
  try {
    const found: (ToldMemory & { readonly ref: ExactRef<"memory"> })[] = [];
    for (const readMode of new Set(told.map(one => one.readMode))) {
      const asked = told.filter(one => one.readMode === readMode).map(one => ({ ...one, ref: mintRef("memory", one.memory) }));
      const versions = new Map((await input.memory.memory.getMany(asked.map(one => one.ref), { readMode }))
        .filter(entry => withinRecipe(input.frozen.memory, entry)).map(entry => [entry.ref.id, entry.version]));
      found.push(...asked.filter(one => versions.get(one.memory) === one.version));
    }
    const entries = new Map((await input.memory.contextItems(found, input.frozen.memory.budgetChars ?? Number.MAX_SAFE_INTEGER)).map(entry => [entry.ref.id, entry]));
    if (entries.size < found.length) return [];
    const snapshots = input.memory.captureReads(found);
    return found.map((one, at) => ({ snapshot: snapshots[at]!, item: projectMemoryEntry(input, entries.get(one.memory)!, snapshots[at]!, one.receiptId) }));
  } catch { return []; }
}

/** One Run's canonical selection and final-use gate. It owns no persistent ledger. */
export function createRunMemoryContext(input: {
  readonly selected: SelectedRunMemory | undefined;
  readonly standing?: readonly StandingMemory[];
  readonly checkReads: RunMemoryBinding["checkReads"] | undefined;
  readonly refreshReads: RunMemoryBinding["refreshReads"] | undefined;
  readonly counter?: TokenCounter;
  readonly budgetTokens?: number;
  readonly assertVersions: (entries: readonly { readonly id: string; readonly version: number }[]) => void;
}) {
  const counting = input.counter ?? createConservativeCounter();
  const counter = Object.freeze({ basis: counting.basis, count: counting.count.bind(counting) });
  const admission = new RunMemoryAdmission(input.selected, counter, input.budgetTokens, input.standing);
  /** What stood when this Run opened. It is not told again. */
  const standing = admission.canonical;
  const stands = (id: string, version: number): boolean => standing.some(item => item.memory!.ref.id === id && item.memory!.version === version);
  const fitted = fitMemoryItems({ items: (input.selected?.items ?? []).filter(item => !stands(item.memory!.ref.id, item.memory!.version)), counter, budgetTokens: admission.remainingTokens });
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
    get budgetTokens() { return admission.budgetTokens; }, measure, admission, standing,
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
    async checkBeforeCompaction(messages: readonly MemoryMessageProjection[]): Promise<() => void> {
      const current = await authorizeCurrent(measure(messages, Number.MAX_SAFE_INTEGER));
      current();
      return current;
    },
    pack(pack: ContextPack, windowTokens: number, materials: readonly ContextItem[] = [], compactedConversationTokens?: number): ContextPack {
      // A replaceable pack sees no canonical memory. Attach Runtime-owned entries afterwards.
      if (pack.items.some((item) => item.source === "memory-recall" || item.memory !== undefined)) {
        throw createPrologueError("CONTEXT_SOURCE_MISSING", "A context pack cannot create memory provenance.");
      }
      const result = packContext({ items: [...pack.items, ...materials, ...admission.opening(fitted.items)], conversation: pack.conversation,
        windowTokens, counter, ...(compactedConversationTokens !== undefined && { compactedConversationTokens }) });
      admission.initialize(result.items);
      return Object.freeze({ ...result, omitted: Object.freeze([...pack.omitted, ...fitted.omitted.map((one) => one.item), ...result.omitted]) });
    },
    choices(pack: ContextPack): readonly MemoryChoice[] {
      const present = new Set(pack.items.flatMap((item) => item.memory === undefined ? [] : [association(item.memory)]));
      return Object.freeze((input.selected?.choices ?? []).map(({ receiptId, choice }) => {
        const kept = (one: { id: string; version: number }) => present.has(JSON.stringify([receiptId, one.id, one.version])) || stands(one.id, one.version);
        return Object.freeze({ ...choice, injected: Object.freeze(choice.injected.filter(kept)),
          omitted: Object.freeze([...choice.omitted, ...choice.injected.filter((one) => !kept(one))]) });
      }));
    },
  });
}
export type RunMemoryContext = ReturnType<typeof createRunMemoryContext>;
