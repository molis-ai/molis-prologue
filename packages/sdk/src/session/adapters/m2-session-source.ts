import type { ExactRef } from "../../kernel/identity.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import type {
  CanonicalEventPage,
  CanonicalEventPageReader,
  OperationApplicationService,
  OperationMutationReceipt,
  OperationSnapshot,
  PrepareAttemptInput,
  PrepareOperationInput,
  ReadCanonicalEventsInput,
  RecoveryStatusApi,
  RecoveryStatusSnapshot,
  ResultResourceApi,
  ResultResourceReadStream,
  ResultResourceSnapshot,
  SessionApplicationService,
  SessionCreateInput,
  SessionSnapshot,
} from "../core/index.js";
import type { M2ResultResourceHandleV1, M2SessionRuntimeV1 } from "../public/m2-session-runtime.js";

export type { M2ResultResourceHandleV1 } from "../public/m2-session-runtime.js";

export interface M2SessionSourceV1 extends M2SessionRuntimeV1 {}

function readClosed(input: unknown, required: readonly string[], optional: readonly string[] = []): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowed = new Set([...required, ...optional]);
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > allowed.size) return undefined;
    const output = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable || descriptor.value === undefined) return undefined;
      output.set(key, descriptor.value);
    }
    return required.every((key) => output.has(key)) ? output : undefined;
  } catch {
    return undefined;
  }
}

function captureExactMethods<T extends object>(
  input: unknown,
  names: readonly string[],
): Readonly<Record<string, (...args: never[]) => unknown>> | undefined {
  const values = readClosed(input, names);
  if (!values) return undefined;
  const output: Record<string, (...args: never[]) => unknown> = {};
  for (const name of names) {
    const method = values.get(name);
    if (typeof method !== "function") return undefined;
    output[name] = Function.prototype.bind.call(method, input) as (...args: never[]) => unknown;
  }
  return Object.freeze(output);
}

function copyDto<T>(input: T): T {
  if (Array.isArray(input)) return Object.freeze(input.map((item) => copyDto(item))) as T;
  if (typeof input !== "object" || input === null) return input;
  if (Object.getPrototypeOf(input) !== Object.prototype) return input;
  const output: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string") throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable || descriptor.value === undefined) {
      throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    }
    output[key] = copyDto(descriptor.value);
  }
  return Object.freeze(output) as T;
}

const INVALID_OWNER_INPUT = Object.freeze({ invalidInput: true });

function copyOwnerInput(input: unknown): unknown {
  try {
    return copyDto(input);
  } catch {
    return INVALID_OWNER_INPUT;
  }
}

export function createM2SessionSourceV1(input: Readonly<{
  sessions: Pick<SessionApplicationService, "create" | "get">;
  operations: Pick<OperationApplicationService, "prepare" | "prepareAttempt" | "get">;
  events: CanonicalEventPageReader;
  resultResources: Pick<ResultResourceApi, "get" | "read">;
  recovery: RecoveryStatusApi;
}>): M2SessionSourceV1 {
  const factory = readClosed(input, ["sessions", "operations", "events", "resultResources", "recovery"]);
  const sessions = captureExactMethods(factory?.get("sessions"), ["create", "get"]);
  const operations = captureExactMethods(factory?.get("operations"), ["prepare", "prepareAttempt", "get"]);
  const events = captureExactMethods(factory?.get("events"), ["read"]);
  const resources = captureExactMethods(factory?.get("resultResources"), ["get", "read"]);
  const recovery = captureExactMethods(factory?.get("recovery"), ["inspect"]);
  if (!factory || !sessions || !operations || !events || !resources || !recovery) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({
    async createSession(raw: SessionCreateInput): Promise<SessionSnapshot> {
      return copyDto(await sessions.create!(copyOwnerInput(raw) as never) as SessionSnapshot);
    },
    async resumeSession(raw: ExactRef<"session">): Promise<SessionSnapshot> {
      return copyDto(await sessions.get!(copyOwnerInput(raw) as never) as SessionSnapshot);
    },
    async createOperation(raw: PrepareOperationInput): Promise<OperationMutationReceipt> {
      return copyDto(await operations.prepare!(copyOwnerInput(raw) as never) as OperationMutationReceipt);
    },
    async prepareAttempt(raw: PrepareAttemptInput): Promise<OperationMutationReceipt> {
      return copyDto(await operations.prepareAttempt!(copyOwnerInput(raw) as never) as OperationMutationReceipt);
    },
    async inspectOperation(raw: ExactRef<"operation">): Promise<OperationSnapshot> {
      return copyDto(await operations.get!(copyOwnerInput(raw) as never) as OperationSnapshot);
    },
    async readEvents(raw: ReadCanonicalEventsInput): Promise<CanonicalEventPage> {
      return copyDto(await events.read!(copyOwnerInput(raw) as never) as CanonicalEventPage);
    },
    async inspectResultResource(raw: ExactRef<"result-resource">): Promise<M2ResultResourceHandleV1> {
      const snapshot = copyDto(await resources.get!(copyOwnerInput(raw) as never) as ResultResourceSnapshot);
      const boundRef = Object.freeze({ ...snapshot.ref });
      const read = (requestRaw: Readonly<{ range?: Readonly<{ offset: number; length: number }>; signal?: AbortSignal }>): ResultResourceReadStream => {
        const request = readClosed(copyOwnerInput(requestRaw), [], ["range", "signal"]);
        const ownerInput = request
          ? Object.freeze({
              ref: boundRef,
              ...(request.has("range") ? { range: request.get("range") } : {}),
              ...(request.has("signal") ? { signal: request.get("signal") } : {}),
            })
          : Object.freeze({ ref: boundRef, invalidInput: true });
        return resources.read!(ownerInput as never) as ResultResourceReadStream;
      };
      return Object.freeze({ snapshot, read: Object.freeze(read) });
    },
    async inspectRecovery(raw: Parameters<RecoveryStatusApi["inspect"]>[0]): Promise<RecoveryStatusSnapshot> {
      return copyDto(await recovery.inspect!(copyOwnerInput(raw) as never) as RecoveryStatusSnapshot);
    },
  });
}
