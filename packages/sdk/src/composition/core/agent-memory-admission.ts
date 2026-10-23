import { createPrologueError } from "../../kernel/core/index.js";
import {
  DEFAULT_MEMORY_POLICY_BUDGETS, type MemoryReadMode,
} from "../../memory/core/index.js";
import {
  fitMemoryItems, projectMemoryItems,
  type ContextItem, type ContextMemoryReference, type TokenCounter,
} from "../../context/core/index.js";
import type { AgentOpeningMessage } from "../../agent/core/index.js";
import type { SelectedRunMemory } from "./agent-memory-context.js";

export function memoryAssociation(one: ContextMemoryReference): string {
  return JSON.stringify([one.receiptId, one.ref.id, one.version]);
}

/** This Run's admitted payload and pending history entries; compaction never refunds it. */
export class RunMemoryAdmission {
  private items: ContextItem[] = [];
  private pending: ContextItem[] = [];
  private modes = new Map<string, MemoryReadMode>();
  private used = 0;
  private ceiling: number;
  private initialized = false;
  readonly abort = new AbortController();
  constructor(readonly selected: SelectedRunMemory | undefined, readonly counter: TokenCounter, budgetTokens?: number) {
    this.ceiling = Math.min(budgetTokens ?? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens,
      selected?.items.length ? selected.budgetTokens : Number.MAX_SAFE_INTEGER);
    for (const one of selected?.reads ?? []) this.modes.set(memoryAssociation(one.reference), one.readMode);
  }
  get canonical(): readonly ContextItem[] { return Object.freeze([...this.items]); }
  get budgetTokens(): number { return this.ceiling; }
  get remainingTokens(): number { return this.ceiling - this.used; }
  mode(reference: ContextMemoryReference): MemoryReadMode {
    const mode = this.modes.get(memoryAssociation(reference));
    if (mode === undefined) throw createPrologueError("CONTEXT_SOURCE_MISSING", "This memory has no frozen Run read intent.");
    return mode;
  }
  requests() {
    return this.items.map((item) => ({ ref: item.memory!.ref, version: item.memory!.version, readMode: this.mode(item.memory!) }));
  }
  opening(items: readonly ContextItem[]): readonly ContextItem[] {
    return this.initialized ? items.filter((item) => this.items.some((one) => one.memory?.ref.id === item.memory?.ref.id)) : items;
  }
  initialize(items: readonly ContextItem[]): void {
    if (this.initialized) return;
    const admitted = fitMemoryItems({ items: items.filter((item) => item.memory !== undefined), counter: this.counter, budgetTokens: this.ceiling });
    this.items.push(...admitted.items);
    this.used = admitted.tokens;
    this.initialized = true;
  }
  admit(items: readonly ContextItem[], budgetTokens: number, beforeCommit: () => void) {
    if (this.abort.signal.aborted) throw createPrologueError("AGENT_CONTROL_INVALID", "This Run's memory expansion is closed.");
    const ceiling = Math.min(this.ceiling, budgetTokens);
    if (ceiling < this.used) throw createPrologueError("CONTEXT_BUDGET_EXCEEDED", "The current memory allowance is below this Run's already admitted payload.");
    const selected = fitMemoryItems({ items, counter: this.counter, budgetTokens: ceiling - this.used,
      seen: this.items.map((item) => item.memory!) });
    beforeCommit();
    this.ceiling = ceiling;
    this.used += selected.tokens;
    for (const item of selected.items) {
      this.items.push(item); this.pending.push(item);
      this.modes.set(memoryAssociation(item.memory!), "explicit");
    }
    return selected;
  }
  take(): readonly AgentOpeningMessage[] {
    if (this.abort.signal.aborted) return [];
    const items = this.pending.splice(0);
    const projected = projectMemoryItems(items, this.items);
    return projected.map((one, index) => ({ role: "user", text: one.text, source: "context-data", preserve: false,
      origin: items[index]!.origin, ...(one.memory === undefined ? {} : { memory: one.memory }) }));
  }
  close(): void { this.pending = []; this.abort.abort(); }
}
