import type {
  M2ModelCallAbandonDispositionV1,
  M2ModelCallAbandonInputV1,
  M2ModelCallFailureCodeV1,
  M2ModelCallPreparedContextV1,
  M2ModelCallPreparedContinuationV1,
  M2ModelCallPreparedInputV1,
  M2ModelCallPrepareResultV1,
  M2ModelCallReconciliationStageV1,
  M2ModelCallResumeInputV1,
  M2ModelCallSourceV1,
  M2ModelCallTerminalV1,
  ModelCallOptionsV1,
  ModelCallTimeoutsValueV1,
  ModelCapabilityRequirementV1,
  ModelResolutionSource,
  ResolveModelSelectionV1,
} from "../../model/core/index.js";
import { computeCapabilityRequirementDigest } from "../../model/core/index.js";
import { createContractAdminServiceV1 } from "../core/application/contract-admin.js";
import { createProductFunctionAdminServiceV1 } from "../core/application/function-admin.js";
import { createM2ProductFunctionRuntimeV1 } from "../core/application/m2-function.js";
import type { ContractRepositoryPortV1 } from "../core/ports/contract-repository.js";
import type { ProductFunctionRepositoryPortV1 } from "../core/ports/function-repository.js";
import {
  createM2ProductFunctionFactoryErrorV1,
  type M2ProductFunctionCapabilityProfileV1,
} from "../core/domain/m2-function.js";
import type {
  M2ProductFunctionCapturedDependenciesV1,
  M2ProductFunctionFactoryDependenciesV1,
  M2ProductFunctionSourceV1,
} from "../core/ports/m2-function.js";

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "functions",
  "contracts",
  "promptBuilders",
  "validators",
  "session",
  "model",
  "clock",
] as const);

type CapturedModelV1 = Pick<M2ModelCallSourceV1, "prepare" | "resume" | "abandon">;

export type M2ProductFunctionModelImportSurfaceV1 = Readonly<{
  readonly disposition: M2ModelCallAbandonDispositionV1;
  readonly context: M2ModelCallPreparedContextV1;
  readonly continuation: M2ModelCallPreparedContinuationV1;
  readonly code: M2ModelCallFailureCodeV1;
  readonly stage: M2ModelCallReconciliationStageV1;
  readonly selection: ResolveModelSelectionV1;
  readonly source: ModelResolutionSource;
  readonly options: ModelCallOptionsV1;
  readonly timeouts: ModelCallTimeoutsValueV1;
}>;

type CapturedMethods = Readonly<{
  readonly receiver: object;
  readonly methods: Readonly<Record<string, (...args: never[]) => unknown>>;
}>;

function isDataDescriptor(descriptor: PropertyDescriptor | undefined): descriptor is PropertyDescriptor & {
  value: unknown;
} {
  return descriptor !== undefined &&
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function";
}

function readClosedExact(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== required.length) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || !required.includes(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!isDataDescriptor(descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return required.every((key) => values.has(key)) ? values : undefined;
  } catch {
    return undefined;
  }
}

function captureMethods(input: unknown, names: readonly string[]): CapturedMethods | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const methods: Record<string, (...args: never[]) => unknown> = {};
    for (const name of names) {
      const descriptor = Object.getOwnPropertyDescriptor(input, name);
      if (!isDataDescriptor(descriptor) || descriptor.enumerable !== true || typeof descriptor.value !== "function") {
        return undefined;
      }
      methods[name] = descriptor.value as (...args: never[]) => unknown;
    }
    return Object.freeze({
      receiver: input,
      methods: Object.freeze(methods),
    });
  } catch {
    return undefined;
  }
}

function digestCapabilities(
  profile: M2ProductFunctionCapabilityProfileV1,
): ReturnType<typeof computeCapabilityRequirementDigest> {
  const requirement: ModelCapabilityRequirementV1 = Object.freeze({
    schemaVersion: 1,
    input: profile.input,
    toolCalls: profile.toolCalls,
    nativeStructuredOutput: profile.nativeStructuredOutput,
    reasoning: profile.reasoning,
    ...(profile.minOutputTokens === undefined ? {} : { minOutputTokens: profile.minOutputTokens }),
    options: Object.freeze({
      seed: profile.options.seed,
      toolChoice: profile.options.toolChoice,
      parallelToolCalls: profile.options.parallelToolCalls,
    }),
  });
  return computeCapabilityRequirementDigest(requirement);
}

function bindModel(captured: CapturedMethods): CapturedModelV1 {
  const receiver = captured.receiver;
  const prepare = captured.methods.prepare;
  const resume = captured.methods.resume;
  const abandon = captured.methods.abandon;
  if (prepare === undefined || resume === undefined || abandon === undefined) {
    throw createM2ProductFunctionFactoryErrorV1();
  }
  return Object.freeze({
    prepare(input: M2ModelCallPreparedInputV1): Promise<M2ModelCallPrepareResultV1> {
      return Reflect.apply(prepare, receiver, [input]) as Promise<M2ModelCallPrepareResultV1>;
    },
    resume(input: M2ModelCallResumeInputV1): Promise<M2ModelCallTerminalV1> {
      return Reflect.apply(resume, receiver, [input]) as Promise<M2ModelCallTerminalV1>;
    },
    abandon(input: M2ModelCallAbandonInputV1): Promise<M2ModelCallPrepareResultV1> {
      return Reflect.apply(abandon, receiver, [input]) as Promise<M2ModelCallPrepareResultV1>;
    },
  });
}

function unknownModelCall(
  method: (input: never) => Promise<unknown>,
): (input: unknown) => Promise<unknown> {
  return (input: unknown): Promise<unknown> => method(input as never);
}

export function createM2ProductFunctionSourceV1(
  input: M2ProductFunctionFactoryDependenciesV1 | unknown,
): M2ProductFunctionSourceV1 {
  const root = readClosedExact(input, ROOT_KEYS);
  if (root === undefined || root.get("schemaVersion") !== 1) {
    throw createM2ProductFunctionFactoryErrorV1();
  }
  const functions = captureMethods(root.get("functions"), Object.freeze(["get"]));
  const contracts = captureMethods(root.get("contracts"), Object.freeze(["get"]));
  const promptBuilders = captureMethods(root.get("promptBuilders"), Object.freeze(["resolveUseLease"]));
  const validators = captureMethods(root.get("validators"), Object.freeze(["resolveUseLease"]));
  const session = captureMethods(root.get("session"), Object.freeze(["inspectResultResource"]));
  const modelCapture = captureMethods(root.get("model"), Object.freeze(["prepare", "resume", "abandon"]));
  const clock = captureMethods(root.get("clock"), Object.freeze(["now"]));
  if (!functions || !contracts || !promptBuilders || !validators || !session || !modelCapture || !clock) {
    throw createM2ProductFunctionFactoryErrorV1();
  }
  const model = bindModel(modelCapture);
  const captured: M2ProductFunctionCapturedDependenciesV1 = Object.freeze({
    functionsGet: functions.methods.get as M2ProductFunctionCapturedDependenciesV1["functionsGet"],
    functionsReceiver: functions.receiver,
    contractsGet: contracts.methods.get as M2ProductFunctionCapturedDependenciesV1["contractsGet"],
    contractsReceiver: contracts.receiver,
    resolvePromptBuilderLease: promptBuilders.methods.resolveUseLease as M2ProductFunctionCapturedDependenciesV1["resolvePromptBuilderLease"],
    promptBuildersReceiver: promptBuilders.receiver,
    resolveValidatorLease: validators.methods.resolveUseLease as M2ProductFunctionCapturedDependenciesV1["resolveValidatorLease"],
    validatorsReceiver: validators.receiver,
    inspectResultResource: session.methods.inspectResultResource as M2ProductFunctionCapturedDependenciesV1["inspectResultResource"],
    sessionReceiver: session.receiver,
    modelPrepare: unknownModelCall(model.prepare),
    modelResume: unknownModelCall(model.resume),
    modelAbandon: unknownModelCall(model.abandon),
    modelReceiver: model,
    clockNow: clock.methods.now as M2ProductFunctionCapturedDependenciesV1["clockNow"],
    clockReceiver: clock.receiver,
    digestCapabilities,
  });
  const runtime = createM2ProductFunctionRuntimeV1(captured);
  const originalFunctions = functions.receiver;
  const originalContracts = contracts.receiver;
  const originalPromptBuilders = promptBuilders.receiver;
  return Object.freeze({
    run: runtime.run.bind(runtime),
    async create(input: unknown) {
      const admin = createProductFunctionAdminServiceV1(Object.freeze({
        repository: originalFunctions as ProductFunctionRepositoryPortV1,
      }));
      return Reflect.apply(admin.create, admin, [input]);
    },
    async createContract(input: unknown) {
      const admin = createContractAdminServiceV1(Object.freeze({
        repository: originalContracts as ContractRepositoryPortV1,
      }));
      return Reflect.apply(admin.create, admin, [input]);
    },
    async attachPromptBuilder(input: unknown) {
      const descriptor = Object.getOwnPropertyDescriptor(originalPromptBuilders, "attach");
      if (
        descriptor === undefined ||
        !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
        descriptor.enumerable !== true ||
        typeof descriptor.value !== "function"
      ) {
        throw createM2ProductFunctionFactoryErrorV1();
      }
      return Reflect.apply(descriptor.value, originalPromptBuilders, [input]);
    },
  });
}
