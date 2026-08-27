import type { OwnerScope } from "../../../kernel/identity.js";
import type { AgentPermissionProfileRequest } from "../domain/start-input.js";

export interface PolicyResolverPort {
  resolveSource(input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    permissionProfile: AgentPermissionProfileRequest;
    signal?: AbortSignal;
  }>): Promise<
    | Readonly<{ status: "selected"; permissionProfile: AgentPermissionProfileRequest }>
    | Readonly<{ status: "timeout" }>
    | Readonly<{ status: "cancelled" }>
  >;
}
