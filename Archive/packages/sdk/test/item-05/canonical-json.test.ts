import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";

type JsonObject = { readonly [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

type Limits = Readonly<{
  maxDepth: number;
  maxNodes: number;
  maxObjectProperties: number;
  maxArrayItems: number;
  maxStringUtf8Bytes: number;
  maxCanonicalBytes: number;
}>;

type ValidExpected = Readonly<{
  canonicalUtf8Hex: string;
  canonicalJsonUtf8Bytes: number;
}>;

type InvalidExpected = Readonly<{
  code: string;
  path: string;
}>;

type FixtureCase = Readonly<{
  caseId: string;
  value: JsonValue;
  limits: Limits;
  expected: ValidExpected | InvalidExpected;
}>;

type Fixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  encodingVersion: number;
  cases: readonly FixtureCase[];
}>;

type CandidateModule = typeof import("../../src/kernel/canonical-json.js");

const LIMIT_KEYS = [
  "maxDepth",
  "maxNodes",
  "maxObjectProperties",
  "maxArrayItems",
  "maxStringUtf8Bytes",
  "maxCanonicalBytes",
] as const;

const GENEROUS_LIMITS: Limits = Object.freeze({
  maxDepth: 64,
  maxNodes: 1000,
  maxObjectProperties: 100,
  maxArrayItems: 100,
  maxStringUtf8Bytes: 1024,
  maxCanonicalBytes: 4096,
});

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/fixtures/item-05/canonical-json-v1.json", "utf8"),
) as Fixture;

let candidate: CandidateModule;

function invariant(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(`ORACLE_INVALID:${label}`);
}

function exactKeys(value: unknown, keys: readonly string[]): boolean {
  return value !== null
    && typeof value === "object"
    && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

function compareUtf16(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8DecodedLength(value: string): number {
  let total = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x7f) total += 1;
    else if (code <= 0x7ff) total += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      total += 4;
      index += 1;
    } else {
      total += 3;
    }
  }
  return total;
}

function writeEscapedString(value: string, sink: number[]): void {
  sink.push(0x22);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0x08) {
      sink.push(0x5c, 0x62);
      continue;
    }
    if (code === 0x09) {
      sink.push(0x5c, 0x74);
      continue;
    }
    if (code === 0x0a) {
      sink.push(0x5c, 0x6e);
      continue;
    }
    if (code === 0x0c) {
      sink.push(0x5c, 0x66);
      continue;
    }
    if (code === 0x0d) {
      sink.push(0x5c, 0x72);
      continue;
    }
    if (code < 0x20) {
      const hex = code.toString(16).padStart(2, "0");
      sink.push(0x5c, 0x75, 0x30, 0x30, hex.charCodeAt(0), hex.charCodeAt(1));
      continue;
    }
    if (code === 0x22 || code === 0x5c) {
      sink.push(0x5c, code);
      continue;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      const point = 0x10000 + ((code - 0xd800) * 0x400) + (next - 0xdc00);
      index += 1;
      sink.push(
        0xf0 | (point >> 18),
        0x80 | ((point >> 12) & 0x3f),
        0x80 | ((point >> 6) & 0x3f),
        0x80 | (point & 0x3f),
      );
      continue;
    }
    if (code <= 0x7f) sink.push(code);
    else if (code <= 0x7ff) sink.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else sink.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  sink.push(0x22);
}

function writeCanonical(value: JsonValue, sink: number[]): void {
  if (value === null) {
    sink.push(0x6e, 0x75, 0x6c, 0x6c);
    return;
  }
  if (value === true) {
    sink.push(0x74, 0x72, 0x75, 0x65);
    return;
  }
  if (value === false) {
    sink.push(0x66, 0x61, 0x6c, 0x73, 0x65);
    return;
  }
  if (typeof value === "number") {
    for (const code of JSON.stringify(value)) sink.push(code.charCodeAt(0));
    return;
  }
  if (typeof value === "string") {
    writeEscapedString(value, sink);
    return;
  }
  if (Array.isArray(value)) {
    sink.push(0x5b);
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) sink.push(0x2c);
      writeCanonical(value[index]!, sink);
    }
    sink.push(0x5d);
    return;
  }
  const record = value as JsonObject;
  const keys = Object.keys(record).sort(compareUtf16);
  sink.push(0x7b);
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]!;
    if (index > 0) sink.push(0x2c);
    writeEscapedString(key, sink);
    sink.push(0x3a);
    writeCanonical(record[key]!, sink);
  }
  sink.push(0x7d);
}

function oracleBytes(value: JsonValue): Uint8Array {
  const sink: number[] = [];
  writeCanonical(value, sink);
  return Uint8Array.from(sink);
}

function oracleHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function pointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function childPath(path: string, segment: string): string {
  if (hasUnpairedSurrogate(segment)) return path;
  return `${path}/${pointerSegment(segment)}`;
}

function classifyOracle(value: JsonValue, limits: Limits, path: string, depth: number, nodes: { count: number }): InvalidExpected | null {
  if (depth > limits.maxDepth) return { code: "CANONICAL_JSON_DEPTH_EXCEEDED", path };
  if (nodes.count >= limits.maxNodes) return { code: "CANONICAL_JSON_NODES_EXCEEDED", path };
  nodes.count += 1;
  if (value === null || typeof value === "boolean") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Object.is(value, -0) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      return { code: "CANONICAL_JSON_NUMBER_UNSAFE", path };
    }
    return null;
  }
  if (typeof value === "string") {
    if (hasUnpairedSurrogate(value)) return { code: "CANONICAL_JSON_UNICODE_INVALID", path };
    if (utf8DecodedLength(value) > limits.maxStringUtf8Bytes) {
      return { code: "CANONICAL_JSON_STRING_BYTES_EXCEEDED", path };
    }
    return null;
  }
  if (Array.isArray(value)) {
    if (value.length > limits.maxArrayItems) {
      return { code: "CANONICAL_JSON_ARRAY_ITEMS_EXCEEDED", path: childPath(path, String(limits.maxArrayItems)) };
    }
    for (let index = 0; index < value.length; index += 1) {
      const issue = classifyOracle(value[index]!, limits, childPath(path, String(index)), depth + 1, nodes);
      if (issue !== null) return issue;
    }
    return null;
  }
  const record = value as JsonObject;
  const keys = Object.keys(record).sort(compareUtf16);
  if (keys.length > limits.maxObjectProperties) {
    return {
      code: "CANONICAL_JSON_OBJECT_PROPERTIES_EXCEEDED",
      path: childPath(path, keys[limits.maxObjectProperties] ?? ""),
    };
  }
  for (const key of keys) {
    const keyPath = childPath(path, key);
    if (hasUnpairedSurrogate(key)) return { code: "CANONICAL_JSON_UNICODE_INVALID", path: keyPath };
    if (utf8DecodedLength(key) > limits.maxStringUtf8Bytes) {
      return { code: "CANONICAL_JSON_STRING_BYTES_EXCEEDED", path: keyPath };
    }
    const issue = classifyOracle(record[key]!, limits, keyPath, depth + 1, nodes);
    if (issue !== null) return issue;
  }
  return null;
}

function oracleIssue(value: JsonValue, limits: Limits): InvalidExpected | null {
  const graph = classifyOracle(value, limits, "/value", 1, { count: 0 });
  if (graph !== null) return graph;
  const bytes = oracleBytes(value);
  if (bytes.byteLength > limits.maxCanonicalBytes) {
    return { code: "CANONICAL_JSON_BYTES_EXCEEDED", path: "/value" };
  }
  return null;
}

function isValidExpected(expected: ValidExpected | InvalidExpected): expected is ValidExpected {
  return exactKeys(expected, ["canonicalUtf8Hex", "canonicalJsonUtf8Bytes"]);
}

function verifyFixtureOracle(): void {
  invariant(exactKeys(fixture, ["schemaVersion", "fixtureId", "encodingVersion", "cases"]), "fixture-root");
  invariant(fixture.schemaVersion === 1, "schemaVersion");
  invariant(fixture.fixtureId === "FX-ITEM-05-016", "fixtureId");
  invariant(fixture.encodingVersion === 1, "encodingVersion");
  invariant(Array.isArray(fixture.cases) && fixture.cases.length > 0, "cases");
  const seen = new Set<string>();
  for (const entry of fixture.cases) {
    invariant(exactKeys(entry, ["caseId", "value", "limits", "expected"]), `case:${entry.caseId}`);
    invariant(typeof entry.caseId === "string" && entry.caseId.length > 0, `caseId:${entry.caseId}`);
    invariant(!seen.has(entry.caseId), `dup:${entry.caseId}`);
    seen.add(entry.caseId);
    invariant(exactKeys(entry.limits, LIMIT_KEYS), `limits:${entry.caseId}`);
    for (const field of LIMIT_KEYS) {
      invariant(
        Number.isSafeInteger(entry.limits[field]) && entry.limits[field] >= 1,
        `limit:${entry.caseId}:${field}`,
      );
    }
    if (isValidExpected(entry.expected)) {
      invariant(/^[a-f0-9]+$/.test(entry.expected.canonicalUtf8Hex), `hex:${entry.caseId}`);
      invariant(
        entry.expected.canonicalUtf8Hex.length === entry.expected.canonicalJsonUtf8Bytes * 2,
        `hex-len:${entry.caseId}`,
      );
      const bytes = oracleBytes(entry.value);
      invariant(oracleHex(bytes) === entry.expected.canonicalUtf8Hex, `literal-hex:${entry.caseId}`);
      invariant(bytes.byteLength === entry.expected.canonicalJsonUtf8Bytes, `literal-bytes:${entry.caseId}`);
      invariant(oracleIssue(entry.value, entry.limits) === null, `valid-class:${entry.caseId}`);
    } else {
      invariant(exactKeys(entry.expected, ["code", "path"]), `invalid-expected:${entry.caseId}`);
      invariant(entry.expected.code.startsWith("CANONICAL_JSON_"), `code:${entry.caseId}`);
      const classified = oracleIssue(entry.value, entry.limits);
      invariant(classified !== null, `invalid-class:${entry.caseId}`);
      invariant(classified.code === entry.expected.code, `invalid-code:${entry.caseId}`);
      invariant(classified.path === entry.expected.path, `invalid-path:${entry.caseId}`);
    }
  }
  invariant(seen.has("property-order-utf16"), "rfc-order");
  invariant(seen.has("escaping-controls-quotes"), "escaping");
  invariant(seen.has("astral-and-no-normalization"), "astral");
  invariant(seen.has("safe-number-lexical"), "numbers");
  invariant(seen.has("nested-array-object"), "nested");
  invariant(seen.has("negative-zero"), "neg-zero");
  invariant(seen.has("unsafe-magnitude"), "unsafe");
  invariant(seen.has("unpaired-surrogate-escaped"), "surrogate");
  for (const bound of ["depth", "nodes", "object-properties", "array-items", "string-bytes", "canonical-bytes"]) {
    invariant(seen.has(`${bound}-boundary`), `bound:${bound}`);
    invariant(seen.has(`${bound === "object-properties" ? "object-properties" : bound === "array-items" ? "array-items" : bound === "string-bytes" ? "string-bytes" : bound === "canonical-bytes" ? "canonical-bytes" : bound}-plus-one`), `plus:${bound}`);
  }
}

function deeplyFrozen(value: unknown, visited = new Set<object>()): boolean {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return true;
  if (visited.has(value)) return true;
  visited.add(value);
  if (!Object.isFrozen(value)) return false;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== undefined && "value" in descriptor && !deeplyFrozen(descriptor.value, visited)) return false;
  }
  return true;
}

function encodeExact(value: unknown, limits: Limits): ReturnType<CandidateModule["encodeCanonicalJsonValueV1"]> {
  return candidate.encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits,
  });
}

beforeAll(async () => {
  verifyFixtureOracle();
  candidate = await import("../../src/kernel/canonical-json.js");
});

describe("ITEM-05 canonical JSON UTF-8 kernel owner", () => {
  test("matches the independent literal fixture oracle through the exact wrapper", () => {
    for (const entry of fixture.cases) {
      const result = encodeExact(entry.value, entry.limits);
      if (isValidExpected(entry.expected)) {
        expect(result.status, entry.caseId).toBe("valid");
        if (result.status !== "valid") continue;
        expect(oracleHex(result.bytes), entry.caseId).toBe(entry.expected.canonicalUtf8Hex);
        expect(result.canonicalJsonUtf8Bytes, entry.caseId).toBe(entry.expected.canonicalJsonUtf8Bytes);
        expect(result.bytes.byteOffset, entry.caseId).toBe(0);
        expect(result.bytes.buffer.byteLength, entry.caseId).toBe(result.bytes.byteLength);
        expect(result.value).toEqual(entry.value);
        expect(Object.isFrozen(result)).toBe(true);
        expect(deeplyFrozen(result.value)).toBe(true);
      } else {
        expect(result.status, entry.caseId).toBe("invalid");
        if (result.status !== "invalid") continue;
        expect(result.issue).toEqual(entry.expected);
        expect("value" in result).toBe(false);
        expect("bytes" in result).toBe(false);
        expect("canonicalJsonUtf8Bytes" in result).toBe(false);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.issue)).toBe(true);
      }
    }
  });

  test("rejects a direct value as CALL_INVALID", () => {
    const result = candidate.encodeCanonicalJsonValueV1({ a: 1 });
    expect(result.status).toBe("invalid");
    if (result.status === "invalid") {
      expect(result.issue.code).toBe("CANONICAL_JSON_CALL_INVALID");
    }
    expect(candidate.encodeCanonicalJsonValueV1(null).status).toBe("invalid");
    expect(candidate.encodeCanonicalJsonValueV1(true).status).toBe("invalid");
    expect(candidate.encodeCanonicalJsonValueV1("x").status).toBe("invalid");
  });

  test("does not invoke getters on the wrapper or value graph", () => {
    let wrapperReads = 0;
    const accessorWrapper: Record<string, unknown> = { schemaVersion: 1, limits: GENEROUS_LIMITS };
    Object.defineProperty(accessorWrapper, "value", {
      enumerable: true,
      get: () => {
        wrapperReads += 1;
        return { a: 1 };
      },
    });
    const accessorResult = candidate.encodeCanonicalJsonValueV1(accessorWrapper);
    expect(wrapperReads).toBe(0);
    expect(accessorResult.status).toBe("invalid");
    if (accessorResult.status === "invalid") {
      expect(accessorResult.issue.code).toBe("CANONICAL_JSON_CALL_INVALID");
    }

    let graphReads = 0;
    const graph: Record<string, unknown> = {};
    Object.defineProperty(graph, "x", {
      enumerable: true,
      get: () => {
        graphReads += 1;
        return "private-marker";
      },
    });
    const graphResult = encodeExact(graph, GENEROUS_LIMITS);
    expect(graphReads).toBe(0);
    expect(graphResult.status).toBe("invalid");
    if (graphResult.status === "invalid") {
      expect(graphResult.issue).toEqual({ code: "CANONICAL_JSON_SHAPE_INVALID", path: "/value/x" });
    }
    expect(JSON.stringify(graphResult)).not.toContain("private-marker");

    let delayedReads = 0;
    const throwingValue = new Proxy({}, {
      getPrototypeOf: () => {
        delayedReads += 1;
        throw new Error("private-marker");
      },
    });
    const delayed = candidate.encodeCanonicalJsonValueV1({
      schemaVersion: 1,
      value: throwingValue,
      limits: {
        maxDepth: 0,
        maxNodes: 1,
        maxObjectProperties: 1,
        maxArrayItems: 1,
        maxStringUtf8Bytes: 1,
        maxCanonicalBytes: 1,
      },
    });
    expect(delayedReads).toBe(0);
    expect(delayed.status).toBe("invalid");
    if (delayed.status === "invalid") {
      expect(delayed.issue).toEqual({ code: "CANONICAL_JSON_LIMIT_INVALID", path: "/limits/maxDepth" });
    }
  });

  test("does not throw for revoked or throwing proxies and does not leak trap text", () => {
    const throwing = new Proxy({}, {
      getPrototypeOf: () => {
        throw new Error("private-marker-trap");
      },
    });
    expect(() => encodeExact(throwing, GENEROUS_LIMITS)).not.toThrow();
    const thrown = encodeExact(throwing, GENEROUS_LIMITS);
    expect(thrown.status).toBe("invalid");
    if (thrown.status === "invalid") {
      expect(thrown.issue.code).toBe("CANONICAL_JSON_SHAPE_INVALID");
      expect(thrown.issue.path).toBe("/value");
    }
    expect(JSON.stringify(thrown)).not.toContain("private-marker");

    const revocable = Proxy.revocable({ a: 1 }, {});
    revocable.revoke();
    expect(() => encodeExact(revocable.proxy, GENEROUS_LIMITS)).not.toThrow();
    const revoked = encodeExact(revocable.proxy, GENEROUS_LIMITS);
    expect(revoked.status).toBe("invalid");
    if (revoked.status === "invalid") {
      expect(revoked.issue.code).toBe("CANONICAL_JSON_SHAPE_INVALID");
    }

    const wrapperRevocable = Proxy.revocable({
      schemaVersion: 1,
      value: 1,
      limits: GENEROUS_LIMITS,
    }, {});
    wrapperRevocable.revoke();
    expect(() => candidate.encodeCanonicalJsonValueV1(wrapperRevocable.proxy)).not.toThrow();
    const revokedWrapper = candidate.encodeCanonicalJsonValueV1(wrapperRevocable.proxy);
    expect(revokedWrapper.status).toBe("invalid");
    if (revokedWrapper.status === "invalid") {
      expect(revokedWrapper.issue.code).toBe("CANONICAL_JSON_CALL_INVALID");
    }
  });

  test("judges a transparent proxy only by observable closed-graph facts", () => {
    const target = { a: 1 };
    const proxy = new Proxy(target, {
      getPrototypeOf: () => Object.prototype,
      ownKeys: () => Reflect.ownKeys(target),
      getOwnPropertyDescriptor: (_ignored, key) => Object.getOwnPropertyDescriptor(target, key),
    });
    const accepted = encodeExact(proxy, GENEROUS_LIMITS);
    expect(accepted.status).toBe("valid");
    if (accepted.status === "valid") {
      expect(accepted.value).toEqual({ a: 1 });
      expect(accepted.value).not.toBe(target);
      expect(oracleHex(accepted.bytes)).toBe("7b2261223a317d");
    }
  });

  test("isolates input and output mutation and returns a fresh ArrayBuffer", () => {
    const input = { a: 1 };
    const first = encodeExact(input, GENEROUS_LIMITS);
    const second = encodeExact(input, GENEROUS_LIMITS);
    expect(first.status).toBe("valid");
    expect(second.status).toBe("valid");
    if (first.status !== "valid" || second.status !== "valid") return;
    expect(first.bytes.buffer).not.toBe(second.bytes.buffer);
    expect(first.bytes.byteOffset).toBe(0);
    const mutated = new Uint8Array(first.bytes.buffer, first.bytes.byteOffset, first.bytes.byteLength);
    const original = mutated[0];
    mutated[0] = ((original ?? 0) + 1) & 0xff;
    expect(second.bytes[0]).toBe(original);
    expect(first.value).toEqual({ a: 1 });
    input.a = 9;
    expect(first.value).toEqual({ a: 1 });
    expect(() => {
      (first.value as { a: number }).a = 3;
    }).toThrow();
  });

  test("copies shared acyclic graphs as trees and rejects active cycles", () => {
    const child = { x: 1 };
    const shared = encodeExact({ left: child, right: child }, GENEROUS_LIMITS);
    expect(shared.status).toBe("valid");
    if (shared.status === "valid") {
      const record = shared.value as { left: { x: number }; right: { x: number } };
      expect(record.left).toEqual({ x: 1 });
      expect(record.right).toEqual({ x: 1 });
      expect(record.left).not.toBe(record.right);
      expect(record.left).not.toBe(child);
    }

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const cycle = encodeExact(cyclic, GENEROUS_LIMITS);
    expect(cycle.status).toBe("invalid");
    if (cycle.status === "invalid") {
      expect(cycle.issue).toEqual({ code: "CANONICAL_JSON_SHAPE_INVALID", path: "/value/self" });
    }
  });

  test("rejects hostile closed-set failures without leaking caller data", () => {
    const cases: readonly [string, unknown, string, string][] = [
      ["undefined", undefined, "CANONICAL_JSON_SHAPE_INVALID", "/value"],
      ["bigint", 1n, "CANONICAL_JSON_SHAPE_INVALID", "/value"],
      ["function", () => "private-marker", "CANONICAL_JSON_SHAPE_INVALID", "/value"],
      ["symbol-key", { [Symbol("private-marker")]: true }, "CANONICAL_JSON_SHAPE_INVALID", "/value"],
      ["nan", Number.NaN, "CANONICAL_JSON_NUMBER_UNSAFE", "/value"],
      ["infinity", Number.POSITIVE_INFINITY, "CANONICAL_JSON_NUMBER_UNSAFE", "/value"],
      ["date", new Date(0), "CANONICAL_JSON_SHAPE_INVALID", "/value"],
      ["null-prototype", Object.create(null), "CANONICAL_JSON_SHAPE_INVALID", "/value"],
      ["sparse", new Array(1), "CANONICAL_JSON_SHAPE_INVALID", "/value/0"],
    ];
    for (const [label, value, code, path] of cases) {
      const result = encodeExact(value, GENEROUS_LIMITS);
      expect(result.status, label).toBe("invalid");
      if (result.status === "invalid") expect(result.issue, label).toEqual({ code, path });
      expect(JSON.stringify(result), label).not.toContain("private-marker");
    }
    const extra: unknown[] = [];
    Object.defineProperty(extra, "extra", { enumerable: true, value: "private-marker" });
    const extraResult = encodeExact(extra, GENEROUS_LIMITS);
    expect(extraResult.status).toBe("invalid");
    if (extraResult.status === "invalid") {
      expect(extraResult.issue).toEqual({ code: "CANONICAL_JSON_SHAPE_INVALID", path: "/value/extra" });
    }
    class Custom {}
    const custom = encodeExact(Object.assign(new Custom(), { a: 1 }), GENEROUS_LIMITS);
    expect(custom.status).toBe("invalid");
    if (custom.status === "invalid") {
      expect(custom.issue.code).toBe("CANONICAL_JSON_SHAPE_INVALID");
    }
  });

  test("keeps the kernel source on a single descriptor-safe browser-safe boundary", () => {
    const source = readFileSync("packages/sdk/src/kernel/canonical-json.ts", "utf8");
    const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]);
    expect(imports).toEqual(["./contract-schema.js"]);
    expect(source).toContain("import type {");
    expect(source).toContain("encodeCanonicalJsonValueV1");
    expect(source).not.toContain("localeCompare");
    for (const forbidden of [
      "node:", "crypto.subtle", "fetch(", "readFile", "writeFile", "process.env",
      "Date.now", "Math.random", "eval(", "new Function", "function/domain",
    ]) expect(source).not.toContain(forbidden);
  });
});
