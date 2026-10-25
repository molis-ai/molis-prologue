import { createPrologueError } from "../../kernel/core/index.js";
import type { StorageListCost, StorageObservedRecord, StorageReadObservation, StorageReadObservations, StorageRecord } from "../core/storage-contract.js";

interface Captured {
  readonly kind: string;
  readonly id: string;
  readonly record: StorageRecord;
  bytes: Buffer | undefined;
  authenticated: boolean;
}

/** One Host's byte observations. No disk epoch, global registry, or plaintext cache. */
export function createNodeReadObservations(input: {
  read(kind: string, id: string): Buffer | undefined;
  project(kind: string, id: string, bytes: Buffer): StorageRecord;
  decrypt(bytes: Buffer): Uint8Array;
  page<T>(query: { kind: string; limit?: number; cursor?: string }, read: (kind: string, id: string) => T | undefined): {
    readonly records: readonly T[]; readonly cursor?: string; readonly cost: StorageListCost;
  };
}): StorageReadObservations {
  const observations = new WeakMap<StorageReadObservation, Captured>();
  const check = (signal?: AbortSignal) => {
    if (signal?.aborted) throw createPrologueError("CANCELLED", "The storage observation was cancelled.");
  };
  const previous = (proof: StorageReadObservation | undefined, kind: string, id: string) => {
    if (proof === undefined) return undefined;
    const held = observations.get(proof);
    if (held === undefined || held.kind !== kind || held.id !== id)
      throw createPrologueError("STORAGE_KEY_INVALID", "The storage observation belongs to a different Host or address.");
    // Capture references before dispatch: releasing the token cannot erase an in-flight read.
    return held.bytes === undefined ? undefined : { bytes: held.bytes, record: held.record, authenticated: held.authenticated };
  };
  const observe = (kind: string, id: string, prior: ReturnType<typeof previous>): StorageObservedRecord | undefined => {
    const bytes = input.read(kind, id);
    if (bytes === undefined) return undefined;
    const unchanged = prior?.authenticated === true && bytes.equals(prior.bytes);
    const record = unchanged ? prior.record : freezeRecord(input.project(kind, id, bytes));
    const held: Captured = { kind, id, bytes, record, authenticated: unchanged };
    const observation: StorageReadObservation = Object.freeze({
      retainedBytes: bytes.byteLength,
      async readSecure() {
        const captured = held.bytes;
        if (captured === undefined) throw createPrologueError("STORAGE_KEY_INVALID", "The storage observation has been released.");
        const body = input.decrypt(captured);
        held.authenticated = true;
        return body;
      },
      release() { held.bytes = undefined; },
    });
    observations.set(observation, held);
    return Object.freeze({ record, observation, unchanged });
  };
  return Object.freeze<StorageReadObservations>({
    async read(query) {
      const { kind, id, signal } = query;
      const prior = previous(query.previous, kind, id);
      check(signal);
      const result = observe(kind, id, prior);
      if (signal?.aborted) { result?.observation.release(); check(signal); }
      return result;
    },
    async list(query) {
      const { kind, limit, cursor, signal, previous: supplied } = query;
      const priors = new Map((supplied ?? []).map(one => {
        const { id, observation } = one;
        return [id, previous(observation, kind, id)];
      }));
      const created: StorageObservedRecord[] = [];
      check(signal);
      try {
        const page = input.page({ kind, ...(limit === undefined ? {} : { limit }), ...(cursor === undefined ? {} : { cursor }) }, (currentKind, id) => {
          check(signal);
          const result = observe(currentKind, id, priors.get(id));
          if (result !== undefined) created.push(result);
          return result;
        });
        check(signal);
        return page;
      } catch (error) {
        for (const result of created) result.observation.release();
        throw error;
      }
    },
  });
}

/** Metadata is independent of the captured encrypted envelope and caller mutation. */
function freezeRecord(record: StorageRecord): StorageRecord {
  const frozen = structuredClone(record);
  const freeze = (value: unknown): void => {
    if (value === null || typeof value !== "object") return;
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  };
  freeze(frozen);
  return frozen;
}
