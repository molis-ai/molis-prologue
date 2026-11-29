import { inspectSessionWaits, type SessionWaitPage } from "../../orchestration/core/index.js";
import { createPrologueError, stableStringify, validateExactRef, validateAppIdentity, type AppIdentity, type ExactRef } from "../../kernel/core/index.js";
import { assertStorageSegment, OWNER_SEPARATOR, type HostStorage } from "../../host/core/index.js";
import { NodeStorage } from "../../host/plugin/node-storage.js";
import { nodeHostIdentity, readNodeClock } from "../../host/plugin/node.js";
import { createScopedStorageReader, createRegistryReader } from "../../runtime/core/index.js";
import { createSessionRecoveryInspection, snapshotPurgePreview, type PurgePreview, type SessionInspection, type SessionTerminationPage } from "../../session/core/index.js";
import { assertSessionPurgeSelection, compileMemoryPolicy, createMemoryAccess, createMemoryRecoveryInspection, createMemoryPurgeCoverage,
  type MemoryAuthority, type MemoryCallerContext, type MemoryPolicyConfig, type MemoryScope,
  type MemoryRecoveryInput, type MemoryInspection, type MemoryPurgePreviewInput, type MemoryPurgePreviewPage,
  type MemoryPurgeCoverageInput, type MemoryPurgeCoveragePage, type MemorySessionPurgeSelection,
  type MemoryPurgeInspectionAuthorizationRequest } from "../../memory/core/index.js";

export interface NodeRecoveryInspectionInput {
  readonly storageRoot: string;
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
  close(): Promise<void>;
}
export async function closeFailedRecoveryInitialization(reason: unknown, close: () => Promise<void>): Promise<never> {
  await close();
  throw reason;
}

/**
 * Purge inspection stays inside the handle's fixed scopes and the App's original selections (only narrows, never widens).
 * One check per request, then the App's own authority answers; no second pass after it.
 */
export function narrowPurgeInspection(supplied: MemoryAuthority,
  scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[],
  input: readonly MemorySessionPurgeSelection[] | undefined, current: () => void):
  Pick<MemoryAuthority, "authorizePurgeInspection" | "assertPurgeInspectionCurrent"> {
  const refused = () => createPrologueError("MEMORY_SCOPE_DENIED", "That purge inspection is outside its fixed recovery permission.");
  const selections = structuredClone(input ?? []);
  if (!Array.isArray(selections)) throw refused();
  for (const selection of selections) assertSessionPurgeSelection(selection);
  const fixed = new Set(selections.map(selection => stableStringify(selection)));
  const own = (identity: { readonly scope: MemoryScope; readonly owner: string }) => {
    if (!scopes.some(scope => scope.scope === identity.scope && scope.owner === identity.owner)) throw refused();
  };
  const narrow = (request: MemoryPurgeInspectionAuthorizationRequest) => {
    current();
    if (request.purpose === "owner-coverage") for (const scope of request.knownScopes) own(scope);
    else {
      if (!fixed.has(stableStringify(request.selection))) throw refused();
      if (request.purpose === "session-purge") own(request.identity);
    }
  };
  const authorize = supplied.authorizePurgeInspection?.bind(supplied);
  const check = supplied.assertPurgeInspectionCurrent?.bind(supplied);
  return {
    ...(authorize === undefined ? {} : { async authorizePurgeInspection(request: MemoryPurgeInspectionAuthorizationRequest) {
      narrow(request); return authorize(request);
    } }),
    ...(check === undefined ? {} : { assertPurgeInspectionCurrent(request: MemoryPurgeInspectionAuthorizationRequest) {
      narrow(request); const result: unknown = check(request);
      if (result !== undefined) { void Promise.resolve(result).catch(() => undefined); throw refused(); }
    } }),
  };
}
const denied = () => createPrologueError("MEMORY_SCOPE_DENIED", "That inspection is outside its fixed App-owned scope.");
function snapshot<T extends { readonly signal?: AbortSignal }>(input: T): T {
  const { signal, ...data } = input;
  return { ...structuredClone(data), ...(signal === undefined ? {} : { signal }) } as T;
}

/** Read-only composition: no Runtime, mutation owner, startup recovery or continuation. */
export async function openNodeRecoveryInspection(input: NodeRecoveryInspectionInput): Promise<NodeRecoveryInspection> {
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
    ...narrowPurgeInspection(supplied, scopes, input.memory.purgeSelections, current),
  };
  const policy = compileMemoryPolicy(structuredClone(input.memory.policy), { appId: app.appId,
    extractorAvailable: false, promotionAvailable: false, undoAvailable: false,
    recallAlgorithms: ["keyword"], enforcedBudgets: ["budgetTokens", "maxItems", "maxChars", "maxScanned", "maxCandidates", "timeoutMs"] });
  let sessions: ReturnType<typeof createSessionRecoveryInspection>;
  const baseAccess = createMemoryAccess({ appId: app.appId, context, authority, policy, now: async () => readNodeClock().wallTimeMs,
    sessionState: ref => sessions.state(ref) });
  const access = { ...baseAccess,
    async authorizeManagement(request: Parameters<typeof baseAccess.authorizeManagement>[0]) {
      own(request);
      return baseAccess.authorizeManagement(request);
    },
  };
  // One authorization when the handle opens; each later call checks only the App's synchronous fence and cancellation.
  await access.authorizeAdoption({ scopes });
  for (const one of scopes) await access.authorizeManagement({ ...one, filter: {} });
  current();
  const node = new NodeStorage(root, { existingOnly: true });
  const pending = new Set<Promise<unknown>>();
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (!closing) {
      stop.abort();
      closing = (async () => { await Promise.allSettled([...pending]); node.close(); })();
    }
    return closing;
  };
  try {
  const reader: Pick<HostStorage, "get" | "list" | "readSecure" | "observations"> = node;
  const store = createScopedStorageReader(reader, { app, ...nodeHostIdentity(app.appId) });
  sessions = createSessionRecoveryInspection(store);
  const sessionWaits = createWaitInspection(sessions, createRegistryReader({ store, kind: "waits" }), current);
  const registries = { memory: createRegistryReader({ store, kind: "memories" }), candidates: createRegistryReader({ store, kind: "memory-candidates" }) };
  const memory = createMemoryRecoveryInspection({ appId: app.appId, access, ...registries });
  const coverage = createMemoryPurgeCoverage(registries);
  const perform = <T>(signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>, verify?: (value: T) => Promise<void>): Promise<T> => {
    const combined = AbortSignal.any([stop.signal, ...(signal === undefined ? [] : [signal])]);
    const promise = (async () => {
      if (closing) throw createPrologueError("RUNTIME_NOT_READY", "This recovery inspection is closed.");
      current(combined);
      const value = await work(combined);
      current(combined);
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
    async sessionTerminations(request) { const fixed = snapshot(request); return (await perform(fixed.signal, signal => sessions.terminations({ ...fixed, signal }), result => result.verify())).value; },
    async inspectSession(request) { const fixed = snapshot(request); return (await perform(fixed.signal, signal => sessions.inspect({ ...fixed, signal }), result => result.verify())).value; },
    async inspectSessionWaits(request) { const fixed = snapshot(request); return (await perform(fixed.signal, signal => sessionWaits({ ...fixed, signal }), result => result.verify())).value; },
    async inspectMemory(request) { const fixed = snapshot(request); own(fixed.identity); return perform(fixed.signal, signal => memory.inspect({ ...fixed, signal })); },
    async previewMemoryPurge(request) { const fixed = snapshot(request); if (!("selection" in fixed)) own(fixed);
      return perform(fixed.signal, signal => memory.preview({ ...fixed, signal })); },
    async verifyPurgeCoverage(request) { const fixed = snapshot(request);
      return perform(fixed.signal, signal => coverage({ ...fixed, signal }, access)); },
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
