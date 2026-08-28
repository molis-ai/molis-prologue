export interface RunPreparedAttemptRecordPreparedAttemptDependencyPort<Result = unknown> {
  recordProductFunctionPreparedAttempt(input: unknown): Promise<Result>;
}

export interface RunPreparedAttemptRecordPreparedRequestDependencyPort<Result = unknown> {
  recordProductFunctionPreparedRequest(input: unknown): Promise<Result>;
}

export interface RunPreparedAttemptRecordDispatchPrepareDependencyPort<Result = unknown> {
  recordProductFunctionDispatchPrepare(input: unknown): Promise<Result>;
}

export interface RunPreparedAttemptRecordDispatchRouteDependencyPort<Result = unknown> {
  recordProductFunctionDispatchRoute(input: unknown): Promise<Result>;
}

export interface RunPreparedAttemptRecordDispatchAuthDependencyPort<Result = unknown> {
  recordProductFunctionDispatchAuth(input: unknown): Promise<Result>;
}

export interface RunPreparedAttemptRecordDispatchHeaderDependencyPort<Result = unknown> {
  recordProductFunctionDispatchHeader(input: unknown): Promise<Result>;
}

export interface RunPreparedAttemptRecordDispatchProfileDependencyPort<Result = unknown> {
  recordProductFunctionDispatchProfile(input: unknown): Promise<Result>;
}

export interface RunPreparedAttemptRecordExecuteIntentDependencyPort<Result = unknown> {
  recordProductFunctionExecuteIntent(input: unknown): Promise<Result>;
}

export interface RunPreparedAttemptCompileDispatchPrepareDependencyPort<Result = unknown> {
  compileModelDispatchPrepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptDispatchPrepareDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptDispatchRouteDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptDispatchRouteAuthDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptDispatchRouteHeaderDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptDispatchRouteProfileDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptCompileExecuteIntentDependencyPort<Result = unknown> {
  compilePreparedAttemptExecuteIntent(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptCompileModelCallDependencyPort<Result = unknown> {
  compilePreparedAttemptModelCall(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptIntentNetworkPrepareDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptIntentNetworkExecuteDependencyPort<Result = unknown> {
  execute(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptIntentProfilePrepareDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptIntentProfileExecuteDependencyPort<Result = unknown> {
  execute(input: unknown): Result | PromiseLike<Result>;
}

export type RunPreparedAttemptProviderWireRequestValidationResultV1<Value> =
  | Readonly<{
      readonly status: "ok";
      readonly value: Value;
      readonly bodyDigest: `sha256:${string}`;
    }>
  | Readonly<{
      readonly status: "error";
    }>;

export interface RunPreparedAttemptProviderWireRequestValidationDependencyPort<Value> {
  validate(input: unknown): RunPreparedAttemptProviderWireRequestValidationResultV1<Value>;
}

export interface RunPreparedAttemptNetworkHostPrepareDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptRequestNetworkPrepareDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptRequestNetworkExecuteDependencyPort<Result = unknown> {
  execute(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPreparedAttemptRequestPrepareDependencyPort<Result = unknown> {
  prepare(input: unknown): Result | PromiseLike<Result>;
}
