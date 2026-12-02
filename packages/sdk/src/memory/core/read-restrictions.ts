import { createPrologueError } from "../../kernel/core/index.js";
import type { MemoryScope } from "./memory-record.js";
import type { MemoryClassification, MemoryClassFilter } from "./policy.js";

/**
 * One narrowing-only read preference an App decision may carry, in the SDK policy vocabulary. It covers the entries
 * that match every dimension it lists (a restriction listing none covers every entry) and can only take reads away:
 * `none` never reads them, `explicit` reads them only when the operation names the entry (and, for task reads, in the
 * `explicit` read mode). It never grants a read the SDK policy matrix refuses.
 */
export interface MemoryReadRestriction extends MemoryClassFilter {
  /**
   * The scopes and owners whose entries it covers. Absent: entries in every scope of the operation. One operation can
   * span several scopes (a Run's opening recall reads a person's and a project's memory together), so each space can
   * carry its own restrictions in the one answer.
   */
  readonly scopes?: readonly { readonly scope: MemoryScope; readonly owner: string }[];
  /** The entry's App source (`MemoryMeta.source`); an entry without a source never matches a source list. */
  readonly sources?: readonly string[];
  readonly read: "none" | "explicit";
}

/** What a restriction is compared with: the entry's canonical identity, never its body. */
export interface MemoryRestrictionTarget {
  readonly ref: { readonly id: string };
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly kind?: string;
  readonly classification?: MemoryClassification;
  readonly source?: string;
}

const denied = (): never => { throw createPrologueError("MEMORY_SCOPE_DENIED", "That memory operation is not authorized in this context."); };
const plainObject = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === "object"
  && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null);
function strings(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) denied();
  return Object.freeze([...value as string[]]);
}
/** A listed scope the SDK does not know would cover nothing, so it is malformed rather than silently narrower. */
function scopes(value: unknown): NonNullable<MemoryReadRestriction["scopes"]> {
  if (!Array.isArray(value)) denied();
  return Object.freeze(Array.from(value as readonly unknown[], (item) => {
    if (!plainObject(item) || !["user", "app", "character", "session", "project"].includes(item.scope as string)
      || typeof item.owner !== "string" || !item.owner.trim()) denied();
    const one = item as Readonly<Record<string, unknown>>;
    return Object.freeze({ scope: one.scope as MemoryScope, owner: one.owner as string });
  }));
}

/**
 * Snapshot an App decision's restrictions for one operation. Malformed restrictions refuse that operation
 * (MEMORY_SCOPE_DENIED). Unknown keys are dropped: a restriction without them covers more entries, never fewer reads.
 */
export function freezeReadRestrictions(value: unknown): readonly MemoryReadRestriction[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) denied();
  // Array.from visits holes as undefined, so a sparse array is malformed rather than silently shorter.
  return Object.freeze(Array.from(value as readonly unknown[], (item): MemoryReadRestriction => {
    if (!plainObject(item) || (item.read !== "none" && item.read !== "explicit")) denied();
    const one = item as Readonly<Record<string, unknown>>;
    const list = (key: "scenes" | "kinds" | "lifecycles" | "sources") => one[key] === undefined ? {} : { [key]: strings(one[key]) };
    let extra: Record<string, readonly string[]> | undefined;
    if (one.extra !== undefined) {
      if (!plainObject(one.extra)) denied();
      extra = Object.fromEntries(Object.entries(one.extra as Readonly<Record<string, unknown>>).map(([key, values]) => [key, strings(values)]));
    }
    return Object.freeze({ read: one.read as MemoryReadRestriction["read"], ...(one.scopes === undefined ? {} : { scopes: scopes(one.scopes) }),
      ...list("scenes"), ...list("kinds"), ...list("lifecycles"), ...list("sources"), ...(extra === undefined ? {} : { extra: Object.freeze(extra) }) });
  }));
}

/** Missing classification cannot prove a restriction irrelevant, so it matches; a listed dimension otherwise must overlap. */
function covers(restriction: MemoryReadRestriction, target: MemoryRestrictionTarget): boolean {
  if (restriction.scopes !== undefined && !restriction.scopes.some((one) => one.scope === target.scope && one.owner === target.owner)) return false;
  const classification = target.classification;
  const some = (allowed: readonly string[] | undefined, values: readonly string[] | undefined) =>
    allowed === undefined || values === undefined || values.some((value) => allowed.includes(value));
  if (!some(restriction.kinds, target.kind === undefined ? undefined : [target.kind])) return false;
  if (restriction.sources !== undefined && (target.source === undefined || !restriction.sources.includes(target.source))) return false;
  if (classification === undefined) return true;
  if (!some(restriction.scenes, classification.scenes) || !some(restriction.lifecycles, [classification.lifecycle])) return false;
  return Object.entries(restriction.extra ?? {}).every(([key, allowed]) => {
    const selected = Object.hasOwn(classification.extra ?? {}, key) ? classification.extra![key] : undefined;
    return selected !== undefined && (typeof selected === "string" ? [selected] : selected).some((value) => allowed.includes(value));
  });
}

/**
 * Whether the operation's restrictions still let this one read of this entry through, on top of the SDK's own rules
 * (which have already passed). `named` means the operation names this entry.
 */
export function readRestrictionsAllow(restrictions: readonly MemoryReadRestriction[] | undefined,
  read: { readonly action: "read" | "manage-read"; readonly readMode?: string; readonly named: boolean }, target: MemoryRestrictionTarget): boolean {
  return (restrictions ?? []).every((restriction) => !covers(restriction, target)
    || (restriction.read === "explicit" && read.named && (read.action !== "read" || read.readMode === "explicit")));
}
