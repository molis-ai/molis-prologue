import { createPrologueError } from "../../kernel/core/index.js";
import { isPlainRecord, type StorageObservedRecord, type StorageReadObservation, type StorageReadObservations } from "../../host/core/index.js";
import { registryIdentity, registryRecordId, scopeKey } from "./registry-record.js";
import type { RegistryObservedRow, RegistryReadObservation, RegistryReadObservations, RegistryScope } from "./registry-store.js";

type Identity = Extract<ReturnType<typeof registryIdentity>, { readonly cleared: false }>;
interface Observed { readonly identity: Identity; readonly host: StorageReadObservation; released: boolean }

/** Registry owns decoded row identity; the Host alone owns its captured ciphertext. */
export function createRegistryReadObservations<T>(host: StorageReadObservations, kind: string): RegistryReadObservations<T> {
  const issued = new WeakMap<RegistryReadObservation, Observed>();
  const check = (signal?: AbortSignal) => {
    if (signal?.aborted) throw createPrologueError("CANCELLED", "The registry observation was cancelled.");
  };
  const prior = (token: RegistryReadObservation | undefined, scope: RegistryScope, id: string, version: number) => {
    if (token === undefined) return undefined;
    const found = issued.get(token);
    if (found === undefined || found.identity.scope !== scopeKey(scope) || found.identity.id !== id || found.identity.version !== version)
      throw createPrologueError("STORAGE_KEY_INVALID", "That registry observation belongs to a different owner or identity.");
    return found;
  };
  const wrap = (identity: Identity, observation: StorageReadObservation): RegistryReadObservation => {
    const state: Observed = { identity, host: observation, released: false };
    const token = Object.freeze({ retainedBytes: observation.retainedBytes,
      release() { state.released = true; observation.release(); } });
    issued.set(token, state);
    return token;
  };
  const decode = async (value: StorageObservedRecord, scope: RegistryScope, previous: Observed | undefined, signal?: AbortSignal): Promise<RegistryObservedRow<T> | undefined> => {
    const { record, observation } = value;
    check(signal);
    if (record.tombstoned || !isPlainRecord(record.metadata) || record.metadata.scope !== scopeKey(scope)) {
      observation.release(); return undefined;
    }
    const identity = registryIdentity(record);
    if (record.kind !== kind || !identity.valid || identity.cleared)
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "That registry observation has an invalid stored identity.");
    const old = previous?.identity;
    if (value.unchanged && previous !== undefined && !previous.released && old?.at === identity.at
      && old.scope === identity.scope && old.id === identity.id && old.version === identity.version
      && old.shape === identity.shape && old.state === identity.state) {
      return { kind: "unchanged", scope, id: identity.id, at: identity.at, observation: wrap(identity, observation) };
    }
    const bytes = await observation.readSecure();
    try {
      check(signal);
      let body: T;
      try { body = JSON.parse(new TextDecoder().decode(bytes)) as T; }
      catch { throw createPrologueError("STORAGE_UNAVAILABLE", "That registry body is not readable JSON."); }
      return { kind: "current", scope, row: { id: identity.id, at: identity.at, version: identity.version,
        shape: identity.shape, state: identity.state, value: body }, observation: wrap(identity, observation) };
    } finally { bytes.fill(0); }
  };
  return Object.freeze<RegistryReadObservations<T>>({
    async read(scope, id, version, options = {}) {
      const fixed = Object.freeze({ ...scope }), { signal } = options;
      const previous = prior(options.previous, fixed, id, version);
      check(signal);
      const observed = await host.read({ kind, id: registryRecordId(fixed, id, version),
        ...(previous === undefined ? {} : { previous: previous.host }), ...(signal === undefined ? {} : { signal }) });
      try {
        check(signal);
        const result = observed === undefined ? undefined : await decode(observed, fixed, previous, signal);
        check(signal);
        return { result, cost: { metadataReads: 1, bodyReads: result?.kind === "current" ? 1 : 0 } };
      } catch (error) { observed?.observation.release(); throw error; }
    },
    async list(scopes, options = {}) {
      const wanted = new Map(scopes.map(scope => [scopeKey(scope), Object.freeze({ ...scope })]));
      const { signal } = options;
      const previous = new Map((options.previous ?? []).map(one => [registryRecordId(one.scope, one.id, one.version), prior(one.observation, one.scope, one.id, one.version)!]));
      const tokens = [...previous].map(([id, one]) => ({ id, observation: one.host }));
      const rows: RegistryObservedRow<T>[] = [];
      const cost = { directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded" as "bounded" | "full", metadataReads: 0, bodyReads: 0 };
      let cursor: string | undefined;
      check(signal);
      try {
        if (wanted.size === 0) return { rows, cost };
        for (;;) {
          const page = await host.list({ kind, limit: 1000, previous: tokens,
            ...(cursor === undefined ? {} : { cursor }), ...(signal === undefined ? {} : { signal }) });
          try {
            check(signal);
            if (page.records.length > 1000 || page.cursor !== undefined && page.cursor === cursor
              || !Number.isSafeInteger(page.cost.scanned) || page.cost.scanned < page.records.length || page.cost.scanned > 1000)
              throw createPrologueError("HOST_RESPONSE_INVALID", "The storage observations exceeded their bounded continuation.");
            cost.directoryEntries += page.cost.directoryEntries; cost.directoryEnumerations += page.cost.directoryEnumerations;
            cost.metadataReads += page.cost.metadataReads;
            if (page.cost.directoryTraversal === "full") cost.directoryTraversal = "full";
            for (const value of page.records) {
              const scope = isPlainRecord(value.record.metadata) ? wanted.get(value.record.metadata.scope as string) : undefined;
              if (scope === undefined) { value.observation.release(); continue; }
              const row = await decode(value, scope, previous.get(value.record.id), signal);
              check(signal);
              if (row !== undefined) { rows.push(row); if (row.kind === "current") cost.bodyReads += 1; }
            }
          } catch (error) { for (const value of page.records) value.observation.release(); throw error; }
          if (page.cursor === undefined) return { rows, cost };
          cursor = page.cursor;
        }
      } catch (error) { for (const row of rows) row.observation.release(); throw error; }
    },
  });
}
