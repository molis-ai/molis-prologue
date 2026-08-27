import { readFileSync } from "node:fs";

import { resolveDefaultExecutorV1 } from "../agent/core/application/default-executor-resolver.js";
import { mergeContinueResolutionV1 } from "../agent/core/application/resolution-continue.js";
import { mergeResolutionV1 } from "../agent/core/application/resolution-merge.js";
import { projectResolutionExplanationV1 } from "../agent/core/application/project-resolution-explanation.js";
import { resolveStartInputV1 } from "../agent/adapters/resolve-start-input.js";
import { verifyPreparedIntentV1 } from "../agent/core/application/verify-prepared-intent.js";
import {
  canonicalizeAgentContinueInput,
  canonicalizeAgentStartInput,
} from "../agent/core/domain/start-input.js";
import { encodeCanonicalJsonValueV1 } from "../kernel/canonical-json.js";
import { sha256Digest } from "../kernel/sha256.js";
import {
  buildAgentContinueInputV1,
  buildAgentStartInputV1,
  buildExplainEnvelopeV1,
  buildScriptedIntentEnvelopeV1,
  buildScriptedResolverPortsV1,
  buildScriptedResolveStartHarnessV1,
  RESOLUTION_TEST_OWNER_V1,
  type AgentInputBuilderReasonCodeV1,
  type ScriptedResolveStartHarnessV1,
} from "./agent-input-builder.js";

export type ResolutionFixtureIdV1 =
  | "FX-ITEM-07-001-schema"
  | "FX-ITEM-07-001-executor"
  | "FX-ITEM-07-001-merge"
  | "FX-ITEM-07-001"
  | "FX-ITEM-07-002"
  | "FX-ITEM-07-003"
  | "FX-ITEM-07-001-explain"
  | "FX-ITEM-07-004";

export type ResolutionOperationV1 =
  | "canonicalize-start"
  | "canonicalize-continue"
  | "resolve-default-executor"
  | "merge-resolution"
  | "resolve-start"
  | "verify-intent"
  | "merge-continue"
  | "explain-resolution"
  | "freeze-race";

export const RESOLUTION_FIXTURE_PATHS_V1 = Object.freeze({
  "FX-ITEM-07-001-schema": "packages/sdk/test/fixtures/item-07/start-input.v1.json",
  "FX-ITEM-07-001-executor": "packages/sdk/test/fixtures/item-07/default-executor.v1.json",
  "FX-ITEM-07-001-merge": "packages/sdk/test/fixtures/item-07/resolution-merge.v1.json",
  "FX-ITEM-07-001": "packages/sdk/test/fixtures/item-07/start-resolution.v1.json",
  "FX-ITEM-07-002": "packages/sdk/test/fixtures/item-07/intent-integrity.v1.json",
  "FX-ITEM-07-003": "packages/sdk/test/fixtures/item-07/continue-overrides.v1.json",
  "FX-ITEM-07-001-explain": "packages/sdk/test/fixtures/item-07/resolution-explanation.v1.json",
  "FX-ITEM-07-004": "packages/sdk/test/fixtures/item-07/freeze-races.v1.json",
} as const);

export const RESOLUTION_FIXTURE_REQUIRED_IDS_V1 = Object.freeze({
  "FX-ITEM-07-001-schema": Object.freeze([
    "start-min",
    "start-all-optional",
    "start-mode-explicit-build",
    "start-refinement-explicit-on",
    "start-list-sorted",
    "start-list-unsorted",
    "continue-user-input",
    "continue-committed-observations",
    "continue-retry-boundary",
    "continue-with-overrides",
    "start-budget-absent-host-present",
    "start-budget-onesided-cost-input-only",
    "start-budget-onesided-cost-host-only",
    "start-duplicate-exact-ref",
    "start-list-overflow",
    "start-collaborator-overflow",
    "start-budget-invalid-range",
    "start-budget-exceeds-host",
    "start-budget-onesided-cost-exceeds-host",
    "start-context-invalid-host-budget",
    "start-prompt-missing-kind",
    "start-prompt-invalid-kind",
    "start-prompt-unknown-variant-key",
    "continue-missing-variant-field",
    "start-forbidden-owner-key",
    "start-forbidden-owner-on-ref",
    "start-forbidden-owner-on-list-item",
    "start-list-overflow-with-owner-item",
    "start-forbidden-snapshot-key",
    "start-forbidden-hash-key",
    "start-forbidden-composition-key",
    "start-prompt-not-in-error",
    "continue-forbidden-owner-in-overrides",
    "start-expires-at-invalid",
    "start-expires-at-hostile",
    "start-missing-prompt",
  ]),
  "FX-ITEM-07-001-executor": Object.freeze([
    "default-min-all-off",
    "default-min-all-on",
    "character-selected",
    "collaborators-only",
    "policy-selected",
    "unrequested-skill-off",
    "character-ref-module-off",
    "collaborators-module-off",
    "skill-refs-module-off",
    "memory-module-off",
    "mcp-module-off",
    "tool-allowlist-module-off",
    "artifact-refs-module-off",
    "permissions-module-off",
    "multi-unavailable-first-error",
    "character-stale",
    "character-not-found",
    "character-disabled",
    "character-silent-latest",
    "capability-timeout",
    "policy-cancelled",
    "envelope-unknown-key",
    "command-forbidden-snapshot-key",
    "command-prompt-not-in-error",
  ]),
  "FX-ITEM-07-001-merge": Object.freeze([
    "merge-min-default",
    "runtime-skill-inherit",
    "start-skill-replace",
    "character-then-start-skill",
    "tool-allow-narrow",
    "tool-deny-and-unavailable",
    "artifact-start-introduce",
    "budget-inherit-clip",
    "budget-start-within",
    "profile-selected-ok",
    "mode-start-plan",
    "skill-intents-ok",
    "start-skill-outside-runtime",
    "start-skill-no-runtime-max",
    "start-tool-expand",
    "start-posture-escalate",
    "start-ruleset-escalate",
    "start-budget-escalate",
    "memory-inject-escalate",
    "skill-ambiguous-rev",
    "intent-not-in-set",
    "default-with-character-layer",
    "character-layer-missing",
    "envelope-snapshot-key",
    "command-prompt-not-in-error",
  ]),
  "FX-ITEM-07-001": Object.freeze([
    "min-default",
    "replay-same",
    "conflict-different-prompt",
    "skill-freeze",
    "character-freeze",
    "empty-tool-skip",
    "session-stale",
    "unavailable-skill",
    "merge-escalate",
    "decode-invalid",
    "lookup-stale",
    "freeze-stale",
    "pre-abort",
    "no-snapshot-key",
    "prompt-not-in-error",
  ]),
  "FX-ITEM-07-002": Object.freeze([
    "verify-min",
    "hash-mismatch",
    "expired",
    "ref-stale",
    "owner-mismatch",
    "run-mismatch",
    "run-absent-ok",
    "args-not-in-error",
  ]),
  "FX-ITEM-07-003": Object.freeze([
    "continue-min",
    "skill-narrow",
    "skill-expand",
    "tool-allow",
    "model-unprovable",
    "memory-unprovable",
    "budget-ok",
    "budget-up",
    "plan-to-build-deny",
    "plan-to-build-ok",
    "mode-illegal",
    "prompt-not-in-error",
  ]),
  "FX-ITEM-07-001-explain": Object.freeze([
    "explain-min",
    "tool-allow-narrow",
    "skill-replace",
    "tool-deny-unavailable",
    "budget-clip",
    "owner-mismatch",
    "receipt-mismatch",
    "fingerprint-tamper",
    "merge-rejected",
    "prompt-not-in-error",
  ]),
  "FX-ITEM-07-004": Object.freeze([
    "same-revision-set",
    "mixed-revision",
  ]),
} as const);

export type LoadedResolutionFixtureV1 = Readonly<{
  schemaVersion: 1;
  fixtureId: ResolutionFixtureIdV1;
  contractVersion: 1;
  cases: readonly Readonly<{
    id: string;
    operation: ResolutionOperationV1;
    input: unknown;
    expected: unknown;
    context?: unknown;
    ports?: unknown;
  }>[];
}>;

export type LoadResolutionFixtureResultV1 =
  | Readonly<{ status: "loaded"; fixture: LoadedResolutionFixtureV1 }>
  | Readonly<{ status: "invalid"; field: string; reasonCode: AgentInputBuilderReasonCodeV1 }>;

export type ResolutionProductionArgsV1 =
  | Readonly<{
      kind: "canonicalize";
      input: unknown;
      context: unknown;
    }>
  | Readonly<{
      kind: "executor";
      envelope: unknown;
      ports: unknown;
    }>
  | Readonly<{
      kind: "merge";
      envelope: unknown;
    }>
  | Readonly<{
      kind: "resolve-start";
      envelope: unknown;
      observers: ScriptedResolveStartHarnessV1["observers"];
    }>
  | Readonly<{
      kind: "intent";
      envelope: unknown;
    }>
  | Readonly<{
      kind: "continue";
      envelope: unknown;
    }>
  | Readonly<{
      kind: "explain";
      envelope: unknown;
    }>;

export type MaterializeResolutionCaseResultV1 =
  | Readonly<{
      status: "ready";
      operation: ResolutionOperationV1;
      productionArgs: ResolutionProductionArgsV1;
      expected: unknown;
    }>
  | Readonly<{ status: "invalid"; field: string; reasonCode: AgentInputBuilderReasonCodeV1 }>;

const FIXTURE_IDS = Object.freeze(Object.keys(RESOLUTION_FIXTURE_PATHS_V1) as ResolutionFixtureIdV1[]);
const FIXTURE_ID_SET = new Set<string>(FIXTURE_IDS);
const ROOT_KEYS = Object.freeze(["schemaVersion", "fixtureId", "contractVersion", "cases"] as const);
const CASE_REQUIRED = Object.freeze(["id", "operation", "input", "expected"] as const);
const OPERATIONS = new Set<string>([
  "canonicalize-start",
  "canonicalize-continue",
  "resolve-default-executor",
  "merge-resolution",
  "resolve-start",
  "verify-intent",
  "merge-continue",
  "explain-resolution",
  "freeze-race",
]);

const DEFAULT_CONTEXT = Object.freeze({
  schemaVersion: 1,
  owner: RESOLUTION_TEST_OWNER_V1,
});
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const CHAR_REF = Object.freeze({ kind: "character" as const, id: "character.example", revision: 1 });
const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const SKILL_B = Object.freeze({ kind: "skill" as const, id: "skill.b", revision: 1 });
const TOOL_B = Object.freeze({ kind: "tool" as const, id: "tool.b", revision: 1 });
const LAYER_EMPTY = Object.freeze({ schemaVersion: 1 as const });
const LAYER_CHAR = Object.freeze({ schemaVersion: 1 as const, ref: CHAR_REF });
const SECRET_PROMPT = "SECRET_PROMPT_BODY_TOKEN";
const UTF8 = new TextEncoder();
const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(value);
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return Object.freeze({ keys: Object.freeze(keys), values });
  } catch {
    return undefined;
  }
}

function invalidLoad(
  field: string,
  reasonCode: AgentInputBuilderReasonCodeV1,
): LoadResolutionFixtureResultV1 {
  return Object.freeze({ status: "invalid", field, reasonCode });
}

function invalidMaterialize(
  field: string,
  reasonCode: AgentInputBuilderReasonCodeV1,
): MaterializeResolutionCaseResultV1 {
  return Object.freeze({ status: "invalid", field, reasonCode });
}

function extraKey(keys: readonly string[], allow: ReadonlySet<string>): string | undefined {
  const unknown: string[] = [];
  for (const key of keys) {
    if (!allow.has(key)) unknown.push(key);
  }
  unknown.sort();
  return unknown[0];
}

function freezeJson(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return Object.freeze(value.map((item) => freezeJson(item)));
  }
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    copy[key] = freezeJson((value as Record<string, unknown>)[key]);
  }
  return Object.freeze(copy);
}

function pathnameMatches(url: URL, relativePath: string): boolean {
  const pathname = url.pathname;
  return pathname === relativePath || pathname.endsWith(`/${relativePath}`);
}

export function loadResolutionFixtureV1(input: {
  fixtureId: ResolutionFixtureIdV1;
  url: URL;
}): LoadResolutionFixtureResultV1 {
  try {
    const request = readClosedObject(input);
    if (!request) return invalidLoad("/input", "invalid_shape");
    const unknown = extraKey(request.keys, new Set(["fixtureId", "url"]));
    if (unknown !== undefined) return invalidLoad(`/input/${unknown}`, "unknown_key");
    if (!request.values.has("fixtureId")) return invalidLoad("/input/fixtureId", "missing_field");
    if (!request.values.has("url")) return invalidLoad("/input/url", "missing_field");
    const fixtureId = request.values.get("fixtureId");
    const url = request.values.get("url");
    if (typeof fixtureId !== "string" || !FIXTURE_ID_SET.has(fixtureId)) {
      return invalidLoad("/input/fixtureId", "invalid_shape");
    }
    if (!(url instanceof URL)) return invalidLoad("/input/url", "invalid_shape");
    const expectedPath = RESOLUTION_FIXTURE_PATHS_V1[fixtureId as ResolutionFixtureIdV1];
    if (!pathnameMatches(url, expectedPath)) {
      return invalidLoad("/input/url", "invalid_shape");
    }
    const parsed: unknown = JSON.parse(readFileSync(url, "utf8"));
    const root = readClosedObject(parsed);
    if (!root) return invalidLoad("/input", "invalid_shape");
    const rootUnknown = extraKey(root.keys, new Set(ROOT_KEYS));
    if (rootUnknown !== undefined) return invalidLoad(`/${rootUnknown}`, "unknown_key");
    for (const key of ROOT_KEYS) {
      if (!root.values.has(key)) return invalidLoad(`/${key}`, "missing_field");
    }
    if (root.values.get("schemaVersion") !== 1) return invalidLoad("/schemaVersion", "invalid_shape");
    if (root.values.get("contractVersion") !== 1) return invalidLoad("/contractVersion", "invalid_shape");
    if (root.values.get("fixtureId") !== fixtureId) return invalidLoad("/fixtureId", "invalid_shape");
    const cases = root.values.get("cases");
    if (!Array.isArray(cases)) return invalidLoad("/cases", "invalid_shape");
    const loadedCases: LoadedResolutionFixtureV1["cases"][number][] = [];
    for (const [index, row] of cases.entries()) {
      const caseObject = readClosedObject(row);
      if (!caseObject) return invalidLoad(`/cases/${index}`, "invalid_shape");
      for (const key of CASE_REQUIRED) {
        if (!caseObject.values.has(key)) return invalidLoad(`/cases/${index}/${key}`, "missing_field");
      }
      const operation = caseObject.values.get("operation");
      const id = caseObject.values.get("id");
      if (typeof id !== "string") return invalidLoad(`/cases/${index}/id`, "invalid_shape");
      if (typeof operation !== "string" || !OPERATIONS.has(operation)) {
        return invalidLoad(`/cases/${index}/operation`, "invalid_shape");
      }
      const loaded: {
        id: string;
        operation: ResolutionOperationV1;
        input: unknown;
        expected: unknown;
        context?: unknown;
        ports?: unknown;
      } = {
        id,
        operation: operation as ResolutionOperationV1,
        input: caseObject.values.get("input"),
        expected: caseObject.values.get("expected"),
      };
      if (caseObject.values.has("context")) loaded.context = caseObject.values.get("context");
      if (caseObject.values.has("ports")) loaded.ports = caseObject.values.get("ports");
      loadedCases.push(Object.freeze(loaded));
    }
    return Object.freeze({
      status: "loaded",
      fixture: Object.freeze({
        schemaVersion: 1 as const,
        fixtureId: fixtureId as ResolutionFixtureIdV1,
        contractVersion: 1 as const,
        cases: Object.freeze(loadedCases),
      }),
    });
  } catch {
    return invalidLoad("/input", "invalid_shape");
  }
}

function startCommandFromVariant(input: ClosedObject): Record<string, unknown> {
  const variant = input.values.get("variant");
  const idempotencyKey = input.values.get("idempotencyKey");
  const base: Record<string, unknown> = {
    schemaVersion: 1,
    sessionRef: SESSION_REF,
    idempotencyKey,
    prompt: { kind: "text", text: variant === "conflict-prompt" ? "other" : "ok" },
  };
  if (variant === "missing-session") {
    return {
      schemaVersion: 1,
      idempotencyKey,
      prompt: { kind: "text", text: "ok" },
    };
  }
  if (variant === "secret-prompt-bad-executor") {
    return {
      schemaVersion: 1,
      sessionRef: SESSION_REF,
      idempotencyKey,
      prompt: { kind: "text", text: SECRET_PROMPT },
      characterRef: "bad",
    };
  }
  if (variant === "skills" || variant === "escalate-skill") {
    base.skillRefs = variant === "escalate-skill" ? [SKILL_B] : [SKILL_B, SKILL_A];
  }
  if (variant === "character") {
    base.characterRef = CHAR_REF;
  }
  return base;
}

function layersFromVariant(input: ClosedObject): Record<string, unknown> {
  const variant = input.values.get("variant");
  if (variant === "escalate-skill") {
    return {
      runtime: { schemaVersion: 1, skillRefs: [SKILL_A] },
      host: LAYER_EMPTY,
    };
  }
  if (variant === "skills") {
    return {
      runtime: { schemaVersion: 1, skillRefs: [SKILL_A, SKILL_B] },
      host: LAYER_EMPTY,
    };
  }
  if (variant === "character") {
    return { runtime: LAYER_EMPTY, host: LAYER_EMPTY, character: LAYER_CHAR };
  }
  return { runtime: LAYER_EMPTY, host: LAYER_EMPTY };
}

function harnessPlanFromVariant(
  input: unknown,
  store: unknown,
): Record<string, unknown> {
  const object = readClosedObject(input);
  if (!object) {
    return { schemaVersion: 1 };
  }
  if (object.values.has("startInput")) {
    const plan: Record<string, unknown> = {
      schemaVersion: 1,
      startInput: object.values.get("startInput"),
      runtime: object.values.get("runtime") ?? {
        schemaVersion: 1,
        owner: RESOLUTION_TEST_OWNER_V1,
      },
      layers: object.values.get("layers") ?? { runtime: LAYER_EMPTY, host: LAYER_EMPTY },
    };
    if (object.values.has("session")) plan.session = object.values.get("session");
    if (object.values.has("lookup")) plan.lookup = object.values.get("lookup");
    if (object.values.has("freezeThrow")) plan.freezeThrow = object.values.get("freezeThrow");
    if (object.values.has("skillUnavailable")) {
      plan.skillUnavailable = object.values.get("skillUnavailable");
    }
    if (object.values.has("aborted")) plan.aborted = object.values.get("aborted");
    if (object.values.has("clock")) plan.clock = object.values.get("clock");
    if (object.values.has("capabilityContextDigest")) {
      plan.capabilityContextDigest = object.values.get("capabilityContextDigest");
    }
    if (store !== undefined) plan.store = store;
    else if (object.values.has("store")) plan.store = object.values.get("store");
    return plan;
  }
  const plan: Record<string, unknown> = {
    schemaVersion: 1,
    startInput: startCommandFromVariant(object),
    runtime: { schemaVersion: 1, owner: RESOLUTION_TEST_OWNER_V1 },
    layers: layersFromVariant(object),
  };
  if (object.values.has("session")) plan.session = object.values.get("session");
  if (object.values.has("lookup")) plan.lookup = object.values.get("lookup");
  if (object.values.has("freezeThrow")) plan.freezeThrow = object.values.get("freezeThrow");
  if (object.values.has("skillUnavailable")) {
    plan.skillUnavailable = object.values.get("skillUnavailable");
  }
  if (object.values.has("aborted")) plan.aborted = object.values.get("aborted");
  if (store !== undefined) plan.store = store;
  return plan;
}

function intentPlanFromRow(input: unknown): Record<string, unknown> {
  const object = readClosedObject(input);
  const variant = object?.values.get("variant") ?? input;
  return { variant };
}

function copyRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) return {};
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    copy[key] = (value as Record<string, unknown>)[key];
  }
  return copy;
}

function independentReceiptFingerprint(input: {
  sessionRef: unknown;
  executor: unknown;
  skillRefs: unknown;
  toolRefs: unknown;
  mcpServerRefs: unknown;
  contextMountRefs: unknown;
  mode: unknown;
  inputFingerprint: unknown;
  budget?: unknown;
}): `sha256:${string}` {
  const facts: Record<string, unknown> = {
    schemaVersion: 1,
    sessionRef: input.sessionRef,
    state: "committed",
    executor: input.executor,
    skillRefs: input.skillRefs,
    toolRefs: input.toolRefs,
    mcpServerRefs: input.mcpServerRefs,
    contextMountRefs: input.contextMountRefs,
    mode: input.mode,
    inputFingerprint: input.inputFingerprint,
  };
  if (input.budget !== undefined) facts.budget = input.budget;
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: facts,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    return sha256Digest(UTF8.encode("invalid-receipt-fingerprint"));
  }
  const prefix = UTF8.encode("prologue-agent-resolution-receipt-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

function applyExplainTampers(
  envelope: Record<string, unknown>,
  rowInput: unknown,
  expected: unknown,
): Record<string, unknown> {
  const expectedObject = readClosedObject(expected);
  const inputObject = readClosedObject(rowInput);
  const reasonCode = expectedObject?.values.get("reasonCode");
  const next = copyRecord(envelope);
  if (inputObject?.values.has("receipt")) {
    next.receipt = freezeJson(inputObject.values.get("receipt"));
  }
  if (reasonCode === "not_authorized") {
    const rebuilt = buildExplainEnvelopeV1({
      owner: RESOLUTION_TEST_OWNER_V1,
      command: next.command,
      executor: next.executor,
      policySource: next.policySource,
      layers: next.layers,
      redaction: next.redaction,
      idempotencyKey: next.idempotencyKey,
    });
    if (rebuilt.status === "ready" && typeof rebuilt.value === "object" && rebuilt.value !== null) {
      next.receipt = (rebuilt.value as { receipt: unknown }).receipt;
    }
    if (inputObject?.values.has("owner")) next.owner = inputObject.values.get("owner");
  }
  if (reasonCode === "receipt_mismatch" && typeof next.receipt === "object" && next.receipt !== null) {
    const receipt = copyRecord(next.receipt);
    receipt.toolRefs = [TOOL_B];
    receipt.receiptFingerprint = independentReceiptFingerprint({
      sessionRef: receipt.sessionRef,
      executor: receipt.executor,
      skillRefs: receipt.skillRefs,
      toolRefs: [TOOL_B],
      mcpServerRefs: receipt.mcpServerRefs,
      contextMountRefs: receipt.contextMountRefs,
      mode: receipt.mode,
      inputFingerprint: receipt.inputFingerprint,
      budget: receipt.budget,
    });
    next.receipt = receipt;
  }
  if (reasonCode === "receipt_fingerprint_mismatch" && typeof next.receipt === "object" && next.receipt !== null) {
    const receipt = copyRecord(next.receipt);
    receipt.receiptFingerprint = sha256Digest(UTF8.encode("tampered-receipt-fingerprint"));
    next.receipt = receipt;
  }
  return next;
}

function unwrapBuilder<T>(
  result: { status: "ready"; value: T } | { status: "invalid"; field: string; reasonCode: AgentInputBuilderReasonCodeV1 },
  prefix: string,
): T {
  if (result.status !== "ready") {
    const field = result.field.startsWith("/") ? `${prefix}${result.field}` : `${prefix}/${result.field}`;
    throw Object.freeze({ materializeInvalid: true, field, reasonCode: result.reasonCode });
  }
  return result.value;
}

export function materializeResolutionCaseV1(input: unknown): MaterializeResolutionCaseResultV1 {
  try {
    const request = readClosedObject(input);
    if (!request) return invalidMaterialize("/input", "invalid_shape");
    const unknown = extraKey(request.keys, new Set(["fixtureId", "loaded", "row", "store"]));
    if (unknown !== undefined) return invalidMaterialize(`/input/${unknown}`, "unknown_key");
    if (!request.values.has("fixtureId")) return invalidMaterialize("/input/fixtureId", "missing_field");
    if (!request.values.has("loaded")) return invalidMaterialize("/input/loaded", "missing_field");
    if (!request.values.has("row")) return invalidMaterialize("/input/row", "missing_field");
    const fixtureId = request.values.get("fixtureId");
    const loaded = request.values.get("loaded");
    const row = request.values.get("row");
    const store = request.values.has("store") ? request.values.get("store") : undefined;
    if (typeof fixtureId !== "string" || !FIXTURE_ID_SET.has(fixtureId)) {
      return invalidMaterialize("/input/fixtureId", "invalid_shape");
    }
    const loadedObject = readClosedObject(loaded);
    if (!loadedObject) return invalidMaterialize("/input/loaded", "invalid_shape");
    if (loadedObject.values.get("fixtureId") !== fixtureId) {
      return invalidMaterialize("/input/loaded/fixtureId", "invalid_shape");
    }
    const caseObject = readClosedObject(row);
    if (!caseObject) return invalidMaterialize("/input/row", "invalid_shape");
    const operation = caseObject.values.get("operation");
    const expected = caseObject.values.get("expected");
    const caseInput = caseObject.values.get("input");
    if (typeof operation !== "string" || !OPERATIONS.has(operation)) {
      return invalidMaterialize("/input/row/operation", "invalid_shape");
    }
    const op = operation as ResolutionOperationV1;
    switch (op) {
      case "canonicalize-start":
      case "canonicalize-continue": {
        const built = op === "canonicalize-start"
          ? buildAgentStartInputV1(caseInput)
          : buildAgentContinueInputV1(caseInput);
        const command = built.status === "ready" ? built.value : caseInput;
        const context = caseObject.values.has("context")
          ? caseObject.values.get("context")
          : DEFAULT_CONTEXT;
        return Object.freeze({
          status: "ready",
          operation: op,
          productionArgs: Object.freeze({
            kind: "canonicalize" as const,
            input: command,
            context,
          }),
          expected,
        });
      }
      case "resolve-default-executor": {
        const ports = unwrapBuilder(
          buildScriptedResolverPortsV1(caseObject.values.get("ports") ?? {}),
          "/input/row/ports",
        );
        return Object.freeze({
          status: "ready",
          operation: op,
          productionArgs: Object.freeze({
            kind: "executor" as const,
            envelope: caseInput,
            ports,
          }),
          expected,
        });
      }
      case "merge-resolution":
        return Object.freeze({
          status: "ready",
          operation: op,
          productionArgs: Object.freeze({ kind: "merge" as const, envelope: caseInput }),
          expected,
        });
      case "resolve-start":
      case "freeze-race": {
        const harness = unwrapBuilder(
          buildScriptedResolveStartHarnessV1(harnessPlanFromVariant(caseInput, store)),
          "/input/row/input",
        );
        return Object.freeze({
          status: "ready",
          operation: op,
          productionArgs: Object.freeze({
            kind: "resolve-start" as const,
            envelope: harness.envelope,
            observers: harness.observers,
          }),
          expected,
        });
      }
      case "verify-intent": {
        const envelope = unwrapBuilder(
          buildScriptedIntentEnvelopeV1(intentPlanFromRow(caseInput)),
          "/input/row/input",
        );
        return Object.freeze({
          status: "ready",
          operation: op,
          productionArgs: Object.freeze({ kind: "intent" as const, envelope }),
          expected,
        });
      }
      case "merge-continue":
        return Object.freeze({
          status: "ready",
          operation: op,
          productionArgs: Object.freeze({ kind: "continue" as const, envelope: caseInput }),
          expected,
        });
      case "explain-resolution": {
        const plan = copyRecord(caseInput);
        delete plan.receipt;
        const built = unwrapBuilder(buildExplainEnvelopeV1(plan), "/input/row/input");
        const envelope = applyExplainTampers(
          typeof built === "object" && built !== null ? copyRecord(built) : {},
          caseInput,
          expected,
        );
        return Object.freeze({
          status: "ready",
          operation: op,
          productionArgs: Object.freeze({ kind: "explain" as const, envelope }),
          expected,
        });
      }
      default:
        return invalidMaterialize("/input/row/operation", "invalid_shape");
    }
  } catch (caught) {
    if (caught && typeof caught === "object" && "materializeInvalid" in caught) {
      const failure = caught as unknown as { field: string; reasonCode: AgentInputBuilderReasonCodeV1 };
      return invalidMaterialize(failure.field, failure.reasonCode);
    }
    return invalidMaterialize("/input", "invalid_shape");
  }
}

export async function runResolutionCaseV1(
  materialized: Extract<MaterializeResolutionCaseResultV1, { status: "ready" }>,
): Promise<unknown> {
  const { operation, productionArgs } = materialized;
  switch (operation) {
    case "canonicalize-start":
      if (productionArgs.kind !== "canonicalize") return undefined;
      return canonicalizeAgentStartInput(productionArgs.input, productionArgs.context);
    case "canonicalize-continue":
      if (productionArgs.kind !== "canonicalize") return undefined;
      return canonicalizeAgentContinueInput(productionArgs.input, productionArgs.context);
    case "resolve-default-executor":
      if (productionArgs.kind !== "executor") return undefined;
      return resolveDefaultExecutorV1(productionArgs.envelope, productionArgs.ports);
    case "merge-resolution":
      if (productionArgs.kind !== "merge") return undefined;
      return mergeResolutionV1(productionArgs.envelope);
    case "resolve-start":
    case "freeze-race":
      if (productionArgs.kind !== "resolve-start") return undefined;
      return {
        result: await resolveStartInputV1(productionArgs.envelope),
        observers: productionArgs.observers,
      };
    case "verify-intent":
      if (productionArgs.kind !== "intent") return undefined;
      return verifyPreparedIntentV1(productionArgs.envelope);
    case "merge-continue":
      if (productionArgs.kind !== "continue") return undefined;
      return mergeContinueResolutionV1(productionArgs.envelope);
    case "explain-resolution":
      if (productionArgs.kind !== "explain") return undefined;
      return projectResolutionExplanationV1(productionArgs.envelope);
    default:
      return undefined;
  }
}
