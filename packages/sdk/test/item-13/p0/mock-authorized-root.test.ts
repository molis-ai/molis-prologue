import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { bindMockAuthorizedRootV1 } from "../../../src/testing/mock-authorized-root.js";
import type { RootGrantV1 } from "../../../src/agent/core/ports/authorized-root-port.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  reason?: string;
  code?: string;
  retry?: string;
  recovery?: string;
  operation?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation:
    | "bind"
    | "request"
    | "request-selected"
    | "request-cancelled"
    | "request-replay"
    | "request-conflict"
    | "request-chooser"
    | "revoke-inspect"
    | "restart-inspect";
  input: Record<string, unknown>;
  chooser?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-13-058";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/mock-authorized-root.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/testing/mock-authorized-root.ts", import.meta.url), "utf8",
);
const TWELVE_FIVE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md",
    import.meta.url,
  ),
  "utf8",
);
const EIGHT_B = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-008-B.md",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "selected-mint",
  "cancelled",
  "same-key-replay",
  "changed-key-conflict",
  "revoke-inspect-revoked",
  "restart-unknown",
  "parser-extra-key",
  "chooser-extra-path",
  "bind-extra-origin",
]);

const GRANT_KEYS = Object.freeze([
  "schemaVersion",
  "rootRef",
  "purpose",
  "capabilities",
  "safeDisplayName",
]);

const LEGAL_REQUEST = Object.freeze({
  schemaVersion: 1 as const,
  purpose: "read-context" as const,
  capabilities: Object.freeze(["read"] as const),
  idempotencyKey: "grant-1",
});

function rootError(error: unknown, expected: Expected): void {
  expect(error).toEqual({
    code: expected.code,
    retry: expected.retry,
    recovery: expected.recovery,
    operation: expected.operation,
  });
  expect(Object.isFrozen(error)).toBe(true);
  expect(Object.keys(error as object)).toEqual(["code", "retry", "recovery", "operation"]);
}

function assertNoLeak(value: unknown): void {
  const text = JSON.stringify(value);
  expect(text).not.toContain("/Users");
  expect(text).not.toContain("/tmp");
  expect(text).not.toContain("\\\\");
  expect(text).not.toContain("inode");
  expect(text).not.toContain("handle");
}

function assertGrant(grant: RootGrantV1, displayName: string, id: string, revision: number): void {
  expect(Object.keys(grant)).toEqual([...GRANT_KEYS]);
  expect(grant.schemaVersion).toBe(1);
  expect(grant.rootRef).toEqual({ kind: "authorized-root", id, revision });
  expect(grant.purpose).toBe("read-context");
  expect(grant.capabilities).toEqual(["read"]);
  expect(Object.isFrozen(grant.capabilities)).toBe(true);
  expect(grant.safeDisplayName).toBe(displayName);
  expect(grant.safeDisplayName).not.toContain("/");
  expect(grant.safeDisplayName).not.toContain("\\");
  expect(Object.isFrozen(grant)).toBe(true);
  expect(Object.isFrozen(grant.rootRef)).toBe(true);
  assertNoLeak(grant);
}

function bindWith(chooser: () => unknown) {
  let calls = 0;
  const tracked = function trackedChooser(this: unknown) {
    calls += 1;
    return chooser.call(this);
  };
  const result = bindMockAuthorizedRootV1({
    schemaVersion: 1,
    chooser: tracked,
  });
  return {
    result,
    count: () => calls,
  };
}

function selectedChooser(displayName = "Workspace") {
  return () => Object.freeze({ kind: "selected" as const, safeDisplayName: displayName });
}

describe("WO-ITEM-13-008-A bindMockAuthorizedRootV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-058");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row).filter((key) => key !== "chooser")).toEqual([
        "id",
        "operation",
        "input",
        "expected",
      ]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "bind") {
      const result = bindMockAuthorizedRootV1(row.input);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      assertNoLeak(result);
      return;
    }

    const { result, count } = bindWith(() => row.chooser);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result.value)).toEqual([
      "requestGrant",
      "reauthorize",
      "inspect",
      "revoke",
      "restart",
    ]);
    const host = result.value;

    if (row.operation === "request-selected") {
      const outcome = await host.requestGrant(row.input as typeof LEGAL_REQUEST);
      expect(count()).toBe(1);
      expect(outcome.kind).toBe("selected");
      if (outcome.kind !== "selected") return;
      assertGrant(outcome.grant, "Workspace", "root:1", 1);
      expect(outcome.grant.rootRef.id).not.toContain("grant-1");
      expect(outcome.grant.rootRef.id).not.toContain("/");
      return;
    }

    if (row.operation === "request-cancelled") {
      const outcome = await host.requestGrant(row.input as typeof LEGAL_REQUEST);
      expect(count()).toBe(1);
      expect(outcome).toEqual({ kind: "cancelled" });
      expect(Object.isFrozen(outcome)).toBe(true);
      const unknown = await host.inspect({
        schemaVersion: 1,
        rootRef: { kind: "authorized-root", id: "root:1", revision: 1 },
      });
      expect(unknown).toEqual({
        kind: "reauthorization-required",
        rootRef: { kind: "authorized-root", id: "root:1", revision: 1 },
        reason: "host-restarted-or-unknown",
      });
      return;
    }

    if (row.operation === "request-replay") {
      const first = await host.requestGrant(row.input as typeof LEGAL_REQUEST);
      expect(count()).toBe(1);
      const replay = await host.requestGrant({ ...row.input } as typeof LEGAL_REQUEST);
      expect(count()).toBe(1);
      expect(replay).toEqual(first);
      if (first.kind !== "selected" || replay.kind !== "selected") return;
      assertGrant(replay.grant, "Workspace", "root:1", 1);
      return;
    }

    if (row.operation === "request-conflict") {
      await host.requestGrant({
        schemaVersion: 1,
        purpose: "read-context",
        capabilities: ["read"],
        idempotencyKey: "grant-1",
      });
      expect(count()).toBe(1);
      await expect(host.requestGrant(row.input as typeof LEGAL_REQUEST)).rejects.toSatisfy((error) => {
        rootError(error, row.expected);
        assertNoLeak(error);
        return true;
      });
      expect(count()).toBe(1);
      return;
    }

    if (row.operation === "revoke-inspect") {
      const granted = await host.requestGrant(row.input as typeof LEGAL_REQUEST);
      expect(granted.kind).toBe("selected");
      if (granted.kind !== "selected") return;
      const receipt = await host.revoke({
        schemaVersion: 1,
        rootRef: granted.grant.rootRef,
        expectedRevision: granted.grant.rootRef.revision,
        idempotencyKey: "revoke-1",
      });
      expect(receipt).toEqual({
        schemaVersion: 1,
        rootRef: granted.grant.rootRef,
        revokedRevision: 1,
        state: "revoked",
      });
      const snapshot = await host.inspect({
        schemaVersion: 1,
        rootRef: granted.grant.rootRef,
      });
      expect(snapshot).toEqual({
        kind: "reauthorization-required",
        rootRef: granted.grant.rootRef,
        reason: "revoked",
      });
      expect(Object.isFrozen(snapshot)).toBe(true);
      return;
    }

    if (row.operation === "restart-inspect") {
      const granted = await host.requestGrant(row.input as typeof LEGAL_REQUEST);
      expect(granted.kind).toBe("selected");
      if (granted.kind !== "selected") return;
      const ref = granted.grant.rootRef;
      host.restart();
      const snapshot = await host.inspect({ schemaVersion: 1, rootRef: ref });
      expect(snapshot).toEqual({
        kind: "reauthorization-required",
        rootRef: ref,
        reason: "host-restarted-or-unknown",
      });
      return;
    }

    if (row.operation === "request-chooser") {
      await expect(host.requestGrant(row.input as typeof LEGAL_REQUEST)).rejects.toSatisfy((error) => {
        rootError(error, row.expected);
        expect(JSON.stringify(error)).not.toContain("/tmp");
        expect(JSON.stringify(error)).not.toContain("path");
        return true;
      });
      expect(count()).toBe(1);
      const unknown = await host.inspect({
        schemaVersion: 1,
        rootRef: { kind: "authorized-root", id: "root:1", revision: 1 },
      });
      expect(unknown.kind).toBe("reauthorization-required");
      if (unknown.kind !== "reauthorization-required") return;
      expect(unknown.reason).toBe("host-restarted-or-unknown");
      return;
    }

    await expect(host.requestGrant(row.input as typeof LEGAL_REQUEST)).rejects.toSatisfy((error) => {
      rootError(error, row.expected);
      expect(count()).toBe(0);
      assertNoLeak(error);
      return true;
    });
  });

  it("rejects extra origin/path/list/title/Date/host, accessor, and non-Object.prototype bind input", () => {
    const chooser = selectedChooser();
    const accessor = {
      schemaVersion: 1,
      chooser,
    };
    Object.defineProperty(accessor, "chooser", {
      enumerable: true,
      get() {
        return chooser;
      },
    });
    class InputClass {
      schemaVersion = 1;
      chooser = chooser;
    }
    const nullPrototype = Object.assign(Object.create(null) as Record<string, unknown>, {
      schemaVersion: 1,
      chooser,
    });
    const symbol = {
      schemaVersion: 1,
      chooser,
    };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const exploding = new Proxy(
      { schemaVersion: 1, chooser },
      {
        ownKeys(): never {
          throw new Error("raw-proxy-canary");
        },
      },
    );
    for (const input of [
      accessor,
      new InputClass(),
      nullPrototype,
      symbol,
      exploding,
      { schemaVersion: 1 },
      { schemaVersion: 2, chooser },
      { schemaVersion: 1, chooser, origin: true },
      { schemaVersion: 1, chooser, path: "/tmp" },
      { schemaVersion: 1, chooser, list: true },
      { schemaVersion: 1, chooser, title: "mock" },
      { schemaVersion: 1, chooser, Date: 1 },
      { schemaVersion: 1, chooser, host: true },
      { schemaVersion: 1, chooser: { kind: "cancelled" } },
      null,
      [],
      1,
    ]) {
      expect(bindMockAuthorizedRootV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("captures chooser once with Function.prototype.bind", async () => {
    const input: Record<string, unknown> = {
      schemaVersion: 1,
      chooser() {
        return { kind: "selected", safeDisplayName: "Workspace" };
      },
    };
    const bound = bindMockAuthorizedRootV1(input);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    input.chooser = () => {
      throw new Error("mutated-chooser");
    };
    input.origin = true;
    const outcome = await bound.value.requestGrant(LEGAL_REQUEST);
    expect(outcome.kind).toBe("selected");
    if (outcome.kind !== "selected") return;
    assertGrant(outcome.grant, "Workspace", "root:1", 1);
  });

  it("maps all four parser failures to ROOT_INPUT_INVALID with chooser=0", async () => {
    const { result, count } = bindWith(selectedChooser());
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const extra = { extra: true };
    await expect(result.value.requestGrant({ ...LEGAL_REQUEST, ...extra })).rejects.toEqual({
      code: "ROOT_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      operation: "request",
    });
    await expect(result.value.reauthorize({
      ...LEGAL_REQUEST,
      rootRef: { kind: "authorized-root", id: "root:1", revision: 1 },
      expectedRevision: 1,
      ...extra,
    })).rejects.toEqual({
      code: "ROOT_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      operation: "reauthorize",
    });
    await expect(result.value.inspect({
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root:1", revision: 1 },
      ...extra,
    })).rejects.toEqual({
      code: "ROOT_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      operation: "inspect",
    });
    await expect(result.value.revoke({
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root:1", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "revoke-1",
      ...extra,
    })).rejects.toEqual({
      code: "ROOT_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      operation: "revoke",
    });
    expect(count()).toBe(0);
  });

  it("reauthorize selected keeps id and bumps revision; cancel preserves the old row", async () => {
    let mode: "selected" | "cancelled" = "selected";
    const { result, count } = bindWith(() =>
      mode === "cancelled"
        ? Object.freeze({ kind: "cancelled" as const })
        : Object.freeze({ kind: "selected" as const, safeDisplayName: mode === "selected" ? "New" : "Workspace" }),
    );
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const granted = await result.value.requestGrant({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "reauth-1",
    });
    expect(granted.kind).toBe("selected");
    if (granted.kind !== "selected") return;
    const ref = granted.grant.rootRef;
    const reauthorized = await result.value.reauthorize({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "reauth-2",
      rootRef: ref,
      expectedRevision: 1,
    });
    expect(reauthorized.kind).toBe("selected");
    if (reauthorized.kind !== "selected") return;
    expect(reauthorized.grant.rootRef).toEqual({ kind: "authorized-root", id: "root:1", revision: 2 });
    expect(reauthorized.grant.safeDisplayName).toBe("New");
    mode = "cancelled";
    const cancelled = await result.value.reauthorize({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "reauth-3",
      rootRef: reauthorized.grant.rootRef,
      expectedRevision: 2,
    });
    expect(cancelled).toEqual({ kind: "cancelled" });
    const still = await result.value.inspect({
      schemaVersion: 1,
      rootRef: reauthorized.grant.rootRef,
    });
    expect(still.kind).toBe("active");
    if (still.kind !== "active") return;
    expect(still.grant.rootRef.revision).toBe(2);
    expect(count()).toBe(3);
  });

  it("reauthorize after restart mints a new id at revision 1", async () => {
    const { result, count } = bindWith(selectedChooser("After"));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const granted = await result.value.requestGrant({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "old",
    });
    expect(granted.kind).toBe("selected");
    if (granted.kind !== "selected") return;
    const oldRef = granted.grant.rootRef;
    result.value.restart();
    const next = await result.value.reauthorize({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "new",
      rootRef: oldRef,
      expectedRevision: 1,
    });
    expect(next.kind).toBe("selected");
    if (next.kind !== "selected") return;
    expect(next.grant.rootRef).toEqual({ kind: "authorized-root", id: "root:2", revision: 1 });
    expect(next.grant.rootRef.id).not.toBe(oldRef.id);
    expect(count()).toBe(2);
  });

  it("revision mismatch is ROOT_REVISION_CONFLICT with chooser=0", async () => {
    const { result, count } = bindWith(selectedChooser());
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const granted = await result.value.requestGrant({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "rev",
    });
    expect(granted.kind).toBe("selected");
    if (granted.kind !== "selected") return;
    const bumped = await result.value.reauthorize({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "rev-2",
      rootRef: granted.grant.rootRef,
      expectedRevision: 1,
    });
    expect(bumped.kind).toBe("selected");
    if (bumped.kind !== "selected") return;
    const before = count();
    await expect(result.value.reauthorize({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "rev-3",
      rootRef: granted.grant.rootRef,
      expectedRevision: 1,
    })).rejects.toEqual({
      code: "ROOT_REVISION_CONFLICT",
      retry: "never",
      recovery: "inspect_root",
      operation: "reauthorize",
    });
    await expect(result.value.inspect({
      schemaVersion: 1,
      rootRef: granted.grant.rootRef,
    })).rejects.toEqual({
      code: "ROOT_REVISION_CONFLICT",
      retry: "never",
      recovery: "inspect_root",
      operation: "inspect",
    });
    await expect(result.value.revoke({
      schemaVersion: 1,
      rootRef: granted.grant.rootRef,
      expectedRevision: 1,
      idempotencyKey: "rev-revoke",
    })).rejects.toEqual({
      code: "ROOT_REVISION_CONFLICT",
      retry: "never",
      recovery: "inspect_root",
      operation: "revoke",
    });
    expect(count()).toBe(before);
  });

  it("replays revoke for the same key and ref and conflicts on a changed ref", async () => {
    const { result } = bindWith(selectedChooser());
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const first = await result.value.requestGrant({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "a",
    });
    const second = await result.value.requestGrant({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "b",
    });
    expect(first.kind).toBe("selected");
    expect(second.kind).toBe("selected");
    if (first.kind !== "selected" || second.kind !== "selected") return;
    const receipt = await result.value.revoke({
      schemaVersion: 1,
      rootRef: first.grant.rootRef,
      expectedRevision: 1,
      idempotencyKey: "ns/revoke",
    });
    const replay = await result.value.revoke({
      schemaVersion: 1,
      rootRef: first.grant.rootRef,
      expectedRevision: 1,
      idempotencyKey: "ns/revoke",
    });
    expect(replay).toEqual(receipt);
    await expect(result.value.revoke({
      schemaVersion: 1,
      rootRef: second.grant.rootRef,
      expectedRevision: 1,
      idempotencyKey: "ns/revoke",
    })).rejects.toEqual({
      code: "ROOT_IDEMPOTENCY_CONFLICT",
      retry: "never",
      recovery: "fix_input",
      operation: "revoke",
    });
    expect(first.grant.rootRef.id).toBe("root:1");
    expect(second.grant.rootRef.id).toBe("root:2");
    expect(first.grant.rootRef.id).not.toContain("ns/revoke");
  });

  it("missing revoke row is ROOT_GRANT_REQUIRED and mint ids never embed the idempotencyKey", async () => {
    const { result } = bindWith(selectedChooser());
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const granted = await result.value.requestGrant({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "ns/grant-slash",
    });
    expect(granted.kind).toBe("selected");
    if (granted.kind !== "selected") return;
    expect(granted.grant.rootRef.id).toBe("root:1");
    expect(granted.grant.rootRef.id).not.toContain("ns/grant-slash");
    expect(granted.grant.rootRef.id).not.toContain("/");
    await expect(result.value.revoke({
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root:missing", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "missing",
    })).rejects.toEqual({
      code: "ROOT_GRANT_REQUIRED",
      retry: "same_input",
      recovery: "reauthorize",
      operation: "revoke",
    });
  });

  it("source calls shipped parsers, captures chooser, and never claims native picker", () => {
    expect(SOURCE).toContain("parseRequestRootGrantInputV1(");
    expect(SOURCE).toContain("parseReauthorizeRootInputV1(");
    expect(SOURCE).toContain("parseInspectRootInputV1(");
    expect(SOURCE).toContain("parseRevokeRootInputV1(");
    expect(SOURCE).toContain("from \"../agent/core/ports/authorized-root-input.js\"");
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("ROOT_NATIVE_PICKER_UNAVAILABLE");
    expect(SOURCE).not.toContain("sandbox-exec");
    expect(SOURCE).not.toContain("memory-host");
    expect(SOURCE).not.toContain("FX-ITEM-13-001");
    expect(SOURCE).not.toContain("008-A-A");
    expect(TWELVE_FIVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(EIGHT_B).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(EIGHT_B).toMatch(/\| 执行状态 \| `blocked` \|/);
  });
});
