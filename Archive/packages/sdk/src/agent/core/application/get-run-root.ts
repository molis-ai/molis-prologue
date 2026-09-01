import { deriveOwnerNamespaceDigest, type RuntimeIdentity } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { AGENT_RUN_STORE_CODEC, type AgentRunStoreEnvelopeV1 } from "./start-agent.js";
import { decodeAgentRunStoreEnvelopeV1 } from "../domain/permission-current.js";
import {
  copyExactRefForAgent,
  readClosedDataObject,
  snapshotValue,
} from "../domain/run.js";
import type {
  AgentRunRootReadErrorCodeV1,
  AgentRunRootReadInputV1,
  AgentRunRootReadResultV1,
  AgentRunRootReadSourceV1,
} from "../ports/run-root-read-source.js";

const INPUT_KEYS = Object.freeze(["schemaVersion", "runRef"] as const);
const ROW_KEYS = Object.freeze(["ref", "ownerDigest", "codecVersion", "value", "valueDigest"] as const);

function fail(code: AgentRunRootReadErrorCodeV1): AgentRunRootReadResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function decodeInput(input: unknown): AgentRunRootReadInputV1 | undefined {
  const snapshot = readClosedDataObject(input, INPUT_KEYS);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  return runRef ? Object.freeze({ schemaVersion: 1 as const, runRef }) : undefined;
}

function errorCode(error: unknown): unknown {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const descriptor = Reflect.getOwnPropertyDescriptor(error, "code");
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function storeFailure(error: unknown): AgentRunRootReadResultV1 {
  const code = errorCode(error);
  return code === "AGENT_INPUT_INVALID" || code === "STORAGE_CORRUPT"
    ? fail("STORAGE_CORRUPT")
    : fail("STORAGE_UNAVAILABLE");
}

function projectRow(
  row: StoredEnvelope<AgentRunStoreEnvelopeV1>,
  ownerDigest: string,
  requested: AgentRunRootReadInputV1["runRef"],
): AgentRunRootReadResultV1 {
  const snapshot = readClosedDataObject(row, ROW_KEYS);
  if (!snapshot) return fail("STORAGE_CORRUPT");
  const physicalRef = copyExactRefForAgent(snapshotValue(snapshot, "ref"), "agent-run");
  const storedOwnerDigest = snapshotValue(snapshot, "ownerDigest");
  const codecVersion = snapshotValue(snapshot, "codecVersion");
  const envelope = decodeAgentRunStoreEnvelopeV1(snapshotValue(snapshot, "value"));
  if (
    !physicalRef ||
    physicalRef.id !== requested.id ||
    storedOwnerDigest !== ownerDigest ||
    codecVersion !== 1 ||
    !envelope
  ) {
    return fail("STORAGE_CORRUPT");
  }
  const run = envelope.run;
  if (
    run.ref.kind !== "agent-run" ||
    run.ref.id !== requested.id ||
    run.revision !== run.ref.revision ||
    physicalRef.revision < run.ref.revision
  ) {
    return fail("STORAGE_CORRUPT");
  }
  if (run.ref.revision !== requested.revision) return fail("RUN_NOT_FOUND");
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      runRef: Object.freeze({ ...run.ref }),
      sessionRef: Object.freeze({ ...run.sessionRef }),
      operationRef: Object.freeze({ ...run.operationRef }),
      state: run.state,
    }),
  });
}

export function bindAgentRunRootReadSourceV1(
  input: Readonly<{
    readonly runtimeIdentity: RuntimeIdentity;
    readonly store: AtomicStorePort;
  }>,
): AgentRunRootReadSourceV1 {
  const owner = Object.freeze({
    appId: input.runtimeIdentity.app.appId,
    ownerSubjectId: input.runtimeIdentity.ownerSubjectId,
  });
  const ownerDigest = deriveOwnerNamespaceDigest(owner);
  const capturedGet = Function.prototype.bind.call(input.store.get, input.store) as AtomicStorePort["get"];
  return Object.freeze({
    async get(rawInput: AgentRunRootReadInputV1) {
      const decoded = decodeInput(rawInput);
      if (!decoded) return fail("AGENT_INPUT_INVALID");
      let row: StoredEnvelope<AgentRunStoreEnvelopeV1> | null;
      try {
        row = await capturedGet({
          owner,
          kind: "agent-run",
          id: decoded.runRef.id,
          codec: AGENT_RUN_STORE_CODEC,
        });
      } catch (error) {
        return storeFailure(error);
      }
      if (row === null) return fail("RUN_NOT_FOUND");
      return projectRow(row, ownerDigest, decoded.runRef);
    },
  });
}
