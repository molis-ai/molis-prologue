export interface PrepareBeginDependencyPort<Result = unknown> {
  beginProductFunctionPreparation(input: unknown): Promise<Result>;
}

export interface PrepareCancelledSignalDependencyPort<Result = unknown> {
  projectProductFunctionPreparationCancelledSignal(input: unknown): Result;
}

export interface PrepareCancelDependencyPort<Result = unknown> {
  cancel(input: unknown): Promise<Result>;
}

export interface ProductFunctionPreparationLiveSignalObservationV1 {
  readonly signal: AbortSignal;
}

export interface PrepareLiveSignalDependencyPort<
  Result extends ProductFunctionPreparationLiveSignalObservationV1 = ProductFunctionPreparationLiveSignalObservationV1,
> {
  readProductFunctionPreparationLiveSignal(input: unknown): Promise<Result>;
}

export interface ProductFunctionPreparationDeadlineClockObservationV1 {
  readonly startedAtMonotonicMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly clockFingerprint: string;
}

export interface PrepareDeadlineClockDependencyPort<
  Result extends ProductFunctionPreparationDeadlineClockObservationV1 = ProductFunctionPreparationDeadlineClockObservationV1,
> {
  readProductFunctionPreparationDeadlineClock(input: unknown): Promise<Result>;
}

export interface PrepareDeadlineCheckDependencyPort<Result = unknown> {
  checkProductFunctionPreparationDeadline(input: unknown): Promise<Result>;
}

export interface PrepareFailDependencyPort<Result = unknown> {
  failProductFunctionPreparation(input: unknown): Promise<Result>;
}

export interface PrepareFinalizeBindingDependencyPort<Result = unknown> {
  finalizeProductFunctionPreparationBinding(input: unknown): Promise<Result>;
}

export interface PrepareInputRecoverDependencyPort<Result = unknown> {
  recoverPreparedInput(input: unknown): Promise<Result>;
}

export interface PrepareInputWriteDependencyPort<Result = unknown> {
  writePreparedInput(input: unknown): Promise<Result>;
}

export interface PrepareInspectDependencyPort<Result = unknown> {
  inspectProductFunctionPreparation(input: unknown): Promise<Result>;
}

export interface PrepareModelResolveDependencyPort<Result = unknown> {
  resolve(input: unknown): Promise<Result>;
}

export interface PrepareRecordStageDependencyPort<Result = unknown> {
  recordProductFunctionPreparationStage(input: unknown): Promise<Result>;
}
