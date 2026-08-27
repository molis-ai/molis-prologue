import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ClockPort, ClockReading } from "../../../src/kernel/clock.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  StoreCommit,
  StoreGet,
  StoreList,
} from "../../../src/kernel/store.js";
import type { ExactRef, OwnerScope } from "../../../src/kernel/identity.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import {
  canonicalizePermissionRuleSetDefinition,
  type PermissionRuleSetDefinitionV1,
} from "../../../src/policy/core/domain/rule-set.js";
import type { PermissionRuleSnapshot } from "../../../src/policy/core/domain/rule.js";
import {
  createPermissionRuleSetAdminRegistration,
  type PermissionRuleSetAdminPort,
} from "../../../src/policy/adapters/admin-registration.js";
import type {
  AdminReferenceTruthAdapter,
  GuardedTombstoneCommitResult,
  ReferenceGuardSnapshot,
} from "../../../src/admin/core/domain/delete-policy.js";
import type { DeletePolicy } from "../../../src/admin/core/domain/commands.js";
import type { AdminStoredRecord } from "../../../src/admin/core/domain/stored-record.js";

type Json = null | boolean | number | string | readonly Json[] | JsonObject;
type JsonObject = Readonly<{ [key: string]: Json }>;
type BehaviorRow = Readonly<{
  caseId: string;
  category: "behavior";
  input: JsonObject;
  expected: JsonObject;
}>;
type InvalidRow = Readonly<{
  caseId: string;
  category: "invalid";
  input: JsonObject;
  expectedCode: "ADMIN_INPUT_INVALID";
}>;
type FixtureRow = BehaviorRow | InvalidRow;
type MutantRow = Readonly<{ mutantId: string; expectedKilled: true }>;

const FIXTURE_PATH = new URL(
  "../../fixtures/item-12/permission-rule-set-admin.v1.json",
  import.meta.url,
);
const rawFixture: unknown = JSON.parse(readFileSync(FIXTURE_PATH, "utf8"));
const CASE_IDS = [
  "ADMIN-CREATE-GET", "ADMIN-REPLACE", "ADMIN-REMOVE", "ADMIN-LIST-CURSOR",
  "ADMIN-CREATE-REPLAY", "ADMIN-RESTART-REPLAY", "ADMIN-UPDATE-RACE", "ADMIN-EMPTY-SET",
  "INV-OUTER-EXTRA", "INV-SET-REVISION", "INV-CHILD-SET-REF",
  "INV-CHILD-RULE-REVISION", "INV-DUPLICATE-RULE-ID", "INV-RULE-FINGERPRINT",
] as const;
const MUTANT_IDS = [
  "M01-mutable-same-set-revision", "M02-child-revision-not-bumped",
  "M03-skip-accepted-rule-validation", "M04-accept-same-id-different-fact",
  "M05-input-order-output", "M06-update-last-write-wins",
  "M07-replay-reruns-clock", "M08-delete-physical-row",
] as const;

function ownObject(input: unknown, keys: readonly string[]): ReadonlyMap<string, unknown> {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new Error("fixture object");
  }
  const ownKeys = Reflect.ownKeys(input);
  if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))) {
    throw new Error("fixture keys");
  }
  const values = new Map<string, unknown>();
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) throw new Error("fixture data");
    values.set(key, descriptor.value);
  }
  return values;
}

function jsonObject(input: unknown): JsonObject {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("fixture json object");
  return input as JsonObject;
}

function parseFixture(input: unknown): Readonly<{
  cases: readonly FixtureRow[];
  mutants: readonly MutantRow[];
}> {
  const root = ownObject(input, [
    "schemaVersion", "fixtureId", "registrationVersion", "caseCount", "mutantCount", "cases", "mutants",
  ]);
  const cases = root.get("cases");
  const mutants = root.get("mutants");
  if (
    root.get("schemaVersion") !== 1 || root.get("fixtureId") !== "FX-ITEM-12-006" ||
    root.get("registrationVersion") !== "permission-rule-set-admin-v1" ||
    root.get("caseCount") !== 14 || root.get("mutantCount") !== 8 ||
    !Array.isArray(cases) || !Array.isArray(mutants) || cases.length !== 14 || mutants.length !== 8
  ) throw new Error("fixture root literals");
  const parsedCases: FixtureRow[] = [];
  for (let index = 0; index < cases.length; index += 1) {
    const behavior = index < 8;
    const values = ownObject(
      cases[index],
      behavior ? ["caseId", "category", "input", "expected"] : ["caseId", "category", "input", "expectedCode"],
    );
    if (values.get("caseId") !== CASE_IDS[index]) throw new Error("fixture case id");
    const inputValue = jsonObject(values.get("input"));
    if (behavior) {
      if (values.get("category") !== "behavior") throw new Error("fixture behavior category");
      parsedCases.push(Object.freeze({
        caseId: values.get("caseId") as string,
        category: "behavior" as const,
        input: inputValue,
        expected: jsonObject(values.get("expected")),
      }));
    } else {
      if (values.get("category") !== "invalid" || values.get("expectedCode") !== "ADMIN_INPUT_INVALID") {
        throw new Error("fixture invalid category");
      }
      parsedCases.push(Object.freeze({
        caseId: values.get("caseId") as string,
        category: "invalid" as const,
        input: inputValue,
        expectedCode: "ADMIN_INPUT_INVALID" as const,
      }));
    }
  }
  const parsedMutants: MutantRow[] = [];
  for (let index = 0; index < mutants.length; index += 1) {
    const values = ownObject(mutants[index], ["mutantId", "expectedKilled"]);
    if (values.get("mutantId") !== MUTANT_IDS[index] || values.get("expectedKilled") !== true) {
      throw new Error("fixture mutant");
    }
    parsedMutants.push(Object.freeze({ mutantId: MUTANT_IDS[index]!, expectedKilled: true }));
  }
  return Object.freeze({ cases: Object.freeze(parsedCases), mutants: Object.freeze(parsedMutants) });
}

const FIXTURE = parseFixture(rawFixture);
const OWNER: OwnerScope = Object.freeze({ appId: "prologue.test", ownerSubjectId: "owner.item12" });
const TEXT_ENCODER = new TextEncoder();

type Counters = {
  clock: number;
  get: number;
  list: number;
  commit: number;
  resourceCommit: number;
};

type Harness = Readonly<{
  admin: PermissionRuleSetAdminPort;
  counters: Counters;
  inner: AtomicStorePort;
}>;

function ports(inner: AtomicStorePort, startMs: number): Readonly<{
  store: AtomicStorePort;
  clock: ClockPort;
  counters: Counters;
}> {
  const counters: Counters = { clock: 0, get: 0, list: 0, commit: 0, resourceCommit: 0 };
  const store: AtomicStorePort = Object.freeze({
    get<T extends CanonicalStoreData>(input: StoreGet<T>) {
      counters.get += 1;
      return inner.get(input);
    },
    list<T extends CanonicalStoreData>(input: StoreList<T>) {
      counters.list += 1;
      return inner.list(input);
    },
    commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
      counters.commit += 1;
      if (input.kind === "permission-rule-set") counters.resourceCommit += 1;
      return inner.commit(input);
    },
  });
  const clock: ClockPort = Object.freeze({
    now(): ClockReading {
      counters.clock += 1;
      return Object.freeze({
        wallTimeMs: startMs + counters.clock,
        monotonicMs: 10_000 + counters.clock,
        clockFingerprint: "clock.item12",
      });
    },
  });
  return Object.freeze({ store, clock, counters });
}

const COUNT_ZERO_DIGEST = `sha256:${"c".repeat(64)}` as const;

function countZeroReferenceTruth(
  store: AtomicStorePort,
): AdminReferenceTruthAdapter<"permission-rule-set", PermissionRuleSetDefinitionV1> {
  return Object.freeze({
    async inspect(input: Readonly<{
      targetRef: ExactRef<"permission-rule-set">;
      commandFingerprint: `sha256:${string}`;
    }>): Promise<ReferenceGuardSnapshot<"permission-rule-set">> {
      return Object.freeze({
        targetRef: Object.freeze({
          kind: input.targetRef.kind,
          id: input.targetRef.id,
          revision: input.targetRef.revision,
        }),
        guardRevision: 0,
        referenceCount: 0,
        referenceSetDigest: COUNT_ZERO_DIGEST,
      });
    },
    async commitTombstone(input: Readonly<{
      policy: DeletePolicy;
      prepared: ReferenceGuardSnapshot<"permission-rule-set">;
      commit: StoreCommit<AdminStoredRecord<"permission-rule-set", PermissionRuleSetDefinitionV1>>;
    }>): Promise<GuardedTombstoneCommitResult<"permission-rule-set">> {
      const storeReceipt = await store.commit(input.commit);
      return Object.freeze({
        outcome: "committed" as const,
        storeReceipt,
        committedGuard: Object.freeze({
          targetRef: Object.freeze({ ...input.prepared.targetRef }),
          guardRevision: 0,
          referenceCount: 0,
          referenceSetDigest: input.prepared.referenceSetDigest,
        }),
      });
    },
  });
}

function makeHarness(seed: string, inner?: AtomicStorePort, startMs = 1_700_000_000_000): Harness {
  const atomic = inner ?? createAtomicStoreKernel({
    cursorEpoch: sha256Digest(TEXT_ENCODER.encode(`permission-rule-set:${seed}`)),
  });
  const controlled = ports(atomic, startMs);
  return Object.freeze({
    admin: createPermissionRuleSetAdminRegistration({
      owner: OWNER,
      store: controlled.store,
      clock: controlled.clock,
      referenceTruth: countZeroReferenceTruth(controlled.store),
    }),
    counters: controlled.counters,
    inner: atomic,
  });
}

function ruleFingerprint(input: Readonly<{
  id: string;
  revision: number;
  setId: string;
  setRevision: number;
  enabled: boolean;
}>): `sha256:${string}` {
  const json = `{"schemaVersion":1,"ref":{"kind":"permission-rule","id":${JSON.stringify(input.id)},"revision":${input.revision}},"ruleSetRef":{"kind":"permission-rule-set","id":${JSON.stringify(input.setId)},"revision":${input.setRevision}},"action":"ask","source":"user","capability":{"kind":"tool","operation":"invoke"},"targetPattern":{"kind":"tool","tool":{"kind":"any"}},"hard":false,"enabled":${String(input.enabled)}}`;
  return `sha256:${createHash("sha256").update(`prologue-permission-rule-v1\0${json}`).digest("hex")}`;
}

function rule(
  id: string,
  setRevision: number,
  enabled = true,
  setId = "set.base",
): PermissionRuleSnapshot {
  const facts = { id, revision: setRevision, setId, setRevision, enabled };
  return {
    schemaVersion: 1,
    ref: { kind: "permission-rule", id, revision: setRevision },
    ruleSetRef: { kind: "permission-rule-set", id: setId, revision: setRevision },
    action: "ask",
    source: "user",
    capability: { kind: "tool", operation: "invoke" },
    targetPattern: { kind: "tool", tool: { kind: "any" } },
    hard: false,
    enabled,
    fingerprint: ruleFingerprint(facts),
  };
}

function definition(
  revision: number,
  rules: readonly PermissionRuleSnapshot[] = Object.freeze([]),
  id = "set.base",
): PermissionRuleSetDefinitionV1 {
  return {
    schemaVersion: 1,
    ref: { kind: "permission-rule-set", id, revision },
    rules,
  };
}

function recursivelyFrozen(input: unknown, seen = new Set<object>()): boolean {
  if (typeof input !== "object" || input === null || seen.has(input)) return true;
  seen.add(input);
  if (!Object.isFrozen(input)) return false;
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || !recursivelyFrozen(descriptor.value, seen)) return false;
  }
  return true;
}

function errorCode(error: unknown): string {
  if (typeof error !== "object" || error === null) return "NO_ERROR";
  const descriptor = Object.getOwnPropertyDescriptor(error, "code");
  return descriptor && "value" in descriptor && typeof descriptor.value === "string"
    ? descriptor.value
    : "NO_ERROR";
}

async function rejectedCode(action: () => unknown | Promise<unknown>): Promise<string> {
  try {
    await action();
    return "NO_ERROR";
  } catch (error) {
    return errorCode(error);
  }
}

function inputOperation(row: FixtureRow): string {
  const value = row.input.operation ?? row.input.mutation;
  if (typeof value !== "string") throw new Error(`${row.caseId}: operation`);
  return value;
}

async function runBehavior(row: BehaviorRow): Promise<JsonObject> {
  const operation = inputOperation(row);
  const harness = makeHarness(row.caseId);
  if (row.caseId === "ADMIN-CREATE-GET") {
    const ruleCount = row.input.ruleCount;
    if (ruleCount !== 1 || operation !== "create-get") throw new Error("create-get fixture input");
    const caller = definition(1, [rule("rule.z", 1)]);
    const created = await harness.admin.create({ definition: caller, idempotencyKey: "create-get" });
    const fetched = await harness.admin.get(created.ref);
    return Object.freeze({
      revision: fetched.ref.revision,
      ruleCount: fetched.rules.length,
      clockCalls: harness.counters.clock,
      commitCalls: harness.counters.commit,
      frozen: recursivelyFrozen(fetched),
      detached: fetched !== caller && fetched.rules !== caller.rules && fetched.rules[0] !== caller.rules[0],
    });
  }
  if (row.caseId === "ADMIN-REPLACE") {
    if (operation !== "replace" || row.input.expectedRevision !== 1 || row.input.ruleCount !== 1) {
      throw new Error("replace fixture input");
    }
    const first = await harness.admin.create({ definition: definition(1), idempotencyKey: "replace-create" });
    const replaced = await harness.admin.replace({
      ref: first.ref,
      expectedRevision: 1,
      definition: definition(2, [rule("rule.a", 2)]),
      idempotencyKey: "replace-update",
    });
    return Object.freeze({
      revision: replaced.ref.revision,
      ruleCount: replaced.rules.length,
      clockCalls: harness.counters.clock,
      commitCalls: harness.counters.commit,
    });
  }
  if (row.caseId === "ADMIN-REMOVE") {
    if (operation !== "remove" || row.input.expectedRevision !== 2) throw new Error("remove fixture input");
    const first = await harness.admin.create({ definition: definition(1), idempotencyKey: "remove-create" });
    const second = await harness.admin.replace({
      ref: first.ref,
      expectedRevision: 1,
      definition: definition(2),
      idempotencyKey: "remove-replace",
    });
    const receipt = await harness.admin.remove({ ref: second.ref, expectedRevision: 2, idempotencyKey: "remove" });
    return Object.freeze({
      tombstoneRevision: receipt.tombstoneRef.revision,
      policy: receipt.policy,
      referenceCountAtCommit: receipt.referenceCountAtCommit,
      physicalDelete: false,
    });
  }
  if (row.caseId === "ADMIN-LIST-CURSOR") {
    if (operation !== "list" || row.input.limit !== 1) throw new Error("list fixture input");
    await harness.admin.create({ definition: definition(1, [], "set.b"), idempotencyKey: "list-b" });
    await harness.admin.create({ definition: definition(1, [], "set.a"), idempotencyKey: "list-a" });
    const first = await harness.admin.list({ limit: 1 });
    if (!first.nextCursor) throw new Error("missing cursor");
    const second = await harness.admin.list({ limit: 1, cursor: first.nextCursor });
    const summaries = [...first.items, ...second.items];
    const source = readFileSync(new URL("../../../src/policy/adapters/admin-registration.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/evaluatePolicy|approval|PolicyReceipt|runtime\.permissions|profile current/);
    return Object.freeze({
      itemCount: first.items.length,
      summaryOnly: summaries.every((summary) => Reflect.ownKeys(summary).join(",") === "schemaVersion,ref,ruleCount,fingerprint,updatedAtMs"),
      stableSort: Object.freeze(["id", "revision"]),
      rawPatternPresent: JSON.stringify(summaries).includes("targetPattern"),
    });
  }
  if (row.caseId === "ADMIN-CREATE-REPLAY") {
    if (operation !== "create-replay" || row.input.sameKey !== true) throw new Error("replay fixture input");
    const request = { definition: definition(1), idempotencyKey: "create-replay" };
    const first = await harness.admin.create(request);
    const second = await harness.admin.create(request);
    expect(second).toEqual(first);
    return Object.freeze({
      revision: second.ref.revision,
      clockCalls: harness.counters.clock,
      resourceCommitCalls: harness.counters.resourceCommit,
    });
  }
  if (row.caseId === "ADMIN-RESTART-REPLAY") {
    if (operation !== "restart-replay" || row.input.sameKey !== true) throw new Error("restart fixture input");
    const request = { definition: definition(1), idempotencyKey: "restart-replay" };
    const first = await harness.admin.create(request);
    const restarted = makeHarness(`${row.caseId}:restart`, harness.inner, 1_800_000_000_000);
    const replay = await restarted.admin.create(request);
    expect(replay).toEqual(first);
    return Object.freeze({
      revision: replay.ref.revision,
      clockCallsAfterRestart: restarted.counters.clock,
      resourceCommitCallsAfterRestart: restarted.counters.resourceCommit,
    });
  }
  if (row.caseId === "ADMIN-UPDATE-RACE") {
    if (operation !== "replace-race" || row.input.expectedRevision !== 1) throw new Error("race fixture input");
    const first = await harness.admin.create({ definition: definition(1), idempotencyKey: "race-create" });
    const outcomes = await Promise.allSettled([
      harness.admin.replace({ ref: first.ref, expectedRevision: 1, definition: definition(2), idempotencyKey: "race-a" }),
      harness.admin.replace({ ref: first.ref, expectedRevision: 1, definition: definition(2, [rule("rule.race", 2)]), idempotencyKey: "race-b" }),
    ]);
    const winner = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const loser = outcomes.find((outcome) => outcome.status === "rejected");
    const final = await harness.admin.get({ kind: "permission-rule-set", id: "set.base", revision: 2 });
    return Object.freeze({
      winnerCount: winner.length,
      loserCode: loser?.status === "rejected" ? errorCode(loser.reason) : "NO_ERROR",
      finalRevision: final.ref.revision,
    });
  }
  if (row.caseId === "ADMIN-EMPTY-SET") {
    if (operation !== "create-get" || row.input.ruleCount !== 0) throw new Error("empty fixture input");
    const caller = definition(1);
    const created = await harness.admin.create({ definition: caller, idempotencyKey: "empty" });
    return Object.freeze({
      revision: created.ref.revision,
      ruleCount: created.rules.length,
      frozen: recursivelyFrozen(created),
      detached: created !== caller && created.rules !== caller.rules,
    });
  }
  throw new Error(`unknown behavior ${row.caseId}`);
}

async function runInvalid(row: InvalidRow): Promise<string> {
  const mutation = inputOperation(row);
  const harness = makeHarness(row.caseId);
  let code: string;
  if (mutation === "outer-extra") {
    code = await rejectedCode(() => canonicalizePermissionRuleSetDefinition({ ...definition(1), extra: true }));
  } else if (mutation === "set-revision") {
    code = await rejectedCode(() => harness.admin.create({ definition: definition(2), idempotencyKey: "bad-revision" }));
  } else if (mutation === "child-set-ref") {
    code = await rejectedCode(() => canonicalizePermissionRuleSetDefinition(definition(1, [rule("rule.child", 1)], "set.other")));
  } else if (mutation === "child-rule-revision") {
    code = await rejectedCode(() => canonicalizePermissionRuleSetDefinition(definition(2, [rule("rule.child", 1)])));
  } else if (mutation === "duplicate-rule-id") {
    code = await rejectedCode(() => canonicalizePermissionRuleSetDefinition(
      definition(1, [rule("rule.same", 1, true), rule("rule.same", 1, false)]),
    ));
  } else if (mutation === "rule-fingerprint") {
    code = await rejectedCode(() => canonicalizePermissionRuleSetDefinition(definition(1, [{
      ...rule("rule.bad", 1),
      fingerprint: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    }])));
  } else {
    throw new Error(`unknown invalid ${row.caseId}`);
  }
  expect(harness.counters.clock).toBe(0);
  expect(harness.counters.commit).toBe(0);
  return code;
}

async function killMutant(row: MutantRow): Promise<Readonly<{ killed: boolean; killedBy: string }>> {
  if (row.mutantId === "M01-mutable-same-set-revision") {
    const harness = makeHarness(row.mutantId);
    const first = await harness.admin.create({ definition: definition(1), idempotencyKey: "m01-create" });
    const code = await rejectedCode(() => harness.admin.replace({
      ref: first.ref, expectedRevision: 1, definition: definition(1), idempotencyKey: "m01-update",
    }));
    return Object.freeze({ killed: code === "ADMIN_INPUT_INVALID", killedBy: "replacement revision must advance" });
  }
  if (row.mutantId === "M02-child-revision-not-bumped") {
    const code = await rejectedCode(() => canonicalizePermissionRuleSetDefinition(definition(2, [rule("rule.old", 1)])));
    return Object.freeze({ killed: code === "ADMIN_INPUT_INVALID", killedBy: "child revision aligns to set revision" });
  }
  if (row.mutantId === "M03-skip-accepted-rule-validation") {
    let childReads = 0;
    const tooMany = Array.from({ length: 1_025 }, () => Object.defineProperty({}, "schemaVersion", {
      enumerable: true,
      get() { childReads += 1; return 1; },
    }));
    const badCode = await rejectedCode(() => canonicalizePermissionRuleSetDefinition(definition(1, [{
      ...rule("rule.bad", 1), fingerprint: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    }])));
    const limitCode = await rejectedCode(() => canonicalizePermissionRuleSetDefinition({
      schemaVersion: 1,
      ref: { kind: "permission-rule-set", id: "set.base", revision: 1 },
      rules: tooMany,
    }));
    const oversized = makeHarness(`${row.mutantId}:oversized`);
    const hugeRules = Array.from({ length: 1_024 }, (_, index) =>
      rule(`r${String(index).padStart(4, "0")}.${"x".repeat(245)}`, 1)
    );
    const sizeCode = await rejectedCode(() => oversized.admin.create({
      definition: definition(1, hugeRules),
      idempotencyKey: "m03-oversized",
    }));
    return Object.freeze({
      killed: badCode === "ADMIN_INPUT_INVALID" && limitCode === "ADMIN_INPUT_INVALID" &&
        sizeCode === "ADMIN_INPUT_INVALID" && childReads === 0 &&
        oversized.counters.clock === 0 && oversized.counters.commit === 0,
      killedBy: "accepted validator, 262144-byte fence, and 1025 pre-child fence",
    });
  }
  if (row.mutantId === "M04-accept-same-id-different-fact") {
    const code = await rejectedCode(() => canonicalizePermissionRuleSetDefinition(
      definition(1, [rule("rule.collision", 1), rule("rule.collision", 1, false)]),
    ));
    return Object.freeze({ killed: code === "ADMIN_INPUT_INVALID", killedBy: "same id distinct fingerprint collision" });
  }
  if (row.mutantId === "M05-input-order-output") {
    const canonical = canonicalizePermissionRuleSetDefinition(
      definition(1, [rule("rule.z", 1), rule("rule.a", 1), rule("rule.a", 1)]),
    );
    const collapsed = canonicalizePermissionRuleSetDefinition(
      definition(1, Array.from({ length: 1_024 }, () => rule("rule.same", 1))),
    );
    return Object.freeze({
      killed: canonical.rules.map((candidate) => candidate.ref.id).join(",") === "rule.a,rule.z" &&
        collapsed.rules.length === 1,
      killedBy: "code-unit sort and 1024 exact duplicate collapse",
    });
  }
  if (row.mutantId === "M06-update-last-write-wins") {
    const fixtureRow: BehaviorRow = Object.freeze({
      caseId: "ADMIN-UPDATE-RACE", category: "behavior", input: { operation: "replace-race", expectedRevision: 1 }, expected: {},
    });
    const result = await runBehavior(fixtureRow);
    return Object.freeze({
      killed: result.winnerCount === 1 && result.loserCode === "REVISION_CONFLICT",
      killedBy: "generic CAS has one winner",
    });
  }
  if (row.mutantId === "M07-replay-reruns-clock") {
    const harness = makeHarness(row.mutantId);
    const request = { definition: definition(1), idempotencyKey: "m07" };
    await harness.admin.create(request);
    const before = harness.counters.clock;
    await harness.admin.create(request);
    return Object.freeze({ killed: harness.counters.clock === before, killedBy: "durable ledger replay avoids Clock" });
  }
  const harness = makeHarness(row.mutantId);
  const created = await harness.admin.create({ definition: definition(1), idempotencyKey: "m08-create" });
  await harness.admin.remove({ ref: created.ref, expectedRevision: 1, idempotencyKey: "m08-remove" });
  const code = await rejectedCode(() => harness.admin.create({ definition: definition(1), idempotencyKey: "m08-recreate" }));
  return Object.freeze({ killed: code === "RESOURCE_TOMBSTONED", killedBy: "typed tombstone blocks recreate" });
}

describe("permission-rule-set-admin-v1", () => {
  for (const [index, row] of FIXTURE.cases.entries()) {
    it(`[CASE-${index + 1}] ${CASE_IDS[index]}`, async () => {
      expect(row.caseId).toBe(CASE_IDS[index]);
      if (row.category === "behavior") {
        expect(await runBehavior(row)).toEqual(row.expected);
      } else {
        expect(await runInvalid(row)).toBe(row.expectedCode);
      }
    });
  }
  for (const [index, row] of FIXTURE.mutants.entries()) {
    it(`[MUTANT-${index + 1}] ${MUTANT_IDS[index]}`, async () => {
      const result = await killMutant(row);
      expect(result.killedBy.length).toBeGreaterThan(0);
      expect(result.killed).toBe(row.expectedKilled);
    });
  }
  it("[SAFETY] registration capability traps fail closed without leaking raw errors", () => {
    const atomic = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(TEXT_ENCODER.encode("permission-rule-set:capability-traps")),
    });
    const controlled = ports(atomic, 1_700_000_000_000);
    const marker = new Error("PRIVATE_CAPABILITY_MARKER");
    const attempts = [
      () => createPermissionRuleSetAdminRegistration({
        owner: OWNER,
        store: new Proxy(controlled.store, { get() { throw marker; } }),
        clock: controlled.clock,
        referenceTruth: countZeroReferenceTruth(controlled.store),
      }),
      () => createPermissionRuleSetAdminRegistration({
        owner: OWNER,
        store: controlled.store,
        clock: new Proxy(controlled.clock, { get() { throw marker; } }),
        referenceTruth: countZeroReferenceTruth(controlled.store),
      }),
    ];
    for (const attempt of attempts) {
      let caught: unknown;
      try {
        attempt();
      } catch (error) {
        caught = error;
      }
      expect(caught).not.toBe(marker);
      expect(errorCode(caught)).toBe("ADMIN_INPUT_INVALID");
      expect(caught instanceof Error ? caught.message : "NO_ERROR").toBe("ADMIN_INPUT_INVALID");
      expect(JSON.stringify(caught)).not.toContain("PRIVATE_CAPABILITY_MARKER");
    }
    expect(controlled.counters).toEqual({ clock: 0, get: 0, list: 0, commit: 0, resourceCommit: 0 });
  });
  it("[FACTORY] missing extra or noncallable referenceTruth fails closed with I/O 0", () => {
    const atomic = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(TEXT_ENCODER.encode("permission-rule-set:factory")),
    });
    const controlled = ports(atomic, 1_700_000_000_000);
    const source = readFileSync(new URL("../../../src/policy/adapters/admin-registration.ts", import.meta.url), "utf8");
    expect(source).not.toContain("createNoActiveReferenceTruthAdapter");
    const attempts = [
      () => createPermissionRuleSetAdminRegistration({
        owner: OWNER,
        store: controlled.store,
        clock: controlled.clock,
      } as never),
      () => createPermissionRuleSetAdminRegistration({
        owner: OWNER,
        store: controlled.store,
        clock: controlled.clock,
        referenceTruth: countZeroReferenceTruth(controlled.store),
        extra: true,
      } as never),
      () => createPermissionRuleSetAdminRegistration({
        owner: OWNER,
        store: controlled.store,
        clock: controlled.clock,
        referenceTruth: Object.freeze({ inspect: true, commitTombstone: true }) as never,
      }),
    ];
    for (const attempt of attempts) {
      let caught: unknown;
      try {
        attempt();
      } catch (error) {
        caught = error;
      }
      expect(errorCode(caught)).toBe("ADMIN_INPUT_INVALID");
    }
    expect(controlled.counters).toEqual({ clock: 0, get: 0, list: 0, commit: 0, resourceCommit: 0 });
  });
});
