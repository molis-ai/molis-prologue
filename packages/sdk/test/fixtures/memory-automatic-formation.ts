import type {
  MemoryAuthority,
  MemoryAuthorizationRequest,
  MemoryPolicyAction,
  MemoryPolicyConfig,
  MemoryScope,
} from "../../src/index.js";

/** Explicit grants for these tests; the caller must name every owner and permitted action. */
export function memoryFixture(
  appId: string,
  scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[],
  actions: readonly MemoryPolicyAction[],
) {
  const context = { consumer: "test-person", currentScene: "coding", purpose: "management" } as const;
  const authorizations: MemoryAuthorizationRequest[] = [];
  const memoryAuthority: MemoryAuthority = {
    defaultContext: context,
    async authorizeManagement(request) {
      return { allowed: request.appId === appId && request.context.currentScene === "coding"
        && request.context.purpose === "management" && request.context.consumer === "test-person"
        && request.filter.namespace === undefined && actions.includes("manage-read")
        && scopes.some((scope) => scope.scope === request.scope && scope.owner === request.owner) };
    },
    async authorizeRecall(request) {
      return { allowed: request.appId === appId && request.context.currentScene === "coding"
        && (request.context.purpose === "management" ? request.context.consumer === "test-person" : request.context.consumer === "test-agent")
        && request.filter.namespace === undefined && actions.includes("read")
        && request.scopes.every((target) => scopes.some((scope) => scope.scope === target.scope && scope.owner === target.owner)) };
    },
    async authorize(requests) {
      authorizations.push(...requests);
      return requests.every((request) => request.appId === appId
        && request.context.currentScene === "coding"
        && (request.context.purpose === "management"
          ? request.context.consumer === "test-person"
          : request.context.consumer === "test-agent" && request.action === "read")
        && request.target.namespace === undefined
        && scopes.some((scope) => scope.scope === request.target.scope && scope.owner === request.target.owner)
        && actions.includes(request.action));
    },
  };
  const policy: MemoryPolicyConfig = {
    version: 1,
    preset: "manual",
    taxonomy: {
      version: 1,
      scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
      kinds: { values: [{ id: "convention", label: "Convention" }], default: "convention" },
      lifecycles: {
        values: [{ id: "long-term", label: "Long term", retention: "persistent" }],
        default: "long-term",
      },
    },
    matrix: { default: { actions, formation: [], read: { modes: ["explicit", "task"] } } },
  };
  return {
    config: { memory: policy },
    memoryAuthority,
    binding: { appId, context, authority: memoryAuthority, policy },
    authorizations,
  };
}
