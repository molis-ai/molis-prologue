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

const REQUIRED = ["content"] as const;
const RULESET_ID = "secret-scan-ruleset.v1" as const;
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
