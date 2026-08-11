import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  validateOperationRef,
} from "../../src/session/domain/operation-ref.js";

type RefInputFixture = {
  kind: unknown;
  id: unknown;
  revision: unknown;
};

type FixtureCase = {
  caseId: string;
  input: RefInputFixture;
};

type Fixture = {
  schemaVersion: number;
  fixtureId: string;
  validCases: readonly FixtureCase[];
  invalidCases: readonly FixtureCase[];
  tupleOrder: readonly RefInputFixture[];
};

type OperationRef = Readonly<{
  kind: "operation";
  id: string;
  revision: number;
}>;

const FIXTURE = new URL("../fixtures/item-04/operation-ref-v1.json", import.meta.url);
const SOURCE_URL = new URL("../../src/session/domain/operation-ref.ts", import.meta.url);
const VALID_CASE_IDS = [
  "valid-min-id-and-revision",
  "valid-safe-punctuation",
  "valid-max-id-and-revision",
] as const;
const INVALID_CASE_IDS = [
  "wrong-kind",
  "empty-id",
  "slash-id",
  "backslash-id",
  "space-id",
  "control-id",
  "unicode-id",
  "zero-revision",
  "negative-zero-revision",
  "too-large-revision",
  "fractional-revision",
  "string-revision",
  "null-revision",
] as const;

async function loadFixture(): Promise<Fixture> {
  return JSON.parse(await readFile(FIXTURE, "utf8")) as Fixture;
}

function expectExactKeys(input: object, expectedKeys: readonly string[]): void {
  expect(Reflect.ownKeys(input)).toEqual(expectedKeys);
  for (const expectedKey of expectedKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
    expect(descriptor).toBeDefined();
    expect("value" in (descriptor ?? {})).toBe(true);
    expect(descriptor?.enumerable).toBe(true);
  }
}

function expectInvalid(input: unknown): Readonly<{ readonly status: "invalid" }> {
  const result = validateOperationRef(input);
  expect(result.status).toBe("invalid");
  if (result.status !== "invalid") {
    throw new Error("expected invalid operation ref verdict");
  }
  expectExactKeys(result, ["status"]);
  expect(result.status).toBe("invalid");
  expect(Object.isFrozen(result)).toBe(true);
  expect("ref" in result).toBe(false);
  return result;
}

function expectValid(input: unknown): Readonly<{
  readonly status: "valid";
  readonly ref: OperationRef;
}> {
  const result = validateOperationRef(input);
  expect(result.status).toBe("valid");
  if (result.status !== "valid") {
    throw new Error("expected valid operation ref verdict");
  }
  expectExactKeys(result, ["status", "ref"]);
  expectExactKeys(result.ref, ["kind", "id", "revision"]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.ref)).toBe(true);
  return result;
}

function compareOperationRefTuple(left: OperationRef, right: OperationRef): number {
  if (left.kind < right.kind) {
    return -1;
  }
  if (left.kind > right.kind) {
    return 1;
  }
  if (left.id < right.id) {
    return -1;
  }
  if (left.id > right.id) {
    return 1;
  }
  if (left.revision < right.revision) {
    return -1;
  }
  if (left.revision > right.revision) {
    return 1;
  }
  return 0;
}

describe("CTR-ITEM-04-002 operation ExactRef value validator", () => {
  it("[CASE-01] accepts the hand-authored valid value boundaries as fresh frozen refs", async () => {
    const fixture = await loadFixture();
    expectExactKeys(fixture, ["schemaVersion", "fixtureId", "validCases", "invalidCases", "tupleOrder"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-04-014");
    expect(fixture.validCases.map((row) => row.caseId)).toEqual(VALID_CASE_IDS);
    expect(fixture.invalidCases.map((row) => row.caseId)).toEqual(INVALID_CASE_IDS);
    for (const row of [...fixture.validCases, ...fixture.invalidCases]) {
      expectExactKeys(row, ["caseId", "input"]);
      expect(typeof row.caseId).toBe("string");
      expectExactKeys(row.input, ["kind", "id", "revision"]);
    }
    for (const row of fixture.tupleOrder) {
      expectExactKeys(row, ["kind", "id", "revision"]);
    }

    const maxCase = fixture.validCases[2];
    expect(maxCase).toBeDefined();
    expect(typeof maxCase?.input.id).toBe("string");
    if (typeof maxCase?.input.id === "string") {
      expect(new TextEncoder().encode(maxCase.input.id).byteLength).toBe(256);
    }

    for (const row of fixture.validCases) {
      const first = expectValid(row.input);
      const second = expectValid(row.input);
      expect(first).not.toBe(second);
      expect(first.ref).not.toBe(second.ref);
      expect(first.ref).toEqual(row.input);
      expect(first.ref).not.toBe(row.input);
    }
  });

  it("[CASE-02] rejects every hand-authored invalid value without creating a partial ref", async () => {
    const fixture = await loadFixture();
    for (const row of fixture.invalidCases) {
      const first = expectInvalid(row.input);
      const second = expectInvalid(row.input);
      expect(first).not.toBe(second);
    }

    const additionalInvalids: unknown[] = [
      { kind: "operation", id: "a".repeat(257), revision: 1 },
      { kind: "operation", id: "_starts-with-underscore", revision: 1 },
      { kind: "operation", id: " op-1 ", revision: 1 },
      { kind: "operation", id: 1, revision: 1 },
      { kind: "operation", id: "op-1", revision: -1 },
      { kind: "operation", id: "op-1", revision: -0 },
      { kind: "operation", id: "op-1", revision: Number.NaN },
      { kind: "operation", id: "op-1", revision: Number.POSITIVE_INFINITY },
      { kind: "operation", id: "op-1", revision: Number.NEGATIVE_INFINITY },
      { kind: "operation", id: "op-1", revision: 1n },
      { kind: "operation", id: "op-1", revision: { valueOf: () => 1 } },
      { kind: "operation", id: { toString: () => "op-1" }, revision: 1 },
    ];
    for (const input of additionalInvalids) {
      expectInvalid(input);
    }
  });

  it("[CASE-03] settles invalid descriptor, prototype, and proxy inputs without calling getters", () => {
    const extra = { kind: "operation", id: "op-1", revision: 1, unexpected: "injected" };
    expectInvalid(extra);

    const missing = { kind: "operation", id: "op-1" };
    expectInvalid(missing);

    const inherited = Object.create({ kind: "operation", id: "op-1", revision: 1 });
    expectInvalid(inherited);
    const nullPrototype = Object.assign(Object.create(null), { kind: "operation", id: "op-1", revision: 1 });
    expectInvalid(nullPrototype);

    class OperationRefCandidate {
      kind = "operation";
      id = "op-1";
      revision = 1;
    }
    expectInvalid(new OperationRefCandidate());
    expectInvalid([]);
    expectInvalid(null);

    const symbol = { kind: "operation", id: "op-1", revision: 1 };
    Object.defineProperty(symbol, Symbol("injected"), { enumerable: true, value: "injected" });
    expectInvalid(symbol);

    const nonEnumerable = { kind: "operation", id: "op-1", revision: 1 };
    Object.defineProperty(nonEnumerable, "revision", { enumerable: false, value: 1 });
    expectInvalid(nonEnumerable);

    for (const accessorKey of ["kind", "id", "revision"] as const) {
      let getterReads = 0;
      const accessor = { kind: "operation", id: "op-1", revision: 1 };
      Object.defineProperty(accessor, accessorKey, {
        configurable: true,
        enumerable: true,
        get() {
          getterReads += 1;
          throw new Error("raw-operation-ref-secret");
        },
      });
      expectInvalid(accessor);
      expect(getterReads).toBe(0);
    }

    const ownKeysTrap = new Proxy({ kind: "operation", id: "op-1", revision: 1 }, {
      ownKeys() {
        throw new Error("raw-operation-ref-proxy-secret");
      },
    });
    expectInvalid(ownKeysTrap);

    const prototypeTrap = new Proxy({ kind: "operation", id: "op-1", revision: 1 }, {
      getPrototypeOf() {
        throw new Error("raw-operation-ref-prototype-secret");
      },
    });
    expectInvalid(prototypeTrap);

    const descriptorTrap = new Proxy({ kind: "operation", id: "op-1", revision: 1 }, {
      getOwnPropertyDescriptor() {
        throw new Error("raw-operation-ref-descriptor-secret");
      },
    });
    expectInvalid(descriptorTrap);

    const revoked = Proxy.revocable({ kind: "operation", id: "op-1", revision: 1 }, {});
    revoked.revoke();
    expectInvalid(revoked.proxy);
  });

  it("[CASE-04] copies inputs and keeps valid results deeply frozen after caller mutation", () => {
    const source = { kind: "operation", id: "op-1", revision: 1 };
    const result = expectValid(source);
    source.id = "op-mutated";
    source.revision = 2;

    expect(result.ref).toEqual({ kind: "operation", id: "op-1", revision: 1 });
    expect(Reflect.set(result, "status", "invalid")).toBe(false);
    expect(Reflect.set(result.ref, "revision", 2)).toBe(false);
  });

  it("[CASE-05] keeps same-id revision variants distinct and follows the literal code-unit tuple oracle", async () => {
    const fixture = await loadFixture();
    expect(fixture.tupleOrder.map((row) => [row.id, row.revision])).toEqual([
      ["A", 1],
      ["Z", 1],
      ["a", 1],
      ["a", 2],
      ["a-1", 1],
      ["a.1", 1],
      ["a:1", 1],
      ["a@1", 1],
    ]);

    const refs = fixture.tupleOrder.map((row) => expectValid(row).ref);
    const firstRevision = refs[2];
    const secondRevision = refs[3];
    expect(firstRevision).toBeDefined();
    expect(secondRevision).toBeDefined();
    expect(firstRevision).not.toEqual(secondRevision);
    if (firstRevision && secondRevision) {
      expect(compareOperationRefTuple(firstRevision, secondRevision)).toBeLessThan(0);
    }

    const sorted = [...refs].reverse().sort(compareOperationRefTuple);
    expect(sorted).toEqual(refs);
  });

  it("[CASE-06] keeps the ExactRef import type-only at the shared kernel source", async () => {
    const source = await readFile(SOURCE_URL, "utf8");
    expect(source.startsWith('import type { ExactRef } from "../../kernel/identity.js";\n')).toBe(true);
    expect(source).not.toContain("../../host/");
    expect(source).not.toMatch(/\b(?:interface|type|class|enum)\s+ExactRef\b/);
  });
});
