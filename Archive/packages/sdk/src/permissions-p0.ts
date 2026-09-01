export type M3PolicyDecisionHandleP0V1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-policy-decision";
  effectRef: unknown;
  decision: unknown;
  handleDigest: `sha256:${string}`;
}>;

export type M3PolicyEvaluateResultP0V1 =
  | Readonly<{ status: "ok"; handle: M3PolicyDecisionHandleP0V1 }>
  | Readonly<{ status: "error"; code: "POLICY_INPUT_INVALID" }>;

export type M3PolicyRuntimeP0V1 = Readonly<{
  evaluate(input: unknown): Promise<M3PolicyEvaluateResultP0V1>;
}>;
