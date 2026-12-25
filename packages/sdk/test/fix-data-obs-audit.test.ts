import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { createEvidenceLedger, createMemoryStore, createSourceRegistry } from "./support/owners.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createAuditProjection,
  
  type ModelEvent,
  type PolicyRule,
  type PrologueError,
  type UiAction,
  type UiSurface,
} from "../src/index.js";
import {
  createDataSourceRegistry,
  createEventLog,
  emitCard,
  exportCollection,
  exportMemories,
  prepareMutation,
  runMutation,
} from "../src/experimental.js";
import { createNodeHost } from "../src/node.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import type { LogHandle } from "../src/host/core/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { createCollectionRegistry, migrateCollection } from "../src/app-data/core/index.js";
import { createArtifactRegistry, type StoredArtifact } from "../src/artifact/core/index.js";
import type { DataSourceDriver } from "../src/data-source/core/index.js";
import { createModelResponses, createUsageLedger } from "../src/model/core/index.js";
import { redactDriverError } from "../src/data-source/core/registry.js";
import { assertReadOnlyStatement, pragmaWrites, skeletonOf, withStatementWrites } from "../src/data-source/core/statement.js";
import { redactAuditEntry } from "../src/observability/core/index.js";
import { actPicture, redactSurfaceError } from "../src/ui-control/core/surface.js";
import {
  chunkText,
  
  createWebSearchAdapterRegistry,
  createWebSearchSurface,
  ingest,
} from "../src/source/core/index.js";
import { TAVILY } from "../src/source/plugin/tavily.js";
import {  type MemoryRowStore, type MemoryStoredRow } from "../src/memory/core/index.js";
import { createMemoryAccess } from "../src/memory/core/access.js";
import { compileMemoryPolicy } from "../src/memory/core/policy.js";
import { MemoryManagement } from "../src/memory/core/management.js";
import { MemoryMutations } from "../src/memory/core/memory-mutations.js";
import { MemoryReads } from "../src/memory/core/memory-read.js";
import { MemoryRecords } from "../src/memory/core/memory-storage.js";
import { encodeMemoryOwner, MEMORY_ROW_SHAPE } from "../src/memory/core/memory-record.js";
import { RecallWindow } from "../src/memory/core/recall-reader.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.audit", appVersion: "0.1.0" };
const IDENTITY = { app: APP, ownerSubjectId: "owner-1", runtimeInstanceId: "rt-1" };
const ALLOW_SURFACE: readonly PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "surface" } }];
const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
const FAKE_JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
const FAKE_GH_PAT = "github_pat_11ABCDEFG0123456789012_abcdefghijklmnopqrstuvwxyz0123456789ABCDEF";
const FAKE_PEM = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7\n-----END PRIVATE KEY-----";

async function expectErrorCode(run: () => Promise<unknown>, code: string): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    const err = error as PrologueError;
    expect(err.code).toBe(code);
    return err;
  }
  throw new Error(`Expected error ${code} but promise fulfilled`);
}

function expectSyncErrorCode(run: () => unknown, code: string): PrologueError {
  try {
    run();
  } catch (error) {
    const err = error as PrologueError;
    expect(err.code).toBe(code);
    return err;
  }
  throw new Error(`Expected sync error ${code} but call succeeded`);
}

describe("P0-08: 脱敏统一收口（data-source / ui-control / observability）", () => {
  it("redactDriverError 与 DataSourceRegistry.probe 脱敏 Bearer / JWT / API Key / PEM / UNC / file:// 且保留连接串占位", async () => {
    const raw = `postgres://alice:s3cr3t@db.internal:5432 failed: Bearer ${FAKE_JWT} key=sk-live-abcdef1234567890123456 file:///etc/shadow \\\\fileserver\\share\\db\n    at secretFn (/Users/alice/app.ts:9)`;
    const clean = redactDriverError(raw);
    expect(clean).toContain("[redacted connection]");
    expect(clean).not.toContain("s3cr3t");
    expect(clean).not.toContain(FAKE_JWT);
    expect(clean).not.toContain("sk-live-abcdef");
    expect(clean).not.toContain("/etc/shadow");
    expect(clean).not.toContain("fileserver");
    expect(clean).not.toContain("at secretFn");

    let next = 0;
    const registry = createDataSourceRegistry(() => `ds-${++next}`);
    const driver: DataSourceDriver = {
      name: "pg",
      capabilities: () => ({ dialect: "postgres", read: true, write: false }),
      probe: async () => ({
        state: "unreachable",
        why: `auth failed: Bearer ${FAKE_JWT} at /Users/alice/secret.key`,
      }),
      describe: async () => [],
    };
    const src = registry.register(
      { id: "pg", driver: "pg", dialect: "postgres", wants: { read: true, write: false } },
      driver,
    );
    const probed = await registry.probe(src.ref);
    expect(probed.state).toBe("unreachable");
    if (probed.state !== "reachable") {
      expect(probed.why).not.toContain(FAKE_JWT);
      expect(probed.why).not.toContain("/Users/alice");
    }
  });

  it("runMutation 构造 EFFECT_RECONCILE_REQUIRED 前先脱敏，链上错误不泄密", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "allow", kinds: ["external_send"] }],
    });
    try {
      let next = 0;
      const registry = createDataSourceRegistry(() => `ds-${++next}`);
      const driver: DataSourceDriver = {
        name: "pg",
        capabilities: () => ({ dialect: "postgres", read: true, write: true }),
        probe: async () => ({ state: "reachable" }),
        describe: async () => [{ name: "orders", columns: [{ name: "id", type: "INT", nullable: false }] }],
        mutate: async () => {
          throw new Error(`network lost: Bearer ${FAKE_JWT} ${FAKE_PEM} /Users/alice/db.sock`);
        },
      };
      const source = registry.register(
        { id: "orders-db", driver: "pg", dialect: "postgres", wants: { read: true, write: true } },
        driver,
      );
      const snapshot = await registry.inspect({ ref: source.ref });
      const now = await runtime.readClock();
      const deps = { registry, chain: effectOwner(runtime), store: runtime.resources };
      const proposal = await prepareMutation(
        deps,
        {
          ref: source.ref,
          fingerprint: snapshot.fingerprint,
          statement: "UPDATE orders SET id = $1 WHERE id = $2",
          params: [2, 1],
          maxRows: 1,
        },
        now,
      );
      const receipt = await runMutation(deps, proposal.effect.ref);
      expect(receipt.state).toBe("reconcile-required");
      expect(receipt.why).not.toContain(FAKE_JWT);
      expect(receipt.why).not.toContain("PRIVATE KEY");
      expect(receipt.why).not.toContain("/Users/alice");
      const chainEffect = runtime.effects.get(proposal.effect.ref);
      const serialized = JSON.stringify(chainEffect);
      expect(serialized).not.toContain(FAKE_JWT);
      expect(serialized).not.toContain("PRIVATE KEY");
      expect(serialized).not.toContain("/Users/alice");
    } finally {
      await runtime.shutdown();
    }
  });

  it("redactSurfaceError 脱敏 Bearer / API Key / JWT / PEM / file:// / UNC 路径", () => {
    const raw = `click failed on https://app.example.com/x?token=secret Bearer ${FAKE_JWT} ${FAKE_GH_PAT} file:///Users/alice/a.txt \\\\corp\\share\\b\n    at drv (/Users/alice/d.ts:1)`;
    const clean = redactSurfaceError(raw);
    expect(clean).toContain("https://app.example.com/x[redacted query]");
    expect(clean).not.toContain("secret");
    expect(clean).not.toContain(FAKE_JWT);
    expect(clean).not.toContain("github_pat_");
    expect(clean).not.toContain("/Users/alice");
    expect(clean).not.toContain("corp");
    expect(clean).not.toContain("at drv");
  });

  it("audit.ts 先全量脱敏再按 200 字截断，跨边界 JWT / github_pat_ / PEM 不漏前缀", () => {
    const recorded: { detail?: string }[] = [];
    const projection = createAuditProjection({ record: (entry) => recorded.push(entry) });
    const pad = `${"x".repeat(189)} `;
    const makeFailedEvent = (safeMessage: string): ModelEvent => ({
      type: "failed",
      error: createPrologueError("MODEL_HTTP_ERROR", safeMessage),
    });
    projection.observe(makeFailedEvent(`${pad}${FAKE_JWT}`));
    projection.observe(makeFailedEvent(`${pad}${FAKE_GH_PAT}`));
    projection.observe(makeFailedEvent(`${pad}${FAKE_PEM}`));
    for (const entry of recorded) {
      expect(entry.detail).toBeDefined();
      expect(entry.detail!.length).toBeLessThanOrEqual(220);
      expect(entry.detail).not.toContain("eyJhbGciOi");
      expect(entry.detail).not.toContain("github_pat");
      expect(entry.detail).not.toContain("BEGIN PRIV");
    }
  });
});

describe("P0-09: ui-control performSurface modelImage 走截图脱敏与体积收缩管线", () => {
  function desktopWithImage(image: Uint8Array): UiSurface {
    return {
      kind: "desktop",
      identity: async () => "win-1",
      scope: async () => "com.apple.TextEdit",
      observe: async () => new TextEncoder().encode("{}"),
      perform: async () => ({ image }),
      close: async () => undefined,
      readiness: async () => "ready",
    };
  }

  it("默认 redact 且未装脱敏器时丢弃 modelImage（零裸像素回传），动作本身仍完成", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), rules: ALLOW_SURFACE });
    try {
      const target = runtime.surfaces.attach(desktopWithImage(PNG));
      const now = await runtime.readClock();
      const obs = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: now.wallTimeMs });
      const prop = await runtime.surfaces.prepare({
        observationRef: obs.ref,
        action: { what: "pointer", x: 1, y: 2, button: "left", clicks: 1 },
        now,
        nowMs: now.wallTimeMs,
      });
      const receipt = await runtime.surfaces.perform({ effectRef: prop.effect.ref, nowMs: now.wallTimeMs });
      expect(receipt.state).toBe("completed");
      expect(receipt.actions).toBe(1);
      expect(receipt.modelImage).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  });

  it("装了 redactScreenshot 时对 perform 返回的 modelImage 执行脱敏；脱敏器抛错时丢图但不改写已完成动作", async () => {
    const redactedPng = Uint8Array.from([...PNG, 9, 9]);
    let calls = 0;
    let shouldThrow = false;
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: ALLOW_SURFACE,
      surfaces: {
        screenshots: "redact",
        redactScreenshot: async () => {
          calls += 1;
          if (shouldThrow) throw new Error("redactor failed");
          return redactedPng;
        },
      },
    });
    try {
      const target = runtime.surfaces.attach(desktopWithImage(PNG));
      const now = await runtime.readClock();
      const obs = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: now.wallTimeMs });
      const p1 = await runtime.surfaces.prepare({
        observationRef: obs.ref,
        action: { what: "pointer", x: 1, y: 2, button: "left", clicks: 1 },
        now,
        nowMs: now.wallTimeMs,
      });
      const r1 = await runtime.surfaces.perform({ effectRef: p1.effect.ref, nowMs: now.wallTimeMs });
      expect(r1.state).toBe("completed");
      expect(r1.actions).toBe(1);
      expect(calls).toBe(1);
      expect(r1.modelImage).toEqual(redactedPng);

      shouldThrow = true;
      const p2 = await runtime.surfaces.prepare({
        observationRef: obs.ref,
        action: { what: "pointer", x: 3, y: 4, button: "left", clicks: 1 },
        now,
        nowMs: now.wallTimeMs,
      });
      const r2 = await runtime.surfaces.perform({ effectRef: p2.effect.ref, nowMs: now.wallTimeMs });
      expect(r2.state).toBe("completed");
      expect(r2.actions).toBe(1);
      expect(r2.modelImage).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  });

  it("超出 maxObservationBytes 且无法缩小的 modelImage 被丢弃；actPicture(null) 报 RESOURCE_PARSE_FAILED", async () => {
    expectSyncErrorCode(() => Reflect.apply(actPicture, undefined, [null]), "RESOURCE_PARSE_FAILED");
    const huge = new Uint8Array(256);
    huge.set(PNG);
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: ALLOW_SURFACE,
      surfaces: {
        screenshots: "allow-raw",
      },
      config: { "ui-control": { observationTtlMs: 30_000, maxObservationBytes: 64 } },
    });
    try {
      const target = runtime.surfaces.attach(desktopWithImage(huge));
      const now = await runtime.readClock();
      const obs = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: now.wallTimeMs });
      const prop = await runtime.surfaces.prepare({
        observationRef: obs.ref,
        action: { what: "pointer", x: 1, y: 2, button: "left", clicks: 1 },
        now,
        nowMs: now.wallTimeMs,
      });
      const receipt = await runtime.surfaces.perform({ effectRef: prop.effect.ref, nowMs: now.wallTimeMs });
      expect(receipt.state).toBe("completed");
      expect(receipt.actions).toBe(1);
      expect(receipt.modelImage).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P0-10: ui-control upload/download 路径段规范化与防绕过", () => {
  it("拒绝含分隔符、空段、`.`、`..`、NUL 的路径段，拦截大小写与 /private/etc/shadow 变体，且防御准备后原数组被篡改", async () => {
    const seenActions: UiAction[] = [];
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), rules: ALLOW_SURFACE });
    try {
      const target = runtime.surfaces.attach({
        kind: "browser",
        identity: async () => "https://example.com/",
        scope: async () => "https://example.com",
        observe: async () => new TextEncoder().encode("<html></html>"),
        perform: async (action) => {
          seenActions.push(action);
        },
        close: async () => undefined,
        readiness: async () => "ready",
      });
      const now = await runtime.readClock();
      const obs = await runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs: now.wallTimeMs });

      for (const badSegments of [
        ["etc/shadow"],
        ["etc\\shadow"],
        ["", "etc", "shadow"],
        ["tmp", "..", "etc", "shadow"],
        [".", "etc", "shadow"],
        ["etc", "shadow\u0000.txt"],
      ]) {
        await expectErrorCode(
          () =>
            runtime.surfaces.prepare({
              observationRef: obs.ref,
              action: { what: "upload", from: badSegments },
              now,
              nowMs: now.wallTimeMs,
            }),
          "UI_ACTION_INVALID",
        );
      }

      for (const deniedSegments of [
        ["ETC", "SHADOW"],
        ["private", "etc", "shadow"],
        ["Private", "Etc", "Shadow"],
      ]) {
        await expectErrorCode(
          () =>
            runtime.surfaces.prepare({
              observationRef: obs.ref,
              action: { what: "download", to: deniedSegments },
              now,
              nowMs: now.wallTimeMs,
            }),
          "UI_ACTION_DENIED",
        );
      }

      const mutable = ["home", "alice", "report.pdf"];
      const prop = await runtime.surfaces.prepare({
        observationRef: obs.ref,
        action: { what: "upload", from: mutable },
        now,
        nowMs: now.wallTimeMs,
      });
      mutable[0] = "etc";
      mutable[1] = "shadow";
      mutable.length = 2;
      const receipt = await runtime.surfaces.perform({ effectRef: prop.effect.ref, nowMs: now.wallTimeMs });
      expect(receipt.state).toBe("completed");
      expect(seenActions[0]).toEqual({ what: "upload", from: ["home", "alice", "report.pdf"] });
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P0-12: app-data 幂等账（SHA-256 摘要、按集合分桶、并发串行、writeBatch 幂等）", () => {
  it("按集合隔离 operationId、检测 1 字节正文差异、并发同键只落盘一次且 writeBatch 尊重 operationId", async () => {
    const dir = mkdtempSync(join(tmpdir(), "appdata-audit-"));
    try {
      const host = createNodeHost({ storageRoot: dir });
      let commits = 0;
      let batchCommits = 0;
      const origCommit = host.storage.commit.bind(host.storage);
      const origCommitBatch = host.storage.commitBatch.bind(host.storage);
      vi.spyOn(host.storage, "commit").mockImplementation(async (req) => {
        commits += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
        return origCommit(req);
      });
      vi.spyOn(host.storage, "commitBatch").mockImplementation(async (reqs) => {
        batchCommits += 1;
        return origCommitBatch(reqs);
      });
      const wrappedStore = new ScopedStorage(host.storage, IDENTITY);
      const reg = createCollectionRegistry({ store: wrappedStore, mintRef });
      reg.register({ id: "alpha", shapeVersion: 1, sensitivity: "secure-body" });
      reg.register({ id: "beta", shapeVersion: 1, sensitivity: "secure-body" });
      const alpha = reg.open("alpha");
      const beta = reg.open("beta");

      // 并发同 (collection, operationId) 串行化 -> 只提交一次
      const secretA = new TextEncoder().encode("super-secret-payload-A");
      const [first, second] = await Promise.all([
        alpha.create({ id: "r1", operationId: "op-shared", header: { b: 2, a: 1 }, body: secretA }),
        alpha.create({ id: "r1", operationId: "op-shared", header: { a: 1, b: 2 }, body: new Uint8Array(secretA) }),
      ]);
      expect(commits).toBe(1);
      expect(first).toEqual(second);

      // 跨集合复用相同 operationId 不冲突
      const betaRow = await beta.create({
        id: "r1",
        operationId: "op-shared",
        header: { x: 9 },
        body: new TextEncoder().encode("different-body"),
      });
      expect(betaRow.id).toBe("r1");
      expect(commits).toBe(2);

      // 同集合同 operationId 不同正文（1 字节差异）报冲突
      await expectErrorCode(
        () =>
          alpha.create({
            id: "r1",
            operationId: "op-shared",
            header: { a: 1, b: 2 },
            body: new TextEncoder().encode("super-secret-payload-B"),
          }),
        "APPDATA_COLLECTION_CONFLICT",
      );

      // writeBatch 按项尊重 operationId：全重放零提交、混合批只提交新项、冲突零提交
      const batch1 = await alpha.writeBatch([
        { id: "b1", expectedVersion: 0, operationId: "bop-1", header: { n: 1 }, body: new TextEncoder().encode("v1") },
        { id: "b2", expectedVersion: 0, operationId: "bop-2", header: { n: 2 }, body: new TextEncoder().encode("v2") },
      ]);
      expect(batchCommits).toBe(1);
      expect(batch1.map((r) => r.id)).toEqual(["b1", "b2"]);

      const batchReplay = await alpha.writeBatch([
        { id: "b1", expectedVersion: 0, operationId: "bop-1", header: { n: 1 }, body: new TextEncoder().encode("v1") },
        { id: "b2", expectedVersion: 0, operationId: "bop-2", header: { n: 2 }, body: new TextEncoder().encode("v2") },
      ]);
      expect(batchCommits).toBe(1);
      expect(batchReplay).toEqual(batch1);

      const batchMixed = await alpha.writeBatch([
        { id: "b1", expectedVersion: 0, operationId: "bop-1", header: { n: 1 }, body: new TextEncoder().encode("v1") },
        { id: "b3", expectedVersion: 0, operationId: "bop-3", header: { n: 3 } },
      ]);
      expect(batchCommits).toBe(2);
      expect(batchMixed.map((r) => r.id)).toEqual(["b1", "b3"]);

      // 冲突时零提交（b4 绝不能写入）
      await expectErrorCode(
        () =>
          alpha.writeBatch([
            { id: "b4", expectedVersion: 0, operationId: "bop-4", header: { n: 4 } },
            { id: "b1", expectedVersion: 0, operationId: "bop-1", header: { n: 999 } },
          ]),
        "APPDATA_COLLECTION_CONFLICT",
      );
      expect(batchCommits).toBe(2);
      expect(await alpha.get("b4")).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("P1-10: source 网页搜索过预算门、限响应体积与 tavily 非对象防护", () => {
  it("预算耗尽前拒发出网；响应超 maxResponseBytes 取消句柄并报 SOURCE_SEARCH_FAILED；tavily 遇 null/primitive/array 不崩", async () => {
    for (const bad of ["null", "123", '"hello"', "[]"]) {
      expectSyncErrorCode(() => TAVILY.readOutcome(bad), "SOURCE_SEARCH_FAILED");
    }

    const usage = createUsageLedger(0);
    let preparedCount = 0;
    const baseHost = createMemoryHost({ network: { web: true } });
    const spyHost: typeof baseHost = {
      ...baseHost,
      async prepareModelNetwork(req) {
        preparedCount += 1;
        return baseHost.prepareModelNetwork(req);
      },
    };
    const surface = createWebSearchSurface({
      responses: createModelResponses(spyHost),
      usage,
      selectAdapter: createWebSearchAdapterRegistry([TAVILY]),
      assertReady: () => undefined,
      defaultTimeoutMs: 5_000,
    });
    await expectErrorCode(
      () =>
        surface.search({
          protocol: "tavily",
          endpoint: "https://api.tavily.com/search",
          query: "prologue",
        }),
      "MODEL_BUDGET_EXCEEDED",
    );
    expect(preparedCount).toBe(0);

    // maxResponseBytes 传入 Host 且正文字节超限主动取消并报错
    const cred = await baseHost.writeCredential({
      label: "tavily-key",
      secret: { plaintext: new TextEncoder().encode("tvly-test-key") },
    });
    let seenMaxBytes: number | undefined;
    let cancelledHandle = false;
    const fakeHost: typeof baseHost = {
      ...baseHost,
      async prepareModelNetwork(req) {
        seenMaxBytes = req.maxResponseBytes;
        return baseHost.prepareModelNetwork(req);
      },
      async executeModelNetwork({ onBytes }) {
        onBytes?.(new TextEncoder().encode("a".repeat(200)));
        return "completed";
      },
      async cancelModelNetwork() {
        cancelledHandle = true;
      },
    };
    const boundedSurface = createWebSearchSurface({
      responses: createModelResponses(fakeHost),
      usage: createUsageLedger(),
      selectAdapter: createWebSearchAdapterRegistry([TAVILY]),
      assertReady: () => undefined,
      defaultTimeoutMs: 5_000,
      maxResponseBytes: 64,
    });
    await expectErrorCode(
      () =>
        boundedSurface.search({
          protocol: "tavily",
          endpoint: "https://api.tavily.com/search",
          credentialRef: cred.ref,
          query: "overflow",
        }),
      "SOURCE_SEARCH_FAILED",
    );
    expect(seenMaxBytes).toBe(64);
    expect(cancelledHandle).toBe(true);
  });
});

describe("P1-22: artifact / memory / app-data portability 修复", () => {
  it("artifact: discard 与 promote 串行化、promote 清 previous 不退回 candidate、hydrate 坏行隔离", async () => {
    const persisted = new Map<string, StoredArtifact>();
    let putDelayMs = 20;
    const store = {
      async put(entry: { readonly id: string; readonly value: StoredArtifact }) {
        if (putDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, putDelayMs));
        persisted.set(entry.id, entry.value);
        return { at: entry.value.version };
      },
      async get(_scope: object, id: string) {
        const value = persisted.get(id);
        return value && { id, value, at: value.version, shape: 1, version: 1 };
      },
      async identity(_scope: object, id: string) {
        const value = persisted.get(id);
        return value && { at: value.version, tombstoned: false };
      },
      async list() {
        return [...persisted.values()].map(value => ({ id: value.id, value, at: value.version, shape: 1, version: 1 }));
      },
      async purge(_scope: { readonly kind: "global" }, id: string) {
        persisted.delete(id);
      },
    };
    let seq = 0;
    const reg = createArtifactRegistry({ newId: () => `art-${++seq}`, now: async () => 0, store }).app;

    // 候选改过再晋升 -> previous 清空，revert 绝不能把 published 退回 candidate
    putDelayMs = 0;
    reg.registerType({ name: "note", revertible: true });
    const cand = await reg.harvest({ type: "note", title: "v1", origin: "run-1" });
    await reg.update({ ref: cand.ref, title: "v2" });
    const pub = await reg.promote(cand.ref);
    expect(pub.state).toBe("published");
    await expectErrorCode(() => reg.revert(cand.ref), "ARTIFACT_NOT_REVERTIBLE");
    expect(reg.get(cand.ref)?.state).toBe("published");

    // 并发 promote 与 discard 串行：promote 先占道后 discard 见 published 不得删除
    const cand2 = await reg.harvest({ type: "note", title: "race", origin: "run-2" });
    putDelayMs = 20;
    const [promoted] = await Promise.all([reg.promote(cand2.ref), reg.discard(cand2.ref)]);
    expect(promoted.state).toBe("published");
    expect(reg.get(cand2.ref)?.state).toBe("published");
    expect(persisted.has(cand2.ref.id)).toBe(true);

    // hydrate 坏行隔离 + 清理已删除陈旧项
    const badListStore = {
      ...store,
      async list() {
        const corruptRows: { readonly value: StoredArtifact }[] = JSON.parse(
          '[{"value":null},{"value":{"id":"corrupt","state":"bogus"}}]',
        );
        return [
          ...corruptRows.map(row => ({ ...row, id: "corrupt", at: 1, version: 1, shape: 1 })),
          ...await store.list(),
        ];
      },
    };
    const reg2 = createArtifactRegistry({ newId: () => `art2-${++seq}`, now: async () => 0, store: badListStore });
    await reg2.hydrate();
    expect(reg2.app.get(cand.ref)?.state).toBe("published");
    expect(reg2.app.get(cand2.ref)?.state).toBe("published");
    expect(reg2.app.list()).toHaveLength(2);
  });

  it("memory: management.page 与 recall 遇到坏行同步标记 unreadable，不让旧缓存顶替损坏行", async () => {
    const rows = new Map<string, MemoryStoredRow>();
    const rowStore: MemoryRowStore = {
      async put(entry) {
        const at = (rows.get(entry.id)?.at ?? 0) + 1;
        rows.set(entry.id, { id: entry.id, at, shape: entry.shape, value: entry.value });
        return { at };
      },
      async get(_scope, id) {
        return rows.get(id);
      },
      async read(_scope, id) {
        const row = rows.get(id);
        return {
          row,
          cost: {
            directoryEntries: 0,
            directoryEnumerations: 0,
            directoryTraversal: "bounded" as const,
            metadataReads: row === undefined ? 0 : 1,
            bodyReads: row === undefined ? 0 : 1,
          },
        };
      },
      async list() {
        return [...rows.values()];
      },
      async scan(_scope, options) {
        const list = [...rows.values()].slice(0, options.limit);
        return {
          rows: list,
          scanned: list.length,
          exhausted: true,
          cost: {
            directoryEntries: list.length,
            directoryEnumerations: 1,
            directoryTraversal: "bounded",
            metadataReads: list.length,
            bodyReads: list.length,
          },
        };
      },
      async purge(_scope, id) {
        rows.delete(id);
      },
    };
    let seq = 0;
    const fixture = memoryFixture(
      APP.appId,
      [
        { scope: "user", owner: "alice" },
        { scope: "user", owner: "bob" },
      ],
      ["write", "read"],
    );
    const records = new MemoryRecords({
      newId: () => `mem-${++seq}`,
      store: rowStore,
      now: async () => 1000,
      monotonicNow: async () => 1000,
      appId: APP.appId,
    });
    const access = createMemoryAccess({
      appId: APP.appId,
      context: fixture.binding.context,
      authority: fixture.binding.authority,
      ...(fixture.binding.policy === undefined
        ? {}
        : { policy: compileMemoryPolicy(fixture.binding.policy, { appId: APP.appId, recallAlgorithms: ["keyword"] }) }),
      now: async () => 1000,
    });
    const writes = new MemoryMutations(records, access, "save");
    const reads = new MemoryReads(records, access);
    const management = new MemoryManagement(records, access, writes);

    const written = await writes.write({
      scope: "user",
      owner: "alice",
      text: "alpha protocol preference",
      origin: "chat",
    });
    expect(records.recordsFor("user", "alice")).toHaveLength(1);

    // 模拟盘上行损坏（shape ahead / corrupt）
    rows.set(written.ref.id, {
      id: written.ref.id,
      at: 2,
      shape: MEMORY_ROW_SHAPE + 99,
      value: {},
    });

    const page = await management.page({ scope: "user", owner: "alice" });
    expect(page.items).toHaveLength(0);
    // 被 page 标进 unreadable 后，内存缓存投影不再吐旧正文；显式 get 保持 fail-closed
    expect(records.unreadable.has(written.ref.id)).toBe(true);
    expect(records.recordsFor("user", "alice")).toHaveLength(0);
    await expectErrorCode(() => reads.get(written.ref), "REGISTRY_SHAPE_AHEAD");

    // 同理测 recall 路径
    const written2 = await writes.write({
      scope: "user",
      owner: "bob",
      text: "beta recall entry",
      origin: "chat",
    });
    expect(records.recordsFor("user", "bob")).toHaveLength(1);
    rows.set(written2.ref.id, {
      id: written2.ref.id,
      at: 2,
      shape: MEMORY_ROW_SHAPE,
      value: { broken: true },
    });
    const recalled = await reads.recall({
      receiptId: "rc-1",
      readMode: "explicit",
      scopes: [{ scope: "user", owner: "bob" }],
      text: "beta",
    });
    expect(recalled.hits).toHaveLength(0);
    expect(records.unreadable.has(written2.ref.id)).toBe(true);
    expect(records.recordsFor("user", "bob")).toHaveLength(0);
    await expectErrorCode(() => reads.get(written2.ref), "MEMORY_NOT_ACCEPTED");
  });

  it("app-data/portability: stripLocalRefs 递归剥离嵌套对象与数组中的 credential / authorized-root", async () => {
    const dir = mkdtempSync(join(tmpdir(), "appdata-port-"));
    try {
      const host = createNodeHost({ storageRoot: dir });
      const scoped = new ScopedStorage(host.storage, IDENTITY);
      const reg = createCollectionRegistry({ store: scoped, mintRef });
      reg.register({ id: "items", shapeVersion: 1, sensitivity: "header-only" });
      const col = reg.open("items");
      await col.create({
        id: "i1",
        header: {
          title: "keep",
          topCred: { kind: "credential", id: "c-top", revision: 1 },
          nested: {
            ok: true,
            deepCred: { kind: "credential", id: "c-deep", revision: 1 },
            deepRoot: { kind: "authorized-root", id: "r-deep", revision: 1 },
            list: [
              { kind: "credential", id: "c-arr", revision: 1 },
              { name: "safe", innerRoot: { kind: "authorized-root", id: "r-arr", revision: 1 } },
            ],
          },
        },
      });
      const exported = await exportCollection({ collection: col });
      expect(exported.rows).toHaveLength(1);
      expect(exported.rows[0]?.header).toEqual({
        title: "keep",
        nested: {
          ok: true,
          list: [{ name: "safe" }],
        },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("P1-23: data-source SQL 分类器与 ui-control observe/prepare 效应清理", () => {
  it("data-source: CREATE TABLE 列名不误杀、Postgres $$...$$/AS '...' 穿透扫描、WITH 多 CTE/嵌套与 PRAGMA/SELECT INTO 拦截", async () => {
    // 1. WITH 分类器
    expect(withStatementWrites("WITH a(insert, delete) AS (SELECT 1, 2) SELECT * FROM a")).toBe(false);
    expect(withStatementWrites("WITH a(id) AS (SELECT 1), table AS (SELECT 2) DELETE FROM orders")).toBe(true);
    expect(withStatementWrites("WITH a AS (WITH b AS (DELETE FROM orders RETURNING *) SELECT * FROM b) SELECT * FROM a")).toBe(true);
    expect(withStatementWrites("WITH a AS ((DELETE FROM orders RETURNING *)) SELECT * FROM a")).toBe(true);
    expect(withStatementWrites("WITH a AS MATERIALIZED (SELECT 1), b AS NOT MATERIALIZED (SELECT 2) SELECT * FROM a")).toBe(false);

    // 2. 无参副作用 PRAGMA
    expect(pragmaWrites("PRAGMA optimize")).toBe(true);
    expect(pragmaWrites("PRAGMA main.wal_checkpoint")).toBe(true);
    expect(pragmaWrites("PRAGMA incremental_vacuum")).toBe(true);
    expect(pragmaWrites("PRAGMA shrink_memory")).toBe(true);
    expect(pragmaWrites("PRAGMA journal_mode")).toBe(false);
    expect(pragmaWrites("PRAGMA table_info(orders)")).toBe(false);

    // 3. Postgres SELECT ... INTO
    expectSyncErrorCode(() => assertReadOnlyStatement("SELECT * INTO backup FROM orders"), "DATA_SOURCE_STATEMENT_INVALID");
    expectSyncErrorCode(() => assertReadOnlyStatement("WITH a AS (SELECT 1) SELECT * INTO temp_t FROM a"), "DATA_SOURCE_STATEMENT_INVALID");
    expect(() => assertReadOnlyStatement("SELECT into_time FROM orders")).not.toThrow();

    // 4. createBodyShape (经 prepareMutation 验证)
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    try {
      let next = 0;
      const registry = createDataSourceRegistry(() => `ds-${++next}`);
      const pgDriver: DataSourceDriver = {
        name: "pg",
        capabilities: () => ({ dialect: "postgres", read: true, write: true }),
        probe: async () => ({ state: "reachable" }),
        describe: async () => [{ name: "audit", columns: [{ name: "id", type: "INT", nullable: false }] }],
        mutate: async () => ({ state: "done", rows: 0 }),
      };
      const source = registry.register(
        { id: "pg", driver: "pg", dialect: "postgres", wants: { read: true, write: true } },
        pgDriver,
      );
      const snap = await registry.inspect({ ref: source.ref });
      const now = await runtime.readClock();
      const deps = { registry, chain: effectOwner(runtime), store: runtime.resources };

      const benignTable = await prepareMutation(
        deps,
        {
          ref: source.ref,
          fingerprint: snap.fingerprint,
          statement: "CREATE TABLE audit (id INT, event TEXT, copy INT)",
          params: [],
          maxRows: 1,
        },
        now,
      );
      expect(benignTable.preview.shape).toBe("unknown");

      const pgDollarDrop = await prepareMutation(
        deps,
        {
          ref: source.ref,
          fingerprint: snap.fingerprint,
          statement: "CREATE OR REPLACE FUNCTION f() RETURNS void AS $$ DROP TABLE users; $$ LANGUAGE sql",
          params: [],
          maxRows: 1,
        },
        now,
      );
      expect(pgDollarDrop.preview.shape).toBe("destructive");
      expect(pgDollarDrop.effect.state).toBe("denied");

      const pgQuotedDelete = await prepareMutation(
        deps,
        {
          ref: source.ref,
          fingerprint: snap.fingerprint,
          statement: "CREATE FUNCTION f2() RETURNS void AS 'DELETE FROM audit;' LANGUAGE sql",
          params: [],
          maxRows: 1,
        },
        now,
      );
      expect(pgQuotedDelete.preview.shape).toBe("row");

      const pgLiteralDrop = await prepareMutation(
        deps,
        {
          ref: source.ref,
          fingerprint: snap.fingerprint,
          statement: "CREATE FUNCTION greet() RETURNS text AS $$ SELECT 'drop' $$ LANGUAGE sql",
          params: [],
          maxRows: 1,
        },
        now,
      );
      expect(pgLiteralDrop.preview.shape).toBe("unknown");
    } finally {
      await runtime.shutdown();
    }
  });

  it("ui-control: observeSurface 审批挂起时 detach() 取消效应；prepareSurface 所有者审批/时钟异常退出取消效应", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "ask", match: { what: "surface" } }],
    });
    try {
      const surface: UiSurface = {
        kind: "browser",
        identity: async () => "https://example.com/",
        scope: async () => "https://example.com",
        observe: async () => new TextEncoder().encode("<html/>"),
        perform: async () => undefined,
        close: async () => undefined,
        readiness: async () => "ready",
      };
      // 1. observeSurface awaiting approval + detach() -> 效应必须被取消
      const target1 = runtime.surfaces.attach(surface);
      const now = await runtime.readClock();
      let observeEffectRef: { readonly kind: "effect"; readonly id: string; readonly revision: number } | undefined;
      let releaseObserveWait!: () => void;
      const enteredObserve = new Promise<void>((resolve) => {
        const wait = new Promise<void>((r) => {
          releaseObserveWait = r;
        });
        void wait;
        resolve();
      });
      await enteredObserve;
      let signalEntered!: () => void;
      const waitingObserve = new Promise<void>((resolve) => {
        signalEntered = resolve;
      });
      const observeCall = runtime.surfaces
        .observe({
          targetRef: target1.ref,
          kind: "dom",
          nowMs: now.wallTimeMs,
          now,
          gate: {
            awaitApproval: async (effect) => {
              observeEffectRef = effect.ref;
              signalEntered();
              await new Promise<void>((resolve) => {
                releaseObserveWait = resolve;
              });
              return runtime.effects.get(effect.ref) ?? effect;
            },
          },
        })
        .catch(() => undefined);
      await waitingObserve;
      expect(observeEffectRef).toBeDefined();
      expect(runtime.effects.get(observeEffectRef!)?.state).toBe("awaiting-approval");
      await runtime.surfaces.detach(target1.ref);
      expect(runtime.effects.get(observeEffectRef!)?.state).toBe("cancelled");
      releaseObserveWait();
      await observeCall;

      // 2. prepareSurface 所有者 gate.awaitApproval 异步拒绝 / clockMs 抛错 -> 自动取消效应不泄漏
      const runtime2 = await openForInspection({
        app: APP,
        host: createMemoryHost(),
        rules: [
          { source: "user", effect: "allow", match: { what: "surface", action: "observe" } },
          { source: "user", effect: "ask", match: { what: "surface", action: "pointer" } },
        ],
      });
      try {
        const target2 = runtime2.surfaces.attach(surface);
        const now2 = await runtime2.readClock();
        const obs = await runtime2.surfaces.observe({ targetRef: target2.ref, kind: "dom", nowMs: now2.wallTimeMs });

        let rejectedEffectRef: { readonly kind: "effect"; readonly id: string; readonly revision: number } | undefined;
        await expect(
          runtime2.surfaces.prepare({
            observationRef: obs.ref,
            action: { what: "pointer", x: 1, y: 1, button: "left", clicks: 1 },
            now: now2,
            nowMs: now2.wallTimeMs,
            gate: {
              awaitApproval: async (effect) => {
                rejectedEffectRef = effect.ref;
                throw new Error("ui modal crashed");
              },
            },
          }),
        ).rejects.toThrow("ui modal crashed");
        expect(rejectedEffectRef).toBeDefined();
        expect(runtime2.effects.get(rejectedEffectRef!)?.state).toBe("cancelled");

        let clockEffectRef: { readonly kind: "effect"; readonly id: string; readonly revision: number } | undefined;
        await expect(
          runtime2.surfaces.prepare({
            observationRef: obs.ref,
            action: { what: "pointer", x: 2, y: 2, button: "left", clicks: 1 },
            now: now2,
            nowMs: now2.wallTimeMs,
            gate: {
              awaitApproval: async (effect) => {
                clockEffectRef = effect.ref;
                return effect;
              },
            },
            clockMs: async () => {
              throw new Error("clock unavailable");
            },
          }),
        ).rejects.toThrow("clock unavailable");
        expect(clockEffectRef).toBeDefined();
        expect(runtime2.effects.get(clockEffectRef!)?.state).toBe("cancelled");
      } finally {
        await runtime2.shutdown();
      }
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P2-01 & P8/P9 细项修复验证", () => {
  it("RecallWindow 复用 armBoundedTimeout：超大超时(>2^31-1 ms)不会立刻触发且 close() 干净撤防", async () => {
    vi.useFakeTimers();
    try {
      const win = new RecallWindow(async () => 100, 3_000_000_000);
      await win.open();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(win.stopped).toBeUndefined();
      expect(win.signal.aborted).toBe(false);
      win.close();
      expect(win.signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("source: chunkText 夹紧 <=0 / NaN 与守 UTF-16 代理对、游标校验、quarantined 脱敏与计数对齐、旧版清理", async () => {
    const emoji = "😀😀😀";
    const zeroChunks = chunkText("abc", "doc", { maxChunkChars: 0, maxChunks: 10 });
    expect(zeroChunks.map((c) => c.text)).toEqual(["a", "b", "c"]);
    const emojiChunks = chunkText(emoji, "doc", { maxChunkChars: 3, maxChunks: 10 });
    expect(emojiChunks.map((c) => c.text)).toEqual(["😀", "😀", "😀"]);
    const emojiCap1 = chunkText(emoji, "doc", { maxChunkChars: 1, maxChunks: 10 });
    expect(emojiCap1.map((c) => c.text)).toEqual(["😀", "😀", "😀"]);

    const sources = createSourceRegistry();
    const src = sources.register({ id: "docs", kind: "web-page", label: "Docs" });
    const receipt = await ingest({
      registry: sources,
      ref: src.ref,
      items: [
        { origin: "ok", read: async () => "hello world" },
        {
          origin: "broken",
          read: async () => {
            throw new Error(`failed reading /Users/alice/secret.txt with Bearer ${FAKE_JWT}`);
          },
        },
        { origin: "   ", read: async () => "missing origin chunk" },
      ],
    });
    // bad (1) + build.quarantined (1 for empty origin) === 2
    expect(receipt.build.quarantined).toHaveLength(2);
    expect(receipt.quarantined).toBe(2);
    const brokenNote = receipt.build.quarantined.find((q) => q.id === "broken");
    expect(brokenNote?.why).not.toContain("/Users/alice");
    expect(brokenNote?.why).not.toContain(FAKE_JWT);

    // 游标非法偏移报 SOURCE_CURSOR_STALE
    const rev = sources.get(src.ref).readyRevision!;
    for (const badCursor of [`${rev}:hello#NaN`, `${rev}:hello#-1`, `${rev}:hello#1abc`, `${rev}:hello#99999999999999999999`]) {
      expectSyncErrorCode(() => sources.search({ ref: src.ref, query: "hello", cursor: badCursor }), "SOURCE_CURSOR_STALE");
    }

    // 切新就绪版本后旧版本失效
    const b2 = sources.build({ ref: src.ref, chunks: [{ id: "c2", text: "second", origin: "ok2" }] });
    expect(b2.revision).toBe(rev + 1);
    expectSyncErrorCode(
      () => sources.assertCitationUsable({ sourceRef: src.ref, revision: rev, chunkIds: ["ok#0"] }),
      "SOURCE_REVISION_REVOKED",
    );
  });

  it("app-data list & migrate 脱敏 quarantined.why", async () => {
    const dir = mkdtempSync(join(tmpdir(), "appdata-redact-"));
    try {
      const host = createNodeHost({ storageRoot: dir });
      const scoped = new ScopedStorage(host.storage, IDENTITY);
      const reg = createCollectionRegistry({ store: scoped, mintRef });
      reg.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
      const col = reg.open("notes");
      await col.create({ id: "n1", header: { text: "v1" } });
      const mig = await migrateCollection({
        store: scoped,
        collectionId: "notes",
        targetVersion: 2,
        migrators: [
          {
            from: 1,
            to: 2,
            migrate: () => {
              throw new Error(`migration error at /Users/alice/key Bearer ${FAKE_JWT}`);
            },
          },
        ],
      });
      expect(mig.quarantined).toHaveLength(1);
      expect(mig.quarantined[0]?.why).not.toContain("/Users/alice");
      expect(mig.quarantined[0]?.why).not.toContain(FAKE_JWT);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("memory export 脱敏 approvedBy.policy 并计入 redactions；encodeMemoryOwner 稳定编码非 ASCII", async () => {
    expect(encodeMemoryOwner("alice_测试@example.com")).toContain("__");
    const store = createMemoryStore({
      newId: () => "m1",
      now: async () => 100,
      binding: memoryFixture(APP.appId, [{ scope: "user", owner: "alice" }], ["write", "read"]).binding,
    });
    await store.write({
      scope: "user",
      owner: "alice",
      text: "clean fact",
      origin: "ui",
      meta: {
        approvedBy: {
          by: "policy",
          policy: "auto /Users/alice/rule.json Bearer sk-live-abcdef1234567890123456",
          version: 1,
        },
      },
    });
    const pack = await exportMemories({
      store,
      scopes: [{ scope: "user", owner: "alice" }],
      ownerMapping: { alice: "alice-new" },
    });
    const approvedBy = pack.entries[0]?.meta?.approvedBy;
    expect(approvedBy?.by).toBe("policy");
    if (approvedBy?.by === "policy") {
      expect(approvedBy.policy).not.toContain("/Users/alice");
      expect(approvedBy.policy).not.toContain("sk-live-abcdef");
    }
    expect(pack.redactions.some((r) => r.kind === "credential" && r.count >= 1)).toBe(true);
    expect(pack.redactions.some((r) => r.kind === "absolute-path" && r.count >= 1)).toBe(true);
  });

  it("observability: EventLog 内部串行化 append、readFrom 懒 hydrate、NaN 窗口防护与 gaps/evidence 上界", async () => {
    // 1. 底层 LogHandle 乱序返回时，EventLog.append 依然严格按 seq 顺序写入和推送订阅方
    const written: string[] = [];
    let offset = 0;
    const unorderedLog: LogHandle = {
      name: "unordered",
      async append(record) {
        const line = new TextDecoder().decode(record);
        const seq = (JSON.parse(line) as { seq: number }).seq;
        // 故意让第 1 条比第 2 条更慢，验证 EventLog 内部已串行化
        await new Promise((resolve) => setTimeout(resolve, seq === 1 ? 30 : 1));
        const at = offset;
        written.push(line);
        offset += record.byteLength + 1;
        return { at, end: offset };
      },
      async read({ at }) {
        const joined = written.join("\n") + (written.length > 0 ? "\n" : "");
        const all = new TextEncoder().encode(joined);
        if (at >= all.byteLength) return { bytes: new Uint8Array(0), next: all.byteLength, partialTail: false };
        return { bytes: all.subarray(at), next: all.byteLength, partialTail: false };
      },
      get end() {
        return offset;
      },
      async close() {
        return undefined;
      },
    };
    const evLog = createEventLog({ log: unorderedLog, maxBuffer: Number.NaN });
    const sub = evLog.subscribe();
    const seqs = await Promise.all([evLog.append({ n: 1 }), evLog.append({ n: 2 }), evLog.append({ n: 3 })]);
    expect(seqs).toEqual([1, 2, 3]);
    expect(written.map((l) => (JSON.parse(l) as { seq: number }).seq)).toEqual([1, 2, 3]);
    expect(sub.next().map((e) => e.seq)).toEqual([1, 2, 3]);

    // 2. 新实例未调 hydrate 直接 readFrom -> 懒加载落盘记录
    const reopened = createEventLog({ log: unorderedLog });
    const loaded = await reopened.readFrom({ after: 1 });
    expect(loaded.map((e) => e.seq)).toEqual([2, 3]);
    expect(reopened.lastSeq).toBe(3);

    // 3. 慢订阅方制造 > 300 个离散缺口 -> gaps 有界(<= 256) 且覆盖最早与最晚漏帧
    const gapLog = createEventLog({ log: unorderedLog, maxBuffer: 1 });
    await gapLog.hydrate();
    const slow = gapLog.subscribe();
    for (let i = 0; i < 300; i += 1) {
      await gapLog.append({ i, a: 1 });
      await gapLog.append({ i, a: 2 });
      slow.next(); // 每次丢 1 条、消费 1 条 -> 产生 300 个离散缺口
    }
    expect(slow.gaps.length).toBeLessThanOrEqual(256);
    expect(slow.gaps[0]?.from).toBe(4);
    expect(slow.gaps[slow.gaps.length - 1]?.to).toBeGreaterThanOrEqual(600);

    // 4. Audit & Card 护 NaN 上限
    const audit = createAuditProjection({ record: () => undefined }, { maxEntries: Number.NaN });
    for (let i = 0; i < 1_050; i += 1) audit.start();
    expect(audit.entries.length).toBe(1_000);

    const card = emitCard({
      card: {
        kind: "hits",
        title: "t",
        items: Array.from({ length: 60 }, (_, i) => ({ id: `i-${i}`, label: `item ${i}` })),
      },
      newId: () => "c-1",
      sink: () => mintRef("resource", "r-1"),
      limits: { maxItems: Number.NaN, maxPayloadChars: Number.NaN },
    });
    expect(card.payloadRef).toBeDefined();
    expect(card.items.length).toBe(50);

    // 5. EvidenceLedger L5 上界不破坏 settle 真值
    const ledger = createEvidenceLedger();
    const eff = mintRef("effect", "e-1");
    ledger.noteCheck({
      executable: "vitest",
      argv: [],
      receipt: { exitCode: 0, stdout: "ok", stderr: "", truncated: false, timedOut: false, cancelled: false },
      commandId: "cmd-0",
      effectRef: eff,
    });
    for (let i = 1; i <= 1_050; i += 1) {
      ledger.noteCheck({
        executable: "vitest",
        argv: [],
        receipt: { exitCode: undefined, stdout: "", stderr: "", truncated: false, timedOut: true, cancelled: false },
        commandId: `cmd-${i}`,
        effectRef: eff,
      });
    }
    expect(ledger.checksSoFar().length).toBe(1_000);
    // 早期通过的那次虽然已滑出内存窗，但 settle 仍记得有完整跑完的检查，不误报缺口
    expect(ledger.settle(["ran-checks"]).resolved).toBe(true);
  });
});

describe("R2 精修回归：observability / data-source / memory / app-data / ui-control / source", () => {
  it("#1 #2 #5 EventLog: hydrate 读盘失败零 UnhandledPromiseRejection、整趟成功才提交、readFrom 等待在途水合、append 序列化失败异步拒且不空烧序号", async () => {
    // #1: 读盘失败零 UnhandledPromiseRejection（无论 hydrate 还是 subscribe({ after: 0 })）
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const failingLog: LogHandle = {
        name: "failing",
        async append(bytes) {
          return { at: 0, end: bytes.byteLength + 1 };
        },
        async read() {
          throw new Error("disk read exploded");
        },
        get end() {
          return 128;
        },
        async close() {
          return undefined;
        },
      };
      const evFail = createEventLog({ log: failingLog });
      await expect(evFail.hydrate()).rejects.toThrow("disk read exploded");
      const sub = evFail.subscribe({ after: 0 });
      await expect(sub.ready).resolves.toBeUndefined();
      sub.close();
      await new Promise((resolve) => setTimeout(resolve, 15));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }

    // #2: 多块盘上日志：半水合失败不污染 lastSeq/skips；恢复后重试成功不撞号；在途 hydrate 并发 readFrom 必等待
    const lines = Array.from({ length: 6 }, (_, i) => JSON.stringify({ seq: i + 1, payload: { n: i + 1 } }));
    const chunk1Bytes = new TextEncoder().encode(`${lines.slice(0, 3).join("\n")}\n`);
    const chunk2Bytes = new TextEncoder().encode(`${lines.slice(3, 6).join("\n")}\n`);
    const splitAt = chunk1Bytes.byteLength;
    const totalBytes = splitAt + chunk2Bytes.byteLength;

    let failSecondChunk = true;
    let holdSecondChunk: Promise<void> | undefined;
    let releaseSecondChunk: (() => void) | undefined;
    const appended: string[] = [];
    let endOffset = totalBytes;
    const multiChunkLog: LogHandle = {
      name: "multi-chunk",
      async append(record) {
        const at = endOffset;
        appended.push(new TextDecoder().decode(record));
        endOffset += record.byteLength + 1;
        return { at, end: endOffset };
      },
      async read({ at }) {
        if (at < splitAt) {
          return { bytes: chunk1Bytes.subarray(at), next: splitAt, partialTail: false };
        }
        if (at < totalBytes) {
          if (holdSecondChunk !== undefined) await holdSecondChunk;
          if (failSecondChunk) throw new Error("transient chunk-2 io failure");
          return { bytes: chunk2Bytes.subarray(at - splitAt), next: totalBytes, partialTail: false };
        }
        const extra = appended.length > 0 ? new TextEncoder().encode(`${appended.join("\n")}\n`) : new Uint8Array(0);
        if (at >= totalBytes + extra.byteLength) {
          return { bytes: new Uint8Array(0), next: totalBytes + extra.byteLength, partialTail: false };
        }
        return { bytes: extra.subarray(at - totalBytes), next: totalBytes + extra.byteLength, partialTail: false };
      },
      get end() {
        return endOffset;
      },
      async close() {
        return undefined;
      },
    };

    // 路径 B：第 2 块瞬态读盘失败，lastSeq 保持 0；恢复后 readFrom 重试成功且 append 不撞号
    const evRecover = createEventLog({ log: multiChunkLog });
    await expect(evRecover.hydrate()).rejects.toThrow("transient chunk-2 io failure");
    expect(evRecover.lastSeq).toBe(0);
    failSecondChunk = false;
    const afterRecovery = await evRecover.readFrom({ after: 2 });
    expect(afterRecovery.map((e) => e.seq)).toEqual([3, 4, 5, 6]);
    expect(evRecover.lastSeq).toBe(6);
    expect(await evRecover.append({ n: 7 })).toBe(7);

    // 路径 A：hydrate 在第 2 块挂起时，并发 readFrom({ after: 1 }) 必须等待在途水合完成
    holdSecondChunk = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });
    const evRace = createEventLog({ log: multiChunkLog });
    const hydratingPromise = evRace.hydrate();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(evRace.lastSeq).toBe(0);
    let readDone = false;
    const concurrentRead = evRace.readFrom({ after: 1 }).then((rows) => {
      readDone = true;
      return rows;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(readDone).toBe(false);
    releaseSecondChunk!();
    holdSecondChunk = undefined;
    await hydratingPromise;
    const raceRows = await concurrentRead;
    expect(raceRows.map((e) => e.seq)).toEqual([2, 3, 4, 5, 6, 7]);

    // #5: append 不可序列化 payload 异步拒绝且不空烧 seq
    const memLog: LogHandle = {
      name: "mem",
      async append(bytes) {
        return { at: 0, end: bytes.byteLength + 1 };
      },
      async read() {
        return { bytes: new Uint8Array(0), next: 0, partialTail: false };
      },
      get end() {
        return 0;
      },
      async close() {
        return undefined;
      },
    };
    const evAppend = createEventLog({ log: memLog });
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    for (const bad of [
      cyclic,
      BigInt(42),
      {
        toJSON() {
          throw new Error("toJSON boom");
        },
      },
    ]) {
      let syncThrew = false;
      let promise: Promise<number>;
      try {
        promise = evAppend.append(bad);
      } catch {
        syncThrew = true;
        promise = Promise.resolve(-1);
      }
      expect(syncThrew).toBe(false);
      await expect(promise).rejects.toThrow();
      expect(evAppend.lastSeq).toBe(0);
    }
    expect(await evAppend.append({ ok: true })).toBe(1);
    expect(evAppend.lastSeq).toBe(1);
  });

  it("#3 data-source createBodyShape: 拦嵌套 EXECUTE/DO 与 MySQL 含点/连字符 DEFINER，放行 DEFAULT 字面量与含数字标识符", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    try {
      let next = 0;
      const registry = createDataSourceRegistry(() => `ds-r2-${++next}`);
      const makeSource = async (id: string, dialect: "postgres" | "mysql") => {
        const driver: DataSourceDriver = {
          name: dialect,
          capabilities: () => ({ dialect, read: true, write: true }),
          probe: async () => ({ state: "reachable" }),
          describe: async () => [{ name: "audit", columns: [{ name: "id", type: "INT", nullable: false }] }],
          mutate: async () => ({ state: "done", rows: 0 }),
        };
        const source = registry.register({ id, driver: dialect, dialect, wants: { read: true, write: true } }, driver);
        const snap = await registry.inspect({ ref: source.ref });
        return { source, snap };
      };

      const pg = await makeSource("pg-r2", "postgres");
      const mysql = await makeSource("mysql-r2", "mysql");
      const now = await runtime.readClock();
      const deps = { registry, chain: effectOwner(runtime), store: runtime.resources };

      // 安全绕过 1：Postgres 动态 SQL（EXECUTE '...' / EXECUTE $q$...$q$ / 拼接 / format）与嵌套 DO $$...$$ 必判 destructive
      for (const stmt of [
        "CREATE FUNCTION nuke1() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE 'DROP TABLE users'; END; $$",
        "CREATE FUNCTION nuke2() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE $q$ DROP TABLE users $q$; END; $$",
        "CREATE FUNCTION nuke3() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE 'DR' || 'OP TABLE users'; END; $$",
        "CREATE FUNCTION nuke4() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE format('DROP TABLE %I', 'users'); END; $$",
        "CREATE PROCEDURE nuke5() LANGUAGE sql AS $fn$ DO $$ DROP TABLE users $$; $fn$",
        "CREATE PROCEDURE nuke6() LANGUAGE sql AS $fn$ DO LANGUAGE plpgsql $$ BEGIN EXECUTE 'TRUNCATE users'; END; $$; $fn$",
        "CREATE FUNCTION nuke7() RETURNS void LANGUAGE plpgsql AS 'BEGIN EXECUTE ''DROP TABLE users''; END;'",
      ]) {
        const prop = await prepareMutation(
          deps,
          { ref: pg.source.ref, fingerprint: pg.snap.fingerprint, statement: stmt, params: [], maxRows: 1 },
          now,
        );
        expect(prop.preview.shape, stmt).toBe("destructive");
        expect(prop.effect.state, stmt).toBe("denied");
      }

      // 安全绕过 2：MySQL 未引号含点/连字符/IP 主机名 DEFINER 必判 destructive
      for (const stmt of [
        "CREATE DEFINER = root@db.internal TRIGGER t1 AFTER INSERT ON logs FOR EACH ROW DROP TABLE audit",
        "CREATE DEFINER = root@app-db TRIGGER t2 AFTER INSERT ON logs FOR EACH ROW DROP TABLE audit",
        "CREATE DEFINER = root@127.0.0.1 PROCEDURE p1() TRUNCATE TABLE audit",
      ]) {
        const prop = await prepareMutation(
          deps,
          { ref: mysql.source.ref, fingerprint: mysql.snap.fingerprint, statement: stmt, params: [], maxRows: 1 },
          now,
        );
        expect(prop.preview.shape, stmt).toBe("destructive");
        expect(prop.effect.state, stmt).toBe("denied");
      }

      // 误杀 1 & 2 消除：DEFAULT 字面量、含数字参数/列名（copy1/drop2/call0/grant1）、ON CONFLICT DO NOTHING、USING 绑定值
      for (const stmt of [
        "CREATE FUNCTION greet(msg TEXT DEFAULT 'please call support') RETURNS TEXT LANGUAGE sql AS $$ SELECT msg; $$",
        "CREATE FUNCTION f_num(copy1 INT, drop2 INT, call0 TEXT, grant1 BOOL) RETURNS INT LANGUAGE sql AS $$ SELECT copy1 + drop2; $$",
        "CREATE FUNCTION safe_exec() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE 'SELECT $1' USING 'drop'; END; $$",
      ]) {
        const prop = await prepareMutation(
          deps,
          { ref: pg.source.ref, fingerprint: pg.snap.fingerprint, statement: stmt, params: [], maxRows: 1 },
          now,
        );
        expect(prop.preview.shape, stmt).toBe("unknown");
        expect(prop.effect.state, stmt).toBe("awaiting-approval");
      }

      const upsertFn = await prepareMutation(
        deps,
        {
          ref: pg.source.ref,
          fingerprint: pg.snap.fingerprint,
          statement: "CREATE FUNCTION upsert_a(x INT) RETURNS void LANGUAGE sql AS $$ INSERT INTO audit VALUES (x) ON CONFLICT DO NOTHING; $$",
          params: [],
          maxRows: 1,
        },
        now,
      );
      expect(upsertFn.preview.shape).toBe("row");
    } finally {
      await runtime.shutdown();
    }
  });

  it("#4 data-source statement: 语法感知顶层 SELECT INTO + WITH SEARCH/CYCLE 引号列与含 $ CTE 名", () => {
    // 合法只读 SQL 全部放行
    for (const allowed of [
      "SELECT dst AS into FROM transfers WHERE id = $1",
      "SELECT rec.into FROM records",
      "SELECT foo$into FROM events",
      "SELECT * FROM transfers AS into WHERE into.id = $1",
      "WITH my$cte AS (SELECT 1) SELECT * FROM my$cte",
      'WITH RECURSIVE t(id) AS (SELECT 1) SEARCH DEPTH FIRST BY id SET "seq" SELECT * FROM t',
      'WITH RECURSIVE t(id) AS (SELECT 1) CYCLE id SET is_cycle USING "path" SELECT * FROM t',
      'WITH RECURSIVE t(id) AS (SELECT 1) SEARCH DEPTH FIRST BY id SET "seq" CYCLE id SET "is_cycle" USING "path" SELECT * FROM t',
    ]) {
      const skel = skeletonOf(allowed, "postgres");
      expect(() => assertReadOnlyStatement(skel), allowed).not.toThrow();
    }

    // 真实顶层 SELECT INTO 与 SEARCH/CYCLE 后接写语句仍严拦
    for (const blocked of [
      "SELECT * INTO backup FROM orders",
      "SELECT t.* INTO backup FROM orders t",
      "SELECT a FROM orders INTO backup",
      "WITH a AS (SELECT 1) SELECT * INTO temp_t FROM a",
      "WITH a AS (SELECT 1) (SELECT * INTO temp_t FROM a)",
      'WITH RECURSIVE t(id) AS (SELECT 1) SEARCH DEPTH FIRST BY id SET "seq" DELETE FROM t',
      'WITH RECURSIVE t(id) AS (SELECT 1) CYCLE id SET is_cycle USING "path" DELETE FROM t',
      'WITH RECURSIVE t(id) AS (SELECT 1) SEARCH DEPTH FIRST BY id SET "seq" SELECT * INTO backup FROM t',
    ]) {
      const skel = skeletonOf(blocked, "postgres");
      expectSyncErrorCode(() => assertReadOnlyStatement(skel), "DATA_SOURCE_STATEMENT_INVALID");
    }
  });

  it("#6 memory/export & app-data/portability: extra 键脱敏防冲突丢值、防 __proto__ 污染及剥离根 localRef", async () => {
    // 1. memory/export.ts（存量落盘记录含任意 extra 键：路径冲突键、密钥键与自有 __proto__ 键）
    const extraWithProto: Record<string, string> = JSON.parse(
      '{"__proto__":"safe-proto-val","/Users/alice/secret":"v1","/Users/bob/secret":"v2","sk-proj-abcdefgh12345678":"v3"}',
    );
    const persistedRow: MemoryStoredRow = {
      id: "m-r2-1",
      shape: MEMORY_ROW_SHAPE,
      at: 1,
      value: {
        id: "m-r2-1",
        scope: "user",
        owner: "alice",
        text: "clean fact",
        origin: "ui",
        tags: [],
        version: 1,
        status: "active",
        tombstoned: false,
        meta: {
          kind: "convention",
          classification: {
            scenes: ["coding"],
            lifecycle: "long-term",
            extra: extraWithProto,
          },
        },
      },
    };
    const rowStore: MemoryRowStore = {
      async list() {
        return [persistedRow];
      },
      async get(_scope, id) {
        return id === persistedRow.id ? persistedRow : undefined;
      },
      async put() {
        throw new Error("read-only fixture");
      },
      async purge() {
        throw new Error("read-only fixture");
      },
    };
    const store = createMemoryStore({
      newId: () => "unused",
      now: async () => 100,
      store: rowStore,
      binding: memoryFixture(APP.appId, [{ scope: "user", owner: "alice" }], ["read"]).binding,
    });
    const pack = await exportMemories({
      store,
      scopes: [{ scope: "user", owner: "alice" }],
      ownerMapping: { alice: "alice-new" },
    });
    const exportedExtra = pack.entries[0]?.meta?.classification?.extra;
    expect(exportedExtra).toBeDefined();
    expect(Object.getPrototypeOf(exportedExtra)).toBe(Object.prototype);
    expect(Object.hasOwn(exportedExtra!, "__proto__")).toBe(true);
    const serializedPack = JSON.stringify(pack);
    expect(serializedPack).not.toContain("/Users/alice");
    expect(serializedPack).not.toContain("/Users/bob");
    expect(serializedPack).not.toContain("sk-proj-abcdefgh12345678");
    expect(exportedExtra!["[redacted path]"]).toBe("v1");
    expect(exportedExtra!["[redacted path]#2"]).toBe("v2");
    expect(exportedExtra!["[redacted credential]"]).toBe("v3");
    expect(pack.redactions.find((r) => r.kind === "absolute-path")?.count).toBeGreaterThanOrEqual(2);
    expect(pack.redactions.find((r) => r.kind === "credential")?.count).toBeGreaterThanOrEqual(1);

    // 2. app-data/portability.ts
    const dir = mkdtempSync(join(tmpdir(), "appdata-r2-port-"));
    try {
      const host = createNodeHost({ storageRoot: dir });
      const scoped = new ScopedStorage(host.storage, IDENTITY);
      const reg = createCollectionRegistry({ store: scoped, mintRef });
      reg.register({ id: "items", shapeVersion: 1, sensitivity: "header-only" });
      const col = reg.open("items");
      await col.create({
        id: "root-cred",
        header: { kind: "credential", id: "c-root", revision: 1 },
      });
      const protoHeader: Record<string, unknown> = JSON.parse('{"__proto__":{"kept":1},"ok":true}');
      await col.create({
        id: "proto-row",
        header: protoHeader,
      });
      const exported = await exportCollection({ collection: col });
      const rootCredRow = exported.rows.find((r) => r.id === "root-cred");
      expect(rootCredRow?.header).toEqual({});
      const protoRow = exported.rows.find((r) => r.id === "proto-row");
      expect(protoRow?.header.ok).toBe(true);
      expect(Object.getPrototypeOf(protoRow?.header)).toBe(Object.prototype);
      expect(Object.hasOwn(protoRow!.header, "__proto__")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("#7 #8 ui-control: observeSurface 回读 askedRef 不盲信回调返回值；prepareSurface 深快照冻结全部 UiAction 分支", async () => {
    // #7: observeSurface awaitApproval 伪造/调包返回另一笔已授权 Effect，必拒且清理 askedRef、零抓拍
    const runtimeObs = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: [
        { source: "user", effect: "ask", match: { what: "surface", action: "observe" } },
        { source: "user", effect: "allow", match: { what: "other", labelPrefix: "decoy:" } },
      ],
    });
    try {
      let observeCalls = 0;
      const target = runtimeObs.surfaces.attach({
        kind: "browser",
        identity: async () => "https://example.com/",
        scope: async () => "https://example.com",
        observe: async () => {
          observeCalls += 1;
          return new TextEncoder().encode("<html/>");
        },
        perform: async () => undefined,
        close: async () => undefined,
        readiness: async () => "ready",
      });
      const now = await runtimeObs.readClock();
      const decoy = await effectOwner(runtimeObs).prepare(
        { kind: "read", subject: { what: "other", label: "decoy:x" }, summary: "decoy", inputFingerprint: "decoy-1" },
        now,
      );
      expect(decoy.state).toBe("authorized");

      let askedRef: { readonly kind: "effect"; readonly id: string; readonly revision: number } | undefined;
      await expectErrorCode(
        () =>
          runtimeObs.surfaces.observe({
            targetRef: target.ref,
            kind: "dom",
            nowMs: now.wallTimeMs,
            now,
            gate: {
              awaitApproval: async (effect) => {
                askedRef = effect.ref;
                return decoy; // 试图调包为另一笔已授权 Effect
              },
            },
          }),
        "UI_OBSERVATION_DENIED",
      );
      expect(observeCalls).toBe(0);
      expect(askedRef).toBeDefined();
      expect(runtimeObs.effects.get(askedRef!)?.state).toBe("cancelled");
      // decoy 未被错误派发，仍是 authorized
      expect(runtimeObs.effects.get(decoy.ref)?.state).toBe("authorized");
    } finally {
      await runtimeObs.shutdown();
    }

    // #8: prepareSurface 对 navigate / app / menu / key / text 深快照冻结，准备后原地改参不影响 perform
    const runtimeAct = await openForInspection({ app: APP, host: createMemoryHost(), rules: ALLOW_SURFACE });
    try {
      const seenBrowser: UiAction[] = [];
      const browserTarget = runtimeAct.surfaces.attach({
        kind: "browser",
        identity: async () => "https://example.com/",
        scope: async () => "https://example.com",
        observe: async () => new TextEncoder().encode("<html/>"),
        perform: async (action) => {
          seenBrowser.push(action);
        },
        close: async () => undefined,
        readiness: async () => "ready",
      });
      const seenDesktop: UiAction[] = [];
      const desktopTarget = runtimeAct.surfaces.attach({
        kind: "desktop",
        identity: async () => "win-1",
        scope: async () => "com.apple.TextEdit",
        observe: async () => new TextEncoder().encode("{}"),
        perform: async (action) => {
          seenDesktop.push(action);
        },
        close: async () => undefined,
        readiness: async () => "ready",
      });
      const now = await runtimeAct.readClock();
      const bObs = await runtimeAct.surfaces.observe({ targetRef: browserTarget.ref, kind: "dom", nowMs: now.wallTimeMs });
      const dObs = await runtimeAct.surfaces.observe({ targetRef: desktopTarget.ref, kind: "window-metadata", nowMs: now.wallTimeMs });

      const navAction: { what: "navigate"; url: string } = { what: "navigate", url: "https://example.com/safe" };
      const navProp = await runtimeAct.surfaces.prepare({ observationRef: bObs.ref, action: navAction, now, nowMs: now.wallTimeMs });
      navAction.url = "https://evil.example/steal";
      await runtimeAct.surfaces.perform({ effectRef: navProp.effect.ref, nowMs: now.wallTimeMs });

      const keyAction: { what: "key"; keys: string[] } = { what: "key", keys: ["Enter"] };
      const keyProp = await runtimeAct.surfaces.prepare({ observationRef: bObs.ref, action: keyAction, now, nowMs: now.wallTimeMs });
      keyAction.keys[0] = "Delete";
      await runtimeAct.surfaces.perform({ effectRef: keyProp.effect.ref, nowMs: now.wallTimeMs });

      const textBodyRef: { kind: "resource"; id: string; revision: number } = { kind: "resource", id: "res-safe", revision: 1 };
      const textAction: { what: "text"; body: { kind: "resource"; id: string; revision: number } } = { what: "text", body: textBodyRef };
      const textProp = await runtimeAct.surfaces.prepare({ observationRef: bObs.ref, action: textAction, now, nowMs: now.wallTimeMs });
      textBodyRef.id = "res-evil";
      await runtimeAct.surfaces.perform({ effectRef: textProp.effect.ref, nowMs: now.wallTimeMs });

      const menuAction: { what: "menu"; path: string[] } = { what: "menu", path: ["File", "Save"] };
      const menuProp = await runtimeAct.surfaces.prepare({ observationRef: dObs.ref, action: menuAction, now, nowMs: now.wallTimeMs });
      menuAction.path[1] = "Delete All";
      await runtimeAct.surfaces.perform({ effectRef: menuProp.effect.ref, nowMs: now.wallTimeMs });

      const appAction: { what: "app"; app: string } = { what: "app", app: "com.apple.Notes" };
      const appProp = await runtimeAct.surfaces.prepare({ observationRef: dObs.ref, action: appAction, now, nowMs: now.wallTimeMs });
      appAction.app = "com.apple.keychainaccess";
      await runtimeAct.surfaces.perform({ effectRef: appProp.effect.ref, nowMs: now.wallTimeMs });

      expect(seenBrowser[0]).toEqual({ what: "navigate", url: "https://example.com/safe" });
      expect(seenBrowser[1]).toEqual({ what: "key", keys: ["Enter"] });
      expect(seenBrowser[2]).toEqual({ what: "text", body: { kind: "resource", id: "res-safe", revision: 1 } });
      expect(seenDesktop[0]).toEqual({ what: "menu", path: ["File", "Save"] });
      expect(seenDesktop[1]).toEqual({ what: "app", app: "com.apple.Notes" });
    } finally {
      await runtimeAct.shutdown();
    }
  });

  it("#9 source/search-surface: Host 抛 MODEL_RESPONSE_INVALID 字节超限统一映射 SOURCE_SEARCH_FAILED，maxResponseBytes 夹紧至 MAX_SAFE_INTEGER", async () => {
    const baseHost = createMemoryHost({ network: { web: true } });
    const cred = await baseHost.writeCredential({
      label: "tavily-r2",
      secret: { plaintext: new TextEncoder().encode("tvly-r2-key") },
    });
    let seenMaxBytes: number | undefined;
    const hostRejectingBytes: typeof baseHost = {
      ...baseHost,
      async prepareModelNetwork(req) {
        seenMaxBytes = req.maxResponseBytes;
        return baseHost.prepareModelNetwork(req);
      },
      async executeModelNetwork() {
        throw createPrologueError("MODEL_RESPONSE_INVALID", "The model response exceeded its byte limit.");
      },
    };
    const surface = createWebSearchSurface({
      responses: createModelResponses(hostRejectingBytes),
      usage: createUsageLedger(),
      selectAdapter: createWebSearchAdapterRegistry([TAVILY]),
      assertReady: () => undefined,
      defaultTimeoutMs: 5_000,
      maxResponseBytes: 1e20,
    });
    await expectErrorCode(
      () =>
        surface.search({
          protocol: "tavily",
          endpoint: "https://api.tavily.com/search",
          credentialRef: cred.ref,
          query: "oversize",
        }),
      "SOURCE_SEARCH_FAILED",
    );
    expect(seenMaxBytes).toBe(Number.MAX_SAFE_INTEGER);

    // 真实 MemoryHost 在进入 onFrame 前强制 maxResponseBytes 抛 MODEL_RESPONSE_INVALID -> 同样统一为 SOURCE_SEARCH_FAILED
    const realMemHost = createMemoryHost({
      network: { web: true },
      script: { frames: ["x".repeat(200)] },
    });
    const realCred = await realMemHost.writeCredential({
      label: "tavily-r2-mem",
      secret: { plaintext: new TextEncoder().encode("tvly-r2-mem-key") },
    });
    const memSurface = createWebSearchSurface({
      responses: createModelResponses(realMemHost),
      usage: createUsageLedger(),
      selectAdapter: createWebSearchAdapterRegistry([TAVILY]),
      assertReady: () => undefined,
      defaultTimeoutMs: 5_000,
      maxResponseBytes: 64,
    });
    await expectErrorCode(
      () =>
        memSurface.search({
          protocol: "tavily",
          endpoint: "https://api.tavily.com/search",
          credentialRef: realCred.ref,
          query: "oversize-mem",
        }),
      "SOURCE_SEARCH_FAILED",
    );
  });

  it("#10 脱敏顺序: redactSurfaceError 密码含 ?/# 不漏 userinfo；audit.ts 路径内嵌密钥不漏尾部路径段", () => {
    const surfaceClean = redactSurfaceError(
      "nav failed https://admin:p?ss@host.example/api?k=1 and https://root:a#b@host.example/x#frag",
    );
    expect(surfaceClean).not.toContain("admin");
    expect(surfaceClean).not.toContain("p?ss");
    expect(surfaceClean).not.toContain("root");
    expect(surfaceClean).not.toContain("a#b");
    expect(surfaceClean).not.toContain("k=1");
    expect(surfaceClean).not.toContain("frag");
    expect(surfaceClean).toContain("https://[redacted]@host.example/api[redacted query]");
    expect(surfaceClean).toContain("https://[redacted]@host.example/x[redacted query]");

    const auditEntry = redactAuditEntry({
      kind: "run-failed",
      seq: 1,
      detail: "open /Users/alice/sk-proj-abcdefgh1234/payroll.csv failed",
    });
    expect(auditEntry.detail).toBe("open [redacted-path] failed");
    expect(auditEntry.detail).not.toContain("payroll.csv");
    expect(auditEntry.detail).not.toContain("sk-proj");
    expect(auditEntry.detail).not.toContain("/Users/alice");
  });

  it("#11 app-data writeBatch: 靠后项 checkedWrite 失败时安全退出且零提交；#13 source NaN 上限防护", async () => {
    // #11: writeBatch 第 2 项校验失败零提交且不影响调用方原始 buffer
    const dir = mkdtempSync(join(tmpdir(), "appdata-r2-batch-"));
    try {
      const host = createNodeHost({ storageRoot: dir });
      const scoped = new ScopedStorage(host.storage, IDENTITY);
      const reg = createCollectionRegistry({ store: scoped, mintRef });
      reg.register({ id: "sec", shapeVersion: 1, sensitivity: "secure-body" });
      const col = reg.open("sec");
      const callerBody = new TextEncoder().encode("secret-1");
      await expectErrorCode(
        () =>
          col.writeBatch([
            { id: "ok-1", expectedVersion: 0, header: { a: 1 }, body: callerBody },
            { id: "bad-2", expectedVersion: 0, header: { raw: new Uint8Array([1, 2]) } },
          ]),
        "APPDATA_HEADER_UNSAFE",
      );
      expect(await col.get("ok-1")).toBeUndefined();
      expect(new TextDecoder().decode(callerBody)).toBe("secret-1");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    // The consumer chooses 500. An invalid per-call value cannot replace the registered limit.
    const sources = createSourceRegistry(undefined, { maxChunks: 500, maxChunkChars: 4000 });
    const src = sources.register({ id: "nan-src", kind: "web-page", label: "NaN Test" });
    const receipt = await ingest({
      registry: sources,
      ref: src.ref,
      items: Array.from({ length: 505 }, (_, i) => ({ origin: `f${i}.md`, read: async () => `item ${i}` })),
      limits: { maxChunkChars: Number.NaN, maxChunks: Number.NaN },
    });
    expect(receipt.truncated).toBe(true);
    expect(receipt.build.chunks).toHaveLength(500);
    const unrestricted = createSourceRegistry();
    const other = unrestricted.register({ id: "no-limit", kind: "web-page", label: "All" });
    const complete = await ingest({ registry: unrestricted, ref: other.ref,
      items: Array.from({ length: 505 }, (_, i) => ({ origin: String(i), read: async () => "part " + i })) });
    expect(complete.truncated).toBeUndefined();
    expect(complete.build.chunks).toHaveLength(505);
    expect(unrestricted.search({ ref: other.ref, query: "504" }).hits).toHaveLength(1);

    const built = sources.build({
      ref: src.ref,
      chunks: [
        { id: "ok", text: "short", origin: "ok.md" },
        { id: "too-long", text: "x".repeat(4_001), origin: "big.md" },
      ],
      limits: { maxChunkChars: Number.NaN, maxChunks: Number.NaN },
    });
    expect(built.chunks.map((c) => c.id)).toEqual(["ok"]);
    expect(built.quarantined.map((q) => q.id)).toEqual(["too-long"]);
  });
});
