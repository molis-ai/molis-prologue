import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as hostErrorSource from "../../src/host/errors.js";
import { createRuntimeHostError } from "../../src/host/errors.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  CanonicalStoreData,
  OwnerScope,
  StoreCommit,
  StoreCommitReceipt,
  StoredEnvelope,
} from "../../src/host/contract.js";

type AliasRecord = {
  readonly id: string;
  readonly nested: Readonly<{
    readonly value: string | null;
  }>;
};

interface NamedRecord {
  readonly label: string;
  readonly tags: readonly string[];
}

interface DomainRecord<T> {
  readonly entity: T;
  readonly audit: Readonly<{
    readonly note: string | null;
  }>;
}

type NestedGenericDomainRecord = DomainRecord<DomainRecord<Readonly<{ readonly scope: string }>>>;

const OWNER: OwnerScope = {
  appId: "com.prologue.atomic-contract-test",
  ownerSubjectId: "owner:atomic-contract-test",
};

const CONTRACT_SOURCE = readFileSync(
  new URL("../../src/host/contract.ts", import.meta.url),
  "utf8",
);

const ERRORS_SOURCE = readFileSync(
  new URL("../../src/host/errors.ts", import.meta.url),
  "utf8",
);

const KERNEL_ERRORS_SOURCE = readFileSync(
  new URL("../../src/kernel/runtime-error.ts", import.meta.url),
  "utf8",
);

const DENSE_NESTED_NULL_ARRAY = ["first", null, { nested: null }] as const;

const ALIAS_RECORD: AliasRecord = {
  id: "alias-record",
  nested: { value: null },
};

const NAMED_RECORD: NamedRecord = {
  label: "named-record",
  tags: ["one", "two"],
};

const NESTED_GENERIC_DOMAIN_RECORD: NestedGenericDomainRecord = {
  entity: {
    entity: { scope: "test" },
    audit: { note: null },
  },
  audit: { note: "outer" },
};

const BOOLEAN_CODEC: CanonicalStoreCodec<boolean> = {
  codecId: "test.boolean",
  codecVersion: 1,
  encode(value) {
    return Uint8Array.of(value ? 1 : 0);
  },
  decode(bytes) {
    return bytes[0] === 1;
  },
};

const DENSE_ARRAY_CODEC: CanonicalStoreCodec<typeof DENSE_NESTED_NULL_ARRAY> = {
  codecId: "test.dense-array",
  codecVersion: 1,
  encode() {
    return Uint8Array.of(1);
  },
  decode() {
    return DENSE_NESTED_NULL_ARRAY;
  },
};

const ALIAS_RECORD_CODEC: CanonicalStoreCodec<AliasRecord> = {
  codecId: "test.alias-record",
  codecVersion: 1,
  encode() {
    return Uint8Array.of(2);
  },
  decode() {
    return ALIAS_RECORD;
  },
};

const NAMED_RECORD_CODEC: CanonicalStoreCodec<NamedRecord> = {
  codecId: "test.named-record",
  codecVersion: 1,
  encode() {
    return Uint8Array.of(3);
  },
  decode() {
    return NAMED_RECORD;
  },
};

const NESTED_GENERIC_CODEC: CanonicalStoreCodec<NestedGenericDomainRecord> = {
  codecId: "test.nested-generic",
  codecVersion: 1,
  encode() {
    return Uint8Array.of(4);
  },
  decode() {
    return NESTED_GENERIC_DOMAIN_RECORD;
  },
};

const BASE_COMMIT = {
  owner: OWNER,
  kind: "test-record",
  id: "record-1",
  expectedRevision: 0,
  value: "live-value",
  codec: {
    codecId: "test.string",
    codecVersion: 1,
    encode(value: string) {
      return new TextEncoder().encode(value);
    },
    decode() {
      return "live-value";
    },
  } satisfies CanonicalStoreCodec<string>,
  idempotencyKey: "idempotency:test-record-1",
  inputFingerprint: "sha256:input",
};

const UNFENCED_COMMIT: StoreCommit<string> = BASE_COMMIT;

const FENCED_COMMIT: StoreCommit<string> = {
  ...BASE_COMMIT,
  leaseKey: "lease:test-record-1",
  leaseFence: 7n,
};

const LIVE_RECEIPT: StoreCommitReceipt = {
  ref: { kind: "test-record", id: "record-1", revision: 1 },
  previousRevision: 0,
  revision: 1,
  inputFingerprint: "sha256:input",
  valueDigest: "sha256:live-value",
};

const DELETE_RECEIPT: StoreCommitReceipt = {
  ref: { kind: "test-record", id: "record-1", revision: 2 },
  previousRevision: 1,
  revision: 2,
  inputFingerprint: "sha256:delete",
  valueDigest: null,
};

function consumeAtomicStoreTypes(store: AtomicStorePort): void {
  void store.get<boolean>({
    owner: OWNER,
    kind: "boolean",
    id: "record-boolean",
    codec: BOOLEAN_CODEC,
  });
  void store.list<NamedRecord>({
    owner: OWNER,
    kind: "named-record",
    queryFingerprint: "sha256:list",
    limit: 10,
    codec: NAMED_RECORD_CODEC,
  });
  void store.commit<NestedGenericDomainRecord>({
    owner: OWNER,
    kind: "nested-generic",
    id: "record-nested",
    expectedRevision: 0,
    value: NESTED_GENERIC_DOMAIN_RECORD,
    codec: NESTED_GENERIC_CODEC,
    idempotencyKey: "idempotency:nested-generic",
    inputFingerprint: "sha256:nested-generic",
  });
}

function expectPristineHostResponseInvalid(error: ReturnType<typeof createRuntimeHostError>): void {
  expect(error.name).toBe("RuntimeHostError");
  expect(error.message).toBe("HOST_RESPONSE_INVALID");
  expect(error.code).toBe("HOST_RESPONSE_INVALID");
  expect(error.retry).toBe("after_restart");
  expect(error.recovery).toBe("reopen_runtime");
  expect(Object.isFrozen(error)).toBe(true);
  expect(Object.keys(error).sort()).toEqual(["code", "recovery", "retry"]);
  expect(error.stack).toBeUndefined();
  expect("cause" in error).toBe(false);
  expect("safeRef" in error).toBe(false);
  expect("causeRef" in error).toBe(false);
  expect("currentRevision" in error).toBe(false);
}

describe("CTR-ITEM-02-002-A AtomicStore contract amendment", () => {
  it("[CASE-A01] accepts the approved scalar and object-shaped canonical store data", () => {
    const canonicalValues = [
      true,
      "scalar",
      42,
      DENSE_NESTED_NULL_ARRAY,
      ALIAS_RECORD,
      NAMED_RECORD,
      NESTED_GENERIC_DOMAIN_RECORD,
    ] satisfies readonly CanonicalStoreData[];
    const namedEnvelope: StoredEnvelope<NamedRecord> = {
      ref: { kind: "named-record", id: "record-1", revision: 1 },
      ownerDigest: "sha256:owner",
      codecVersion: NAMED_RECORD_CODEC.codecVersion,
      value: NAMED_RECORD,
      valueDigest: "opaque-existing-digest-type",
    };

    expect(canonicalValues).toHaveLength(7);
    expect(DENSE_ARRAY_CODEC.decode(Uint8Array.of())).toBe(DENSE_NESTED_NULL_ARRAY);
    expect(ALIAS_RECORD_CODEC.decode(Uint8Array.of())).toBe(ALIAS_RECORD);
    expect(namedEnvelope.value).toBe(NAMED_RECORD);
    void consumeAtomicStoreTypes;
  });

  it("[CASE-A02] rejects excluded top-level values through the real Atomic type surface", () => {
    if (false) {
      // @ts-expect-error null is not CanonicalStoreData.
      const nullValue: CanonicalStoreData = null;
      // @ts-expect-error undefined is not CanonicalStoreData.
      const undefinedValue: CanonicalStoreData = undefined;
      // @ts-expect-error bigint is not CanonicalStoreData.
      const bigintValue: CanonicalStoreData = 1n;
      // @ts-expect-error symbol is not CanonicalStoreData.
      const symbolValue: CanonicalStoreData = Symbol("canonical-store-data");
      // @ts-expect-error codec generic excludes top-level null.
      const nullCodec: CanonicalStoreCodec<null> = BOOLEAN_CODEC;
      // @ts-expect-error codec generic excludes top-level undefined.
      const undefinedCodec: CanonicalStoreCodec<undefined> = BOOLEAN_CODEC;
      // @ts-expect-error codec generic excludes top-level bigint.
      const bigintCodec: CanonicalStoreCodec<bigint> = BOOLEAN_CODEC;
      // @ts-expect-error codec generic excludes top-level symbol.
      const symbolCodec: CanonicalStoreCodec<symbol> = BOOLEAN_CODEC;
      void [
        nullValue,
        undefinedValue,
        bigintValue,
        symbolValue,
        nullCodec,
        undefinedCodec,
        bigintCodec,
        symbolCodec,
      ];
    }

    expect(true).toBe(true);
  });

  it("[CASE-A03] accepts unfenced and fully fenced commits", () => {
    expect(UNFENCED_COMMIT.leaseFence).toBeUndefined();
    expect(FENCED_COMMIT.leaseKey).toBe("lease:test-record-1");
    expect(FENCED_COMMIT.leaseFence).toBe(7n);
  });

  it("[CASE-A04] rejects incomplete and explicitly undefined lease pairs", () => {
    if (false) {
      // @ts-expect-error leaseKey requires leaseFence.
      const onlyLeaseKey: StoreCommit<string> = {
        ...BASE_COMMIT,
        leaseKey: "lease:test-record-1",
      };
      // @ts-expect-error leaseFence requires leaseKey.
      const onlyLeaseFence: StoreCommit<string> = {
        ...BASE_COMMIT,
        leaseFence: 7n,
      };
      // @ts-expect-error exact optional fields forbid an explicit undefined leaseKey.
      const undefinedLeaseKey: StoreCommit<string> = {
        ...BASE_COMMIT,
        leaseKey: undefined,
      };
      // @ts-expect-error exact optional fields forbid an explicit undefined leaseFence.
      const undefinedLeaseFence: StoreCommit<string> = {
        ...BASE_COMMIT,
        leaseFence: undefined,
      };
      // @ts-expect-error the fenced pair remains readonly after assignment to StoreCommit.
      FENCED_COMMIT.leaseFence = 8n;
      void [onlyLeaseKey, onlyLeaseFence, undefinedLeaseKey, undefinedLeaseFence];
    }

    expect(FENCED_COMMIT.leaseFence).toBe(7n);
  });

  it("[CASE-A05] distinguishes a live digest from a delete digest at the receipt boundary", () => {
    if (false) {
      const ordinaryDigest: StoreCommitReceipt = {
        ...LIVE_RECEIPT,
        // @ts-expect-error arbitrary strings do not satisfy the canonical digest template.
        valueDigest: "ordinary-digest",
      };
      const undefinedDigest: StoreCommitReceipt = {
        ...LIVE_RECEIPT,
        // @ts-expect-error valueDigest is required and cannot be undefined.
        valueDigest: undefined,
      };
      void [ordinaryDigest, undefinedDigest];
    }

    expect(LIVE_RECEIPT.valueDigest).toBe("sha256:live-value");
    expect(DELETE_RECEIPT.valueDigest).toBeNull();
  });

  it("[CASE-A06] publishes an immutable numeric current revision for revision conflicts", () => {
    const zero = createRuntimeHostError("REVISION_CONFLICT", { currentRevision: 0 });
    const maximum = createRuntimeHostError("REVISION_CONFLICT", { currentRevision: 2_147_483_647 });
    const descriptor = Object.getOwnPropertyDescriptor(zero, "currentRevision");

    expect(zero.code).toBe("REVISION_CONFLICT");
    expect(zero.retry).toBe("never");
    expect(zero.recovery).toBe("retry_with_current_state");
    expect(zero.currentRevision).toBe(0);
    expect(maximum.currentRevision).toBe(2_147_483_647);
    expect(Object.hasOwn(zero, "currentRevision")).toBe(true);
    expect(Object.keys(zero).sort()).toEqual(["code", "currentRevision", "recovery", "retry"]);
    expect(descriptor).toMatchObject({
      configurable: false,
      enumerable: true,
      value: 0,
      writable: false,
    });
    expect(Object.isFrozen(zero)).toBe(true);
    expect(zero.message).toBe("REVISION_CONFLICT");
    expect(zero.stack).toBeUndefined();
    expect("cause" in zero).toBe(false);
  });

  it("[CASE-A07] copies valid conflict context without exposing a raw cause", () => {
    const sourceContext = {
      safeRef: "ref:atomic/1",
      causeRef: "cause:atomic/1",
      currentRevision: 12,
    };
    const error = createRuntimeHostError("REVISION_CONFLICT", sourceContext);
    sourceContext.safeRef = "ref:mutated";
    sourceContext.causeRef = "cause:mutated";
    sourceContext.currentRevision = 13;

    expect(Object.keys(error).sort()).toEqual([
      "causeRef",
      "code",
      "currentRevision",
      "recovery",
      "retry",
      "safeRef",
    ]);
    expect(error.safeRef).toBe("ref:atomic/1");
    expect(error.causeRef).toBe("cause:atomic/1");
    expect(error.currentRevision).toBe(12);
    expect("cause" in error).toBe(false);
  });

  it("[CASE-A08] fails closed for invalid revision values and code-field relations", () => {
    expectPristineHostResponseInvalid(createRuntimeHostError("REVISION_CONFLICT"));
    expectPristineHostResponseInvalid(createRuntimeHostError("REVISION_CONFLICT", {}));
    expectPristineHostResponseInvalid(
      createRuntimeHostError("HOST_MANIFEST_INVALID", { currentRevision: 0 }),
    );

    for (const currentRevision of [
      -0,
      -1,
      0.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      2_147_483_648,
      "0",
      0n,
      undefined,
    ]) {
      expectPristineHostResponseInvalid(
        createRuntimeHostError("REVISION_CONFLICT", { currentRevision } as never),
      );
    }
  });

  it("[CASE-A09] fails closed for non-plain, unsafe, or trap-throwing context shapes", () => {
    let accessorReads = 0;
    const accessorContext = {};
    Object.defineProperty(accessorContext, "currentRevision", {
      enumerable: true,
      get() {
        accessorReads += 1;
        throw new Error("raw-accessor-secret");
      },
    });

    const symbolContext = { currentRevision: 0 };
    Object.defineProperty(symbolContext, Symbol("raw-symbol-secret"), {
      enumerable: true,
      value: "raw-symbol-secret",
    });

    const inheritedContext = Object.create({ currentRevision: 0 });
    class ClassContext {
      readonly currentRevision = 0;
    }
    let proxyTrapCalls = 0;
    const throwingProxy = new Proxy(
      { currentRevision: 0 },
      {
        getPrototypeOf() {
          proxyTrapCalls += 1;
          throw new Error("raw-proxy-secret");
        },
      },
    );
    const invalidContexts: unknown[] = [
      { currentRevision: 0, unexpected: "raw-extra-secret" },
      symbolContext,
      inheritedContext,
      accessorContext,
      new ClassContext(),
      [0],
      null,
      throwingProxy,
    ];

    for (const context of invalidContexts) {
      const error = createRuntimeHostError("REVISION_CONFLICT", context as never);
      expectPristineHostResponseInvalid(error);
      expect(JSON.stringify(error)).not.toContain("raw-");
    }
    expect(accessorReads).toBe(0);
    expect(proxyTrapCalls).toBe(1);
  });

  it("[CASE-A10] validates the error code before inspecting an untrusted context", () => {
    let contextTrapCalls = 0;
    const throwingContext = new Proxy(
      {},
      {
        getPrototypeOf() {
          contextTrapCalls += 1;
          throw new Error("raw-code-precedence-secret");
        },
        ownKeys() {
          contextTrapCalls += 1;
          throw new Error("raw-code-precedence-secret");
        },
        getOwnPropertyDescriptor() {
          contextTrapCalls += 1;
          throw new Error("raw-code-precedence-secret");
        },
      },
    );

    const error = createRuntimeHostError("UNKNOWN_CODE" as never, throwingContext as never);

    expectPristineHostResponseInvalid(error);
    expect(contextTrapCalls).toBe(0);
  });

  it("[CASE-A11] preserves existing safe-ref behavior for non-conflict errors", () => {
    const error = createRuntimeHostError("HOST_MANIFEST_INVALID", {
      safeRef: "ref:manifest/1",
      causeRef: "cause:manifest/1",
    });

    expect(error.code).toBe("HOST_MANIFEST_INVALID");
    expect(error.retry).toBe("never");
    expect(error.recovery).toBe("upgrade_host");
    expect(error.safeRef).toBe("ref:manifest/1");
    expect(error.causeRef).toBe("cause:manifest/1");
    expect(Object.isFrozen(error)).toBe(true);
    expect(Object.keys(error).sort()).toEqual(["causeRef", "code", "recovery", "retry", "safeRef"]);
    expect("currentRevision" in error).toBe(false);
    expect("cause" in error).toBe(false);
  });

  it("[CASE-A12] keeps the source contract type-only and the runtime error owner singular", () => {
    const kernelRuntimeErrorExports = Array.from(
      KERNEL_ERRORS_SOURCE.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function|class|enum)\s+([A-Za-z_$][\w$]*)/gm),
      (match) => match[1]!,
    );
    const hostRuntimeErrorExports = Array.from(
      ERRORS_SOURCE.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function|class|enum)\s+([A-Za-z_$][\w$]*)/gm),
      (match) => match[1]!,
    );
    const contractRuntimeDeclarations = Array.from(
      CONTRACT_SOURCE.matchAll(/^\s*(?:export\s+)?(?:const|let|var|function|class|enum)\s+[A-Za-z_$][\w$]*/gm),
    );

    expect(kernelRuntimeErrorExports).toEqual(["createRuntimeHostError"]);
    expect(hostRuntimeErrorExports).toEqual([]);
    expect(ERRORS_SOURCE).toMatch(
      /^export \{ createRuntimeHostError \} from "\.\.\/kernel\/runtime-error\.js";$/m,
    );
    expect(Object.keys(hostErrorSource)).toEqual(["createRuntimeHostError"]);
    expect(contractRuntimeDeclarations).toEqual([]);
    expect(CONTRACT_SOURCE).toMatch(/export type \{[\s\S]*AtomicStorePort[\s\S]*\} from "\.\.\/kernel\/store\.js";/);
    expect(CONTRACT_SOURCE).not.toMatch(
      /\b(?:AtomicStore(?:Kernel|State|Implementation)|retention|eviction|capacity|new\s+(?:Map|Set))\b/i,
    );
    expect([KERNEL_ERRORS_SOURCE, ERRORS_SOURCE].join("\n")).not.toMatch(
      /\b(?:sha(?:-?256)?|createHash|AtomicStore|CanonicalStore|Store(?:Commit|Get|List|Receipt|Envelope))\b/i,
    );
    expect(BOOLEAN_CODEC.decode(Uint8Array.of(1))).toBe(true);
    expect(DELETE_RECEIPT.valueDigest).toBeNull();
  });
});
