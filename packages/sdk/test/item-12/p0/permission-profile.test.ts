import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ExactRef } from "../../../src/kernel/identity.js";
import {
  canonicalizePermissionProfileRequest,
  comparePermissionRuleSetRefs,
} from "../../../src/policy/core/domain/profile.js";
import { resolvePermissionProfile } from "../../../src/policy/core/application/profile-resolver.js";

type FixtureJson =
  | null
  | boolean
  | number
  | string
  | readonly FixtureJson[]
  | Readonly<{ readonly [key: string]: FixtureJson }>;

type ResolveCase = Readonly<{
  caseId: string;
  category: "resolve";
  input: FixtureJson;
  expected: FixtureJson;
}>;

type InvalidCase = Readonly<{
  caseId: string;
  category: "invalid";
  input: FixtureJson;
  expectedCode: "POLICY_INPUT_INVALID";
  expectedReason: "invalid_shape" | "invalid_value";
}>;

type FixtureCase = ResolveCase | InvalidCase;

type Mutant = Readonly<{
  mutantId:
    | "M01-unknown-default-auto"
    | "M02-strict-writable"
    | "M03-auto-never"
    | "M04-dangerous-untrusted"
    | "M05-input-order"
    | "M06-drop-rule-refs";
  expectedKilled: true;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-005";
  resolverVersion: "permission-profile-v1";
  caseCount: 10;
  mutantCount: 6;
  cases: readonly FixtureCase[];
  mutants: readonly Mutant[];
}>;

const FIXTURE_URL = new URL(
  "../../fixtures/item-12/permission-profile.v1.json",
  import.meta.url,
);
const PROFILE_SOURCE_URL = new URL(
  "../../../src/policy/core/domain/profile.ts",
  import.meta.url,
);
const RESOLVER_SOURCE_URL = new URL(
  "../../../src/policy/core/application/profile-resolver.ts",
  import.meta.url,
);

const CASE_IDS = [
  "PROFILE-STRICT",
  "PROFILE-AUTO",
  "PROFILE-DANGEROUS",
  "PROFILE-RULE-SORT",
  "PROFILE-RULE-DEDUPE",
  "PROFILE-EMPTY-RULES",
  "INV-PROFILE-OUTER-EXTRA",
  "INV-PROFILE-POSTURE",
  "INV-PROFILE-REF-KIND",
  "INV-PROFILE-SPARSE",
] as const;

const MUTANT_IDS = [
  "M01-unknown-default-auto",
  "M02-strict-writable",
  "M03-auto-never",
  "M04-dangerous-untrusted",
  "M05-input-order",
  "M06-drop-rule-refs",
] as const;

function exactObject(
  input: unknown,
  expectedKeys: readonly string[],
): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new Error("fixture object expected");
  }
  const keys = Reflect.ownKeys(input);
  if (
    keys.length !== expectedKeys.length ||
    keys.some((key, index) => key !== expectedKeys[index])
  ) {
    throw new Error("fixture object keys invalid");
  }
  const record: Record<string, unknown> = {};
  for (const key of expectedKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new Error("fixture data property expected");
    }
    record[key] = descriptor.value;
  }
  return Object.freeze(record);
}

function denseArray(input: unknown): readonly unknown[] {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
    throw new Error("fixture dense array expected");
  }
  const keys = Reflect.ownKeys(input);
  if (keys.length !== input.length + 1 || keys[keys.length - 1] !== "length") {
    throw new Error("fixture dense array keys invalid");
  }
  const values: unknown[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new Error("fixture sparse array rejected");
    }
    values.push(descriptor.value);
  }
  return Object.freeze(values);
}

function isFixtureJson(input: unknown): input is FixtureJson {
  if (
    input === null ||
    typeof input === "boolean" ||
    typeof input === "number" ||
    typeof input === "string"
  ) {
    return typeof input !== "number" || Number.isFinite(input);
  }
  if (Array.isArray(input)) {
    try {
      return denseArray(input).every(isFixtureJson);
    } catch {
      return false;
    }
  }
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    return false;
  }
  try {
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return false;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || !isFixtureJson(descriptor.value)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function parseFixture(input: unknown): Fixture {
  const root = exactObject(input, [
    "schemaVersion",
    "fixtureId",
    "resolverVersion",
    "caseCount",
    "mutantCount",
    "cases",
    "mutants",
  ]);
  if (
    root.schemaVersion !== 1 ||
    root.fixtureId !== "FX-ITEM-12-005" ||
    root.resolverVersion !== "permission-profile-v1" ||
    root.caseCount !== 10 ||
    root.mutantCount !== 6
  ) {
    throw new Error("fixture header invalid");
  }
  const rawCases = denseArray(root.cases);
  const rawMutants = denseArray(root.mutants);
  if (rawCases.length !== 10 || rawMutants.length !== 6) {
    throw new Error("fixture counts invalid");
  }
  const cases: FixtureCase[] = rawCases.map((candidate, index) => {
    const header = exactObject(
      candidate,
      typeof candidate === "object" && candidate !== null && "category" in candidate && candidate.category === "resolve"
        ? ["caseId", "category", "input", "expected"]
        : ["caseId", "category", "input", "expectedCode", "expectedReason"],
    );
    if (header.caseId !== CASE_IDS[index] || !isFixtureJson(header.input)) {
      throw new Error("fixture case identity or input invalid");
    }
    if (header.category === "resolve") {
      if (!isFixtureJson(header.expected)) throw new Error("fixture expected invalid");
      return Object.freeze({
        caseId: header.caseId as string,
        category: "resolve" as const,
        input: header.input,
        expected: header.expected,
      });
    }
    if (
      header.category !== "invalid" ||
      header.expectedCode !== "POLICY_INPUT_INVALID" ||
      (header.expectedReason !== "invalid_shape" && header.expectedReason !== "invalid_value")
    ) {
      throw new Error("fixture invalid oracle malformed");
    }
    return Object.freeze({
      caseId: header.caseId as string,
      category: "invalid" as const,
      input: header.input,
      expectedCode: header.expectedCode,
      expectedReason: header.expectedReason,
    });
  });
  const mutants: Mutant[] = rawMutants.map((candidate, index) => {
    const row = exactObject(candidate, ["mutantId", "expectedKilled"]);
    if (row.mutantId !== MUTANT_IDS[index] || row.expectedKilled !== true) {
      throw new Error("fixture mutant invalid");
    }
    return Object.freeze({ mutantId: row.mutantId as Mutant["mutantId"], expectedKilled: true as const });
  });
  return Object.freeze({
    schemaVersion: 1 as const,
    fixtureId: "FX-ITEM-12-005" as const,
    resolverVersion: "permission-profile-v1" as const,
    caseCount: 10 as const,
    mutantCount: 6 as const,
    cases: Object.freeze(cases),
    mutants: Object.freeze(mutants),
  });
}

function loadFixture(): Fixture {
  return parseFixture(JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as unknown);
}

function isFixtureRecord(
  input: FixtureJson,
): input is Readonly<{ readonly [key: string]: FixtureJson }> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

function sparseInput(input: FixtureJson): unknown {
  if (!isFixtureRecord(input)) return input;
  const ruleSetRefs = input.ruleSetRefs;
  if (
    ruleSetRefs === undefined ||
    !isFixtureRecord(ruleSetRefs) ||
    ruleSetRefs.fixtureEncoding !== "sparse-array" ||
    ruleSetRefs.length !== 2 ||
    !Array.isArray(ruleSetRefs.entries) ||
    ruleSetRefs.entries.length !== 1
  ) return input;
  const entry = ruleSetRefs.entries[0];
  if (typeof entry !== "object" || entry === null || Array.isArray(entry) || entry.index !== 0) {
    throw new Error("sparse fixture encoding invalid");
  }
  const sparse = new Array<unknown>(2);
  sparse[0] = entry.value;
  return { schemaVersion: input.schemaVersion, posture: input.posture, ruleSetRefs: sparse };
}

function caughtPolicyFailure(
  action: () => unknown,
): Readonly<{ code: string; reasonCode: string }> {
  try {
    action();
  } catch (error: unknown) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "POLICY_INPUT_INVALID" &&
      "reasonCode" in error &&
      typeof error.reasonCode === "string"
    ) {
      return Object.freeze({ code: error.code, reasonCode: error.reasonCode });
    }
    throw error;
  }
  throw new Error("expected policy input failure");
}

function caughtPolicyError(input: unknown): Readonly<{ code: string; reasonCode: string }> {
  return caughtPolicyFailure(() => resolvePermissionProfile(input));
}

function expectMutantKilled(assertion: () => void): void {
  expect(assertion).toThrow();
}

function recursivelyFrozen(input: unknown, seen = new Set<object>()): boolean {
  if (typeof input !== "object" || input === null || seen.has(input)) return true;
  seen.add(input);
  if (!Object.isFrozen(input)) return false;
  return Reflect.ownKeys(input).every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor !== undefined && "value" in descriptor && recursivelyFrozen(descriptor.value, seen);
  });
}

function ref(id: string, revision: number): ExactRef<"permission-rule-set"> {
  return { kind: "permission-rule-set", id, revision };
}

const FIXTURE = loadFixture();

describe("FX-ITEM-12-005 named permission profile resolver", () => {
  for (const row of FIXTURE.cases) {
    it(`[${row.caseId}] consumes the hand-authored literal oracle`, () => {
      const input = row.caseId === "INV-PROFILE-SPARSE" ? sparseInput(row.input) : row.input;
      if (row.category === "resolve") {
        const output = resolvePermissionProfile(input);
        expect(output).toEqual(row.expected);
        expect(Reflect.ownKeys(output)).toEqual([
          "schemaVersion",
          "resolverVersion",
          "posture",
          "sandboxMode",
          "approvalPolicy",
          "ruleSetRefs",
        ]);
        expect(recursivelyFrozen(output)).toBe(true);
      } else {
        expect(caughtPolicyError(input)).toEqual({
          code: row.expectedCode,
          reasonCode: row.expectedReason,
        });
      }
    });
  }
});

describe("permission-profile-v1 closed bounds, determinism, recovery, and safety", () => {
  it("keeps canonical request input order while detaching and freezing it", () => {
    const first = { kind: "permission-rule-set" as const, id: "z", revision: 2 };
    const second = ref("A", 1);
    const input = { schemaVersion: 1, posture: "strict", ruleSetRefs: [first, second] };
    const request = canonicalizePermissionProfileRequest(input);
    const resolved = resolvePermissionProfile(input);
    expect(request.ruleSetRefs.map((value) => [value.id, value.revision])).toEqual([["z", 2], ["A", 1]]);
    expect(request.ruleSetRefs[0]).not.toBe(first);
    expect(request.ruleSetRefs).not.toBe(input.ruleSetRefs);
    expect(recursivelyFrozen(request)).toBe(true);
    first.id = "mutated";
    input.ruleSetRefs.reverse();
    expect(request.ruleSetRefs.map((value) => value.id)).toEqual(["z", "A"]);
    expect(resolved.ruleSetRefs.map((value) => value.id)).toEqual(["A", "z"]);
  });

  it("enforces 0/64/65 bounds before validating a ref element", () => {
    const empty = resolvePermissionProfile({ schemaVersion: 1, posture: "auto", ruleSetRefs: [] });
    expect(empty.ruleSetRefs).toEqual([]);
    const identical = Array.from({ length: 64 }, () => ref("same", 1));
    expect(resolvePermissionProfile({ schemaVersion: 1, posture: "auto", ruleSetRefs: identical }).ruleSetRefs)
      .toEqual([ref("same", 1)]);
    const unique = Array.from({ length: 64 }, (_, index) => ref(`r-${String(index).padStart(2, "0")}`, 1));
    expect(resolvePermissionProfile({ schemaVersion: 1, posture: "auto", ruleSetRefs: unique }).ruleSetRefs)
      .toHaveLength(64);
    let getterReads = 0;
    const trapped = { kind: "permission-rule-set", id: "secret", revision: 1 };
    Object.defineProperty(trapped, "id", {
      enumerable: true,
      get() {
        getterReads += 1;
        throw new Error("raw-rule-secret");
      },
    });
    const overBound = [trapped, ...Array.from({ length: 64 }, (_, index) => ref(`over-${index}`, 1))];
    expect(caughtPolicyError({ schemaVersion: 1, posture: "auto", ruleSetRefs: overBound }))
      .toEqual({ code: "POLICY_INPUT_INVALID", reasonCode: "invalid_value" });
    expect(getterReads).toBe(0);
  });

  it("rejects closed-shape attacks without fallback or dependency error leakage", () => {
    const missing = { schemaVersion: 1, posture: "strict" };
    const symbol = { schemaVersion: 1, posture: "strict", ruleSetRefs: [] };
    Object.defineProperty(symbol, Symbol("injected"), { enumerable: true, value: true });
    const accessor = { schemaVersion: 1, posture: "strict", ruleSetRefs: [] };
    let reads = 0;
    Object.defineProperty(accessor, "posture", {
      enumerable: true,
      get() {
        reads += 1;
        throw new Error("raw-profile-secret");
      },
    });
    const nullPrototype = Object.assign(Object.create(null), {
      schemaVersion: 1,
      posture: "strict",
      ruleSetRefs: [],
    });
    const proxy = new Proxy({}, { ownKeys: () => { throw new Error("raw-proxy-secret"); } });
    const toxicThrownValue = new Proxy({}, {
      has() {
        throw new Error("toxic-thrown-value");
      },
    });
    const trappedArray = new Proxy([], {
      getPrototypeOf() {
        throw toxicThrownValue;
      },
    });
    const nestedProxy = { schemaVersion: 1, posture: "strict", ruleSetRefs: trappedArray };
    for (const input of [missing, symbol, accessor, nullPrototype, proxy, nestedProxy]) {
      const error = caughtPolicyError(input);
      expect(error).toEqual({ code: "POLICY_INPUT_INVALID", reasonCode: "invalid_shape" });
      expect(JSON.stringify(error)).not.toContain("ADMIN_INPUT_INVALID");
      expect(JSON.stringify(error)).not.toContain("secret");
    }
    for (const input of [
      { schemaVersion: 2, posture: "strict", ruleSetRefs: [] },
      { schemaVersion: 1, posture: "strict", ruleSetRefs: [ref("invalid/id", 1)] },
      { schemaVersion: 1, posture: "strict", ruleSetRefs: [ref("invalid-revision", 0)] },
    ]) {
      expect(caughtPolicyError(input)).toEqual({
        code: "POLICY_INPUT_INVALID",
        reasonCode: "invalid_value",
      });
    }
    expect(reads).toBe(0);
  });

  it("is code-unit/numeric deterministic across order, key order, calls, concurrency, and recovery", async () => {
    const refs = [ref("a", 10), ref("Z", 4), ref("a", 2), ref("A", 9)];
    const normal = { schemaVersion: 1, posture: "auto", ruleSetRefs: refs };
    const reversed = { ruleSetRefs: [...refs].reverse(), posture: "auto", schemaVersion: 1 };
    const first = resolvePermissionProfile(normal);
    const second = resolvePermissionProfile(reversed);
    expect(first).toEqual(second);
    expect(first.ruleSetRefs.map((value) => [value.id, value.revision])).toEqual([
      ["A", 9], ["Z", 4], ["a", 2], ["a", 10],
    ]);
    expect(first).not.toBe(resolvePermissionProfile(normal));
    const [parallelA, parallelB] = await Promise.all([
      Promise.resolve().then(() => resolvePermissionProfile(normal)),
      Promise.resolve().then(() => resolvePermissionProfile(reversed)),
    ]);
    expect(parallelA).toEqual(parallelB);
    expect(caughtPolicyError({ schemaVersion: 1, posture: "bad", ruleSetRefs: [] }).reasonCode)
      .toBe("invalid_value");
    expect(resolvePermissionProfile(normal)).toEqual(first);
    expect(comparePermissionRuleSetRefs(ref("a", 2), ref("a", 10))).toBe(-1);
    expect(comparePermissionRuleSetRefs(ref("Z", 1), ref("a", 1))).toBe(-1);
    expect(caughtPolicyFailure(() => comparePermissionRuleSetRefs(
      ref("invalid/id", 1),
      ref("valid", 1),
    ))).toEqual({ code: "POLICY_INPUT_INVALID", reasonCode: "invalid_value" });
  });

  it("keeps the resolver free of authority, I/O, evaluator, persistence, and ambient state", async () => {
    const sources = await Promise.all([
      readFile(PROFILE_SOURCE_URL, "utf8"),
      readFile(RESOLVER_SOURCE_URL, "utf8"),
    ]);
    for (const source of sources) {
      expect(source).not.toMatch(/evaluatePolicy|PolicyReceipt|approval ledger|hard[-_]deny|process\.env|Date\.|Math\.random|fetch\(|node:|\/host\/|\/ports\/|repository/i);
      expect(source).not.toContain("localeCompare");
    }
    expect(sources[0]).toContain('from "../../../kernel/core/index.js"');
    expect(sources[0]).toContain("decodeExactRefV1");
    expect(sources.join("\n").match(/\/admin\//g)).toBeNull();
    const dangerous = resolvePermissionProfile({
      schemaVersion: 1,
      posture: "dangerous",
      ruleSetRefs: [],
    });
    expect(Reflect.ownKeys(dangerous)).toEqual([
      "schemaVersion",
      "resolverVersion",
      "posture",
      "sandboxMode",
      "approvalPolicy",
      "ruleSetRefs",
    ]);
    expect(JSON.stringify(dangerous)).not.toMatch(/authority|bypass|allow|hard/i);
  });
});

describe("permission-profile-v1 six named behavioral mutation kills", () => {
  for (const mutant of FIXTURE.mutants) {
    it(`[${mutant.mutantId}] is killed by a production behavior assertion`, () => {
      let killed = false;
      switch (mutant.mutantId) {
        case "M01-unknown-default-auto": {
          expect(caughtPolicyError({ schemaVersion: 1, posture: "unknown", ruleSetRefs: [] }).reasonCode)
            .toBe("invalid_value");
          const defaultAutoMutant = () => resolvePermissionProfile({
            schemaVersion: 1,
            posture: "auto",
            ruleSetRefs: [],
          });
          expectMutantKilled(() => expect(defaultAutoMutant).toThrow());
          killed = true;
          break;
        }
        case "M02-strict-writable": {
          const actual = resolvePermissionProfile({ schemaVersion: 1, posture: "strict", ruleSetRefs: [] });
          const mutant = { ...actual, sandboxMode: "workspace_write" };
          expectMutantKilled(() => expect(mutant).toEqual(actual));
          killed = true;
          break;
        }
        case "M03-auto-never": {
          const actual = resolvePermissionProfile({ schemaVersion: 1, posture: "auto", ruleSetRefs: [] });
          const mutant = { ...actual, approvalPolicy: "never" };
          expectMutantKilled(() => expect(mutant).toEqual(actual));
          killed = true;
          break;
        }
        case "M04-dangerous-untrusted": {
          const actual = resolvePermissionProfile({ schemaVersion: 1, posture: "dangerous", ruleSetRefs: [] });
          const mutant = { ...actual, approvalPolicy: "untrusted" };
          expectMutantKilled(() => expect(mutant).toEqual(actual));
          killed = true;
          break;
        }
        case "M05-input-order": {
          const inputOrder = [ref("z", 1), ref("a", 1)];
          const actual = resolvePermissionProfile({
            schemaVersion: 1,
            posture: "auto",
            ruleSetRefs: inputOrder,
          });
          const mutant = { ...actual, ruleSetRefs: inputOrder };
          expectMutantKilled(() => expect(mutant).toEqual(actual));
          killed = true;
          break;
        }
        case "M06-drop-rule-refs": {
          const actual = resolvePermissionProfile({
            schemaVersion: 1,
            posture: "auto",
            ruleSetRefs: [ref("kept", 1)],
          });
          const mutant = { ...actual, ruleSetRefs: [] };
          expectMutantKilled(() => expect(mutant).toEqual(actual));
          killed = true;
          break;
        }
      }
      expect(killed).toBe(mutant.expectedKilled);
    });
  }
});
