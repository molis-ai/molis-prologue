import type { M3AuthorizedRootHandleV1 } from "../domain/m3-authorized-root.js";

export type M3AuthorizedRootErrorCodeV1 = "ROOT_INPUT_INVALID" | "COMMAND_INTENT_INVALID";

export type M3AuthorizedRootResultV1 =
  | Readonly<{ status: "ok"; handle: M3AuthorizedRootHandleV1 }>
  | Readonly<{ status: "error"; code: M3AuthorizedRootErrorCodeV1 }>;

export type M3AuthorizedRootSourceV1 = Readonly<{
  prepare(input: unknown): Promise<M3AuthorizedRootResultV1>;
}>;
