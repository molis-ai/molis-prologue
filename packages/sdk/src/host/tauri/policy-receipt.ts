import { createRuntimeHostError } from "../errors.js";
import type { RuntimeHostError } from "../errors.js";
import type { PolicyReceiptPort } from "../../policy/ports/policy-receipt-port.js";
import {
  copyPolicyReceiptSnapshot,
  createPolicyReceiptError,
  decodePolicyReceiptInspectInput,
  decodePolicyReceiptIssueFacts,
  decodePolicyReceiptRevokeInput,
  errorPolicy,
  isPolicyReceiptError,
  isPolicyReceiptErrorCode,
  projectPolicyReceiptError,
  type PolicyReceiptError,
  type PolicyReceiptErrorCode,
  type PolicyReceiptOperation,
  type PolicyReceiptSnapshotV1,
} from "../../policy/domain/policy-receipt.js";

export type PolicyReceiptBridge = Readonly<{
  policyReceiptInspect(input: unknown): Promise<unknown>;
  policyReceiptIssue(input: unknown): Promise<unknown>;
  policyReceiptRevoke(input: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  requireReady(): void;
  requireCommand(command: "inspect" | "issue" | "revoke"): void;
  getBridge(): PolicyReceiptBridge;
  quarantine(error: RuntimeHostError): never;
  quarantineProtocol(): void;
}>;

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

function isQuarantineHostCode(code: unknown): code is "HOST_RESPONSE_INVALID" | "HOST_TRANSPORT_UNAVAILABLE" | "CLOCK_UNSAFE" {
  return code === "HOST_RESPONSE_INVALID"
    || code === "HOST_TRANSPORT_UNAVAILABLE"
    || code === "CLOCK_UNSAFE";
}

function isRuntimeHostError(input: unknown): input is RuntimeHostError {
  try {
    if (typeof input !== "object" || input === null) return false;
    const code = Object.getOwnPropertyDescriptor(input, "code");
    if (!code || !("value" in code) || typeof code.value !== "string") return false;
    return code.value.startsWith("HOST_")
      || code.value.startsWith("RUNTIME_")
      || code.value === "CLOCK_UNSAFE";
  } catch {
    return false;
  }
}

function parseHostPolicyError(input: unknown): RuntimeHostError | undefined {
  const values = readExact(input, ["code", "retry", "recovery"]);
  if (!values || typeof values[0] !== "string") return undefined;
  const code = values[0];
  if (
    code !== "HOST_RESPONSE_INVALID"
    && code !== "HOST_TRANSPORT_UNAVAILABLE"
    && code !== "HOST_CAPABILITY_MISSING"
    && code !== "HOST_COMMAND_MISSING"
    && code !== "CLOCK_UNSAFE"
  ) {
    return undefined;
  }
  const expected = createRuntimeHostError(code);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  return expected;
}

function parseDomainWireError(input: unknown): PolicyReceiptError | undefined {
  const values = readExact(input, ["code", "retry", "recovery"]);
  if (!values || !isPolicyReceiptErrorCode(values[0])) return undefined;
  const code = values[0];
  const policy = errorPolicy(code);
  if (values[1] !== policy.retry || values[2] !== policy.recovery) return undefined;
  return createPolicyReceiptError(code, "issue");
}

export async function decodePolicyReceiptTransport(result: Promise<unknown>): Promise<unknown> {
  let envelope: unknown;
  try {
    envelope = await result;
  } catch (error) {
    if (isRuntimeHostError(error) || isPolicyReceiptError(error)) throw error;
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  const success = readExact(envelope, ["schemaVersion", "status", "value"]);
  if (success && success[0] === 1 && success[1] === "ok") return success[2];
  const failure = readExact(envelope, ["schemaVersion", "status", "error"]);
  if (failure && failure[0] === 1 && failure[1] === "error") {
    const hostError = parseHostPolicyError(failure[2]);
    if (hostError) throw hostError;
    const domainError = parseDomainWireError(failure[2]);
    if (domainError) throw domainError;
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function safeDependencies(input: unknown): Dependencies {
  const values = readExact(input, [
    "requireReady",
    "requireCommand",
    "getBridge",
    "quarantine",
    "quarantineProtocol",
  ]);
  if (
    !values
    || typeof values[0] !== "function"
    || typeof values[1] !== "function"
    || typeof values[2] !== "function"
    || typeof values[3] !== "function"
    || typeof values[4] !== "function"
  ) {
    throw createPolicyReceiptError("POLICY_RECEIPT_INPUT_INVALID", "issue");
  }
  return Object.freeze({
    requireReady: values[0] as Dependencies["requireReady"],
    requireCommand: values[1] as Dependencies["requireCommand"],
    getBridge: values[2] as Dependencies["getBridge"],
    quarantine: values[3] as Dependencies["quarantine"],
    quarantineProtocol: values[4] as Dependencies["quarantineProtocol"],
  });
}

export function createTauriPolicyReceiptPort(input: Dependencies): PolicyReceiptPort {
  const dependencies = safeDependencies(input);

  function project(error: unknown, operation: PolicyReceiptOperation): never {
    if (isRuntimeHostError(error)) {
      if (isQuarantineHostCode(error.code)) {
        return dependencies.quarantine(error);
      }
      throw error;
    }
    const domain = projectPolicyReceiptError(error, "POLICY_RECEIPT_UNAVAILABLE", operation);
    if (domain.code === "POLICY_RECEIPT_PROTOCOL_INVALID") {
      dependencies.quarantineProtocol();
    }
    throw domain;
  }

  async function invoke(
    operation: PolicyReceiptOperation,
    command: "inspect" | "issue" | "revoke",
    call: (bridge: PolicyReceiptBridge) => Promise<unknown>,
  ): Promise<PolicyReceiptSnapshotV1> {
    try {
      dependencies.requireReady();
      dependencies.requireCommand(command);
      const bridge = dependencies.getBridge();
      return copyPolicyReceiptSnapshot(await call(bridge), operation);
    } catch (error) {
      return project(error, operation);
    }
  }

  return Object.freeze({
    async issue(rawInput: unknown): Promise<PolicyReceiptSnapshotV1> {
      const facts = decodePolicyReceiptIssueFacts(rawInput, "issue");
      return invoke("issue", "issue", (bridge) => bridge.policyReceiptIssue(facts));
    },
    async inspect(rawInput: unknown): Promise<PolicyReceiptSnapshotV1> {
      const decoded = decodePolicyReceiptInspectInput(rawInput, "inspect");
      return invoke("inspect", "inspect", (bridge) => bridge.policyReceiptInspect(decoded));
    },
    async revoke(rawInput: unknown): Promise<PolicyReceiptSnapshotV1> {
      const decoded = decodePolicyReceiptRevokeInput(rawInput, "revoke");
      return invoke("revoke", "revoke", (bridge) => bridge.policyReceiptRevoke(decoded));
    },
  });
}
