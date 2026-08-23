import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError, RuntimeHostErrorCode } from "../errors.js";

export type Item04SessionRequestV1 = Readonly<{
  schemaVersion: 1;
  sessionId: string;
}>;

export type Item04SessionBridge = Readonly<{
  item04SessionGet(input: unknown): Promise<unknown>;
  item04SessionCommit(input: unknown): Promise<unknown>;
}>;

export type Item04SessionPort = Readonly<{
  getSession(input: unknown): Promise<never>;
  commitSession(input: unknown): Promise<never>;
}>;

type Dependencies = Readonly<{
  getBridge(): Item04SessionBridge;
}>;

const REQUEST_KEYS = Object.freeze(["schemaVersion", "sessionId"] as const);
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const PROJECTED_CODES = Object.freeze([
  "RUNTIME_OPTIONS_INVALID",
  "STORAGE_UNAVAILABLE",
  "HOST_CAPABILITY_MISSING",
  "HOST_COMMAND_MISSING",
  "HOST_TRANSPORT_UNAVAILABLE",
  "HOST_RESPONSE_INVALID",
] as const satisfies readonly RuntimeHostErrorCode[]);

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null) return false;
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function readExact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== keys.length
      || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function copyRequest(input: unknown): Item04SessionRequestV1 | undefined {
  const values = readExact(input, REQUEST_KEYS);
  if (
    !values
    || values[0] !== 1
    || typeof values[1] !== "string"
    || !SESSION_ID_PATTERN.test(values[1])
  ) {
    return undefined;
  }
  return Object.freeze({ schemaVersion: 1 as const, sessionId: values[1] });
}

function safeDependencies(input: unknown): Dependencies {
  const values = readExact(input, ["getBridge"]);
  if (!values || typeof values[0] !== "function") {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ getBridge: values[0] as Dependencies["getBridge"] });
}

function projectBridgeError(input: unknown): RuntimeHostError {
  try {
    if (!(input instanceof Error) || !Object.isFrozen(input)) {
      return createRuntimeHostError("HOST_RESPONSE_INVALID");
    }
    const code = Object.getOwnPropertyDescriptor(input, "code")?.value;
    const retry = Object.getOwnPropertyDescriptor(input, "retry")?.value;
    const recovery = Object.getOwnPropertyDescriptor(input, "recovery")?.value;
    if (
      typeof code !== "string"
      || !PROJECTED_CODES.includes(code as (typeof PROJECTED_CODES)[number])
    ) {
      return createRuntimeHostError("HOST_RESPONSE_INVALID");
    }
    const expected = createRuntimeHostError(code as RuntimeHostErrorCode);
    if (retry !== expected.retry || recovery !== expected.recovery) {
      return createRuntimeHostError("HOST_RESPONSE_INVALID");
    }
    return expected;
  } catch {
    return createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
}

export function createTauriItem04SessionPort(input: unknown): Item04SessionPort {
  const dependencies = safeDependencies(input);

  async function invoke(
    request: Item04SessionRequestV1,
    operation: "get" | "commit",
  ): Promise<never> {
    try {
      const bridge = dependencies.getBridge();
      if (operation === "get") {
        await bridge.item04SessionGet(request);
      } else {
        await bridge.item04SessionCommit(request);
      }
      throw createRuntimeHostError("HOST_RESPONSE_INVALID");
    } catch (error) {
      throw projectBridgeError(error);
    }
  }

  return Object.freeze({
    async getSession(rawInput: unknown): Promise<never> {
      const request = copyRequest(rawInput);
      if (!request) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      return invoke(request, "get");
    },
    async commitSession(rawInput: unknown): Promise<never> {
      const request = copyRequest(rawInput);
      if (!request) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
      return invoke(request, "commit");
    },
  });
}
