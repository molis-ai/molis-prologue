import type { ExactRef } from "../../kernel/identity.js";
import { validateRootPermissionContextRefV1 } from "./permission-current-context.js";
import {
  decodeAgentRunRecordV1,
  freezeDeep,
  isAgentRunState,
  isDomainFingerprint,
  isDomainId,
  isDomainRevision,
  readClosedDataObject,
  snapshotHas,
  snapshotValue,
  type AgentRunRecordV1,
  type AgentRunState,
  type CommandFingerprintV1,
} from "./run.js";

export const ROOT_PERMISSION_RELATION_REVISION_MAX = 2147483647;
export const PERMISSION_SNAPSHOT_KIND = "permission-snapshot" as const;

export type PermissionSnapshotRefV1 = ExactRef<"permission-snapshot">;
export type AgentResolutionReceiptRefV1 = ExactRef<"agent-resolution-receipt">;

export type RootPermissionCurrentViewV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly contextRef: ExactRef<"agent-run">;
  readonly currentRef: PermissionSnapshotRefV1;
  readonly relationRevision: number;
}>;

export type RootPermissionCurrentLastCommandV1 = Readonly<{
  readonly kind: "attach" | "replace";
  readonly idempotencyKey: string;
  readonly commandFingerprint: CommandFingerprintV1;
  readonly compositionRef: AgentResolutionReceiptRefV1;
  readonly candidateRef: PermissionSnapshotRefV1;
}>;

export type RootPermissionCurrentBindingV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly currentRef: PermissionSnapshotRefV1;
  readonly relationRevision: number;
  readonly lastCommand: RootPermissionCurrentLastCommandV1;
}>;

export type AgentRunStoreEnvelopeV1 =
  | Readonly<{ readonly schemaVersion: 1; readonly run: AgentRunRecordV1 }>
  | Readonly<{
    readonly schemaVersion: 1;
    readonly run: AgentRunRecordV1;
    readonly currentBinding: RootPermissionCurrentBindingV1;
  }>;

export type RootPermissionCandidateIdentityV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly candidateRef: PermissionSnapshotRefV1;
  readonly parent: null;
}>;

export type RootPermissionCurrentDomainErrorCodeV1 =
  | "AGENT_INPUT_INVALID"
  | "PERMISSION_CURRENT_UNPUBLISHED"
  | "PERMISSION_CURRENT_MISMATCH"
  | "PERMISSION_CURRENT_NOT_FOUND"
  | "PERMISSION_CURRENT_CONFLICT"
  | "PERMISSION_CURRENT_INVALID"
  | "IDEMPOTENCY_CONFLICT";

export type RootPermissionCurrentDomainResultV1<T> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: RootPermissionCurrentDomainErrorCodeV1 }>;

export type RootPermissionCurrentTransitionValueV1 = Readonly<{
  readonly status: "applied" | "replay" | "no_change";
  readonly write: boolean;
  readonly binding: RootPermissionCurrentBindingV1;
}>;

export type RootPermissionCurrentTransitionResultV1 =
  | RootPermissionCurrentTransitionValueV1
  | Readonly<{ readonly status: "error"; readonly code: RootPermissionCurrentDomainErrorCodeV1 }>;

const VIEW_KEYS = Object.freeze(["schemaVersion", "contextRef", "currentRef", "relationRevision"] as const);
const BINDING_KEYS = Object.freeze(["schemaVersion", "currentRef", "relationRevision", "lastCommand"] as const);
const LAST_COMMAND_KEYS = Object.freeze([
  "kind",
  "idempotencyKey",
  "commandFingerprint",
  "compositionRef",
  "candidateRef",
] as const);
const TRANSITION_KEYS = Object.freeze(["schemaVersion", "binding", "command", "facts"] as const);
const COMMAND_KEYS = Object.freeze([
  "kind",
  "idempotencyKey",
  "commandFingerprint",
  "compositionRef",
  "candidateRef",
] as const);
const ATTACH_FACTS_KEYS = Object.freeze(["parent"] as const);
const REPLACE_FACTS_KEYS = Object.freeze([
  "runState",
  "runRevision",
  "runRef",
  "contextRef",
  "expectedRunRevision",
  "expectedRelationRevision",
  "storedCompositionRef",
] as const);
const IDENTITY_KEYS = Object.freeze(["schemaVersion", "candidateRef", "parent"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const ENVELOPE_REQUIRED = Object.freeze(["schemaVersion", "run"] as const);
const ENVELOPE_OPTIONAL = Object.freeze(["currentBinding"] as const);
const REPLACEABLE_STATES = Object.freeze(["prepared", "running", "waiting-input", "paused"] as const);
const TEXT_ENCODER = new TextEncoder();
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

type TransitionCommandV1 = Readonly<{
  kind: "attach" | "replace";
  idempotencyKey: string;
  commandFingerprint: CommandFingerprintV1;
  compositionRef: AgentResolutionReceiptRefV1;
  candidateRef: PermissionSnapshotRefV1;
}>;

type ReplaceFactsV1 = Readonly<{
  runState: AgentRunState;
  runRevision: number;
  runRef: ExactRef<"agent-run">;
  contextRef: ExactRef<"agent-run">;
  expectedRunRevision: number;
  expectedRelationRevision: number;
  storedCompositionRef: AgentResolutionReceiptRefV1;
}>;

function fail(code: RootPermissionCurrentDomainErrorCodeV1): RootPermissionCurrentTransitionResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function viewFail(): RootPermissionCurrentDomainResultV1<RootPermissionCurrentViewV1> {
  return Object.freeze({ status: "error" as const, code: "AGENT_INPUT_INVALID" as const });
}

function identityFail(
  code: "PERMISSION_CURRENT_UNPUBLISHED" | "PERMISSION_CURRENT_MISMATCH" | "PERMISSION_CURRENT_INVALID",
): RootPermissionCurrentDomainResultV1<RootPermissionCandidateIdentityV1> {
  return Object.freeze({ status: "error" as const, code });
}

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return typeof value === "string" && utf8Len(value) >= 1 && utf8Len(value) <= 256 && ID_PATTERN.test(value);
}

function isRelationRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= ROOT_PERMISSION_RELATION_REVISION_MAX
  );
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function decodeRef<K extends string>(input: unknown, kind: K, revisionPinned?: number): ExactRef<K> | undefined {
  const snapshot = readClosedDataObject(input, REF_KEYS);
  if (!snapshot) return undefined;
  const nextKind = snapshotValue(snapshot, "kind");
  const id = snapshotValue(snapshot, "id");
  const revision = snapshotValue(snapshot, "revision");
  if (nextKind !== kind || !isExactId(id) || !isDomainRevision(revision)) return undefined;
  if (revisionPinned !== undefined && !Object.is(revision, revisionPinned)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function decodePermissionSnapshotRefV1(input: unknown): PermissionSnapshotRefV1 | undefined {
  return decodeRef(input, PERMISSION_SNAPSHOT_KIND, 1);
}

function decodeReceiptRef(input: unknown): AgentResolutionReceiptRefV1 | undefined {
  return decodeRef(input, "agent-resolution-receipt");
}

function decodeRunRef(input: unknown): ExactRef<"agent-run"> | undefined {
  return decodeRef(input, "agent-run");
}

function decodeLastCommand(input: unknown): RootPermissionCurrentLastCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, LAST_COMMAND_KEYS);
  if (!snapshot) return undefined;
  const kind = snapshotValue(snapshot, "kind");
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const commandFingerprint = snapshotValue(snapshot, "commandFingerprint");
  const compositionRef = decodeReceiptRef(snapshotValue(snapshot, "compositionRef"));
  const candidateRef = decodePermissionSnapshotRefV1(snapshotValue(snapshot, "candidateRef"));
  if (
    (kind !== "attach" && kind !== "replace") ||
    !isDomainId(idempotencyKey) ||
    !isDomainFingerprint(commandFingerprint) ||
    !compositionRef ||
    !candidateRef
  ) {
    return undefined;
  }
  return Object.freeze({
    kind,
    idempotencyKey,
    commandFingerprint,
    compositionRef,
    candidateRef,
  });
}

export function decodeRootPermissionCurrentBindingV1(
  input: unknown,
): RootPermissionCurrentBindingV1 | undefined {
  const snapshot = readClosedDataObject(input, BINDING_KEYS);
  if (!snapshot || !Object.is(snapshotValue(snapshot, "schemaVersion"), 1)) return undefined;
  const currentRef = decodePermissionSnapshotRefV1(snapshotValue(snapshot, "currentRef"));
  const relationRevision = snapshotValue(snapshot, "relationRevision");
  const lastCommand = decodeLastCommand(snapshotValue(snapshot, "lastCommand"));
  if (!currentRef || !isRelationRevision(relationRevision) || !lastCommand) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    currentRef,
    relationRevision,
    lastCommand,
  });
}

export function decodeAgentRunStoreEnvelopeV1(input: unknown): AgentRunStoreEnvelopeV1 | undefined {
  const snapshot = readClosedDataObject(input, ENVELOPE_REQUIRED, ENVELOPE_OPTIONAL);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  const decoded = decodeAgentRunRecordV1(snapshotValue(snapshot, "run"));
  if (decoded.status !== "ok") return undefined;
  if (!snapshotHas(snapshot, "currentBinding")) {
    return Object.freeze({ schemaVersion: 1 as const, run: decoded.value });
  }
  const currentBinding = decodeRootPermissionCurrentBindingV1(snapshotValue(snapshot, "currentBinding"));
  if (!currentBinding) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    run: decoded.value,
    currentBinding,
  });
}

export function readAttachedBindingV1(
  value: AgentRunStoreEnvelopeV1,
): RootPermissionCurrentBindingV1 | undefined {
  if (!("currentBinding" in value)) return undefined;
  return value.currentBinding;
}

export function assembleAttachedAgentRunStoreEnvelopeV1(
  run: AgentRunRecordV1,
  binding: RootPermissionCurrentBindingV1,
): AgentRunStoreEnvelopeV1 {
  return freezeDeep({
    schemaVersion: 1 as const,
    run,
    currentBinding: binding,
  });
}

export function copyAgentRunStoreEnvelopeV1(
  value: AgentRunStoreEnvelopeV1,
  after: AgentRunRecordV1,
): AgentRunStoreEnvelopeV1 {
  const binding = readAttachedBindingV1(value);
  if (binding === undefined) {
    return Object.freeze({ schemaVersion: 1 as const, run: after });
  }
  return assembleAttachedAgentRunStoreEnvelopeV1(after, binding);
}

function decodeCommand(input: unknown): TransitionCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, COMMAND_KEYS);
  if (!snapshot) return undefined;
  const kind = snapshotValue(snapshot, "kind");
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const commandFingerprint = snapshotValue(snapshot, "commandFingerprint");
  const compositionRef = decodeReceiptRef(snapshotValue(snapshot, "compositionRef"));
  const candidateRef = decodePermissionSnapshotRefV1(snapshotValue(snapshot, "candidateRef"));
  if (
    (kind !== "attach" && kind !== "replace") ||
    !isDomainId(idempotencyKey) ||
    !isDomainFingerprint(commandFingerprint) ||
    !compositionRef ||
    !candidateRef
  ) {
    return undefined;
  }
  return Object.freeze({
    kind,
    idempotencyKey,
    commandFingerprint,
    compositionRef,
    candidateRef,
  });
}

function decodeAttachFacts(input: unknown): { parent: null } | undefined {
  const snapshot = readClosedDataObject(input, ATTACH_FACTS_KEYS);
  if (!snapshot) return undefined;
  if (snapshotValue(snapshot, "parent") !== null) return undefined;
  return Object.freeze({ parent: null });
}

function decodeReplaceFacts(input: unknown): ReplaceFactsV1 | undefined {
  const snapshot = readClosedDataObject(input, REPLACE_FACTS_KEYS);
  if (!snapshot) return undefined;
  const runState = snapshotValue(snapshot, "runState");
  const runRevision = snapshotValue(snapshot, "runRevision");
  const runRef = decodeRunRef(snapshotValue(snapshot, "runRef"));
  const contextRef = decodeRunRef(snapshotValue(snapshot, "contextRef"));
  const expectedRunRevision = snapshotValue(snapshot, "expectedRunRevision");
  const expectedRelationRevision = snapshotValue(snapshot, "expectedRelationRevision");
  const storedCompositionRef = decodeReceiptRef(snapshotValue(snapshot, "storedCompositionRef"));
  if (
    !isAgentRunState(runState) ||
    !isDomainRevision(runRevision) ||
    !runRef ||
    !contextRef ||
    !isDomainRevision(expectedRunRevision) ||
    !isRelationRevision(expectedRelationRevision) ||
    !storedCompositionRef
  ) {
    return undefined;
  }
  return Object.freeze({
    runState,
    runRevision,
    runRef,
    contextRef,
    expectedRunRevision,
    expectedRelationRevision,
    storedCompositionRef,
  });
}

function bindingFrom(
  command: TransitionCommandV1,
  currentRef: PermissionSnapshotRefV1,
  relationRevision: number,
): RootPermissionCurrentBindingV1 {
  return freezeDeep({
    schemaVersion: 1 as const,
    currentRef,
    relationRevision,
    lastCommand: {
      kind: command.kind,
      idempotencyKey: command.idempotencyKey,
      commandFingerprint: command.commandFingerprint,
      compositionRef: command.compositionRef,
      candidateRef: command.candidateRef,
    },
  });
}

function applied(binding: RootPermissionCurrentBindingV1): RootPermissionCurrentTransitionResultV1 {
  return freezeDeep({ status: "applied" as const, write: true as const, binding });
}

function replayed(binding: RootPermissionCurrentBindingV1): RootPermissionCurrentTransitionResultV1 {
  return freezeDeep({ status: "replay" as const, write: false as const, binding });
}

function unchanged(binding: RootPermissionCurrentBindingV1): RootPermissionCurrentTransitionResultV1 {
  return freezeDeep({ status: "no_change" as const, write: false as const, binding });
}

function lastCommandMatch(
  binding: RootPermissionCurrentBindingV1,
  command: TransitionCommandV1,
): "replay" | "conflict" | "fresh" {
  const last = binding.lastCommand;
  if (last.idempotencyKey !== command.idempotencyKey) return "fresh";
  if (last.kind === command.kind && last.commandFingerprint === command.commandFingerprint) {
    return "replay";
  }
  if (last.kind === command.kind && refsEqual(last.candidateRef, command.candidateRef)) {
    return "replay";
  }
  return "conflict";
}

function applyAttach(
  binding: RootPermissionCurrentBindingV1 | null,
  command: TransitionCommandV1,
  facts: { parent: null },
): RootPermissionCurrentTransitionResultV1 {
  if (facts.parent !== null) return fail("PERMISSION_CURRENT_INVALID");
  if (binding !== null) {
    const match = lastCommandMatch(binding, command);
    if (match === "replay") return replayed(binding);
    if (match === "conflict") return fail("IDEMPOTENCY_CONFLICT");
    return fail("PERMISSION_CURRENT_INVALID");
  }
  return applied(bindingFrom(command, command.candidateRef, 1));
}

function applyReplace(
  binding: RootPermissionCurrentBindingV1 | null,
  command: TransitionCommandV1,
  facts: ReplaceFactsV1,
): RootPermissionCurrentTransitionResultV1 {
  if (binding === null) return fail("PERMISSION_CURRENT_NOT_FOUND");
  if (!refsEqual(facts.contextRef, facts.runRef)) return fail("PERMISSION_CURRENT_CONFLICT");
  const match = lastCommandMatch(binding, command);
  if (match === "replay") return replayed(binding);
  if (match === "conflict") return fail("IDEMPOTENCY_CONFLICT");
  if (!(REPLACEABLE_STATES as readonly string[]).includes(facts.runState)) {
    return fail("PERMISSION_CURRENT_INVALID");
  }
  if (
    facts.expectedRunRevision !== facts.runRevision ||
    facts.expectedRelationRevision !== binding.relationRevision
  ) {
    return fail("PERMISSION_CURRENT_CONFLICT");
  }
  if (!refsEqual(command.compositionRef, facts.storedCompositionRef)) {
    return fail("PERMISSION_CURRENT_INVALID");
  }
  if (refsEqual(command.candidateRef, binding.currentRef)) {
    return unchanged(binding);
  }
  if (binding.relationRevision >= ROOT_PERMISSION_RELATION_REVISION_MAX) {
    return fail("PERMISSION_CURRENT_INVALID");
  }
  return applied(bindingFrom(command, command.candidateRef, binding.relationRevision + 1));
}

export function compileRootPermissionCurrentViewV1(
  input: unknown,
): RootPermissionCurrentDomainResultV1<RootPermissionCurrentViewV1> {
  const snapshot = readClosedDataObject(input, VIEW_KEYS);
  if (!snapshot || !Object.is(snapshotValue(snapshot, "schemaVersion"), 1)) {
    return viewFail();
  }
  const context = validateRootPermissionContextRefV1(Object.freeze({
    schemaVersion: 1 as const,
    contextRef: snapshotValue(snapshot, "contextRef"),
  }));
  if (context.status !== "ok") return viewFail();
  const currentRef = decodePermissionSnapshotRefV1(snapshotValue(snapshot, "currentRef"));
  const relationRevision = snapshotValue(snapshot, "relationRevision");
  if (!currentRef || !isRelationRevision(relationRevision)) return viewFail();
  return freezeDeep({
    status: "ok" as const,
    value: {
      schemaVersion: 1 as const,
      contextRef: context.value.contextRef,
      currentRef,
      relationRevision,
    },
  });
}

export function decodeRootPermissionCandidateIdentityV1(
  input: unknown,
  requested: PermissionSnapshotRefV1,
): RootPermissionCurrentDomainResultV1<RootPermissionCandidateIdentityV1> {
  const snapshot = readClosedDataObject(input, IDENTITY_KEYS);
  if (!snapshot || !Object.is(snapshotValue(snapshot, "schemaVersion"), 1)) {
    return identityFail("PERMISSION_CURRENT_UNPUBLISHED");
  }
  const candidateRef = decodePermissionSnapshotRefV1(snapshotValue(snapshot, "candidateRef"));
  if (!candidateRef) return identityFail("PERMISSION_CURRENT_UNPUBLISHED");
  if (!refsEqual(candidateRef, requested)) return identityFail("PERMISSION_CURRENT_MISMATCH");
  if (snapshotValue(snapshot, "parent") !== null) return identityFail("PERMISSION_CURRENT_INVALID");
  return freezeDeep({
    status: "ok" as const,
    value: {
      schemaVersion: 1 as const,
      candidateRef,
      parent: null,
    },
  });
}

export function transitionRootPermissionCurrentV1(
  input: unknown,
): RootPermissionCurrentTransitionResultV1 {
  const snapshot = readClosedDataObject(input, TRANSITION_KEYS);
  if (!snapshot || !Object.is(snapshotValue(snapshot, "schemaVersion"), 1)) {
    return fail("AGENT_INPUT_INVALID");
  }
  const command = decodeCommand(snapshotValue(snapshot, "command"));
  if (!command) return fail("AGENT_INPUT_INVALID");
  const bindingRaw = snapshotValue(snapshot, "binding");
  let binding: RootPermissionCurrentBindingV1 | null;
  if (bindingRaw === null) {
    binding = null;
  } else {
    const decoded = decodeRootPermissionCurrentBindingV1(bindingRaw);
    if (!decoded) return fail("AGENT_INPUT_INVALID");
    binding = decoded;
  }
  if (command.kind === "attach") {
    const facts = decodeAttachFacts(snapshotValue(snapshot, "facts"));
    if (!facts) {
      if (readClosedDataObject(snapshotValue(snapshot, "facts"), ATTACH_FACTS_KEYS)) {
        return fail("PERMISSION_CURRENT_INVALID");
      }
      return fail("AGENT_INPUT_INVALID");
    }
    return applyAttach(binding, command, facts);
  }
  const facts = decodeReplaceFacts(snapshotValue(snapshot, "facts"));
  if (!facts) return fail("AGENT_INPUT_INVALID");
  return applyReplace(binding, command, facts);
}

export function compileStoredRootPermissionCurrentViewV1(
  runRef: ExactRef<"agent-run">,
  binding: RootPermissionCurrentBindingV1,
): RootPermissionCurrentDomainResultV1<RootPermissionCurrentViewV1> {
  return compileRootPermissionCurrentViewV1(Object.freeze({
    schemaVersion: 1 as const,
    contextRef: cloneRef(runRef),
    currentRef: cloneRef(binding.currentRef),
    relationRevision: binding.relationRevision,
  }));
}
