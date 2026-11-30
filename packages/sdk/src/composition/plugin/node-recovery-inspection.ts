import { inspectSessionWaits, type SessionWaitPage } from "../../orchestration/core/index.js";
import { createPrologueError, stableStringify, validateExactRef, validateAppIdentity, type AppIdentity, type ExactRef } from "../../kernel/core/index.js";
import { assertStorageSegment, OWNER_SEPARATOR, type HostStorage } from "../../host/core/index.js";
import { NodeStorage } from "../../host/plugin/node-storage.js";
import { nodeHostIdentity, readNodeClock } from "../../host/plugin/node.js";
import { createScopedStorageReader, createRegistryReader } from "../../runtime/core/index.js";
import { createSessionRecoveryInspection, snapshotPurgePreview, type PurgePreview, type SessionInspection, type SessionTerminationPage } from "../../session/core/index.js";
import { assertSessionPurgeSelection, compileMemoryPolicy, createMemoryAccess, createMemoryRecoveryInspection,
  type MemoryAuthority, type MemoryCallerContext, type MemoryPolicyConfig, type MemoryScope,
  type MemoryRecoveryInput, type MemoryInspection, type MemoryPurgePreviewInput, type MemoryPurgePreviewPage,
  type MemorySessionPurgeSelection, type MemoryOperation, type MemoryAccess } from "../../memory/core/index.js";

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
    /** Original App selections, frozen at open; the App authority still decides each Session deletion. */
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
  close(): Promise<void>;
}
export async function closeFailedRecoveryInitialization(reason: unknown, close: () => Promise<void>): Promise<never> {
  await close();
  throw reason;
}

/**
 * A recovery handle's App authority stays inside its fixed scopes, the App's original Session selections and (when given)
 * its fixed operations: it only narrows, never widens. Each question passes the handle's fence, then the App answers.
 */
export function narrowRecoveryAuthority(supplied: MemoryAuthority,
  scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[],
  input: readonly MemorySessionPurgeSelection[] | undefined, current: () => void,
  operations?: readonly MemoryOperation[]): MemoryAuthority {
  const refused = () => createPrologueError("MEMORY_SCOPE_DENIED", "That memory operation is outside its fixed recovery permission.");
  const selections = structuredClone(input ?? []);
  if (!Array.isArray(selections)) throw refused();
  for (const selection of selections) assertSessionPurgeSelection(selection);
  const fixed = new Set(selections.map(selection => stableStringify(selection)));
  const authorize = supplied.authorize.bind(supplied);
  return Object.freeze({
    async authorize(request) {
      current();
      if (operations !== undefined && !operations.includes(request.operation)) throw refused();
      if (request.purgeSelection !== undefined && !fixed.has(stableStringify(request.purgeSelection))) throw refused();
      if (request.scopes.some(identity => !scopes.some(scope => scope.scope === identity.scope && scope.owner === identity.owner))) throw refused();
      return authorize(request);
    },
  } satisfies MemoryAuthority);
}
/** A recovery handle's Session deletions cover only its fixed scopes: the one decision names them. */
export function fixedRecoveryAccess(access: MemoryAccess, scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[]): MemoryAccess {
  return { ...access, authorize: request => access.authorize(request.purgeSelection !== undefined && request.scopes.length === 0 ? { ...request, scopes } : request) };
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
  const own = (identity: { readonly scope: MemoryScope; readonly owner: string }) => {
    if (!identity || !scopes.some(one => one.scope === identity.scope && one.owner === identity.owner)) throw denied();
  };
  const authority = narrowRecoveryAuthority(input.memory.authority, scopes, input.memory.purgeSelections, current);
  const policy = compileMemoryPolicy(structuredClone(input.memory.policy), { appId: app.appId, recallAlgorithms: ["keyword"] });
  let sessions: ReturnType<typeof createSessionRecoveryInspection>;
  const access = fixedRecoveryAccess(createMemoryAccess({ appId: app.appId, context, authority, policy, now: async () => readNodeClock().wallTimeMs,
    sessionState: ref => sessions.state(ref) }), scopes);
  // One App decision when the handle opens: management reads over its fixed scopes (none to ask about without scopes).
  // Each inspection asks for its own operation.
  if (scopes.length > 0) await access.authorize({ operation: "manage-read", scopes });
  current();
  const node = new NodeStorage(root, { readOnly: true });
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
