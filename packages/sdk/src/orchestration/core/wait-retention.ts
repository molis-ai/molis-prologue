import { createPrologueError, mintRef, stableStringify, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import type { RegistryRow, RegistryStore } from "../../runtime/core/index.js";
import type { StoredWait } from "./waits.js";

export const WAIT_ROW_SHAPE = 2;
const globalScope = { kind: "global" } as const;
const invalid = () => createPrologueError("STORAGE_RECONCILE_REQUIRED", "The wait identity cannot be verified.");

/** The wait's one persisted identity boundary, shared by hydration and retention. */
export function readStoredWait(row: Pick<RegistryRow<unknown>, "id" | "shape" | "value">): StoredWait {
  const value = row.value;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const one = value as StoredWait;
  if (one.id !== row.id || !["waiting", "satisfied", "failed", "expired", "cancelled", "needs-reconciliation"].includes(one.state)) throw invalid();
  if (!Array.isArray(one.on) || !one.on.length || !Array.isArray(one.observations) || one.on.length !== one.observations.length ||
      !["success", "settled"].includes(one.until) || !["any", "all"].includes(one.mode) ||
      one.early !== undefined && (one.early !== true || one.mode !== "all" || one.until !== "settled")) throw invalid();
  try {
    if (validateExactRef(one.session, "session").revision !== 1 || one.run !== undefined && validateExactRef(one.run, "run").revision !== 1) throw invalid();
    if (one.checks !== undefined && (!Array.isArray(one.checks?.progress) || one.checks.progress.length !== one.on.length ||
        !Number.isSafeInteger(one.checks.generation))) throw invalid();
    for (const [index, condition] of one.on.entries()) {
      if (typeof one.observations[index]?.status !== "string") throw invalid();
      const progress = one.checks?.progress[index];
      switch (condition?.kind) {
        case "external":
          if (!condition.check?.checker?.id || !progress || !Number.isSafeInteger(progress.attempt) ||
              !Number.isSafeInteger(progress.errors) ||
              (progress.stopped === undefined ? !Number.isFinite(progress.nextAtMs) : typeof progress.stopped?.code !== "string")) throw invalid();
          break;
        case "node": if (!condition.board || !condition.node) throw invalid(); break;
        case "command": if (!condition.task) throw invalid(); break;
        case "pending": if (!condition.pending?.id) throw invalid(); break;
        case "envelope": validateExactRef(condition.envelope, "envelope"); break;
        default: throw invalid();
      }
    }
    if (one.scope.kind === "session") {
      if (one.lastArchive !== undefined && (!Number.isSafeInteger(one.lastArchive) || one.lastArchive < 0)) throw invalid();
      const ref = validateExactRef(one.scope.session, "session");
      if (ref.id !== one.session.id || ref.revision !== one.session.revision || one.by !== "app" || one.run ||
          one.afterwards || one.autoContinue || one.continued || one.onFailure || one.onEarlyContinue) throw invalid();
    } else if (one.scope.kind !== "board-step" || !one.scope.board || !one.scope.node ||
        !Number.isSafeInteger(one.scope.generation)) throw invalid();
    validateExactRef(mintRef("wait", one.id), "wait");
  } catch { throw invalid(); }
  return one;
}

type WaitReader = Pick<RegistryStore<unknown>, "scanValidated" | "scanIdentities">;

/**
 * One page of waits: every identity on it must be a wait this owner wrote (a foreign or broken one would escape a purge),
 * then the bodies. The page is not re-read to prove nothing moved in between: a wait written meanwhile is not this purge's,
 * and each row's own removal is still guarded by its own version (`expectedAt`).
 */
async function waitPage(reader: WaitReader, query: { readonly limit: number; readonly cursor?: string; readonly signal?: AbortSignal }, current: () => void) {
  current(); const identities = await reader.scanIdentities(query); current();
  for (const one of identities.records) if (!one.valid || !one.cleared && (one.scope !== "global")) throw invalid();
  const page = await reader.scanValidated(globalScope, query); current();
  return { ...page, rows: page.rows.map(row => ({ ...row, value: readStoredWait(row) })) };
}

/** One persistent deletion owner; callers already hold the original Session purge decision and its lane. */
export function createWaitRetention(store: Pick<RegistryStore<StoredWait>, "scanValidated" | "scanIdentities" | "purge" | "get" | "list">) {
  return {
    async confirms(value: StoredWait, expectedAt: number): Promise<boolean> {
      const read = await store.get(globalScope, value.id).catch(() => undefined);
      return read !== undefined && read.at === expectedAt + 1
        && stableStringify(read.value) === stableStringify(JSON.parse(JSON.stringify(value)));
    },
    async read(onUnreadable?: (id: string | undefined) => void) {
      const rows: RegistryRow<StoredWait>[] = [];
      for (const row of await store.list(globalScope, { followUpdatedRow: true, onUnreadable: id => onUnreadable?.(id) })) {
        try { rows.push({ ...row, value: readStoredWait(row) }); }
        catch { onUnreadable?.(row.id); }
      }
      return rows;
    },
    async purgeSession(ref: ExactRef<"session">, current: () => void): Promise<void> {
      const selected: RegistryRow<unknown>[] = [];
      let cursor: string | undefined;
      do {
        current();
        const page = await waitPage(store, { limit: 100, ...(cursor === undefined ? {} : { cursor }) }, current);
        current();
        for (const row of page.rows) if (row.value.session.id === ref.id) selected.push(row);
        cursor = page.cursor;
      } while (cursor !== undefined);
      for (const row of selected) {
        current();
        await store.purge(globalScope, row.id, { expectedAt: row.at, retainIdentity: true,
          beforeCommit: async () => { current(); return current; } });
        current();
      }
    },
  };
}
