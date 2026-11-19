import { createWaitRetention, type StoredWait } from "../../orchestration/core/index.js";
import { createPrologueError, stableStringify, validateAppIdentity, validateExactRef, type AppIdentity, type ExactRef } from "../../kernel/core/index.js";
import { assertStorageSegment, OWNER_SEPARATOR, type HostStorage } from "../../host/core/index.js";
import { NodeStorage } from "../../host/plugin/node-storage.js";
import { NodeExistingStorage } from "../../host/plugin/node-storage-existing.js";
import { nodeHostIdentity, readNodeClock } from "../../host/plugin/node.js";
import { ScopedStorage, registryRecordId, createRegistryReader, createRegistryStore } from "../../runtime/core/index.js";
import { createSessionLifecycle, createSessionRecoveryInspection, purgeSession, snapshotPurgePreview,
  type PurgePreview, type SessionPurgeReceipt } from "../../session/core/index.js";
import { memoryRegistryScope, compileMemoryPolicy, createMemoryAccess, createMemoryRecoveryInspection,
  type MemoryAccess, type MemoryAuthority, type MemoryAdoptionInput, type MemoryAdoptionPage,
  type MemoryAdoptionCleanupInput, type MemoryAdoptionCleanupPage,
  type MemoryAdoptionVerificationInput, type MemoryAdoptionVerification, type MemoryRecoveryInput,
  type MemoryPurgeCoverageInput, type MemoryPurgeCoveragePage, type MemorySessionPurgeSelection } from "../../memory/core/index.js";
import { assembleMemoryOwners } from "../../memory/core/index.js";
import { closeFailedRecoveryInitialization, type NodeRecoveryInspectionInput } from "./node-recovery-inspection.js";
import { recoveryCloseFailure } from "../../host/plugin/node-indexed-records.js";
import { recoveryPurgeAuthority } from "./node-recovery-purge-authority.js";

export interface NodeRecoveryMaintenanceInput {
  readonly storageRoot: string;
  readonly memoryStorageFormat?: "indexed-v1";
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
  adoptStorage(input: MemoryAdoptionInput): Promise<MemoryAdoptionPage>;
  verifyAdoption(input: MemoryAdoptionVerificationInput): Promise<MemoryAdoptionVerification>;
  verifyPurgeCoverage(input: MemoryPurgeCoverageInput): Promise<MemoryPurgeCoveragePage>;
  previewAdoptionCleanup(input: MemoryAdoptionCleanupInput): Promise<MemoryAdoptionCleanupPage>;
  purgeMemory(input: MemoryRecoveryInput & { readonly expectedVersion: number; readonly operationId: string;
    readonly selection?: MemorySessionPurgeSelection }): Promise<{ readonly storageFiles: readonly string[] }>;
  purgeSession(input: { readonly ref: ExactRef<"session">; readonly signal?: AbortSignal }): Promise<SessionPurgeReceipt>;
  close(): Promise<void>;
}
const denied = () => createPrologueError("MEMORY_SCOPE_DENIED", "That recovery maintenance operation is not authorized.");
function snapshot<T extends { readonly signal?: AbortSignal }>(input: T): T {
  const { signal, ...data } = input;
  return { ...structuredClone(data), ...(signal === undefined ? {} : { signal }) } as T;
}

/** Only selected maintenance owners; opening and closing never activate execution recovery. */
export async function openNodeRecoveryMaintenance(input: NodeRecoveryMaintenanceInput): Promise<NodeRecoveryMaintenance> {
  const memoryStorageFormat = input.memoryStorageFormat;
  if (memoryStorageFormat !== undefined && memoryStorageFormat !== "indexed-v1")
    throw createPrologueError("STORAGE_UNAVAILABLE", "That memory storage format is not supported.");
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
    ...recoveryPurgeAuthority(supplied, scopes, input.memory.purgeSelections, current) };
  const policy = compileMemoryPolicy(structuredClone(input.memory.policy), { appId: app.appId,
    extractorAvailable: false, promotionAvailable: false, undoAvailable: false, recallAlgorithms: ["keyword"],
    enforcedBudgets: ["budgetTokens", "maxItems", "maxChars", "maxScanned", "maxCandidates", "timeoutMs"] });
  const lifecycle = createSessionLifecycle(), now = async () => readNodeClock().wallTimeMs;
  let store: ScopedStorage;
  const accessFor = (signal?: AbortSignal) => {
    const guard = () => current(signal), session = store === undefined ? undefined : createSessionRecoveryInspection(store);
    const offline = async () => { guard();
      if (await authority.authorizeAdoption?.(structuredClone({ appId: app.appId, context, scopes })) !== true) throw denied(); guard(); };
    const scoped: MemoryAuthority = { ...authority,
      async authorize(requests) { guard(); for (const request of requests) { own(request.target); if (!["manage-read", "delete"].includes(request.action)) throw denied(); }
        await offline(); for (const request of requests) {
          if ((await authority.authorizeManagement?.(structuredClone({ appId: app.appId, context, scope: request.target.scope, owner: request.target.owner, filter: {} })))?.allowed !== true) throw denied(); guard();
        }
        const result = await authority.authorize(requests); guard(); return result; },
      assertCurrent(requests) { guard(); const result: unknown = authority.assertCurrent?.(requests);
        if (result !== undefined) { void Promise.resolve(result).catch(() => undefined); throw denied(); } guard(); },
      async authorizeManagement(request) { guard(); own(request); await offline(); const result = await authority.authorizeManagement?.(request); guard();
        return result ?? { allowed: false }; },
      async authorizeAdoption(request) { guard(); for (const one of request.scopes) own(one);
        const result = await authority.authorizeAdoption?.(request); guard(); return result === true; },
    };
    return createMemoryAccess({ appId: app.appId, context, authority: scoped, policy, now,
      captureSession: lifecycle.capture, ...(session === undefined ? {} : { sessionState: session.state }) });
  };
  const authorize = async (access: MemoryAccess) => {
    await access.authorizeAdoption({ scopes }); for (const one of scopes) await access.authorizeManagement({ ...one, filter: {} }); current();
  };
  await authorize(accessFor()); current();
  const existing = new NodeExistingStorage(root);
  let retainedNode: NodeStorage | undefined;
  const pending = new Set<Promise<unknown>>(); let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (!closing) { stop.abort(); closing = (async () => { await Promise.allSettled([...pending]); store?.close(); retainedNode?.closeIndexed(); existing.close(); })()
      .catch(() => { closing = undefined; throw recoveryCloseFailure(close); }); }
    return closing;
  };
  try {
  const node = retainedNode = new NodeStorage(root, { existingOnly: existing, ...(memoryStorageFormat === undefined ? {} : { memoryStorageFormat }) });
  store = new ScopedStorage(node, { app, ...nodeHostIdentity(app.appId) });
  const owners = assembleMemoryOwners({ appId: app.appId, store, inspectExisting: true,
    memory: { newId: () => { throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Maintenance cannot create memory identities."); }, now }, candidates: { now } });
  const perform = <T>(signal: AbortSignal | undefined, work: (access: MemoryAccess, signal: AbortSignal) => Promise<T>): Promise<T> => {
    const combined = AbortSignal.any([stop.signal, ...(outerSignal ? [outerSignal] : []), ...(signal ? [signal] : [])]);
    const operation = (async () => {
      if (closing) throw createPrologueError("RUNTIME_NOT_READY", "This recovery maintenance handle is closed.");
      current(combined); const access = accessFor(combined); await authorize(access); current(combined);
      const result = await work(access, combined); current(combined); return result;
    })();
    pending.add(operation); void operation.then(() => pending.delete(operation), () => pending.delete(operation)); return operation;
  };
  const memoryInspector = (access: MemoryAccess) => createMemoryRecoveryInspection({ appId: app.appId, access,
    memory: createRegistryReader({ store, kind: "memories" }), candidates: createRegistryReader({ store, kind: "memory-candidates" }) });
  const kind = (value: string) => { if (appKind === undefined || value !== appKind) throw denied(); };
  return Object.freeze({
    storage: Object.freeze({
      async get(request) { const fixed = structuredClone(request); kind(fixed.kind);
        return perform(undefined, async (access, signal) => {
          const result = await node.get(fixed); await authorize(access); current(signal); return result;
        }); },
      async list(request) { const fixed = structuredClone(request); kind(fixed.kind);
        return perform(undefined, async (access, signal) => {
          const result = await node.list(fixed); await authorize(access); current(signal); return result;
        }); },
      async readSecure(request) { const fixed = structuredClone(request); kind(fixed.kind); let body: Uint8Array | undefined;
        try { return await perform(undefined, async (access, signal) => {
          body = await node.readSecure(fixed); await authorize(access); current(signal); return body;
        }); } catch (error) { body?.fill(0); throw error; } },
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
    async adoptStorage(request) {
      const { classify, ...data } = request, fixed = snapshot(data); own(fixed);
      return perform(fixed.signal, (access, signal) => (fixed.kind === "memory" ? owners.memoryOwner : owners.candidateOwner).adoptStorage({ ...fixed, classify, signal }, access));
    },
    async verifyAdoption(request) { const fixed = snapshot(request); for (const one of fixed.scopes) own(one);
      return perform(fixed.signal, (access, signal) => owners.verifyAdoption({ ...fixed, signal }, access)); },
    async verifyPurgeCoverage(request) { const fixed = snapshot(request);
      return perform(fixed.signal, (access, signal) => owners.verifyPurgeCoverage({ ...fixed, signal }, access)); },
    async previewAdoptionCleanup(request) { const fixed = snapshot(request); own(fixed);
      return perform(fixed.signal, (access, signal) => (fixed.kind === "memory" ? owners.memoryOwner : owners.candidateOwner).previewAdoptionCleanup({ ...fixed, signal }, access)); },
    async purgeMemory(request) { const fixed = snapshot(request); own(fixed.identity);
      return perform(fixed.signal, async (access, signal) => {
        const inspector = memoryInspector(access), exact = { ref: fixed.ref, identity: fixed.identity, signal };
        // A selected purge's original owner checks its independent grant before reading any target.
        if (fixed.selection === undefined && (await inspector.inspect(exact)).state === "absent")
          throw createPrologueError("STORAGE_NOT_FOUND", "Absence does not prove that this maintenance decision completed.");
        const options = { expectedVersion: fixed.expectedVersion, operationId: fixed.operationId, identity: fixed.identity, signal,
          ...(fixed.selection === undefined ? {} : { selection: fixed.selection }) };
        if (fixed.ref.kind === "memory") await owners.memoryOwner.bind(access).purge(fixed.ref, options);
        else await owners.candidateOwner.bind(access).purge(fixed.ref, options);
        if ((await inspector.inspect(exact)).state !== "cleared") throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The maintenance deletion has no canonical completion.");
        if (fixed.selection !== undefined) authority.assertPurgeInspectionCurrent?.(structuredClone({ appId: app.appId, context, purpose: "session-purge",
          selection: fixed.selection, ref: fixed.ref, identity: fixed.identity, expectedVersion: fixed.expectedVersion, operationId: fixed.operationId }));
        const scope = memoryRegistryScope(fixed.identity.scope, fixed.identity.owner);
        const kind = `${app.appId}~${fixed.ref.kind === "memory" ? "memories" : "memory-candidates"}`;
        return Object.freeze({ storageFiles: Object.freeze([...node.storageFiles(kind, registryRecordId(scope, fixed.ref.id, 1))]) });
      }); },
    async purgeSession(request) { const fixed = snapshot(request), ref = validateExactRef(fixed.ref, "session"), decision = decisions.get(ref.id);
      if (ref.revision !== 1 || decision === undefined) throw denied();
      return perform(fixed.signal, (_access, signal) => purgeSession({ store, lifecycle, assertMutable: () => current(signal),
        purgeSessionWaits: createWaitRetention(createRegistryStore<StoredWait>({ store, kind: "waits" })).purgeSession }, decision)); },
    close,
  } satisfies NodeRecoveryMaintenance);
  } catch (error) { return closeFailedRecoveryInitialization(error, close); }
}
