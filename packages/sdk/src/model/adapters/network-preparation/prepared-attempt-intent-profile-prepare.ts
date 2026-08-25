import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import {
  validateProviderWireRequest,
  type ProviderWireRequest,
} from "../../core/index.js";
import type {
  ModelDispatchRouteProfileAuthSchemeV1,
  ModelDispatchRouteProfileKeyV1,
  ModelDispatchRouteProfileRefV1,
} from "../../core/domain/dispatch-route-profile-intent.js";

export type PreparedAttemptIntentProfilePrepareResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedAttemptIntentProfilePrepareValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

export type PreparedAttemptIntentProfilePrepareIntentV1 = Readonly<{
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
}>;

export type PreparedAttemptIntentProfilePrepareProfileV1 = Readonly<{
  readonly phase: "prepare";
  readonly routeKey: ModelDispatchRouteProfileKeyV1;
  readonly method: "POST";
  readonly authScheme: ModelDispatchRouteProfileAuthSchemeV1;
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}>;

export type PreparedAttemptIntentProfilePrepareValueV1 = Readonly<{
  readonly intent: PreparedAttemptIntentProfilePrepareIntentV1;
  readonly request: ProviderWireRequest;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly profileRef: ModelDispatchRouteProfileRefV1;
  readonly profile: PreparedAttemptIntentProfilePrepareProfileV1;
  readonly providerEffect: 0;
}>;

export type PreparedAttemptIntentProfileExecuteResultV1 = Readonly<{
  readonly status: "error";
  readonly code: "MODEL_INPUT_INVALID";
}>;

export interface PreparedAttemptIntentProfilePreparePort {
  prepare(
    input: unknown,
  ): PreparedAttemptIntentProfilePrepareResultV1 | Promise<PreparedAttemptIntentProfilePrepareResultV1>;
  execute(
    input: unknown,
  ): PreparedAttemptIntentProfileExecuteResultV1 | Promise<PreparedAttemptIntentProfileExecuteResultV1>;
}

const FACTORY_KEYS = Object.freeze(["intentNetworkPrepare", "networkHost"] as const);
const INPUT_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "sessionRef",
  "promptContentDigest",
  "messageIntentFingerprint",
  "messagesFingerprint",
  "policy",
  "request",
  "routeKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "prepare",
  "operationId",
  "attemptId",
  "callback",
  "adapter",
  "origin",
  "path",
  "url",
  "authorization",
] as const);
const ROUTE_KEYS = Object.freeze([
  "openai.chat-completions.v1",
  "anthropic.messages.v1",
] as const);
const AUTH_SCHEMES = Object.freeze([
  "bearer",
  "x-api-key",
] as const);

function invalid(): PreparedAttemptIntentProfilePrepareResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
  });
}

function executeUnavailable(): PreparedAttemptIntentProfileExecuteResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function ownValue(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
}

function ownMethod(input: unknown, key: string): ((payload: unknown) => unknown) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? descriptor.value as (payload: unknown) => unknown
      : undefined;
  } catch {
    return undefined;
  }
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && value.startsWith("sha256:");
}

function isRouteKey(value: unknown): value is ModelDispatchRouteProfileKeyV1 {
  return typeof value === "string" && (ROUTE_KEYS as readonly string[]).includes(value);
}

function isAuthScheme(value: unknown): value is ModelDispatchRouteProfileAuthSchemeV1 {
  return typeof value === "string" && (AUTH_SCHEMES as readonly string[]).includes(value);
}

function readProfileRef(
  input: unknown,
  routeKey: unknown,
): ModelDispatchRouteProfileRefV1 | undefined {
  if (typeof input !== "object" || input === null || typeof routeKey !== "string") {
    return undefined;
  }
  const kind = ownValue(input, "kind");
  const id = ownValue(input, "id");
  const revision = ownValue(input, "revision");
  const expectedId = `mnrp:${routeKey}`;
  if (
    kind !== "model-network-route-profile" ||
    id !== expectedId ||
    revision !== 1
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "model-network-route-profile" as const,
    id: expectedId as ModelDispatchRouteProfileRefV1["id"],
    revision: 1 as const,
  });
}

function readIntent(
  input: unknown,
): PreparedAttemptIntentProfilePrepareIntentV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  if (
    ownValue(input, "disposition") !== "existing_attempt" ||
    ownValue(input, "newOperationCount") !== 0 ||
    ownValue(input, "newAttemptCount") !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    disposition: "existing_attempt" as const,
    newOperationCount: 0 as const,
    newAttemptCount: 0 as const,
  });
}

function readProfile(
  input: unknown,
  routeKey: unknown,
): PreparedAttemptIntentProfilePrepareProfileV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const profileRouteKey = ownValue(input, "routeKey");
  const authScheme = ownValue(input, "authScheme");
  if (
    ownValue(input, "phase") !== "prepare" ||
    ownValue(input, "method") !== "POST" ||
    ownValue(input, "headerName") !== "content-type" ||
    ownValue(input, "headerValue") !== "application/json" ||
    ownValue(input, "providerEffect") !== 0 ||
    !isRouteKey(profileRouteKey) ||
    profileRouteKey !== routeKey ||
    !isAuthScheme(authScheme)
  ) {
    return undefined;
  }
  return Object.freeze({
    phase: "prepare" as const,
    routeKey: profileRouteKey,
    method: "POST" as const,
    authScheme,
    headerName: "content-type" as const,
    headerValue: "application/json" as const,
    providerEffect: 0 as const,
  });
}

export function createPreparedAttemptIntentProfilePrepare(
  input: unknown,
): PreparedAttemptIntentProfilePreparePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const intentNetworkPrepare = factory?.get("intentNetworkPrepare");
  const networkHost = factory?.get("networkHost");
  const prepareIntent = ownMethod(intentNetworkPrepare, "prepare");
  const prepareHost = ownMethod(networkHost, "prepare");
  if (
    !factory ||
    typeof intentNetworkPrepare !== "object" ||
    intentNetworkPrepare === null ||
    typeof networkHost !== "object" ||
    networkHost === null ||
    !prepareIntent ||
    !prepareHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }

  const prepare = (
    raw: unknown,
  ): PreparedAttemptIntentProfilePrepareResultV1 | Promise<PreparedAttemptIntentProfilePrepareResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalid();
    let preparedIntent: unknown;
    try {
      preparedIntent = prepareIntent.call(intentNetworkPrepare, Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        operationRef: root.get("operationRef"),
        attemptRef: root.get("attemptRef"),
        sessionRef: root.get("sessionRef"),
        promptContentDigest: root.get("promptContentDigest"),
        messageIntentFingerprint: root.get("messageIntentFingerprint"),
        messagesFingerprint: root.get("messagesFingerprint"),
        policy: root.get("policy"),
        request: root.get("request"),
        routeKey: root.get("routeKey"),
      }));
    } catch {
      return invalid();
    }
    const finishIntent = (
      compiledIntent: unknown,
    ): PreparedAttemptIntentProfilePrepareResultV1 | Promise<PreparedAttemptIntentProfilePrepareResultV1> => {
      if (typeof compiledIntent !== "object" || compiledIntent === null) return invalid();
      if (ownValue(compiledIntent, "status") === "error") return invalid();
      const intentValue = ownValue(compiledIntent, "status") === "ok"
        ? ownValue(compiledIntent, "value")
        : compiledIntent;
      if (typeof intentValue !== "object" || intentValue === null) return invalid();
      if (ownValue(intentValue, "providerEffect") !== 0) return invalid();
      const intent = readIntent(ownValue(intentValue, "intent"));
      let request: ProviderWireRequest;
      try {
        request = validateProviderWireRequest(ownValue(intentValue, "request"));
      } catch {
        return invalid();
      }
      const requestBodyDigest = ownValue(intentValue, "requestBodyDigest");
      const innerProfileRef = readProfileRef(ownValue(intentValue, "profileRef"), root.get("routeKey"));
      if (intent === undefined || !isDigest(requestBodyDigest) || request.bodyDigest !== requestBodyDigest || innerProfileRef === undefined) {
        return invalid();
      }
      let preparedHost: unknown;
      try {
        preparedHost = prepareHost.call(networkHost, Object.freeze({
          schemaVersion: 1,
          requestBodyDigest,
          routeKey: root.get("routeKey"),
          providerEffect: 0,
        }));
      } catch {
        return invalid();
      }
      const finishHost = (compiledHost: unknown): PreparedAttemptIntentProfilePrepareResultV1 => {
        if (typeof compiledHost !== "object" || compiledHost === null) return invalid();
        if (ownValue(compiledHost, "status") === "error") return invalid();
        const hostValue = ownValue(compiledHost, "status") === "ok"
          ? ownValue(compiledHost, "value")
          : compiledHost;
        if (typeof hostValue !== "object" || hostValue === null) return invalid();
        if (ownValue(hostValue, "providerEffect") !== 0) return invalid();
        const outerProfileRef = readProfileRef(ownValue(hostValue, "profileRef"), root.get("routeKey"));
        const profile = readProfile(hostValue, root.get("routeKey"));
        if (
          outerProfileRef === undefined ||
          profile === undefined ||
          outerProfileRef.id !== innerProfileRef.id
        ) {
          return invalid();
        }
        return Object.freeze({
          status: "ok" as const,
          value: Object.freeze({
            intent,
            request,
            requestBodyDigest,
            profileRef: outerProfileRef,
            profile,
            providerEffect: 0 as const,
          }),
        });
      };
      if (
        preparedHost !== null &&
        typeof preparedHost === "object" &&
        typeof (preparedHost as Promise<unknown>).then === "function"
      ) {
        return Promise.resolve(preparedHost).then(finishHost, () => invalid());
      }
      return finishHost(preparedHost);
    };
    if (
      preparedIntent !== null &&
      typeof preparedIntent === "object" &&
      typeof (preparedIntent as Promise<unknown>).then === "function"
    ) {
      return Promise.resolve(preparedIntent).then(finishIntent, () => invalid());
    }
    return finishIntent(preparedIntent);
  };

  const execute = (_raw: unknown): PreparedAttemptIntentProfileExecuteResultV1 => executeUnavailable();

  return Object.freeze({ prepare, execute });
}
