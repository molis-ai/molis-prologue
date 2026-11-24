import { createPrologueError, fingerprintText, stableStringify } from "../../kernel/core/index.js";
import type { ModelMessage } from "../../model/core/index.js";

/**
 * Input to prepare a strictly read-only, KV-cache-prefix-sharing fork.
 *
 * Sibling forks created from the same parent keep identical Static `system` messages and
 * deterministically sorted read-only `tools[]`, placing fork-specific directives into the
 * uncached Dynamic `system` zone (`zone: "dynamic"`, `trust: "instruction"`) and the fork
 * task at the trailing `user` message.
 */
export interface CacheSafeForkInput {
  /** Parent's frozen Static `system` texts (shared verbatim across sibling forks). */
  readonly staticSystem: readonly string[];
  /** Optional shared user conversation prefix messages before the fork diverges (pass system instructions via `staticSystem`/`dynamicNotes` and prior assistant turns via Session `history: "session"`). */
  readonly sharedPrefix?: readonly { readonly role: "user"; readonly text: string }[];
  /** Fork-specific directives placed in the Dynamic `system` zone (never mutates Static cache prefix). */
  readonly dynamicNotes?: readonly string[];
  /** Fork-specific user task appended at the tail. */
  readonly instruction: string;
  /**
   * Candidate tools for the fork with their declared `effectKind`.
   * Every tool MUST be `"safe-read"`; any mutating or non-read tool fails synchronously with `SUBAGENT_ESCALATION`.
   */
  readonly tools: readonly { readonly name: string; readonly effectKind: string }[];
  /** Optional parent tool allowlist to intersect against (only narrows). */
  readonly parentTools?: readonly string[];
}

/** Frozen, read-only fork recipe ready for `startAgentRun` or parallel sibling dispatch. */
export interface CacheSafeForkPlan {
  readonly messages: readonly ModelMessage[];
  readonly toolNames: readonly string[];
  readonly mode: "plan";
  readonly sandbox: "read-only";
  readonly network: { readonly model: true; readonly web: false };
  /** Stable FNV-1a hash of `[staticSystem, sharedPrefix, toolNames]` — identical across sibling forks. */
  readonly staticPrefixHash: string;
}

/**
 * Hard boundary for read-only cache-safe forks: every requested tool must be `"safe-read"`.
 * Throws `SUBAGENT_ESCALATION` synchronously with zero side effects if any tool can mutate state.
 */
export function assertCacheSafeForkTools(
  tools: readonly { readonly name: string; readonly effectKind: string }[],
): void {
  const disallowed = tools
    .filter((tool) => tool.effectKind !== "safe-read")
    .map((tool) => `${tool.name} (${tool.effectKind})`);
  if (disallowed.length > 0) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      `A cache-safe fork is strictly read-only; non-safe-read tools are forbidden: ${disallowed.join(", ")}.`,
    );
  }
}

/**
 * Prepare a strictly read-only, KV-cache-safe fork plan.
 *
 * Guarantees:
 * - Zero mutating tools (`effectKind === "safe-read"` only), `mode: "plan"`, `sandbox: "read-only"`, `network.web: false`.
 * - Deterministic `toolNames` ordering and byte-identical Static `system` prefix across parallel sibling forks.
 * - Fork-specific system notes are placed in `zone: "dynamic"` (`trust: "instruction"`), never busting the Static cache block.
 */
export function prepareCacheSafeFork(input: CacheSafeForkInput): CacheSafeForkPlan {
  if (typeof input.instruction !== "string" || input.instruction.trim().length < 1) {
    throw createPrologueError("AGENT_START_INVALID", "A cache-safe fork requires a non-empty user instruction.");
  }
  assertCacheSafeForkTools(input.tools);
  const parentSet = input.parentTools === undefined ? undefined : new Set(input.parentTools);
  const uniqueNames = new Set<string>();
  for (const tool of input.tools) {
    if (parentSet === undefined || parentSet.has(tool.name)) {
      uniqueNames.add(tool.name);
    }
  }
  const toolNames = Object.freeze([...uniqueNames].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  const sharedPrefix = (input.sharedPrefix ?? []).map((message): ModelMessage => {
    if (message === null || typeof message !== "object" || message.role !== "user" || typeof message.text !== "string") {
      throw createPrologueError(
        "AGENT_START_INVALID",
        'Cache-safe fork sharedPrefix entries must have role "user" and string text; pass system instructions via staticSystem/dynamicNotes and prior assistant turns via Session history.',
      );
    }
    return Object.freeze({ role: "user" as const, text: message.text });
  });
  const messages: ModelMessage[] = [
    ...input.staticSystem.map((text): ModelMessage => Object.freeze({ role: "system", zone: "static", text })),
    ...(input.dynamicNotes ?? []).map((text): ModelMessage => Object.freeze({ role: "system", zone: "dynamic", text })),
    ...sharedPrefix,
    Object.freeze({ role: "user" as const, text: input.instruction }),
  ];
  const staticPrefixHash = fingerprintText(
    stableStringify([input.staticSystem, sharedPrefix.map((message) => message.text), toolNames]),
  );
  return Object.freeze({
    messages: Object.freeze(messages),
    toolNames,
    mode: "plan" as const,
    sandbox: "read-only" as const,
    network: Object.freeze({ model: true as const, web: false as const }),
    staticPrefixHash,
  });
}
