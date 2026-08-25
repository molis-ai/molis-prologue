import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  ExactRef,
  OwnerScope,
  SecureContentDestroyReceipt,
  SecureContentHostPort,
} from "../../src/host/contract.js";
import type { SecretIngress } from "../../src/kernel/core/index.js";
import { createRuntimeHostError } from "../../src/host/errors.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createCredentialHostTauriAdapter } from "../../src/model/adapters/credential-host-tauri.js";
import type { ModelDomainError } from "../../src/model/core/domain/credential.js";

// ---------------------------------------------------------------------------
// Closed exact fixtures (inline only; no external fixture files)
// ---------------------------------------------------------------------------

const OWNER: OwnerScope = Object.freeze({
  appId: "com.prologue.credential.host",
  ownerSubjectId: "owner:credential-host-case",
});

const CREDENTIAL_REF: ExactRef<"credential"> = Object.freeze({
  kind: "credential",
  id: "credential:cred-host-01",
  revision: 1,
});

const SECURE_REF: ExactRef<"secure-content"> = Object.freeze({
  kind: "secure-content",
  id: "sc-cred-host-01",
  revision: 1,
});

const DESTROYED_REF: ExactRef<"secure-content"> = Object.freeze({
  kind: "secure-content",
  id: "sc-cred-host-01",
  revision: 2,
});

const IDEMPOTENCY_KEY = "idem:cred-host-write-01";
const DESTROY_KEY = "idem:cred-host-destroy-01";
const REQUEST_DIGEST =
  `sha256:${"ab".repeat(32)}` as `sha256:${string}`;
const HOST_WRITE_DIGEST =
  `sha256:${"cd".repeat(32)}` as `sha256:${string}`;
const USE_TOKEN_REF = "token:cred-use-01";
const EXPIRES_AT_MS = 1_700_000_060_000;
const SECRET_SENTINEL = "SECRET_SENTINEL_BYTES_NEVER_LEAK_xx";

const AAD_EXACT =
  `prologue-credential-aad-v1:{"kind":"credential","id":${JSON.stringify(CREDENTIAL_REF.id)},"revision":${String(CREDENTIAL_REF.revision)}}`;

const ADAPTER_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/model/adapters/credential-host-tauri.ts",
);
const TEST_PATH = fileURLToPath(import.meta.url);

const FORBIDDEN_IN_SOURCE = Object.freeze([
  "invoke(",
  "@tauri-apps",
  "plugin:prologue-host|",
  "secure_write_v1",
  "secure_authorize_use_v1",
  "secure_destroy_v1",
  "Keychain",
  "AES-256-GCM",
  "createTauriBridge",
  "localStorage",
  "IndexedDB",
  "readSecret",
  "exportSecret",
  "plaintext-input",
  "privateFingerprint",
]);

// ---------------------------------------------------------------------------
// Independent digest oracle (hand-built preimage; not imported from adapter)
// ---------------------------------------------------------------------------

function refJson(ref: ExactRef<string>): string {
  return (
    `{"kind":${JSON.stringify(ref.kind)},` +
    `"id":${JSON.stringify(ref.id)},` +
    `"revision":${String(ref.revision)}}`
  );
}

function expectedWriteDigest(
  credentialRef: ExactRef<"credential">,
  secureContentRef: ExactRef<"secure-content">,
  hostDigest: `sha256:${string}`,
): `sha256:${string}` {
  const json =
    `{"credentialRef":${refJson(credentialRef)},` +
    `"secureContentRef":${refJson(secureContentRef)},` +
    `"secureContentReceiptDigest":${JSON.stringify(hostDigest)}}`;
  return sha256Digest(
    new TextEncoder().encode(`prologue-credential-host-write-receipt-v1\0${json}`),
  );
}

function expectedAuthorizeDigest(
  credentialRef: ExactRef<"credential">,
  tokenRef: string,
  expiresAtMs: number,
  requestDigest: `sha256:${string}`,
): `sha256:${string}` {
  const json =
    `{"credentialRef":${refJson(credentialRef)},` +
    `"credentialUseTokenRef":${JSON.stringify(tokenRef)},` +
    `"expiresAtMs":${String(expiresAtMs)},` +
    `"requestDigest":${JSON.stringify(requestDigest)}}`;
  return sha256Digest(
    new TextEncoder().encode(`prologue-credential-host-authorize-receipt-v1\0${json}`),
  );
}

function expectedDestroyDigest(
  credentialRef: ExactRef<"credential">,
  secureContentRef: ExactRef<"secure-content">,
  destroyedRef: ExactRef<"secure-content">,
  cleanup: "pending" | "complete",
  idempotencyKey: string,
): `sha256:${string}` {
  const json =
    `{"credentialRef":${refJson(credentialRef)},` +
    `"secureContentRef":${refJson(secureContentRef)},` +
    `"destroyedSecureContentRef":${refJson(destroyedRef)},` +
    `"keyDestroyed":true,` +
    `"cleanup":${JSON.stringify(cleanup)},` +
    `"idempotencyKey":${JSON.stringify(idempotencyKey)}}`;
  return sha256Digest(
    new TextEncoder().encode(`prologue-credential-host-destroy-receipt-v1\0${json}`),
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSecret(marker = SECRET_SENTINEL): SecretIngress {
  const plaintext = new TextEncoder().encode(marker);
  return Object.freeze({ plaintext });
}

function assertClosedFrozen(
  value: unknown,
  keys: readonly string[],
  label: string,
): asserts value is Record<string, unknown> {
  expect(typeof value, label).toBe("object");
  expect(value, label).not.toBeNull();
  expect(Object.getPrototypeOf(value), label).toBe(Object.prototype);
  expect(Object.isFrozen(value), `${label}: frozen`).toBe(true);
  const own = Reflect.ownKeys(value as object);
  expect(own, `${label}: keys`).toEqual([...keys]);
  for (const key of keys) {
    const desc = Object.getOwnPropertyDescriptor(value as object, key);
    expect(desc, `${label}.${key}`).toBeDefined();
    expect(desc!.enumerable, `${label}.${key} enumerable`).toBe(true);
    expect("value" in desc!, `${label}.${key} data`).toBe(true);
  }
}

function assertDomainError(
  error: unknown,
  code: string,
  retry: string,
  recovery: string,
): asserts error is ModelDomainError {
  expect(error).toBeInstanceOf(Error);
  expect(Object.isFrozen(error)).toBe(true);
  const e = error as ModelDomainError;
  expect(e.name).toBe("ModelDomainError");
  expect(e.code).toBe(code);
  expect(e.retry).toBe(retry);
  expect(e.recovery).toBe(recovery);
  expect(Object.prototype.hasOwnProperty.call(e, "providerId")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(e, "modelRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(e, "operationRef")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(e, "causeRef")).toBe(false);
  const serialized = JSON.stringify(e);
  expect(serialized.includes(SECRET_SENTINEL)).toBe(false);
  expect(String(e).includes(SECRET_SENTINEL)).toBe(false);
}

async function expectDomainReject(
  action: () => Promise<unknown>,
  code: string,
  retry: string,
  recovery: string,
): Promise<void> {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  expect(caught, "must reject").toBeDefined();
  assertDomainError(caught, code, retry, recovery);
}

function forgeRuntimeHostError(input: Readonly<{
  code: string;
  retry: string;
  recovery: string;
  message?: string;
  safeRef?: string;
}>): Error {
  const error = new Error(input.message ?? input.code);
  const descriptors: PropertyDescriptorMap = {
    name: {
      configurable: false,
      enumerable: false,
      value: "RuntimeHostError",
      writable: false,
    },
    stack: {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    },
    code: {
      configurable: false,
      enumerable: true,
      value: input.code,
      writable: false,
    },
    retry: {
      configurable: false,
      enumerable: true,
      value: input.retry,
      writable: false,
    },
    recovery: {
      configurable: false,
      enumerable: true,
      value: input.recovery,
      writable: false,
    },
  };
  if (input.safeRef !== undefined) {
    descriptors.safeRef = {
      configurable: false,
      enumerable: true,
      value: input.safeRef,
      writable: false,
    };
  }
  Object.defineProperties(error, descriptors);
  return Object.freeze(error);
}

type ScriptedCounts = {
  write: number;
  authorizeUse: number;
  destroy: number;
  writeEffect: number;
  destroyEffect: number;
};

type ScriptedOptions = {
  write?: (
    input: Parameters<SecureContentHostPort["write"]>[0],
    counts: ScriptedCounts,
  ) => Promise<Readonly<{ ref: ExactRef<"secure-content">; digest: string }>>;
  authorizeUse?: (
    input: Parameters<SecureContentHostPort["authorizeUse"]>[0],
    counts: ScriptedCounts,
  ) => Promise<Readonly<{ useTokenRef: string; expiresAtMs: number }>>;
  destroy?: (
    input: Parameters<SecureContentHostPort["destroy"]>[0],
    counts: ScriptedCounts,
  ) => Promise<SecureContentDestroyReceipt>;
  lastWriteInput?: { current: unknown };
  lastAuthorizeInput?: { current: unknown };
  lastDestroyInput?: { current: unknown };
};

function createScriptedSecureContent(options: ScriptedOptions = {}): {
  port: SecureContentHostPort;
  counts: ScriptedCounts;
} {
  const counts: ScriptedCounts = {
    write: 0,
    authorizeUse: 0,
    destroy: 0,
    writeEffect: 0,
    destroyEffect: 0,
  };
  const ledger = new Map<string, Readonly<{ ref: ExactRef<"secure-content">; digest: string }>>();
  const destroyLedger = new Map<string, SecureContentDestroyReceipt>();

  const port: SecureContentHostPort = {
    async provisionKeyScope() {
      throw new Error("provisionKeyScope must not be called");
    },
    async write(input) {
      counts.write += 1;
      if (options.lastWriteInput) {
        options.lastWriteInput.current = input;
      }
      if (options.write) {
        return options.write(input, counts);
      }
      const existing = ledger.get(input.idempotencyKey);
      if (existing) {
        return existing;
      }
      counts.writeEffect += 1;
      const receipt = Object.freeze({
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: `sc-${input.idempotencyKey}`,
          revision: 1 as const,
        }),
        digest: HOST_WRITE_DIGEST,
      });
      ledger.set(input.idempotencyKey, receipt);
      return receipt;
    },
    async authorizeUse(input) {
      counts.authorizeUse += 1;
      if (options.lastAuthorizeInput) {
        options.lastAuthorizeInput.current = input;
      }
      if (options.authorizeUse) {
        return options.authorizeUse(input, counts);
      }
      return Object.freeze({
        useTokenRef: USE_TOKEN_REF,
        expiresAtMs: EXPIRES_AT_MS,
      });
    },
    async destroy(input) {
      counts.destroy += 1;
      if (options.lastDestroyInput) {
        options.lastDestroyInput.current = input;
      }
      if (options.destroy) {
        return options.destroy(input, counts);
      }
      const existing = destroyLedger.get(input.idempotencyKey);
      if (existing) {
        return existing;
      }
      counts.destroyEffect += 1;
      const receipt = Object.freeze({
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: input.ref.id,
          revision: input.ref.revision + 1,
        }),
        keyDestroyed: true as const,
        cleanup: "complete" as const,
        idempotencyKey: input.idempotencyKey,
      });
      destroyLedger.set(input.idempotencyKey, receipt);
      return receipt;
    },
    async beginStage() {
      throw new Error("beginStage must not be called");
    },
    async inspectStage() {
      throw new Error("inspectStage must not be called");
    },
    async publish() {
      throw new Error("publish must not be called");
    },
    async listUnpublished() {
      throw new Error("listUnpublished must not be called");
    },
  };
  return { port: Object.freeze(port), counts };
}

function adapterFrom(port: SecureContentHostPort) {
  return createCredentialHostTauriAdapter({ secureContent: port });
}

function containsSentinel(value: unknown): boolean {
  if (typeof value === "string") {
    return value.includes(SECRET_SENTINEL);
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null || value === undefined) {
    return false;
  }
  if (typeof value === "bigint" || typeof value === "symbol" || typeof value === "function") {
    return false;
  }
  try {
    return JSON.stringify(value, (_k, v) => {
      if (typeof v === "bigint") return String(v);
      if (v instanceof Uint8Array) return Array.from(v);
      return v;
    }).includes(SECRET_SENTINEL);
  } catch {
    return String(value).includes(SECRET_SENTINEL);
  }
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

describe("WO-ITEM-03-006 credential-host-tauri adapter", () => {
  it("CASE-01 factory captures/binds three methods once and freezes adapter", async () => {
    const accessorReads = { write: 0, authorizeUse: 0, destroy: 0 };
    const accessorSource = {
      async provisionKeyScope() {
        throw new Error("unused");
      },
    } as Record<string, unknown>;
    for (const name of ["write", "authorizeUse", "destroy"] as const) {
      Object.defineProperty(accessorSource, name, {
        configurable: true,
        enumerable: true,
        get() {
          accessorReads[name] += 1;
          return () => Promise.reject(new Error("accessor must not be captured"));
        },
      });
    }
    expect(() => createCredentialHostTauriAdapter({
      secureContent: accessorSource as unknown as SecureContentHostPort,
    })).toThrowError(expect.objectContaining({ code: "CREDENTIAL_INVALID" }));
    expect(accessorReads).toEqual({ write: 0, authorizeUse: 0, destroy: 0 });

    const boundCalls = { write: 0, authorizeUse: 0, destroy: 0 };
    const source: SecureContentHostPort = {
      async provisionKeyScope() {
        throw new Error("unused");
      },
      async write() {
        expect(this).toBe(source);
        boundCalls.write += 1;
        return Object.freeze({
          ref: Object.freeze({ ...SECURE_REF }),
          digest: HOST_WRITE_DIGEST,
        });
      },
      async authorizeUse() {
        expect(this).toBe(source);
        boundCalls.authorizeUse += 1;
        return Object.freeze({
          useTokenRef: USE_TOKEN_REF,
          expiresAtMs: EXPIRES_AT_MS,
        });
      },
      async destroy(input) {
        expect(this).toBe(source);
        boundCalls.destroy += 1;
        return Object.freeze({
          ref: Object.freeze({ ...DESTROYED_REF }),
          keyDestroyed: true as const,
          cleanup: "complete" as const,
          idempotencyKey: input.idempotencyKey,
        });
      },
      async beginStage() {
        throw new Error("unused");
      },
      async inspectStage() {
        throw new Error("unused");
      },
      async publish() {
        throw new Error("unused");
      },
      async listUnpublished() {
        throw new Error("unused");
      },
    };
    const adapter = adapterFrom(source);
    assertClosedFrozen(adapter, ["writeSecret", "authorizeUse", "destroySecret"], "adapter");
    expect(Object.isFrozen(adapter)).toBe(true);
    expect(typeof adapter.writeSecret).toBe("function");
    expect(typeof adapter.authorizeUse).toBe("function");
    expect(typeof adapter.destroySecret).toBe("function");
    expect(boundCalls).toEqual({ write: 0, authorizeUse: 0, destroy: 0 });

    source.write = async () => {
      throw new Error("replacement write must not run");
    };
    source.authorizeUse = async () => {
      throw new Error("replacement authorizeUse must not run");
    };
    source.destroy = async () => {
      throw new Error("replacement destroy must not run");
    };

    await adapter.writeSecret({
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secret: makeSecret(),
      idempotencyKey: IDEMPOTENCY_KEY,
    });
    await adapter.authorizeUse({
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secureContentRef: SECURE_REF,
      purpose: "provider_auth",
      requestDigest: REQUEST_DIGEST,
    });
    await adapter.destroySecret({
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secureContentRef: SECURE_REF,
      idempotencyKey: DESTROY_KEY,
    });
    expect(boundCalls).toEqual({ write: 1, authorizeUse: 1, destroy: 1 });
  });

  it("CASE-02 invalid factory/input rejects before SecureContent call", async () => {
    expect(() => createCredentialHostTauriAdapter({} as never)).toThrow();
    expect(() =>
      createCredentialHostTauriAdapter({
        secureContent: {} as SecureContentHostPort,
      }),
    ).toThrow();
    expect(() =>
      createCredentialHostTauriAdapter({
        secureContent: Object.create(null) as SecureContentHostPort,
      }),
    ).toThrow();

    const { port, counts } = createScriptedSecureContent();
    const adapter = adapterFrom(port);

    await expectDomainReject(
      () => adapter.writeSecret({
        owner: OWNER,
        credentialRef: CREDENTIAL_REF,
        secret: makeSecret(),
        idempotencyKey: IDEMPOTENCY_KEY,
        extra: true,
      } as never),
      "CREDENTIAL_INVALID",
      "never",
      "fix_input",
    );
    await expectDomainReject(
      () => adapter.writeSecret({
        owner: OWNER,
        credentialRef: CREDENTIAL_REF,
        secret: makeSecret(),
      } as never),
      "CREDENTIAL_INVALID",
      "never",
      "fix_input",
    );
    await expectDomainReject(
      () => adapter.writeSecret({
        owner: { appId: OWNER.appId, ownerSubjectId: OWNER.ownerSubjectId, extra: 1 } as never,
        credentialRef: CREDENTIAL_REF,
        secret: makeSecret(),
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
      "CREDENTIAL_INVALID",
      "never",
      "fix_input",
    );
    await expectDomainReject(
      () => adapter.writeSecret({
        owner: OWNER,
        credentialRef: Object.freeze({
          kind: "secure-content",
          id: "sc-x",
          revision: 1,
        }) as never,
        secret: makeSecret(),
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
      "CREDENTIAL_INVALID",
      "never",
      "fix_input",
    );
    await expectDomainReject(
      () => adapter.writeSecret({
        owner: OWNER,
        credentialRef: CREDENTIAL_REF,
        secret: makeSecret(),
        idempotencyKey: " bad key ",
      }),
      "CREDENTIAL_INVALID",
      "never",
      "fix_input",
    );
    await expectDomainReject(
      () => adapter.authorizeUse({
        owner: OWNER,
        credentialRef: CREDENTIAL_REF,
        secureContentRef: SECURE_REF,
        purpose: "resource_decrypt" as never,
        requestDigest: REQUEST_DIGEST,
      }),
      "CREDENTIAL_INVALID",
      "never",
      "fix_input",
    );
    expect(counts.write).toBe(0);
    expect(counts.authorizeUse).toBe(0);
    expect(counts.destroy).toBe(0);
    expect(counts.writeEffect).toBe(0);
  });

  it("CASE-03 write happy: exact AAD, identities, one call, digest", async () => {
    const lastWriteInput: { current: unknown } = { current: undefined };
    const { port, counts } = createScriptedSecureContent({
      lastWriteInput,
      write: async (input, c) => {
        c.writeEffect += 1;
        return Object.freeze({
          ref: Object.freeze({ ...SECURE_REF }),
          digest: HOST_WRITE_DIGEST,
        });
      },
    });
    const adapter = adapterFrom(port);
    const secret = makeSecret();
    const result = await adapter.writeSecret({
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secret,
      idempotencyKey: IDEMPOTENCY_KEY,
    });
    expect(counts.write).toBe(1);
    expect(counts.writeEffect).toBe(1);
    const cmd = lastWriteInput.current as {
      owner: OwnerScope;
      aad: string;
      secret: SecretIngress;
      idempotencyKey: string;
    };
    expect(cmd.aad).toBe(AAD_EXACT);
    expect(cmd.owner).toEqual(OWNER);
    expect(cmd.secret).toBe(secret);
    expect(cmd.secret.plaintext).toBe(secret.plaintext);
    expect(cmd.idempotencyKey).toBe(IDEMPOTENCY_KEY);
    assertClosedFrozen(result, ["secureContentRef", "receiptDigest"], "write result");
    expect(result.secureContentRef).toEqual(SECURE_REF);
    expect(result.secureContentRef).not.toBe(SECURE_REF);
    expect(result.receiptDigest).toBe(
      expectedWriteDigest(CREDENTIAL_REF, SECURE_REF, HOST_WRITE_DIGEST),
    );
  });

  it("CASE-04 post-call source method/input mutation does not drift captured path", async () => {
    const lastWriteInput: { current: unknown } = { current: undefined };
    let hostRef = Object.freeze({ ...SECURE_REF });
    const source = {
      async provisionKeyScope() {
        throw new Error("unused");
      },
      async write(input: Parameters<SecureContentHostPort["write"]>[0]) {
        lastWriteInput.current = input;
        return Object.freeze({ ref: hostRef, digest: HOST_WRITE_DIGEST });
      },
      async authorizeUse() {
        return Object.freeze({ useTokenRef: USE_TOKEN_REF, expiresAtMs: EXPIRES_AT_MS });
      },
      async destroy(input: Parameters<SecureContentHostPort["destroy"]>[0]) {
        return Object.freeze({
          ref: Object.freeze({
            kind: "secure-content" as const,
            id: input.ref.id,
            revision: input.ref.revision + 1,
          }),
          keyDestroyed: true as const,
          cleanup: "complete" as const,
          idempotencyKey: input.idempotencyKey,
        });
      },
      async beginStage() {
        throw new Error("unused");
      },
      async inspectStage() {
        throw new Error("unused");
      },
      async publish() {
        throw new Error("unused");
      },
      async listUnpublished() {
        throw new Error("unused");
      },
    };
    const adapter = createCredentialHostTauriAdapter({
      secureContent: source as SecureContentHostPort,
    });
    const secret = makeSecret();
    const ownerMut = { appId: OWNER.appId, ownerSubjectId: OWNER.ownerSubjectId };
    const credMut = {
      kind: "credential" as const,
      id: CREDENTIAL_REF.id,
      revision: CREDENTIAL_REF.revision,
    };
    const first = await adapter.writeSecret({
      owner: ownerMut,
      credentialRef: credMut,
      secret,
      idempotencyKey: IDEMPOTENCY_KEY,
    });
    source.write = async () => {
      throw new Error("replaced write must not run");
    };
    hostRef = Object.freeze({
      kind: "secure-content" as const,
      id: "sc-mutated",
      revision: 1,
    });
    ownerMut.appId = "com.mutated.owner";
    credMut.revision = 99;
    const second = await adapter.writeSecret({
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secret: makeSecret(),
      idempotencyKey: "idem:cred-host-write-02",
    });
    expect(first.secureContentRef.id).toBe(SECURE_REF.id);
    expect(second.receiptDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    const cmd = lastWriteInput.current as { aad: string };
    expect(cmd.aad).toBe(AAD_EXACT);
  });

  it("CASE-05 same key/same secret native replay: second invocation, effect stays 1", async () => {
    const ledger = new Map<string, Readonly<{ ref: ExactRef<"secure-content">; digest: string }>>();
    const { port, counts } = createScriptedSecureContent({
      write: async (input, c) => {
        const existing = ledger.get(input.idempotencyKey);
        if (existing) {
          return existing;
        }
        c.writeEffect += 1;
        const receipt = Object.freeze({
          ref: Object.freeze({ ...SECURE_REF }),
          digest: HOST_WRITE_DIGEST,
        });
        ledger.set(input.idempotencyKey, receipt);
        return receipt;
      },
    });
    const adapter = adapterFrom(port);
    const secret = makeSecret();
    const input = {
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secret,
      idempotencyKey: IDEMPOTENCY_KEY,
    };
    const a = await adapter.writeSecret(input);
    const b = await adapter.writeSecret(input);
    expect(counts.write).toBe(2);
    expect(counts.writeEffect).toBe(1);
    expect(a).toEqual(b);
    expect(a.receiptDigest).toBe(
      expectedWriteDigest(CREDENTIAL_REF, SECURE_REF, HOST_WRITE_DIGEST),
    );
  });

  it("CASE-06 same key/different secret → IDEMPOTENCY_CONFLICT; no second effect", async () => {
    const { port, counts } = createScriptedSecureContent({
      write: async (_input, c) => {
        if (c.write === 1) {
          c.writeEffect += 1;
          return Object.freeze({
            ref: Object.freeze({ ...SECURE_REF }),
            digest: HOST_WRITE_DIGEST,
          });
        }
        throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
      },
    });
    const adapter = adapterFrom(port);
    await adapter.writeSecret({
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secret: makeSecret("first-secret-material-aaaa"),
      idempotencyKey: IDEMPOTENCY_KEY,
    });
    await expectDomainReject(
      () => adapter.writeSecret({
        owner: OWNER,
        credentialRef: CREDENTIAL_REF,
        secret: makeSecret("second-secret-material-bbbb"),
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
      "IDEMPOTENCY_CONFLICT",
      "never",
      "fix_input",
    );
    expect(counts.write).toBe(2);
    expect(counts.writeEffect).toBe(1);
  });

  it("CASE-07 authorize happy: purpose provider_auth, opaque token/digest", async () => {
    const lastAuthorizeInput: { current: unknown } = { current: undefined };
    const { port, counts } = createScriptedSecureContent({ lastAuthorizeInput });
    const adapter = adapterFrom(port);
    const result = await adapter.authorizeUse({
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secureContentRef: SECURE_REF,
      purpose: "provider_auth",
      requestDigest: REQUEST_DIGEST,
    });
    expect(counts.authorizeUse).toBe(1);
    const cmd = lastAuthorizeInput.current as {
      purpose: string;
      ref: ExactRef<"secure-content">;
      requestDigest: string;
    };
    expect(cmd.purpose).toBe("provider_auth");
    expect(cmd.ref).toEqual(SECURE_REF);
    expect(cmd.requestDigest).toBe(REQUEST_DIGEST);
    assertClosedFrozen(
      result,
      ["credentialUseTokenRef", "expiresAtMs", "receiptDigest"],
      "authorize result",
    );
    expect(result.credentialUseTokenRef).toBe(USE_TOKEN_REF);
    expect(result.expiresAtMs).toBe(EXPIRES_AT_MS);
    expect(result.receiptDigest).toBe(
      expectedAuthorizeDigest(
        CREDENTIAL_REF,
        USE_TOKEN_REF,
        EXPIRES_AT_MS,
        REQUEST_DIGEST,
      ),
    );
  });

  it("CASE-08 KEY_NOT_FOUND / AAD_MISMATCH authorize → REAUTH_REQUIRED", async () => {
    const missing = createScriptedSecureContent({
      authorizeUse: async () => {
        throw createRuntimeHostError("KEY_NOT_FOUND", { safeRef: "sc-missing" });
      },
    });
    const mismatch = createScriptedSecureContent({
      authorizeUse: async () => {
        throw createRuntimeHostError("AAD_MISMATCH", { causeRef: "aad-cause" });
      },
    });
    await expectDomainReject(
      () => adapterFrom(missing.port).authorizeUse({
        owner: OWNER,
        credentialRef: CREDENTIAL_REF,
        secureContentRef: SECURE_REF,
        purpose: "provider_auth",
        requestDigest: REQUEST_DIGEST,
      }),
      "REAUTH_REQUIRED",
      "after_reauth",
      "reauthenticate",
    );
    await expectDomainReject(
      () => adapterFrom(mismatch.port).authorizeUse({
        owner: OWNER,
        credentialRef: CREDENTIAL_REF,
        secureContentRef: SECURE_REF,
        purpose: "provider_auth",
        requestDigest: REQUEST_DIGEST,
      }),
      "REAUTH_REQUIRED",
      "after_reauth",
      "reauthenticate",
    );
  });

  it("CASE-09 destroy happy complete: expectedRevision, N+1, digest", async () => {
    const lastDestroyInput: { current: unknown } = { current: undefined };
    const { port, counts } = createScriptedSecureContent({
      lastDestroyInput,
      destroy: async (input, c) => {
        c.destroyEffect += 1;
        return Object.freeze({
          ref: Object.freeze({ ...DESTROYED_REF }),
          keyDestroyed: true as const,
          cleanup: "complete" as const,
          idempotencyKey: input.idempotencyKey,
        });
      },
    });
    const adapter = adapterFrom(port);
    const result = await adapter.destroySecret({
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secureContentRef: SECURE_REF,
      idempotencyKey: DESTROY_KEY,
    });
    expect(counts.destroy).toBe(1);
    const cmd = lastDestroyInput.current as {
      expectedRevision: number;
      ref: ExactRef<"secure-content">;
    };
    expect(cmd.expectedRevision).toBe(SECURE_REF.revision);
    expect(cmd.ref).toEqual(SECURE_REF);
    assertClosedFrozen(
      result,
      ["keyDestroyed", "cleanup", "receiptDigest"],
      "destroy result",
    );
    expect(result.keyDestroyed).toBe(true);
    expect(result.cleanup).toBe("complete");
    expect(result.receiptDigest).toBe(
      expectedDestroyDigest(
        CREDENTIAL_REF,
        SECURE_REF,
        DESTROYED_REF,
        "complete",
        DESTROY_KEY,
      ),
    );
  });

  it("CASE-10 destroy pending / replay: pending not upgraded; effect stays 1", async () => {
    const { port, counts } = createScriptedSecureContent({
      destroy: async (input, c) => {
        if (c.destroyEffect === 0) {
          c.destroyEffect += 1;
        }
        return Object.freeze({
          ref: Object.freeze({ ...DESTROYED_REF }),
          keyDestroyed: true as const,
          cleanup: "pending" as const,
          idempotencyKey: input.idempotencyKey,
        });
      },
    });
    const adapter = adapterFrom(port);
    const input = {
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secureContentRef: SECURE_REF,
      idempotencyKey: DESTROY_KEY,
    };
    const a = await adapter.destroySecret(input);
    const b = await adapter.destroySecret(input);
    expect(counts.destroy).toBe(2);
    expect(counts.destroyEffect).toBe(1);
    expect(a.cleanup).toBe("pending");
    expect(b.cleanup).toBe("pending");
    expect(a.receiptDigest).toBe(
      expectedDestroyDigest(
        CREDENTIAL_REF,
        SECURE_REF,
        DESTROYED_REF,
        "pending",
        DESTROY_KEY,
      ),
    );
  });

  it("CASE-11 capability/command/clock/not-ready → CREDENTIAL_UNAVAILABLE", async () => {
    const codes = [
      "HOST_CAPABILITY_MISSING",
      "HOST_COMMAND_MISSING",
      "RUNTIME_NOT_READY",
      "SECURE_CONTENT_UNAVAILABLE",
      "CLOCK_UNSAFE",
    ] as const;
    for (const code of codes) {
      const { port, counts } = createScriptedSecureContent({
        write: async () => {
          throw createRuntimeHostError(code);
        },
      });
      await expectDomainReject(
        () => adapterFrom(port).writeSecret({
          owner: OWNER,
          credentialRef: CREDENTIAL_REF,
          secret: makeSecret(),
          idempotencyKey: `idem:${code}`,
        }),
        "CREDENTIAL_UNAVAILABLE",
        "same_operation",
        "reconcile",
      );
      expect(counts.writeEffect).toBe(0);
    }
  });

  it("CASE-12 transport/malformed/purge/foreign → RECONCILIATION_REQUIRED; no second cmd", async () => {
    const scenarios: readonly Readonly<{
      operation: "write" | "authorize";
      make: () => ReturnType<typeof createScriptedSecureContent>;
    }>[] = [
      { operation: "write", make: () => createScriptedSecureContent({
        write: async () => {
          throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
        },
      }) },
      { operation: "write", make: () => createScriptedSecureContent({
        write: async () => {
          throw createRuntimeHostError("PURGE_UNCERTAIN");
        },
      }) },
      { operation: "write", make: () => createScriptedSecureContent({
        write: async () => {
          throw createRuntimeHostError("HOST_RESPONSE_INVALID");
        },
      }) },
      { operation: "write", make: () => createScriptedSecureContent({
        write: async () => Object.freeze({
          ref: Object.freeze({ ...SECURE_REF }),
        }) as never,
      }) },
      { operation: "write", make: () => createScriptedSecureContent({
        write: async () => {
          throw new Error("foreign raw");
        },
      }) },
      { operation: "write", make: () => createScriptedSecureContent({
        write: async () => {
          throw { code: "KEY_NOT_FOUND" };
        },
      }) },
      { operation: "write", make: () => createScriptedSecureContent({
        write: async () => {
          throw forgeRuntimeHostError({
            code: "RUNTIME_OPTIONS_INVALID",
            retry: "same_input",
            recovery: "reopen_runtime",
          });
        },
      }) },
      { operation: "write", make: () => createScriptedSecureContent({
        write: async () => {
          throw forgeRuntimeHostError({
            code: "RUNTIME_OPTIONS_INVALID",
            retry: "never",
            recovery: "fix_input",
            message: "foreign-message",
          });
        },
      }) },
      { operation: "authorize", make: () => createScriptedSecureContent({
        authorizeUse: async () => {
          throw forgeRuntimeHostError({
            code: "KEY_NOT_FOUND",
            retry: "never",
            recovery: "retry_with_current_state",
            safeRef: "invalid safe ref with spaces",
          });
        },
      }) },
    ];
    for (const scenario of scenarios) {
      const { port, counts } = scenario.make();
      const adapter = adapterFrom(port);
      await expectDomainReject(
        scenario.operation === "write"
          ? () => adapter.writeSecret({
            owner: OWNER,
            credentialRef: CREDENTIAL_REF,
            secret: makeSecret(),
            idempotencyKey: IDEMPOTENCY_KEY,
          })
          : () => adapter.authorizeUse({
            owner: OWNER,
            credentialRef: CREDENTIAL_REF,
            secureContentRef: SECURE_REF,
            purpose: "provider_auth",
            requestDigest: REQUEST_DIGEST,
          }),
        "RECONCILIATION_REQUIRED",
        "never",
        "reconcile",
      );
      expect(counts.write + counts.authorizeUse + counts.destroy).toBe(1);
      expect(counts.write).toBe(scenario.operation === "write" ? 1 : 0);
      expect(counts.authorizeUse).toBe(scenario.operation === "authorize" ? 1 : 0);
      expect(counts.destroy).toBe(0);
      expect(counts.writeEffect).toBe(0);
      expect(counts.destroyEffect).toBe(0);
    }
  });

  it("CASE-13 SecureContent response binding drift → RECONCILIATION_REQUIRED; partial=0", async () => {
    type WriteFn = NonNullable<ScriptedOptions["write"]>;
    const drifts: WriteFn[] = [
      async () => Object.freeze({
        ref: Object.freeze({ ...SECURE_REF, revision: 2 }),
        digest: HOST_WRITE_DIGEST,
      }),
      async () => Object.freeze({
        ref: Object.freeze({ ...SECURE_REF }),
        digest: "sha256:not-lowercase-HEX",
      }) as never,
      async () => Object.freeze({
        ref: Object.freeze({ ...SECURE_REF }),
        digest: HOST_WRITE_DIGEST,
        extra: true,
      }) as never,
      async () => Object.freeze({ digest: HOST_WRITE_DIGEST }) as never,
    ];
    for (const write of drifts) {
      const { port } = createScriptedSecureContent({ write });
      await expectDomainReject(
        () => adapterFrom(port).writeSecret({
          owner: OWNER,
          credentialRef: CREDENTIAL_REF,
          secret: makeSecret(),
          idempotencyKey: IDEMPOTENCY_KEY,
        }),
        "RECONCILIATION_REQUIRED",
        "never",
        "reconcile",
      );
    }
    const destroyDrifts: NonNullable<ScriptedOptions["destroy"]>[] = [
      async (input) => Object.freeze({
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: input.ref.id,
          revision: input.ref.revision + 2,
        }),
        keyDestroyed: true as const,
        cleanup: "complete" as const,
        idempotencyKey: input.idempotencyKey,
      }),
      async (input) => Object.freeze({
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: input.ref.id,
          revision: input.ref.revision + 1,
        }),
        keyDestroyed: true as const,
        cleanup: "complete" as const,
        idempotencyKey: `${input.idempotencyKey}-drift`,
      }),
    ];
    for (const destroy of destroyDrifts) {
      const { port: destroyPort } = createScriptedSecureContent({ destroy });
      await expectDomainReject(
        () => adapterFrom(destroyPort).destroySecret({
          owner: OWNER,
          credentialRef: CREDENTIAL_REF,
          secureContentRef: SECURE_REF,
          idempotencyKey: DESTROY_KEY,
        }),
        "RECONCILIATION_REQUIRED",
        "never",
        "reconcile",
      );
    }
    const authorizeDrifts: NonNullable<ScriptedOptions["authorizeUse"]>[] = [
      async () => Object.freeze({
        useTokenRef: "bad token",
        expiresAtMs: EXPIRES_AT_MS,
      }),
      async () => Object.freeze({
        useTokenRef: USE_TOKEN_REF,
        expiresAtMs: -1,
      }),
      async () => Object.freeze({
        useTokenRef: USE_TOKEN_REF,
        expiresAtMs: Number.MAX_SAFE_INTEGER + 1,
      }),
    ];
    for (const authorizeUse of authorizeDrifts) {
      const { port: authPort } = createScriptedSecureContent({ authorizeUse });
      await expectDomainReject(
        () => adapterFrom(authPort).authorizeUse({
          owner: OWNER,
          credentialRef: CREDENTIAL_REF,
          secureContentRef: SECURE_REF,
          purpose: "provider_auth",
          requestDigest: REQUEST_DIGEST,
        }),
        "RECONCILIATION_REQUIRED",
        "never",
        "reconcile",
      );
    }
  });

  it("CASE-14 secret sentinel never in result/error/captured-state", async () => {
    const lastWriteInput: { current: unknown } = { current: undefined };
    const { port } = createScriptedSecureContent({
      lastWriteInput,
      write: async (input) => {
        // scripted host may hold secret identity; adapter must not copy/hash/log it
        expect(input.secret.plaintext).toBeDefined();
        return Object.freeze({
          ref: Object.freeze({ ...SECURE_REF }),
          digest: HOST_WRITE_DIGEST,
        });
      },
    });
    const adapter = adapterFrom(port);
    const secret = makeSecret();
    const ok = await adapter.writeSecret({
      owner: OWNER,
      credentialRef: CREDENTIAL_REF,
      secret,
      idempotencyKey: IDEMPOTENCY_KEY,
    });
    expect(containsSentinel(ok)).toBe(false);
    expect(containsSentinel(adapter)).toBe(false);

    const failPort = createScriptedSecureContent({
      write: async () => {
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE", {
          safeRef: "safe-only",
          causeRef: "cause-only",
        });
      },
    }).port;
    let caught: unknown;
    try {
      await adapterFrom(failPort).writeSecret({
        owner: OWNER,
        credentialRef: CREDENTIAL_REF,
        secret: makeSecret(),
        idempotencyKey: "idem:fail",
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
    expect(containsSentinel(caught)).toBe(false);
    assertDomainError(caught, "RECONCILIATION_REQUIRED", "never", "reconcile");

    const rawPort = createScriptedSecureContent({
      write: async () => {
        throw new Error(`foreign ${SECRET_SENTINEL}`);
      },
    }).port;
    let rawCaught: unknown;
    try {
      await adapterFrom(rawPort).writeSecret({
        owner: OWNER,
        credentialRef: CREDENTIAL_REF,
        secret: makeSecret(),
        idempotencyKey: "idem:raw",
      });
    } catch (error) {
      rawCaught = error;
    }
    expect(rawCaught).toBeDefined();
    expect(containsSentinel(rawCaught)).toBe(false);
  });

  it("CASE-15 static owner scan: no invoke/Rust/Keychain/vault/export", () => {
    const adapterSrc = readFileSync(ADAPTER_PATH, "utf8");
    const testSrc = readFileSync(TEST_PATH, "utf8");
    for (const token of FORBIDDEN_IN_SOURCE) {
      if (token === "secure_write_v1" || token === "secure_authorize_use_v1" || token === "secure_destroy_v1" || token === "plugin:prologue-host|") {
        // assertion list may mention command IDs only inside this forbidden array source
        expect(adapterSrc.includes(token), `adapter must not contain ${token}`).toBe(false);
        continue;
      }
      expect(adapterSrc.includes(token), `adapter forbidden ${token}`).toBe(false);
    }
    expect(adapterSrc.includes("invoke")).toBe(false);
    expect(adapterSrc.includes("new Map")).toBe(false);
    expect(adapterSrc.includes("localStorage")).toBe(false);
    expect(adapterSrc.includes("WebCrypto")).toBe(false);
    expect(adapterSrc.includes("export ")).toBe(true); // factory export only
    expect(adapterSrc.includes("createCredentialHostTauriAdapter")).toBe(true);
    expect(adapterSrc.includes("readFileSync")).toBe(false);
    // test may list forbidden tokens for scanning; production must not
    expect(testSrc.includes("CASE-15")).toBe(true);
  });
});
