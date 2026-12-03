import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createAuditProjection,
  createEvidenceLedger,
  createRuntime,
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
import { createUsageLedger } from "../src/model/core/index.js";
import { redactDriverError } from "../src/data-source/core/registry.js";
import { assertReadOnlyStatement, pragmaWrites, withStatementWrites } from "../src/data-source/core/statement.js";
import { actPicture, redactSurfaceError } from "../src/ui-control/core/surface.js";
import {
  chunkText,
  createSourceRegistry,
  createWebSearchAdapterRegistry,
  createWebSearchSurface,
  ingest,
} from "../src/source/core/index.js";
import { TAVILY } from "../src/source/plugin/tavily.js";
import { createMemoryStore, type MemoryRowStore, type MemoryStoredRow } from "../src/memory/core/index.js";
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
    const runtime = await createRuntime({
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
      const deps = { registry, chain: runtime.effects, store: runtime.resources };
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
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), rules: ALLOW_SURFACE });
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
    const runtime = await createRuntime({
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
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: ALLOW_SURFACE,
      surfaces: {
        screenshots: "allow-raw",
        limits: { observationTtlMs: 30_000, maxObservationBytes: 64 },
      },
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
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), rules: ALLOW_SURFACE });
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
      host: spyHost,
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

    // maxResponseBytes 传入 Host 且 onFrame 超限主动取消并报错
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
      async executeModelNetwork({ onFrame }) {
        onFrame("a".repeat(200));
        return "completed";
      },
      async cancelModelNetwork() {
        cancelledHandle = true;
      },
    };
    const boundedSurface = createWebSearchSurface({
      host: fakeHost,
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
      },
      async list() {
        return [...persisted.values()].map((value) => ({ value }));
      },
      async purge(_scope: { readonly kind: "global" }, id: string) {
        persisted.delete(id);
      },
    };
    let seq = 0;
    const reg = createArtifactRegistry({ newId: () => `art-${++seq}`, store });

    // 候选改过再晋升 -> previous 清空，revert 绝不能把 published 退回 candidate
    putDelayMs = 0;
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
      async list(): Promise<readonly { readonly value: StoredArtifact }[]> {
        const corruptRows: { readonly value: StoredArtifact }[] = JSON.parse(
          '[{"value":null},{"value":{"id":"corrupt","state":"bogus"}}]',
        );
        return [
          ...corruptRows,
          ...[...persisted.values()].map((value) => ({ value })),
        ];
      },
    };
    const reg2 = createArtifactRegistry({ newId: () => `art2-${++seq}`, store: badListStore });
    await reg2.hydrate();
    expect(reg2.get(cand.ref)?.state).toBe("published");
    expect(reg2.get(cand2.ref)?.state).toBe("published");
    expect(reg2.list()).toHaveLength(2);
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
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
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
      const deps = { registry, chain: runtime.effects, store: runtime.resources };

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
    const runtime = await createRuntime({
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
      const runtime2 = await createRuntime({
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
