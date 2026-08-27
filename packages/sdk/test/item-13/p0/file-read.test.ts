import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  parseFindFilesInput,
  parseGrepFilesInput,
  parseListFilesInput,
  parseReadTextInput,
} from "../../../src/agent/adapters/file-port-input.js";
import type {
  FileReadError,
  FileReadOperation,
  FindFilesInput,
  GrepFilesInput,
  ListFilesInput,
  OpaquePathRef,
  ReadTextInput,
} from "../../../src/agent/core/ports/file-port.js";
import { createTauriFileReadPort } from "../../../src/host/tauri/files.js";
import { fingerprintPolicyTarget } from "../../../src/policy/core/index.js";

const ROOT = Object.freeze({ kind: "authorized-root" as const, id: "root:item13-file", revision: 1 });
const RECEIPT = Object.freeze({ kind: "policy-receipt" as const, id: "receipt:item13-file", revision: 1 });
const LEASE = Object.freeze({ kind: "sandbox-lease" as const, id: "lease:item13-file", revision: 1 });
const PARSER_SOURCE = readFileSync(new URL("../../../src/agent/adapters/file-port-input.ts", import.meta.url), "utf8");
const PORT_SOURCE = readFileSync(new URL("../../../src/agent/core/ports/file-port.ts", import.meta.url), "utf8");
const FILES_SOURCE = readFileSync(new URL("../../../src/host/tauri/files.ts", import.meta.url), "utf8");
const HOST_CONTRACT = readFileSync(new URL("../../../src/host/contract.ts", import.meta.url), "utf8");
const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/file-tree.v1.bundle.json", import.meta.url), "utf8"),
) as { fixtureId: string; cases: readonly { id: string }[] };

function digestFor(segments: readonly string[]): `sha256:${string}` {
  return fingerprintPolicyTarget({ kind: "path", rootRef: ROOT, relativeSegments: segments });
}

function listInput(overrides: Partial<ListFilesInput> = {}): ListFilesInput {
  const relativeSegments = overrides.relativeSegments ?? [];
  return {
    schemaVersion: 1,
    rootRef: ROOT,
    relativeSegments,
    targetFingerprint: overrides.targetFingerprint ?? digestFor(relativeSegments),
    policyReceiptRef: RECEIPT,
    sandboxLeaseRef: LEASE,
    limit: 16,
    byteBudget: 65_536,
    cursor: null,
    ...overrides,
  };
}

function findInput(pattern = "notes"): FindFilesInput {
  const relativeSegments: readonly string[] = [];
  return {
    schemaVersion: 1,
    rootRef: ROOT,
    relativeSegments,
    targetFingerprint: digestFor(relativeSegments),
    policyReceiptRef: RECEIPT,
    sandboxLeaseRef: LEASE,
    query: { grammar: "literal-utf8-v1", pattern },
    limit: 200,
    byteBudget: 8_388_608,
    cursor: null,
  };
}

function grepInput(pattern = "needle"): GrepFilesInput {
  return { ...findInput(pattern) };
}

function readInput(segments: readonly string[] = ["alpha.txt"]): ReadTextInput {
  return {
    schemaVersion: 1,
    rootRef: ROOT,
    relativeSegments: segments,
    targetFingerprint: digestFor(segments),
    policyReceiptRef: RECEIPT,
    sandboxLeaseRef: LEASE,
    byteBudget: 1_048_576,
  };
}

function opaquePath(display: string): OpaquePathRef {
  return {
    schemaVersion: 1,
    ref: { kind: "opaque-path", id: `path:${display.replaceAll("/", ".")}`, revision: 1 },
    rootRef: ROOT,
    grantRevision: 1,
    kind: display.includes(".") ? "file" : "directory",
    sizeClass: "bounded",
    mtimeMs: 1,
    identityFingerprint: `sha256:${"a".repeat(64)}`,
    safeRelativeDisplay: display,
  };
}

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

function instrumentedPort(pageItems: readonly string[] = ["alpha.txt", "beta.txt"]) {
  const counts = { fileList: 0, fileFind: 0, fileGrep: 0, fileReadText: 0 };
  const port = createTauriFileReadPort(Object.freeze({
    getBridge() {
      return Object.freeze({
        async fileList() {
          counts.fileList += 1;
          return Object.freeze({
            schemaVersion: 1,
            items: Object.freeze(pageItems.map((display) => Object.freeze(opaquePath(display)))),
            nextCursor: null,
            exhausted: true,
            scannedFileCount: pageItems.length,
            scannedByteCount: 20,
          });
        },
        async fileFind() {
          counts.fileFind += 1;
          return Object.freeze({
            schemaVersion: 1,
            items: Object.freeze([Object.freeze(opaquePath("notes/readme.txt"))]),
            nextCursor: null,
            exhausted: true,
            scannedFileCount: 1,
            scannedByteCount: 8,
          });
        },
        async fileGrep() {
          counts.fileGrep += 1;
          return Object.freeze({
            schemaVersion: 1,
            items: Object.freeze([Object.freeze({
              schemaVersion: 1,
              path: Object.freeze(opaquePath("alpha.txt")),
              line: 2,
              column: 1,
              excerpt: "needle here",
            })]),
            nextCursor: null,
            exhausted: true,
            scannedFileCount: 2,
            scannedByteCount: 40,
          });
        },
        async fileReadText() {
          counts.fileReadText += 1;
          return Object.freeze({
            kind: "text",
            schemaVersion: 1,
            path: Object.freeze(opaquePath("alpha.txt")),
            text: "alpha line one\nneedle here\n",
            byteLength: 27,
            truncated: false,
          });
        },
      });
    },
  }));
  return Object.freeze({ port, counts: () => Object.freeze({ ...counts }) });
}

async function expectFileInputInvalid(
  operation: FileReadOperation,
  run: (port: ReturnType<typeof createTauriFileReadPort>) => Promise<unknown>,
): Promise<void> {
  const { port, counts } = instrumentedPort();
  const caught = await run(port).catch((error: unknown) => error) as FileReadError;
  expect(caught).toMatchObject({
    code: "FILE_INPUT_INVALID",
    operation,
    retry: "never",
    recovery: "fix_input",
  });
  expect(caught.stack).toBeUndefined();
  expect(JSON.stringify(caught)).not.toContain("secret");
  expect(JSON.stringify(caught)).not.toContain("/Users");
  expect(counts()).toEqual({ fileList: 0, fileFind: 0, fileGrep: 0, fileReadText: 0 });
}

describe("ITEM-13 bounded file-read parser and factory", () => {
  it("loads FX-ITEM-13-002 and keeps PrologueHost file-free", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-002");
    expect(FIXTURE.cases.map((entry) => entry.id)).toEqual([
      "LIST-ROOT-STABLE", "FIND-DISPLAY", "GREP-CONTENT-ONLY", "READ-TEXT",
    ]);
    expect(HOST_CONTRACT).not.toMatch(/readonly file\b/);
    expect(HOST_CONTRACT).not.toContain("createTauriFileReadPort");
    expect(PORT_SOURCE).not.toContain("function preparePatch");
    expect(FILES_SOURCE).not.toContain("preparePatch");
    expect(FILES_SOURCE).not.toContain("commitPatch");
    expect(PARSER_SOURCE).toContain("fingerprintPolicyTarget");
    expect(PARSER_SOURCE).toContain("Object.getOwnPropertyDescriptor");
  });

  it("accepts canonical inputs as detached frozen copies", () => {
    const list = listInput();
    const parsedList = parseListFilesInput(list);
    expect(parsedList).toEqual(list);
    expect(parsedList).not.toBe(list);
    expect(parsedList?.relativeSegments).not.toBe(list.relativeSegments);
    assertDeepFrozen(parsedList);

    const find = findInput();
    const parsedFind = parseFindFilesInput(find);
    expect(parsedFind).toEqual(find);
    expect(parsedFind?.query).not.toBe(find.query);
    assertDeepFrozen(parsedFind);

    const grep = grepInput();
    expect(parseGrepFilesInput(grep)).toEqual(grep);
    const read = readInput();
    const parsedRead = parseReadTextInput(read);
    expect(parsedRead).toEqual(read);
    expect(parsedRead?.relativeSegments).not.toBe(read.relativeSegments);
    assertDeepFrozen(parsedRead);
  });

  it("accepts a throwing Array get trap without reading it", () => {
    const segments = throwingGetArray(["alpha.txt"]);
    const parsed = parseReadTextInput({
      ...readInput(),
      relativeSegments: segments.proxy,
      targetFingerprint: digestFor(["alpha.txt"]),
    });
    expect(parsed?.relativeSegments).toEqual(["alpha.txt"]);
    expect(segments.getCalls()).toBe(0);
  });

  it("rejects extra keys, empty-start expectedFingerprint, bad lease, and fingerprint drift without Host I/O", async () => {
    expect(parseListFilesInput({ ...listInput(), extra: true })).toBeUndefined();
    expect(parseListFilesInput({ ...listInput(), query: { grammar: "literal-utf8-v1", pattern: "x" } })).toBeUndefined();
    expect(parseReadTextInput({ ...readInput(), cursor: null })).toBeUndefined();
    expect(parseReadTextInput({ ...readInput(), limit: 1 })).toBeUndefined();
    expect(parseListFilesInput({ ...listInput(), expectedFingerprint: digestFor(["alpha.txt"]) })).toBeUndefined();
    expect(parseListFilesInput({
      ...listInput(),
      sandboxLeaseRef: { kind: "policy-receipt", id: "lease:wrong", revision: 1 },
    })).toBeUndefined();
    expect(parseListFilesInput({
      ...listInput(),
      targetFingerprint: `sha256:${"b".repeat(64)}`,
    })).toBeUndefined();
    await expectFileInputInvalid("list", (port) => port.list({ ...listInput(), extra: true } as never));
    await expectFileInputInvalid("find", (port) => port.find({ ...findInput(), grammar: "regex" } as never));
    await expectFileInputInvalid("readText", (port) => port.readText({ ...readInput(), relativeSegments: [] }));
  });

  it("returns frozen pages and text from the four typed methods", async () => {
    const { port, counts } = instrumentedPort(FIXTURE.cases[0] ? ["alpha.txt", "beta.txt", "notes", "zeta.md"] : []);
    const listed = await port.list(listInput());
    expect(listed.items.map((item) => item.safeRelativeDisplay)).toEqual(["alpha.txt", "beta.txt", "notes", "zeta.md"]);
    expect(listed.exhausted).toBe(true);
    expect(listed.nextCursor).toBeNull();
    assertDeepFrozen(listed);
    const found = await port.find(findInput());
    expect(found.items[0]?.safeRelativeDisplay).toBe("notes/readme.txt");
    const grepped = await port.grep(grepInput());
    expect(grepped.items[0]?.excerpt).toBe("needle here");
    expect(grepped.items[0]?.line).toBe(2);
    const text = await port.readText(readInput());
    expect(text).toMatchObject({ kind: "text", truncated: false, text: "alpha line one\nneedle here\n" });
    expect(counts()).toEqual({ fileList: 1, fileFind: 1, fileGrep: 1, fileReadText: 1 });
  });

  it("maps policy denial without leaking paths and never implements patch", async () => {
    const port = createTauriFileReadPort(Object.freeze({
      getBridge() {
        return Object.freeze({
          async fileList() {
            throw Object.freeze(Object.assign(new Error("FILE_POLICY_DENIED"), {
              name: "FileReadError",
              code: "FILE_POLICY_DENIED",
              retry: "never",
              recovery: "none",
              operation: "list",
            }));
          },
          async fileFind() { throw new Error("/Users/secret/path"); },
          async fileGrep() { throw new Error("/Users/secret/path"); },
          async fileReadText() { throw new Error("/Users/secret/path"); },
        });
      },
    }));
    const error = await port.list(listInput()).catch((caught: unknown) => caught) as FileReadError;
    expect(error.code).toBe("ROOT_NATIVE_PICKER_UNAVAILABLE");
    expect(JSON.stringify(error)).not.toContain("/Users");
    expect(Object.getOwnPropertyNames(port)).toEqual(["list", "find", "grep", "readText"]);
  });
});
