import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  decodeCanonicalExactRefBytesV1,
  decodeExactRefV1,
  encodeCanonicalExactRefV1,
} from "../../src/kernel/core/index.js";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SOURCE_ROOT = join(ROOT, "packages/sdk/src");
const CORE_PATH = join(SOURCE_ROOT, "kernel/core/domain/exact-ref.ts");
const INDEX_PATH = join(SOURCE_ROOT, "kernel/core/index.ts");
const ADMIN_PATH = join(SOURCE_ROOT, "admin/core/domain/exact-ref.ts");
const CORE_SOURCE = readFileSync(CORE_PATH, "utf8");
const INDEX_SOURCE = readFileSync(INDEX_PATH, "utf8");
const ADMIN_SOURCE = readFileSync(ADMIN_PATH, "utf8");
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();
const PREIMAGE_TAG_SOURCE = "prologue-exact-ref-v1\\0";

const CONSUMERS = Object.freeze([
  "kernel/effect-identity.ts",
  "host/physical-capability.ts",
  "host/tauri/authorization-grant.ts",
  "host/tauri/authorized-root.ts",
  "host/tauri/command.ts",
  "host/tauri/dispatch-fence.ts",
  "host/tauri/file-write.ts",
  "host/tauri/files.ts",
  "host/tauri/host-sandbox.ts",
  "model/adapters/tauri-model-network.ts",
  "host/tauri/permission-snapshot-relation.ts",
] as const);

function allTypeScriptFiles(root: string): readonly string[] {
  const files: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...allTypeScriptFiles(path));
    else if (entry.isFile() && entry.name.endsWith(".ts")) files.push(path);
  }
  return files;
}

function equivalentCanonicalParserAt(source: string, jsonParseOffset: number): boolean {
  const window = source.slice(
    Math.max(0, jsonParseOffset - 1_200),
    Math.min(source.length, jsonParseOffset + 1_200),
  );
  return /(?:decodeExactRefV1|validateExactRef)/u.test(window) &&
    /(?:encodeCanonicalExactRefV1|canonicalExactRefBytes)/u.test(window);
}

function canonicalParserViolations(
  sources: readonly Readonly<{ path: string; source: string }>[],
): readonly string[] {
  return sources
    .filter(({ path, source }) => path !== CORE_PATH && (
      source.includes(PREIMAGE_TAG_SOURCE) ||
      Array.from(source.matchAll(/JSON\.parse/gu)).some((match) =>
        equivalentCanonicalParserAt(source, match.index)
      )
    ))
    .map(({ path }) => path);
}

function invalidInputs(): readonly unknown[] {
  class RefClass {
    kind = "model";
    id = "id-1";
    revision = 1;
  }
  const inherited = Object.create({ inherited: true }) as Record<string, unknown>;
  inherited.kind = "model";
  inherited.id = "id-1";
  inherited.revision = 1;
  const withSymbol = { kind: "model", id: "id-1", revision: 1 } as Record<PropertyKey, unknown>;
  withSymbol[Symbol("hidden")] = true;
  const accessor = Object.create(Object.prototype) as Record<string, unknown>;
  Object.defineProperties(accessor, {
    kind: { enumerable: true, value: "model" },
    id: { enumerable: true, get: () => "id-1" },
    revision: { enumerable: true, value: 1 },
  });
  const { proxy: revoked, revoke } = Proxy.revocable(
    { kind: "model", id: "id-1", revision: 1 },
    {},
  );
  revoke();
  return Object.freeze([
    null,
    [],
    new RefClass(),
    Object.assign(Object.create(null) as object, { kind: "model", id: "id-1", revision: 1 }),
    inherited,
    { kind: "model", id: "id-1", revision: 1, extra: true },
    withSymbol,
    accessor,
    new Proxy({ kind: "model", id: "id-1", revision: 1 }, {
      getPrototypeOf() {
        throw new Error("secret-prototype");
      },
    }),
    revoked,
    { kind: "other", id: "id-1", revision: 1 },
    { kind: "model", id: "", revision: 1 },
    { kind: "model", id: "a".repeat(257), revision: 1 },
    { kind: "model", id: "路径", revision: 1 },
    { kind: "model", id: "id-1", revision: 0 },
    { kind: "model", id: "id-1", revision: 2_147_483_648 },
    { kind: "model", id: "id-1", revision: 1.5 },
    { kind: "model", id: "id-1", revision: "1" },
    { kind: "model", id: "id-1" },
  ]);
}

describe("WO-ITEM-02-035 Kernel ExactRef core", () => {
  it("decodes a detached frozen exact ref without depending on input key order", () => {
    const input = { revision: 7, id: "model:alpha", kind: "model" };
    const result = decodeExactRefV1(input, "model");
    expect(result).toEqual({ status: "ok", value: { kind: "model", id: "model:alpha", revision: 7 } });
    expect(Object.isFrozen(result)).toBe(true);
    if (result.status !== "ok") throw new Error("decode");
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value).not.toBe(input);
    input.id = "model:mutated";
    expect(result.value.id).toBe("model:alpha");
  });

  it("preserves the exact v1 preimage and returns fresh bytes", () => {
    const input = { kind: "model", id: "id-1", revision: 1 };
    const first = encodeCanonicalExactRefV1(input, "model");
    const second = encodeCanonicalExactRefV1(input, "model");
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") throw new Error("encode");
    expect(Object.isFrozen(first)).toBe(true);
    expect(first.bytes).not.toBe(second.bytes);
    expect(TEXT_DECODER.decode(first.bytes)).toBe(
      "prologue-exact-ref-v1\0{\"kind\":\"model\",\"id\":\"id-1\",\"revision\":1}",
    );
    first.bytes[0] = 0;
    expect(TEXT_DECODER.decode(second.bytes)).toBe(
      "prologue-exact-ref-v1\0{\"kind\":\"model\",\"id\":\"id-1\",\"revision\":1}",
    );
  });

  it("decodes only strict canonical bytes into fresh detached frozen refs", () => {
    const encoded = encodeCanonicalExactRefV1(
      { kind: "model", id: "model:alpha", revision: 7 },
      "model",
    );
    if (encoded.status !== "ok") throw new Error("encode");
    const first = decodeCanonicalExactRefBytesV1(encoded.bytes, "model");
    const second = decodeCanonicalExactRefBytesV1(encoded.bytes, "model");
    expect(first).toEqual({
      status: "ok",
      value: { kind: "model", id: "model:alpha", revision: 7 },
    });
    expect(second).toEqual(first);
    expect(Object.isFrozen(first)).toBe(true);
    if (first.status !== "ok" || second.status !== "ok") throw new Error("decode-bytes");
    expect(Object.isFrozen(first.value)).toBe(true);
    expect(first.value).not.toBe(second.value);
    encoded.bytes.fill(0);
    expect(first.value).toEqual({ kind: "model", id: "model:alpha", revision: 7 });
  });

  it("rejects malformed UTF-8, tag, JSON, trailing, and noncanonical bytes", () => {
    const tag = TEXT_ENCODER.encode("prologue-exact-ref-v1\0");
    const withTag = (body: Uint8Array): Uint8Array => {
      const bytes = new Uint8Array(tag.byteLength + body.byteLength);
      bytes.set(tag);
      bytes.set(body, tag.byteLength);
      return bytes;
    };
    const text = (value: string): Uint8Array => withTag(TEXT_ENCODER.encode(value));
    const malformedUtf8 = withTag(Uint8Array.of(0xc3, 0x28));
    const invalid = Object.freeze([
      malformedUtf8,
      TEXT_ENCODER.encode('prologue-exact-ref-v2\0{"kind":"model","id":"id-1","revision":1}'),
      text("not-json"),
      text('{"kind":"model","id":"id-1","revision":1} trailing'),
      text(' {"kind":"model","id":"id-1","revision":1}'),
      text('{"id":"id-1","kind":"model","revision":1}'),
      text('{"kind":"model","id":"\\u0069d-1","revision":1}'),
      text('{"kind":"model","id":"id-1","revision":1,"extra":true}'),
    ]);
    for (const bytes of invalid) {
      const result = decodeCanonicalExactRefBytesV1(bytes, "model");
      expect(result).toEqual({ status: "invalid" });
      expect(Object.keys(result)).toEqual(["status"]);
      expect(Object.isFrozen(result)).toBe(true);
    }
    expect(decodeCanonicalExactRefBytesV1(new Proxy(Uint8Array.of(1), {}), "model"))
      .toEqual({ status: "invalid" });
    expect(decodeCanonicalExactRefBytesV1("private-body", "model"))
      .toEqual({ status: "invalid" });
    expect(decodeCanonicalExactRefBytesV1(
      text('{"kind":"model","id":"id-1","revision":1}'),
      "other",
    )).toEqual({ status: "invalid" });
  });

  it("rejects hostile and unsupported byte storage without invoking user hooks", () => {
    const encoded = encodeCanonicalExactRefV1(
      { kind: "model", id: "id-1", revision: 1 },
      "model",
    );
    if (encoded.status !== "ok") throw new Error("encode");

    let ownBufferCalls = 0;
    const ownBuffer = new Uint8Array(encoded.bytes);
    Object.defineProperty(ownBuffer, "buffer", {
      configurable: true,
      get: () => {
        ownBufferCalls += 1;
        throw new Error("private-buffer");
      },
    });
    expect(decodeCanonicalExactRefBytesV1(ownBuffer, "model"))
      .toEqual({ status: "invalid" });
    expect(ownBufferCalls).toBe(0);

    let subclassResizableCalls = 0;
    class HostileArrayBuffer extends ArrayBuffer {
      get resizable(): boolean {
        subclassResizableCalls += 1;
        throw new Error("private-resizable");
      }
    }
    const subclassBuffer = new HostileArrayBuffer(encoded.bytes.byteLength);
    const subclassBytes = new Uint8Array(subclassBuffer);
    subclassBytes.set(encoded.bytes);
    expect(decodeCanonicalExactRefBytesV1(subclassBytes, "model"))
      .toEqual({ status: "invalid" });
    expect(subclassResizableCalls).toBe(0);

    let proxyTrapCalls = 0;
    const proxied = new Proxy(new Uint8Array(encoded.bytes), {
      get() {
        proxyTrapCalls += 1;
        throw new Error("private-get");
      },
      getOwnPropertyDescriptor() {
        proxyTrapCalls += 1;
        throw new Error("private-descriptor");
      },
      getPrototypeOf() {
        proxyTrapCalls += 1;
        throw new Error("private-prototype");
      },
    });
    expect(decodeCanonicalExactRefBytesV1(proxied, "model"))
      .toEqual({ status: "invalid" });
    expect(proxyTrapCalls).toBe(0);

    if (typeof SharedArrayBuffer === "function") {
      const shared = new Uint8Array(new SharedArrayBuffer(encoded.bytes.byteLength));
      shared.set(encoded.bytes);
      expect(decodeCanonicalExactRefBytesV1(shared, "model"))
        .toEqual({ status: "invalid" });
    }

    const resizableBuffer = new ArrayBuffer(encoded.bytes.byteLength, {
      maxByteLength: encoded.bytes.byteLength + 8,
    });
    if (resizableBuffer.resizable) {
      const resizableBytes = new Uint8Array(resizableBuffer);
      resizableBytes.set(encoded.bytes);
      expect(decodeCanonicalExactRefBytesV1(resizableBytes, "model"))
        .toEqual({ status: "invalid" });
    }

    const detached = new Uint8Array(encoded.bytes);
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    expect(decodeCanonicalExactRefBytesV1(detached, "model"))
      .toEqual({ status: "invalid" });
  });

  it("returns one frozen content-free invalid result for hostile and boundary inputs", () => {
    for (const input of invalidInputs()) {
      const decoded = decodeExactRefV1(input, "model");
      const encoded = encodeCanonicalExactRefV1(input, "model");
      expect(decoded).toEqual({ status: "invalid" });
      expect(encoded).toEqual({ status: "invalid" });
      expect(Object.keys(decoded)).toEqual(["status"]);
      expect(Object.isFrozen(decoded)).toBe(true);
      expect(Object.isFrozen(encoded)).toBe(true);
    }
    expect(decodeExactRefV1({ kind: "model", id: "id-1", revision: 1 }, "Model")).toEqual({
      status: "invalid",
    });
    expect(decodeExactRefV1({ kind: "model", id: "id-1", revision: 1 }, "a".repeat(65))).toEqual({
      status: "invalid",
    });
  });

  it("does not execute accessors and remains deterministic after failure", async () => {
    let getterCalls = 0;
    const hostile = Object.create(Object.prototype) as Record<string, unknown>;
    Object.defineProperties(hostile, {
      kind: { enumerable: true, value: "model" },
      id: { enumerable: true, get: () => { getterCalls += 1; return "secret"; } },
      revision: { enumerable: true, value: 1 },
    });
    expect(decodeExactRefV1(hostile, "model")).toEqual({ status: "invalid" });
    expect(getterCalls).toBe(0);

    const clean = { kind: "model", id: "id-1", revision: 1 };
    const results = await Promise.all(
      Array.from({ length: 32 }, async () => encodeCanonicalExactRefV1(clean, "model")),
    );
    expect(results.every((result) =>
      result.status === "ok" &&
      TEXT_DECODER.decode(result.bytes) ===
        "prologue-exact-ref-v1\0{\"kind\":\"model\",\"id\":\"id-1\",\"revision\":1}"
    )).toBe(true);
  });

  it("keeps the core surface explicit and removes Kernel/Host runtime edges to Admin", () => {
    expect(INDEX_SOURCE).not.toMatch(/export\s+\*/u);
    expect(INDEX_SOURCE).toContain("decodeCanonicalExactRefBytesV1");
    expect(INDEX_SOURCE).toContain("decodeExactRefV1");
    expect(INDEX_SOURCE).toContain("encodeCanonicalExactRefV1");
    expect(INDEX_SOURCE).not.toMatch(/admin|host|storage|composition|testing|public/u);
    expect(CORE_SOURCE).toContain('from "../../identity.js"');
    expect(CORE_SOURCE).not.toMatch(/admin|host|storage|composition|adapter|testing|public/u);

    for (const relative of CONSUMERS) {
      const source = readFileSync(join(SOURCE_ROOT, relative), "utf8");
      expect(source, relative).not.toContain("admin/core/domain/exact-ref.js");
      expect(source, relative).toMatch(/(?:decodeExactRefV1|encodeCanonicalExactRefV1)/u);
    }
  });

  it("keeps one exported decoder/encoder owner and an Admin error-only adapter", () => {
    const sources = allTypeScriptFiles(SOURCE_ROOT).map((path) => ({ path, source: readFileSync(path, "utf8") }));
    const decoderOwners = sources.filter(({ source }) => /export function decodeExactRefV1/u.test(source));
    const byteDecoderOwners = sources.filter(({ source }) =>
      /export function decodeCanonicalExactRefBytesV1/u.test(source)
    );
    const encoderOwners = sources.filter(({ source }) => /export function encodeCanonicalExactRefV1/u.test(source));
    expect(decoderOwners.map(({ path }) => path)).toEqual([CORE_PATH]);
    expect(byteDecoderOwners.map(({ path }) => path)).toEqual([CORE_PATH]);
    expect(encoderOwners.map(({ path }) => path)).toEqual([CORE_PATH]);
    expect(canonicalParserViolations(sources)).toEqual([]);

    const duplicateParser = `
      const tag = "prologue-exact-ref-v1\\0";
      const value = validateExactRef(JSON.parse(text), kind);
      return canonicalExactRefBytes(value, kind);
    `;
    expect(canonicalParserViolations([
      ...sources,
      { path: join(SOURCE_ROOT, "synthetic-duplicate.ts"), source: duplicateParser },
    ])).toEqual([join(SOURCE_ROOT, "synthetic-duplicate.ts")]);

    expect(ADMIN_SOURCE).toContain('from "../../../kernel/core/index.js"');
    expect(ADMIN_SOURCE).toContain('code: "ADMIN_INPUT_INVALID"');
    expect(ADMIN_SOURCE).not.toMatch(/KIND_PATTERN|ID_PATTERN|REF_KEYS|TextEncoder|JSON\.stringify|Object\.getOwnPropertyDescriptor/u);
  });
});
