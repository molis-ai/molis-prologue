import { createPrologueError,fingerprintText,isPrologueError,type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget,type MemoryAccess } from "./access.js";
import {
type MemoryEntry,
type MemoryScope
} from "./memory-record.js";
import { MemoryRecords } from "./memory-storage.js";
import type { MemoryContextItem,MemoryReadOptions,RecallQuery,ScopePreview } from "./memory.js";
import { MemoryRecall, type MemoryContextSelection } from "./memory-recall.js";

/** Authorizes persisted reads and prepares data-only context items. */
export class MemoryReads {
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess) {}
  read = async (ref: ExactRef<"memory">, options: MemoryReadOptions, recall = false): Promise<MemoryEntry | undefined> => {
    this.access.assertAvailable();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const found = await this.records.reread(ref);
      if (found === undefined || found.entry.tombstoned) return undefined;
      await this.access.check({ action: recall ? "read" : this.access.readAction, target: memoryAccessTarget(found.entry), readMode: options.readMode ?? "task" });
      const current = await this.records.reread(ref);
      if (current?.entry.version === found.entry.version) {
        // Persistence may wait after the first permission check. Recheck the live
        // grant and lifecycle on that same canonical version before returning it.
        await this.access.check({ action: recall ? "read" : this.access.readAction, target: memoryAccessTarget(current.entry), readMode: options.readMode ?? "task" });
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

    async toContextItems(result: MemoryContextSelection, budgetChars: number): Promise<readonly MemoryContextItem[]> {
      this.access.assertAvailable();
      if (!Number.isSafeInteger(budgetChars) || budgetChars < 0) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory context budget must be a nonnegative integer.");
      const currentEntries = new Map<string, MemoryEntry>();
      let maxItems = result.hits.length;
      let budgetTokens: number | undefined;
      for (const hit of result.hits) {
        const previous = currentEntries.get(hit.entry.ref.id);
        if (previous !== undefined) {
          if (previous.version !== hit.entry.version) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
          continue;
        }
        const current = await this.read(hit.entry.ref, { readMode: result.readMode ?? "task" }, true);
        if (current === undefined || current.version !== hit.entry.version) throw createPrologueError("STORAGE_CONFLICT", "That recalled memory changed before use.");
        const policy = await this.access.check({ action: "read", target: memoryAccessTarget(current), readMode: result.readMode ?? "task" });
        budgetChars = Math.min(budgetChars, policy?.budgets.maxChars ?? budgetChars);
        if (policy?.budgets.budgetTokens !== undefined) budgetTokens = Math.min(budgetTokens ?? policy.budgets.budgetTokens, policy.budgets.budgetTokens);
        maxItems = Math.min(maxItems, policy?.budgets.maxItems ?? maxItems);
        currentEntries.set(current.ref.id, current);
      }
      const out: MemoryContextItem[] = [];
      const selected: MemoryEntry[] = [];
      let used = 0;
      for (const entry of currentEntries.values()) {
        if (out.length >= maxItems) break;
        if (used + entry.text.length > budgetChars) continue;
        used += entry.text.length;
        selected.push(entry);
        out.push({ ref: entry.ref, version: entry.version, text: entry.text, origin: entry.origin, ...(budgetTokens === undefined ? {} : { budgetTokens }) });
      }
      await this.authorizeResult(selected, { readMode: result.readMode ?? "task" }, true);
      return Object.freeze(out);
    }
}
