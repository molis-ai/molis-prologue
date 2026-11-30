import { createWaitRetention, type StoredWait } from "../../orchestration/core/index.js";
import { createPrologueError, stableStringify, validateAppIdentity, validateExactRef, type AppIdentity, type ExactRef } from "../../kernel/core/index.js";
import { assertStorageSegment, OWNER_SEPARATOR, type HostStorage } from "../../host/core/index.js";
import { NodeStorage } from "../../host/plugin/node-storage.js";
import { nodeHostIdentity, readNodeClock } from "../../host/plugin/node.js";
import { ScopedStorage, createRegistryReader, createRegistryStore } from "../../runtime/core/index.js";
import { createSessionLifecycle, createSessionRecoveryInspection, purgeSession, snapshotPurgePreview,
  type PurgePreview, type SessionPurgeReceipt } from "../../session/core/index.js";
import { compileMemoryPolicy, createMemoryAccess, createMemoryRecoveryInspection,
  type MemoryAccess, type MemoryAuthority, type MemoryRecoveryInput,
  type MemorySessionPurgeSelection } from "../../memory/core/index.js";
import { assembleMemoryOwners } from "../../memory/core/index.js";
import { closeFailedRecoveryInitialization, narrowPurgeInspection, type NodeRecoveryInspectionInput } from "./node-recovery-inspection.js";

export interface NodeRecoveryMaintenanceInput {
  readonly storageRoot: string;
  readonly app: AppIdentity;
  readonly memory: NodeRecoveryInspectionInput["memory"];
  /** App-authorized original decisions, frozen at open; Memory scopes never grant Session deletion. */
  readonly sessionPurges: readonly PurgePreview[];
  /** Synchronous App barrier and current maintenance authorization, including Session decisions. */
  readonly assertCurrent: () => void;
  /** The one App-owned Index kind; SDK-scoped kinds are never exposed. */
  readonly appStorageKind?: string;
  readonly signal?: AbortSignal;
}
export interface NodeRecoveryMaintenance {
  readonly storage: Pick<HostStorage, "get" | "list" | "readSecure" | "commit">;
  /** Idempotent: a deletion that already completed (cleared tombstone kept) answers `already-absent`; nothing at the identity is `STORAGE_NOT_FOUND`. */
  purgeMemory(input: MemoryRecoveryInput & { readonly expectedVersion: number; readonly operationId: string;
    readonly selection?: MemorySessionPurgeSelection }): Promise<{ readonly status: "purged" | "already-absent" }>;
  purgeSession(input: { readonly ref: ExactRef<"session">; readonly signal?: AbortSignal }): Promise<SessionPurgeReceipt>;
  close(): Promise<void>;
}
const denied = () => createPrologueError("MEMORY_SCOPE_DENIED", "That recovery maintenance operation is not authorized.");
const STORE_WRITES = new Set<PropertyKey>(["commit", "commitBatch", "commitGuarded", "remove", "purge", "discard"]);
function snapshot<T extends { readonly signal?: AbortSignal }>(input: T): T {
  const { signal, ...data } = input;
  return { ...structuredClone(data), ...(signal === undefined ? {} : { signal }) } as T;
}

/** Only selected maintenance owners; opening and closing never activate execution recovery. */
export async function openNodeRecoveryMaintenance(input: NodeRecoveryMaintenanceInput): Promise<NodeRecoveryMaintenance> {
  const app = Object.freeze(validateAppIdentity(input.app)), root = input.storageRoot;
  const appKind = input.appStorageKind === undefined ? undefined : assertStorageSegment(input.appStorageKind, "kind");
  if (appKind?.includes(OWNER_SEPARATOR)) throw denied();
  const scopes = structuredClone(input.memory.scopes), context = structuredClone(input.memory.context);
  if (!Array.isArray(scopes) || scopes.some(one => !one || !["user", "app", "project", "session", "character"].includes(one.scope)
    || typeof one.owner !== "string" || !one.owner.trim()) || context?.purpose !== "management" || typeof input.assertCurrent !== "function") throw denied();
  const appCurrent = input.assertCurrent, outerSignal = input.signal, stop = new AbortController();
  const current = (signal = stop.signal) => {
    if (signal.aborted || outerSignal?.aborted || stop.signal.aborted) throw createPrologueError("CANCELLED", "Recovery maintenance was cancelled.");
    const result: unknown = appCurrent();
    if (result !== undefined) { void Promise.resolve(result).catch(() => undefined); throw denied(); }
  };
  current();
  const decisions = new Map<string, PurgePreview>();
  for (const item of input.sessionPurges) {
    const decision = snapshotPurgePreview(item), held = decisions.get(decision.sessionRef.id);
    if (!decision.destroysKey || decision.atVersion < 1 || held !== undefined && stableStringify(held) !== stableStringify(decision)) throw denied();
    decisions.set(decision.sessionRef.id, decision);
  }
  const own = (identity: { readonly scope: string; readonly owner: string }) => {
    if (!identity || !scopes.some(one => one.scope === identity.scope && one.owner === identity.owner)) throw denied();
  };
  const supplied = input.memory.authority;
  const authority: MemoryAuthority = { authorize: supplied.authorize.bind(supplied),
    ...(supplied.assertCurrent === undefined ? {} : { assertCurrent: supplied.assertCurrent.bind(supplied) }),
    ...(supplied.authorizeManagement === undefined ? {} : { authorizeManagement: supplied.authorizeManagement.bind(supplied) }),
    ...(supplied.authorizeAdoption === undefined ? {} : { authorizeAdoption: supplied.authorizeAdoption.bind(supplied) }),
    ...narrowPurgeInspection(supplied, scopes, input.memory.purgeSelections, current) };
  const policy = compileMemoryPolicy(structuredClone(input.memory.policy), { appId: app.appId, recallAlgorithms: ["keyword"] });
  const lifecycle = createSessionLifecycle(), now = async () => readNodeClock().wallTimeMs;
  let store: ScopedStorage;
  /** Memory owners still ask for each delete; the handle only keeps them inside its fixed scopes and actions. */
  const accessFor = (signal?: AbortSignal) => {
    const guard = () => current(signal), session = store === undefined ? undefined : createSessionRecoveryInspection(store);
    const scoped: MemoryAuthority = { ...authority,
      async authorize(requests) { guard(); for (const request of requests) { own(request.target); if (!["manage-read", "delete"].includes(request.operation)) throw denied(); }
        return authority.authorize(requests); },
      assertCurrent(requests) { guard(); const result: unknown = authority.assertCurrent?.(requests);
        if (result !== undefined) { void Promise.resolve(result).catch(() => undefined); throw denied(); } },
      async authorizeManagement(request) { guard(); own(request); return (await authority.authorizeManagement?.(request)) ?? { allowed: false }; },
      async authorizeAdoption(request) { guard(); for (const one of request.scopes) own(one); return (await authority.authorizeAdoption?.(request)) === true; },
    };
    return createMemoryAccess({ appId: app.appId, context, authority: scoped, policy, now,
      captureSession: lifecycle.capture, ...(session === undefined ? {} : { sessionState: session.state }) });
  };
  // One authorization when the handle opens; each later call checks only the App's synchronous fence and cancellation.
  const opening = accessFor();
  await opening.authorizeAdoption({ scopes });
  for (const one of scopes) await opening.authorizeManagement({ ...one, filter: {} });
  current();
  const node = new NodeStorage(root, { existingOnly: true });
  const pending = new Set<Promise<unknown>>(); let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (!closing) { stop.abort(); closing = (async () => { await Promise.allSettled([...pending]); store?.close(); node.close(); })(); }
    return closing;
  };
  try {
  // Counts the writes that reach the store: a purge that wrote nothing found its deletion already complete.
  let writes = 0;
  const counted = new Proxy(node, { get(target, prop) {
    const value: unknown = Reflect.get(target, prop, target);
    if (typeof value !== "function") return value;
    return STORE_WRITES.has(prop) ? (...args: unknown[]) => { writes += 1; return Reflect.apply(value, target, args); } : value.bind(target);
  } });
  store = new ScopedStorage(counted, { app, ...nodeHostIdentity(app.appId) });
  const owners = assembleMemoryOwners({ appId: app.appId, store, inspectExisting: true,
    memory: { newId: () => { throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Maintenance cannot create memory identities."); }, now }, candidates: { now } });
  const perform = <T>(signal: AbortSignal | undefined, work: (access: MemoryAccess, signal: AbortSignal) => Promise<T>): Promise<T> => {
    const combined = AbortSignal.any([stop.signal, ...(outerSignal ? [outerSignal] : []), ...(signal ? [signal] : [])]);
    const operation = (async () => {
      if (closing) throw createPrologueError("RUNTIME_NOT_READY", "This recovery maintenance handle is closed.");
      current(combined);
      const result = await work(accessFor(combined), combined); current(combined); return result;
    })();
    pending.add(operation); void operation.then(() => pending.delete(operation), () => pending.delete(operation)); return operation;
  };
  const memoryInspector = (access: MemoryAccess) => createMemoryRecoveryInspection({ appId: app.appId, access,
    memory: createRegistryReader({ store, kind: "memories" }), candidates: createRegistryReader({ store, kind: "memory-candidates" }) });
  const kind = (value: string) => { if (appKind === undefined || value !== appKind) throw denied(); };
  return Object.freeze({
    storage: Object.freeze({
      async get(request) { const fixed = structuredClone(request); kind(fixed.kind); return perform(undefined, () => node.get(fixed)); },
      async list(request) { const fixed = structuredClone(request); kind(fixed.kind); return perform(undefined, () => node.list(fixed)); },
      async readSecure(request) { const fixed = structuredClone(request); kind(fixed.kind); let body: Uint8Array | undefined;
        try { return await perform(undefined, async () => (body = await node.readSecure(fixed))); }
        catch (error) { body?.fill(0); throw error; } },
      async commit(request) {
        const { secureBody, metadata, ...data } = request;
        let persisted: { metadata: Readonly<Record<string, unknown>> };
        try { persisted = JSON.parse(JSON.stringify({ metadata: { ...metadata } })); }
        catch { throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The App storage metadata cannot be serialized."); }
        const fixed = { ...structuredClone(data), metadata: persisted.metadata,
          ...(secureBody === undefined ? {} : { secureBody: new Uint8Array(secureBody) }) };
        try { kind(fixed.kind); return await perform(undefined, (_access, signal) => {
          current(signal); return node.commit(fixed);
        }); } finally { fixed.secureBody?.fill(0); }
      },
    } satisfies Pick<HostStorage, "get" | "list" | "readSecure" | "commit">),
    async purgeMemory(request) { const fixed = snapshot(request); own(fixed.identity);
      return perform(fixed.signal, async (access, signal) => {
        const inspector = memoryInspector(access), exact = { ref: fixed.ref, identity: fixed.identity, signal };
        // A selected purge's original owner checks its independent grant before reading any target.
        // Nothing at the named identity is an error (a wrong scope/owner must not pass as done); a retained cleared
        // tombstone means this deletion already completed.
        if (fixed.selection === undefined) {
          const state = (await inspector.inspect(exact)).state;
          if (state === "absent") throw createPrologueError("STORAGE_NOT_FOUND", "No original exists at that identity.");
          if (state === "cleared") return Object.freeze({ status: "already-absent" as const });
        }
        const before = writes;
        const options = { expectedVersion: fixed.expectedVersion, operationId: fixed.operationId, identity: fixed.identity, signal,
          ...(fixed.selection === undefined ? {} : { selection: fixed.selection }) };
        if (fixed.ref.kind === "memory") await owners.memoryOwner.bind(access).purge(fixed.ref, options);
        else await owners.candidateOwner.bind(access).purge(fixed.ref, options);
        if ((await inspector.inspect(exact)).state !== "cleared") throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The maintenance deletion has no canonical completion.");
        if (fixed.selection !== undefined) authority.assertPurgeInspectionCurrent?.(structuredClone({ appId: app.appId, context, purpose: "session-purge",
          selection: fixed.selection, ref: fixed.ref, identity: fixed.identity, expectedVersion: fixed.expectedVersion, operationId: fixed.operationId }));
        // The owner's own answer: a selected deletion that had already completed wrote nothing.
        return Object.freeze({ status: writes === before ? "already-absent" as const : "purged" as const });
      }); },
    async purgeSession(request) { const fixed = snapshot(request), ref = validateExactRef(fixed.ref, "session"), decision = decisions.get(ref.id);
      if (ref.revision !== 1 || decision === undefined) throw denied();
      return perform(fixed.signal, (_access, signal) => purgeSession({ store, lifecycle, assertMutable: () => current(signal),
        purgeSessionWaits: createWaitRetention(createRegistryStore<StoredWait>({ store, kind: "waits" })).purgeSession }, decision)); },
    close,
  } satisfies NodeRecoveryMaintenance);
  } catch (error) { return closeFailedRecoveryInitialization(error, close); }
}
