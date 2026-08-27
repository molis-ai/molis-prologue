import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  createRedactionService,
  redactSync,
} from "../../src/observability/core/application/redaction-service.js";

type JsonObject = { [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;

type FixtureRow = Readonly<{
  readonly id: string;
  readonly operation: "redactSync";
  readonly input: unknown;
  readonly expected: unknown;
}>;

type FixtureRoot = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-24-002";
  readonly rows: readonly FixtureRow[];
}>;

const FIXTURE_URL = new URL("./fixtures/redaction-corpus-v1.json", import.meta.url);
const SERVICE_URL = new URL(
  "../../src/observability/core/application/redaction-service.ts",
  import.meta.url,
);
const ROW_IDS = [
  "HAPPY-REF-COUNT",
  "HAPPY-MARKER",
  "HAPPY-PRIVATE-SUBSET",
  "NEG-DENY-KEY-WRAP",
  "NEG-PRIVATE-TOOL-ARGUMENTS",
  "POS-STANDARD-TOOL-ARGUMENTS",
  "NEG-CANARY-SECRET-PEM",
  "NEG-CANARY-CREDENTIAL-AKIA",
  "NEG-CANARY-CREDENTIAL-SK",
  "NEG-CANARY-RAW-PROMPT",
  "NEG-CANARY-REASONING",
  "NEG-CANARY-LOCAL-PATH",
  "NEG-CANARY-HTTP-AUTH",
  "NEG-CANARY-QUERY-TOKEN",
  "NEG-EXTRA-KEY",
  "REC-REPEAT-IDENTICAL",
] as const;
const FORBIDDEN_IDENT =
  /(?:^|[^A-Za-z0-9_])(?:sourceEventRef|SecretScanner|EvalReplay)(?:[^A-Za-z0-9_]|$)/m;
const FIXTURE_SOURCE = readFileSync(FIXTURE_URL, "utf8");
const SERVICE_SOURCE = readFileSync(SERVICE_URL, "utf8");
const FIXTURE = parseFixture(JSON.parse(FIXTURE_SOURCE));

function ownStringKeys(value: object): string[] {
  const keys: string[] = [];
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "string") {
      keys.push(key);
    }
  }
  return keys;
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, label: string): JsonObject {
  if (!isRecord(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error(`ORACLE_INVALID:${label}`);
  }
  return value;
}

function parseFixture(raw: unknown): FixtureRoot {
  const root = requireRecord(raw, "root");
  if (ownStringKeys(root).join(",") !== "schemaVersion,fixtureId,rows") {
    throw new Error("ORACLE_INVALID:root-keys");
  }
  if (root.schemaVersion !== 1 || root.fixtureId !== "FX-ITEM-24-002") {
    throw new Error("ORACLE_INVALID:root-identity");
  }
  if (!Array.isArray(root.rows) || root.rows.length !== ROW_IDS.length) {
    throw new Error("ORACLE_INVALID:row-count");
  }
  const rows: FixtureRow[] = [];
  for (const [index, rawRow] of root.rows.entries()) {
    const row = requireRecord(rawRow, `row-${index}`);
    if (ownStringKeys(row).join(",") !== "id,operation,input,expected") {
      throw new Error(`ORACLE_INVALID:row-keys:${index}`);
    }
    if (row.id !== ROW_IDS[index] || row.operation !== "redactSync") {
      throw new Error(`ORACLE_INVALID:row-id:${index}`);
    }
    rows.push(Object.freeze({
      id: row.id,
      operation: "redactSync",
      input: row.input,
      expected: row.expected,
    }));
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    fixtureId: "FX-ITEM-24-002",
    rows: Object.freeze(rows),
  });
}

describe("WO-ITEM-24-004-A redaction canary", () => {
  it("fixture oracle matches redactSync", () => {
    for (const row of FIXTURE.rows) {
      const first = redactSync(row.input);
      expect(first, row.id).toEqual(row.expected);
      expect(redactSync(row.input), `${row.id}:repeat`).toEqual(first);
    }
  });

  it("createRedactionService.redact is redactSync", async () => {
    const service = createRedactionService();
    const input = Object.freeze({
      privacy: "standard" as const,
      payload: Object.freeze({ count: 4 }),
    });
    const asyncResult = await service.redact(input);
    expect(asyncResult).toEqual(redactSync(input));
  });

  it("does not alias caller payload", () => {
    const payload = { count: 5 };
    const result = redactSync(Object.freeze({ privacy: "standard", payload }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") {
      return;
    }
    payload.count = 99;
    expect(result.value.payload).toEqual({ count: 5 });
  });

  it("private is a subset of standard for toolArguments", () => {
    const payload = Object.freeze({ toolArguments: Object.freeze({ name: "echo" }) });
    expect(redactSync(Object.freeze({ privacy: "standard", payload })).status).toBe("ok");
    expect(redactSync(Object.freeze({ privacy: "private", payload }))).toEqual({
      status: "error",
      code: "OBS_PAYLOAD_REDACTED",
    });
  });

  it("source forbids scanner/eval identifiers", () => {
    expect(SERVICE_SOURCE).not.toMatch(FORBIDDEN_IDENT);
    expect(FIXTURE_SOURCE).not.toMatch(FORBIDDEN_IDENT);
  });
});
