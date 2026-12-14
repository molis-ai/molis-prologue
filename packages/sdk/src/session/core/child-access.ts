import { createPrologueError, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import type { ScopedStorageReader } from "../../runtime/core/index.js";
import type { createSessionLifecycle } from "./lifecycle.js";
import { readSessionLifetime, readSessionState } from "./records.js";

/** Session-owned admission for child effects; the external callback itself must not reenter a held Session lane. */
export function createSessionChildAccess(store: ScopedStorageReader, lifecycle: ReturnType<typeof createSessionLifecycle>, assertCurrent: () => void) {
  const prepare = (input: ExactRef<"session">) => {
    const ref = Object.freeze({ ...validateExactRef(input, "session") }), captured = lifecycle.capture(ref);
    const current = () => { assertCurrent(); if (ref.revision !== 1 || !captured()) throw createPrologueError("SESSION_NOT_ACTIVE", "The Session lifecycle changed."); };
    return { ref, current };
  };
  const verify = async (ref: ExactRef<"session">, current: () => void, need?: { readonly active: true; readonly lastArchive?: number } | { readonly retire: true }) => {
    current();
    const local = lifecycle.ephemeral(ref.id);
    const lifetime = local === undefined ? await readSessionLifetime(store, ref, !(need && "retire" in need)) : { state: local, lastArchive: 0 };
    const state = lifetime?.state;
    current();
    if (state === undefined || state === "purged") throw createPrologueError("SESSION_NOT_ACTIVE", "The Session is not available for child effects.");
    if (need && "active" in need && (state === "archived" || (need.lastArchive !== undefined && need.lastArchive !== lifetime?.lastArchive))) throw createPrologueError("SESSION_NOT_ACTIVE",
        state === "archived" ? "The Session is archived; a new turn waits until it is restored." : "The observation belongs to an earlier active period.");
    return lifetime?.lastArchive ?? 0;
  };
  return {
    /**
     * Admit work for the session; the returned check fails once its lifecycle changes. An archived session is admitted for
     * child effects (a writeback, a wait's recovery); `{ active: true }` is for work that starts a new turn, which an
     * archived session does not take (`startAgentRun` refuses it too).
     */
    async authorize(input: ExactRef<"session">, need?: { readonly active: true; readonly lastArchive?: number }): Promise<() => void> {
      const { ref, current } = prepare(input); await verify(ref, current, need); return current;
    },
    async present(input: ExactRef<"session">): Promise<boolean> {
      const { ref, current } = prepare(input); current();
      const state = lifecycle.ephemeral(ref.id) ?? await readSessionState(store, ref); current();
      return state !== undefined && state !== "purged";
    },
    effect<T>(input: ExactRef<"session">, work: (current: () => void, lastArchive?: number) => Promise<T>, need?: { readonly active: true; readonly lastArchive?: number } | { readonly retire: true }): Promise<T> {
      const { ref, current } = prepare(input);
      return lifecycle.serialize(ref.id, async () => {
        // Only the teardown of an existing observation may finish while restore is queued.
        // Purge is serialized on this same lane and its durable state is still checked.
        const check = need && "retire" in need && ref.revision === 1 ? assertCurrent : current;
        const lastArchive = await verify(ref, check, need);
        const value = await work(check, lastArchive);
        check();
        return value;
      });
    },
  };
}
