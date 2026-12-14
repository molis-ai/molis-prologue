import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { pathSegments, type EffectChain, type EffectProposal, type EffectScopeAuthority, type PolicyRule } from "../../effect-policy/core/index.js";

/**
 * Trusted App authority for one Run (on its authorized root, when it has one). Its subagents inherit it as far as their
 * own tools go, the path grant only on the same root; it never reaches another Run or Session otherwise.
 */
export interface AgentRunGrants {
  readonly toolNames: readonly string[];
  /**
   * Directories inside the run's root where writes are pre-approved: `"."` (the whole root) or any relative
   * subdirectory such as `"src/app"`. Absolute paths, `..`, backslashes and drive letters are refused; only with a root.
   * The hard-sensitive floor (`.git`, `.env`, keys...) still refuses writes under any grant.
   */
  readonly paths: readonly string[];
}

/** `./src//app/` becomes `src/app`; the root itself is `"."`. `undefined` when the path is not relative or leaves the root. */
function normalizedGrantPath(path: unknown): string | undefined {
  if (typeof path !== "string" || path.length === 0 || path.startsWith("/") || path.includes("\\") || /^[A-Za-z]:/.test(path)) return undefined;
  const segments = path.split("/").filter((one) => one.length > 0 && one !== ".");
  if (segments.includes("..")) return undefined;
  return segments.length === 0 ? "." : segments.join("/");
}

export function freezeAgentGrants(input: AgentRunGrants | undefined): AgentRunGrants | undefined {
  if (input === undefined) return undefined;
  const paths = Array.isArray(input.paths) ? input.paths.map(normalizedGrantPath) : undefined;
  if (!Array.isArray(input.toolNames) || paths === undefined ||
      input.toolNames.some((name) => typeof name !== "string" || name.length === 0) ||
      paths.some((path) => path === undefined)) {
    throw createPrologueError("AGENT_START_INVALID", "Run grants require explicit tool names and relative paths inside the authorized root.");
  }
  return Object.freeze({ toolNames: Object.freeze([...input.toolNames]), paths: Object.freeze([...new Set(paths as string[])]) });
}

/** A private facade over the same effect ledger. Origin strings cannot create this authority. */
export function bindAgentEffects(input: {
  readonly effects: EffectChain;
  readonly grants: AgentRunGrants | undefined;
  readonly restrictions?: readonly PolicyRule[];
  readonly session: ExactRef<"session">;
  /** Absent for a run without a root: then the grants hold tool names only (admission refuses path grants there). */
  readonly root?: ExactRef<"authorized-root">;
  readonly runId: () => string | undefined;
  readonly scopes: WeakMap<object, EffectScopeAuthority>;
}): { readonly effects: EffectChain; readonly revoke: () => void } {
  let active = true;
  let scope: EffectScopeAuthority | undefined;
  const rules: readonly PolicyRule[] = Object.freeze([
    ...(input.restrictions ?? []),
    ...(input.grants?.toolNames ?? []).map((name): PolicyRule => Object.freeze({ source: "runtime", effect: "allow", standing: true, match: Object.freeze({ what: "tool", name }) })),
    ...(input.grants?.paths ?? []).map((path): PolicyRule => Object.freeze({ source: "runtime", effect: "allow", standing: true, kinds: Object.freeze(["local_write"] as const), match: Object.freeze({ what: "path", under: Object.freeze([...pathSegments(path)]) }) })),
  ]);
  const authority = (): EffectScopeAuthority => {
    const run = input.runId();
    if (!active || run === undefined) throw createPrologueError("EFFECT_NOT_AUTHORIZED", "This Run's trusted grants are no longer active.");
    scope ??= Object.freeze({
      id: JSON.stringify({ session: input.session, run, ...(input.root === undefined ? {} : { root: input.root }) }), rules, active: () => active,
    });
    return scope;
  };
  const sealed = (proposal: EffectProposal): EffectProposal => {
    const held = authority();
    const copied = structuredClone(proposal);
    const subject = copied.subject;
    if (subject.what === "path" && subject.segments.some((part) => part === ".." || part.includes("/") || part.includes("\\"))) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "A scoped path must remain inside its authorized root.");
    }
    const result: EffectProposal = { ...copied,
      origin: { ...copied.origin, session: input.session.id, run: input.runId()! },
      inputFingerprint: `@run-scope:${JSON.stringify([held.id, copied.kind, copied.subject, copied.escalation === true, copied.inputFingerprint])}`,
    };
    input.scopes.set(result, held);
    return result;
  };
  const effects = Object.freeze<EffectChain>({ ...input.effects,
    evaluate: (proposal: EffectProposal) => input.effects.evaluate(sealed(proposal)),
    restriction: (proposal: EffectProposal) => input.effects.restriction(sealed(proposal)),
    prepare: (proposal, now, restrict, assertCurrent, review) => input.effects.prepare(
      sealed(proposal), now, restrict, assertCurrent && (() => { authority(); return assertCurrent(); }), review,
    ),
    dispatch: (ref, request) => {
      const held = authority();
      const bound = { ...request, recheck: async (effect: Parameters<typeof request.recheck>[0]) => active && await request.recheck(effect) };
      input.scopes.set(bound, held);
      return input.effects.dispatch(ref, bound);
    },
  });
  return { effects, revoke: () => { active = false; } };
}
