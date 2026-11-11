import { createPrologueError, validateExactRef } from "../../kernel/core/index.js";
import type { CountBasis, TokenCounter } from "./budget.js";
import {
  contextItemMessageText, contextMemoryReference,
  type ContextItem, type ContextMemoryReference,
} from "./provenance.js";

/** Known transformation of Runtime-owned memory data, not a model's provenance claim. */
export interface ContextMemoryProjection {
  readonly sources: readonly ContextMemoryReference[];
  readonly form: "entry" | "excerpt" | "summary";
}

/** The text is already in its final model-visible wrapper. */
export interface MemoryMessageProjection {
  readonly text: string;
  readonly memory?: ContextMemoryProjection;
}

export interface MemoryItemSelection {
  readonly items: readonly ContextItem[];
  readonly omitted: readonly { readonly item: ContextItem; readonly reason: "duplicate" | "budget" }[];
  readonly tokens: number;
  readonly basis: CountBasis;
}

export interface MemoryMessageMeasurement {
  readonly tokens: number;
  readonly basis: CountBasis;
  readonly references: readonly ContextMemoryReference[];
  /** No body in the measurement: indexes refer to the input message snapshot. */
  readonly parts: readonly {
    readonly index: number;
    readonly tokens: number;
    readonly sources: readonly ContextMemoryReference[];
    readonly form: ContextMemoryProjection["form"];
  }[];
}

function missingSource(): never {
  throw createPrologueError("CONTEXT_SOURCE_MISSING", "Memory context must retain its known canonical association and representation.");
}

function assertBudget(budget: number): void {
  if (!Number.isSafeInteger(budget) || budget < 0) {
    throw createPrologueError("CONTEXT_BUDGET_EXCEEDED", "The memory context budget must be a nonnegative safe integer.");
  }
}

function counterBasis(counter: TokenCounter): CountBasis {
  if (counter.basis !== "provider-reported" && counter.basis !== "conservative-estimate") {
    throw createPrologueError("CONTEXT_BUDGET_EXCEEDED", "The memory token counter needs a known counting basis.");
  }
  return counter.basis;
}

function countText(counter: TokenCounter, basis: CountBasis, text: string): number {
  const count = counter.count(text);
  if (count === null || typeof count !== "object" || count.basis !== basis || !Number.isSafeInteger(count.tokens) || count.tokens < 0) {
    throw createPrologueError("CONTEXT_BUDGET_EXCEEDED", "The memory token counter returned an invalid count or a different basis.");
  }
  return count.tokens;
}

function identity(reference: Pick<ContextMemoryReference, "ref" | "version">): string {
  const ref = validateExactRef(reference.ref, "memory");
  if (ref.revision !== 1 || !Number.isSafeInteger(reference.version) || reference.version < 1) missingSource();
  return JSON.stringify([ref.id, reference.version]);
}

function association(reference: ContextMemoryReference): string {
  return JSON.stringify([reference.receiptId, reference.ref.id, reference.version]);
}

function memoryItem(item: ContextItem): ContextItem & { readonly memory: ContextMemoryReference } {
  if (item === null || typeof item !== "object" || item.source !== "memory-recall" || item.trust !== "data"
    || typeof item.text !== "string" || typeof item.origin !== "string" || item.origin.length === 0
    || item.memory === undefined) missingSource();
  return Object.freeze({ ...item, memory: contextMemoryReference(item.memory) });
}

/** Stable selection against the caller's remaining Run allowance; this function owns no ledger. */
export function fitMemoryItems(input: {
  readonly items: readonly ContextItem[];
  readonly counter: TokenCounter;
  readonly budgetTokens: number;
  readonly seen?: readonly Pick<ContextMemoryReference, "ref" | "version">[];
}): MemoryItemSelection {
  assertBudget(input.budgetTokens);
  const basis = counterBasis(input.counter);
  const seen = new Set((input.seen ?? []).map(identity));
  const items: ContextItem[] = [];
  const omitted: { readonly item: ContextItem; readonly reason: "duplicate" | "budget" }[] = [];
  let tokens = 0;
  for (const value of input.items) {
    const item = memoryItem(value);
    const key = identity(item.memory);
    if (seen.has(key)) {
      omitted.push(Object.freeze({ item, reason: "duplicate" }));
      continue;
    }
    const count = countText(input.counter, basis, contextItemMessageText(item));
    if (input.budgetTokens === 0 || count > input.budgetTokens - tokens) {
      omitted.push(Object.freeze({ item, reason: "budget" }));
      continue;
    }
    seen.add(key);
    items.push(item);
    tokens += count;
  }
  return Object.freeze({ items: Object.freeze(items), omitted: Object.freeze(omitted), tokens, basis });
}

/**
 * Convert actual pack items and check their canonical associations. Untagged ordinary
 * text cannot reveal its provenance; the owner must control what a custom pack receives.
 */
export function projectMemoryItems(
  items: readonly ContextItem[],
  canonical: readonly ContextItem[],
): readonly MemoryMessageProjection[] {
  const known = canonicalMessages(canonical);
  return Object.freeze(items.map((value) => {
    if (value.source !== "memory-recall") {
      if (value.memory !== undefined) missingSource();
      return Object.freeze({ text: contextItemMessageText(value) });
    }
    const item = memoryItem(value);
    const message = Object.freeze({
      text: contextItemMessageText(item),
      memory: Object.freeze({ sources: Object.freeze([item.memory]), form: "entry" as const }),
    });
    projectionSources(message, known);
    return message;
  }));
}

type CanonicalMessage = { readonly text: string; readonly reference: ContextMemoryReference };
function canonicalMessages(items: readonly ContextItem[]): ReadonlyMap<string, CanonicalMessage> {
  const messages = new Map<string, CanonicalMessage>();
  for (const value of items) {
    const item = memoryItem(value);
    const key = association(item.memory);
    const text = contextItemMessageText(item);
    const existing = messages.get(key);
    if (existing !== undefined && (existing.text !== text
      || existing.reference.modelIdentity?.scope !== item.memory.modelIdentity?.scope)) missingSource();
    messages.set(key, { text, reference: item.memory });
  }
  return messages;
}

function projectionSources(
  message: MemoryMessageProjection,
  canonical: ReadonlyMap<string, CanonicalMessage>,
): readonly ContextMemoryReference[] {
  const projection = message.memory;
  if (projection === undefined || !Array.isArray(projection.sources) || projection.sources.length === 0
    || !["entry", "excerpt", "summary"].includes(projection.form) || typeof message.text !== "string") missingSource();
  if (projection.form !== "summary" && projection.sources.length !== 1) missingSource();
  const seen = new Set<string>();
  const sources = projection.sources.map((value) => {
    const source = contextMemoryReference(value);
    const key = association(source);
    const original = canonical.get(key);
    if (original === undefined || seen.has(key)) missingSource();
    seen.add(key);
    if (original.reference.modelIdentity?.scope !== source.modelIdentity?.scope) missingSource();
    if (original.reference.modelIdentity !== undefined
      && (projection.form !== "entry" || projection.sources.length !== 1)) missingSource();
    if (projection.form === "entry" && original.text !== message.text) missingSource();
    return source;
  });
  return Object.freeze(sources);
}

/**
 * Remeasure actual message text, never a pack's declared tokens or omitted list.
 * The owner supplies known canonical items and derives excerpt/summary associations
 * from its actual transformation. This pure check neither grants access nor proves dispatch.
 */
export function measureMemoryMessages(input: {
  readonly messages: readonly MemoryMessageProjection[];
  readonly canonical: readonly ContextItem[];
  readonly counter: TokenCounter;
  readonly budgetTokens: number;
}): MemoryMessageMeasurement {
  assertBudget(input.budgetTokens);
  const basis = counterBasis(input.counter);
  const canonical = canonicalMessages(input.canonical);
  const references = new Map<string, ContextMemoryReference>();
  const entries = new Set<string>();
  const parts: MemoryMessageMeasurement["parts"][number][] = [];
  let tokens = 0;
  for (const [index, message] of input.messages.entries()) {
    if (message.memory === undefined) continue;
    const sources = projectionSources(message, canonical);
    const form = message.memory.form;
    if (form === "entry") {
      const key = identity(sources[0]!);
      if (entries.has(key)) missingSource();
      entries.add(key);
    }
    const count = countText(input.counter, basis, message.text);
    if (input.budgetTokens === 0 || count > input.budgetTokens - tokens) {
      throw createPrologueError("CONTEXT_BUDGET_EXCEEDED", "The final memory message wrappers exceed the memory context budget.");
    }
    tokens += count;
    for (const source of sources) references.set(association(source), source);
    parts.push(Object.freeze({ index, tokens: count, sources, form }));
  }
  return Object.freeze({ tokens, basis, references: Object.freeze([...references.values()]), parts: Object.freeze(parts) });
}
