import type { OwnerScope } from "../../../kernel/identity.js";

export type AgentStartRequestedModuleId =
  | "artifact"
  | "character"
  | "mcp"
  | "memory"
  | "permissions"
  | "skill"
  | "tool";

export interface CapabilityResolverPort {
  resolveAssembly(input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    requested: readonly AgentStartRequestedModuleId[];
    signal?: AbortSignal;
  }>): Promise<
    | Readonly<{
        status: "ready";
        availability: readonly Readonly<{
          module: AgentStartRequestedModuleId;
          state: "assembled" | "unavailable";
        }>[];
      }>
    | Readonly<{ status: "timeout" }>
    | Readonly<{ status: "cancelled" }>
  >;
}
