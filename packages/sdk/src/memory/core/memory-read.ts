import { createPrologueError,fingerprintText,isPrologueError,type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget,type MemoryAccess,type MemoryAccessTarget } from "./access.js";
import {
type MemoryEntry,
type MemoryScope,checkMemoryCancellation,freezeMemoryValue
} from "./memory-record.js";
import { MemoryRecords, type Held } from "./memory-storage.js";
import type { MemoryContextItem,MemoryReadOptions,MemoryListScopesInput,RecallQuery,ScopePreview } from "./memory.js";
import { MemoryObservedReads, type MemoryCanonical } from "./memory-observations.js";
import { memoryDataFields, snapshotMemoryContent } from "./content.js";
import type { MemoryReadMode } from "./policy.js";
import { MemoryRecall, type MemoryContextSelection } from "./memory-recall.js";

/** Internal snapshot of an already authorized canonical read; never supplied by the App. */
export interface MemoryReadSnapshot {
  readonly target: MemoryAccessTarget;
  readonly readMode: MemoryReadMode;
}

/** Authorizes persisted reads and prepares data-only context items. */
export class MemoryReads {
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess) {}
  read = async (ref: ExactRef<"memory">, options: MemoryReadOptions, recall = false, signal?: AbortSignal, checks: Pick<MemoryAccess, "check"> = this.access,
    readCurrent: (ref: ExactRef<"memory">, signal?: AbortSignal) => Promise<Held | undefined> = (ref, signal) => this.records.reread(ref, false, signal)): Promise<MemoryEntry | undefined> => {
    this.access.assertAvailable();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      checkMemoryCancellation(signal);
      const found = await readCurrent(ref, signal);
      checkMemoryCancellation(signal);
      if (found === undefined || found.entry.tombstoned) return undefined;
      await checks.check({ action: recall ? "read" : this.access.readAction, target: memoryAccessTarget(found.entry), readMode: options.readMode ?? "task" });
      checkMemoryCancellation(signal);
      const current = await readCurrent(ref, signal);
      checkMemoryCancellation(signal);
      if (current?.entry.version === found.entry.version) {
        // Persistence may wait after the first permission check. Recheck the live
        // grant and lifecycle on that same canonical version before returning it.
        await checks.check({ action: recall ? "read" : this.access.readAction, target: memoryAccessTarget(current.entry), readMode: options.readMode ?? "task" });
        checkMemoryCancellation(signal);
        this.records.assertCurrent([{ id: current.entry.ref.id, version: current.entry.version }]);
        return current.entry;
      }
    }
    throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its read was authorized.");
  };
    async get(ref: ExactRef<"memory">, options: MemoryReadOptions = {}): Promise<MemoryEntry | undefined> {
      return this.read(ref, options);
    }

    private async authorizeResult(entries: readonly MemoryEntry[], options: MemoryReadOptions, recall = false): Promise<void> {
      await this.access.checkMany(entries.map((entry) => ({ action: recall ? "read" : this.access.readAction,
        target: memoryAccessTarget(entry), readMode: options.readMode ?? "task" })));
      this.records.assertCurrent(entries.map((entry) => ({ id: entry.ref.id, version: entry.version })));
    }

    /** Internal Run use: one current grant decision for every carried read intent. */
    async checkReads(requests: readonly { readonly ref: ExactRef<"memory">; readonly version: number; readonly readMode: MemoryReadMode }[]): Promise<() => void> {
      this.access.assertAvailable();
      const fixed = requests.map((one) => ({ ...one, ref: { ...one.ref } }));
      const current: { entry: MemoryEntry; readMode: MemoryReadMode }[] = [];
      for (const request of fixed) {
        const entry = await this.read(request.ref, { readMode: request.readMode }, true);
        if (entry === undefined || entry.version !== request.version) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory carried by this model request is no longer current or authorized.");
        }
        current.push({ entry, readMode: request.readMode });
      }
      const granted = await this.access.checkCurrent(current.map(({ entry, readMode }) => ({ action: "read", target: memoryAccessTarget(entry), readMode })));
      const versions = current.map(({ entry }) => ({ id: entry.ref.id, version: entry.version }));
      const assertCurrent = () => { granted(); this.records.assertCurrent(versions); };
      assertCurrent();
      return assertCurrent;
    }

    /** Capture synchronously after canonical Context selection, before any further await. */
    captureReads(requests: readonly { readonly ref: ExactRef<"memory">; readonly version: number; readonly readMode: MemoryReadMode }[]): readonly MemoryReadSnapshot[] {
      this.records.assertCurrent(requests.map((one) => ({ id: one.ref.id, version: one.version })));
      return Object.freeze(requests.map((one) => freezeMemoryValue({ readMode: one.readMode,
        target: memoryAccessTarget(this.records.held.get(one.ref.id)!.entry) })));
    }

    /** Revalidate the known identity before deciding to discard its old projection. */
    async refreshReads(snapshots: readonly MemoryReadSnapshot[], signal?: AbortSignal): Promise<readonly MemoryReadSnapshot[]> {
      this.access.assertAvailable();
      checkMemoryCancellation(signal);
      const requests = snapshots.map(({ target, readMode }) => ({ action: "read" as const, target, readMode }));
      const invalid: MemoryReadSnapshot[] = [], unchanged: { id: string; version: number }[] = [];
      for (const snapshot of snapshots) {
        checkMemoryCancellation(signal);
        const { target, readMode } = snapshot;
        const { held: found } = await this.records.readScoped(target.ref as ExactRef<"memory">, target, signal === undefined ? {} : { signal });
        // The original identity remains available for permission checks after purge.
        // A live successor also presents its own actual classification to the grant.
        if (found !== undefined && !found.entry.tombstoned) {
          requests.push({ action: "read", target: memoryAccessTarget(found.entry), readMode });
        }
        if (found === undefined || found.entry.tombstoned || found.entry.version !== target.version
          || found.entry.paused !== undefined || found.entry.disabled !== undefined) invalid.push(snapshot);
        else unchanged.push({ id: target.ref.id, version: target.version });
      }
      await this.access.checkRetainedReads(requests);
      checkMemoryCancellation(signal);
      this.records.assertCurrent(unchanged);
      return Object.freeze(invalid);
    }

    async getMany(refs: readonly ExactRef<"memory">[], options: MemoryReadOptions = {}): Promise<readonly MemoryEntry[]> {
      this.access.assertAvailable();
      const entries: MemoryEntry[] = [];
      for (const ref of new Map(refs.map((one) => [one.id, one])).values()) {
        const entry = await this.read(ref, options);
        if (entry !== undefined) entries.push(entry);
      }
      await this.authorizeResult(entries, options);
      return Object.freeze(entries);
    }

    async list(query: { readonly scope: MemoryScope; readonly owner: string } & MemoryReadOptions): Promise<readonly MemoryEntry[]> {
      this.access.assertAvailable();
      if (query.readMode === "resident") throw createPrologueError("MEMORY_NOT_ACCEPTED", "Resident reads require explicit memory references.");
      await this.records.hydrate([query]);
      const visible: MemoryEntry[] = [];
      for (const entry of this.records.entriesFor(query.scope, query.owner)) {
        try { const current = await this.get(entry.ref, query); if (current !== undefined) visible.push(current); }
        catch (error) { if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error; }
      }
      await this.authorizeResult(visible, query);
      return Object.freeze(visible);
    }

    async listScopes(query: MemoryListScopesInput): Promise<readonly MemoryEntry[]> {
      this.access.assertAvailable();
      const fixed = snapshotMemoryContent(memoryDataFields(query, this.access.contentLimits.maxContentNodes), this.access.contentLimits, { signal: true, scanSecrets: false });
      const { signal, readMode = "task" } = fixed;
      if (!Array.isArray(fixed.scopes) || !["task", "explicit", "resident"].includes(readMode)
        || Object.keys(fixed).some(key => !["scopes", "signal", "readMode"].includes(key)))
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory collection read needs explicit scopes and a valid read mode.");
      if (readMode === "resident") throw createPrologueError("MEMORY_NOT_ACCEPTED", "Resident reads require explicit memory references.");
      const scopes = [...new Map(fixed.scopes.map(one => {
        if (one === null || typeof one !== "object" || !["user", "app", "character", "project", "session"].includes(one.scope)
          || typeof one.owner !== "string" || !one.owner.trim() || Object.keys(one).some(key => !["scope", "owner"].includes(key)))
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory collection scope is invalid.");
        return [JSON.stringify([one.scope, one.owner]), one] as const;
      })).values()];
      checkMemoryCancellation(signal);
      if (scopes.length === 0) return Object.freeze([]);
      const access = this.access.readQuery?.() ?? this.access;
      const observed = new MemoryObservedReads(this.records), seeds = new Map<string, MemoryCanonical>();
      let completed = false;
      try {
        const request = (entry: MemoryEntry) => ({ action: this.access.readAction, target: memoryAccessTarget(entry), readMode });
        const candidates = scopes.flatMap(one => this.records.entriesFor(one.scope, one.owner)).map(entry => observed.capture(this.records.held.get(entry.ref.id)!));
        try {
          await access.checkMany(candidates.map(one => request(one.held.entry)));
          checkMemoryCancellation(signal);
          for (const one of candidates) seeds.set(one.held.entry.ref.id, one);
        } catch (error) {
          checkMemoryCancellation(signal);
          if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error;
          for (const one of candidates) {
            try { await access.check(request(one.held.entry)); checkMemoryCancellation(signal); seeds.set(one.held.entry.ref.id, one); }
            catch (denial) { checkMemoryCancellation(signal); if (!isPrologueError(denial) || denial.code !== "MEMORY_SCOPE_DENIED") throw denial; }
          }
        }
        const unchanged = await observed.hydrate(scopes, seeds, signal);
        checkMemoryCancellation(signal);
        const visible: MemoryEntry[] = [], canonicals: MemoryCanonical[] = [];
        for (const scope of scopes) for (const entry of this.records.entriesFor(scope.scope, scope.owner)) {
          try {
            const held = this.records.held.get(entry.ref.id)!;
            const current = unchanged.has(held) ? entry : await this.read(entry.ref, { readMode }, false, signal, access, observed.reread);
            checkMemoryCancellation(signal);
            if (current !== undefined) {
              const canonical = this.records.held.get(current.ref.id);
              if (canonical?.entry !== current) throw createPrologueError("STORAGE_CONFLICT", "That canonical memory changed while its read was authorized.");
              visible.push(current); canonicals.push(observed.capture(canonical));
            }
          } catch (error) { checkMemoryCancellation(signal); if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error; }
        }
        const result = Object.freeze(visible);
        const granted = await access.checkCurrent(result.map(request));
        checkMemoryCancellation(signal);
        granted();
        for (const canonical of canonicals) observed.assertCurrent(canonical);
        this.records.assertCurrent(result.map(entry => ({ id: entry.ref.id, version: entry.version })));
        checkMemoryCancellation(signal);
        completed = true;
        return result;
      } finally { if (!completed) observed.release(); }
    }
    async previewScope({ scope, owner }: { readonly scope: MemoryScope; readonly owner: string }): Promise<ScopePreview> {
      this.access.assertManagement();
      const entries = await this.list({ scope, owner });
      /*
       * 指纹认的是**这一刻范围里有哪几条**。
       *
       * 只数条数不够：删掉一条又写进一条，数目一样而内容换了人。
       */
      const batch = fingerprintText(
        entries.map((one) => `${one.ref.id}:${one.version}`).join("|"),
      );
      return {
        scope,
        owner,
        count: entries.length,
        // **不给正文**：预览是给人扫一眼「我要删的是哪一批」。
        entries: Object.freeze(entries.map((one) => ({ ref: one.ref, origin: one.origin, version: one.version }))),
        fingerprint: batch,
      };
    }
    recall(query: RecallQuery) { return new MemoryRecall(this.records, this.access).recall(query); }

    toContextItems(result: MemoryContextSelection, budgetChars: number): Promise<readonly MemoryContextItem[]> {
      return this.contextItems(result.hits.map(({ entry }) => ({ ref: entry.ref, version: entry.version, readMode: result.readMode ?? "task" })), budgetChars);
    }

    /** One payload allowance for all sources, retaining each entry's read intent. */
    async contextItems(requests: readonly { readonly ref: ExactRef<"memory">; readonly version: number; readonly readMode: MemoryReadMode }[], budgetChars: number): Promise<readonly MemoryContextItem[]> {
      this.access.assertAvailable();
      if (!Number.isSafeInteger(budgetChars) || budgetChars < 0) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory context budget must be a nonnegative integer.");
      const fixed = requests.map((one) => ({ ...one, ref: { ...one.ref } }));
      const currentEntries = new Map<string, { entry: MemoryEntry; readMode: MemoryReadMode }>();
      let maxItems = fixed.length;
      let budgetTokens: number | undefined;
      for (const request of fixed) {
        const previous = currentEntries.get(request.ref.id);
        if (previous !== undefined) {
          if (previous.entry.version !== request.version) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
          continue;
        }
        const current = await this.read(request.ref, { readMode: request.readMode }, true);
        if (current === undefined || current.version !== request.version) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
        const policy = await this.access.check({ action: "read", target: memoryAccessTarget(current), readMode: request.readMode });
        budgetChars = Math.min(budgetChars, policy?.budgets.maxChars ?? budgetChars);
        if (policy?.budgets.budgetTokens !== undefined) budgetTokens = Math.min(budgetTokens ?? policy.budgets.budgetTokens, policy.budgets.budgetTokens);
        maxItems = Math.min(maxItems, policy?.budgets.maxItems ?? maxItems);
        currentEntries.set(current.ref.id, { entry: current, readMode: request.readMode });
      }
      const out: MemoryContextItem[] = [];
      const selected: { entry: MemoryEntry; readMode: MemoryReadMode }[] = [];
      let used = 0;
      for (const candidate of currentEntries.values()) {
        const { entry } = candidate;
        if (out.length >= maxItems) break;
        if (used + entry.text.length > budgetChars) continue;
        used += entry.text.length;
        selected.push(candidate);
        out.push({ ref: entry.ref, version: entry.version, text: entry.text, origin: entry.origin, ...(budgetTokens === undefined ? {} : { budgetTokens }) });
      }
      await this.access.checkMany(selected.map(({ entry, readMode }) => ({ action: "read", target: memoryAccessTarget(entry), readMode })));
      this.records.assertCurrent(selected.map(({ entry }) => ({ id: entry.ref.id, version: entry.version })));
      return Object.freeze(out);
    }
}
