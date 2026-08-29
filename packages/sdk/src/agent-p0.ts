export type M3AgentLoopHandleP0V1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-agent-loop";
  runRef: unknown;
  sessionRef: unknown;
  operationRef: unknown;
  state: "prepared";
  toolCallRef: unknown;
  handleDigest: `sha256:${string}`;
}>;

export type M3AgentStartInputP0V1 = Readonly<{
  schemaVersion: 1;
  bootstrap: unknown;
  toolCallHandle: unknown;
}>;

export type M3AgentStartResultP0V1 =
  | Readonly<{ status: "ok"; handle: M3AgentLoopHandleP0V1 }>
  | Readonly<{ status: "error"; code: string }>;

export type M3AgentRuntimeP0V1 = Readonly<{
  start(input: unknown): Promise<M3AgentStartResultP0V1>;
}>;
