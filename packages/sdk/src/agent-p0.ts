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

export type M3AgentStartInputP0V1 =
  | Readonly<{
    schemaVersion: 1;
    bootstrap: unknown;
    toolCallHandle: unknown;
  }>
  | Readonly<{
    schemaVersion: 1;
    bootstrap: unknown;
    toolCallHandle: unknown;
    candidateRef: unknown;
  }>;

export type M3AgentStartResultP0V1 =
  | Readonly<{ status: "ok"; handle: M3AgentLoopHandleP0V1 }>
  | Readonly<{ status: "error"; code: string }>;

export type M3AgentPrepareInputP0V1 = Readonly<{
  schemaVersion: 1;
  startInput: unknown;
  signal?: unknown;
}>;

export type M3AgentPrepareResultP0V1 =
  | Readonly<{ status: "prepared"; bootstrap: unknown }>
  | Readonly<{ status: "rejected"; error: unknown }>;

export type M3AgentTurnHandleP0V1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-agent-turn";
  runRef: unknown;
  sessionRef: unknown;
  operationRef: unknown;
  state: "running";
  activeTurnRef: unknown;
  handleDigest: `sha256:${string}`;
}>;

export type M3AgentActivateInputP0V1 = Readonly<{
  schemaVersion: 1;
  handle: unknown;
  idempotencyKey: unknown;
}>;

export type M3AgentActivateResultP0V1 =
  | Readonly<{ status: "ok"; handle: M3AgentTurnHandleP0V1 }>
  | Readonly<{ status: "error"; code: string }>;

export type M3AgentRuntimeP0V1 = Readonly<{
  activate(input: unknown): Promise<M3AgentActivateResultP0V1>;
  prepare(input: unknown): Promise<M3AgentPrepareResultP0V1>;
  start(input: unknown): Promise<M3AgentStartResultP0V1>;
}>;
