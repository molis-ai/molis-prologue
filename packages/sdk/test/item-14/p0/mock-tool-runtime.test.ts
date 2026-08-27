import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
import { fingerprintPolicyTarget } from "../../../src/policy/core/index.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createAskUserBuiltin } from "../../../src/tool/adapters/builtin/ask-user.js";
import { createReadFileBuiltin } from "../../../src/tool/adapters/builtin/read-file.js";
import { createRunCommandBuiltin } from "../../../src/tool/adapters/builtin/run-command.js";
import { createSearchFilesBuiltin } from "../../../src/tool/adapters/builtin/search-files.js";
import { createWebFetchBuiltin } from "../../../src/tool/adapters/builtin/web-fetch.js";
import { createWriteFileBuiltin } from "../../../src/tool/adapters/builtin/write-file.js";
import { bindMockToolRuntimeV1 } from "../../../src/testing/mock-tool-runtime.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation:
    | "bind"
    | "bind-ok"
    | "missing-fetch"
    | "missing-write"
    | "missing-commands"
    | "missing-execute";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-020" | "FX-ITEM-14-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/mock-tool-runtime.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/testing/mock-tool-runtime.ts", import.meta.url),
  "utf8",
);
const NINE_A = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-009-A.md",
    import.meta.url,
  ),
  "utf8",
);
const NINE_B = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-009-B.md",
    import.meta.url,
  ),
  "utf8",
);
const TWELVE_FIVE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md",
    import.meta.url,
  ),
  "utf8",
);
const THIRTEEN_FIVE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005.md",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "extra-origin",
  "extra-grant",
  "extra-host",
  "missing-fetch",
  "missing-write",
]);
const LEFTOVER = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-14/mock-tool-runtime-run-command.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;

const LEFTOVER_IDS = Object.freeze([
  "bind-ok-run-command",
  "extra-shell",
  "missing-commands",
  "missing-execute",
]);
const KIT_KEYS = Object.freeze([
  "readFile",
  "searchFiles",
  "writeFile",
  "askUser",
  "webFetch",
  "runCommand",
]);
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ROOT = Object.freeze({
  kind: "authorized-root" as const,
  id: "root:item14-read",
  revision: 1,
});
const RECEIPT = Object.freeze({
  kind: "policy-receipt" as const,
  id: "receipt:item14-read",
  revision: 1,
});
const LEASE = Object.freeze({
  kind: "sandbox-lease" as const,
  id: "lease:item14-read",
  revision: 1,
});
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const PATH_REF = Object.freeze({
  kind: "opaque-path" as const,
  id: "path:notes.txt",
  revision: 1,
});
const OPERATION_REF = Object.freeze({
  kind: "operation" as const,
  id: "op:item14-write",
  revision: 1,
});
const PROPOSAL_REF = Object.freeze({
  kind: "patch-proposal" as const,
  id: "proposal:item14-write",
  revision: 1,
});

function makeFiles() {
  return {
    async list() {
      return Object.freeze({
        schemaVersion: 1,
        items: Object.freeze([]),
        nextCursor: null,
        exhausted: true,
        scannedFileCount: 0,
        scannedByteCount: 0,
      });
    },
    async find() {
      return Object.freeze({
        schemaVersion: 1,
        items: Object.freeze([]),
        nextCursor: null,
        exhausted: true,
        scannedFileCount: 0,
        scannedByteCount: 0,
      });
    },
    async grep() {
      return Object.freeze({
        schemaVersion: 1,
        items: Object.freeze([]),
        nextCursor: null,
        exhausted: true,
        scannedFileCount: 0,
        scannedByteCount: 0,
      });
    },
    async readText() {
      return Object.freeze({
        kind: "text" as const,
        schemaVersion: 1 as const,
        path: Object.freeze({
          schemaVersion: 1 as const,
          ref: Object.freeze({ kind: "opaque-path" as const, id: "path:alpha.txt", revision: 1 }),
          rootRef: ROOT,
          grantRevision: 1,
          kind: "file" as const,
          sizeClass: "bounded" as const,
          mtimeMs: 1,
          identityFingerprint: DIGEST,
          safeRelativeDisplay: "alpha.txt",
        }),
        text: "hello",
        byteLength: 5,
        truncated: false as const,
      });
    },
    async preparePatch() {
      return Object.freeze({
        schemaVersion: 1 as const,
        snapshotVersion: "patch-proposal-v1" as const,
        ref: PROPOSAL_REF,
        rootRef: ROOT,
        operationRef: OPERATION_REF,
        baseFingerprint: OTHER,
        textHash: DIGEST,
        textLength: 4,
        status: "held" as const,
      });
    },
    async commitPatch() {
      return Object.freeze({
        schemaVersion: 1 as const,
        classification: "succeeded" as const,
        proposalRef: PROPOSAL_REF,
        snapshotRef: null,
        writeCount: 1 as const,
      });
    },
  };
}

function makePending() {
  return {
    async persistOpenPending(input: unknown) {
      return persistOpenPendingV1(input);
    },
  };
}

function makeWeb() {
  return {
    async fetch(input: unknown) {
      expect(Object.keys(input as object)).toEqual(["url"]);
      return Object.freeze({
        schemaVersion: 1 as const,
        classification: "inert" as const,
        mime: "text/plain",
      });
    },
  };
}

function makeCommands() {
  return {
    async execute() {
      return Object.freeze({
        schemaVersion: 1 as const,
        classification: "succeeded" as const,
        exitCode: 0,
        spawnCount: 1 as const,
        observedBytes: 0,
        retainedBytes: 0,
      });
    },
    async cancel(): Promise<never> {
      throw Object.assign(new Error("COMMAND_NOT_FOUND"), {
        name: "CommandError",
        code: "COMMAND_NOT_FOUND",
        retry: "never",
        recovery: "none",
        operation: "cancel",
      });
    },
  };
}

function legalExecute() {
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: Object.freeze({ kind: "session" as const, id: "session:item14-run", revision: 1 }),
    operationRef: Object.freeze({ kind: "operation" as const, id: "op:item14-run", revision: 1 }),
    rootRef: ROOT,
    intent: Object.freeze({
      kind: "execute-program" as const,
      spec: Object.freeze({
        executable: Object.freeze({ basename: "true" }),
        argv: Object.freeze([]),
        cwdRef: Object.freeze({
          schemaVersion: 1 as const,
          ref: Object.freeze({ kind: "opaque-path" as const, id: "path:workspace", revision: 1 }),
          rootRef: ROOT,
          grantRevision: 1,
          kind: "directory" as const,
          sizeClass: "empty" as const,
          mtimeMs: null,
          identityFingerprint: DIGEST,
          safeRelativeDisplay: "workspace",
        }),
        env: Object.freeze({}),
        timeoutMs: 1000,
        outputLimitBytes: 1024,
      }),
    }),
    effectRef: Object.freeze({ kind: "effect" as const, id: "effect:item14-run", revision: 1 }),
    policyReceiptRef: Object.freeze({
      kind: "policy-receipt" as const,
      id: "policy:item14-run",
      revision: 1,
    }),
    sandboxLeaseRef: Object.freeze({
      kind: "sandbox-lease" as const,
      id: "lease:item14-run",
      revision: 1,
    }),
    dispatchFenceRef: Object.freeze({
      kind: "dispatch-fence" as const,
      id: "fence:item14-run",
      revision: 1,
    }),
    canonicalInputHash: DIGEST,
    idempotencyKey: "cmd-item14-run",
  });
}

function bindKit(files: object, pending: object, web: object, commands: object = makeCommands()) {
  return bindMockToolRuntimeV1({
    schemaVersion: 1,
    files,
    pending,
    web,
    commands,
  });
}

function readInvoke(row: FixtureCase) {
  const segments = Array.isArray(row.input.segments)
    ? (row.input.segments as readonly string[])
    : ["alpha.txt"];
  return Object.freeze({
    schemaVersion: 1,
    rootRef: ROOT,
    relativeSegments: segments,
    targetFingerprint: fingerprintPolicyTarget({
      kind: "path",
      rootRef: ROOT,
      relativeSegments: segments,
    }),
    policyReceiptRef: RECEIPT,
    sandboxLeaseRef: LEASE,
    byteBudget: row.input.byteBudget ?? 1048576,
  });
}

function writeInvoke() {
  return Object.freeze({
    prepare: Object.freeze({
      schemaVersion: 1,
      rootRef: ROOT,
      targetRef: Object.freeze({
        schemaVersion: 1 as const,
        ref: PATH_REF,
        rootRef: ROOT,
        grantRevision: 1,
        kind: "file" as const,
        sizeClass: "empty" as const,
        mtimeMs: null,
        identityFingerprint: DIGEST,
        safeRelativeDisplay: "notes.txt",
      }),
      baseFingerprint: OTHER,
      patch: Object.freeze({
        schemaVersion: 1 as const,
        grammar: "replace-text-v1" as const,
        text: "next",
      }),
      operationRef: OPERATION_REF,
      idempotencyKey: "patch-item14-write",
    }),
    commit: Object.freeze({
      schemaVersion: 1,
      proposalRef: PROPOSAL_REF,
      expectedProposalRevision: 1,
      expectedTargetFingerprint: DIGEST,
      effectRef: Object.freeze({ kind: "effect" as const, id: "effect:item14-write", revision: 1 }),
      authorizationGrantRef: Object.freeze({
        kind: "authorization-grant" as const,
        id: "grant:item14-write",
        revision: 1,
      }),
      policyReceiptRef: Object.freeze({
        kind: "policy-receipt" as const,
        id: "policy:item14-write",
        revision: 1,
      }),
      sandboxLeaseRef: Object.freeze({
        kind: "sandbox-lease" as const,
        id: "lease:item14-write",
        revision: 1,
      }),
      dispatchFenceRef: Object.freeze({
        kind: "dispatch-fence" as const,
        id: "fence:item14-write",
        revision: 1,
      }),
      checkpointRef: Object.freeze({
        kind: "checkpoint" as const,
        id: "checkpoint:item14-write",
        revision: 1,
      }),
      secretScanDecisionRef: Object.freeze({
        kind: "secret-scan-decision" as const,
        id: "secret:item14-write",
        revision: 1,
      }),
    }),
  });
}

describe("WO-ITEM-14-009 leftover bindMockToolRuntimeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "bind") {
      const result = bindMockToolRuntimeV1(row.input);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }

    const files = makeFiles();
    const pending = makePending();
    const web = makeWeb();
    if (row.operation === "missing-fetch") {
      const result = bindKit(files, pending, {});
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      return;
    }
    if (row.operation === "missing-write") {
      const readOnly = {
        list: files.list,
        find: files.find,
        grep: files.grep,
        readText: files.readText,
      };
      const result = bindKit(readOnly, pending, web);
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      return;
    }

    const bound = bindKit(files, pending, web);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.isFrozen(bound.value)).toBe(true);
    expect(Object.keys(bound.value)).toEqual([...KIT_KEYS]);
    expect(bound.value.readFile.builtinId).toBe("read-file");
    expect(bound.value.searchFiles.builtinId).toBe("search-files");
    expect(bound.value.writeFile.builtinId).toBe("write-file");
    expect(bound.value.askUser.builtinId).toBe("ask-user");
    expect(bound.value.webFetch.builtinId).toBe("web-fetch");
    expect(bound.value.runCommand.builtinId).toBe("run-command");

    const otherFiles = makeFiles();
    const standaloneRead = createReadFileBuiltin({ files: otherFiles });
    const readInput = readInvoke(row);
    expect(await bound.value.readFile.invoke(readInput)).toEqual(
      await standaloneRead.invoke(readInput),
    );

    const standaloneSearch = createSearchFilesBuiltin({ files: makeFiles() });
    const emptySegments = Object.freeze([] as const);
    const searchInput = Object.freeze({
      mode: "list",
      schemaVersion: 1,
      rootRef: ROOT,
      relativeSegments: emptySegments,
      targetFingerprint: fingerprintPolicyTarget({
        kind: "path",
        rootRef: ROOT,
        relativeSegments: emptySegments,
      }),
      policyReceiptRef: RECEIPT,
      sandboxLeaseRef: LEASE,
      limit: 16,
      byteBudget: 65536,
      cursor: null,
    });
    expect(await bound.value.searchFiles.invoke(searchInput)).toEqual(
      await standaloneSearch.invoke(searchInput),
    );

    const standaloneWrite = createWriteFileBuiltin({ files: makeFiles() });
    expect(await bound.value.writeFile.invoke(writeInvoke())).toEqual(
      await standaloneWrite.invoke(writeInvoke()),
    );

    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const otherStore = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const standaloneAsk = createAskUserBuiltin({ pending: makePending() });
    const askInput = Object.freeze({
      store,
      runtimeOwner: OWNER,
      record: Object.freeze({
        schemaVersion: 1,
        ref: { kind: "pending", id: "pending-text", revision: 1 },
        sessionRef: { kind: "session", id: "session-1", revision: 1 },
        operationRef: { kind: "operation", id: "operation-1", revision: 1 },
        state: "open",
        kind: "text",
        safePromptSummary: "ask text",
        expiresAt: "2026-08-13T00:00:00.000Z",
        textMaxUtf8Bytes: 64,
      }),
      idempotencyKey: "ask-1",
    });
    const askOther = Object.freeze({
      ...askInput,
      store: otherStore,
    });
    expect(await bound.value.askUser.invoke(askInput)).toEqual(
      await standaloneAsk.invoke(askOther),
    );

    const standaloneFetch = createWebFetchBuiltin({ web: makeWeb() });
    const fetchInput = Object.freeze({
      url: typeof row.input.url === "string" ? row.input.url : "https://example.invalid/page",
    });
    expect(await bound.value.webFetch.invoke(fetchInput)).toEqual(
      await standaloneFetch.invoke(fetchInput),
    );

    const standaloneRun = createRunCommandBuiltin({ commands: makeCommands() });
    const executeInput = Object.freeze({ execute: legalExecute() });
    expect(await bound.value.runCommand.invoke(executeInput)).toEqual(
      await standaloneRun.invoke(executeInput),
    );
  });

  it("rejects accessor, Date, title, non-Object.prototype, and missing bags", () => {
    const files = makeFiles();
    const pending = makePending();
    const web = makeWeb();
    const commands = makeCommands();
    const accessor = {
      schemaVersion: 1,
      files,
      pending,
      web,
      commands,
    };
    Object.defineProperty(accessor, "schemaVersion", {
      enumerable: true,
      get(): number {
        return 1;
      },
    });
    class InputClass {
      schemaVersion = 1;
      files = files;
      pending = pending;
      web = web;
      commands = commands;
    }
    const nullPrototype = Object.assign(Object.create(null) as Record<string, unknown>, {
      schemaVersion: 1,
      files,
      pending,
      web,
      commands,
    });
    const symbol = {
      schemaVersion: 1,
      files,
      pending,
      web,
      commands,
    };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const exploding = new Proxy(
      { schemaVersion: 1, files, pending, web, commands },
      {
        ownKeys(): never {
          throw new Error("raw-proxy-canary");
        },
      },
    );
    for (const input of [
      accessor,
      new InputClass(),
      nullPrototype,
      symbol,
      exploding,
      { schemaVersion: 1, files, pending, web, commands, title: "mock" },
      { schemaVersion: 1, files, pending, web, commands, Date: 1 },
      { schemaVersion: 1, files, pending, web, commands, list: true },
      { schemaVersion: 1, files, pending, web, commands, shell: "/bin/sh" },
      { schemaVersion: 2, files, pending, web, commands },
      { schemaVersion: 1, files, pending, web },
      { schemaVersion: 1, files, pending },
      { schemaVersion: 1, files, pending, web: new Date(), commands },
      { schemaVersion: 1, files: [], pending, web, commands },
      null,
      [],
      1,
    ]) {
      expect(bindMockToolRuntimeV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("source calls shipped factories and does not rewrite invoke", () => {
    expect(SOURCE).toContain("createReadFileBuiltin");
    expect(SOURCE).toContain("createSearchFilesBuiltin");
    expect(SOURCE).toContain("createWriteFileBuiltin");
    expect(SOURCE).toContain("createAskUserBuiltin");
    expect(SOURCE).toContain("createWebFetchBuiltin");
    expect(SOURCE).toContain("createRunCommandBuiltin");
    expect(SOURCE).not.toContain("parseInvoke");
    expect(SOURCE).not.toContain("readFileReadPort");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("FX-ITEM-14-001");
    expect(SOURCE).not.toContain("FX-ITEM-14-003");
    expect(SOURCE).not.toContain("FX-ITEM-14-004");
    expect(SOURCE).not.toContain("FX-ITEM-14-005");
    expect(SOURCE).not.toContain("009-C");
    expect(SOURCE).not.toContain("createEditFile");
    expect(SOURCE).not.toContain("createScriptBuiltin");
    expect(NINE_A).toMatch(/\| 设计状态 \| `ready` \|/);
    expect(NINE_A).toMatch(/\| 执行状态 \| `done` \|/);
    expect(NINE_B).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(NINE_B).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(THIRTEEN_FIVE).toMatch(/\| 设计状态 \| `ready` \|/);
    expect(THIRTEEN_FIVE).toMatch(/\| 执行状态 \| `done` \|/);
  });
});

describe("FX-ITEM-14-023 leftover run-command bind", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(LEFTOVER)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(LEFTOVER.schemaVersion).toBe(1);
    expect(LEFTOVER.fixtureId).toBe("FX-ITEM-14-023");
    expect(LEFTOVER.contractVersion).toBe(1);
    expect(LEFTOVER.cases.map((row) => row.id)).toEqual([...LEFTOVER_IDS]);
  });

  it.each(LEFTOVER.cases)("$id", async (row) => {
    const files = makeFiles();
    const pending = makePending();
    const web = makeWeb();
    const commands = makeCommands();
    if (row.operation === "bind") {
      const result = bindMockToolRuntimeV1({
        schemaVersion: 1,
        files,
        pending,
        web,
        commands,
        ...row.input,
      });
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      return;
    }
    if (row.operation === "missing-commands") {
      const result = bindMockToolRuntimeV1({
        schemaVersion: 1,
        files,
        pending,
        web,
      });
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      return;
    }
    if (row.operation === "missing-execute") {
      const result = bindKit(files, pending, web, { cancel: commands.cancel.bind(commands) });
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      return;
    }
    const bound = bindKit(files, pending, web, commands);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.keys(bound.value)).toEqual([...KIT_KEYS]);
    const standalone = createRunCommandBuiltin({ commands: makeCommands() });
    const executeInput = Object.freeze({ execute: legalExecute() });
    expect(await bound.value.runCommand.invoke(executeInput)).toEqual(
      await standalone.invoke(executeInput),
    );
  });
});
