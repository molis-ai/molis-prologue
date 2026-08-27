import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { dispatchToolWaveV1, type ToolWaveResultV1 } from "../../../src/tool/core/application/tool-wave.js";

type Expected = Readonly<{
  status: "dispatched" | "rejected";
  dispatchRefs?: readonly string[];
  cancelRefs?: readonly string[];
  commitRefs?: readonly string[];
  invokeCount?: number;
  waveCount?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  variant: string;
  policy: string;
  extra?: boolean;
  origin?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "dispatch-tool-wave";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/tool-wave.v1.json", import.meta.url), "utf8"),
) as Fixture;

const SOURCE = readFileSync(
  new URL("../../../src/tool/core/application/tool-wave.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "two-reads-parallel",
  "reverse-occurred-commit-order",
  "same-lock-first-wave-only",
  "write-in-wave-blocked",
  "cancel-siblings-on-fail",
  "extra-key",
  "origin-forbidden",
  "command-builtin-blocked",
]);

function call(input: Readonly<{
  logicalIndex: number;
  kind: "parallel" | "serial";
  lockKeys: readonly string[];
  ref: string;
  builtinId: string;
}>): Record<string, unknown> {
  return {
    logicalIndex: input.logicalIndex,
    concurrency: { kind: input.kind },
    lockKeys: [...input.lockKeys],
    ref: input.ref,
    builtinId: input.builtinId,
  };
}

function callsFor(variant: string): Record<string, unknown>[] {
  if (variant === "two-reads" || variant === "two-reads-reverse-time" || variant === "two-reads-first-fail") {
    return [
      call({
        logicalIndex: 1,
        kind: "parallel",
        lockKeys: ["file:a"],
        ref: "read-a",
        builtinId: "read-file",
      }),
      call({
        logicalIndex: 2,
        kind: "parallel",
        lockKeys: ["file:b"],
        ref: "read-b",
        builtinId: "read-file",
      }),
    ];
  }
  if (variant === "same-lock") {
    return [
      call({
        logicalIndex: 1,
        kind: "parallel",
        lockKeys: ["file:same"],
        ref: "first",
        builtinId: "read-file",
      }),
      call({
        logicalIndex: 2,
        kind: "parallel",
        lockKeys: ["file:same"],
        ref: "second",
        builtinId: "search-files",
      }),
    ];
  }
  if (variant === "write-parallel") {
    return [
      call({
        logicalIndex: 1,
        kind: "parallel",
        lockKeys: ["file:a"],
        ref: "read-a",
        builtinId: "read-file",
      }),
      call({
        logicalIndex: 2,
        kind: "parallel",
        lockKeys: ["file:w"],
        ref: "write-a",
        builtinId: "write-file",
      }),
    ];
  }
  if (variant === "run-command") {
    return [
      call({
        logicalIndex: 1,
        kind: "serial",
        lockKeys: ["cmd"],
        ref: "cmd-1",
        builtinId: "run-command",
      }),
    ];
  }
  if (variant === "read-then-write" || variant === "read-then-write-fail") {
    return [
      call({
        logicalIndex: 1,
        kind: "parallel",
        lockKeys: ["file:same"],
        ref: "read-a",
        builtinId: "read-file",
      }),
      call({
        logicalIndex: 2,
        kind: "parallel",
        lockKeys: ["file:same"],
        ref: "write-a",
        builtinId: "write-file",
      }),
    ];
  }
  if (variant === "read-then-edit") {
    return [
      call({
        logicalIndex: 1,
        kind: "parallel",
        lockKeys: ["file:same"],
        ref: "read-a",
        builtinId: "read-file",
      }),
      call({
        logicalIndex: 2,
        kind: "parallel",
        lockKeys: ["file:same"],
        ref: "edit-a",
        builtinId: "edit-file",
      }),
    ];
  }
  return [];
}

function createInvoke(variant: string, refs: string[]) {
  return {
    async invoke(input: unknown) {
      if (typeof input !== "object" || input === null) throw new Error("bad invoke");
      const ref = Reflect.get(input, "ref");
      if (typeof ref !== "string") throw new Error("bad ref");
      refs.push(ref);
      if (
        (variant === "two-reads-first-fail" || variant === "read-then-write-fail")
        && ref === "read-a"
      ) {
        return Object.freeze({ status: "failed" as const, occurredAtMs: 10 });
      }
      const occurredAtMs = variant === "two-reads-reverse-time"
        ? (ref === "read-a" ? 50 : 10)
        : refs.length;
      return Object.freeze({ status: "succeeded" as const, occurredAtMs });
    },
  };
}

async function runCase(input: CaseInput): Promise<{
  result: ToolWaveResultV1;
  invokeCount: number;
}> {
  const refs: string[] = [];
  const envelope: Record<string, unknown> = {
    calls: callsFor(input.variant),
    siblingFailurePolicy: input.policy,
    invoke: createInvoke(input.variant, refs),
  };
  if (input.extra) envelope.extra = true;
  if (input.origin) envelope.origin = "https://example.invalid";
  const result = await dispatchToolWaveV1(envelope);
  return { result, invokeCount: refs.length };
}

describe("WO-ITEM-14-004 first-wave read dispatch", () => {
  it("loads closed FX-ITEM-14-016", () => {
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-016");
    expect(FIXTURE.cases.map((item) => item.id)).toEqual([...REQUIRED_IDS]);
  });

  it("keeps write/command/Host/journal off the production path", () => {
    expect(SOURCE).toContain("classifyToolScheduleV1");
    expect(SOURCE).toContain("classifyToolSiblingCancelV1");
    expect(SOURCE).toContain("classifyToolCompletionOrderV1");
    expect(SOURCE).toContain("for (const wave of waves)");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("preparePatch");
    expect(SOURCE).not.toContain("commitPatch");
    expect(SOURCE).not.toContain("tool/adapters");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("journal");
  });

  for (const fixtureCase of FIXTURE.cases) {
    it(fixtureCase.id, async () => {
      const ran = await runCase(fixtureCase.input);
      expect(ran.result.status).toBe(fixtureCase.expected.status);
      expect(ran.invokeCount).toBe(fixtureCase.expected.invokeCount ?? 0);
      if (fixtureCase.expected.status === "dispatched" && ran.result.status === "dispatched") {
        expect(ran.result.dispatchRefs).toEqual(fixtureCase.expected.dispatchRefs);
        expect(ran.result.cancelRefs).toEqual(fixtureCase.expected.cancelRefs);
        expect(ran.result.commitRefs).toEqual(fixtureCase.expected.commitRefs);
        expect(ran.result.waves).toHaveLength(fixtureCase.expected.waveCount ?? 1);
      }
      if (fixtureCase.expected.status === "rejected" && ran.result.status === "rejected") {
        expect(ran.result.error.code).toBe(fixtureCase.expected.code);
      }
    });
  }
});

const SUBSEQUENT = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/tool-wave-subsequent.v1.json", import.meta.url), "utf8"),
) as Omit<Fixture, "fixtureId"> & { fixtureId: "FX-ITEM-14-024" };

const SUBSEQUENT_IDS = Object.freeze([
  "read-then-write",
  "first-fail-skips-write",
  "edit-in-second-wave",
]);

describe("WO-ITEM-14-004 leftover subsequent-wave dispatch", () => {
  it("loads closed FX-ITEM-14-024", () => {
    expect(SUBSEQUENT.schemaVersion).toBe(1);
    expect(SUBSEQUENT.fixtureId).toBe("FX-ITEM-14-024");
    expect(SUBSEQUENT.cases.map((item) => item.id)).toEqual([...SUBSEQUENT_IDS]);
  });

  for (const fixtureCase of SUBSEQUENT.cases) {
    it(fixtureCase.id, async () => {
      const ran = await runCase(fixtureCase.input);
      expect(ran.result.status).toBe(fixtureCase.expected.status);
      expect(ran.invokeCount).toBe(fixtureCase.expected.invokeCount ?? 0);
      if (fixtureCase.expected.status === "dispatched" && ran.result.status === "dispatched") {
        expect(ran.result.dispatchRefs).toEqual(fixtureCase.expected.dispatchRefs);
        expect(ran.result.cancelRefs).toEqual(fixtureCase.expected.cancelRefs);
        expect(ran.result.commitRefs).toEqual(fixtureCase.expected.commitRefs);
        expect(ran.result.waves).toHaveLength(fixtureCase.expected.waveCount ?? 1);
      }
      if (fixtureCase.expected.status === "rejected" && ran.result.status === "rejected") {
        expect(ran.result.error.code).toBe(fixtureCase.expected.code);
      }
    });
  }
});
