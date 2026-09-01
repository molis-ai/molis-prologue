import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import * as authorizedRootInput from "../../../src/agent/core/ports/authorized-root-input.js";
import {
  parseInspectRootInputV1,
  parseReauthorizeRootInputV1,
  parseRequestRootGrantInputV1,
  parseRevokeRootInputV1,
} from "../../../src/agent/core/ports/authorized-root-input.js";
import type {
  AuthorizedRootError,
  AuthorizedRootOperation,
  InspectRootInputV1,
  ReauthorizeRootInputV1,
  RequestRootGrantInputV1,
  RevokeRootInputV1,
  RootCapability,
} from "../../../src/agent/core/ports/authorized-root-port.js";
import { createTauriAuthorizedRootPort } from "../../../src/host/tauri/authorized-root.js";

const REF = Object.freeze({ kind: "authorized-root" as const, id: "root:item13", revision: 1 });
const AUTHORITY = Object.freeze({
  owner: Object.freeze({ appId: "com.prologue.item13", ownerSubjectId: "owner:item13" }),
  runtimeInstanceId: "runtime:item13",
});
const PARSER_SOURCE = readFileSync(new URL("../../../src/agent/core/ports/authorized-root-input.ts", import.meta.url), "utf8");
const TAURI_SOURCE = readFileSync(new URL("../../../src/host/tauri/authorized-root.ts", import.meta.url), "utf8");

type ParserCase = Readonly<{
  name: string;
  parse: (input: unknown) => unknown;
  factory: () => object;
}>;

function requestRead(): RequestRootGrantInputV1 {
  return { schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "request-1" };
}

function requestWorkspace(capabilities: readonly RootCapability[], key = "workspace"): RequestRootGrantInputV1 {
  return { schemaVersion: 1, purpose: "agent-workspace", capabilities: [...capabilities], idempotencyKey: key };
}

function reauthorizeInput(): ReauthorizeRootInputV1 {
  return { ...requestRead(), rootRef: { ...REF }, expectedRevision: 1 };
}

function inspectInput(): InspectRootInputV1 {
  return { schemaVersion: 1, rootRef: { ...REF } };
}

function revokeInput(): RevokeRootInputV1 {
  return { schemaVersion: 1, rootRef: { ...REF }, expectedRevision: 1, idempotencyKey: "revoke-1" };
}

const PARSERS: readonly ParserCase[] = Object.freeze([
  Object.freeze({ name: "request", parse: parseRequestRootGrantInputV1, factory: requestRead }),
  Object.freeze({ name: "reauthorize", parse: parseReauthorizeRootInputV1, factory: reauthorizeInput }),
  Object.freeze({ name: "inspect", parse: parseInspectRootInputV1, factory: inspectInput }),
  Object.freeze({ name: "revoke", parse: parseRevokeRootInputV1, factory: revokeInput }),
]);

function assertDeepFrozen(value: unknown): void {
  expect(Object.isFrozen(value)).toBe(true);
  if (typeof value !== "object" || value === null) return;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor && typeof descriptor.value === "object" && descriptor.value !== null) {
      assertDeepFrozen(descriptor.value);
    }
  }
}

function throwingGetArray(values: readonly string[]): { proxy: string[]; getCalls: () => number } {
  let getCalls = 0;
  const proxy = new Proxy([...values], {
    get(): never {
      getCalls += 1;
      throw new Error("/Users/secret/path");
    },
  });
  return { proxy, getCalls: () => getCalls };
}

function firstOwnStringKey(input: object): string {
  const key = Reflect.ownKeys(input).find((entry): entry is string => typeof entry === "string");
  if (!key) throw new Error("expected a string own key");
  return key;
}

function instrumentedPort(): Readonly<{
  port: ReturnType<typeof createTauriAuthorizedRootPort>;
  counts: () => Readonly<{
    getAuthority: number;
    getBridge: number;
    rootRequest: number;
    rootReauthorize: number;
    rootInspect: number;
    rootRevoke: number;
  }>;
}> {
  const counts = {
    getAuthority: 0,
    getBridge: 0,
    rootRequest: 0,
    rootReauthorize: 0,
    rootInspect: 0,
    rootRevoke: 0,
  };
  return Object.freeze({
    port: createTauriAuthorizedRootPort(Object.freeze({
      getAuthority() {
        counts.getAuthority += 1;
        return AUTHORITY;
      },
      getBridge() {
        counts.getBridge += 1;
        return Object.freeze({
          async rootRequest() {
            counts.rootRequest += 1;
            return Object.freeze({ kind: "cancelled" });
          },
          async rootReauthorize() {
            counts.rootReauthorize += 1;
            return Object.freeze({ kind: "cancelled" });
          },
          async rootInspect() {
            counts.rootInspect += 1;
            return Object.freeze({
              kind: "reauthorization-required",
              rootRef: REF,
              reason: "host-restarted-or-unknown",
            });
          },
          async rootRevoke() {
            counts.rootRevoke += 1;
            return Object.freeze({ schemaVersion: 1, rootRef: REF, revokedRevision: 1, state: "revoked" });
          },
        });
      },
    })),
    counts: () => Object.freeze({ ...counts }),
  });
}

async function expectRootInputInvalid(
  operation: AuthorizedRootOperation,
  run: (port: ReturnType<typeof createTauriAuthorizedRootPort>) => Promise<unknown>,
): Promise<void> {
  const { port, counts } = instrumentedPort();
  const caught = await run(port).catch((error: unknown) => error) as AuthorizedRootError;
  expect(caught).toMatchObject({
    code: "ROOT_INPUT_INVALID",
    operation,
    retry: "never",
    recovery: "fix_input",
  });
  expect(caught.stack).toBeUndefined();
  expect(JSON.stringify(caught)).not.toContain("secret");
  expect(JSON.stringify(caught)).not.toContain("/Users");
  expect(counts()).toEqual({
    getAuthority: 0,
    getBridge: 0,
    rootRequest: 0,
    rootReauthorize: 0,
    rootInspect: 0,
    rootRevoke: 0,
  });
}

describe("ITEM-13 authorized-root canonical input parser", () => {
  it("accepts four canonical inputs as detached deep-frozen copies", () => {
    const request = requestRead();
    const parsedRequest = parseRequestRootGrantInputV1(request);
    expect(parsedRequest).toEqual(request);
    expect(parsedRequest).not.toBe(request);
    expect(parsedRequest?.capabilities).not.toBe(request.capabilities);
    assertDeepFrozen(parsedRequest);

    const workspace = requestWorkspace(["read", "write"]);
    expect(parseRequestRootGrantInputV1(workspace)).toEqual(workspace);
    expect(parseRequestRootGrantInputV1(requestWorkspace(["read"], "workspace-read"))).toEqual({
      schemaVersion: 1, purpose: "agent-workspace", capabilities: ["read"], idempotencyKey: "workspace-read",
    });
    expect(parseRequestRootGrantInputV1(requestWorkspace(["read", "write", "execute"], "exec"))).toEqual({
      schemaVersion: 1,
      purpose: "agent-workspace",
      capabilities: ["read", "write", "execute"],
      idempotencyKey: "exec",
    });

    const reauthorize = reauthorizeInput();
    const parsedReauthorize = parseReauthorizeRootInputV1(reauthorize);
    expect(parsedReauthorize).toEqual(reauthorize);
    expect(parsedReauthorize).not.toBe(reauthorize);
    expect(parsedReauthorize?.rootRef).not.toBe(reauthorize.rootRef);
    expect(parsedReauthorize?.capabilities).not.toBe(reauthorize.capabilities);
    assertDeepFrozen(parsedReauthorize);

    const inspect = inspectInput();
    const parsedInspect = parseInspectRootInputV1(inspect);
    expect(parsedInspect).toEqual(inspect);
    expect(parsedInspect).not.toBe(inspect);
    expect(parsedInspect?.rootRef).not.toBe(inspect.rootRef);
    assertDeepFrozen(parsedInspect);

    const revoke = revokeInput();
    const parsedRevoke = parseRevokeRootInputV1(revoke);
    expect(parsedRevoke).toEqual(revoke);
    expect(parsedRevoke).not.toBe(revoke);
    expect(parsedRevoke?.rootRef).not.toBe(revoke.rootRef);
    assertDeepFrozen(parsedRevoke);
  });

  it("treats mutable and frozen callers as equivalent and isolates aliases", () => {
    const mutable = requestRead();
    const frozen = Object.freeze({
      schemaVersion: 1 as const,
      purpose: "read-context" as const,
      capabilities: Object.freeze(["read"] as const),
      idempotencyKey: "request-1",
    });
    const fromMutable = parseRequestRootGrantInputV1(mutable);
    const fromFrozen = parseRequestRootGrantInputV1(frozen);
    expect(fromMutable).toEqual(fromFrozen);
    expect(fromMutable).not.toBe(fromFrozen);

    const again = parseRequestRootGrantInputV1(requestRead());
    expect(again).toEqual(fromMutable);
    expect(again).not.toBe(fromMutable);

    const capabilities: RootCapability[] = ["read", "write"];
    const workspace = {
      schemaVersion: 1 as const,
      purpose: "agent-workspace" as const,
      capabilities,
      idempotencyKey: "alias",
    };
    const parsed = parseRequestRootGrantInputV1(workspace);
    capabilities.push("execute");
    workspace.idempotencyKey = "changed";
    expect(parsed).toEqual({
      schemaVersion: 1, purpose: "agent-workspace", capabilities: ["read", "write"], idempotencyKey: "alias",
    });
    expect(parsed?.capabilities).not.toBe(capabilities);
  });

  it("accepts a canonical Array Proxy whose throwing get trap is never called", () => {
    const read = throwingGetArray(["read"]);
    const parsedRead = parseRequestRootGrantInputV1({
      schemaVersion: 1, purpose: "read-context", capabilities: read.proxy, idempotencyKey: "proxy-array",
    });
    expect(parsedRead).toEqual({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "proxy-array",
    });
    expect(read.getCalls()).toBe(0);
    assertDeepFrozen(parsedRead);

    const workspace = throwingGetArray(["read", "write", "execute"]);
    expect(parseRequestRootGrantInputV1({
      schemaVersion: 1, purpose: "agent-workspace", capabilities: workspace.proxy, idempotencyKey: "proxy-exec",
    })).toEqual({
      schemaVersion: 1,
      purpose: "agent-workspace",
      capabilities: ["read", "write", "execute"],
      idempotencyKey: "proxy-exec",
    });
    expect(workspace.getCalls()).toBe(0);

    let outerGets = 0;
    const outer = new Proxy(requestRead(), {
      get(): never {
        outerGets += 1;
        throw new Error("/Users/secret/path");
      },
    });
    expect(parseRequestRootGrantInputV1(outer)).toEqual(requestRead());
    expect(outerGets).toBe(0);
  });

  it("rejects closed-shape mutations without executing accessors", () => {
    for (const { name, parse, factory } of PARSERS) {
      const canonical = factory();
      const missingKey = firstOwnStringKey(canonical);
      const missing = { ...canonical };
      delete (missing as Record<string, unknown>)[missingKey];
      expect(parse(missing), `${name} missing`).toBeUndefined();

      expect(parse({ ...canonical, extra: true }), `${name} extra`).toBeUndefined();
      expect(parse({ ...canonical, [Symbol("extra")]: true }), `${name} symbol`).toBeUndefined();

      const hidden = { ...canonical };
      Object.defineProperty(hidden, missingKey, {
        configurable: true,
        enumerable: false,
        value: (canonical as Record<string, unknown>)[missingKey],
        writable: true,
      });
      expect(parse(hidden), `${name} non-enumerable`).toBeUndefined();

      let getterCalls = 0;
      const accessor = { ...canonical };
      Object.defineProperty(accessor, missingKey, {
        configurable: true,
        enumerable: true,
        get() {
          getterCalls += 1;
          throw new Error("/Users/secret/path");
        },
      });
      expect(parse(accessor), `${name} accessor`).toBeUndefined();
      expect(getterCalls, `${name} getter`).toBe(0);

      expect(parse(Object.assign(Object.create(null) as object, canonical)), `${name} null proto`).toBeUndefined();
      class Custom {}
      expect(parse(Object.assign(new Custom(), canonical)), `${name} custom proto`).toBeUndefined();
      expect(parse(null), `${name} null`).toBeUndefined();
      expect(parse(undefined), `${name} undefined`).toBeUndefined();
      expect(parse([]), `${name} array`).toBeUndefined();
      expect(() => parse({ ...canonical, extra: "/Users/secret/path" })).not.toThrow();
    }
  });

  it("fail-closes throwing structural traps and revoked Proxy as exact undefined", () => {
    const target = requestRead();
    expect(parseRequestRootGrantInputV1(new Proxy(target, {
      getPrototypeOf(): never { throw new Error("/Users/secret/path"); },
    }))).toBeUndefined();
    expect(parseRequestRootGrantInputV1(new Proxy(target, {
      ownKeys(): never { throw new Error("/Users/secret/path"); },
    }))).toBeUndefined();
    expect(parseRequestRootGrantInputV1(new Proxy(target, {
      getOwnPropertyDescriptor(): never { throw new Error("/Users/secret/path"); },
    }))).toBeUndefined();
    const revokedOuter = Proxy.revocable(target, {});
    revokedOuter.revoke();
    expect(parseRequestRootGrantInputV1(revokedOuter.proxy)).toBeUndefined();

    const capabilities = ["read"];
    expect(parseRequestRootGrantInputV1({
      ...requestRead(),
      capabilities: new Proxy(capabilities, {
        getPrototypeOf(): never { throw new Error("/Users/secret/path"); },
      }),
    })).toBeUndefined();
    expect(parseRequestRootGrantInputV1({
      ...requestRead(),
      capabilities: new Proxy(capabilities, {
        ownKeys(): never { throw new Error("/Users/secret/path"); },
      }),
    })).toBeUndefined();
    expect(parseRequestRootGrantInputV1({
      ...requestRead(),
      capabilities: new Proxy(capabilities, {
        getOwnPropertyDescriptor(): never { throw new Error("/Users/secret/path"); },
      }),
    })).toBeUndefined();
    const revokedArray = Proxy.revocable(capabilities, {});
    revokedArray.revoke();
    expect(parseRequestRootGrantInputV1({ ...requestRead(), capabilities: revokedArray.proxy })).toBeUndefined();
  });

  it("rejects non-canonical capability arrays and isolates parsed tuples", () => {
    const hole = ["read", "write"];
    delete hole[1];
    expect(parseRequestRootGrantInputV1({
      schemaVersion: 1, purpose: "agent-workspace", capabilities: hole, idempotencyKey: "hole",
    })).toBeUndefined();

    expect(parseRequestRootGrantInputV1({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read", "write"], idempotencyKey: "bad",
    })).toBeUndefined();
    expect(parseRequestRootGrantInputV1(requestWorkspace(["write"]))).toBeUndefined();
    expect(parseRequestRootGrantInputV1(requestWorkspace(["read", "execute"]))).toBeUndefined();
    expect(parseRequestRootGrantInputV1(requestWorkspace(["write", "read"]))).toBeUndefined();
    expect(parseRequestRootGrantInputV1(requestWorkspace(["read", "read"]))).toBeUndefined();
    expect(parseRequestRootGrantInputV1({
      schemaVersion: 1,
      purpose: "agent-workspace",
      capabilities: ["read", "write", "execute", "read"],
      idempotencyKey: "over",
    })).toBeUndefined();

    const named = ["read"] as string[] & { extra?: string };
    named.extra = "x";
    expect(parseRequestRootGrantInputV1({ ...requestRead(), capabilities: named })).toBeUndefined();

    const symbolic = ["read"];
    Object.defineProperty(symbolic, Symbol("extra"), { enumerable: true, value: "x" });
    expect(parseRequestRootGrantInputV1({ ...requestRead(), capabilities: symbolic })).toBeUndefined();

    let indexGets = 0;
    const accessorIndex = ["read"];
    Object.defineProperty(accessorIndex, "0", {
      configurable: true,
      enumerable: true,
      get() {
        indexGets += 1;
        return "read";
      },
    });
    expect(parseRequestRootGrantInputV1({ ...requestRead(), capabilities: accessorIndex })).toBeUndefined();
    expect(indexGets).toBe(0);

    const customProto = ["read"];
    Object.setPrototypeOf(customProto, Object.prototype);
    expect(parseRequestRootGrantInputV1({ ...requestRead(), capabilities: customProto })).toBeUndefined();
  });

  it("accepts idempotency bounds and rejects illegal strings, ExactRef, and surrogates", () => {
    const minKey = "A";
    const maxKey = `A${"x".repeat(255)}`;
    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: minKey })?.idempotencyKey).toBe(minKey);
    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: maxKey })?.idempotencyKey).toBe(maxKey);
    expect(parseRevokeRootInputV1({ ...revokeInput(), idempotencyKey: minKey })?.idempotencyKey).toBe(minKey);
    expect(parseRevokeRootInputV1({ ...revokeInput(), idempotencyKey: maxKey })?.idempotencyKey).toBe(maxKey);

    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: "" })).toBeUndefined();
    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: `A${"x".repeat(256)}` })).toBeUndefined();
    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: ".leading" })).toBeUndefined();
    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: " leading" })).toBeUndefined();
    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: "trailing " })).toBeUndefined();
    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: "A\uD800" })).toBeUndefined();
    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: "\uD800" })).toBeUndefined();
    expect(parseRequestRootGrantInputV1({ ...requestRead(), idempotencyKey: "A\uDC00" })).toBeUndefined();

    const extraRef = { ...REF, extra: true };
    expect(parseInspectRootInputV1({ schemaVersion: 1, rootRef: extraRef })).toBeUndefined();
    expect(parseReauthorizeRootInputV1({ ...reauthorizeInput(), rootRef: extraRef })).toBeUndefined();
    expect(parseRevokeRootInputV1({ ...revokeInput(), rootRef: extraRef })).toBeUndefined();

    let refGets = 0;
    const accessorRef = { kind: "authorized-root", id: "root:item13" };
    Object.defineProperty(accessorRef, "revision", {
      configurable: true,
      enumerable: true,
      get() {
        refGets += 1;
        return 1;
      },
    });
    expect(parseInspectRootInputV1({ schemaVersion: 1, rootRef: accessorRef })).toBeUndefined();
    expect(refGets).toBe(0);

    expect(parseInspectRootInputV1({
      schemaVersion: 1, rootRef: { kind: "authorized-root", id: "root:\uD800", revision: 1 },
    })).toBeUndefined();
    expect(parseInspectRootInputV1({
      schemaVersion: 1, rootRef: { kind: "authorized-root", id: "", revision: 1 },
    })).toBeUndefined();
    expect(parseInspectRootInputV1({
      schemaVersion: 1, rootRef: { kind: "authorized-root", id: "../root", revision: 1 },
    })).toBeUndefined();
    expect(parseInspectRootInputV1({
      schemaVersion: 1, rootRef: { kind: "opaque-path", id: "root:item13", revision: 1 },
    })).toBeUndefined();
    expect(parseInspectRootInputV1({
      schemaVersion: 1, rootRef: { kind: "authorized-root", id: "root:item13", revision: 0 },
    })).toBeUndefined();
    expect(parseInspectRootInputV1({
      schemaVersion: 1, rootRef: { kind: "authorized-root", id: "root:item13", revision: 2_147_483_648 },
    })).toBeUndefined();
    expect(parseInspectRootInputV1({
      schemaVersion: 1, rootRef: { kind: "authorized-root", id: "root:item13", revision: 1.5 },
    })).toBeUndefined();
  });

  it("rejects revision binding mismatches and inspect extra revision fields", () => {
    expect(parseReauthorizeRootInputV1({ ...reauthorizeInput(), expectedRevision: 2 })).toBeUndefined();
    expect(parseRevokeRootInputV1({ ...revokeInput(), expectedRevision: 2 })).toBeUndefined();
    expect(parseReauthorizeRootInputV1({
      ...reauthorizeInput(),
      rootRef: { ...REF, revision: 2 },
      expectedRevision: 1,
    })).toBeUndefined();
    expect(parseInspectRootInputV1({ ...inspectInput(), expectedRevision: 1 })).toBeUndefined();
    expect(parseInspectRootInputV1({ ...inspectInput(), idempotencyKey: "inspect-extra" })).toBeUndefined();
  });

  it("maps each operation's invalid input to stackless ROOT_INPUT_INVALID before authority or bridge", async () => {
    await expectRootInputInvalid("request", (port) => port.requestGrant({
      schemaVersion: 1,
      purpose: "read-context",
      capabilities: ["read"],
      idempotencyKey: "request-1",
      path: "/Users/secret/path",
    } as never));
    await expectRootInputInvalid("reauthorize", (port) => port.reauthorize({
      ...reauthorizeInput(),
      expectedRevision: 2,
    }));
    await expectRootInputInvalid("inspect", (port) => port.inspect({
      ...inspectInput(),
      expectedRevision: 1,
    } as never));
    await expectRootInputInvalid("revoke", (port) => port.revoke({
      ...revokeInput(),
      idempotencyKey: "",
    }));
  });

  it("locks the four parser seams as the only input grammar owner", () => {
    expect(Object.keys(authorizedRootInput).sort()).toEqual([
      "parseInspectRootInputV1",
      "parseReauthorizeRootInputV1",
      "parseRequestRootGrantInputV1",
      "parseRevokeRootInputV1",
    ]);
    expect(PARSER_SOURCE).toContain('import { requireExactRef } from "../domain/exact-ref.js"');
    expect(PARSER_SOURCE).not.toContain("kernel/admin");
    expect(PARSER_SOURCE).not.toMatch(/\binput\.length\b/);
    expect(PARSER_SOURCE).not.toMatch(/\binput\s*\[\s*(?:index|[0-9]+|"[^"]*"|'[^']*')\s*\]/);
    expect(PARSER_SOURCE).not.toMatch(/node:/);
    expect(PARSER_SOURCE).not.toMatch(/isProxy/);
    expect(PARSER_SOURCE).not.toMatch(/util\.types/);
    expect(PARSER_SOURCE).not.toMatch(/Date\.now|Math\.random|process\.env/);

    expect(TAURI_SOURCE).toContain("parseRequestRootGrantInputV1");
    expect(TAURI_SOURCE).toContain("parseReauthorizeRootInputV1");
    expect(TAURI_SOURCE).toContain("parseInspectRootInputV1");
    expect(TAURI_SOURCE).toContain("parseRevokeRootInputV1");
    expect(TAURI_SOURCE).toMatch(/parseRequestRootGrantInputV1\(rawInput\)/);
    expect(TAURI_SOURCE).toMatch(/parseReauthorizeRootInputV1\(rawInput\)/);
    expect(TAURI_SOURCE).toMatch(/parseInspectRootInputV1\(rawInput\)/);
    expect(TAURI_SOURCE).toMatch(/parseRevokeRootInputV1\(rawInput\)/);
    expect(TAURI_SOURCE).not.toMatch(/function copyRequestInput/);
    expect(TAURI_SOURCE).not.toMatch(/function copyInspectInput/);
    expect(TAURI_SOURCE).not.toMatch(/function copyRevokeInput/);
    expect(TAURI_SOURCE).not.toMatch(/\bcopyRequestInput\b/);
    expect(TAURI_SOURCE).not.toMatch(/\bcopyInspectInput\b/);
    expect(TAURI_SOURCE).not.toMatch(/\bcopyRevokeInput\b/);
    expect(TAURI_SOURCE).toMatch(/function readExact\b/);
    expect(TAURI_SOURCE).toMatch(/function readExactArray\b/);
    expect(TAURI_SOURCE).toMatch(/function copyRootRef\b/);
    expect(TAURI_SOURCE).toMatch(/function copyCapabilities\b/);
    expect(TAURI_SOURCE).toMatch(/function copyPurpose\b/);
    expect(TAURI_SOURCE).toMatch(/function copyGrant\b/);
    expect(TAURI_SOURCE).toMatch(/function copySelection\b/);
    expect(TAURI_SOURCE).toMatch(/function copySnapshot\b/);
    expect(TAURI_SOURCE).toMatch(/function copyRevocation\b/);
    expect(TAURI_SOURCE).toMatch(/function parseWireError\b/);
    expect(TAURI_SOURCE).toMatch(/export async function decodeAuthorizedRootTransport\b/);
  });
});
