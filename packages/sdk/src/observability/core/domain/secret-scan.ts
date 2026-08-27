import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type SecretScanDecisionV1 = "allow" | "block" | "unavailable";

export type SecretFindingClassV1 = "credential" | "private_key" | "token";

export type SecretScanErrorCodeV1 = "OBS_EVENT_INVALID";

export interface SecretFindingSummaryV1 {
  readonly class: SecretFindingClassV1;
  readonly pathClass: "body";
  readonly start: number;
  readonly end: number;
}

export interface SecretScanClassificationV1 {
  readonly schemaVersion: 1;
  readonly rulesetId: "secret-scan-ruleset.v1";
  readonly decision: SecretScanDecisionV1;
  readonly findings: readonly SecretFindingSummaryV1[];
}

export type SecretScanClassifyVerdictV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SecretScanClassificationV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SecretScanErrorCodeV1 }>;

export interface SecretScanDecisionReceiptV1 {
  readonly ref: ExactRef<"secret-scan-decision">;
  readonly targetRef: ExactRef<"write-target">;
  readonly contentFingerprint: `sha256:${string}`;
  readonly targetFingerprint: `sha256:${string}`;
  readonly rulesetRef: ExactRef<"secret-scan-ruleset">;
  readonly rulesetFingerprint: `sha256:${string}`;
  readonly decision: SecretScanDecisionV1;
  readonly findingSummary: readonly SecretFindingSummaryV1[];
  readonly expiresAt: string;
}

export type SecretScanIssueVerdictV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SecretScanDecisionReceiptV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SecretScanErrorCodeV1 }>;

const REQUIRED = ["content"] as const;
const ISSUE_REQUIRED = ["content", "targetId", "nowMs"] as const;
const RULESET_ID = "secret-scan-ruleset.v1" as const;
const TTL_MS = 60_000;
const MAX_CONTENT_BYTES = 65536;
const MAX_FINDINGS = 8;
const TEXT_ENCODER = new TextEncoder();

const PEM_MARKERS = Object.freeze([
  "-----BEGIN PRIVATE KEY-----",
  "-----BEGIN RSA PRIVATE KEY-----",
  "-----BEGIN OPENSSH PRIVATE KEY-----",
] as const);

const PATTERN_SPECS = Object.freeze([
  Object.freeze({ class: "credential" as const, source: "AKIA[A-Z0-9]{16}" }),
  Object.freeze({ class: "token" as const, source: "sk-[A-Za-z0-9]{20,}" }),
  Object.freeze({ class: "token" as const, source: "Bearer [A-Za-z0-9._~+/-]{8,}" }),
  Object.freeze({ class: "token" as const, source: "Basic [A-Za-z0-9+/=]{8,}" }),
]);

function invalid(): SecretScanClassifyVerdictV1 {
  return Object.freeze({ status: "error", code: "OBS_EVENT_INVALID" });
}

function ok(value: SecretScanClassificationV1): SecretScanClassifyVerdictV1 {
  return Object.freeze({ status: "ok", value });
}

function classification(
  decision: SecretScanDecisionV1,
  findings: readonly SecretFindingSummaryV1[],
): SecretScanClassificationV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    rulesetId: RULESET_ID,
    decision,
    findings: Object.freeze([...findings]),
  });
}

function readClosedContent(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (
      keys.length !== REQUIRED.length
      || keys.some((key) => typeof key !== "string" || !(REQUIRED as readonly string[]).includes(key))
    ) {
      return undefined;
    }
    const descriptor = Object.getOwnPropertyDescriptor(input, "content");
    if (
      descriptor === undefined
      || !("value" in descriptor)
      || descriptor.enumerable !== true
      || typeof descriptor.value !== "string"
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function pushFinding(
  findings: SecretFindingSummaryV1[],
  findingClass: SecretFindingClassV1,
  start: number,
  end: number,
): void {
  if (findings.length >= MAX_FINDINGS || start < 0 || end <= start) return;
  findings.push(Object.freeze({
    class: findingClass,
    pathClass: "body",
    start,
    end,
  }));
}

function collectFindings(content: string): readonly SecretFindingSummaryV1[] {
  const findings: SecretFindingSummaryV1[] = [];
  for (const marker of PEM_MARKERS) {
    const start = content.indexOf(marker);
    if (start >= 0) {
      pushFinding(findings, "private_key", start, start + marker.length);
    }
  }
  for (const row of PATTERN_SPECS) {
    const pattern = new RegExp(row.source, "g");
    let match = pattern.exec(content);
    while (match !== null && findings.length < MAX_FINDINGS) {
      const start = match.index;
      pushFinding(findings, row.class, start, start + match[0].length);
      match = pattern.exec(content);
    }
  }
  return Object.freeze(findings);
}

export function classifySecretScanV1(input: unknown): SecretScanClassifyVerdictV1 {
  const content = readClosedContent(input);
  if (content === undefined) return invalid();
  if (TEXT_ENCODER.encode(content).length > MAX_CONTENT_BYTES) {
    return ok(classification("unavailable", []));
  }
  const findings = collectFindings(content);
  return ok(classification(findings.length > 0 ? "block" : "allow", findings));
}

function readClosedIssue(input: unknown): Readonly<{
  content: string;
  targetId: string;
  nowMs: number;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (
      keys.length !== ISSUE_REQUIRED.length
      || keys.some((key) => typeof key !== "string" || !(ISSUE_REQUIRED as readonly string[]).includes(key))
    ) {
      return undefined;
    }
    const content = Object.getOwnPropertyDescriptor(input, "content");
    const targetId = Object.getOwnPropertyDescriptor(input, "targetId");
    const nowMs = Object.getOwnPropertyDescriptor(input, "nowMs");
    if (
      content === undefined || targetId === undefined || nowMs === undefined
      || !("value" in content) || !("value" in targetId) || !("value" in nowMs)
      || content.enumerable !== true || targetId.enumerable !== true || nowMs.enumerable !== true
      || typeof content.value !== "string"
      || typeof targetId.value !== "string"
      || targetId.value.length < 1
      || typeof nowMs.value !== "number"
      || !Number.isInteger(nowMs.value)
      || nowMs.value < 0
    ) {
      return undefined;
    }
    return Object.freeze({
      content: content.value,
      targetId: targetId.value,
      nowMs: nowMs.value,
    });
  } catch {
    return undefined;
  }
}

export function issueSecretScanDecisionV1(input: unknown): SecretScanIssueVerdictV1 {
  const command = readClosedIssue(input);
  if (command === undefined) return invalid();
  const classified = classifySecretScanV1({ content: command.content });
  if (classified.status === "error") return classified;
  const contentFingerprint = sha256Digest(TEXT_ENCODER.encode(command.content));
  const targetFingerprint = sha256Digest(TEXT_ENCODER.encode(command.targetId));
  const rulesetFingerprint = sha256Digest(TEXT_ENCODER.encode(RULESET_ID));
  const refId = sha256Digest(TEXT_ENCODER.encode(
    `${contentFingerprint}\0${targetFingerprint}\0${rulesetFingerprint}`,
  ));
  return Object.freeze({
    status: "ok",
    value: Object.freeze({
      ref: Object.freeze({
        kind: "secret-scan-decision" as const,
        id: refId,
        revision: 1,
      }),
      targetRef: Object.freeze({
        kind: "write-target" as const,
        id: command.targetId,
        revision: 1,
      }),
      contentFingerprint,
      targetFingerprint,
      rulesetRef: Object.freeze({
        kind: "secret-scan-ruleset" as const,
        id: RULESET_ID,
        revision: 1,
      }),
      rulesetFingerprint,
      decision: classified.value.decision,
      findingSummary: classified.value.findings,
      expiresAt: String(command.nowMs + TTL_MS),
    }),
  });
}
