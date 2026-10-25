import type { ExactRef } from "../../kernel/core/index.js";

/** Session-owned, Runtime-local invalidation; persisted state remains the only state authority. */
export function createSessionLifecycle() {
  const sessions = new Map<string, { generation: number; pending: number; tail: Promise<void>; ephemeral?: () => "active" | "archived" | "purged" }>();
  const control = (id: string) => {
    let held = sessions.get(id);
    if (held === undefined) { held = { generation: 0, pending: 0, tail: Promise.resolve() }; sessions.set(id, held); }
    return held;
  };
  return Object.freeze({
    /** One Session-owned write lane across handles; the App still owns exclusive use of its store. */
    serialize<T>(id: string, work: () => Promise<T>): Promise<T> {
      const held = control(id);
      const run = held.tail.then(work, work);
      held.tail = run.then(() => undefined, () => undefined);
      return run;
    },
    bindEphemeral(id: string, state: () => "active" | "archived" | "purged"): void { control(id).ephemeral = state; },
    ephemeral(id: string) { return sessions.get(id)?.ephemeral?.(); },
    capture(ref: ExactRef<"session">): () => boolean {
      const held = control(ref.id), generation = held.generation, available = held.pending === 0;
      return () => available && held.pending === 0 && held.generation === generation;
    },
    begin(id: string): () => void {
      const held = control(id);
      held.generation++; held.pending++;
      return () => { held.generation++; held.pending--; };
    },
  });
}

/** Archive and restore use the Session's existing checks and sole persistence chain. */
export function createSessionStateChanges(lifecycle: ReturnType<typeof createSessionLifecycle>, id: string,
  session: { readonly assertNotPurged: (action: string) => void; readonly persist: (state: "active" | "archived") => Promise<void> }) {
  const change = async (state: "active" | "archived", action: string): Promise<void> => {
    const finish = lifecycle.begin(id);
    try {
      session.assertNotPurged(action);
      await session.persist(state);
    } finally {
      finish();
    }
  };
  return {
    archive: () => change("archived", "archived"),
    restore: () => change("active", "restored"),
  };
}
