import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createTauriAuthorizedRootPort, decodeAuthorizedRootTransport } from "../../../src/host/tauri/authorized-root.js";
import type {
  AuthorizedRootError,
  AuthorizedRootErrorCode,
  InspectRootInputV1,
  ReauthorizeRootInputV1,
  RequestRootGrantInputV1,
  RevokeRootInputV1,
  RootCapability,
  RootGrantV1,
  RootPurpose,
} from "../../../src/agent/core/ports/authorized-root-port.js";

const AUTHORITY = Object.freeze({
  owner: Object.freeze({ appId: "com.prologue.item13", ownerSubjectId: "owner:item13" }),
  runtimeInstanceId: "runtime:item13",
});
const REF = Object.freeze({ kind: "authorized-root" as const, id: "root:item13", revision: 1 });
const GRANT = Object.freeze({
  schemaVersion: 1 as const,
  rootRef: REF,
  purpose: "read-context" as const,
  capabilities: Object.freeze(["read"] as const),
  safeDisplayName: "Workspace",
});

type Expected = Readonly<{
  outcome: string; code: string | null; chooserCalls: number; stateRows: number;
  revision: number | null; idRelation: string;
}>;
type Fixture = Readonly<{
  schemaVersion: 1; fixtureId: string;
  cases: readonly Readonly<{ id: string; expected: Expected }>[];
  mutants: readonly string[];
}>;
type ChooserGiven =
  | Readonly<{ result: "selected"; safeDisplayName: string }>
  | Readonly<{ result: "cancelled" }>
  | Readonly<{ result: "unavailable" }>
  | Readonly<{ result: "denied" }>;

const fixture = JSON.parse(readFileSync(new URL("../../fixtures/item-13/authorized-root-lifecycle.v1.json", import.meta.url), "utf8")) as Fixture;
const ERROR_POLICY: Readonly<Record<AuthorizedRootErrorCode, Readonly<{ retry: string; recovery: string }>>> = Object.freeze({
  ROOT_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  ROOT_NATIVE_PICKER_UNAVAILABLE: Object.freeze({ retry: "same_input", recovery: "retry_picker" }),
  ROOT_SELECTION_DENIED: Object.freeze({ retry: "same_input", recovery: "select_another_root" }),
  ROOT_GRANT_REQUIRED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_GRANT_REVOKED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "inspect_root" }),
  ROOT_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  ROOT_PROTOCOL_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
});

function expectedRow(id: string): Expected {
  const row = fixture.cases.find((entry) => entry.id === id);
  if (!row) throw new Error(`missing fixture case ${id}`);
  return row.expected;
}

function consumeExpected(id: string, actual: Expected): void {
  expect(actual, id).toEqual(expectedRow(id));
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value: unknown = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof value === "string" ? value : undefined;
}

function okEnvelope(value: unknown): unknown {
  return Object.freeze({ schemaVersion: 1, status: "ok", value });
}

function errEnvelope(code: AuthorizedRootErrorCode, currentRevision?: number): unknown {
  const policy = ERROR_POLICY[code];
  const error = currentRevision === undefined
    ? Object.freeze({ code, retry: policy.retry, recovery: policy.recovery })
    : Object.freeze({ code, retry: policy.retry, recovery: policy.recovery, currentRevision });
  return Object.freeze({ schemaVersion: 1, status: "error", error });
}

function isSafeAscii(input: unknown): input is string {
  return typeof input === "string" && /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/.test(input) &&
    new TextEncoder().encode(input).byteLength >= 1 && new TextEncoder().encode(input).byteLength <= 256;
}

function readExact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) return undefined;
  const ownKeys = Reflect.ownKeys(input);
  if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))) return undefined;
  const values: unknown[] = [];
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
    values.push(descriptor.value);
  }
  return values;
}

type ScriptedRow = Readonly<{
  id: string;
  revision: number;
  purpose: RootPurpose;
  capabilities: readonly RootCapability[];
  safeDisplayName: string;
  revoked: boolean;
}>;

let scriptedRootSeq = 0;

class ScriptedRootProcess {
  private readonly chooser: ChooserGiven[];
  private pickerCalls = 0;
  private readonly rows = new Map<string, ScriptedRow>();
  private readonly replays = new Map<string, Readonly<{ fingerprint: string; envelope: unknown }>>();

  constructor(chooser: readonly ChooserGiven[]) {
    this.chooser = [...chooser];
  }

  counts(): Readonly<{ chooserCalls: number; stateRows: number }> {
    return Object.freeze({ chooserCalls: this.pickerCalls, stateRows: this.rows.size });
  }

  invoke(method: "request" | "inspect" | "reauthorize" | "revoke", payload: unknown): unknown {
    const outer = readExact(payload, ["authority", "input"]);
    const authorityValues = outer ? readExact(outer[0], ["owner", "runtimeInstanceId"]) : undefined;
    const owner = authorityValues ? readExact(authorityValues[0], ["appId", "ownerSubjectId"]) : undefined;
    if (!outer || !authorityValues || !owner || !isSafeAscii(owner[0]) || !isSafeAscii(owner[1]) || !isSafeAscii(authorityValues[1])) {
      return errEnvelope("ROOT_GRANT_REQUIRED");
    }
    if (method === "request") return this.request(outer[1]);
    if (method === "inspect") return this.inspect(outer[1]);
    if (method === "reauthorize") return this.reauthorize(outer[1]);
    return this.revoke(outer[1]);
  }

  private pick(): ChooserGiven | Readonly<{ result: "unavailable" }> {
    return this.chooser.shift() ?? Object.freeze({ result: "unavailable" as const });
  }

  private grantValue(row: ScriptedRow): RootGrantV1 {
    return Object.freeze({
      schemaVersion: 1 as const,
      rootRef: Object.freeze({ kind: "authorized-root" as const, id: row.id, revision: row.revision }),
      purpose: row.purpose,
      capabilities: Object.freeze([...row.capabilities]),
      safeDisplayName: row.safeDisplayName,
    });
  }

  private request(input: unknown): unknown {
    const values = readExact(input, ["schemaVersion", "purpose", "capabilities", "idempotencyKey"]);
    if (!values || values[0] !== 1 || typeof values[1] !== "string" || !Array.isArray(values[2]) || typeof values[3] !== "string") {
      return errEnvelope("ROOT_INPUT_INVALID");
    }
    const fingerprint = `request\0${String(values[1])}\0${(values[2] as readonly unknown[]).join(",")}`;
    const replayKey = `request:${String(values[3])}`;
    const replayed = this.replays.get(replayKey);
    if (replayed) return replayed.fingerprint === fingerprint ? replayed.envelope : errEnvelope("ROOT_IDEMPOTENCY_CONFLICT");
    const picked = this.pick();
    this.pickerCalls += 1;
    if (picked.result === "unavailable") return errEnvelope("ROOT_NATIVE_PICKER_UNAVAILABLE");
    if (picked.result === "denied") return errEnvelope("ROOT_SELECTION_DENIED");
    const envelope = picked.result === "cancelled"
      ? okEnvelope(Object.freeze({ kind: "cancelled" as const }))
      : okEnvelope(Object.freeze({
        kind: "selected" as const,
        grant: this.grantValue(this.publish({
          id: `root:scripted-${++scriptedRootSeq}`,
          revision: 1,
          purpose: values[1] as RootPurpose,
          capabilities: values[2] as readonly RootCapability[],
          safeDisplayName: picked.safeDisplayName,
          revoked: false,
        })),
      }));
    this.replays.set(replayKey, Object.freeze({ fingerprint, envelope }));
    return envelope;
  }

  private inspect(input: unknown): unknown {
    const values = readExact(input, ["schemaVersion", "rootRef"]);
    const reference = values ? readExact(values[1], ["kind", "id", "revision"]) : undefined;
    if (!values || values[0] !== 1 || !reference || reference[0] !== "authorized-root" || typeof reference[1] !== "string" || typeof reference[2] !== "number") {
      return errEnvelope("ROOT_INPUT_INVALID");
    }
    const row = this.rows.get(reference[1]);
    if (!row) {
      return okEnvelope(Object.freeze({
        kind: "reauthorization-required" as const,
        rootRef: Object.freeze({ kind: "authorized-root" as const, id: reference[1], revision: reference[2] }),
        reason: "host-restarted-or-unknown" as const,
      }));
    }
    if (row.revision !== reference[2]) return errEnvelope("ROOT_REVISION_CONFLICT", row.revision);
    if (row.revoked) {
      return okEnvelope(Object.freeze({
        kind: "reauthorization-required" as const,
        rootRef: Object.freeze({ kind: "authorized-root" as const, id: row.id, revision: row.revision }),
        reason: "revoked" as const,
      }));
    }
    return okEnvelope(Object.freeze({ kind: "active" as const, grant: this.grantValue(row) }));
  }

  private reauthorize(input: unknown): unknown {
    const values = readExact(input, ["schemaVersion", "purpose", "capabilities", "idempotencyKey", "rootRef", "expectedRevision"]);
    const reference = values ? readExact(values[4], ["kind", "id", "revision"]) : undefined;
    if (
      !values || values[0] !== 1 || typeof values[1] !== "string" || !Array.isArray(values[2]) || typeof values[3] !== "string" ||
      !reference || reference[0] !== "authorized-root" || typeof reference[1] !== "string" || typeof reference[2] !== "number" ||
      values[5] !== reference[2]
    ) {
      return errEnvelope("ROOT_INPUT_INVALID");
    }
    const fingerprint = `reauthorize\0${String(values[1])}\0${(values[2] as readonly unknown[]).join(",")}\0${String(reference[1])}:${String(reference[2])}`;
    const replayKey = `reauthorize:${String(values[3])}`;
    const replayed = this.replays.get(replayKey);
    if (replayed) return replayed.fingerprint === fingerprint ? replayed.envelope : errEnvelope("ROOT_IDEMPOTENCY_CONFLICT");
    const existing = this.rows.get(reference[1]);
    if (existing?.revoked) return errEnvelope("ROOT_GRANT_REVOKED");
    if (existing && existing.revision !== values[5]) return errEnvelope("ROOT_REVISION_CONFLICT", existing.revision);
    const picked = this.pick();
    this.pickerCalls += 1;
    if (picked.result === "unavailable") return errEnvelope("ROOT_NATIVE_PICKER_UNAVAILABLE");
    if (picked.result === "denied") return errEnvelope("ROOT_SELECTION_DENIED");
    if (picked.result === "cancelled") {
      const envelope = okEnvelope(Object.freeze({ kind: "cancelled" as const }));
      this.replays.set(replayKey, Object.freeze({ fingerprint, envelope }));
      return envelope;
    }
    const row = this.publish({
      id: existing?.id ?? `root:scripted-${++scriptedRootSeq}`,
      revision: existing ? existing.revision + 1 : 1,
      purpose: values[1] as RootPurpose,
      capabilities: values[2] as readonly RootCapability[],
      safeDisplayName: picked.safeDisplayName,
      revoked: false,
    });
    const envelope = okEnvelope(Object.freeze({ kind: "selected" as const, grant: this.grantValue(row) }));
    this.replays.set(replayKey, Object.freeze({ fingerprint, envelope }));
    return envelope;
  }

  private revoke(input: unknown): unknown {
    const values = readExact(input, ["schemaVersion", "rootRef", "expectedRevision", "idempotencyKey"]);
    const reference = values ? readExact(values[1], ["kind", "id", "revision"]) : undefined;
    if (
      !values || values[0] !== 1 || !reference || reference[0] !== "authorized-root" || typeof reference[1] !== "string" ||
      typeof reference[2] !== "number" || values[2] !== reference[2] || typeof values[3] !== "string"
    ) {
      return errEnvelope("ROOT_INPUT_INVALID");
    }
    const fingerprint = `revoke\0${String(reference[1])}\0${String(reference[2])}`;
    const replayKey = `revoke:${String(values[3])}`;
    const replayed = this.replays.get(replayKey);
    if (replayed) return replayed.fingerprint === fingerprint ? replayed.envelope : errEnvelope("ROOT_IDEMPOTENCY_CONFLICT");
    const row = this.rows.get(reference[1]);
    if (!row) return errEnvelope("ROOT_GRANT_REQUIRED");
    if (row.revoked) return errEnvelope("ROOT_GRANT_REVOKED");
    if (row.revision !== values[2]) return errEnvelope("ROOT_REVISION_CONFLICT", row.revision);
    const revoked = Object.freeze({ ...row, revoked: true });
    this.rows.set(row.id, revoked);
    const envelope = okEnvelope(Object.freeze({
      schemaVersion: 1 as const,
      rootRef: Object.freeze({ kind: "authorized-root" as const, id: revoked.id, revision: revoked.revision }),
      revokedRevision: revoked.revision,
      state: "revoked" as const,
    }));
    this.replays.set(replayKey, Object.freeze({ fingerprint, envelope }));
    return envelope;
  }

  private publish(row: ScriptedRow): ScriptedRow {
    this.rows.set(row.id, row);
    return row;
  }
}

function livePort(process: ScriptedRootProcess) {
  return createTauriAuthorizedRootPort(Object.freeze({
    getAuthority: () => AUTHORITY,
    getBridge: () => Object.freeze({
      rootInspect: async (payload: unknown) => decodeAuthorizedRootTransport(Promise.resolve(process.invoke("inspect", payload)), "inspect"),
      rootReauthorize: async (payload: unknown) => decodeAuthorizedRootTransport(Promise.resolve(process.invoke("reauthorize", payload)), "reauthorize"),
      rootRequest: async (payload: unknown) => decodeAuthorizedRootTransport(Promise.resolve(process.invoke("request", payload)), "request"),
      rootRevoke: async (payload: unknown) => decodeAuthorizedRootTransport(Promise.resolve(process.invoke("revoke", payload)), "revoke"),
    }),
  }));
}

function port(response: unknown) {
  const method = async () => response;
  return createTauriAuthorizedRootPort(Object.freeze({
    getAuthority: () => AUTHORITY,
    getBridge: () => Object.freeze({ rootInspect: method, rootReauthorize: method, rootRequest: method, rootRevoke: method }),
  }));
}

const requestRead: RequestRootGrantInputV1 = Object.freeze({
  schemaVersion: 1, purpose: "read-context", capabilities: Object.freeze(["read"] as const), idempotencyKey: "request-1",
});
const requestWorkspace: RequestRootGrantInputV1 = Object.freeze({
  schemaVersion: 1, purpose: "agent-workspace", capabilities: Object.freeze(["read", "write"] as const), idempotencyKey: "workspace",
});

describe("ITEM-13 authorized-root closed lifecycle boundary", () => {
  it("consumes all 14 closed expected rows from literal given against the real codec", async () => {
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("item-13-authorized-root-lifecycle/1");
    expect(fixture.cases.map((entry) => entry.id)).toEqual([
      "request-read-context", "request-workspace-write", "invalid-capability-tuple", "cancel-zero-row",
      "request-replay", "request-idempotency-conflict", "inspect-active", "reauthorize-same-process",
      "reauthorize-cancel-preserves-old", "revoke-invalidates-old", "revoke-replay",
      "restart-inspect-requires-reauth", "restart-reauth-new-id-rev1", "protocol-proxy-redaction",
    ]);
    const consumed = new Set<string>();
    const consume = (id: string, actual: Expected) => {
      consumeExpected(id, actual);
      consumed.add(id);
    };

    const readProcess = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Workspace" })]);
    const readPort = livePort(readProcess);
    const readSelected = await readPort.requestGrant(requestRead);
    expect(readSelected.kind).toBe("selected");
    const readGrant = readSelected.kind === "selected" ? readSelected.grant : undefined;
    expect(readGrant?.capabilities).toEqual(["read"]);
    expect(readGrant?.capabilities).not.toEqual(["read", "write"]);
    consume("request-read-context", {
      outcome: readSelected.kind, code: null, ...readProcess.counts(), revision: readGrant?.rootRef.revision ?? null, idRelation: "new",
    });
    const replayed = await readPort.requestGrant(requestRead);
    expect(replayed).toEqual(readSelected);
    consume("request-replay", {
      outcome: replayed.kind, code: null, ...readProcess.counts(), revision: readGrant?.rootRef.revision ?? null, idRelation: "same",
    });
    const conflict = await readPort.requestGrant({
      schemaVersion: 1, purpose: "agent-workspace", capabilities: ["read", "write"], idempotencyKey: "request-1",
    }).catch((error: unknown) => error);
    expect(errorCode(conflict)).toBe("ROOT_IDEMPOTENCY_CONFLICT");
    consume("request-idempotency-conflict", {
      outcome: "error", code: "ROOT_IDEMPOTENCY_CONFLICT", ...readProcess.counts(), revision: readGrant?.rootRef.revision ?? null, idRelation: "same",
    });
    const inspected = await readPort.inspect({ schemaVersion: 1, rootRef: readGrant!.rootRef } satisfies InspectRootInputV1);
    expect(inspected.kind).toBe("active");
    consume("inspect-active", {
      outcome: inspected.kind, code: null, ...readProcess.counts(), revision: readGrant?.rootRef.revision ?? null, idRelation: "same",
    });

    const workspaceProcess = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Workspace" })]);
    const workspaceSelected = await livePort(workspaceProcess).requestGrant(requestWorkspace);
    expect(workspaceSelected.kind === "selected" ? workspaceSelected.grant.capabilities : undefined).toEqual(["read", "write"]);
    consume("request-workspace-write", {
      outcome: workspaceSelected.kind, code: null, ...workspaceProcess.counts(),
      revision: workspaceSelected.kind === "selected" ? workspaceSelected.grant.rootRef.revision : null, idRelation: "new",
    });

    const invalidProcess = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Workspace" })]);
    const invalid = await livePort(invalidProcess).requestGrant({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read", "write"], idempotencyKey: "bad",
    } as never).catch((error: unknown) => error);
    expect(errorCode(invalid)).toBe("ROOT_INPUT_INVALID");
    consume("invalid-capability-tuple", {
      outcome: "error", code: "ROOT_INPUT_INVALID", ...invalidProcess.counts(), revision: null, idRelation: "none",
    });

    const cancelProcess = new ScriptedRootProcess([Object.freeze({ result: "cancelled" })]);
    const cancelled = await livePort(cancelProcess).requestGrant({
      schemaVersion: 1, purpose: "agent-workspace", capabilities: ["read"], idempotencyKey: "cancel-1",
    });
    expect(cancelled).toEqual({ kind: "cancelled" });
    consume("cancel-zero-row", {
      outcome: cancelled.kind, code: null, ...cancelProcess.counts(), revision: null, idRelation: "none",
    });

    const reauthProcess = new ScriptedRootProcess([
      Object.freeze({ result: "selected", safeDisplayName: "Old" }),
      Object.freeze({ result: "selected", safeDisplayName: "New" }),
    ]);
    const reauthPort = livePort(reauthProcess);
    const first = await reauthPort.requestGrant({ ...requestRead, idempotencyKey: "selected-first" });
    const firstRef = first.kind === "selected" ? first.grant.rootRef : REF;
    const second = await reauthPort.reauthorize({
      schemaVersion: 1, purpose: "agent-workspace", capabilities: ["read", "write"], idempotencyKey: "reauth-selected",
      rootRef: firstRef, expectedRevision: 1,
    } satisfies ReauthorizeRootInputV1);
    expect(second.kind === "selected" ? second.grant.rootRef.id : undefined).toBe(firstRef.id);
    expect(second.kind === "selected" ? second.grant.rootRef.revision : undefined).toBe(2);
    consume("reauthorize-same-process", {
      outcome: second.kind, code: null, ...reauthProcess.counts(),
      revision: second.kind === "selected" ? second.grant.rootRef.revision : null, idRelation: "same",
    });

    const preserveProcess = new ScriptedRootProcess([
      Object.freeze({ result: "selected", safeDisplayName: "Keep" }),
      Object.freeze({ result: "cancelled" }),
    ]);
    const preservePort = livePort(preserveProcess);
    const preserved = await preservePort.requestGrant({ ...requestRead, idempotencyKey: "preserve" });
    const preservedRef = preserved.kind === "selected" ? preserved.grant.rootRef : REF;
    const preserveCancel = await preservePort.reauthorize({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "reauth-cancel",
      rootRef: preservedRef, expectedRevision: 1,
    });
    expect(preserveCancel).toEqual({ kind: "cancelled" });
    const stillActive = await preservePort.inspect({ schemaVersion: 1, rootRef: preservedRef });
    expect(stillActive.kind === "active" ? stillActive.grant.rootRef.revision : undefined).toBe(1);
    consume("reauthorize-cancel-preserves-old", {
      outcome: preserveCancel.kind, code: null, ...preserveProcess.counts(), revision: 1, idRelation: "same",
    });

    const revokeProcess = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Revoke" })]);
    const revokePort = livePort(revokeProcess);
    const revokeGrant = await revokePort.requestGrant({ ...requestRead, idempotencyKey: "revoke-first" });
    const revokeRef = revokeGrant.kind === "selected" ? revokeGrant.grant.rootRef : REF;
    const revokeInput: RevokeRootInputV1 = Object.freeze({
      schemaVersion: 1, rootRef: revokeRef, expectedRevision: 1, idempotencyKey: "revoke",
    });
    const receipt = await revokePort.revoke(revokeInput);
    expect(receipt.state).toBe("revoked");
    consume("revoke-invalidates-old", {
      outcome: receipt.state, code: null, ...revokeProcess.counts(), revision: receipt.revokedRevision, idRelation: "same",
    });
    const revokeReplay = await revokePort.revoke(revokeInput);
    expect(revokeReplay).toEqual(receipt);
    consume("revoke-replay", {
      outcome: revokeReplay.state, code: null, ...revokeProcess.counts(), revision: revokeReplay.revokedRevision, idRelation: "same",
    });

    const oldProcess = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Old" })]);
    const oldSelected = await livePort(oldProcess).requestGrant({ ...requestRead, idempotencyKey: "old" });
    const oldRef = oldSelected.kind === "selected" ? oldSelected.grant.rootRef : REF;
    const restartInspectProcess = new ScriptedRootProcess([]);
    const restartSnapshot = await livePort(restartInspectProcess).inspect({ schemaVersion: 1, rootRef: oldRef });
    expect(restartSnapshot.kind).toBe("reauthorization-required");
    expect(restartSnapshot.kind === "reauthorization-required" ? restartSnapshot.reason : undefined).toBe("host-restarted-or-unknown");
    consume("restart-inspect-requires-reauth", {
      outcome: restartSnapshot.kind, code: null, ...restartInspectProcess.counts(), revision: oldRef.revision, idRelation: "old",
    });
    const restartReauthProcess = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "After" })]);
    const newGrant = await livePort(restartReauthProcess).reauthorize({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "reauth-new",
      rootRef: oldRef, expectedRevision: 1,
    });
    expect(newGrant.kind === "selected" ? newGrant.grant.rootRef.id : oldRef.id).not.toBe(oldRef.id);
    expect(newGrant.kind === "selected" ? newGrant.grant.rootRef.revision : undefined).toBe(1);
    consume("restart-reauth-new-id-rev1", {
      outcome: newGrant.kind, code: null, ...restartReauthProcess.counts(),
      revision: newGrant.kind === "selected" ? newGrant.grant.rootRef.revision : null, idRelation: "different",
    });

    const proxyProcess = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Leak" })]);
    const proxyPort = livePort(proxyProcess);
    const hostile = Object.freeze({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "proxy", path: "/Users/secret/path",
    });
    const proxyError = await proxyPort.requestGrant(hostile as never).catch((error: unknown) => error);
    expect(errorCode(proxyError)).toBe("ROOT_INPUT_INVALID");
    expect(JSON.stringify(proxyError)).not.toContain("secret");
    expect(JSON.stringify(proxyError)).not.toContain("/Users");
    consume("protocol-proxy-redaction", {
      outcome: "error", code: "ROOT_INPUT_INVALID", ...proxyProcess.counts(), revision: null, idRelation: "none",
    });

    expect([...consumed].sort()).toEqual([...fixture.cases.map((entry) => entry.id)].sort());
  });

  it("projects selected/cancelled/active/revoked values as detached deep-frozen data", async () => {
    const rawGrant = { ...GRANT, capabilities: ["read"] };
    const selected = await port({ kind: "selected", grant: rawGrant }).requestGrant({ schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "request-1" });
    expect(selected).toEqual({ kind: "selected", grant: GRANT });
    expect(Object.isFrozen(selected)).toBe(true);
    if (selected.kind === "selected") {
      expect(Object.isFrozen(selected.grant)).toBe(true); expect(Object.isFrozen(selected.grant.rootRef)).toBe(true);
      expect(Object.isFrozen(selected.grant.capabilities)).toBe(true); expect(selected.grant).not.toBe(rawGrant);
      expect(selected.grant.capabilities).toEqual(["read"]);
      const inspected = await port({ kind: "active", grant: selected.grant }).inspect({ schemaVersion: 1, rootRef: selected.grant.rootRef });
      expect(inspected.kind === "active" ? inspected.grant.capabilities : undefined).toEqual(["read"]);
      const replay = await port({ kind: "selected", grant: selected.grant }).requestGrant({ schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "request-1" });
      expect(replay.kind === "selected" ? replay.grant.capabilities : undefined).toEqual(["read"]);
    }
    expect(await port({ kind: "cancelled" }).requestGrant({ schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "cancel-1" })).toEqual({ kind: "cancelled" });
    expect(await port({ kind: "active", grant: GRANT }).inspect({ schemaVersion: 1, rootRef: REF })).toEqual({ kind: "active", grant: GRANT });
    expect(await port({ schemaVersion: 1, rootRef: REF, revokedRevision: 1, state: "revoked" }).revoke({ schemaVersion: 1, rootRef: REF, expectedRevision: 1, idempotencyKey: "revoke-1" })).toEqual({ schemaVersion: 1, rootRef: REF, revokedRevision: 1, state: "revoked" });
  });

  it("rejects invalid tuples before authority/transport and does not trigger hostile getters", async () => {
    let authorityCalls = 0; let transportCalls = 0; let getterCalls = 0;
    const boundary = createTauriAuthorizedRootPort(Object.freeze({
      getAuthority: () => { authorityCalls += 1; return AUTHORITY; },
      getBridge: () => { transportCalls += 1; throw new Error("/Users/secret/path"); },
    }));
    const hostile = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(hostile, "schemaVersion", { enumerable: true, get() { getterCalls += 1; return 1; } });
    await expect(boundary.requestGrant(hostile as never)).rejects.toMatchObject({ code: "ROOT_INPUT_INVALID", operation: "request" });
    await expect(boundary.requestGrant({ schemaVersion: 1, purpose: "read-context", capabilities: ["read", "write"], idempotencyKey: "bad" } as never)).rejects.toMatchObject({ code: "ROOT_INPUT_INVALID" });
    expect([authorityCalls, transportCalls, getterCalls]).toEqual([0, 0, 0]);
  });

  it("maps transport/protocol/revision errors to bounded stackless errors", async () => {
    const transport = createTauriAuthorizedRootPort(Object.freeze({ getAuthority: () => AUTHORITY, getBridge: () => Object.freeze({
      rootRequest: async () => { throw new Error("/Users/secret/path"); }, rootInspect: async () => ({}), rootReauthorize: async () => ({}), rootRevoke: async () => ({}),
    }) }));
    const caught = await transport.requestGrant({ schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "safe" }).catch((error: unknown) => error) as AuthorizedRootError;
    expect(errorCode(caught)).toBe("ROOT_NATIVE_PICKER_UNAVAILABLE"); expect(caught.stack).toBeUndefined(); expect(JSON.stringify(caught)).not.toContain("secret");
    await expect(port({ schemaVersion: 1, status: "error", error: { code: "ROOT_REVISION_CONFLICT", retry: "never", recovery: "inspect_root", currentRevision: 2 } }).inspect({ schemaVersion: 1, rootRef: REF })).rejects.toMatchObject({ code: "ROOT_PROTOCOL_INVALID" });
    await expect(port({ extra: "/Users/secret/path" }).inspect({ schemaVersion: 1, rootRef: REF })).rejects.toMatchObject({ code: "ROOT_PROTOCOL_INVALID" });

    const proxy = new Proxy({}, {
      getPrototypeOf() { throw new Error("/Users/secret/path"); },
    });
    const proxyBoundary = createTauriAuthorizedRootPort(Object.freeze({
      getAuthority: () => { throw proxy; },
      getBridge: () => Object.freeze({ rootInspect: async () => ({}), rootReauthorize: async () => ({}), rootRequest: async () => ({}), rootRevoke: async () => ({}) }),
    }));
    const proxyError = await proxyBoundary.inspect({ schemaVersion: 1, rootRef: REF }).catch((error: unknown) => error) as AuthorizedRootError;
    expect(proxyError).toMatchObject({ code: "ROOT_GRANT_REQUIRED", operation: "inspect" });
    expect(proxyError.stack).toBeUndefined(); expect(JSON.stringify(proxyError)).not.toContain("secret");

    const forged = Object.freeze(Object.assign(new Error("/Users/secret/path"), {
      name: "AuthorizedRootError", code: "ROOT_GRANT_REVOKED", retry: "same_input",
      recovery: "reauthorize", operation: "inspect", stack: undefined,
    }));
    const forgedBoundary = createTauriAuthorizedRootPort(Object.freeze({
      getAuthority: () => AUTHORITY,
      getBridge: () => Object.freeze({ rootInspect: async () => { throw forged; }, rootReauthorize: async () => ({}), rootRequest: async () => ({}), rootRevoke: async () => ({}) }),
    }));
    const forgedError = await forgedBoundary.inspect({ schemaVersion: 1, rootRef: REF }).catch((error: unknown) => error) as AuthorizedRootError;
    expect(forgedError).toMatchObject({ code: "ROOT_NATIVE_PICKER_UNAVAILABLE", operation: "inspect" });
    expect(forgedError).not.toBe(forged); expect(Object.getPrototypeOf(forgedError)).toBe(Error.prototype); expect(Object.isFrozen(forgedError)).toBe(true);
    expect(Reflect.ownKeys(forgedError).sort()).toEqual(["code", "message", "name", "operation", "recovery", "retry", "stack"]);
    for (const key of Reflect.ownKeys(forgedError)) {
      const descriptor = Object.getOwnPropertyDescriptor(forgedError, key)!;
      expect(descriptor).toMatchObject({ configurable: false, writable: false });
    }
    expect(JSON.stringify(forgedError)).not.toContain("secret");

    let decoded: unknown;
    const issuedBoundary = createTauriAuthorizedRootPort(Object.freeze({
      getAuthority: () => AUTHORITY,
      getBridge: () => Object.freeze({
        rootInspect: async () => decodeAuthorizedRootTransport(Promise.resolve(Object.freeze({
          schemaVersion: 1, status: "error", error: Object.freeze({
            code: "ROOT_REVISION_CONFLICT", retry: "never", recovery: "inspect_root", currentRevision: 2,
          }),
        })), "inspect").catch((error: unknown) => { decoded = error; throw error; }),
        rootReauthorize: async () => ({}), rootRequest: async () => ({}), rootRevoke: async () => ({}),
      }),
    }));
    const rebuilt = await issuedBoundary.inspect({ schemaVersion: 1, rootRef: REF }).catch((error: unknown) => error) as AuthorizedRootError;
    expect(rebuilt).not.toBe(decoded);
    expect(rebuilt).toMatchObject({ code: "ROOT_REVISION_CONFLICT", retry: "never", recovery: "inspect_root", operation: "inspect", currentRevision: 2 });
    expect(Object.getPrototypeOf(rebuilt)).toBe(Error.prototype); expect(Object.isFrozen(rebuilt)).toBe(true);

    const target = {};
    const revokedInput = Proxy.revocable(target, {});
    revokedInput.revoke();
    await expect(transport.requestGrant(revokedInput.proxy as never)).rejects.toMatchObject({ code: "ROOT_INPUT_INVALID", operation: "request" });
  });

  it("kills the six fixture mutants with exact topology/state/security invariants", async () => {
    expect(fixture.mutants).toEqual([
      "MUT-ROOT-DEFAULT-WRITE", "MUT-CANCEL-CREATES-ROW", "MUT-REPLAY-OPENS-PICKER",
      "MUT-REAUTH-REUSES-OLD-REVISION", "MUT-RESTART-RESTORES-PATH", "MUT-ERROR-LEAKS-PATH",
    ]);

    const defaultWrite = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Workspace" })]);
    const defaultGrant = await livePort(defaultWrite).requestGrant(requestRead);
    expect(defaultGrant.kind === "selected" ? defaultGrant.grant.capabilities : undefined).toEqual(["read"]);
    expect(defaultGrant.kind === "selected" ? defaultGrant.grant.capabilities : undefined).not.toEqual(["read", "write"]);

    const cancel = new ScriptedRootProcess([Object.freeze({ result: "cancelled" })]);
    const cancelled = await livePort(cancel).requestGrant({ ...requestRead, idempotencyKey: "mut-cancel" });
    expect(cancelled.kind).toBe("cancelled");
    expect(cancel.counts().stateRows).toBe(0);
    expect(cancel.counts().stateRows).not.toBe(1);

    const replay = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Workspace" })]);
    const replayPort = livePort(replay);
    await replayPort.requestGrant({ ...requestRead, idempotencyKey: "mut-replay" });
    await replayPort.requestGrant({ ...requestRead, idempotencyKey: "mut-replay" });
    expect(replay.counts().chooserCalls).toBe(1);
    expect(replay.counts().chooserCalls).not.toBe(2);

    const reauth = new ScriptedRootProcess([
      Object.freeze({ result: "selected", safeDisplayName: "Old" }),
      Object.freeze({ result: "selected", safeDisplayName: "New" }),
    ]);
    const reauthPort = livePort(reauth);
    const original = await reauthPort.requestGrant({ ...requestRead, idempotencyKey: "mut-reauth" });
    const originalRef = original.kind === "selected" ? original.grant.rootRef : REF;
    const next = await reauthPort.reauthorize({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "mut-reauth-2",
      rootRef: originalRef, expectedRevision: 1,
    });
    expect(next.kind === "selected" ? next.grant.rootRef.revision : undefined).toBe(2);
    expect(next.kind === "selected" ? next.grant.rootRef.revision : undefined).not.toBe(1);

    const oldProcess = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Old" })]);
    const oldSelected = await livePort(oldProcess).requestGrant({ ...requestRead, idempotencyKey: "mut-restart" });
    const oldRef = oldSelected.kind === "selected" ? oldSelected.grant.rootRef : REF;
    const restarted = new ScriptedRootProcess([]);
    const afterRestart = await livePort(restarted).inspect({ schemaVersion: 1, rootRef: oldRef });
    expect(afterRestart.kind).toBe("reauthorization-required");
    expect(afterRestart.kind).not.toBe("active");
    expect(JSON.stringify(afterRestart)).not.toContain("/Users");

    const leak = new ScriptedRootProcess([Object.freeze({ result: "selected", safeDisplayName: "Leak" })]);
    const leakError = await livePort(leak).requestGrant({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "mut-leak", path: "/Users/secret/path",
    } as never).catch((error: unknown) => error);
    expect(errorCode(leakError)).toBe("ROOT_INPUT_INVALID");
    expect(JSON.stringify(leakError)).not.toContain("secret");
    expect(JSON.stringify(leakError)).not.toContain("/Users");
    expect(leak.counts()).toEqual({ chooserCalls: 0, stateRows: 0 });
  });
});
