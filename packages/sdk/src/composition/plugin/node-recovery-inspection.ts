import { inspectSessionWaits, type SessionWaitPage } from "../../orchestration/core/index.js";
import { createPrologueError, stableStringify, validateExactRef, validateAppIdentity, type AppIdentity, type ExactRef } from "../../kernel/core/index.js";
import { assertStorageSegment, OWNER_SEPARATOR, type HostStorage } from "../../host/core/index.js";
import { NodeStorageReader } from "../../host/plugin/node-storage-reader.js";
import { NodeExistingStorage } from "../../host/plugin/node-storage-existing.js";
import { recoveryCloseFailure } from "../../host/plugin/node-indexed-records.js";
import { nodeHostIdentity, readNodeClock } from "../../host/plugin/node.js";
import { createScopedStorageReader, createRegistryReader } from "../../runtime/core/index.js";
import { createSessionRecoveryInspection, snapshotPurgePreview, type PurgePreview, type SessionInspection, type SessionTerminationPage } from "../../session/core/index.js";
import { compileMemoryPolicy, createMemoryAccess, createMemoryRecoveryInspection, createMemoryPurgeCoverage,
  type MemoryAuthority, type MemoryCallerContext, type MemoryPolicyConfig, type MemoryScope,
  type MemoryRecoveryInput, type MemoryInspection, type MemoryPurgePreviewInput, type MemoryPurgePreviewPage,
  type MemoryPurgeCoverageInput, type MemoryPurgeCoveragePage, type MemorySessionPurgeSelection,
  type MemoryAdoptionCleanupInput, type MemoryAdoptionCleanupPage } from "../../memory/core/index.js";
import { recoveryPurgeAuthority } from "./node-recovery-purge-authority.js";

export interface NodeRecoveryInspectionInput {
  readonly storageRoot: string;
  readonly memoryStorageFormat?: "indexed-v1";
  readonly app: AppIdentity;
  /** Synchronous App barrier and current inspection authorization, including empty results. */
  readonly assertCurrent: () => void;
  /** The one App-owned Index kind. SDK-scoped kinds cannot be exposed through this reader. */
  readonly appStorageKind?: string;
  readonly memory: {
    readonly policy: MemoryPolicyConfig;
    readonly context: MemoryCallerContext;
    readonly authority: MemoryAuthority;
    readonly scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[];
    /** Original App selections, frozen at open; independent purge-inspection authority is still required. */
    readonly purgeSelections?: readonly MemorySessionPurgeSelection[];
  };
}
export interface SessionWaitInspectionInput {
  readonly ref: ExactRef<"session">;
  readonly preview: PurgePreview;
  readonly limit?: number;
  /** Global Registry scan continuation; callers collecting all original IDs start without a cursor. */
  readonly cursor?: string;
  readonly signal?: AbortSignal;
}
export type { SessionWaitPage } from "../../orchestration/core/index.js";
export interface NodeRecoveryInspection {
  readonly storage: Pick<HostStorage, "get" | "list" | "readSecure">;
  sessionTerminations(input: { readonly limit?: number; readonly cursor?: string; readonly signal?: AbortSignal }): Promise<SessionTerminationPage>;
  inspectSession(input: { readonly ref: ExactRef<"session">; readonly signal?: AbortSignal }): Promise<SessionInspection>;
  inspectSessionWaits(input: SessionWaitInspectionInput): Promise<SessionWaitPage>;
  inspectMemory(input: MemoryRecoveryInput): Promise<MemoryInspection>;
  previewMemoryPurge(input: MemoryPurgePreviewInput): Promise<MemoryPurgePreviewPage>;
  verifyPurgeCoverage(input: MemoryPurgeCoverageInput): Promise<MemoryPurgeCoveragePage>;
  previewAdoptionCleanup(input: MemoryAdoptionCleanupInput): Promise<MemoryAdoptionCleanupPage>;
  close(): Promise<void>;
}
export async function closeFailedRecoveryInitialization(reason: unknown, close: () => Promise<void>): Promise<never> {
  try { await close(); }
  catch { throw recoveryCloseFailure(close); }
  throw reason;
}
const denied = () => createPrologueError("MEMORY_SCOPE_DENIED", "That inspection is outside its fixed App-owned scope.");
function snapshot<T extends { readonly signal?: AbortSignal }>(input: T): T {
  const { signal, ...data } = input;
  return { ...structuredClone(data), ...(signal === undefined ? {} : { signal }) } as T;
}

/** Read-only composition: no Runtime, mutation owner, startup recovery or continuation. */
export async function openNodeRecoveryInspection(input: NodeRecoveryInspectionInput): Promise<NodeRecoveryInspection> {
  const memoryStorageFormat = input.memoryStorageFormat;
  if (memoryStorageFormat !== undefined && memoryStorageFormat !== "indexed-v1")
    throw createPrologueError("STORAGE_UNAVAILABLE", "That memory storage format is not supported.");
  if (typeof input.assertCurrent !== "function") throw denied();
  const appCurrent = input.assertCurrent, stop = new AbortController();
  const current = (signal = stop.signal) => {
    if (signal.aborted || stop.signal.aborted) throw createPrologueError("CANCELLED", "Recovery inspection was cancelled.");
    const result: unknown = appCurrent();
    if (result !== undefined) { void Promise.resolve(result).catch(() => undefined); throw denied(); }
  };
  current();
  const app = Object.freeze(validateAppIdentity(input.app));
  const root = input.storageRoot;
  const appKind = input.appStorageKind === undefined ? undefined : assertStorageSegment(input.appStorageKind, "kind");
  if (appKind?.includes(OWNER_SEPARATOR)) throw denied();
  const scopes = structuredClone(input.memory.scopes);
  if (!Array.isArray(scopes) || scopes.some(one => !one || !["user", "app", "project", "session", "character"].includes(one.scope)
    || typeof one.owner !== "string" || !one.owner.trim())) throw denied();
  const context = structuredClone(input.memory.context);
  if (context?.purpose !== "management") throw denied();
  const supplied = input.memory.authority;
  const own = (identity: { readonly scope: MemoryScope; readonly owner: string }) => {
    if (!identity || !scopes.some(one => one.scope === identity.scope && one.owner === identity.owner)) throw denied();
  };
  const entryAuthorize = supplied.authorize.bind(supplied);
  const authority: MemoryAuthority = {
    authorize: async requests => { for (const request of requests) own(request.target); return entryAuthorize(requests); },
    ...(supplied.assertCurrent === undefined ? {} : { assertCurrent: supplied.assertCurrent.bind(supplied) }),
    ...(supplied.authorizeManagement === undefined ? {} : { authorizeManagement: supplied.authorizeManagement.bind(supplied) }),
    ...(supplied.authorizeAdoption === undefined ? {} : { authorizeAdoption: supplied.authorizeAdoption.bind(supplied) }),
    ...recoveryPurgeAuthority(supplied, scopes, input.memory.purgeSelections, current),
  };
  const policy = compileMemoryPolicy(structuredClone(input.memory.policy), { appId: app.appId,
    extractorAvailable: false, promotionAvailable: false, undoAvailable: false,
    recallAlgorithms: ["keyword"], enforcedBudgets: ["budgetTokens", "maxItems", "maxChars", "maxScanned", "maxCandidates", "timeoutMs"] });
  let sessions: ReturnType<typeof createSessionRecoveryInspection>;
  const baseAccess = createMemoryAccess({ appId: app.appId, context, authority, policy, now: async () => readNodeClock().wallTimeMs,
    sessionState: ref => sessions.state(ref) });
  const access = { ...baseAccess,
    async authorizeManagement(request: Parameters<typeof baseAccess.authorizeManagement>[0]) {
      own(request); await baseAccess.authorizeAdoption({ scopes });
      return baseAccess.authorizeManagement(request);
    },
  };
  const authorize = async () => {
    await access.authorizeAdoption({ scopes });
    for (const one of scopes) await access.authorizeManagement({ ...one, filter: {} });
  };
  await authorize(); current();
  const existing = new NodeExistingStorage(root), node = new NodeStorageReader(root, existing, memoryStorageFormat === undefined ? undefined : { writable: false });
  const pending = new Set<Promise<unknown>>();
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (!closing) {
      stop.abort();
      closing = (async () => { await Promise.allSettled([...pending]); node.closeIndexed(); existing.close(); })()
        .catch(() => { closing = undefined; throw recoveryCloseFailure(close); });
    }
    return closing;
  };
  try {
  const memoryKinds = [`${app.appId}~memories`, `${app.appId}~memory-candidates`] as const;
  let memoryMounted = false;
  const mountFor = (kind: string) => {
    if (!memoryMounted && memoryKinds.some(value => value === kind)) {
      node.mountMemory(memoryKinds); memoryMounted = true;
    }
  };
  // Session facts belong to the original file owner even when Memory needs writable reconciliation.
  const reader = {
    get(request) { mountFor(request.kind); return node.get(request); },
    list(request) { mountFor(request.kind); return node.list(request); },
    readSecure(request) { mountFor(request.kind); return node.readSecure(request); },
  } satisfies Pick<HostStorage, "get" | "list" | "readSecure">;
  const store = createScopedStorageReader(reader, { app, ...nodeHostIdentity(app.appId) });
  sessions = createSessionRecoveryInspection(store);
  const sessionWaits = createWaitInspection(sessions, createRegistryReader({ store, kind: "waits" }), current);
  const registries = { memory: createRegistryReader({ store, kind: "memories" }), candidates: createRegistryReader({ store, kind: "memory-candidates" }) };
  const memory = createMemoryRecoveryInspection({ appId: app.appId, access, ...registries });
  const coverage = createMemoryPurgeCoverage(registries);
  const perform = <T>(signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>, finalAuthorization = true, verify?: (value: T) => Promise<void>): Promise<T> => {
    const combined = AbortSignal.any([stop.signal, ...(signal === undefined ? [] : [signal])]);
    const promise = (async () => {
      if (closing) throw createPrologueError("RUNTIME_NOT_READY", "This recovery inspection is closed.");
      current(combined); await authorize(); current(combined);
      const value = await work(combined);
      current(combined); if (finalAuthorization) await authorize(); current(combined);
      if (verify !== undefined) { await verify(value); current(combined); }
      return value;
    })();
    pending.add(promise);
    void promise.then(() => pending.delete(promise), () => pending.delete(promise));
    return promise;
  };
  const kind = (value: string) => { if (appKind === undefined || value !== appKind) throw denied(); };
  return Object.freeze({
    storage: Object.freeze({
      async get(request) { const fixed = structuredClone(request); kind(fixed.kind); return perform(undefined, () => reader.get(fixed)); },
      async list(request) { const fixed = structuredClone(request); kind(fixed.kind); return perform(undefined, () => reader.list(fixed)); },
      async readSecure(request) { const fixed = structuredClone(request); kind(fixed.kind); return perform(undefined, () => reader.readSecure(fixed)); },
    } satisfies Pick<HostStorage, "get" | "list" | "readSecure">),
    async sessionTerminations(request) { const fixed = snapshot(request); return (await perform(fixed.signal, signal => sessions.terminations({ ...fixed, signal }), true, result => result.verify())).value; },
    async inspectSession(request) { const fixed = snapshot(request); return (await perform(fixed.signal, signal => sessions.inspect({ ...fixed, signal }), true, result => result.verify())).value; },
    async inspectSessionWaits(request) { const fixed = snapshot(request); return (await perform(fixed.signal, signal => sessionWaits({ ...fixed, signal }), true, result => result.verify())).value; },
    async inspectMemory(request) { const fixed = snapshot(request); own(fixed.identity); return perform(fixed.signal, signal => memory.inspect({ ...fixed, signal }), false); },
    async previewMemoryPurge(request) { const fixed = snapshot(request); if (!("selection" in fixed)) own(fixed);
      return perform(fixed.signal, signal => memory.preview({ ...fixed, signal }), false); },
    async verifyPurgeCoverage(request) { const fixed = snapshot(request);
      return perform(fixed.signal, signal => coverage({ ...fixed, signal }, access), false); },
    async previewAdoptionCleanup(request) { const fixed = snapshot(request); own(fixed); return perform(fixed.signal, signal => memory.cleanup({ ...fixed, signal }), false); },
    close,
  } satisfies NodeRecoveryInspection);
  } catch (error) { return closeFailedRecoveryInitialization(error, close); }
}


/** Compose the original Session proof with the original wait identity page; neither owner learns the other's storage. */
function createWaitInspection(sessions: ReturnType<typeof createSessionRecoveryInspection>, waits: Parameters<typeof inspectSessionWaits>[0], current: (signal?: AbortSignal) => void) {
  return async (input: SessionWaitInspectionInput) => {
    const ref = validateExactRef(input.ref, "session"), preview = snapshotPurgePreview(input.preview);
    if (ref.revision !== 1 || preview.sessionRef.id !== ref.id) throw denied();
    const session = await sessions.inspect(input); current(input.signal);
    const actual = session.value.state === "present" ? session.value.preview : session.value.state === "purged" ? session.value.termination.preview : undefined;
    if (actual === undefined || stableStringify(actual) !== stableStringify(preview))
      throw createPrologueError("SESSION_PURGE_PREVIEW_STALE", "The wait inspection does not match its original Session preview.");
    const page = await inspectSessionWaits(waits, input, () => current(input.signal));
    return { value: page.value, async verify() { await page.verify(); current(input.signal); await session.verify(); current(input.signal); } };
  };
}
