import { DEFAULT_MEMORY_FORMATION_LIMITS, type MemoryFormationLimits } from "./formation.js";
import { DEFAULT_MEMORY_CONTENT_LIMITS, memoryDataFields, snapshotMemoryContent, type MemoryContentLimits } from "./content.js";
import { createPrologueError, isPrologueError, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { MEMORY_META_LIMITS, freezeMemoryValue, freezeOwnedMemoryValue, type MemoryApproval, type MemoryBusinessKey, type MemoryMeta, type MemoryObjectRef, type MemoryScope } from "./memory-record.js";
import type { CompiledMemoryPolicy, MemoryClassification, MemoryOperation, MemoryPolicyAction, MemoryReadMode, MemoryReadPlan, ResolvedMemoryPolicy, ResolvedMemoryReadPolicy } from "./policy.js";
import { DEFAULT_MEMORY_POLICY_LIMITS, policyActionOf } from "./policy.js";
import type { MemoryRecallFilter } from "./memory-recall.js";
import type { MemoryPurgeInspection, MemoryPurgeInspectionAuthorizationRequest, MemorySessionPurgeSelection } from "./purge-selection.js";
import type { MemoryManagementFilter } from "./management.js";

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

export interface MemoryAccessRequest {
  /** Internal operation; the App authority receives only its policy action. */
  readonly action: MemoryOperation;
  readonly target: MemoryAccessTarget;
  readonly before?: MemoryAccessTarget;
  readonly readMode?: MemoryReadMode;
  readonly writeMode?: "append" | "reject" | "replace";
  /** Original Session deletion decision; valid only on delete requests. */
  readonly purgeSelection?: MemorySessionPurgeSelection;
}
export interface MemoryAuthorizationRequest extends Omit<MemoryAccessRequest, "action"> {
  /** The matrix action this request needs. */
  readonly action: MemoryPolicyAction;
  /**
   * The exact operation, so an App authority can refuse e.g. deletes while allowing edits: `save` (create, or edit
   * when `before` is set), `propose`, `accept`, `promote`, `read`, `manage-read` or `delete`.
   */
  readonly operation: MemoryOperation;
  readonly appId: string;
  readonly context: MemoryCallerContext;
}
/** MemoryReads owns these detached, deeply frozen canonical read snapshots. */
export type MemoryReadAccessRequest = Readonly<{
  action: "read" | "manage-read";
  target: MemoryAccessTarget;
  readMode: MemoryReadMode;
}>;
export interface MemoryAuthority {
  readonly defaultContext?: MemoryCallerContext;
  /** Opt in to deeply frozen canonical list read inputs. Other requests retain independent mutable copies. */
  readonly readInput?: "frozen";
  /** Rechecks current grants, source approval and immediately disabled categories. */
  authorize(requests: readonly MemoryAuthorizationRequest[]): Promise<boolean>;
  /** Optional synchronous tightening of the same authorized requests at their final use or commit. */
  assertCurrent?(requests: readonly MemoryAuthorizationRequest[]): void;
  /**
   * Optional: answers each request of a read batch on its own, in one call. Element `i` is `true` only when
   * `authorize([requests[i]])` would grant that request at this moment; `false` refuses only that request. It is asked
   * only for `read` and `manage-read`. Without it, a read batch that one entry spoils is decided one entry at a time.
   */
  authorizeEach?(requests: readonly MemoryAuthorizationRequest[]): Promise<readonly boolean[]>;
  /** Query permission is independent of per-entry grants. Missing means bounded recall is unavailable. */
  authorizeRecall?(request: MemoryRecallAuthorizationRequest): Promise<MemoryRecallGrant>;
  /** Independent management scope permission; missing means page queries are unavailable. */
  authorizeManagement?(request: MemoryManagementAuthorizationRequest): Promise<MemoryManagementGrant>;
  /** Explicit whole-App offline coverage permission; it does not grant access to undeclared owners. */
  authorizeAdoption?(request: MemoryAdoptionAuthorizationRequest): Promise<boolean>;
  /** Explicit maintenance permission; neither entry nor ordinary query grants imply it. */
  authorizePurgeInspection?(request: MemoryPurgeInspectionAuthorizationRequest): Promise<boolean>;
  /** Required with the above, including empty pages and retained-cleared proofs. */
  assertPurgeInspectionCurrent?(request: MemoryPurgeInspectionAuthorizationRequest): void;
}
export interface MemoryAdoptionAuthorizationRequest {
  readonly appId: string;
  readonly context: MemoryCallerContext;
  readonly scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[];
}
export interface MemoryRecallAuthorizationRequest {
  readonly appId: string;
  readonly context: MemoryCallerContext;
  readonly scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[];
  readonly filter: MemoryRecallFilter;
  readonly readMode: MemoryReadMode;
}
export interface MemoryRecallGrant {
  readonly allowed: boolean;
  /** Explicit diagnostic permission for workload across this App's storage, including other scopes. */
  readonly storageCost?: "visible" | "redacted";
}
export interface MemoryManagementAuthorizationRequest {
  readonly appId: string;
  readonly context: MemoryCallerContext;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly filter: MemoryManagementFilter;
}
export type MemoryManagementGrant = MemoryRecallGrant;
export type MemorySessionState = (ref: ExactRef<"session">) => Promise<"active" | "archived" | "purged" | undefined>;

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
  authorizeRecall(request: Pick<MemoryRecallAuthorizationRequest, "scopes" | "filter" | "readMode">): Promise<MemoryRecallGrant>;
  authorizeManagement(request: Pick<MemoryManagementAuthorizationRequest, "scope" | "owner" | "filter">): Promise<MemoryManagementGrant>;
  authorizeAdoption(request: Pick<MemoryAdoptionAuthorizationRequest, "scopes">): Promise<void>;
  authorizePurgeInspection(request: MemoryPurgeInspection): Promise<() => void>;
  check(request: MemoryAccessRequest): Promise<MemoryAccessPolicy | undefined>;
  /** Retains this exact batch's final synchronous check across the caller's remaining awaits. */
  checkCurrent(requests: readonly MemoryAccessRequest[], options?: { readonly deactivating?: boolean; readonly committed?: boolean; readonly renewing?: boolean }): Promise<() => void>;
  /** Management pause/disable keeps the original save grant but may reduce an expired entry's availability. */
  checkDeactivation(request: MemoryAccessRequest): Promise<MemoryAccessPolicy | undefined>;
  /** Internal candidate-decision reconciliation; never authorizes a new formal commit. */
  checkCommitted(request: MemoryAccessRequest): Promise<MemoryAccessPolicy | undefined>;
  /** One formal dispatch: source gate has finished; authorization and both lifetimes close together. */
  checkCandidateCommit(request: MemoryAccessRequest, candidate: MemoryAccessRequest, expiresAtMs?: number): Promise<() => void>;
  checkMany(requests: readonly MemoryAccessRequest[]): Promise<readonly (MemoryAccessPolicy | undefined)[]>;
  /** Internal list path only: data snapshots may be shared, authorization never is. */
  checkReadBatch(requests: readonly MemoryReadAccessRequest[]): Promise<readonly (MemoryAccessPolicy | undefined)[]>;
  /** Internal retained-projection check: no body is returned; paused/disabled may be retired. */
  checkRetainedReads(requests: readonly MemoryAccessRequest[]): Promise<void>;
  /**
   * Internal read pages: every request gets its own decision, `undefined` where it is refused, from one Authority call.
   * Present only when the Authority answers per request (`authorizeEach`); without it callers keep their own path.
   */
  readonly checkEach?: (requests: readonly MemoryReadAccessRequest[], owned?: boolean) => Promise<readonly ({ readonly policy: MemoryAccessPolicy | undefined } | undefined)[]>;
}

const denied = (): never => { throw createPrologueError("MEMORY_SCOPE_DENIED", "That memory operation is not authorized in this context."); };
const unavailable = (): never => { throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Memory requires an explicit authority and caller context."); };
const copy = <T>(value: T): T => JSON.parse(stableStringify(value)) as T;

/** Scope-level queries carry independent grants; entry authority never implies them. */
function queryPermissions(appId: string, context: MemoryCallerContext | undefined, authority: MemoryAuthority | undefined,
  assertAvailable: () => void, assertManagement: () => void) {
  const authorizePurge = authority?.authorizePurgeInspection?.bind(authority);
  const currentPurge = authority?.assertPurgeInspectionCurrent?.bind(authority);
  return {
    async authorizePurgeInspection(request: MemoryPurgeInspection): Promise<() => void> {
      assertManagement();
      if (authorizePurge === undefined || currentPurge === undefined) unavailable();
      const fixed = freezeMemoryValue(copy({ appId, context: context!, ...request }));
      const current = () => {
        const result: unknown = currentPurge!(fixed);
        if (result !== undefined) { void Promise.resolve(result).catch(() => undefined); denied(); }
      };
      current();
      if (await authorizePurge!(fixed) !== true) denied();
      current(); return current;
    },
    async authorizeRecall(request: Pick<MemoryRecallAuthorizationRequest, "scopes" | "filter" | "readMode">): Promise<MemoryRecallGrant> {
      assertAvailable();
      if (authority?.authorizeRecall === undefined) unavailable();
      const grant = await authority!.authorizeRecall!(copy({ appId, context: context!, ...request }));
      if (grant?.allowed !== true) denied();
      return Object.freeze({ allowed: true, storageCost: grant.storageCost === "visible" ? "visible" : "redacted" });
    },
    async authorizeManagement(request: Pick<MemoryManagementAuthorizationRequest, "scope" | "owner" | "filter">): Promise<MemoryManagementGrant> {
      assertManagement();
      if (authority?.authorizeManagement === undefined) unavailable();
      const grant = await authority!.authorizeManagement!(copy({ appId, context: context!, ...request }));
      if (grant?.allowed !== true) denied();
      return Object.freeze({ allowed: true, storageCost: grant.storageCost === "visible" ? "visible" : "redacted" });
    },
    async authorizeAdoption(request: Pick<MemoryAdoptionAuthorizationRequest, "scopes">): Promise<void> {
      assertManagement();
      if (authority?.authorizeAdoption === undefined) unavailable();
      if (await authority!.authorizeAdoption!(copy({ appId, context: context!, ...request })) !== true) denied();
    },
  };
}

type MemoryAccessPolicy = ResolvedMemoryPolicy | ResolvedMemoryReadPolicy;

/** Resolve one canonical identity without turning absent classification into a write grant. */
function checkMemoryPolicy(compiled: CompiledMemoryPolicy | undefined, context: MemoryCallerContext,
  request: MemoryAccessRequest, target: MemoryAccessTarget, before: boolean,
  readPolicies?: Map<string, ResolvedMemoryPolicy>): MemoryAccessPolicy | undefined {
  const policyFor = (target: MemoryAccessTarget): ResolvedMemoryPolicy | undefined => {
    if (compiled === undefined) return undefined;
    const key = readPolicies === undefined ? undefined : stableStringify([target.kind, target.classification]);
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
  // checkMany validates the complete destination first. Only a person's decision on
  // this same unclassified candidate may use its old management grant; keep its Session binding.
  const candidateAdoption = before && request.action === "accept" && context.purpose === "management"
    && target.ref.kind === "memory-candidate" && stableStringify(target.ref) === stableStringify(request.target.ref)
    && target.classification === undefined && request.target.kind !== undefined && request.target.classification !== undefined
    && request.target.approvedBy?.by === "person"
    && (target.sessionRef === undefined || stableStringify(target.sessionRef) === stableStringify(request.target.sessionRef));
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

/** Complete a grant with this exact batch's retained authority and Session fence. */
function completeMemoryAuthorization(policies: readonly (MemoryAccessPolicy | undefined)[],
  requests: readonly MemoryAuthorizationRequest[], assertAuthorityCurrent: MemoryAuthority["assertCurrent"],
  assertSessions: () => void) {
  const current = (): void => {
    if (requests.length > 0 && assertAuthorityCurrent !== undefined) {
      const result: unknown = assertAuthorityCurrent(requests);
      if (result !== undefined) {
        // TypeScript's void permits an async implementation; never await it or
        // mistake that Promise for a synchronous authorization decision.
        if (result !== null && (typeof result === "object" || typeof result === "function") && "then" in result) void Promise.resolve(result).catch(() => undefined);
        denied();
      }
    }
    assertSessions();
  };
  // Legacy grants keep their decision point. The optional current check is
  // captured with this batch, then carried to its actual final use or commit.
  current();
  return { policies: Object.freeze(policies), assertCurrent: current };
}

/** The checks that need neither the Authority nor a clock; throws MEMORY_SCOPE_DENIED for this one request. */
function localMemoryPolicy(compiled: CompiledMemoryPolicy | undefined, context: MemoryCallerContext, request: MemoryAccessRequest,
  readPolicies: Map<string, ResolvedMemoryPolicy>, committed = false, retiring = false, deactivating = false, renewing = false): MemoryAccessPolicy | undefined {
  if (request.purgeSelection !== undefined && (request.action !== "delete"
    || stableStringify(request.target.sessionRef) !== stableStringify(request.purgeSelection.sessionRef)
    || request.before !== undefined && stableStringify(request.before.sessionRef) !== stableStringify(request.purgeSelection.sessionRef))) denied();
  if (retiring && (request.action !== "read" || request.target.ref.kind !== "memory")) denied();
  if (deactivating && (context.purpose !== "management" || request.action !== "save"
    || request.target.ref.kind !== "memory" || (!request.target.paused && !request.target.disabled))) denied();
  if (renewing && (context.purpose !== "management" || request.action !== "save"
    || request.target.ref.kind !== "memory" || request.before === undefined || deactivating || committed)) denied();
  // Formal edits enter only after their owner matches the complete persisted last operation.
  if (committed && request.action !== "accept" && request.action !== "promote"
    && !(request.action === "save" && context.purpose === "management" && request.target.ref.kind === "memory" && request.before === undefined)) denied();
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

type ReadEach = {
  readonly appId: string; readonly context: MemoryCallerContext; readonly policy: CompiledMemoryPolicy | undefined;
  readonly authorizeEach: NonNullable<MemoryAuthority["authorizeEach"]>; readonly frozenReadInput: boolean;
  readonly ownedContext: () => MemoryCallerContext; readonly assertCurrent: MemoryAuthority["assertCurrent"];
  readonly captureSession: ((ref: ExactRef<"session">) => () => boolean) | undefined; readonly now: () => Promise<number>;
  readonly checkSessionStates: (guarded: readonly MemoryAccessRequest[]) => Promise<void>;
};
const scopeDenied = (error: unknown): boolean => isPrologueError(error) && error.code === "MEMORY_SCOPE_DENIED";
/** Runs one request's check; a scope refusal answers false for that request alone, every other failure still throws. */
const refusedOnly = <T>(run: () => T): T | undefined => {
  try { return run(); } catch (error) { if (scopeDenied(error)) return undefined; throw error; }
};
/** Owned reads may share their frozen snapshot only with an Authority that opted in; every other input is its own copy. */
function authorityInput<T extends readonly MemoryAuthorizationRequest[]>(authorized: T, owned: boolean, frozen: boolean): T {
  return !owned ? copy(authorized) : frozen ? Object.freeze(authorized) : JSON.parse(JSON.stringify(authorized)) as T;
}
/** Each request's own lifecycle verdict: its own Session waits, then one clock instant shared by the whole batch. */
async function lifecycleAllowed(each: ReadEach, requests: readonly MemoryAccessRequest[], policies: readonly (MemoryAccessPolicy | undefined)[]): Promise<boolean[]> {
  const allowed: boolean[] = [];
  for (const request of requests) {
    try { await each.checkSessionStates([request]); allowed.push(true); } catch (error) { if (!scopeDenied(error)) throw error; allowed.push(false); }
  }
  if (requests.every((request) => request.action === "manage-read")) return allowed;
  const now = await each.now();
  return requests.map((request, at) => allowed[at] === true
    && refusedOnly(() => { checkLifecycleAt(each.context, request, request.target, policies[at], false, now); return true; }) === true);
}
/**
 * One Authority call answers each read request. Every request still passes its own local policy, lifecycle (before and
 * after the Authority) and Session proof, captured before the first wait as in checkMany; a refusal removes that request
 * alone. The granted set keeps one synchronous recheck; if that recheck refuses, the whole call is refused.
 */
async function checkReadEach(each: ReadEach, requests: readonly MemoryReadAccessRequest[], owned: boolean) {
  const fixed: readonly MemoryAccessRequest[] = owned ? Object.freeze([...requests]) : freezeOwnedMemoryValue(copy(requests));
  if (fixed.some((request) => request.action !== "read" && request.action !== "manage-read")) denied();
  const readPolicies = new Map<string, ResolvedMemoryPolicy>();
  const local = fixed.map((request) => refusedOnly(() => ({ policy: localMemoryPolicy(each.policy, each.context, request, readPolicies) })));
  const proofs = fixed.map((request, at) => local[at] === undefined ? undefined : captureSessionProofs([request], each.captureSession));
  const proven = (at: number) => proofs[at] !== undefined && refusedOnly(() => { proofs[at]!(); return true; }) === true;
  const open = fixed.flatMap((_, at) => proven(at) ? [at] : []);
  const firstLife = await lifecycleAllowed(each, open.map((at) => fixed[at]!), open.map((at) => local[at]!.policy));
  const asked = open.filter((_, index) => firstLife[index]);
  const authorized = asked.map((at) => owned ? Object.freeze({ appId: each.appId, context: each.ownedContext(), ...fixed[at]!, action: policyActionOf(fixed[at]!.action), operation: fixed[at]!.action })
    : freezeMemoryValue({ appId: each.appId, context: each.context, ...fixed[at]!, action: policyActionOf(fixed[at]!.action), operation: fixed[at]!.action }));
  const raw: unknown = asked.length === 0 ? [] : await each.authorizeEach(authorityInput(authorized, owned, each.frozenReadInput));
  // One snapshot of the answer: holes, getters and proxies are read once, then validated.
  const answers: readonly unknown[] = Array.isArray(raw) ? Array.from(raw as readonly unknown[]) : [];
  if (!Array.isArray(raw) || answers.length !== asked.length || answers.some((one) => typeof one !== "boolean")) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "The memory authority must answer each request with one boolean.");
  }
  const granted = asked.flatMap((at, index) => answers[index] === true ? [{ at, input: authorized[index]! }] : []);
  const secondLife = await lifecycleAllowed(each, granted.map(({ at }) => fixed[at]!), granted.map(({ at }) => local[at]!.policy));
  const kept = granted.filter(({ at }, index) => secondLife[index] && proven(at));
  completeMemoryAuthorization(kept.map(({ at }) => local[at]!.policy), kept.map(({ input }) => input), each.assertCurrent,
    () => { for (const { at } of kept) proofs[at]!(); });
  const result: ({ readonly policy: MemoryAccessPolicy | undefined } | undefined)[] = fixed.map(() => undefined);
  for (const { at } of kept) result[at] = Object.freeze({ policy: local[at]!.policy });
  return Object.freeze(result);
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
  // The authority historically sees ordinary JSON objects, including nested
  // Session refs and facts. Preserve that shape once for canonical read batches.
  let readContext: MemoryCallerContext | undefined;
  const ownedContext = () => readContext ??= freezeMemoryValue(context!);
  const authorize = input.authority?.authorize.bind(input.authority);
  const assertCurrent = input.authority?.assertCurrent?.bind(input.authority);
  const frozenReadInput = input.authority?.readInput === "frozen";
  const assertAvailable = (): void => {
    if (authorize === undefined || context === undefined) unavailable();
    if (!input.appId || !context!.consumer?.trim() || !context!.currentScene?.trim()
      || !["management", "task"].includes(context!.purpose)) denied();
    if (input.policy !== undefined && (input.policy.appId !== input.appId
      || !input.policy.taxonomy.scenes.values.some((scene) => scene.id === context!.currentScene))) denied();
  };
  const assertManagement = (): void => { assertAvailable(); if (context!.purpose !== "management") denied(); };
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
  const checkMany = async (requests: readonly MemoryAccessRequest[], committed = false, candidateExpiry?: number, retiring = false, deactivating = false, renewing = false,
    ownedReads?: readonly MemoryReadAccessRequest[]) => {
    assertAvailable();
    const fixed: readonly MemoryAccessRequest[] = ownedReads === undefined
      ? freezeOwnedMemoryValue(copy(requests)) : Object.freeze([...ownedReads]);
    // One synchronous batch shares only successful, immutable classification recipes.
    // Grants, lifetimes, identity checks and all later batches still run independently.
    const readPolicies = new Map<string, ResolvedMemoryPolicy>();
    const policies = fixed.map((request) => localMemoryPolicy(input.policy, context!, request, readPolicies, committed, retiring, deactivating, renewing));
    const assertSessions = captureSessionProofs(fixed, input.captureSession);
    assertSessions();
    // Joint candidate commits disclose own expiry only after the current grant;
    // both actual expiry checks still happen together below before dispatch.
    await checkLifecycles(fixed, policies, committed || candidateExpiry !== undefined, undefined, retiring, deactivating, renewing);
    const authorized = ownedReads === undefined
      ? freezeMemoryValue(fixed.map((request) => ({ appId: input.appId, context: context!, ...request, action: policyActionOf(request.action), operation: request.action })))
      : Object.freeze(fixed.map((request) => Object.freeze({ appId: input.appId, context: ownedContext(), ...request, action: policyActionOf(request.action), operation: request.action })));
    // Only explicitly opted-in owned reads share this frozen snapshot; all other inputs remain independent copies.
    if (fixed.length > 0 && await authorize!(authorityInput(authorized, ownedReads !== undefined, frozenReadInput)) !== true) denied();
    await checkLifecycles(fixed, policies, committed, candidateExpiry, retiring, deactivating, renewing);
    return completeMemoryAuthorization(policies, authorized, assertCurrent, assertSessions);
  };
  const authorizeEach = input.authority?.authorizeEach?.bind(input.authority);
  const checkEach = authorizeEach === undefined ? undefined : async (requests: readonly MemoryReadAccessRequest[], owned = false) => {
    assertAvailable();
    return checkReadEach({ appId: input.appId, context: context!, policy: input.policy, authorizeEach,
      frozenReadInput, ownedContext, assertCurrent, captureSession: input.captureSession, now: input.now, checkSessionStates }, requests, owned);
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
    ...queryPermissions(input.appId, context, input.authority, assertAvailable, assertManagement),
    prepareNew(meta: MemoryMeta): MemoryMeta {
      assertAvailable();
      if (input.policy === undefined) unavailable();
      const classified = input.policy!.validateClassification({ ...(meta.kind === undefined ? {} : { kind: meta.kind }), ...(meta.classification === undefined ? {} : { classification: meta.classification }) }, "write");
      const retention = input.policy!.taxonomy.lifecycles.values.find((one) => one.id === classified.classification.lifecycle)!.retention;
      if (meta.sessionRef !== undefined && meta.sessionRef.id !== context!.sessionRef?.id) denied();
      if (retention === "session" && context!.sessionRef === undefined) denied();
      return Object.freeze(copy({ ...meta, ...classified,
        ...(retention === "session" ? { sessionRef: context!.sessionRef } : {}) }));
    },
    prepareAdoption(meta: MemoryMeta): MemoryMeta {
      assertManagement();
      if (input.policy === undefined) unavailable();
      const classified = input.policy!.validateClassification({ ...(meta.kind === undefined ? {} : { kind: meta.kind }), ...(meta.classification === undefined ? {} : { classification: meta.classification }) }, "existing");
      const retention = input.policy!.taxonomy.lifecycles.values.find((one) => one.id === classified.classification.lifecycle)!.retention;
      if ((retention === "expiry" && meta.expiresAtMs === undefined) || (retention === "session" && meta.sessionRef === undefined)) denied();
      return Object.freeze(copy({ ...meta, ...classified }));
    },
    check: async (request: MemoryAccessRequest) => (await checkMany([request])).policies[0],
    checkCurrent: async (requests: readonly MemoryAccessRequest[], options?: { readonly deactivating?: boolean; readonly committed?: boolean; readonly renewing?: boolean }) =>
      (await checkMany(requests, options?.committed, undefined, false, options?.deactivating, options?.renewing)).assertCurrent,
    checkDeactivation: async (request: MemoryAccessRequest) => (await checkMany([request], false, undefined, false, true)).policies[0],
    checkCommitted: async (request: MemoryAccessRequest) => (await checkMany([request], true)).policies[0],
    checkCandidateCommit: async (request: MemoryAccessRequest, candidate: MemoryAccessRequest, expiresAtMs?: number) => {
      if (!["accept", "promote"].includes(request.action) || request.action !== candidate.action
        || request.target.ref.kind !== "memory" || candidate.target.ref.kind !== "memory-candidate") denied();
      return (await checkMany([request, candidate], false, expiresAtMs)).assertCurrent;
    },
    checkMany: async (requests: readonly MemoryAccessRequest[]) => (await checkMany(requests)).policies,
    checkReadBatch: async (requests: readonly MemoryReadAccessRequest[]) => (await checkMany(requests, false, undefined, false, false, false, requests)).policies,
    checkRetainedReads: async (requests: readonly MemoryAccessRequest[]) => { await checkMany(requests, false, undefined, true); },
    ...(checkEach === undefined ? {} : { checkEach }),
  });
}

/** Undefined access is deliberately closed, including empty reads and replay receipts. */
export const CLOSED_MEMORY_ACCESS: MemoryAccess = Object.freeze({
  contentLimits: DEFAULT_MEMORY_CONTENT_LIMITS,
  formationLimits: DEFAULT_MEMORY_FORMATION_LIMITS,
  context: undefined, readAction: "read", assertAvailable: unavailable, assertManagement: unavailable,
  management: Object.freeze({ binding: "unavailable", limits: DEFAULT_MEMORY_POLICY_LIMITS }),
  authorizePurgeInspection: async () => unavailable(),
  prepareNew: unavailable, prepareAdoption: unavailable, readPlan: unavailable, authorizeRecall: async () => unavailable(), authorizeManagement: async () => unavailable(), authorizeAdoption: async () => unavailable(),
  check: async () => unavailable(), checkCurrent: async () => unavailable(), checkDeactivation: async () => unavailable(), checkCommitted: async () => unavailable(), checkCandidateCommit: async () => unavailable(), checkMany: async () => unavailable(), checkReadBatch: async () => unavailable(), checkRetainedReads: async () => unavailable(),
});

type MemoryTargetEntry = {
  readonly ref: MemoryAccessTarget["ref"]; readonly version: number; readonly scope: MemoryScope; readonly owner: string;
  readonly meta: MemoryMeta; readonly createdAtMs: number; readonly tombstoned?: boolean; readonly paused?: unknown; readonly disabled?: unknown;
  readonly key?: MemoryBusinessKey;
};

export function memoryAccessTarget(entry: MemoryTargetEntry,
  deletedIdentity?: Pick<MemoryMeta, "namespace" | "kind" | "classification" | "sessionRef">): MemoryAccessTarget {
  return copy(projectMemoryAccessTarget(entry, deletedIdentity));
}

/** Already validated canonical read data; no protocol fingerprint is being formed. */
export function memoryReadAccessTarget(entry: MemoryTargetEntry): MemoryAccessTarget {
  return freezeMemoryValue(projectMemoryAccessTarget(entry));
}

function projectMemoryAccessTarget(entry: MemoryTargetEntry,
  deletedIdentity?: Pick<MemoryMeta, "namespace" | "kind" | "classification" | "sessionRef">): MemoryAccessTarget {
  const meta: MemoryMeta = entry.tombstoned ? deletedIdentity ?? {} : entry.meta;
  return { ref: entry.ref, version: entry.version, scope: entry.scope, owner: entry.owner,
    key: entry.key,
    namespace: meta.namespace, kind: meta.kind, classification: meta.classification, sessionRef: meta.sessionRef,
    source: meta.source, basis: meta.basis, approvedBy: meta.approvedBy, createdAtMs: entry.createdAtMs,
    expiresAtMs: meta.expiresAtMs,
    appliesWhen: meta.appliesWhen === undefined ? undefined : { plugins: meta.appliesWhen.plugins, objectKinds: meta.appliesWhen.objectKinds,
      objects: meta.appliesWhen.objects, goals: meta.appliesWhen.goals, fromMs: meta.appliesWhen.fromMs, untilMs: meta.appliesWhen.untilMs },
    paused: entry.paused !== undefined, disabled: entry.disabled !== undefined, tombstoned: entry.tombstoned ?? false,
    identityKnown: !entry.tombstoned || deletedIdentity !== undefined } as MemoryAccessTarget;
}
