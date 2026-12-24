import { createPrologueError } from "../../kernel/core/index.js";
import {
  DEFAULT_MEMORY_POLICY_BUDGETS, type MemoryReadMode, type MemoryReadSnapshot,
} from "../../memory/core/index.js";
import {
  fitMemoryItems, projectMemoryItems,
  type ContextItem, type ContextMemoryReference, type TokenCounter,
} from "../../context/core/index.js";
import type { AgentOpeningMessage } from "./compaction-history.js";
import type { SelectedRunMemory, StandingMemory } from "./agent-memory-context.js";

export function memoryAssociation(one: ContextMemoryReference): string {
  return JSON.stringify([one.receiptId, one.ref.id, one.version]);
}

/** This Run's admitted payload and pending history entries; compaction never refunds it. */
export class RunMemoryAdmission {
  private items: ContextItem[] = [];
  private pending: ContextItem[] = [];
  private snapshots = new Map<string, MemoryReadSnapshot>();
  private retired = new Set<string>();
  private used = 0;
  private ceiling: number;
  private initialized = false;
  readonly abort = new AbortController();
  /** `standing`: told at an earlier opening and still in the conversation. It uses the same allowance as what this Run recalls. */
  constructor(readonly selected: SelectedRunMemory | undefined, readonly counter: TokenCounter, budgetTokens?: number, standing: readonly StandingMemory[] = []) {
    this.ceiling = Math.min(budgetTokens ?? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens,
      selected?.items.length ? selected.budgetTokens : Number.MAX_SAFE_INTEGER);
    for (const one of selected?.reads ?? []) this.snapshots.set(memoryAssociation(one.reference), one.snapshot);
    // Not all of it fits any more: none of it stands, and this Run recalls afresh. Taking out one row at a time would move everything
    // behind it in every Run.
    if (standing.length < 1 || fitMemoryItems({ items: [...standing.map(one => one.item), ...selected?.items ?? []], counter, budgetTokens: this.ceiling })
      .omitted.some(one => one.reason === "budget")) return;
    for (const { item, snapshot } of standing) {
      this.items.push(item);
      this.snapshots.set(memoryAssociation(item.memory!), snapshot);
    }
    this.used = fitMemoryItems({ items: this.items, counter, budgetTokens: this.ceiling }).tokens;
  }
  get canonical(): readonly ContextItem[] { return Object.freeze([...this.items]); }
  get budgetTokens(): number { return this.ceiling; }
  get remainingTokens(): number { return this.ceiling - this.used; }
  snapshot(reference: ContextMemoryReference): MemoryReadSnapshot {
    const snapshot = this.snapshots.get(memoryAssociation(reference));
    if (snapshot === undefined || !this.items.some((item) => item.memory !== undefined && memoryAssociation(item.memory) === memoryAssociation(reference))) {
      throw createPrologueError("CONTEXT_SOURCE_MISSING", "This memory has no canonical Run admission.");
    }
    return snapshot;
  }
  mode(reference: ContextMemoryReference): MemoryReadMode { return this.snapshot(reference).readMode; }
  retire(references: readonly ContextMemoryReference[]): void {
    for (const one of references) { this.snapshot(one); this.retired.add(memoryAssociation(one)); }
    this.pending = this.pending.filter((one) => !this.retired.has(memoryAssociation(one.memory!)));
  }
  requests() {
    return this.items.filter((item) => !this.retired.has(memoryAssociation(item.memory!))).map((item) => ({ ref: item.memory!.ref, version: item.memory!.version, readMode: this.mode(item.memory!) }));
  }
  opening(items: readonly ContextItem[]): readonly ContextItem[] {
    return this.initialized ? items.filter((item) => !this.retired.has(memoryAssociation(item.memory!)) && this.items.some((one) => one.memory?.ref.id === item.memory?.ref.id)) : items;
  }
  initialize(items: readonly ContextItem[]): void {
    if (this.initialized) return;
    const admitted = fitMemoryItems({ items: items.filter((item) => item.memory !== undefined), counter: this.counter, budgetTokens: this.remainingTokens,
      seen: this.items.map((item) => item.memory!) });
    this.items.push(...admitted.items);
    this.used += admitted.tokens;
    this.initialized = true;
  }
  admit(items: readonly ContextItem[], snapshots: ReadonlyMap<string, MemoryReadSnapshot>, budgetTokens: number, beforeCommit: () => void) {
    if (this.abort.signal.aborted) throw createPrologueError("AGENT_CONTROL_INVALID", "This Run's memory expansion is closed.");
    const ceiling = Math.min(this.ceiling, budgetTokens);
    if (ceiling < this.used) throw createPrologueError("CONTEXT_BUDGET_EXCEEDED", "The current memory allowance is below this Run's already admitted payload.");
    const selected = fitMemoryItems({ items, counter: this.counter, budgetTokens: ceiling - this.used,
      seen: this.items.map((item) => item.memory!) });
    const selectedSnapshots = selected.items.map((item) => {
      const snapshot = snapshots.get(item.memory!.ref.id);
      if (snapshot === undefined) throw createPrologueError("CONTEXT_SOURCE_MISSING", "Memory expansion lacks its canonical identity.");
      return snapshot;
    });
    beforeCommit();
    this.ceiling = ceiling;
    this.used += selected.tokens;
    for (const [index, item] of selected.items.entries()) {
      this.items.push(item); this.pending.push(item);
      this.snapshots.set(memoryAssociation(item.memory!), selectedSnapshots[index]!);
    }
    return selected;
  }
  take(onTake: (items: readonly ContextItem[]) => void): readonly AgentOpeningMessage[] {
    if (this.abort.signal.aborted) return [];
    const items = this.pending.splice(0);
    const projected = projectMemoryItems(items, this.items);
    onTake(items);
    return projected.map((one, index) => ({ role: "user", text: one.text, source: "context-data", preserve: false,
      origin: items[index]!.origin, ...(one.memory === undefined ? {} : { memory: one.memory }) }));
  }
  close(): void { this.pending = []; this.abort.abort(); }
}
