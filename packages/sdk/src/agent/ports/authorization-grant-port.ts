import type { AuthorizationGrantSnapshotV1 } from "../domain/authorization-grant-intent.js";

export type { AuthorizationGrantSnapshotV1 } from "../domain/authorization-grant-intent.js";

export type AuthorizationGrantOperationV1 = "issue" | "inspect" | "revoke";

export interface AuthorizationGrantPort {
  issue(input: unknown): Promise<AuthorizationGrantSnapshotV1>;
  inspect(input: unknown): Promise<AuthorizationGrantSnapshotV1>;
  revoke(input: unknown): Promise<AuthorizationGrantSnapshotV1>;
}
