import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import {
  type AppDataClockMs,
  type AppDataCollectionState,
  type AppDataDigest,
  type AppDataDomainResult,
  type AppDataPresence,
  type AppDataRecordState,
  type AppDataRevision,
  type AppDataSchemaVersion,
  type CanonicalJson,
  childIssuePath,
  deepFreeze,
  fail,
  failIssue,
  inspectPlainObject,
  ownStringKeys,
  readClock,
  readClosedObject,
  readDataValue,
  readDigest,
  readSchemaVersion,
  rejectClosedKeys,
  wrapDomain,
} from "./errors.js";
import {
  type CanonicalAppDataCollectionDefinitionV1,
  RECORD_FINGERPRINT_PREFIX,
  computeOwnerDigest,
  computeRefBinding,
  copyExactRef,
  copyOwner,
  detachCanonicalJson,
  metadataEncodingLimits,
  ownersEqual,
  parseCanonicalDefinition,
  parseExactRef,
  parseOwner,
  parseSecureBodyBinding,
  projectionFingerprint,
  refsEqual,
} from "./collection.js";
import {
  type AppDataQuarantineIssueV1,
  type AppDataRecordCommandV1,
  type AppDataSecureActionV1,
  COMMAND_FINGERPRINT_PREFIX,
  commandProjection,
  parseRecordCommand,
} from "./commands.js";

export type AppDataSecureBodyBindingV1 = AppDataPresence<{
  readonly ref: ExactRef<"secure-content">;
}>;

export interface AppDataRecordEnvelopeBaseV1 {
  readonly envelopeSchemaVersion: 1;
  readonly ref: ExactRef<"app-data-record">;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly owner: OwnerScope;
  readonly definitionFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly createdAtMs: AppDataClockMs;
  readonly updatedAtMs: AppDataClockMs;
  readonly recordFingerprint: AppDataDigest;
}

export interface AppDataLiveRecordEnvelopeV1 extends AppDataRecordEnvelopeBaseV1 {
  readonly state: "live";
  readonly metadata: CanonicalJson;
  readonly secureBody: AppDataSecureBodyBindingV1;
}

export interface AppDataTombstoneRecordEnvelopeV1 extends AppDataRecordEnvelopeBaseV1 {
  readonly state: "tombstone";
  readonly lastLiveRef: ExactRef<"app-data-record">;
  readonly lastLiveFingerprint: AppDataDigest;
}

export interface AppDataQuarantinedRecordEnvelopeV1 extends AppDataRecordEnvelopeBaseV1 {
  readonly state: "quarantined";
  readonly sourceValueDigest: AppDataDigest;
  readonly issues: readonly AppDataQuarantineIssueV1[];
  readonly lastValidLive: AppDataPresence<{
    readonly ref: ExactRef<"app-data-record">;
    readonly fingerprint: AppDataDigest;
  }>;
}

export type AppDataRecordEnvelopeV1 =
  | AppDataLiveRecordEnvelopeV1
  | AppDataTombstoneRecordEnvelopeV1
  | AppDataQuarantinedRecordEnvelopeV1;

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const BASE_KEYS = [
  "envelopeSchemaVersion",
  "ref",
  "collectionRef",
  "owner",
  "definitionFingerprint",
  "recordSchemaVersion",
  "createdAtMs",
  "updatedAtMs",
  "recordFingerprint",
  "state",
] as const;
const LIVE_KEYS = [...BASE_KEYS, "metadata", "secureBody"] as const;
const TOMBSTONE_KEYS = [...BASE_KEYS, "lastLiveRef", "lastLiveFingerprint"] as const;
const QUARANTINE_KEYS = [...BASE_KEYS, "sourceValueDigest", "issues", "lastValidLive"] as const;
const REDUCE_KEYS = ["current", "command", "definition", "collectionState", "clockMs"] as const;
const MIGRATE_KEYS = ["current", "definition", "metadata", "clockMs"] as const;
const RECORD_MUTATE_STATES = new Set<AppDataCollectionState>(["ready", "ready_with_quarantine"]);
const RECORD_REPAIR_STATES = new Set<AppDataCollectionState>([
  "ready",
  "ready_with_quarantine",
  "migrating",
]);
const ALL_COLLECTION_STATES = new Set<AppDataCollectionState>([
  "registered",
  "migration_required",
  "migrating",
  "ready",
  "ready_with_quarantine",
  "failed",
  "purging",
  "reconciliation_required",
  "purged",
]);

function envelopeProjection(envelope: AppDataRecordEnvelopeV1): unknown {
  const shared = {
    collectionRefBinding: computeRefBinding(
      envelope.collectionRef,
      "app-data-collection",
      FAIL,
      "/collectionRef",
    ),
    createdAtMs: envelope.createdAtMs,
    definitionFingerprint: envelope.definitionFingerprint,
    envelopeSchemaVersion: 1,
    ownerDigest: computeOwnerDigest(envelope.owner, FAIL, "/owner"),
    recordRefBinding: computeRefBinding(envelope.ref, "app-data-record", FAIL, "/ref"),
    recordSchemaVersion: envelope.recordSchemaVersion,
    updatedAtMs: envelope.updatedAtMs,
  };
  if (envelope.state === "live") {
    return {
      ...shared,
      metadata: envelope.metadata,
      secureBody: envelope.secureBody.presence === "absent"
        ? { presence: "absent" }
        : {
          presence: "present",
          refBinding: computeRefBinding(
            envelope.secureBody.ref,
            "secure-content",
            FAIL,
            "/secureBody/ref",
          ),
        },
      state: "live",
    };
  }
  if (envelope.state === "tombstone") {
    return {
      ...shared,
      lastLiveFingerprint: envelope.lastLiveFingerprint,
      lastLiveRefBinding: computeRefBinding(
        envelope.lastLiveRef,
        "app-data-record",
        FAIL,
        "/lastLiveRef",
      ),
      state: "tombstone",
    };
  }
  return {
    ...shared,
    issues: envelope.issues.map((issue) => ({ code: issue.code, path: issue.path })),
    lastValidLive: envelope.lastValidLive.presence === "absent"
      ? { presence: "absent" }
      : {
        presence: "present",
        fingerprint: envelope.lastValidLive.fingerprint,
        refBinding: computeRefBinding(
          envelope.lastValidLive.ref,
          "app-data-record",
          FAIL,
          "/lastValidLive/ref",
        ),
      },
    sourceValueDigest: envelope.sourceValueDigest,
    state: "quarantined",
  };
}

function computeRecordFingerprint(envelope: AppDataRecordEnvelopeV1): AppDataDigest {
  return projectionFingerprint(RECORD_FINGERPRINT_PREFIX, envelopeProjection(envelope), FAIL);
}

function parseLastValidLive(
  input: unknown,
  parentPath: string,
): AppDataQuarantinedRecordEnvelopeV1["lastValidLive"] {
  const objectValue = inspectPlainObject(input, FAIL, parentPath);
  const keys = ownStringKeys(objectValue, FAIL);
  if (!keys.includes("presence")) failIssue(FAIL, childIssuePath(parentPath, "presence"));
  const presence = readDataValue(objectValue, "presence", FAIL, childIssuePath(parentPath, "presence"));
  if (presence === "absent") {
    rejectClosedKeys(keys, ["presence"], FAIL, parentPath);
    return Object.freeze({ presence: "absent" });
  }
  if (presence === "present") {
    rejectClosedKeys(keys, ["presence", "ref", "fingerprint"], FAIL, parentPath);
    return Object.freeze({
      presence: "present" as const,
      ref: parseExactRef(
        readDataValue(objectValue, "ref", FAIL, childIssuePath(parentPath, "ref")),
        "app-data-record",
        FAIL,
        childIssuePath(parentPath, "ref"),
      ),
      fingerprint: readDigest(
        readDataValue(objectValue, "fingerprint", FAIL, childIssuePath(parentPath, "fingerprint")),
        FAIL,
        childIssuePath(parentPath, "fingerprint"),
      ),
    });
  }
  failIssue(FAIL, childIssuePath(parentPath, "presence"));
}

function parseIssuesFromEnvelope(
  input: unknown,
  parentPath: string,
): readonly AppDataQuarantineIssueV1[] {
  if (!Array.isArray(input)) failIssue(FAIL, parentPath);
  const values = input as readonly unknown[];
  if (values.length < 1 || values.length > 16) failIssue(FAIL, parentPath);
  const issues: AppDataQuarantineIssueV1[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const path = childIssuePath(parentPath, String(index));
    const objectValue = readClosedObject(values[index], ["code", "path"], FAIL, path);
    const code = readDataValue(objectValue, "code", FAIL, childIssuePath(path, "code"));
    const issuePath = readDataValue(objectValue, "path", FAIL, childIssuePath(path, "path"));
    if (typeof code !== "string" || typeof issuePath !== "string") failIssue(FAIL, path);
    issues.push(Object.freeze({ code, path: issuePath }));
  }
  return Object.freeze(issues);
}

export function parseRecordEnvelope(input: unknown): AppDataRecordEnvelopeV1 {
  const objectValue = inspectPlainObject(input, FAIL, "");
  const keys = ownStringKeys(objectValue, FAIL);
  if (!keys.includes("state")) failIssue(FAIL, "/state");
  const state = readDataValue(objectValue, "state", FAIL, "/state");
  const allowed =
    state === "live" ? LIVE_KEYS
    : state === "tombstone" ? TOMBSTONE_KEYS
    : state === "quarantined" ? QUARANTINE_KEYS
    : undefined;
  if (allowed === undefined) failIssue(FAIL, "/state");
  rejectClosedKeys(keys, allowed, FAIL, "");
  const envelopeSchemaVersion = readDataValue(objectValue, "envelopeSchemaVersion", FAIL, "/envelopeSchemaVersion");
  if (envelopeSchemaVersion !== 1) failIssue(FAIL, "/envelopeSchemaVersion");
  const base = {
    envelopeSchemaVersion: 1 as const,
    ref: parseExactRef(readDataValue(objectValue, "ref", FAIL, "/ref"), "app-data-record", FAIL, "/ref"),
    collectionRef: parseExactRef(
      readDataValue(objectValue, "collectionRef", FAIL, "/collectionRef"),
      "app-data-collection",
      FAIL,
      "/collectionRef",
    ),
    owner: parseOwner(readDataValue(objectValue, "owner", FAIL, "/owner"), FAIL, "/owner"),
    definitionFingerprint: readDigest(
      readDataValue(objectValue, "definitionFingerprint", FAIL, "/definitionFingerprint"),
      FAIL,
      "/definitionFingerprint",
    ),
    recordSchemaVersion: readSchemaVersion(
      readDataValue(objectValue, "recordSchemaVersion", FAIL, "/recordSchemaVersion"),
      FAIL,
      "/recordSchemaVersion",
    ),
    createdAtMs: readClock(readDataValue(objectValue, "createdAtMs", FAIL, "/createdAtMs"), FAIL, "/createdAtMs"),
    updatedAtMs: readClock(readDataValue(objectValue, "updatedAtMs", FAIL, "/updatedAtMs"), FAIL, "/updatedAtMs"),
    recordFingerprint: readDigest(
      readDataValue(objectValue, "recordFingerprint", FAIL, "/recordFingerprint"),
      FAIL,
      "/recordFingerprint",
    ),
  };
  let envelope: AppDataRecordEnvelopeV1;
  if (state === "live") {
    envelope = deepFreeze({
      ...base,
      state: "live" as const,
      metadata: detachCanonicalJson(readDataValue(objectValue, "metadata", FAIL, "/metadata"), FAIL, "/metadata"),
      secureBody: parseSecureBodyBinding(
        readDataValue(objectValue, "secureBody", FAIL, "/secureBody"),
        FAIL,
        "/secureBody",
      ),
    });
  } else if (state === "tombstone") {
    envelope = deepFreeze({
      ...base,
      state: "tombstone" as const,
      lastLiveRef: parseExactRef(
        readDataValue(objectValue, "lastLiveRef", FAIL, "/lastLiveRef"),
        "app-data-record",
        FAIL,
        "/lastLiveRef",
      ),
      lastLiveFingerprint: readDigest(
        readDataValue(objectValue, "lastLiveFingerprint", FAIL, "/lastLiveFingerprint"),
        FAIL,
        "/lastLiveFingerprint",
      ),
    });
  } else {
    envelope = deepFreeze({
      ...base,
      state: "quarantined" as const,
      sourceValueDigest: readDigest(
        readDataValue(objectValue, "sourceValueDigest", FAIL, "/sourceValueDigest"),
        FAIL,
        "/sourceValueDigest",
      ),
      issues: parseIssuesFromEnvelope(readDataValue(objectValue, "issues", FAIL, "/issues"), "/issues"),
      lastValidLive: parseLastValidLive(
        readDataValue(objectValue, "lastValidLive", FAIL, "/lastValidLive"),
        "/lastValidLive",
      ),
    });
  }
  if (computeRecordFingerprint(envelope) !== envelope.recordFingerprint) {
    failIssue(FAIL, "/recordFingerprint");
  }
  return envelope;
}

function parseCurrentPresence(
  input: unknown,
): AppDataPresence<{ readonly envelope: AppDataRecordEnvelopeV1 }> {
  const objectValue = inspectPlainObject(input, FAIL, "/current");
  const keys = ownStringKeys(objectValue, FAIL);
  if (!keys.includes("presence")) failIssue(FAIL, "/current/presence");
  const presence = readDataValue(objectValue, "presence", FAIL, "/current/presence");
  if (presence === "absent") {
    rejectClosedKeys(keys, ["presence"], FAIL, "/current");
    return Object.freeze({ presence: "absent" });
  }
  if (presence === "present") {
    rejectClosedKeys(keys, ["presence", "envelope"], FAIL, "/current");
    return Object.freeze({
      presence: "present" as const,
      envelope: parseRecordEnvelope(
        readDataValue(objectValue, "envelope", FAIL, "/current/envelope"),
      ),
    });
  }
  failIssue(FAIL, "/current/presence");
}

function parseCollectionStateInput(value: unknown): AppDataCollectionState {
  if (typeof value !== "string" || !ALL_COLLECTION_STATES.has(value as AppDataCollectionState)) {
    failIssue(FAIL, "/collectionState");
  }
  return value as AppDataCollectionState;
}

function nextRevision(current: AppDataRevision): AppDataRevision {
  if (current === 2_147_483_647) fail(FAIL, { currentRevision: current });
  return current + 1;
}

function nextRef(current: ExactRef<"app-data-record">): ExactRef<"app-data-record"> {
  return Object.freeze({
    kind: "app-data-record" as const,
    id: current.id,
    revision: nextRevision(current.revision),
  });
}

function applySecureAction(
  current: AppDataSecureBodyBindingV1,
  action: AppDataSecureActionV1,
): AppDataSecureBodyBindingV1 {
  if (action.kind === "preserve") return current;
  if (action.kind === "purge") return Object.freeze({ presence: "absent" });
  return Object.freeze({ presence: "present", ref: copyExactRef(action.secureBodyRef) });
}

function assertDataClass(
  definition: CanonicalAppDataCollectionDefinitionV1,
  command: AppDataRecordCommandV1,
): void {
  if (definition.dataClass !== "metadata") return;
  if (
    (command.kind === "create" || command.kind === "repair")
    && command.secureBody.presence === "present"
  ) {
    failIssue(FAIL, "/secureBody");
  }
  if (command.kind === "update" && command.secureAction.kind === "replace") {
    failIssue(FAIL, "/secureAction");
  }
}

function assertBindings(
  current: AppDataPresence<{ readonly envelope: AppDataRecordEnvelopeV1 }>,
  command: AppDataRecordCommandV1,
  definition: CanonicalAppDataCollectionDefinitionV1,
): void {
  if (command.definitionFingerprint !== definition.definitionFingerprint) {
    fail(FAIL, { collectionRef: command.collectionRef });
  }
  if (command.collectionRef.id !== definition.collectionId) {
    fail(FAIL, { collectionRef: command.collectionRef });
  }
  if (current.presence === "absent") return;
  const envelope = current.envelope;
  if (
    !ownersEqual(command.owner, envelope.owner)
    || !refsEqual(command.collectionRef, envelope.collectionRef)
    || command.definitionFingerprint !== envelope.definitionFingerprint
    || definition.definitionFingerprint !== envelope.definitionFingerprint
  ) {
    fail(FAIL, {
      collectionRef: envelope.collectionRef,
      recordRef: envelope.ref,
      currentState: envelope.state,
    });
  }
}

function assertCollectionGate(
  command: AppDataRecordCommandV1,
  definition: CanonicalAppDataCollectionDefinitionV1,
  collectionState: AppDataCollectionState,
): void {
  const allowed = command.kind === "quarantine" || command.kind === "repair"
    ? RECORD_REPAIR_STATES
    : RECORD_MUTATE_STATES;
  if (!allowed.has(collectionState) || command.recordSchemaVersion !== definition.recordSchemaVersion) {
    fail("APP_DATA_MIGRATION_REQUIRED", {
      collectionRef: command.collectionRef,
      currentSchemaVersion: definition.recordSchemaVersion,
      targetSchemaVersion: command.recordSchemaVersion,
      currentState: collectionState,
    });
  }
}

function finishLive(
  base: Omit<AppDataRecordEnvelopeBaseV1, "recordFingerprint">,
  metadata: CanonicalJson,
  secureBody: AppDataSecureBodyBindingV1,
): AppDataLiveRecordEnvelopeV1 {
  const draft: AppDataLiveRecordEnvelopeV1 = deepFreeze({
    ...base,
    recordFingerprint: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    state: "live",
    metadata,
    secureBody,
  });
  return deepFreeze({
    ...draft,
    recordFingerprint: computeRecordFingerprint(draft),
  });
}

function finishTombstone(
  base: Omit<AppDataRecordEnvelopeBaseV1, "recordFingerprint">,
  lastLiveRef: ExactRef<"app-data-record">,
  lastLiveFingerprint: AppDataDigest,
): AppDataTombstoneRecordEnvelopeV1 {
  const draft: AppDataTombstoneRecordEnvelopeV1 = deepFreeze({
    ...base,
    recordFingerprint: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    state: "tombstone",
    lastLiveRef,
    lastLiveFingerprint,
  });
  return deepFreeze({
    ...draft,
    recordFingerprint: computeRecordFingerprint(draft),
  });
}

function finishQuarantined(
  base: Omit<AppDataRecordEnvelopeBaseV1, "recordFingerprint">,
  sourceValueDigest: AppDataDigest,
  issues: readonly AppDataQuarantineIssueV1[],
  lastValidLive: AppDataQuarantinedRecordEnvelopeV1["lastValidLive"],
): AppDataQuarantinedRecordEnvelopeV1 {
  const draft: AppDataQuarantinedRecordEnvelopeV1 = deepFreeze({
    ...base,
    recordFingerprint: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    state: "quarantined",
    sourceValueDigest,
    issues,
    lastValidLive,
  });
  return deepFreeze({
    ...draft,
    recordFingerprint: computeRecordFingerprint(draft),
  });
}

function reduceRecord(
  current: AppDataPresence<{ readonly envelope: AppDataRecordEnvelopeV1 }>,
  command: AppDataRecordCommandV1,
  definition: CanonicalAppDataCollectionDefinitionV1,
  collectionState: AppDataCollectionState,
  clockMs: AppDataClockMs,
): AppDataRecordEnvelopeV1 {
  assertDataClass(definition, command);
  assertBindings(current, command, definition);
  assertCollectionGate(command, definition, collectionState);

  if (current.presence === "present" && current.envelope.state === "tombstone") {
    fail(FAIL, {
      collectionRef: current.envelope.collectionRef,
      recordRef: current.envelope.ref,
      currentState: "tombstone",
    });
  }
  if (command.kind === "repair" && (current.presence === "absent" || current.envelope.state !== "quarantined")) {
    const context = current.presence === "present"
      ? {
        collectionRef: command.collectionRef,
        recordRef: command.recordRef,
        currentState: current.envelope.state,
      }
      : {
        collectionRef: command.collectionRef,
        recordRef: command.recordRef,
      };
    fail(FAIL, context);
  }
  if (
    current.presence === "present"
    && current.envelope.state === "quarantined"
    && command.kind !== "repair"
  ) {
    fail("APP_DATA_RECORD_QUARANTINED", {
      collectionRef: current.envelope.collectionRef,
      recordRef: current.envelope.ref,
      currentState: "quarantined",
    });
  }
  if (command.kind === "create" && current.presence === "present") {
    fail(FAIL, {
      collectionRef: current.envelope.collectionRef,
      recordRef: current.envelope.ref,
      currentState: current.envelope.state,
    });
  }

  if (command.kind === "create") {
    const ref = Object.freeze({
      kind: "app-data-record" as const,
      id: command.recordId,
      revision: 1,
    });
    return finishLive(
      {
        envelopeSchemaVersion: 1,
        ref,
        collectionRef: copyExactRef(command.collectionRef),
        owner: copyOwner(command.owner),
        definitionFingerprint: command.definitionFingerprint,
        recordSchemaVersion: command.recordSchemaVersion,
        createdAtMs: clockMs,
        updatedAtMs: clockMs,
      },
      detachCanonicalJson(
        command.metadata,
        FAIL,
        "/metadata",
        metadataEncodingLimits(definition.limits.maxMetadataBytes),
      ),
      command.secureBody.presence === "absent"
        ? Object.freeze({ presence: "absent" })
        : Object.freeze({ presence: "present", ref: copyExactRef(command.secureBody.ref) }),
    );
  }

  if (current.presence !== "present" || current.envelope.state !== "live" && command.kind !== "repair") {
    fail(FAIL, { collectionRef: command.collectionRef });
  }

  if (command.kind === "repair") {
    if (current.presence !== "present" || current.envelope.state !== "quarantined") {
      fail(FAIL, { collectionRef: command.collectionRef, recordRef: command.recordRef });
    }
    const envelope = current.envelope;
    if (command.recordRef.id !== envelope.ref.id || command.expectedRevision !== envelope.ref.revision) {
      fail("APP_DATA_REVISION_CONFLICT", {
        recordRef: envelope.ref,
        currentRevision: envelope.ref.revision,
      });
    }
    if (clockMs < envelope.updatedAtMs) failIssue(FAIL, "/clockMs");
    return finishLive(
      {
        envelopeSchemaVersion: 1,
        ref: nextRef(envelope.ref),
        collectionRef: copyExactRef(envelope.collectionRef),
        owner: copyOwner(envelope.owner),
        definitionFingerprint: envelope.definitionFingerprint,
        recordSchemaVersion: command.recordSchemaVersion,
        createdAtMs: envelope.createdAtMs,
        updatedAtMs: clockMs,
      },
      detachCanonicalJson(
        command.metadata,
        FAIL,
        "/metadata",
        metadataEncodingLimits(definition.limits.maxMetadataBytes),
      ),
      command.secureBody.presence === "absent"
        ? Object.freeze({ presence: "absent" })
        : Object.freeze({ presence: "present", ref: copyExactRef(command.secureBody.ref) }),
    );
  }

  const envelope = current.envelope;
  if (envelope.state !== "live") fail(FAIL, { recordRef: envelope.ref, currentState: envelope.state });
  if (command.recordRef.id !== envelope.ref.id || command.expectedRevision !== envelope.ref.revision) {
    fail("APP_DATA_REVISION_CONFLICT", {
      recordRef: envelope.ref,
      currentRevision: envelope.ref.revision,
    });
  }
  if (clockMs < envelope.updatedAtMs) failIssue(FAIL, "/clockMs");

  const base = {
    envelopeSchemaVersion: 1 as const,
    ref: nextRef(envelope.ref),
    collectionRef: copyExactRef(envelope.collectionRef),
    owner: copyOwner(envelope.owner),
    definitionFingerprint: envelope.definitionFingerprint,
    recordSchemaVersion: command.recordSchemaVersion,
    createdAtMs: envelope.createdAtMs,
    updatedAtMs: clockMs,
  };

  if (command.kind === "update") {
    return finishLive(
      base,
      detachCanonicalJson(
        command.metadata,
        FAIL,
        "/metadata",
        metadataEncodingLimits(definition.limits.maxMetadataBytes),
      ),
      applySecureAction(envelope.secureBody, command.secureAction),
    );
  }
  if (command.kind === "delete") {
    return finishTombstone(base, copyExactRef(envelope.ref), envelope.recordFingerprint);
  }
  return finishQuarantined(
    base,
    command.sourceValueDigest,
    command.issues,
    Object.freeze({
      presence: "present" as const,
      ref: copyExactRef(envelope.ref),
      fingerprint: envelope.recordFingerprint,
    }),
  );
}

export function validateAppDataRecordEnvelopeV1(
  input: unknown,
): AppDataDomainResult<AppDataRecordEnvelopeV1> {
  return wrapDomain(FAIL, () => parseRecordEnvelope(input));
}

export function reduceAppDataRecordV1(
  input: unknown,
): AppDataDomainResult<Readonly<{
  next: AppDataRecordEnvelopeV1;
  commandFingerprint: AppDataDigest;
}>> {
  return wrapDomain(FAIL, () => {
    const objectValue = readClosedObject(input, REDUCE_KEYS, FAIL, "");
    const current = parseCurrentPresence(readDataValue(objectValue, "current", FAIL, "/current"));
    const command = parseRecordCommand(readDataValue(objectValue, "command", FAIL, "/command"));
    const definition = parseCanonicalDefinition(
      readDataValue(objectValue, "definition", FAIL, "/definition"),
      "/definition",
    );
    const collectionState = parseCollectionStateInput(
      readDataValue(objectValue, "collectionState", FAIL, "/collectionState"),
    );
    const clockMs = readClock(readDataValue(objectValue, "clockMs", FAIL, "/clockMs"), FAIL, "/clockMs");
    const next = reduceRecord(current, command, definition, collectionState, clockMs);
    return deepFreeze({
      next,
      commandFingerprint: projectionFingerprint(
        COMMAND_FINGERPRINT_PREFIX,
        commandProjection(command),
        FAIL,
      ),
    });
  });
}

export function projectMigratedLiveRecordV1(
  input: unknown,
): AppDataDomainResult<AppDataLiveRecordEnvelopeV1> {
  return wrapDomain(FAIL, () => {
    const objectValue = readClosedObject(input, MIGRATE_KEYS, FAIL, "");
    const envelope = parseRecordEnvelope(readDataValue(objectValue, "current", FAIL, "/current"));
    if (envelope.state !== "live") {
      fail(FAIL, {
        collectionRef: envelope.collectionRef,
        recordRef: envelope.ref,
        currentState: envelope.state,
      });
    }
    const definition = parseCanonicalDefinition(
      readDataValue(objectValue, "definition", FAIL, "/definition"),
      "/definition",
    );
    const clockMs = readClock(readDataValue(objectValue, "clockMs", FAIL, "/clockMs"), FAIL, "/clockMs");
    if (definition.dataClass !== "metadata") failIssue(FAIL, "/definition/dataClass");
    if (envelope.secureBody.presence !== "absent") failIssue(FAIL, "/current/secureBody");
    if (envelope.collectionRef.id !== definition.collectionId) {
      fail(FAIL, {
        collectionRef: envelope.collectionRef,
        recordRef: envelope.ref,
        currentState: envelope.state,
      });
    }
    if (envelope.recordSchemaVersion + 1 !== definition.recordSchemaVersion) {
      fail("APP_DATA_MIGRATION_REQUIRED", {
        collectionRef: envelope.collectionRef,
        currentSchemaVersion: envelope.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: envelope.state,
      });
    }
    const hasStep = definition.migrationChain.some((step) =>
      step.fromSchemaVersion === envelope.recordSchemaVersion
      && step.toSchemaVersion === definition.recordSchemaVersion
    );
    if (!hasStep) {
      fail("APP_DATA_COLLECTION_INCOMPATIBLE", {
        collectionRef: envelope.collectionRef,
        currentSchemaVersion: envelope.recordSchemaVersion,
        targetSchemaVersion: definition.recordSchemaVersion,
        currentState: envelope.state,
      });
    }
    if (clockMs < envelope.updatedAtMs) failIssue(FAIL, "/clockMs");
    const metadata = detachCanonicalJson(
      readDataValue(objectValue, "metadata", FAIL, "/metadata"),
      FAIL,
      "/metadata",
      metadataEncodingLimits(definition.limits.maxMetadataBytes),
    );
    return finishLive(
      {
        envelopeSchemaVersion: 1,
        ref: nextRef(envelope.ref),
        collectionRef: copyExactRef(envelope.collectionRef),
        owner: copyOwner(envelope.owner),
        definitionFingerprint: definition.definitionFingerprint,
        recordSchemaVersion: definition.recordSchemaVersion,
        createdAtMs: envelope.createdAtMs,
        updatedAtMs: clockMs,
      },
      metadata,
      Object.freeze({ presence: "absent" }),
    );
  });
}

export function inspectAppDataRecordVisibilityV1(
  input: unknown,
): AppDataDomainResult<Readonly<{
  visibility: "live" | "tombstone";
  envelope: AppDataRecordEnvelopeV1;
}>> {
  return wrapDomain(FAIL, () => {
    const envelope = parseRecordEnvelope(input);
    if (envelope.state === "quarantined") {
      fail("APP_DATA_RECORD_QUARANTINED", {
        collectionRef: envelope.collectionRef,
        recordRef: envelope.ref,
        currentState: "quarantined",
      });
    }
    return deepFreeze({
      visibility: envelope.state,
      envelope,
    });
  });
}
