import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindAgentRunRootReadSourceV1 } from "../../../src/agent/core/application/get-run-root.js";
import type { RuntimeIdentity } from "../../../src/kernel/identity.js";
import { createRuntimeHostError } from "../../../src/kernel/runtime-error.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  StablePage,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../../src/kernel/store.js";

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  value?: Readonly<{
    schemaVersion: 1;
    runRef: Readonly<{ kind: "agent-run"; id: string; revision: number }>;
    sessionRef: Readonly<{ kind: "session"; id: string; revision: number }>;
    operationRef: Readonly<{ kind: "operation"; id: string; revision: number }>;
    state: string;
  }>;
  code?: string;
  getCalls: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: unknown;
  row: unknown;
  expected: FixtureExpected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/run-root-read-source.v1.json", import.meta.url), "utf8"),
) as Fixture;

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const OWNER_DIGEST = "sha256:33b1daf946acf4cded33b3aa39bf36002d0118620efc6189256b94d357731684" as const;
const RUNTIME_IDENTITY = {
  app: { appId: OWNER.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 },
  ownerSubjectId: OWNER.ownerSubjectId,
  runtimeInstanceId: "runtime.example",
  namespaceDigest: OWNER_DIGEST,
} as const;

class ControlledStore implements AtomicStorePort {
  readonly counts = { get: 0, list: 0, commit: 0 };
  readonly getRequests: unknown[] = [];

  private nextRow = 0;

  constructor(
    private readonly rows: readonly unknown[],
    private readonly options: Readonly<{
      rejection?: unknown;
      codecFault?: boolean;
      visibleOwner?: Readonly<{ appId: string; ownerSubjectId: string }>;
    }> = {},
  ) {}

  async get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
    this.counts.get += 1;
    this.getRequests.push(input);
    if (this.options.rejection !== undefined) throw this.options.rejection;
    if (this.options.codecFault === true) {
      return input.codec.decode(new Uint8Array([0xff])) as unknown as StoredEnvelope<T>;
    }
    if (
      this.options.visibleOwner !== undefined &&
      (input.owner.appId !== this.options.visibleOwner.appId ||
        input.owner.ownerSubjectId !== this.options.visibleOwner.ownerSubjectId)
    ) {
      return null;
    }
    const row = this.rows[Math.min(this.nextRow, Math.max(0, this.rows.length - 1))] ?? null;
    this.nextRow += 1;
    return row as StoredEnvelope<T> | null;
  }

  async list<T extends CanonicalStoreData>(_input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> {
    this.counts.list += 1;
    return Object.freeze({ items: Object.freeze([]), snapshotDigest: `sha256:${"00".repeat(32)}` });
  }

  async commit<T extends CanonicalStoreData>(_input: StoreCommit<T>): Promise<StoreCommitReceipt> {
    this.counts.commit += 1;
    throw new Error("commit must not be called");
  }
}

function fixtureCase(id: string): FixtureCase {
  const found = FIXTURE.cases.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`missing fixture case: ${id}`);
  return found;
}

describe("WO-ITEM-08-012 owner-bound exact Run-root read source", () => {
  it("returns a fresh deep-frozen five-key view for an exact current row", async () => {
    const testCase = fixtureCase("exact-current");
    const row = structuredClone(testCase.row);
    const store = new ControlledStore([row]);
    const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });

    const result = await source.get(testCase.input as never);

    expect(result).toEqual({ status: testCase.expected.status, value: testCase.expected.value });
    expect(store.counts).toEqual({ get: testCase.expected.getCalls, list: 0, commit: 0 });
    expect(store.getRequests).toHaveLength(1);
    expect(store.getRequests[0]).toMatchObject({
      owner: OWNER,
      kind: "agent-run",
      id: "run.example",
      codec: { codecId: "agent-run-v1", codecVersion: 1 },
    });
    if (result.status !== "ok") throw new Error("expected exact row");
    const sourceRunRef = (row as { value: { run: { ref: unknown } } }).value.run.ref;
    expect(result.value.runRef).not.toBe(sourceRunRef);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "runRef",
      "sessionRef",
      "operationRef",
      "state",
    ]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.runRef)).toBe(true);
    expect(Object.isFrozen(result.value.sessionRef)).toBe(true);
    expect(Object.isFrozen(result.value.operationRef)).toBe(true);
  });

  it("rejects an extra caller owner before reading storage", async () => {
    const testCase = fixtureCase("input-extra-owner");
    const store = new ControlledStore([testCase.row]);
    const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });

    const result = await source.get(testCase.input as never);

    expect(result).toEqual({ status: testCase.expected.status, code: testCase.expected.code });
    expect(store.counts).toEqual({ get: testCase.expected.getCalls, list: 0, commit: 0 });
  });

  it("normalizes a returned foreign owner digest as storage corruption", async () => {
    const testCase = fixtureCase("corrupt-owner-digest");
    const store = new ControlledStore([testCase.row]);
    const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });

    const result = await source.get(testCase.input as never);

    expect(result).toEqual({ status: testCase.expected.status, code: testCase.expected.code });
    expect(store.counts).toEqual({ get: testCase.expected.getCalls, list: 0, commit: 0 });
  });

  it("accepts an exact Run when only currentBinding advanced the physical row revision", async () => {
    const testCase = fixtureCase("current-binding-physical-ahead");
    const store = new ControlledStore([structuredClone(testCase.row)]);
    const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });

    const result = await source.get(testCase.input as never);

    expect(result).toEqual({ status: testCase.expected.status, value: testCase.expected.value });
    expect(store.counts).toEqual({ get: 1, list: 0, commit: 0 });
    if (result.status !== "ok") throw new Error("expected currentBinding-compatible row");
    expect(Object.keys(result.value)).not.toContain("currentBinding");
    expect(JSON.stringify(result)).not.toContain("snapshot.example");
  });

  it("fails closed on malformed reflective inputs without reading storage", async () => {
    const valid = structuredClone(fixtureCase("exact-current").input) as {
      schemaVersion: number;
      runRef: { kind: string; id: string; revision: number };
    };
    const accessor = {};
    Object.defineProperties(accessor, {
      schemaVersion: { enumerable: true, get: () => 1 },
      runRef: { enumerable: true, value: valid.runRef },
    });
    const symbolInput = { ...valid, [Symbol("owner")]: OWNER };
    const inherited = Object.assign(Object.create({ owner: OWNER }), valid);
    const nullPrototype = Object.assign(Object.create(null), valid);
    const throwingProxy = new Proxy(valid, { ownKeys: () => { throw new Error("trap"); } });
    const revoked = Proxy.revocable(valid, {});
    revoked.revoke();
    const invalidInputs: readonly unknown[] = [
      null,
      {},
      { schemaVersion: 1 },
      { ...valid, owner: OWNER },
      { ...valid, extra: true },
      { ...valid, runRef: { ...valid.runRef, kind: "session" } },
      { ...valid, runRef: { ...valid.runRef, id: "invalid id" } },
      { ...valid, runRef: { ...valid.runRef, revision: -0 } },
      { ...valid, runRef: { ...valid.runRef, revision: 2_147_483_648 } },
      accessor,
      symbolInput,
      inherited,
      nullPrototype,
      throwingProxy,
      revoked.proxy,
    ];
    const store = new ControlledStore([fixtureCase("exact-current").row]);
    const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });

    for (const invalidInput of invalidInputs) {
      await expect(source.get(invalidInput as never)).resolves.toEqual({
        status: "error",
        code: "AGENT_INPUT_INVALID",
      });
    }

    expect(store.counts).toEqual({ get: 0, list: 0, commit: 0 });
  });

  it("accepts a transparent input Proxy because its target remains an exact closed value", async () => {
    const testCase = fixtureCase("exact-current");
    const store = new ControlledStore([structuredClone(testCase.row)]);
    const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });
    const transparent = new Proxy(structuredClone(testCase.input) as object, {});

    const result = await source.get(transparent as never);

    expect(result.status).toBe("ok");
    expect(store.counts).toEqual({ get: 1, list: 0, commit: 0 });
  });

  it("collapses absent, foreign namespace, and stale exact refs to RUN_NOT_FOUND", async () => {
    const testCase = fixtureCase("exact-current");
    const absent = new ControlledStore([null]);
    const foreign = new ControlledStore(
      [structuredClone(testCase.row)],
      { visibleOwner: { appId: "foreign.app", ownerSubjectId: "foreign.owner" } },
    );
    const staleRow = structuredClone(testCase.row) as {
      ref: { revision: number };
      value: { run: { ref: { revision: number }; revision: number } };
    };
    staleRow.ref.revision = 2;
    staleRow.value.run.ref.revision = 2;
    staleRow.value.run.revision = 2;
    const stale = new ControlledStore([staleRow]);

    for (const store of [absent, foreign, stale]) {
      const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });
      await expect(source.get(testCase.input as never)).resolves.toEqual({
        status: "error",
        code: "RUN_NOT_FOUND",
      });
      expect(store.counts).toEqual({ get: 1, list: 0, commit: 0 });
    }
  });

  it("rejects every physical/envelope/Run relation corruption without mutation", async () => {
    const testCase = fixtureCase("exact-current");
    type MutableRow = {
      ref: { kind: string; id: string; revision: number };
      ownerDigest: string;
      codecVersion: number;
      value: {
        schemaVersion: number;
        run: {
          schemaVersion: number;
          ref: { kind: string; id: string; revision: number };
          revision: number;
        };
      };
      valueDigest: string;
    };
    const corruptions: readonly Readonly<{
      name: string;
      mutate(row: MutableRow): void;
    }>[] = [
      { name: "physical kind", mutate: (row) => { row.ref.kind = "session"; } },
      { name: "physical id", mutate: (row) => { row.ref.id = "run.other"; } },
      { name: "physical revision", mutate: (row) => { row.ref.revision = 0; } },
      { name: "codec version", mutate: (row) => { row.codecVersion = 2; } },
      { name: "envelope schema", mutate: (row) => { row.value.schemaVersion = 2; } },
      { name: "envelope closed keys", mutate: (row) => { Object.assign(row.value, { extra: true }); } },
      { name: "Run closed keys", mutate: (row) => { Object.assign(row.value.run, { extra: true }); } },
      { name: "Run id relation", mutate: (row) => { row.value.run.ref.id = "run.other"; } },
      { name: "Run ref-revision relation", mutate: (row) => { row.value.run.revision = 2; } },
      {
        name: "physical lower bound",
        mutate: (row) => {
          row.value.run.ref.revision = 2;
          row.value.run.revision = 2;
        },
      },
    ];

    for (const corruption of corruptions) {
      const row = structuredClone(testCase.row) as MutableRow;
      corruption.mutate(row);
      const store = new ControlledStore([row]);
      const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });
      const result = await source.get(testCase.input as never);
      expect(result, corruption.name).toEqual({ status: "error", code: "STORAGE_CORRUPT" });
      expect(store.counts, corruption.name).toEqual({ get: 1, list: 0, commit: 0 });
    }

    const throwingRow = new Proxy(structuredClone(testCase.row) as object, {
      ownKeys: () => { throw new Error("row trap"); },
    });
    const throwingStore = new ControlledStore([throwingRow]);
    const throwingSource = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store: throwingStore });
    await expect(throwingSource.get(testCase.input as never)).resolves.toEqual({
      status: "error",
      code: "STORAGE_CORRUPT",
    });
  });

  it("normalizes accepted decode/corrupt faults separately from unavailable and unknown rejections", async () => {
    const testCase = fixtureCase("exact-current");
    const cases: readonly Readonly<{
      store: ControlledStore;
      code: "STORAGE_CORRUPT" | "STORAGE_UNAVAILABLE";
    }>[] = [
      { store: new ControlledStore([], { codecFault: true }), code: "STORAGE_CORRUPT" },
      {
        store: new ControlledStore([], { rejection: createRuntimeHostError("STORAGE_CORRUPT") }),
        code: "STORAGE_CORRUPT",
      },
      {
        store: new ControlledStore([], { rejection: createRuntimeHostError("STORAGE_UNAVAILABLE") }),
        code: "STORAGE_UNAVAILABLE",
      },
      { store: new ControlledStore([], { rejection: new Error("offline") }), code: "STORAGE_UNAVAILABLE" },
    ];

    for (const entry of cases) {
      const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store: entry.store });
      await expect(source.get(testCase.input as never)).resolves.toEqual({
        status: "error",
        code: entry.code,
      });
      expect(entry.store.counts).toEqual({ get: 1, list: 0, commit: 0 });
    }
  });

  it("observes complete pre/post images and never silently rebases an old exact ref", async () => {
    const testCase = fixtureCase("exact-current");
    const post = structuredClone(testCase.row) as {
      ref: { revision: number };
      value: { run: { ref: { revision: number }; revision: number; state: string } };
    };
    post.ref.revision = 2;
    post.value.run.ref.revision = 2;
    post.value.run.revision = 2;
    post.value.run.state = "running";
    const store = new ControlledStore([structuredClone(testCase.row), post]);
    const source = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });

    const before = await source.get(testCase.input as never);
    const after = await source.get(testCase.input as never);

    expect(before).toEqual({ status: testCase.expected.status, value: testCase.expected.value });
    expect(after).toEqual({ status: "error", code: "RUN_NOT_FOUND" });
    expect(store.counts).toEqual({ get: 2, list: 0, commit: 0 });
  });

  it("restarts from the same exact row without list, history, or repair", async () => {
    const testCase = fixtureCase("exact-current");
    const store = new ControlledStore([structuredClone(testCase.row)]);
    const first = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });
    const restarted = bindAgentRunRootReadSourceV1({ runtimeIdentity: RUNTIME_IDENTITY, store });

    const firstResult = await first.get(testCase.input as never);
    const restartedResult = await restarted.get(testCase.input as never);

    expect(restartedResult).toEqual(firstResult);
    if (firstResult.status !== "ok" || restartedResult.status !== "ok") {
      throw new Error("expected restart exact read");
    }
    expect(restartedResult.value).not.toBe(firstResult.value);
    expect(store.counts).toEqual({ get: 2, list: 0, commit: 0 });
  });

  it("keeps the owner and get method captured when caller identity and store mutate", async () => {
    const testCase = fixtureCase("exact-current");
    const identity = structuredClone(RUNTIME_IDENTITY) as {
      app: { appId: string; appVersion: string; dataCompatibilityVersion: number };
      ownerSubjectId: string;
      runtimeInstanceId: string;
      namespaceDigest: `sha256:${string}`;
    };
    const store = new ControlledStore([structuredClone(testCase.row)]);
    const source = bindAgentRunRootReadSourceV1({
      runtimeIdentity: identity as RuntimeIdentity,
      store,
    });
    identity.app.appId = "mutated.app";
    identity.ownerSubjectId = "mutated.owner";
    store.get = (async () => null) as AtomicStorePort["get"];

    const result = await source.get(testCase.input as never);

    expect(result).toEqual({ status: testCase.expected.status, value: testCase.expected.value });
    expect(store.getRequests[0]).toMatchObject({ owner: OWNER });
    expect(store.counts).toEqual({ get: 1, list: 0, commit: 0 });
  });
});
