export interface RunPromptRecordDependencyPort<Result = unknown> {
  recordProductFunctionPrompt(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPromptWriteIntentDependencyPort<Result = unknown> {
  writePromptIntent(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPromptRecoverIntentDependencyPort<Result = unknown> {
  recoverPromptIntent(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPromptReadIntentDependencyPort<Result = unknown> {
  readPromptIntent(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPromptBuilderDependencyPort<Result = unknown> {
  build(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPromptCompileModelInputDependencyPort<Result = unknown> {
  compileModelInputIntent(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPromptParseModelInputDependencyPort<Result = unknown> {
  parseModelInputIntent(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPromptResolveModelInputDependencyPort<Result = unknown> {
  resolve(input: unknown): Result | PromiseLike<Result>;
}

export interface RunPromptClassifyTimeoutsDependencyPort<Result = unknown> {
  classifyModelCallTimeouts(input: unknown): Result | PromiseLike<Result>;
}
