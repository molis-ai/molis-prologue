import type { AuthorizedRootPort } from "../agent/core/ports/authorized-root-port.js";
import type { PrologueHost } from "../host/contract.js";
import {
  ATOMIC_BATCH_STORE,
  type AtomicBatchCapableStore,
  type AtomicBatchCommitInput,
  type AtomicBatchCommitResult,
  type AtomicBatchInspectInput,
  type AtomicBatchStorePort,
  type AtomicStorePort,
  type CanonicalStoreData,
} from "../kernel/store.js";
import type { PolicyReceiptPort } from "../policy/core/index.js";
import {
  getMutationRecoveryInspection,
  RECOVERY_INSPECTION,
} from "../host/recovery-inspection.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import {
  restoreAtomicBatchCommitInput,
  snapshotAtomicBatchCommitInput,
} from "../kernel/atomic-commit-fingerprint.js";

export type FaultHostPointId =
  | "atomic.commit.before-call"
  | "atomic.commit.after-commit-before-receipt"
  | "journal.append.before-call"
  | "journal.append.after-commit-before-receipt"
  | "schema.apply.before-call"
  | "schema.apply.after-commit-before-receipt"
  | "secure.destroy.before-call"
  | "secure.destroy.after-commit-before-receipt"
  | "secure.stage.before-call"
  | "secure.stage.after-commit-before-receipt"
  | "secure.publish.before-call"
  | "secure.publish.after-commit-before-receipt";

export interface FaultPlan {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: FaultHostPointId;
  readonly occurrence: number;
}

export interface FaultObservation {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: FaultHostPointId;
  readonly state: "armed" | "fired";
  readonly reached: number;
}

type FeatureHost = PrologueHost & {
  readonly authorizedRoot: AuthorizedRootPort;
  readonly policyReceipt: PolicyReceiptPort;
};

export interface CreateFaultHostOptions {
  readonly schemaVersion: 1;
  readonly delegate: PrologueHost;
  readonly plan: FaultPlan;
}

export interface FaultHost {
  readonly host: PrologueHost;
  inspect(): FaultObservation;
}

const FAULT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

function throwInvalid(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function throwTransport(): never {
  throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
}

function isFunction(value: unknown): value is (...args: never[]) => unknown {
  return typeof value === "function";
}

function isPlainObject(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function metaOwnKeys(input: object): readonly PropertyKey[] {
  const holder = Object.getOwnPropertyDescriptor(globalThis, "Reflect");
  if (
    holder === undefined
    || !("value" in holder)
    || holder.value === null
    || typeof holder.value !== "object"
  ) {
    throwInvalid();
  }
  const listedHolder = Object.getOwnPropertyDescriptor(holder.value, "ownKeys");
  if (
    listedHolder === undefined
    || !("value" in listedHolder)
    || typeof listedHolder.value !== "function"
  ) {
    throwInvalid();
  }
  const listed = listedHolder.value.call(holder.value, input) as unknown;
  if (!Array.isArray(listed)) throwInvalid();
  return listed as PropertyKey[];
}

function closedObject(input: unknown, size: number): object {
  if (!isPlainObject(input)) throwInvalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) throwInvalid();
  } catch {
    throwInvalid();
  }
  const listed = metaOwnKeys(input);
  if (listed.length !== size) throwInvalid();
  for (const key of listed) {
    if (typeof key !== "string") throwInvalid();
  }
  return input;
}

function dataValue(input: object, name: string): unknown {
  let descriptor: PropertyDescriptor | undefined;
  try {
    descriptor = Object.getOwnPropertyDescriptor(input, name);
  } catch {
    throwInvalid();
  }
  if (
    descriptor === undefined
    || !("value" in descriptor)
    || descriptor.enumerable !== true
  ) {
    throwInvalid();
  }
  return descriptor.value;
}

function readFaultId(value: unknown): string {
  if (typeof value !== "string") throwInvalid();
  const bytes = new TextEncoder().encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) throwInvalid();
  const match = FAULT_ID_PATTERN.exec(value);
  if (match === null || match[0] !== value) throwInvalid();
  return value;
}

function readPointId(value: unknown): FaultHostPointId {
  if (value === "atomic.commit.before-call") return value;
  if (value === "atomic.commit.after-commit-before-receipt") return value;
  if (value === "journal.append.before-call") return value;
  if (value === "journal.append.after-commit-before-receipt") return value;
  if (value === "schema.apply.before-call") return value;
  if (value === "schema.apply.after-commit-before-receipt") return value;
  if (value === "secure.destroy.before-call") return value;
  if (value === "secure.destroy.after-commit-before-receipt") return value;
  if (value === "secure.stage.before-call") return value;
  if (value === "secure.stage.after-commit-before-receipt") return value;
  if (value === "secure.publish.before-call") return value;
  if (value === "secure.publish.after-commit-before-receipt") return value;
  throwInvalid();
}

function readOccurrence(value: unknown): number {
  if (
    typeof value !== "number"
    || !Number.isInteger(value)
    || value < 1
    || value > 32
  ) {
    throwInvalid();
  }
  return value;
}

function readPlan(input: unknown): FaultPlan {
  const object = closedObject(input, 4);
  for (const key of metaOwnKeys(object)) {
    if (
      key !== "schemaVersion"
      && key !== "faultId"
      && key !== "pointId"
      && key !== "occurrence"
    ) {
      throwInvalid();
    }
  }
  if (dataValue(object, "schemaVersion") !== 1) throwInvalid();
  return Object.freeze({
    schemaVersion: 1,
    faultId: readFaultId(dataValue(object, "faultId")),
    pointId: readPointId(dataValue(object, "pointId")),
    occurrence: readOccurrence(dataValue(object, "occurrence")),
  });
}

function readDelegate(input: unknown): PrologueHost {
  if (!isPlainObject(input)) throwInvalid();
  let authorizedRoot: unknown;
  let policyReceipt: unknown;
  let clock: unknown;
  let atomicStore: unknown;
  let journalStore: unknown;
  let leaseStore: unknown;
  let secureContent: unknown;
  let schema: unknown;
  try {
    authorizedRoot = (input as FeatureHost).authorizedRoot;
    policyReceipt = (input as FeatureHost).policyReceipt;
    clock = (input as PrologueHost).clock;
    atomicStore = (input as PrologueHost).atomicStore;
    journalStore = (input as PrologueHost).journalStore;
    leaseStore = (input as PrologueHost).leaseStore;
    secureContent = (input as PrologueHost).secureContent;
    schema = (input as PrologueHost).schema;
  } catch {
    throwInvalid();
  }
  if (
    !isFunction((input as PrologueHost).handshake)
    || !isPlainObject(authorizedRoot)
    || !isFunction((authorizedRoot as FeatureHost["authorizedRoot"]).requestGrant)
    || !isFunction((authorizedRoot as FeatureHost["authorizedRoot"]).reauthorize)
    || !isFunction((authorizedRoot as FeatureHost["authorizedRoot"]).inspect)
    || !isFunction((authorizedRoot as FeatureHost["authorizedRoot"]).revoke)
    || !isPlainObject(policyReceipt)
    || !isFunction((policyReceipt as FeatureHost["policyReceipt"]).issue)
    || !isFunction((policyReceipt as FeatureHost["policyReceipt"]).inspect)
    || !isFunction((policyReceipt as FeatureHost["policyReceipt"]).revoke)
    || !isPlainObject(clock)
    || !isFunction((clock as PrologueHost["clock"]).now)
    || !isPlainObject(atomicStore)
    || !isFunction((atomicStore as PrologueHost["atomicStore"]).get)
    || !isFunction((atomicStore as PrologueHost["atomicStore"]).list)
    || !isFunction((atomicStore as PrologueHost["atomicStore"]).commit)
    || !isPlainObject(journalStore)
    || !isFunction((journalStore as PrologueHost["journalStore"]).append)
    || !isFunction((journalStore as PrologueHost["journalStore"]).inspectAppend)
    || !isFunction((journalStore as PrologueHost["journalStore"]).read)
    || !isPlainObject(leaseStore)
    || !isFunction((leaseStore as PrologueHost["leaseStore"]).acquire)
    || !isFunction((leaseStore as PrologueHost["leaseStore"]).renew)
    || !isFunction((leaseStore as PrologueHost["leaseStore"]).release)
    || !isPlainObject(secureContent)
    || !isFunction((secureContent as PrologueHost["secureContent"]).provisionKeyScope)
    || !isFunction((secureContent as PrologueHost["secureContent"]).write)
    || !isFunction((secureContent as PrologueHost["secureContent"]).authorizeUse)
    || !isFunction((secureContent as PrologueHost["secureContent"]).destroy)
    || !isFunction((secureContent as PrologueHost["secureContent"]).beginStage)
    || !isFunction((secureContent as PrologueHost["secureContent"]).inspectStage)
    || !isFunction((secureContent as PrologueHost["secureContent"]).publish)
    || !isFunction((secureContent as PrologueHost["secureContent"]).listUnpublished)
    || !isPlainObject(schema)
    || !isFunction((schema as PrologueHost["schema"]).inspect)
    || !isFunction((schema as PrologueHost["schema"]).apply)
  ) {
    throwInvalid();
  }
  return input as PrologueHost;
}

function readOptions(input: unknown): { delegate: PrologueHost; plan: FaultPlan } {
  const object = closedObject(input, 3);
  for (const key of metaOwnKeys(object)) {
    if (key !== "schemaVersion" && key !== "delegate" && key !== "plan") {
      throwInvalid();
    }
  }
  if (dataValue(object, "schemaVersion") !== 1) throwInvalid();
  const delegate = readDelegate(dataValue(object, "delegate"));
  const plan = readPlan(dataValue(object, "plan"));
  return { delegate, plan };
}

function readAtomicBatchStore(input: AtomicStorePort): AtomicBatchStorePort | undefined {
  let descriptor: PropertyDescriptor | undefined;
  try {
    descriptor = Object.getOwnPropertyDescriptor(input, ATOMIC_BATCH_STORE);
  } catch {
    throwInvalid();
  }
  if (descriptor === undefined) return undefined;
  if (
    !("value" in descriptor)
    || descriptor.enumerable !== false
    || descriptor.writable !== false
    || descriptor.configurable !== false
    || !isPlainObject(descriptor.value)
    || !Object.isFrozen(descriptor.value)
    || !isFunction((descriptor.value as AtomicBatchStorePort).commitBatch)
    || !isFunction((descriptor.value as AtomicBatchStorePort).inspectBatch)
  ) {
    throwInvalid();
  }
  return descriptor.value as AtomicBatchStorePort;
}

export function createFaultHost(options: CreateFaultHostOptions): FaultHost {
  const parsed = readOptions(options);
  const companion = getMutationRecoveryInspection(parsed.delegate);
  if (companion === undefined) throwInvalid();
  const delegate = parsed.delegate as FeatureHost;
  const delegateAtomicBatch = readAtomicBatchStore(delegate.atomicStore);
  const plan = parsed.plan;
  const pointId = plan.pointId;
  const occurrence = plan.occurrence;
  const faultId = plan.faultId;
  const machine: { state: "armed" | "fired"; reached: number } = {
    state: "armed",
    reached: 0,
  };

  function snapshot(): FaultObservation {
    return Object.freeze({
      schemaVersion: 1,
      faultId,
      pointId,
      state: machine.state,
      reached: machine.reached,
    });
  }

  function alreadyFired(): boolean {
    return machine.state === "fired";
  }

  function fireNow(): never {
    machine.state = "fired";
    throwTransport();
  }

  function gateBefore<T>(run: () => Promise<T>): Promise<T> {
    if (alreadyFired()) return run();
    machine.reached += 1;
    if (machine.reached === occurrence) fireNow();
    return run();
  }

  async function gateAfter<T>(run: () => Promise<T>): Promise<T> {
    if (alreadyFired()) return run();
    let receipt: T;
    try {
      receipt = await run();
    } catch (error) {
      throw error;
    }
    if (alreadyFired()) return receipt;
    machine.reached += 1;
    if (machine.reached === occurrence) fireNow();
    return receipt;
  }

  function wrapAtomicCommit<T>(run: () => Promise<T>): Promise<T> {
    if (pointId === "atomic.commit.before-call") return gateBefore(run);
    if (pointId === "atomic.commit.after-commit-before-receipt") return gateAfter(run);
    return run();
  }

  async function wrapAtomicBatchCommit(
    run: () => Promise<AtomicBatchCommitResult>,
  ): Promise<AtomicBatchCommitResult> {
    if (pointId === "atomic.commit.before-call") return gateBefore(run);
    const result = await run();
    if (
      pointId !== "atomic.commit.after-commit-before-receipt"
      || result.kind !== "committed"
      || alreadyFired()
    ) {
      return result;
    }
    machine.reached += 1;
    if (machine.reached === occurrence) fireNow();
    return result;
  }

  function wrapJournalAppend<T>(run: () => Promise<T>): Promise<T> {
    if (pointId === "journal.append.before-call") return gateBefore(run);
    if (pointId === "journal.append.after-commit-before-receipt") return gateAfter(run);
    return run();
  }

  function wrapSchemaApply<T>(run: () => Promise<T>): Promise<T> {
    if (pointId === "schema.apply.before-call") return gateBefore(run);
    if (pointId === "schema.apply.after-commit-before-receipt") return gateAfter(run);
    return run();
  }

  function wrapSecureDestroy<T>(run: () => Promise<T>): Promise<T> {
    if (pointId === "secure.destroy.before-call") return gateBefore(run);
    if (pointId === "secure.destroy.after-commit-before-receipt") return gateAfter(run);
    return run();
  }

  function wrapSecureStage<T>(run: () => Promise<T>): Promise<T> {
    if (pointId === "secure.stage.before-call") return gateBefore(run);
    if (pointId === "secure.stage.after-commit-before-receipt") return gateAfter(run);
    return run();
  }

  function wrapSecurePublish<T>(run: () => Promise<T>): Promise<T> {
    if (pointId === "secure.publish.before-call") return gateBefore(run);
    if (pointId === "secure.publish.after-commit-before-receipt") return gateAfter(run);
    return run();
  }

  const atomicStore = {
    get(input) {
      return delegate.atomicStore.get(input);
    },
    list(input) {
      return delegate.atomicStore.list(input);
    },
    commit(input) {
      return wrapAtomicCommit(() => delegate.atomicStore.commit(input));
    },
  } as AtomicStorePort & Partial<AtomicBatchCapableStore>;
  if (delegateAtomicBatch !== undefined) {
    const atomicBatchStore: AtomicBatchStorePort = Object.freeze({
      commitBatch<T extends CanonicalStoreData>(
        input: AtomicBatchCommitInput<T>,
      ): Promise<AtomicBatchCommitResult> {
        let snapshot;
        try {
          snapshot = snapshotAtomicBatchCommitInput(input);
        } catch {
          return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
        }
        return wrapAtomicBatchCommit(
          () => delegateAtomicBatch.commitBatch(restoreAtomicBatchCommitInput(snapshot)),
        );
      },
      inspectBatch(input: AtomicBatchInspectInput) {
        return delegateAtomicBatch.inspectBatch(input);
      },
    });
    Object.defineProperty(atomicStore, ATOMIC_BATCH_STORE, {
      configurable: false,
      enumerable: false,
      value: atomicBatchStore,
      writable: false,
    });
  }
  Object.freeze(atomicStore);

  const host: FeatureHost = {
    handshake(input) {
      return delegate.handshake(input);
    },
    authorizedRoot: {
      requestGrant(input) {
        return delegate.authorizedRoot.requestGrant(input);
      },
      reauthorize(input) {
        return delegate.authorizedRoot.reauthorize(input);
      },
      inspect(input) {
        return delegate.authorizedRoot.inspect(input);
      },
      revoke(input) {
        return delegate.authorizedRoot.revoke(input);
      },
    },
    policyReceipt: {
      issue(input) {
        return delegate.policyReceipt.issue(input);
      },
      inspect(input) {
        return delegate.policyReceipt.inspect(input);
      },
      revoke(input) {
        return delegate.policyReceipt.revoke(input);
      },
    },
    clock: {
      now() {
        return delegate.clock.now();
      },
    },
    atomicStore,
    journalStore: {
      append(input) {
        return wrapJournalAppend(() => delegate.journalStore.append(input));
      },
      inspectAppend(input) {
        return delegate.journalStore.inspectAppend(input);
      },
      read(input) {
        return delegate.journalStore.read(input);
      },
    },
    leaseStore: {
      acquire(input) {
        return delegate.leaseStore.acquire(input);
      },
      renew(input) {
        return delegate.leaseStore.renew(input);
      },
      release(input) {
        return delegate.leaseStore.release(input);
      },
    },
    secureContent: {
      provisionKeyScope(input) {
        return delegate.secureContent.provisionKeyScope(input);
      },
      write(input) {
        return delegate.secureContent.write(input);
      },
      authorizeUse(input) {
        return delegate.secureContent.authorizeUse(input);
      },
      destroy(input) {
        return wrapSecureDestroy(() => delegate.secureContent.destroy(input));
      },
      beginStage(input) {
        return wrapSecureStage(() => delegate.secureContent.beginStage(input));
      },
      inspectStage(input) {
        return delegate.secureContent.inspectStage(input);
      },
      publish(input) {
        return wrapSecurePublish(() => delegate.secureContent.publish(input));
      },
      listUnpublished(input) {
        return delegate.secureContent.listUnpublished(input);
      },
    },
    schema: {
      inspect(input) {
        return delegate.schema.inspect(input);
      },
      apply(input) {
        return wrapSchemaApply(() => delegate.schema.apply(input));
      },
    },
  };
  Object.freeze(host.authorizedRoot);
  Object.freeze(host.policyReceipt);
  Object.freeze(host.clock);
  Object.freeze(host.journalStore);
  Object.freeze(host.leaseStore);
  Object.freeze(host.secureContent);
  Object.freeze(host.schema);

  Object.defineProperty(host, RECOVERY_INSPECTION, {
    configurable: false,
    enumerable: false,
    value: companion,
    writable: false,
  });
  Object.freeze(host);

  return Object.freeze({
    host: host as PrologueHost,
    inspect() {
      return snapshot();
    },
  });
}
