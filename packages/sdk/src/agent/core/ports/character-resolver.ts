import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";

export interface CharacterResolverPort {
  resolveSource(input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    characterRef: ExactRef<"character">;
    signal?: AbortSignal;
  }>): Promise<
    | Readonly<{ status: "selected"; ref: ExactRef<"character"> }>
    | Readonly<{
        status: "stale";
        ref: ExactRef<"character">;
        reasonCode: "ref_not_found" | "ref_stale" | "ref_disabled";
      }>
    | Readonly<{ status: "timeout" }>
    | Readonly<{ status: "cancelled" }>
  >;
}
