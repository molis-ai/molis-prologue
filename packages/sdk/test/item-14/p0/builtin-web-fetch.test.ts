import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createWebFetchBuiltin } from "../../../src/tool/adapters/builtin/web-fetch.js";

type Calls = Readonly<{
  fetch: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "web-fetch" | "factory";
  input: Record<string, unknown>;
  expected: Readonly<{
    kind?: "receipt";
    code?: string;
    calls: Calls;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-14/builtin-web-fetch.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/adapters/builtin/web-fetch.ts", import.meta.url),
  "utf8",
);

const CASE_IDS = [
  "fetch-ok",
  "extra-key",
  "origin-forbidden",
  "cookies-forbidden",
  "write-file-blocked",
  "run-command-blocked",
  "http-denied",
  "userinfo-denied",
  "web-target-denied",
  "factory-missing-web",
  "factory-missing-fetch",
] as const;

const RECEIPT_KEYS = Object.freeze(["schemaVersion", "classification", "mime"] as const);

function assertDeepFrozen(value: unknown): void {
  expect(Object.isFrozen(value)).toBe(true);
  if (typeof value !== "object" || value === null) return;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor && typeof descriptor.value === "object" && descriptor.value !== null) {
      assertDeepFrozen(descriptor.value);
    }
  }
}

function portError(code: string): Readonly<{ name: "WebFetchPortError"; code: string }> {
  return Object.freeze({ name: "WebFetchPortError" as const, code });
}

function createScriptedWeb(options: Readonly<{ throwCode?: string }> = {}): {
  web: Readonly<{ fetch: (input: unknown) => Promise<unknown> }>;
  snapshot: () => Calls;
} {
  const counts = { fetch: 0 };
  const web = Object.freeze({
    async fetch(input: unknown) {
      counts.fetch += 1;
      if (options.throwCode !== undefined) {
        throw portError(options.throwCode);
      }
      expect(Object.keys(input as object)).toEqual(["url"]);
      return Object.freeze({
        schemaVersion: 1 as const,
        classification: "inert" as const,
        mime: "text/plain",
      });
    },
  });
  return {
    web,
    snapshot: () => ({ fetch: counts.fetch }),
  };
}

function buildInvokeInput(row: FixtureCase): unknown {
  const envelope: Record<string, unknown> = {};
  if (typeof row.input.kind === "string") envelope.kind = row.input.kind;
  if (typeof row.input.url === "string") envelope.url = row.input.url;
  if (row.input.extra === true) envelope.extra = true;
  if (typeof row.input.origin === "string") envelope.origin = row.input.origin;
  if (typeof row.input.cookies === "string") envelope.cookies = row.input.cookies;
  if (typeof row.input.path === "string") envelope.path = row.input.path;
  if (row.input.headers !== undefined) envelope.headers = row.input.headers;
  return envelope;
}

function factoryInput(row: FixtureCase, web: Readonly<{ fetch: (input: unknown) => Promise<unknown> }>): unknown {
  if (row.input.missingFetch === true) {
    return Object.freeze({
      web: Object.freeze({}),
    });
  }
  if (row.operation === "factory" && row.input.missingFetch !== true && Object.keys(row.input).length === 0) {
    return Object.freeze({});
  }
  return Object.freeze({ web });
}

async function runCase(row: FixtureCase): Promise<{
  result?: unknown;
  error?: { code: string };
  calls: Calls;
}> {
  const throwCode = typeof row.input.portError === "string" ? row.input.portError : undefined;
  const scripted = createScriptedWeb(throwCode === undefined ? {} : { throwCode });
  try {
    if (row.operation === "factory") {
      createWebFetchBuiltin(factoryInput(row, scripted.web));
      return { calls: scripted.snapshot() };
    }
    const builtin = createWebFetchBuiltin({ web: scripted.web });
    const result = await builtin.invoke(buildInvokeInput(row));
    return { result, calls: scripted.snapshot() };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "UNKNOWN";
    return { error: { code }, calls: scripted.snapshot() };
  }
}

describe("FX-ITEM-14-019 web-fetch builtin", () => {
  it("loads closed FX-ITEM-14-019", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it("keeps Host network and search off the production path", () => {
    expect(SOURCE).toContain("createWebFetchBuiltin");
    expect(SOURCE).toContain("web-fetch");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("FX-ITEM-14-004");
    expect(SOURCE).not.toContain("FX-ITEM-14-005");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("agent/application");
    expect(SOURCE).not.toContain("web-search");
  });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const outcome = await runCase(row);
      expect(outcome.calls.fetch).toBe(row.expected.calls.fetch);
      if (row.expected.code !== undefined) {
        expect(outcome.error?.code).toBe(row.expected.code);
        return;
      }
      expect(outcome.error).toBeUndefined();
      expect(outcome.result).toEqual({
        schemaVersion: 1,
        classification: "inert",
        mime: "text/plain",
      });
      expect(Object.keys(outcome.result as object)).toEqual([...RECEIPT_KEYS]);
      assertDeepFrozen(outcome.result);
    });
  }
});
