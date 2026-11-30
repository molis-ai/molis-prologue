import { DEFAULT_MEMORY_FORMATION_LIMITS, type MemoryFormationLimits } from "./formation.js";
import { DEFAULT_MEMORY_CONTENT_LIMITS, memoryDataFields, snapshotMemoryContent, type MemoryContentLimits } from "./content.js";
import { createPrologueError, isPrologueError, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { MEMORY_META_LIMITS, freezeMemoryValue, type MemoryApproval, type MemoryBusinessKey, type MemoryMeta, type MemoryObjectRef, type MemoryScope } from "./memory-record.js";
import type { CompiledMemoryPolicy, MemoryClassification, MemoryOperation, MemoryPolicyAction, MemoryReadMode, MemoryReadPlan, ResolvedMemoryPolicy, ResolvedMemoryReadPolicy } from "./policy.js";
import { DEFAULT_MEMORY_POLICY_LIMITS, policyActionOf } from "./policy.js";
import type { MemoryRecallFilter } from "./memory-recall.js";
import type { MemorySessionPurgeSelection } from "./purge-selection.js";
import { freezeReadRestrictions, readRestrictionsAllow, type MemoryReadRestriction } from "./read-restrictions.js";

/** Runtime binds these facts; query and model arguments cannot replace them. */
export interface MemoryCallerContext {
  readonly consumer: string;
  readonly currentScene: string;
  readonly purpose: "management" | "task";
  readonly sessionRef?: ExactRef<"session">;
  /** App-owned applicability facts; a recall query cannot set or replace them. */
  readonly facts?: Readonly<{ plugins?: readonly string[]; objectKinds?: readonly string[]; objects?: readonly MemoryObjectRef[]; goals?: readonly string[] }>;
}

/** One bounded, plain-data applicability contract shared by bound views and Agent starts. */
export function freezeMemoryFacts(value: MemoryCallerContext["facts"]): MemoryCallerContext["facts"] {
  if (value === undefined) return undefined;
  const fields = memoryDataFields(value, 4);
  const keys = ["plugins", "objectKinds", "objects", "goals"] as const;
  for (const key of Object.keys(fields)) {
    if (!(keys as readonly string[]).includes(key)) throw createPrologueError("MEMORY_NOT_ACCEPTED", "Unknown memory applicability fact.");
  }
  const fixed = snapshotMemoryContent(fields,
    { ...DEFAULT_MEMORY_CONTENT_LIMITS, maxContentChars: MEMORY_META_LIMITS.maxJsonChars }, { scanSecrets: false });
  for (const key of ["plugins", "objectKinds", "goals"] as const) {
    const values = fixed[key];
    if (values === undefined) continue;
    if (!Array.isArray(values) || values.length > MEMORY_META_LIMITS.maxListItems
      || values.some((item) => typeof item !== "string" || !item.trim() || item.length > MEMORY_META_LIMITS.maxShortText)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory applicability facts must be bounded lists of nonempty identifiers.");
    }
    Object.freeze(values);
  }
  if (fixed.objects !== undefined) {
    if (!Array.isArray(fixed.objects) || fixed.objects.length > MEMORY_META_LIMITS.maxListItems) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory applicability facts must be bounded lists of nonempty identifiers.");
    }
    for (const item of fixed.objects) {
      const obj = memoryDataFields(item, 3);
      if (Object.keys(obj).some((key) => !["plugin", "kind", "id"].includes(key))
        || [obj.plugin, obj.kind, obj.id].some((part) => typeof part !== "string" || !part.trim() || part.length > MEMORY_META_LIMITS.maxShortText)) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory applicability objects must carry nonempty plugin, kind, and id.");
      }
      Object.freeze(item);
    }
    Object.freeze(fixed.objects);
  }
  return Object.freeze(fixed);
}

/** Snapshot the public binding without invoking getters or serialization controls. */
function freezeCallerContext(value: MemoryCallerContext | undefined): MemoryCallerContext | undefined {
  if (value === undefined) return undefined;
  const { facts: inputFacts, ...fields } = memoryDataFields(value, 5), facts = freezeMemoryFacts(inputFacts);
  const fixed = snapshotMemoryContent(fields, DEFAULT_MEMORY_CONTENT_LIMITS, { scanSecrets: false });
  return Object.freeze({ ...fixed,
    ...(facts === undefined ? {} : { facts }),
    ...(fixed.sessionRef === undefined ? {} : { sessionRef: Object.freeze(fixed.sessionRef) }),
  });
}

/** Canonical identity and policy facts only. Never carries memory text or evidence. */
export interface MemoryAccessTarget {
  readonly ref: ExactRef<"memory"> | ExactRef<"memory-candidate">;
  readonly version: number;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly namespace?: string;
  readonly key?: MemoryBusinessKey;
  readonly kind?: string;
  readonly classification?: MemoryClassification;
  readonly sessionRef?: ExactRef<"session">;
  readonly source?: string;
  readonly basis?: MemoryMeta["basis"];
  readonly approvedBy?: MemoryApproval;
  readonly createdAtMs: number;
  readonly expiresAtMs?: number;
  readonly appliesWhen?: Omit<NonNullable<MemoryMeta["appliesWhen"]>, "task">;
  readonly paused?: boolean;
  readonly disabled?: boolean;
  readonly tombstoned?: boolean;
  /** False only for old tombstones which erased their authorization identity. */
  readonly identityKnown: boolean;
}

/** One SDK-side check: the operation, its canonical identity and, for edits, the identity it replaces. */
export interface MemoryAccessRequest {
  readonly action: MemoryOperation;
  readonly target: MemoryAccessTarget;
  readonly before?: MemoryAccessTarget;
  readonly readMode?: MemoryReadMode;
  readonly writeMode?: "append" | "reject" | "replace";
  /** Original Session deletion decision; valid only on delete requests. */
  readonly purgeSelection?: MemorySessionPurgeSelection;
  /**
   * A read that a write, delete or scope removal does on its own behalf (its pre-read, replay lookup or deletion
   * preview). The App's read restrictions never narrow it, so such an operation still sees every entry it acts on.
   */
  readonly onBehalfOfWrite?: boolean;
}

/** Who started the operation. A model-originated request never approves (floor #5), whatever the App answers. */
export type MemoryRequestOrigin = "model" | "app" | "policy";
export interface MemoryAuthorizationScope { readonly scope: MemoryScope; readonly owner: string }

/**
 * The one App question for one memory operation. Closed shape: identities only, never memory text, evidence or
 * classification (the SDK policy matrix owns those). The SDK asks it once per operation, never per entry.
 */
export interface MemoryAuthorizationRequest {
  readonly appId: string;
  /** The matrix action this operation needs. */
  readonly action: MemoryPolicyAction;
  /**
   * The exact operation, so an App can refuse e.g. deletes while allowing edits: `save` (create or edit), `propose`,
   * `accept`, `promote`, `read`, `manage-read` or `delete`.
   */
  readonly operation: MemoryOperation;
  /** `model` for a Run's task calls, `policy` for a registered promotion policy, `app` for everything else. */
  readonly origin: MemoryRequestOrigin;
  readonly context: MemoryCallerContext;
  /** Every scope and owner the operation touches. Empty only for a Session deletion that has not found its originals yet. */
  readonly scopes: readonly MemoryAuthorizationScope[];
  /** The exact entries or candidates when the operation names them; absent for scope-wide reads (list, recall, page). */
  readonly refs?: readonly (ExactRef<"memory"> | ExactRef<"memory-candidate">)[];
  /** A Session deletion: the operation covers the originals bound to this Session, in any scope. */
  readonly purgeSelection?: MemorySessionPurgeSelection;
}
export interface MemoryAuthorizationDecision {
  readonly allowed: boolean;
  /**
   * Optional: aborted when the App revokes this grant. The SDK checks it synchronously right before each return
   * and commit of the operation, so a revoke stops it with zero writes.
   */
  readonly revoked?: AbortSignal;
  /**
   * Optional, narrowing only: the App's current read preferences for this one read (`read` / `manage-read`)
   * operation, for example a class read only when named, or never. The SDK applies them to each entry on top of its
   * own policy matrix and never lets them allow more; they are ignored on any other operation and on the reads a
   * write, delete or scope removal does for itself. Malformed restrictions refuse the read operation.
   */
  readonly restrictions?: readonly MemoryReadRestriction[];
}
/** The App's memory permission port: one callback. The App's unified permission service can sit behind it. */
export interface MemoryAuthority {
  readonly defaultContext?: MemoryCallerContext;
  authorize(request: MemoryAuthorizationRequest): Promise<MemoryAuthorizationDecision>;
}

/** Default caller of the optional single-user local authority. */
export const LOCAL_MEMORY_CONSUMER = "local-user";
const LOCAL_AUTHORITIES = new WeakSet<MemoryAuthority>();
/**
 * Optional single-user local authority, used only when an App passes it as `memoryAuthority`: every operation of this
 * App belongs to the one local user and is allowed. The SDK still refuses a model-originated approval and applies its
 * own policy matrix, lifecycle and Session rules. Without any authority memory stays unavailable.
 */
export function createLocalMemoryAuthority(defaultContext?: MemoryCallerContext): MemoryAuthority {
  const authority: MemoryAuthority = Object.freeze({ ...(defaultContext === undefined ? {} : { defaultContext }),
    authorize: async (): Promise<MemoryAuthorizationDecision> => ({ allowed: true }) });
  LOCAL_AUTHORITIES.add(authority);
  return authority;
}
/** True only for an authority made by createLocalMemoryAuthority: it alone brings the default taxonomy and caller. */
export function isLocalMemoryAuthority(authority: MemoryAuthority | undefined): boolean {
  return authority !== undefined && LOCAL_AUTHORITIES.has(authority);
}

export type MemorySessionState = (ref: ExactRef<"session">) => Promise<"active" | "archived" | "purged" | undefined>;

/** What one operation asks the App. */
export interface MemoryOperationRequest {
  readonly operation: MemoryOperation;
  readonly scopes: readonly MemoryAuthorizationScope[];
  readonly refs?: readonly (ExactRef<"memory"> | ExactRef<"memory-candidate">)[];
  readonly purgeSelection?: MemorySessionPurgeSelection;
}
/** One App decision, held for exactly one operation and never stored. */
export interface MemoryGrant {
  readonly operation: MemoryOperation;
  readonly scopes: readonly MemoryAuthorizationScope[];
  readonly refs?: ReadonlySet<string>;
  readonly purgeSelection?: MemorySessionPurgeSelection;
  /** The decision's read restrictions, frozen for this operation. */
  readonly restrictions?: readonly MemoryReadRestriction[];
  /** Synchronous: MEMORY_SCOPE_DENIED once the App revoked the decision. */
  readonly assertCurrent: () => void;
}
type MemoryAccessPolicy = ResolvedMemoryPolicy | ResolvedMemoryReadPolicy;

/** Internal execution capability: captured by a bound view, never accepted in mutation options. */
export interface MemoryAccess {
  readonly contentLimits: MemoryContentLimits;
  readonly formationLimits: MemoryFormationLimits;
  readonly context: MemoryCallerContext | undefined;
  readonly readAction: "read" | "manage-read";
  readonly management: Readonly<{
    binding: string;
    limits: Readonly<{ maxPageItems: number; maxScanRecords: number; maxBatchItems: number; maxRevisionsPerEntry: number; maxKeywords: number }>;
  }>;
  assertAvailable(): void;
  assertManagement(): void;
  /** Maintenance-only observation, retaining the Session owner's synchronous invalidation proof. */
  observeSession?(ref: ExactRef<"session">): Promise<{ readonly state: Awaited<ReturnType<MemorySessionState>>; readonly assertCurrent: () => void }>;
  prepareNew(meta: MemoryMeta): MemoryMeta;
  /** Offline adoption validates explicit classification without supplying defaults or new write privileges. */
  prepareAdoption(meta: MemoryMeta): MemoryMeta;
  readPlan(filter: MemoryRecallFilter, mode: MemoryReadMode): MemoryReadPlan;
  /** The one App decision for one operation; later checks of the same operation pass it instead of asking again. */
  authorize(request: MemoryOperationRequest): Promise<MemoryGrant>;
  /**
   * SDK rules (policy matrix, classification, lifecycle, Session) for this batch, plus one App decision: the given
   * grant when the operation already holds one, otherwise one `authorize` call for the batch.
   */
  check(request: MemoryAccessRequest, grant?: MemoryGrant): Promise<MemoryAccessPolicy | undefined>;
  /** Retains this exact batch's final synchronous check (App revoke, Session) across the caller's remaining awaits. */
  checkCurrent(requests: readonly MemoryAccessRequest[], options?: { readonly deactivating?: boolean; readonly committed?: boolean; readonly renewing?: boolean; readonly grant?: MemoryGrant }): Promise<() => void>;
  /** Management pause/disable keeps the original save grant but may reduce an expired entry's availability. */
  checkDeactivation(request: MemoryAccessRequest, grant?: MemoryGrant): Promise<MemoryAccessPolicy | undefined>;
  /** Internal replay of an already committed operation; never authorizes a new formal commit. */
  checkCommitted(request: MemoryAccessRequest, grant?: MemoryGrant): Promise<MemoryAccessPolicy | undefined>;
  /** One formal dispatch: source gate has finished; authorization and both lifetimes close together. */
  checkCandidateCommit(request: MemoryAccessRequest, candidate: MemoryAccessRequest, expiresAtMs?: number): Promise<() => void>;
  checkMany(requests: readonly MemoryAccessRequest[], grant?: MemoryGrant): Promise<readonly (MemoryAccessPolicy | undefined)[]>;
  /**
   * Internal retained-projection check: no body is returned; paused/disabled may be retired. Returns the indexes of
   * requests refused only by the App's read restrictions, so a running Run drops them instead of failing.
   */
  checkRetainedReads(requests: readonly MemoryAccessRequest[]): Promise<ReadonlySet<number>>;
  /** Per-entry SDK rules under one grant, no App call: `undefined` where they refuse that entry alone. */
  checkEach(requests: readonly MemoryAccessRequest[], grant: MemoryGrant): Promise<readonly ({ readonly policy: MemoryAccessPolicy | undefined } | undefined)[]>;
}

const denied = (): never => { throw createPrologueError("MEMORY_SCOPE_DENIED", "That memory operation is not authorized in this context."); };
const unavailable = (): never => { throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Memory requires an explicit authority and caller context."); };
const sameScope = (one: MemoryAuthorizationScope, two: MemoryAuthorizationScope) => one.scope === two.scope && one.owner === two.owner;

/** Resolve one canonical identity without turning absent classification into a write grant. */
function checkMemoryPolicy(compiled: CompiledMemoryPolicy | undefined, context: MemoryCallerContext,
  request: MemoryAccessRequest, target: MemoryAccessTarget, before: boolean,
  readPolicies?: Map<string, ResolvedMemoryPolicy>): MemoryAccessPolicy | undefined {
  const policyFor = (target: MemoryAccessTarget): ResolvedMemoryPolicy | undefined => {
    if (compiled === undefined) return undefined;
    const key = readPolicies === undefined ? undefined : `${target.kind ?? ""}\u0000${stableStringify(target.classification)}`;
    const reused = key === undefined ? undefined : readPolicies?.get(key);
    if (reused !== undefined) return reused;
    try {
      const classified = compiled.validateClassification({ ...(target.kind === undefined ? {} : { kind: target.kind }), ...(target.classification === undefined ? {} : { classification: target.classification }) }, "existing");
      const policy = compiled.resolve({ ...classified, consumer: context.consumer, currentScene: context.currentScene });
      if (key !== undefined) readPolicies!.set(key, policy);
      return policy;
    } catch { return undefined; }
  };
  if (!target.identityKnown) denied();
  if (request.action === "read" && target.ref.kind === "memory" && target.classification === undefined) {
    const read = compiled?.resolveUnclassifiedRead({ ...context, ...(target.kind === undefined ? {} : { kind: target.kind }) });
    if (read === undefined || !read.read.modes.includes(request.readMode ?? "task")) denied();
    return read;
  }
  const policy = policyFor(target);
  const management = request.action === "manage-read" || request.action === "delete";
  // Reclassification can recover old or disabled metadata, but only a management caller
  // with a current grant for the old identity and a valid destination may do so.
  const reclassify = before && request.action === "save" && context.purpose === "management";
  // Only a person's decision on this same unclassified candidate may use its old management grant; keep its Session binding.
  const candidateAdoption = before && request.action === "accept" && context.purpose === "management"
    && target.ref.kind === "memory-candidate" && target.ref.id === request.target.ref.id
    && target.classification === undefined && request.target.kind !== undefined && request.target.classification !== undefined
    && request.target.approvedBy?.by === "person"
    && (target.sessionRef === undefined || target.sessionRef.id === request.target.sessionRef?.id);
  if (policy === undefined) {
    if (!management && !reclassify && !candidateAdoption) denied();
    if (compiled !== undefined && request.action !== "delete" && !compiled.managementActions({ ...context, ...(target.kind === undefined ? {} : { kind: target.kind }), ...(target.classification === undefined ? {} : { classification: target.classification }) }).includes("read")) denied();
    return undefined;
  }
  // Deletion is never blocked by the matrix; the App authority alone decides it.
  if (request.action !== "delete" && !policy.actions.includes(policyActionOf(request.action)) && !(reclassify && policy.actions.includes("read"))) denied();
  if (request.action === "read" && !policy.read.modes.includes(request.readMode ?? "task")) denied();
  if (["save", "propose", "accept", "promote"].includes(request.action) && !before) {
    if (target.key !== undefined && !policy.write.keyDomains.includes(target.key.domain)) denied();
    if (request.writeMode !== undefined && !policy.write.modes.includes(request.writeMode)) denied();
    if (policy.write.sources !== undefined && (target.source === undefined || !policy.write.sources.includes(target.source))) denied();
    if (request.action === "promote" && (target.approvedBy?.by !== "policy" || policy.write.approval !== "person-or-policy")) denied();
    if (request.action === "accept" && target.approvedBy?.by !== "person") denied();
  }
  return policy;
}

/** One batch's Session proofs span persistent observations and all authority/clock waits. */
function captureSessionProofs(requests: readonly MemoryAccessRequest[],
  capture: ((ref: ExactRef<"session">) => () => boolean) | undefined): () => void {
  const sessions = requests.filter(request => request.action !== "delete")
    .flatMap(request => [request.target.sessionRef, request.before?.sessionRef])
    .filter((ref): ref is ExactRef<"session"> => ref !== undefined);
  const proofs = capture === undefined ? [] : sessions.map(capture);
  return () => { if (proofs.some(current => !current())) denied(); };
}

/** Pure entry lifetime and applicability rules at the batch's shared clock instant. */
function checkLifecycleAt(
  context: MemoryCallerContext,
  request: MemoryAccessRequest,
  target: MemoryAccessTarget,
  policy: MemoryAccessPolicy | undefined,
  committed: boolean,
  now: number,
  retiring = false,
  deactivating = false,
  renewing = false,
): void {
  if (request.action === "manage-read" || request.action === "delete") return;
  const retention = policy !== undefined && "retention" in policy ? policy.retention : undefined;
  if (retention?.mode === "session" && target.sessionRef === undefined) denied();
  if (renewing && (request.before?.expiresAtMs === undefined || request.before.expiresAtMs > now
    || target.expiresAtMs === undefined || target.expiresAtMs <= request.before.expiresAtMs)) denied();
  if (target.tombstoned || (request.action === "read" && !retiring && (target.paused || target.disabled))
    || (!committed && !deactivating && [target.expiresAtMs, ...(renewing ? [] : [request.before?.expiresAtMs])].some(expiry => expiry !== undefined && expiry <= now))) denied();
  if (request.action === "read" && target.appliesWhen !== undefined) {
    const when = target.appliesWhen;
    if ((when.fromMs !== undefined && now < when.fromMs) || (when.untilMs !== undefined && now >= when.untilMs)) denied();
    for (const key of ["plugins", "objectKinds", "goals"] as const) {
      if (when[key] !== undefined && !when[key]!.some((value) => context.facts?.[key]?.includes(value))) denied();
    }
    if (when.objects !== undefined && !when.objects.some((wanted) =>
      context.facts?.objects?.some((fact) => fact.plugin === wanted.plugin && fact.kind === wanted.kind && fact.id === wanted.id) === true)) {
      denied();
    }
  }
  if (retention?.mode === "expiry" && target.expiresAtMs === undefined) denied();
  if (retention?.maxTtlMs !== undefined && target.expiresAtMs !== undefined
    && target.expiresAtMs - target.createdAtMs > retention.maxTtlMs) denied();
}

/** The checks that need neither the Authority nor a clock; throws MEMORY_SCOPE_DENIED for this one request. */
function localMemoryPolicy(compiled: CompiledMemoryPolicy | undefined, context: MemoryCallerContext, request: MemoryAccessRequest,
  readPolicies: Map<string, ResolvedMemoryPolicy>, committed = false, retiring = false, deactivating = false, renewing = false): MemoryAccessPolicy | undefined {
  if (request.purgeSelection !== undefined && (request.action !== "delete"
    || request.target.sessionRef?.id !== request.purgeSelection.sessionRef.id
    || request.before !== undefined && request.before.sessionRef?.id !== request.purgeSelection.sessionRef.id)) denied();
  if (retiring && (request.action !== "read" || request.target.ref.kind !== "memory")) denied();
  if (deactivating && (context.purpose !== "management" || request.action !== "save"
    || request.target.ref.kind !== "memory" || (!request.target.paused && !request.target.disabled))) denied();
  if (renewing && (context.purpose !== "management" || request.action !== "save"
    || request.target.ref.kind !== "memory" || request.before === undefined || deactivating || committed)) denied();
  // Formal edits enter only after their owner matches the complete persisted last operation.
  if (committed && request.action !== "accept" && request.action !== "promote"
    && !(request.action === "save" && context.purpose === "management" && request.target.ref.kind === "memory" && request.before === undefined)) denied();
  // A Run's task calls only read and propose: a model never writes formal memory and never approves (floor #5).
  if (context.purpose === "task" && request.action !== "read" && request.action !== "propose") denied();
  if (request.target.ref.kind === "memory-candidate" && request.action === "read") denied();
  if (request.before !== undefined && (request.before.scope !== request.target.scope || request.before.owner !== request.target.owner
    || request.before.namespace !== request.target.namespace
    || stableStringify(request.before.key) !== stableStringify(request.target.key))) denied();
  const policy = checkMemoryPolicy(compiled, context, request, request.target, false,
    request.before === undefined && (request.action === "read" || request.action === "manage-read") ? readPolicies : undefined);
  if (request.before !== undefined) checkMemoryPolicy(compiled, context, request, request.before, true);
  return policy;
}

/** A grant held by one operation covers only its own scopes, refs and operation; reading what it may change is included. */
function coverGrant(grant: MemoryGrant, requests: readonly MemoryAccessRequest[]): void {
  for (const request of requests) {
    if (request.action !== grant.operation && policyActionOf(request.action) !== "read") denied();
    for (const target of [request.target, request.before]) {
      if (target === undefined) continue;
      // A Session deletion covers its bound originals in any scope, unless the decision named the scopes it covers.
      const selected = grant.purgeSelection !== undefined && grant.scopes.length === 0 && target.sessionRef?.id === grant.purgeSelection.sessionRef.id;
      if (!selected && !grant.scopes.some((one) => sameScope(one, target))) denied();
      if (grant.refs !== undefined && !grant.refs.has(target.ref.id)) denied();
    }
  }
}

/** Whether the request's own grant's read restrictions let it through. Only a read grant carries restrictions. */
function restrictionsAllow(grant: MemoryGrant, request: MemoryAccessRequest): boolean {
  if (grant.restrictions === undefined || request.onBehalfOfWrite === true
    || (request.action !== "read" && request.action !== "manage-read")) return true;
  return readRestrictionsAllow(grant.restrictions, { action: request.action, named: grant.refs?.has(request.target.ref.id) === true,
    ...(request.readMode === undefined ? {} : { readMode: request.readMode }) }, request.target);
}

/** The operation's scopes and refs, in first-seen order. */
function operationOf(operation: MemoryOperation, requests: readonly MemoryAccessRequest[]): MemoryOperationRequest {
  const scopes: MemoryAuthorizationScope[] = [], refs = new Map<string, ExactRef<"memory"> | ExactRef<"memory-candidate">>();
  for (const request of requests) for (const target of [request.target, request.before]) {
    if (target === undefined) continue;
    if (!scopes.some((one) => sameScope(one, target))) scopes.push({ scope: target.scope, owner: target.owner });
    refs.set(`${target.ref.kind}:${target.ref.id}`, target.ref);
  }
  const purgeSelection = requests.find((request) => request.purgeSelection !== undefined)?.purgeSelection;
  return { operation, scopes, refs: [...refs.values()], ...(purgeSelection === undefined ? {} : { purgeSelection }) };
}

/**
 * Session-bound rows: management may read archived Sessions; everything else needs an active Session that is
 * the caller's own, or (reads only) one of its Runtime-bound ancestors in the same subagent lineage.
 */
async function checkMemorySessions(guarded: readonly MemoryAccessRequest[], context: MemoryCallerContext,
  sessionState: MemorySessionState | undefined, lineage: readonly string[] | undefined): Promise<void> {
  for (const request of guarded) for (const ref of [request.target.sessionRef, request.before?.sessionRef]) {
    if (ref === undefined) continue;
    const state = await sessionState?.(ref);
    if (request.action === "manage-read") {
      if (state !== "active" && state !== "archived") denied();
    } else if (state !== "active" || (context.sessionRef?.id !== ref.id
      && !(request.action === "read" && lineage?.includes(ref.id) === true))) denied();
  }
}

const scopeDenied = (error: unknown): boolean => isPrologueError(error) && error.code === "MEMORY_SCOPE_DENIED";
/** A range read's pure per-row rule over stored data: a malformed row is refused alone (a named read still throws). */
function perRow<T>(run: () => T): T {
  try { return run(); } catch (error) { if (isPrologueError(error)) throw error; return denied(); }
}

export function createMemoryAccess(input: {
  readonly appId: string;
  readonly context?: MemoryCallerContext;
  readonly authority?: MemoryAuthority;
  readonly policy?: CompiledMemoryPolicy;
  readonly maxRevisionsPerEntry?: number;
  readonly now: () => Promise<number>;
  readonly sessionState?: MemorySessionState;
  readonly captureSession?: (ref: ExactRef<"session">) => () => boolean;
  /** Runtime-bound ancestor Sessions of this Run (same lineage); their Session memory is readable, never writable. */
  readonly sessionLineage?: readonly string[];
}): MemoryAccess {
  if (input.maxRevisionsPerEntry !== undefined && (!Number.isSafeInteger(input.maxRevisionsPerEntry) || input.maxRevisionsPerEntry < 1)) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "memory.maxRevisionsPerEntry must be a positive safe integer.");
  }
  const baseLimits = input.policy?.managementLimits ?? DEFAULT_MEMORY_POLICY_LIMITS;
  const managementLimits = Object.freeze({
    maxPageItems: baseLimits.maxPageItems,
    maxScanRecords: baseLimits.maxScanRecords,
    maxBatchItems: baseLimits.maxBatchItems,
    maxRevisionsPerEntry: input.maxRevisionsPerEntry ?? baseLimits.maxRevisionsPerEntry,
    maxKeywords: baseLimits.maxKeywords,
  });
  const context = freezeCallerContext(input.context);
  const authority = input.authority;
  const assertAvailable = (): void => {
    if (authority === undefined || context === undefined) unavailable();
    if (!input.appId || !context!.consumer?.trim() || !context!.currentScene?.trim()
      || !["management", "task"].includes(context!.purpose)) denied();
    if (input.policy !== undefined && (input.policy.appId !== input.appId
      || !input.policy.taxonomy.scenes.values.some((scene) => scene.id === context!.currentScene))) denied();
  };
  const assertManagement = (): void => { assertAvailable(); if (context!.purpose !== "management") denied(); };
  const authorize = async (request: MemoryOperationRequest): Promise<MemoryGrant> => {
    assertAvailable();
    const action = policyActionOf(request.operation);
    const origin: MemoryRequestOrigin = context!.purpose === "task" ? "model" : request.operation === "promote" ? "policy" : "app";
    // Floor #5 and the SDK's own task rule come first: a Run's model only reads and proposes, so it never writes formal
    // memory or approves, whatever the App would answer. The App is not even asked.
    if (origin === "model" && request.operation !== "read" && request.operation !== "propose") denied();
    const scopes = Object.freeze(request.scopes.map(({ scope, owner }) => Object.freeze({ scope, owner })));
    const refs = request.refs === undefined ? undefined : Object.freeze(request.refs.map((ref) => Object.freeze({ ...ref })));
    const question: MemoryAuthorizationRequest = { appId: input.appId, action, operation: request.operation, origin, context: context!,
      scopes, ...(refs === undefined ? {} : { refs }), ...(request.purgeSelection === undefined ? {} : { purgeSelection: request.purgeSelection }) };
    const decision = await authority!.authorize(Object.freeze(question));
    if (decision?.allowed !== true) denied();
    // Restrictions narrow a read operation only; on any other operation the App's answer carries none.
    const restrictions = action === "read" ? freezeReadRestrictions(decision.restrictions) : undefined;
    const revoked = decision.revoked;
    const assertCurrent = (): void => { if (revoked?.aborted === true) denied(); };
    assertCurrent();
    return Object.freeze({ operation: request.operation, scopes,
      ...(refs === undefined ? {} : { refs: new Set(refs.map((ref) => ref.id)) }),
      ...(request.purgeSelection === undefined ? {} : { purgeSelection: request.purgeSelection }),
      ...(restrictions === undefined ? {} : { restrictions }), assertCurrent });
  };
  /** One App call per distinct operation in the batch (almost always exactly one); none for an empty batch. */
  const grantsFor = async (requests: readonly MemoryAccessRequest[]): Promise<ReadonlyMap<MemoryOperation, MemoryGrant>> => {
    const byOperation = new Map<MemoryOperation, MemoryAccessRequest[]>();
    for (const request of requests) byOperation.set(request.action, [...(byOperation.get(request.action) ?? []), request]);
    const grants = new Map<MemoryOperation, MemoryGrant>();
    for (const [operation, batch] of byOperation) grants.set(operation, await authorize(operationOf(operation, batch)));
    return grants;
  };
  const checkSessionStates = (guarded: readonly MemoryAccessRequest[]) => checkMemorySessions(guarded, context!, input.sessionState, input.sessionLineage);
  const checkLifecycles = async (requests: readonly MemoryAccessRequest[], policies: readonly (MemoryAccessPolicy | undefined)[],
    committed: boolean, candidateExpiry?: number, retiring = false, deactivating = false, renewing = false): Promise<void> => {
    const guarded = requests.filter((request) => request.action !== "delete");
    await checkSessionStates(guarded);
    if (guarded.every(request => request.action === "manage-read")) return;
    // One clock follows all Session waits; both formal and candidate expiry use that same instant.
    const now = await input.now();
    if (candidateExpiry !== undefined && candidateExpiry <= now) {
      throw createPrologueError("MEMORY_CANDIDATE_EXPIRED", "That memory candidate expired before its decision was committed.");
    }
    for (const [at, request] of requests.entries()) checkLifecycleAt(context!, request, request.target, policies[at], committed, now, retiring, deactivating, renewing);
  };
  /** SDK rules first, then the one App decision (held or asked once) and its read restrictions, then lifetimes at one clock instant. */
  const checkMany = async (requests: readonly MemoryAccessRequest[], options: { readonly committed?: boolean; readonly candidateExpiry?: number;
    readonly retiring?: boolean; readonly deactivating?: boolean; readonly renewing?: boolean; readonly grant?: MemoryGrant } = {}) => {
    assertAvailable();
    const { committed = false, retiring = false, deactivating = false, renewing = false } = options;
    // One synchronous batch shares only successful, immutable classification recipes.
    const readPolicies = new Map<string, ResolvedMemoryPolicy>();
    const policies = requests.map((request) => localMemoryPolicy(input.policy, context!, request, readPolicies, committed, retiring, deactivating, renewing));
    const assertSessions = captureSessionProofs(requests, input.captureSession);
    assertSessions();
    let grants: readonly MemoryGrant[], grantOf: (request: MemoryAccessRequest) => MemoryGrant;
    if (options.grant !== undefined) {
      const held = options.grant;
      coverGrant(held, requests); grants = [held]; grantOf = () => held;
    } else {
      const byOperation = await grantsFor(requests);
      grants = [...byOperation.values()]; grantOf = (request) => byOperation.get(request.action)!;
    }
    // Each request answers to its own grant's restrictions. A retained Run read refused only by them is retired, not failed.
    const restricted = new Set<number>();
    for (const [at, request] of requests.entries()) {
      if (restrictionsAllow(grantOf(request), request)) continue;
      if (!retiring) denied();
      restricted.add(at);
    }
    await checkLifecycles(requests, policies, committed, options.candidateExpiry, retiring, deactivating, renewing);
    const current = (): void => { for (const grant of grants) grant.assertCurrent(); assertSessions(); };
    current();
    return { policies: Object.freeze(policies), assertCurrent: current, restricted: restricted as ReadonlySet<number> };
  };
  return Object.freeze({
    context,
    contentLimits: input.policy?.contentLimits ?? DEFAULT_MEMORY_CONTENT_LIMITS,
    formationLimits: input.policy?.formationLimits ?? DEFAULT_MEMORY_FORMATION_LIMITS,
    readAction: context?.purpose === "management" ? "manage-read" : "read",
    management: Object.freeze({ binding: stableStringify({ appId: input.appId, context,
      policyVersion: input.policy?.version, taxonomyVersion: input.policy?.taxonomy.version }),
      limits: managementLimits }),
    assertAvailable,
    assertManagement,
    ...(input.sessionState === undefined ? {} : { async observeSession(ref: ExactRef<"session">) {
      assertManagement();
      const proof = input.captureSession?.(ref);
      const current = () => { if (proof !== undefined && !proof()) denied(); };
      current();
      const state = await input.sessionState!(ref);
      current();
      return { state, assertCurrent: current };
    } }),
    readPlan(filter: MemoryRecallFilter, mode: MemoryReadMode): MemoryReadPlan {
      assertAvailable();
      if (input.policy === undefined) unavailable();
      const { namespace: _namespace, ...classes } = filter;
      return input.policy!.readPlan({ consumer: context!.consumer, currentScene: context!.currentScene, filter: classes, mode });
    },
    prepareNew(meta: MemoryMeta): MemoryMeta {
      assertAvailable();
      if (input.policy === undefined) unavailable();
      const classified = input.policy!.validateClassification({ ...(meta.kind === undefined ? {} : { kind: meta.kind }), ...(meta.classification === undefined ? {} : { classification: meta.classification }) }, "write");
      const retention = input.policy!.taxonomy.lifecycles.values.find((one) => one.id === classified.classification.lifecycle)!.retention;
      if (meta.sessionRef !== undefined && meta.sessionRef.id !== context!.sessionRef?.id) denied();
      if (retention === "session" && context!.sessionRef === undefined) denied();
      return freezeMemoryValue({ ...meta, ...classified,
        ...(retention === "session" ? { sessionRef: context!.sessionRef } : {}) });
    },
    prepareAdoption(meta: MemoryMeta): MemoryMeta {
      assertManagement();
      if (input.policy === undefined) unavailable();
      const classified = input.policy!.validateClassification({ ...(meta.kind === undefined ? {} : { kind: meta.kind }), ...(meta.classification === undefined ? {} : { classification: meta.classification }) }, "existing");
      const retention = input.policy!.taxonomy.lifecycles.values.find((one) => one.id === classified.classification.lifecycle)!.retention;
      if ((retention === "expiry" && meta.expiresAtMs === undefined) || (retention === "session" && meta.sessionRef === undefined)) denied();
      return freezeMemoryValue({ ...meta, ...classified });
    },
    authorize,
    check: async (request: MemoryAccessRequest, grant?: MemoryGrant) => (await checkMany([request], grant === undefined ? {} : { grant })).policies[0],
    checkCurrent: async (requests: readonly MemoryAccessRequest[], options?: { readonly deactivating?: boolean; readonly committed?: boolean; readonly renewing?: boolean; readonly grant?: MemoryGrant }) =>
      (await checkMany(requests, options)).assertCurrent,
    checkDeactivation: async (request: MemoryAccessRequest, grant?: MemoryGrant) => (await checkMany([request], { deactivating: true, ...(grant === undefined ? {} : { grant }) })).policies[0],
    checkCommitted: async (request: MemoryAccessRequest, grant?: MemoryGrant) => (await checkMany([request], { committed: true, ...(grant === undefined ? {} : { grant }) })).policies[0],
    checkCandidateCommit: async (request: MemoryAccessRequest, candidate: MemoryAccessRequest, expiresAtMs?: number) => {
      if (!["accept", "promote"].includes(request.action) || request.action !== candidate.action
        || request.target.ref.kind !== "memory" || candidate.target.ref.kind !== "memory-candidate") denied();
      return (await checkMany([request, candidate], expiresAtMs === undefined ? {} : { candidateExpiry: expiresAtMs })).assertCurrent;
    },
    checkMany: async (requests: readonly MemoryAccessRequest[], grant?: MemoryGrant) => (await checkMany(requests, grant === undefined ? {} : { grant })).policies,
    checkRetainedReads: async (requests: readonly MemoryAccessRequest[]) => (await checkMany(requests, { retiring: true })).restricted,
    async checkEach(requests: readonly MemoryAccessRequest[], grant: MemoryGrant) {
      assertAvailable();
      const readPolicies = new Map<string, ResolvedMemoryPolicy>(), proofs: (() => void)[] = [];
      const result: ({ readonly policy: MemoryAccessPolicy | undefined } | undefined)[] = [];
      let now: number | undefined;
      for (const request of requests) {
        try {
          coverGrant(grant, [request]);
          const policy = perRow(() => localMemoryPolicy(input.policy, context!, request, readPolicies));
          if (!restrictionsAllow(grant, request)) denied();
          const proof = captureSessionProofs([request], input.captureSession);
          proof();
          if (request.action !== "delete") await checkSessionStates([request]);
          if (request.action !== "manage-read" && request.action !== "delete") {
            now ??= await input.now();
            const at = now;
            perRow(() => checkLifecycleAt(context!, request, request.target, policy, false, at));
          }
          proofs.push(proof);
          result.push(Object.freeze({ policy }));
        } catch (error) { if (!scopeDenied(error)) throw error; result.push(undefined); }
      }
      grant.assertCurrent();
      for (const proof of proofs) proof();
      return Object.freeze(result);
    },
  });
}

/** Undefined access is deliberately closed, including empty reads and replay receipts. */
export const CLOSED_MEMORY_ACCESS: MemoryAccess = Object.freeze({
  contentLimits: DEFAULT_MEMORY_CONTENT_LIMITS,
  formationLimits: DEFAULT_MEMORY_FORMATION_LIMITS,
  context: undefined, readAction: "read", assertAvailable: unavailable, assertManagement: unavailable,
  management: Object.freeze({ binding: "unavailable", limits: DEFAULT_MEMORY_POLICY_LIMITS }),
  prepareNew: unavailable, prepareAdoption: unavailable, readPlan: unavailable, authorize: async () => unavailable(),
  check: async () => unavailable(), checkCurrent: async () => unavailable(), checkDeactivation: async () => unavailable(), checkCommitted: async () => unavailable(),
  checkCandidateCommit: async () => unavailable(), checkMany: async () => unavailable(), checkRetainedReads: async () => unavailable(), checkEach: async () => unavailable(),
});

type MemoryTargetEntry = {
  readonly ref: MemoryAccessTarget["ref"]; readonly version: number; readonly scope: MemoryScope; readonly owner: string;
  readonly meta: MemoryMeta; readonly createdAtMs: number; readonly tombstoned?: boolean; readonly paused?: unknown; readonly disabled?: unknown;
  readonly key?: MemoryBusinessKey;
};

const defined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined)) as T;

/** Identity projection of an already decoded canonical row; shares its frozen parts, copies nothing else. */
export function memoryAccessTarget(entry: MemoryTargetEntry,
  deletedIdentity?: Pick<MemoryMeta, "namespace" | "kind" | "classification" | "sessionRef">): MemoryAccessTarget {
  const meta: MemoryMeta = entry.tombstoned ? deletedIdentity ?? {} : entry.meta;
  const when = meta.appliesWhen;
  return defined<MemoryAccessTarget>({ ref: entry.ref, version: entry.version, scope: entry.scope, owner: entry.owner,
    key: entry.key,
    namespace: meta.namespace, kind: meta.kind, classification: meta.classification, sessionRef: meta.sessionRef,
    source: meta.source, basis: meta.basis, approvedBy: meta.approvedBy, createdAtMs: entry.createdAtMs,
    expiresAtMs: meta.expiresAtMs,
    appliesWhen: when === undefined ? undefined : defined({ plugins: when.plugins, objectKinds: when.objectKinds,
      objects: when.objects, goals: when.goals, fromMs: when.fromMs, untilMs: when.untilMs }),
    paused: entry.paused !== undefined, disabled: entry.disabled !== undefined, tombstoned: entry.tombstoned ?? false,
    identityKnown: !entry.tombstoned || deletedIdentity !== undefined } as MemoryAccessTarget);
}
