import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import type { MemoryAccess, MemoryAccessTarget, MemoryCallerContext } from "./access.js";
import { snapshotMemoryContent } from "./content.js";
import { freezeMemoryValue, type MemoryScope } from "./memory-record.js";

/** App-owned event identity. A new job, chunk or version is not a new event. */
export interface MemorySourceRef {
  readonly eventId: string;
  readonly version: string;
}
export interface MemorySourceIdentity extends MemorySourceRef {
  readonly speaker: Readonly<{ kind: "person" | "app" | "model" | "tool"; id: string }>;
  readonly derivation: "original" | "derived";
  readonly occurredAtMs: number;
  /** Association only: the source owner decides whether it is a correction. */
  readonly about?: MemorySourceRef;
}
export interface MemorySourceSnapshot extends MemorySourceIdentity { readonly text: string }
export interface MemorySourceRequest {
  readonly appId: string;
  readonly context: MemoryCallerContext;
  readonly target: MemoryAccessTarget;
  readonly signal?: AbortSignal;
}
export interface MemorySourcePort {
  /** Return complete, bounded originals for precisely these authorized references. */
  resolve(request: MemorySourceRequest & { readonly refs: readonly MemorySourceRef[] }): Promise<readonly MemorySourceSnapshot[]>;
  /** Current exact versions, withdrawal, Run cancellation, formation switches and forget suppression. */
  check(request: MemorySourceRequest & { readonly identities: readonly MemorySourceIdentity[] }): Promise<boolean>;
}

function invalid(): never { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory source is not current or cannot be verified."); }
function sourceText(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
export function assertMemorySourceRefs(refs: readonly MemorySourceRef[]): void {
  if (!Array.isArray(refs) || refs.length === 0) invalid();
  const events = new Set<string>();
  for (const ref of refs) {
    if (ref === null || typeof ref !== "object" || Object.keys(ref).some((key) => key !== "eventId" && key !== "version")
      || !sourceText(ref.eventId) || !sourceText(ref.version) || events.has(ref.eventId)) invalid();
    events.add(ref.eventId);
  }
}
export function assertMemorySourceIdentities(sources: readonly MemorySourceIdentity[]): void {
  if (!Array.isArray(sources) || sources.some((source) => source === null || typeof source !== "object")) invalid();
  assertMemorySourceRefs(sources.map(({ eventId, version }) => ({ eventId, version })));
  for (const source of sources) {
    if (Object.keys(source).some((key) => !["eventId", "version", "speaker", "derivation", "occurredAtMs", "about"].includes(key))
      || source.speaker === null || typeof source.speaker !== "object"
      || Object.keys(source.speaker).some((key) => key !== "kind" && key !== "id")
      || !["person", "app", "model", "tool"].includes(source.speaker.kind) || !sourceText(source.speaker.id)
      || !["original", "derived"].includes(source.derivation) || !Number.isFinite(source.occurredAtMs)) invalid();
    if (source.about !== undefined) assertMemorySourceRefs([source.about]);
  }
}

/** Short storage address; the candidate record also checks the complete creation input. */
export async function candidateCreationId(identity: { appId: string; scope: MemoryScope; owner: string; operationId: string }): Promise<string> {
  const tuple = stableStringify(["memory-candidate-create", 1, identity.appId, identity.scope, identity.owner, identity.operationId]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tuple)));
  return `proposal1.${btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

/** Cancellation closes this use of the source Port; late replies cannot start writes. */
async function sourceWait<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const check = (): void => { if (signal?.aborted) throw createPrologueError("CANCELLED", "That memory source verification was cancelled; earlier commits are unchanged."); };
  check();
  if (signal === undefined) return work();
  let abort: () => void = () => undefined;
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => { try { check(); } catch (error) { reject(error); } };
    signal.addEventListener("abort", abort, { once: true });
  });
  try { const result = await Promise.race([work(), cancelled]); check(); return result; }
  finally { signal.removeEventListener("abort", abort); }
}

/** Source facts stay with the App; this gate only resolves and checks their immutable projection. */
export class CandidateSources {
  constructor(private readonly appId: string, private readonly access: MemoryAccess, private readonly port?: MemorySourcePort) {}
  private request(target: MemoryAccessTarget, signal?: AbortSignal): MemorySourceRequest {
    this.access.assertAvailable();
    if (this.port === undefined || !this.appId.trim()) {
      throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Source-bound memory candidates need a trusted source Port.");
    }
    const data = snapshotMemoryContent({ appId: this.appId, context: this.access.context!, target }, this.access.contentLimits);
    return { ...freezeMemoryValue(data), ...(signal === undefined ? {} : { signal }) };
  }
  async resolve(target: MemoryAccessTarget, refs: readonly MemorySourceRef[], signal?: AbortSignal): Promise<readonly MemorySourceIdentity[]> {
    return (await this.materials(target, refs, signal)).map(({ text: _text, ...identity }) => identity);
  }
  /** The same source decoder supplies ephemeral originals to extraction; only identities persist. */
  async materials(target: MemoryAccessTarget, refs: readonly MemorySourceRef[], signal?: AbortSignal): Promise<readonly MemorySourceSnapshot[]> {
    assertMemorySourceRefs(refs);
    const request = this.request(target, signal);
    const snapshots = snapshotMemoryContent(await sourceWait(() => this.port!.resolve({ ...request,
      refs: freezeMemoryValue(snapshotMemoryContent(refs, this.access.contentLimits)) }), signal), this.access.contentLimits);
    if (!Array.isArray(snapshots) || snapshots.length !== refs.length) invalid();
    const identities = snapshots.map((source) => {
      if (source === null || typeof source !== "object" || typeof source.text !== "string" || !source.text.trim()) invalid();
      const { text: _text, ...identity } = source;
      return identity;
    });
    assertMemorySourceIdentities(identities);
    const expected = new Map(refs.map((ref) => [ref.eventId, ref.version]));
    if (identities.some((source) => expected.get(source.eventId) !== source.version)) invalid();
    // Preserve the request's order, not an adapter's incidental iteration order.
    return freezeMemoryValue(refs.map((ref) => snapshots.find((source) => source.eventId === ref.eventId)!));
  }
  async check(target: MemoryAccessTarget, identities: readonly MemorySourceIdentity[] | undefined, signal?: AbortSignal): Promise<void> {
    if (identities === undefined) return;
    const request = this.request(target, signal);
    const fixed = freezeMemoryValue(snapshotMemoryContent(identities, this.access.contentLimits));
    assertMemorySourceIdentities(fixed);
    if (await sourceWait(() => this.port!.check({ ...request, identities: fixed }), signal) !== true) invalid();
  }
}
