import type { ExactRef } from "../../../kernel/identity.js";
import { isAgentExecutionMode, type AgentExecutionMode } from "./execution-mode.js";
import {
  type AgentLoopDomainResultV1,
  copyExactRefArrayForAgent,
  copyExactRefForAgent,
  createAgentLoopErrorV1,
  isDomainId,
  isReasonCode,
  okResult,
  readClosedDataObject,
  snapshotHas,
  snapshotValue,
} from "./run.js";

export const AGENT_PUBLIC_COMMAND_KINDS = Object.freeze([
  "start",
  "continue",
  "continue-pending",
  "steer",
  "stop",
  "pause",
  "resume",
  "retry",
] as const);

export const AGENT_LIFECYCLE_COMMAND_KINDS = Object.freeze([
  "activate-turn",
  "mark-model-dispatched",
  "mark-receiving",
  "mark-awaiting-tools",
  "mark-committing",
  "enter-waiting-input",
  "settle-turn",
  "mark-unknown",
  "commit-control",
] as const);

export type AgentPublicCommandKindV1 = (typeof AGENT_PUBLIC_COMMAND_KINDS)[number];
export type AgentLifecycleCommandKindV1 = (typeof AGENT_LIFECYCLE_COMMAND_KINDS)[number];
export type AgentDomainCommandKindV1 = AgentPublicCommandKindV1 | AgentLifecycleCommandKindV1;
export type AgentSettleOutcomeV1 = "completed" | "failed" | "cancelled";
export type AgentContinuePendingKindV1 = "resolved-input" | "committed-observations";

export type AgentDomainCommandV1 =
  | Readonly<{
    readonly kind: "start";
    readonly runId: string;
    readonly sessionRef: ExactRef<"session">;
    readonly operationRef: ExactRef<"operation">;
    readonly resolutionReceiptRef: ExactRef<"agent-resolution-receipt">;
    readonly mode: AgentExecutionMode;
    readonly idempotencyKey: string;
    readonly turnId?: string;
  }>
  | Readonly<{
    readonly kind: "continue";
    readonly runRef: ExactRef<"agent-run">;
    readonly idempotencyKey: string;
    readonly turnId: string;
  }>
  | Readonly<{
    readonly kind: "continue-pending";
    readonly runRef: ExactRef<"agent-run">;
    readonly idempotencyKey: string;
    readonly pendingKind: "resolved-input";
    readonly responseReceiptRef: ExactRef<"response-receipt">;
  }>
  | Readonly<{
    readonly kind: "continue-pending";
    readonly runRef: ExactRef<"agent-run">;
    readonly idempotencyKey: string;
    readonly pendingKind: "committed-observations";
    readonly observationRefs: readonly ExactRef<"tool-observation">[];
  }>
  | Readonly<{
    readonly kind: "steer";
    readonly runRef: ExactRef<"agent-run">;
    readonly idempotencyKey: string;
  }>
  | Readonly<{
    readonly kind: "stop" | "pause" | "resume";
    readonly runRef: ExactRef<"agent-run">;
    readonly idempotencyKey: string;
    readonly reasonCode?: string;
  }>
  | Readonly<{
    readonly kind: "retry";
    readonly runRef: ExactRef<"agent-run">;
    readonly idempotencyKey: string;
    readonly failedTurnRef: ExactRef<"agent-turn">;
    readonly turnId: string;
    readonly reasonCode?: string;
  }>
  | Readonly<{
    readonly kind: "activate-turn" | "mark-model-dispatched" | "mark-receiving" | "mark-awaiting-tools" | "mark-committing";
    readonly turnId?: string;
  }>
  | Readonly<{
    readonly kind: "enter-waiting-input";
    readonly waitingInputKey: string;
  }>
  | Readonly<{
    readonly kind: "settle-turn";
    readonly outcome: AgentSettleOutcomeV1;
    readonly turnId?: string;
  }>
  | Readonly<{
    readonly kind: "mark-unknown" | "commit-control";
  }>;

const PRODUCT_DTO_KEYS = Object.freeze([
  "taskCommand",
  "viewModel",
  "buttonId",
  "current",
  "relationRevision",
]);

const USER_MESSAGE_KEYS = Object.freeze(["message", "prompt", "userMessage", "text"]);

function isPublicKind(value: unknown): value is AgentPublicCommandKindV1 {
  return typeof value === "string" && (AGENT_PUBLIC_COMMAND_KINDS as readonly string[]).includes(value);
}

function isLifecycleKind(value: unknown): value is AgentLifecycleCommandKindV1 {
  return typeof value === "string" && (AGENT_LIFECYCLE_COMMAND_KINDS as readonly string[]).includes(value);
}

function hasForbiddenCommandKey(input: object): boolean {
  try {
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") {
        return true;
      }
      if (
        (PRODUCT_DTO_KEYS as readonly string[]).includes(key) ||
        key.startsWith("permission") ||
        key === "current" ||
        key === "relationRevision"
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

function copyRunRef(input: unknown): ExactRef<"agent-run"> | undefined {
  return copyExactRefForAgent(input, "agent-run");
}

function decodeStart(input: unknown): AgentDomainCommandV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["kind", "runId", "sessionRef", "operationRef", "resolutionReceiptRef", "mode", "idempotencyKey"],
    ["turnId"],
  );
  if (!snapshot) {
    return undefined;
  }
  const runId = snapshotValue(snapshot, "runId");
  const sessionRef = copyExactRefForAgent(snapshotValue(snapshot, "sessionRef"), "session");
  const operationRef = copyExactRefForAgent(snapshotValue(snapshot, "operationRef"), "operation");
  const resolutionReceiptRef = copyExactRefForAgent(
    snapshotValue(snapshot, "resolutionReceiptRef"),
    "agent-resolution-receipt",
  );
  const mode = snapshotValue(snapshot, "mode");
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const hasTurnId = snapshotHas(snapshot, "turnId");
  const turnId = snapshotValue(snapshot, "turnId");
  if (
    !isDomainId(runId) ||
    !sessionRef ||
    !operationRef ||
    !resolutionReceiptRef ||
    !isAgentExecutionMode(mode) ||
    !isDomainId(idempotencyKey) ||
    (hasTurnId && !isDomainId(turnId))
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "start" as const,
    runId,
    sessionRef,
    operationRef,
    resolutionReceiptRef,
    mode,
    idempotencyKey,
    ...(hasTurnId ? { turnId: turnId as string } : {}),
  });
}

function decodeContinue(input: unknown): AgentDomainCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "idempotencyKey", "turnId"]);
  if (!snapshot) {
    return undefined;
  }
  const runRef = copyRunRef(snapshotValue(snapshot, "runRef"));
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const turnId = snapshotValue(snapshot, "turnId");
  if (!runRef || !isDomainId(idempotencyKey) || !isDomainId(turnId)) {
    return undefined;
  }
  return Object.freeze({ kind: "continue" as const, runRef, idempotencyKey, turnId });
}

function decodeContinuePending(input: unknown): AgentDomainCommandV1 | undefined {
  if (typeof input === "object" && input !== null) {
    try {
      for (const key of Reflect.ownKeys(input)) {
        if (typeof key === "string" && (USER_MESSAGE_KEYS as readonly string[]).includes(key)) {
          return undefined;
        }
      }
    } catch {
      return undefined;
    }
  }
  const resolved = readClosedDataObject(
    input,
    ["kind", "runRef", "idempotencyKey", "pendingKind", "responseReceiptRef"],
  );
  if (resolved) {
    const runRef = copyRunRef(snapshotValue(resolved, "runRef"));
    const idempotencyKey = snapshotValue(resolved, "idempotencyKey");
    const pendingKind = snapshotValue(resolved, "pendingKind");
    const responseReceiptRef = copyExactRefForAgent(
      snapshotValue(resolved, "responseReceiptRef"),
      "response-receipt",
    );
    if (!runRef || !isDomainId(idempotencyKey) || pendingKind !== "resolved-input" || !responseReceiptRef) {
      return undefined;
    }
    return Object.freeze({
      kind: "continue-pending" as const,
      runRef,
      idempotencyKey,
      pendingKind: "resolved-input" as const,
      responseReceiptRef,
    });
  }
  const observations = readClosedDataObject(
    input,
    ["kind", "runRef", "idempotencyKey", "pendingKind", "observationRefs"],
  );
  if (!observations) {
    return undefined;
  }
  const runRef = copyRunRef(snapshotValue(observations, "runRef"));
  const idempotencyKey = snapshotValue(observations, "idempotencyKey");
  const pendingKind = snapshotValue(observations, "pendingKind");
  const observationRefs = copyExactRefArrayForAgent(
    snapshotValue(observations, "observationRefs"),
    "tool-observation",
  );
  if (
    !runRef ||
    !isDomainId(idempotencyKey) ||
    pendingKind !== "committed-observations" ||
    !observationRefs ||
    observationRefs.length < 1
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "continue-pending" as const,
    runRef,
    idempotencyKey,
    pendingKind: "committed-observations" as const,
    observationRefs,
  });
}

function decodeSteer(input: unknown): AgentDomainCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "idempotencyKey"]);
  if (!snapshot) {
    return undefined;
  }
  const runRef = copyRunRef(snapshotValue(snapshot, "runRef"));
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  if (!runRef || !isDomainId(idempotencyKey)) {
    return undefined;
  }
  return Object.freeze({ kind: "steer" as const, runRef, idempotencyKey });
}

function decodeControl(kind: "stop" | "pause" | "resume", input: unknown): AgentDomainCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "idempotencyKey"], ["reasonCode"]);
  if (!snapshot) {
    return undefined;
  }
  const runRef = copyRunRef(snapshotValue(snapshot, "runRef"));
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const hasReason = snapshotHas(snapshot, "reasonCode");
  const reasonCode = snapshotValue(snapshot, "reasonCode");
  if (!runRef || !isDomainId(idempotencyKey) || (hasReason && !isReasonCode(reasonCode))) {
    return undefined;
  }
  return Object.freeze({
    kind,
    runRef,
    idempotencyKey,
    ...(hasReason ? { reasonCode: reasonCode as string } : {}),
  });
}

function decodeRetry(input: unknown): AgentDomainCommandV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["kind", "runRef", "idempotencyKey", "failedTurnRef", "turnId"],
    ["reasonCode"],
  );
  if (!snapshot) {
    return undefined;
  }
  const runRef = copyRunRef(snapshotValue(snapshot, "runRef"));
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const failedTurnRef = copyExactRefForAgent(snapshotValue(snapshot, "failedTurnRef"), "agent-turn");
  const turnId = snapshotValue(snapshot, "turnId");
  const hasReason = snapshotHas(snapshot, "reasonCode");
  const reasonCode = snapshotValue(snapshot, "reasonCode");
  if (
    !runRef ||
    !isDomainId(idempotencyKey) ||
    !failedTurnRef ||
    !isDomainId(turnId) ||
    (hasReason && !isReasonCode(reasonCode))
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "retry" as const,
    runRef,
    idempotencyKey,
    failedTurnRef,
    turnId,
    ...(hasReason ? { reasonCode: reasonCode as string } : {}),
  });
}

function decodeOptionalTurnId(
  kind: "activate-turn" | "mark-model-dispatched" | "mark-receiving" | "mark-awaiting-tools" | "mark-committing",
  input: unknown,
): AgentDomainCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind"], ["turnId"]);
  if (!snapshot) {
    return undefined;
  }
  const hasTurnId = snapshotHas(snapshot, "turnId");
  const turnId = snapshotValue(snapshot, "turnId");
  if (hasTurnId && !isDomainId(turnId)) {
    return undefined;
  }
  return Object.freeze({
    kind,
    ...(hasTurnId ? { turnId: turnId as string } : {}),
  });
}

function decodeEnterWaiting(input: unknown): AgentDomainCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "waitingInputKey"]);
  if (!snapshot) {
    return undefined;
  }
  const waitingInputKey = snapshotValue(snapshot, "waitingInputKey");
  if (!isDomainId(waitingInputKey)) {
    return undefined;
  }
  return Object.freeze({ kind: "enter-waiting-input" as const, waitingInputKey });
}

function decodeSettle(input: unknown): AgentDomainCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "outcome"], ["turnId"]);
  if (!snapshot) {
    return undefined;
  }
  const outcome = snapshotValue(snapshot, "outcome");
  const hasTurnId = snapshotHas(snapshot, "turnId");
  const turnId = snapshotValue(snapshot, "turnId");
  if (
    (outcome !== "completed" && outcome !== "failed" && outcome !== "cancelled") ||
    (hasTurnId && !isDomainId(turnId))
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "settle-turn" as const,
    outcome,
    ...(hasTurnId ? { turnId: turnId as string } : {}),
  });
}

function decodeBare(kind: "mark-unknown" | "commit-control", input: unknown): AgentDomainCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind"]);
  if (!snapshot) {
    return undefined;
  }
  return Object.freeze({ kind });
}

export function isPublicCommandKind(kind: string): kind is AgentPublicCommandKindV1 {
  return isPublicKind(kind);
}

export function commandIdempotencyKey(command: AgentDomainCommandV1): string | undefined {
  return "idempotencyKey" in command ? command.idempotencyKey : undefined;
}

export function decodeAgentDomainCommandV1(input: unknown): AgentLoopDomainResultV1<AgentDomainCommandV1> {
  try {
    if (typeof input !== "object" || input === null) {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
    }
    if (hasForbiddenCommandKey(input)) {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
    }
    const kindSnapshot = readClosedDataObject(
      input,
      ["kind"],
      [
        "runId",
        "sessionRef",
        "operationRef",
        "resolutionReceiptRef",
        "mode",
        "idempotencyKey",
        "turnId",
        "runRef",
        "pendingKind",
        "responseReceiptRef",
        "observationRefs",
        "reasonCode",
        "failedTurnRef",
        "waitingInputKey",
        "outcome",
      ],
    );
    const kind = kindSnapshot ? snapshotValue(kindSnapshot, "kind") : undefined;
    if (!isPublicKind(kind) && !isLifecycleKind(kind)) {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
    }
    let decoded: AgentDomainCommandV1 | undefined;
    if (kind === "start") {
      decoded = decodeStart(input);
    } else if (kind === "continue") {
      decoded = decodeContinue(input);
    } else if (kind === "continue-pending") {
      decoded = decodeContinuePending(input);
    } else if (kind === "steer") {
      decoded = decodeSteer(input);
    } else if (kind === "stop" || kind === "pause" || kind === "resume") {
      decoded = decodeControl(kind, input);
    } else if (kind === "retry") {
      decoded = decodeRetry(input);
    } else if (
      kind === "activate-turn" ||
      kind === "mark-model-dispatched" ||
      kind === "mark-receiving" ||
      kind === "mark-awaiting-tools" ||
      kind === "mark-committing"
    ) {
      decoded = decodeOptionalTurnId(kind, input);
    } else if (kind === "enter-waiting-input") {
      decoded = decodeEnterWaiting(input);
    } else if (kind === "settle-turn") {
      decoded = decodeSettle(input);
    } else {
      decoded = decodeBare(kind, input);
    }
    return decoded ? okResult(decoded) : createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
  } catch {
    return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
  }
}
