import { createPrologueError,fingerprintText,isPrologueError,validateExactRef,type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget,memoryReadAccessTarget,type MemoryAccess,type MemoryAccessTarget,type MemoryReadAccessRequest } from "./access.js";
import {
type MemoryEntry,
type MemoryHistory,
type MemoryScope,checkMemoryCancellation,freezeMemoryValue,historyFromHeld
} from "./memory-record.js";
import { MemoryRecords } from "./memory-storage.js";
import type { MemoryContextItem,MemoryHistoryOptions,MemoryListScopesInput,MemoryReadOptions,RecallQuery,ScopePreview } from "./memory.js";
import { memoryDataFields, snapshotMemoryContent } from "./content.js";
import type { MemoryReadMode } from "./policy.js";
import { MemoryRecall, type MemoryContextSelection } from "./memory-recall.js";

/** Internal snapshot of an already authorized canonical read; never supplied by the App. */
export interface MemoryReadSnapshot {
  readonly target: MemoryAccessTarget;
  readonly readMode: MemoryReadMode;
}

function parseHistoryReadOptions(
  ref: ExactRef<"memory">,
  options: MemoryHistoryOptions,
  contentLimits: MemoryAccess["contentLimits"],
): { readonly ref: ExactRef<"memory">; readonly fixed: MemoryHistoryOptions } {
  ref = validateExactRef(snapshotMemoryContent(ref, contentLimits), "memory");
  if (ref.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory history read needs its canonical reference.");
  const fixed = snapshotMemoryContent(memoryDataFields(options, 3), contentLimits, { signal: true });
  if (Object.keys(fixed).some((key) => !["scope", "owner", "signal"].includes(key))
    || ((fixed.scope !== undefined) !== (fixed.owner !== undefined))
    || (fixed.scope !== undefined && (!["user", "app", "character", "session", "project"].includes(fixed.scope)
      || typeof fixed.owner !== "string" || !fixed.owner.trim()))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory history read needs a valid scope and owner when scoped.");
  }
  return { ref, fixed };
}

/** Authorizes persisted reads and prepares data-only context items. */
export class MemoryReads {
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess) {}
  read = async (ref: ExactRef<"memory">, options: MemoryReadOptions, recall = false, firstAttempt = 0,
    listRequest?: (entry: MemoryEntry) => MemoryReadAccessRequest): Promise<MemoryEntry | undefined> => {
    this.access.assertAvailable();
    const check = (entry: MemoryEntry) => listRequest === undefined
      ? this.access.check({ action: recall ? "read" : this.access.readAction,
        target: memoryAccessTarget(entry), readMode: options.readMode ?? "task" })
      : this.access.checkReadBatch([listRequest(entry)]);
    for (let attempt = firstAttempt; attempt < 2; attempt += 1) {
      const found = await this.records.reread(ref);
      if (found === undefined || found.entry.tombstoned) return undefined;
      await check(found.entry);
      const current = await this.records.reread(ref);
      if (current?.entry.version === found.entry.version) {
        // Persistence may wait after the first permission check. Recheck the live
        // grant and lifecycle on that same canonical version before returning it.
        await check(current.entry);
        this.records.assertCurrent([{ id: current.entry.ref.id, version: current.entry.version }]);
        return current.entry;
      }
    }
    throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its read was authorized.");
  };
    async get(ref: ExactRef<"memory">, options: MemoryReadOptions = {}): Promise<MemoryEntry | undefined> {
      return this.read(ref, options);
    }

    async history(ref: ExactRef<"memory">, options: MemoryHistoryOptions = {}): Promise<MemoryHistory | undefined> {
      this.access.assertManagement();
      const parsed = parseHistoryReadOptions(ref, options, this.access.contentLimits);
      const load = async () => parsed.fixed.scope !== undefined && parsed.fixed.owner !== undefined
        ? (await this.records.readScoped(parsed.ref, { scope: parsed.fixed.scope, owner: parsed.fixed.owner }, parsed.fixed.signal === undefined ? {} : { signal: parsed.fixed.signal })).held
        : this.records.reread(parsed.ref);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        checkMemoryCancellation(parsed.fixed.signal);
        const found = await load();
        if (found === undefined || found.entry.tombstoned) return undefined;
        await this.access.check({ action: "manage-read", target: memoryAccessTarget(found.entry) });
        const current = await load();
        if (current?.entry.version === found.entry.version) {
          await this.access.check({ action: "manage-read", target: memoryAccessTarget(current.entry) });
          this.records.assertCurrent([{ id: current.entry.ref.id, version: current.entry.version }]);
          return historyFromHeld(current);
        }
      }
      throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its history was authorized.");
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
      // Only this list owns the map. Equal ids/versions from a different canonical
      // object cannot reuse its target; neither can a changed version of one object.
      const requests = new WeakMap<MemoryEntry, MemoryReadAccessRequest>();
      const request = (entry: MemoryEntry): MemoryReadAccessRequest => {
        const known = requests.get(entry);
        if (known !== undefined && known.target.version === entry.version) return known;
        const fixed = Object.freeze({ action: this.access.readAction,
          target: memoryReadAccessTarget(entry), readMode: query.readMode ?? "task" });
        requests.set(entry, fixed);
        return fixed;
      };
      const authorizeResult = async (entries: readonly MemoryEntry[]): Promise<void> => {
        await this.access.checkReadBatch(entries.map(request));
        this.records.assertCurrent(entries.map(entry => ({ id: entry.ref.id, version: entry.version })));
      };
      const batches = await this.records.captureList(query);
      if (batches !== undefined) {
        const visible: MemoryEntry[] = [];
        const permitted = async (entries: readonly MemoryEntry[]): Promise<readonly MemoryEntry[]> => {
          if (entries.length === 0) return [];
          // An Authority that answers each request decides the whole page in one call; a refused entry drops alone.
          // If the combined recheck refuses, the page falls back to the batch and per-entry path below.
          const checkEach = this.access.checkEach;
          let each: Awaited<ReturnType<NonNullable<MemoryAccess["checkEach"]>>> | undefined;
          if (checkEach !== undefined) {
            try { each = await checkEach(entries.map(request), true); }
            catch (error) { if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error; }
          }
          if (each !== undefined) return entries.filter((_, at) => each![at] !== undefined);
          try { await this.access.checkReadBatch(entries.map(request)); return entries; }
          catch (error) { if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error; }
          const allowed: MemoryEntry[] = [];
          for (const entry of entries) {
            try { await this.access.checkReadBatch([request(entry)]); allowed.push(entry); }
            catch (error) { if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error; }
          }
          return allowed;
        };
        for (const batch of batches) {
          const found = [...batch.held.values()].map(one => one.entry).filter(entry => !entry.tombstoned);
          const allowed = await permitted(found);
          if (allowed.length === 0) continue;
          // The current observation is dispatched only after every first permission in this batch.
          const current = await this.records.refreshObservation(batch, allowed, query);
          const stable = allowed.flatMap(entry => {
            const now = current.held.get(entry.ref.id)?.entry;
            return now?.version === entry.version ? [now] : [];
          });
          const accepted = await permitted(stable);
          this.records.assertCurrent(accepted.map(entry => ({ id: entry.ref.id, version: entry.version })));
          const byId = new Map(accepted.map(entry => [entry.ref.id, entry]));
          for (const entry of allowed) if (current.held.get(entry.ref.id)?.entry.version !== entry.version) {
            // Exactly the one remaining ordinary round; current never substitutes for its new found.
            try { const retried = await this.read(entry.ref, query, false, 1, request); if (retried !== undefined) byId.set(entry.ref.id, retried); }
            catch (error) { if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error; }
          }
          for (const entry of found) { const result = byId.get(entry.ref.id); if (result !== undefined) visible.push(result); }
        }
        await authorizeResult(visible);
        return Object.freeze(visible);
      }
      await this.records.hydrate([query]);
      const visible: MemoryEntry[] = [];
      for (const entry of this.records.entriesFor(query.scope, query.owner)) {
        try { const current = await this.read(entry.ref, query, false, 0, request); if (current !== undefined) visible.push(current); }
        catch (error) { if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error; }
      }
      await authorizeResult(visible);
      return Object.freeze(visible);
    }
    async listScopes(query: MemoryListScopesInput): Promise<readonly MemoryEntry[]> {
      this.access.assertAvailable();
      const fixed = snapshotMemoryContent(memoryDataFields(query, this.access.contentLimits.maxContentNodes), this.access.contentLimits, { signal: true, scanSecrets: false }) as {
        readonly scopes?: unknown; readonly signal?: AbortSignal; readonly readMode?: MemoryReadMode;
      } & Readonly<Record<string, unknown>>;
      const { signal, readMode = "task" } = fixed;
      if (!Array.isArray(fixed.scopes) || !["task", "explicit", "resident"].includes(readMode)
        || Object.keys(fixed).some(key => !["scopes", "signal", "readMode"].includes(key)))
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory collection read needs explicit scopes and a valid read mode.");
      if (readMode === "resident") throw createPrologueError("MEMORY_NOT_ACCEPTED", "Resident reads require explicit memory references.");
      const scopes = [...new Map((fixed.scopes as readonly unknown[]).map(one => {
        if (one === null || typeof one !== "object" || !["user", "app", "character", "project", "session"].includes(String((one as { scope?: unknown }).scope))
          || typeof (one as { owner?: unknown }).owner !== "string" || !(one as { owner: string }).owner.trim()
          || Object.keys(one).some(key => !["scope", "owner"].includes(key)))
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory collection scope is invalid.");
        const scope = one as { readonly scope: MemoryScope; readonly owner: string };
        return [JSON.stringify([scope.scope, scope.owner]), scope] as const;
      })).values()];
      checkMemoryCancellation(signal);
      if (scopes.length === 0) return Object.freeze([]);
      // Only this collection owns the request map; equal ids/versions from a different canonical object cannot reuse it.
      const requests = new WeakMap<MemoryEntry, MemoryReadAccessRequest>();
      const request = (entry: MemoryEntry): MemoryReadAccessRequest => {
        const known = requests.get(entry);
        if (known !== undefined && known.target.version === entry.version) return known;
        const fixedRequest = Object.freeze({ action: this.access.readAction, target: memoryReadAccessTarget(entry), readMode });
        requests.set(entry, fixedRequest);
        return fixedRequest;
      };
      await this.records.hydrate(scopes.map(one => ({ scope: one.scope, owner: one.owner })));
      checkMemoryCancellation(signal);
      const visible: MemoryEntry[] = [];
      for (const scope of scopes) for (const entry of this.records.entriesFor(scope.scope, scope.owner)) {
        try {
          const current = await this.read(entry.ref, { readMode }, false, 0, request);
          checkMemoryCancellation(signal);
          if (current !== undefined) visible.push(current);
        } catch (error) { if (!isPrologueError(error) || error.code !== "MEMORY_SCOPE_DENIED") throw error; }
      }
      checkMemoryCancellation(signal);
      // One final decision for the complete returned set, then every version is asserted before returning.
      await this.access.checkReadBatch(visible.map(request));
      this.records.assertCurrent(visible.map(entry => ({ id: entry.ref.id, version: entry.version })));
      return Object.freeze(visible);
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
