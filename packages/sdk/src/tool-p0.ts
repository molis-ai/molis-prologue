export type M3ToolCallHandleP0V1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-tool-call";
  callRef: unknown;
  effectRef: unknown;
  toolRef: unknown;
  state: "prepared";
  commandKind: "execute-program";
  handleDigest: `sha256:${string}`;
}>;

export type M3ToolPrepareResultP0V1 =
  | Readonly<{ status: "ok"; handle: M3ToolCallHandleP0V1 }>
  | Readonly<{ status: "error"; code: "TOOL_INPUT_INVALID" }>;

export type M3ToolRuntimeP0V1 = Readonly<{
  prepare(input: unknown): Promise<M3ToolPrepareResultP0V1>;
}>;
