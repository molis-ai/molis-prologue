import {
  bindMockPolicyEvaluatorV1,
  type MockPolicyEvaluatorV1,
} from "./mock-policy.js";
import {
  bindMockSandboxHostV1,
  type MockSandboxHostV1,
} from "./mock-sandbox-host.js";

export type MockPolicyKitV1 = Readonly<{
  readonly evaluate: MockPolicyEvaluatorV1["evaluate"];
  readonly capabilities: MockSandboxHostV1["capabilities"];
  readonly apply: MockSandboxHostV1["apply"];
  readonly assert: MockSandboxHostV1["assert"];
  readonly revoke: MockSandboxHostV1["revoke"];
  readonly loseCapability: MockSandboxHostV1["loseCapability"];
}>;

export type BindMockPolicyKitResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: MockPolicyKitV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "clock"] as const);
const FORBIDDEN = Object.freeze(["list", "title", "Date"] as const);

function fail(): BindMockPolicyKitResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(ROOT_KEYS);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function bindMockPolicyKitV1(input: unknown): BindMockPolicyKitResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const evaluatorBind = bindMockPolicyEvaluatorV1({ schemaVersion: 1 });
    const sandboxBind = bindMockSandboxHostV1({
      schemaVersion: 1,
      clock: root.get("clock"),
    });
    if (evaluatorBind.status !== "ok" || sandboxBind.status !== "ok") return fail();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        evaluate: evaluatorBind.value.evaluate,
        capabilities: sandboxBind.value.capabilities,
        apply: sandboxBind.value.apply,
        assert: sandboxBind.value.assert,
        revoke: sandboxBind.value.revoke,
        loseCapability: sandboxBind.value.loseCapability,
      }),
    });
  } catch {
    return fail();
  }
}
