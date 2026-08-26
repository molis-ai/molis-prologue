export interface RunBeginDependencyPort<Result = unknown> {
  beginProductFunctionRun(payload: unknown): Promise<Result>;
}

export interface RunReleaseDependencyPort<Result = unknown> {
  releaseProductFunctionRunLease(payload: unknown): Promise<Result>;
}

export interface RunFenceDependencyPort<Result = unknown> {
  fenceProductFunctionBuilderInvocation(payload: unknown): Promise<Result>;
}

export interface RunModelNetworkExecuteDependencyPort<Result = unknown> {
  execute(payload: unknown): Promise<Result>;
}
