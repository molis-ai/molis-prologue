import { createPrologueError, fingerprintText, stableStringify } from "../../kernel/core/index.js";
import type { ModelMessage } from "../../model/core/index.js";

/**
 * Input to prepare a read-only, KV-cache-prefix-sharing fork.
 *
 * Sibling forks created from the same parent keep identical Static `system` messages and
 * deterministically sorted read-only `tools[]`, placing fork-specific directives into the
 * uncached Dynamic `system` zone (`zone: "dynamic"`, `trust: "instruction"`) and the fork
 * task at the trailing `user` message.
 */
export interface CacheSafeForkInput {
  /** Parent's frozen Static `system` texts (shared verbatim across sibling forks). */
  readonly staticSystem: readonly string[];
  /**
   * Optional shared conversation prefix before the fork diverges: committed `user` and `assistant` turns, in order
   * (pass system instructions via `staticSystem` / `dynamicNotes`).
   */
  readonly sharedPrefix?: readonly { readonly role: "user" | "assistant"; readonly text: string }[];
  /** Fork-specific directives placed in the Dynamic `system` zone (never mutates Static cache prefix). */
  readonly dynamicNotes?: readonly string[];
  /** Fork-specific user task appended at the tail. */
  readonly instruction: string;
  /** Candidate tools for the fork with their declared `effectKind`. Only the `"read"` ones are kept; the rest are left out. */
  readonly tools: readonly { readonly name: string; readonly effectKind: string }[];
  /** Optional parent tool allowlist to intersect against (only narrows). */
  readonly parentTools?: readonly string[];
  /** Whether the parent may read the web. Reading the web is a read, so the fork keeps it when the parent has it. */
  readonly web?: boolean;
}

/** Frozen, read-only fork recipe ready for `startAgentRun` or parallel sibling dispatch. */
export interface CacheSafeForkPlan {
  readonly messages: readonly ModelMessage[];
  readonly toolNames: readonly string[];
  readonly mode: "plan";
  readonly sandbox: "read-only";
  readonly network: { readonly model: true; readonly web: boolean };
  /** Stable FNV-1a hash of `[staticSystem, sharedPrefix, toolNames]` — identical across sibling forks. */
  readonly staticPrefixHash: string;
}

/**
 * The read-only part of a fork's candidate tools, sorted: what a cache-safe fork may hold. A non-read tool is left out
 * rather than failing the fork — asking for more than a read-only fork can have is ordinary, it just does not get it.
 */
export function readOnlyForkTools(tools: readonly { readonly name: string; readonly effectKind: string }[]): readonly string[] {
  return [...new Set(tools.filter((tool) => tool.effectKind === "read").map((tool) => tool.name))]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Prepare a read-only, KV-cache-safe fork plan.
 *
 * Guarantees:
 * - Only `effectKind === "read"` tools (others are filtered out), `mode: "plan"`, `sandbox: "read-only"`; web only when
 *   the parent has it.
 * - Deterministic `toolNames` ordering and byte-identical Static `system` prefix across parallel sibling forks.
 * - Fork-specific system notes are placed in `zone: "dynamic"` (`trust: "instruction"`), never busting the Static cache block.
 */
export function prepareCacheSafeFork(input: CacheSafeForkInput): CacheSafeForkPlan {
  if (typeof input.instruction !== "string" || input.instruction.trim().length < 1) {
    throw createPrologueError("AGENT_START_INVALID", "A cache-safe fork requires a non-empty user instruction.");
  }
  const parentSet = input.parentTools === undefined ? undefined : new Set(input.parentTools);
  const toolNames = Object.freeze(
    readOnlyForkTools(input.tools).filter((name) => parentSet === undefined || parentSet.has(name)),
  );
  const sharedPrefix = (input.sharedPrefix ?? []).map((message): ModelMessage => {
    if (message === null || typeof message !== "object" || (message.role !== "user" && message.role !== "assistant")
      || typeof message.text !== "string") {
      throw createPrologueError(
        "AGENT_START_INVALID",
        'Cache-safe fork sharedPrefix entries must have role "user" or "assistant" and string text; pass system instructions via staticSystem/dynamicNotes.',
      );
    }
    return Object.freeze({ role: message.role, text: message.text });
  });
  const messages: ModelMessage[] = [
    ...input.staticSystem.map((text): ModelMessage => Object.freeze({ role: "system", zone: "static", text })),
    ...(input.dynamicNotes ?? []).map((text): ModelMessage => Object.freeze({ role: "system", zone: "dynamic", text })),
    ...sharedPrefix,
    Object.freeze({ role: "user" as const, text: input.instruction }),
  ];
  const staticPrefixHash = fingerprintText(
    stableStringify([input.staticSystem, sharedPrefix.map((message) => [message.role, message.text]), toolNames]),
  );
  return Object.freeze({
    messages: Object.freeze(messages),
    toolNames,
    mode: "plan" as const,
    sandbox: "read-only" as const,
    network: Object.freeze({ model: true as const, web: input.web === true }),
    staticPrefixHash,
  });
}
