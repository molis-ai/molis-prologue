import { createPrologueError, stableStringify, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation,
  type MemoryEntry, type MemoryMeta, type MemoryMutationOptions, type MemoryScope, type MemoryStoreOwner, type MemoryStoredRow } from "./memory.js";
import { encodeMemoryOwner, freezeMemoryValue } from "./memory-record.js";
import { assertMemorySourceIdentities, assertMemorySourceRefs, candidateCreationId,
  type MemorySourceIdentity, type MemorySourcePort, type MemorySourceRef } from "./candidate-sources.js";
import type { ScopedCandidate } from "./candidates.js";

const SHAPE = 3;
const ROW_VERSION = 1;

export interface StoredCandidate {
  readonly id: string;
  readonly version: number;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly meta: MemoryMeta;
  readonly state: ScopedCandidate["state"];
  readonly createdAtMs: number;
  readonly settledAtMs?: number;
  readonly entryId?: string;
  readonly entryVersion?: number;
  /** 同一次决定的原始条件；占用不会改变公开版本。 */
  readonly decision?: { readonly input: string; readonly operationId: string; readonly expectedVersion: number };
  readonly creation?: { readonly operationId: string; readonly input: string };
  readonly sources?: readonly MemorySourceIdentity[];
}

export interface CandidateRowStore {
  put(input: {
    readonly scope: { readonly kind: "owner"; readonly id: string };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredCandidate;
    readonly expectedAt: number;
    readonly signal?: AbortSignal;
    readonly beforeCommit?: () => Promise<void>;
  }): Promise<{ readonly at: number }>;
  get(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number): Promise<MemoryStoredRow | undefined>;
  list(scope: { readonly kind: "owner"; readonly id: string }): Promise<readonly MemoryStoredRow[]>;
  purge(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number,
    options: { readonly expectedAt: number; readonly retainIdentity: true; readonly signal?: AbortSignal; readonly beforeCommit?: () => Promise<void> }): Promise<void>;
}

export function candidateView(row: StoredCandidate): ScopedCandidate {
  return freezeMemoryValue({
    ref: mintRef("memory-candidate", row.id), version: row.version, scope: row.scope, owner: row.owner,
    text: row.text, origin: row.origin, tags: Object.freeze([...row.tags]), meta: Object.freeze({ ...row.meta }),
    state: row.state, createdAtMs: row.createdAtMs,
    ...(row.settledAtMs === undefined ? {} : { settledAtMs: row.settledAtMs }),
    ...(row.entryId === undefined ? {} : { entry: mintRef("memory", row.entryId) }),
    ...(row.sources === undefined ? {} : { sources: row.sources }),
  });
}

export async function decodeCandidateRow(stored: MemoryStoredRow, expected: { readonly appId: string; readonly scope: MemoryScope; readonly owner: string; readonly id?: string }): Promise<StoredCandidate> {
  if (!Number.isSafeInteger(stored.shape) || stored.shape < 1 || stored.shape > SHAPE) {
    throw createPrologueError("REGISTRY_SHAPE_AHEAD", "That candidate shape is not supported by this writer.");
  }
  const raw = stored.value as StoredCandidate | null;
  const version = stored.shape === 1 && raw?.version === undefined ? 1 : raw?.version;
  if (!Number.isSafeInteger(stored.at) || stored.at < 1 || raw === null || typeof raw !== "object"
    || typeof raw.id !== "string" || raw.id !== stored.id || raw.scope !== expected.scope || raw.owner !== expected.owner
    || (expected.id !== undefined && raw.id !== expected.id) || typeof raw.text !== "string" || typeof raw.origin !== "string"
    || !Array.isArray(raw.tags) || raw.tags.some((tag) => typeof tag !== "string") || !Number.isSafeInteger(version) || version! < 1
    || !["pending", "accepted", "promoted", "discarded", "expired"].includes(raw.state)
    || !Number.isFinite(raw.createdAtMs) || (raw.settledAtMs !== undefined && !Number.isFinite(raw.settledAtMs))
    || (raw.entryId !== undefined && typeof raw.entryId !== "string")
    || (raw.entryVersion !== undefined && (!Number.isSafeInteger(raw.entryVersion) || raw.entryVersion < 1))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That stored candidate does not match its identity or shape.");
  }
  assertMemoryMeta(raw.meta);
  if (raw.decision !== undefined && (typeof raw.decision?.input !== "string" || typeof raw.decision.operationId !== "string"
    || !raw.decision.operationId.trim() || !Number.isSafeInteger(raw.decision.expectedVersion) || raw.decision.expectedVersion < 1)) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate decision cannot be resumed by this writer.");
  }
  if (raw.creation !== undefined) {
    if (stored.shape < 3 || raw.creation === null || typeof raw.creation !== "object" || typeof raw.creation.input !== "string"
      || typeof raw.creation.operationId !== "string" || !raw.creation.operationId.trim()
      || raw.id !== await candidateCreationId({ appId: expected.appId, scope: raw.scope, owner: raw.owner, operationId: raw.creation.operationId })) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate creation does not match its persistent identity.");
    }
  } else if (raw.id.startsWith("proposal1.")) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate is missing its persistent creation identity.");
  }
  if (raw.sources !== undefined) {
    if (stored.shape < 3 || raw.creation === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate shape cannot carry source identities.");
    assertMemorySourceIdentities(raw.sources);
  }
  if (raw.creation !== undefined) {
    let original: { readonly sources?: readonly MemorySourceRef[] };
    try {
      original = JSON.parse(raw.creation.input) as typeof original;
      if (original === null || typeof original !== "object" || Array.isArray(original)) throw new Error();
    } catch {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate creation input cannot be read.");
    }
    if (original.sources !== undefined) assertMemorySourceRefs(original.sources);
    const identities = raw.sources?.map(({ eventId, version }) => ({ eventId, version }));
    if (stableStringify(original.sources ?? null) !== stableStringify(identities ?? null)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate source identity no longer matches its creation.");
    }
  }
  return { ...raw, version: version! };
}

export function assertCandidateDecision(row: StoredCandidate, decision: unknown, options: MemoryMutationOptions): string {
  assertMemoryMutation(options);
  const canonical = stableStringify(decision);
  if (row.decision !== undefined) {
    if (row.decision.operationId !== options.operationId || row.decision.expectedVersion !== options.expectedVersion
      || row.decision.input !== canonical) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate has already started a different decision.");
    }
  } else {
    if (row.version !== options.expectedVersion) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed since it was observed.");
    if (row.state !== "pending") throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate is no longer pending.");
  }
  return canonical;
}

export interface CandidateBoxInput {
  readonly appId: string;
  readonly sources?: MemorySourcePort;
  readonly memory: MemoryStoreOwner;
  readonly now?: () => Promise<number>;
  readonly store?: CandidateRowStore;
}

export class CandidateRecords {
  constructor(readonly input: CandidateBoxInput) {}
  readonly held = new Map<string, StoredCandidate>();
  readonly versions = new Map<string, number>();
  private writes = Promise.resolve();
  enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const run = this.writes.then(work, work);
    this.writes = run.then(() => undefined, () => undefined);
    return run;
  };
  clock = async (): Promise<number> => this.input.now === undefined ? 0 : await this.input.now();
  scopeOf = (scope: MemoryScope, owner: string) => ({ kind: "owner" as const, id: `${scope}-${encodeMemoryOwner(owner)}` });
  save = async (row: StoredCandidate, guard: () => Promise<void>, signal?: AbortSignal, expectedAt = this.versions.get(row.id) ?? 0): Promise<void> => {
    if (this.input.store !== undefined) {
      const previous = this.held.get(row.id);
      const receipt = await this.input.store.put({ scope: this.scopeOf(row.scope, row.owner), id: row.id, version: ROW_VERSION,
        shape: SHAPE, value: row, expectedAt, beforeCommit: guard, ...(signal === undefined ? {} : { signal }) });
      const current = this.held.get(row.id);
      if ((this.versions.get(row.id) ?? 0) > receipt.at || (current !== undefined && current.version > row.version)
        || (previous !== undefined && current === undefined)) {
        throw createPrologueError("STORAGE_CONFLICT", "That candidate changed before its write receipt arrived.");
      }
      this.versions.set(row.id, receipt.at);
    }
    else { await guard(); checkMemoryCancellation(signal); }
    this.held.set(row.id, row);
  };
  reread = async (ref: ExactRef<"memory-candidate">): Promise<StoredCandidate | undefined> => {
    let row = this.held.get(ref.id);
    if (row !== undefined && this.input.store !== undefined) {
      const current = await this.input.store.get(this.scopeOf(row.scope, row.owner), row.id, ROW_VERSION);
      const known = this.held.get(ref.id);
      if (known === undefined) return undefined; // A concurrent purge in this owner wins over a late read.
      if (current === undefined) {
        if (known !== row) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed while its persisted value was being read.");
        this.held.delete(ref.id); this.versions.delete(ref.id); row = undefined;
      } else {
        const decoded = await decodeCandidateRow(current, { ...row, id: ref.id, appId: this.input.appId });
        if ((this.versions.get(ref.id) ?? 0) > current.at || known.version > decoded.version) {
          throw createPrologueError("STORAGE_CONFLICT", "That candidate changed while its persisted value was being read.");
        }
        row = decoded; this.held.set(row.id, row); this.versions.set(row.id, current.at);
      }
    }
    return row;
  };
  /** Creation has a stable id even before this owner has hydrated that scope. */
  readCreation = async (scope: MemoryScope, owner: string, id: string): Promise<StoredCandidate | undefined> => {
    if (this.input.store === undefined) return this.held.get(id);
    const known = this.held.get(id), at = this.versions.get(id);
    const stored = await this.input.store.get(this.scopeOf(scope, owner), id, ROW_VERSION);
    if (stored === undefined) {
      if (this.held.get(id) !== known || this.versions.get(id) !== at) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed while it was read.");
      this.held.delete(id); this.versions.delete(id); return undefined;
    }
    const row = await decodeCandidateRow(stored, { appId: this.input.appId, scope, owner, id });
    if ((this.versions.get(id) ?? 0) > stored.at || (this.held.get(id)?.version ?? 0) > row.version) {
      throw createPrologueError("STORAGE_CONFLICT", "That candidate changed while it was read.");
    }
    this.held.set(id, row); this.versions.set(id, stored.at); return row;
  };
  load = async (ref: ExactRef<"memory-candidate">): Promise<StoredCandidate> => {
    const row = await this.reread(ref);
    if (row === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory candidate does not exist.");
    return row;
  };
  assertCurrent = (rows: readonly StoredCandidate[]): void => {
    for (const row of rows) {
      if (this.held.get(row.id)?.version !== row.version) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate changed before use.");
      }
    }
  };
  reserve = async (row: StoredCandidate, decision: unknown, options: MemoryMutationOptions, guard: () => Promise<void>): Promise<StoredCandidate> => {
    const canonical = assertCandidateDecision(row, decision, options);
    await guard();
    if (row.decision !== undefined) return row;
    checkMemoryCancellation(options.signal);
    const reserved = { ...row, decision: { input: canonical, operationId: options.operationId, expectedVersion: options.expectedVersion } };
    await this.save(reserved, guard, options.signal);
    return reserved;
  };
  finish = async (row: StoredCandidate, entry: MemoryEntry, state: "accepted" | "promoted", guard: () => Promise<void>): Promise<MemoryEntry> => {
    await guard();
    if (row.state !== "pending") {
      if (row.entryId !== entry.ref.id || row.entryVersion !== entry.version) {
        throw createPrologueError("STORAGE_CONFLICT", "That memory was changed after the candidate was settled.");
      }
      return entry;
    }
    await this.save({ ...row, version: row.version + 1, state, settledAtMs: await this.clock(), entryId: entry.ref.id, entryVersion: entry.version }, guard);
    return entry;
  };
}

