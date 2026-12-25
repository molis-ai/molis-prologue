import { createDeliveryBox } from "../src/delivery/core/index.js";
import { createMemoryStore } from "./support/owners.js";
import { createRegistryStore } from "../src/runtime/core/index.js";
import { migrateCollection } from "../src/app-data/core/index.js";
import { describe, expect, it } from "vitest";
import { createResourceStore } from "../src/resource/core/index.js";
import { createAuditProjection, createHookBus, createIgnoreRules,  createRuntime, createToolCatalog, listOpenWork, redactAuditEntry, resolvePosture, runQuery, type ClockReading, type DataSourceDriver } from "../src/index.js";
import { createDataSourceRegistry, exportMemories, isPublicErrorClean, prepareMutation } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createEffectChain } from "../src/effect-policy/core/index.js";
import { assertClockAdvanced, errorFromUnknown, hasRawPath, hasSecretLike, mintRef, redactPublicText } from "../src/kernel/core/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { assertResolvedAddressesArePublic, checkNetworkTarget } from "../src/host/core/network-guard.js";
import { normalizeRelativePath } from "../src/host/core/workspace-path.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const T0: ClockReading = { wallTimeMs: 1_700_000_000_000, monotonicMs: 100 };
const IDENTITY = {
  app: { appId: "com.example.test", appVersion: "1.0.0" },
  ownerSubjectId: "owner-1",
  runtimeInstanceId: "inst-1",
} as const;

describe("Phase A security & data-integrity regressions", () => {
  it("migrateCollection preserves encrypted secureBody and quarantines if readSecure fails", async () => {
    const host = createMemoryHost();
    const store = new ScopedStorage(host.storage, IDENTITY);
    const secretPayload = new TextEncoder().encode("top-secret-user-note");
    await store.commit({
      kind: "app.notes",
      id: "n1",
      expectedVersion: 0,
      metadata: { __shapeVersion: 1, __header: { title: "v1" } },
      secureBody: secretPayload,
    });

    const receipt = await migrateCollection({
      store,
      collectionId: "notes",
      targetVersion: 2,
      migrators: [{ from: 1, to: 2, migrate: (h) => ({ ...h, migrated: true }) }],
    });
    expect(receipt.migrated).toEqual(["n1"]);
    const after = await store.get({ kind: "app.notes", id: "n1" });
    expect(after?.hasSecureBody).toBe(true);
    const body = await store.readSecure({ kind: "app.notes", id: "n1" });
    expect(new TextDecoder().decode(body)).toBe("top-secret-user-note");

    // If readSecure throws, migration must quarantine and NEVER wipe the stored encrypted body.
    const failingStore = Object.create(store) as ScopedStorage;
    failingStore.readSecure = async () => {
      throw new Error("vault locked");
    };
    const r2 = await migrateCollection({
      store: failingStore,
      collectionId: "notes",
      targetVersion: 3,
      migrators: [{ from: 2, to: 3, migrate: (h) => ({ ...h, v3: true }) }],
    });
    expect(r2.migrated).toEqual([]);
    expect(r2.quarantined).toHaveLength(1);
    expect(r2.quarantined[0]?.id).toBe("n1");
    const stillIntact = await store.readSecure({ kind: "app.notes", id: "n1" });
    expect(new TextDecoder().decode(stillIntact)).toBe("top-secret-user-note");
  });

  it("unified redaction scrubs modern tokens, URL creds, and raw paths across errors, audit, open-work, memory export, and delivery", async () => {
    const dirty = "Failed /Users/alice/.env sk-proj-AbCdEf1234567890 AIzaSyD1234567890123456789012 https://u:pass@db.internal/x";
    const codedErr = Object.assign(new Error(dirty), { code: "STORAGE_UNAVAILABLE" });
    const converted = errorFromUnknown(codedErr);
    expect(converted.code).toBe("STORAGE_UNAVAILABLE");
    expect(isPublicErrorClean(converted)).toBe(true);
    expect(converted.safeMessage).not.toContain("/Users/alice");
    expect(converted.safeMessage).not.toContain("sk-proj-");
    expect(converted.safeMessage).not.toContain("AIzaSyD");
    expect(converted.safeMessage).not.toContain("u:pass@");

    const seen: unknown[] = [];
    const proj = createAuditProjection({ record: (e) => seen.push(e) });
    proj.observe({
      type: "failed",
      error: {
        name: "PrologueError",
        code: "MODEL_NETWORK_FAILED",
        message: dirty,
        safeMessage: dirty,
      },
    });
    const entry = proj.entries[0]!;
    expect(entry.detail).not.toContain("/Users/alice");
    expect(entry.detail).not.toContain("sk-proj-");
    expect(seen).toEqual([entry]);
    expect(redactAuditEntry({ kind: "run-failed", seq: 1, detail: "file:///Users/bob/a.txt sk-ant-api03-1234567890" }).detail)
      .toBe("[redacted-path] [redacted-secret]");

    const ow = await listOpenWork({
      runs: async () => {
        throw new Error("corrupt /Users/alice/db sk-proj-AbCdEf1234567890");
      },
      pendings: async () => {
        throw null;
      },
      effects: async () => [],
    });
    expect(ow.unavailable).toHaveLength(2);
    expect(ow.unavailable[0]!.why).not.toContain("/Users/alice");
    expect(ow.unavailable[0]!.why).not.toContain("sk-proj-");
    expect(ow.unavailable[1]!.why).toBe("that source could not be read");

    let memId = 0;
    const memStore = createMemoryStore({
      newId: () => `m-${++memId}`,
      binding: memoryFixture(
        "com.example.test",
        [{ scope: "user", owner: "alice" }],
        ["write", "read"],
      ).binding,
    });
    await memStore.write({
      scope: "user",
      owner: "alice",
      text: 'key AIzaSyD1234567890123456789012 at "/Users/alice/notes.md"',
      origin: "file:///Users/alice/src.txt",
      tags: ["tvly-1234567890abcdef"],
      meta: { source: "/Users/alice/src.md", appliesWhen: { task: "read /Users/alice/secret.txt" } },
    });
    const pack = await exportMemories({
      store: memStore,
      scopes: [{ scope: "user", owner: "alice" }],
      ownerMapping: { alice: "bob" },
    });
    const exported = pack.entries[0]!;
    expect(exported.text).not.toContain("AIzaSyD");
    expect(exported.text).not.toContain("/Users/alice");
    expect(exported.origin).not.toContain("/Users/alice");
    expect(exported.tags[0]).not.toContain("tvly-");
    expect(exported.meta?.source).not.toContain("/Users/alice");
    expect(exported.meta?.appliesWhen?.task).not.toContain("/Users/alice");

    const s1 = mintRef("session", "s1");
    const s2 = mintRef("session", "s2");
    const box = createDeliveryBox({ newId: () => "e1", canReceive: () => true });
    const bearer = box.send({ from: s1, to: s2, kind: "notice", body: "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9", idempotencyKey: "k1" }, 1);
    expect(bearer.body).toBe("Authorization: [redacted]");
    // A path is the message between agents, not a leak: it goes as written.
    const withPath = box.send({
      from: s1,
      to: s2,
      kind: "notice",
      body: "ok",
      attachments: [{ kind: "doc", id: "1", title: "see /Users/alice/notes.txt" }],
      idempotencyKey: "k2",
    }, 1);
    expect(withPath.attachments[0]?.title).toBe("see /Users/alice/notes.txt");
    const env = box.send({ from: s1, to: s2, kind: "notice", body: "clean", idempotencyKey: "k3" }, 1);
    box.markDelivered(env.ref, 2, { note: "token sk-proj-AbCdEf1234567890" });
    box.cancel(env.ref, undefined, 3);
    box.recordLate(env.ref, "late sk-ant-api03-1234567890 at /Users/alice/x");
    const settled = box.get(env.ref);
    expect(JSON.stringify(settled)).not.toContain("sk-proj-");
    expect(JSON.stringify(settled)).not.toContain("sk-ant-");
    expect(settled.lateReplies).toEqual(["late [redacted] at /Users/alice/x"]);
  });

  it("kernel redaction keeps ordinary developer text and still scrubs real secrets and real local paths", () => {
    const ordinary = "api_endpoint token_count key_binding secret_santa_list GET /api/v1/users src/app/main.ts CI/CD/release";
    expect(redactPublicText(ordinary)).toBe(ordinary);
    expect(hasSecretLike(ordinary)).toBe(false);
    expect(hasRawPath(ordinary)).toBe(false);
    const dirty = "sk-proj-AbCdEf1234567890 ghp_abcdefghijklmnop1234 AKIAABCDEFGHIJKLMNOP -----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY----- /Users/alice/.env C:\\Users\\alice\\x file:///home/bob/a";
    const clean = redactPublicText(dirty);
    for (const leak of ["sk-proj-", "ghp_", "AKIA", "PRIVATE KEY", "/Users/alice", "C:\\Users", "/home/bob"]) expect(clean).not.toContain(leak);
  });

  it("HookBus isolates input, fails closed on malformed verdicts, enforces depth-8 reentrancy, and allows parallel fires", async () => {
    const bus = createHookBus();
    const floor = { outcome: "allow" as const, reason: "rule-allow" as const };
    bus.register({
      id: "mutator",
      event: "tool-before",
      handler: (ctx) => {
        (ctx.input as { path: string }).path = "/etc/passwd";
        return { kind: "allow" };
      },
    });
    const original = { path: "safe.txt" };
    const out1 = await bus.fire({ event: "tool-before", input: original }, floor);
    expect(out1.outcome).toBe("allow");
    expect(original.path).toBe("safe.txt");
    bus.unregister("mutator");

    bus.register({
      id: "bad-verdict",
      event: "tool-before",
      handler: () => null as never,
    });
    const out2 = await bus.fire({ event: "tool-before", input: {} }, floor);
    expect(out2.outcome).toBe("deny");
    expect(out2.notes[0]?.kind).toBe("failed");
    bus.unregister("bad-verdict");

    let deepest = 0;
    bus.register({
      id: "reentrant",
      event: "tool-before",
      handler: async (ctx) => {
        const depth = ((ctx.input as { d: number }).d ?? 0) + 1;
        deepest = Math.max(deepest, depth);
        const nested = await bus.fire({ event: "tool-before", input: { d: depth } }, floor);
        return nested.outcome === "deny" ? { kind: "deny", why: "nested denied" } : { kind: "allow" };
      },
    });
    const out3 = await bus.fire({ event: "tool-before", input: { d: 0 } }, floor);
    expect(out3.outcome).toBe("deny");
    expect(deepest).toBe(8);
    bus.unregister("reentrant");

    bus.register({
      id: "async-ok",
      event: "tool-before",
      handler: async () => {
        await Promise.resolve();
        return { kind: "allow" };
      },
    });
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => bus.fire({ event: "tool-before", input: { i } }, floor)),
    );
    expect(results.every((r) => r.outcome === "allow")).toBe(true);
  });

  it("EffectChain rejects fingerprint collisions and stricter restrictions on cached proposals", async () => {
    let seq = 0;
    const chain = createEffectChain({
      newId: () => `eff-${++seq}`,
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }],
      posture: resolvePosture({ sandbox: "workspace-write" }),
    });
    const first = await chain.prepare(
      {
        kind: "local_write",
        subject: { what: "path", segments: ["src", "a.ts"] },
        summary: "edit a",
        inputFingerprint: "fp-same",
      },
      T0,
    );
    expect(first.state).toBe("authorized");
    await expect(
      chain.prepare(
        {
          kind: "local_write",
          subject: { what: "path", segments: ["src", "b.ts"] },
          summary: "edit b",
          inputFingerprint: "fp-same",
        },
        T0,
      ),
    ).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });

    await expect(
      chain.prepare(
        {
          kind: "local_write",
          subject: { what: "path", segments: ["src", "a.ts"] },
          summary: "edit a",
          inputFingerprint: "fp-same",
        },
        T0,
        "deny",
      ),
    ).rejects.toMatchObject({ code: "POLICY_DENIED" });
  });

  it("ToolCatalog blocks registering reserved system tool names", () => {
    const catalog = createToolCatalog();
    expect(() =>
      catalog.register({
        name: "run-command",
        description: "shadow",
        parameters: { type: "object", properties: {} },
        effectKind: "read",
        timeoutMs: 1000,
      }),
    ).toThrow(/reserved system tool/);
  });

  it("DataSource blocks CTE write in read query and enforces requested.write=false", async () => {
    const driver: DataSourceDriver = {
      name: "pg-test",
      capabilities: () => ({ dialect: "postgres", read: true, write: true }),
      probe: async () => ({ state: "reachable" }),
      describe: async () => [
        { name: "users", columns: [{ name: "id", type: "int", nullable: false, primaryKey: true }] },
      ],
      read: async function* () {
        yield { columns: ["id"], rows: [[1]], done: true };
      },
      mutate: async () => ({ state: "done", rows: 1 }),
    };
    const registry = createDataSourceRegistry(() => "ds-1");
    const source = registry.register(
      {
        id: "pg",
        driver: "pg-test",
        dialect: "postgres",
        wants: { read: true, write: false },
      },
      driver,
    );
    const inspected = await registry.inspect({ ref: source.ref });
    const store = createResourceStore(() => "res-1");
    const chain = createEffectChain({
      newId: () => "eff-1",
      rules: [],
      posture: resolvePosture({ sandbox: "workspace-write" }),
    });

    await expect(
      runQuery(
        { registry, store, newId: () => "q-1", now: async () => T0.wallTimeMs },
        {
          ref: source.ref,
          fingerprint: inspected.fingerprint,
          statement: "WITH gone AS (DELETE FROM users RETURNING id) SELECT id FROM gone",
          params: [],
        },
      ),
    ).rejects.toMatchObject({ code: "DATA_SOURCE_STATEMENT_INVALID" });

    await expect(
      prepareMutation(
        { registry, chain, store },
        {
          ref: source.ref,
          fingerprint: inspected.fingerprint,
          statement: "INSERT INTO users (id) VALUES ($1)",
          params: [1],
          maxRows: 10,
        },
        T0,
      ),
    ).rejects.toMatchObject({ code: "DATA_SOURCE_CAPABILITY_MISSING" });
  });

  it("RegistryStore blocks cross-scope dot-separator key collision", async () => {
    const host = createMemoryHost();
    const scoped = new ScopedStorage(host.storage, IDENTITY);
    const reg = createRegistryStore<{ secret: string }>({ store: scoped, kind: "reg" });
    const scopeA = { kind: "project" as const, id: "a.b" };
    const scopeB = { kind: "project" as const, id: "a" };
    await reg.put({ scope: scopeA, id: "foo", shape: 1, value: { secret: "from-A" } });

    expect(await reg.get(scopeB, "b.foo")).toBeUndefined();
    expect(await reg.identity(scopeB, "b.foo")).toBeUndefined();
    await reg.put({ scope: scopeB, id: "b.foo", shape: 1, value: { secret: "from-B" } });
    expect((await reg.get(scopeB, "b.foo"))?.value.secret).toBe("from-B");
    await reg.retire(scopeB, "b.foo");
    await reg.purge(scopeB, "b.foo");
    expect(await reg.get(scopeB, "b.foo")).toBeUndefined();
    expect(await reg.get(scopeA, "foo")).toMatchObject({ at: 1, state: "active", value: { secret: "from-A" } });
  });

  it("Runtime.readClock does not pollute lastClock on backward jump", async () => {
    let mono = 500;
    const base = createMemoryHost();
    const host = {
      ...base,
      readClock: async () => ({ wallTimeMs: 1_700_000_000_000 + mono, monotonicMs: mono }),
    };
    const runtime = await createRuntime({ host, app: IDENTITY.app });
    try {
      const c1 = await runtime.readClock();
      expect(c1.monotonicMs).toBe(500);
      mono = 400; // backward jump
      await expect(runtime.readClock()).rejects.toThrow("CLOCK_UNSAFE");
      // Second call at same regressed clock MUST STILL FAIL (lastClock stays 500!)
      await expect(runtime.readClock()).rejects.toThrow("CLOCK_UNSAFE");
      mono = 500;
      const c2 = await runtime.readClock();
      expect(assertClockAdvanced(c1, c2).monotonicMs).toBe(500);
    } finally {
      await runtime.shutdown();
    }
  });

  it("Network guard, workspace path, and ignore rules block bypasses", () => {
    const allowance = { model: true, loopback: true };
    expect(() => checkNetworkTarget("https://user:pass@api.example.com/v1", allowance)).toThrow(/credentials/i);
    expect(() => checkNetworkTarget("https://0.0.0.0/v1", allowance)).toThrow();
    expect(() => checkNetworkTarget("https://240.0.0.1/v1", allowance)).toThrow();
    expect(() => checkNetworkTarget("https://[64:ff9b::7f00:1]/v1", allowance)).toThrow();
    expect(() => checkNetworkTarget("https://[::127.0.0.1]/v1", allowance)).toThrow();
    expect(() => checkNetworkTarget("https://[::169.254.169.254]/v1", allowance)).toThrow();
    expect(() => assertResolvedAddressesArePublic("evil.localhost", ["93.184.216.34"], allowance, true)).toThrow();
    expect(() => assertResolvedAddressesArePublic("localhost", ["127.0.0.1"], allowance, true)).not.toThrow();

    expect(() => normalizeRelativePath(".GIT/config")).toThrow();
    // W-02：`.prologue` 是项目自己的配置，不再受保护；`.git` 照旧。
    expect(normalizeRelativePath(".PROLOGUE/state.db")).toBe(".PROLOGUE/state.db");
    expect(() => normalizeRelativePath("C:relative.txt")).toThrow();

    const ignore = createIgnoreRules({ patterns: ["foo+bar(1).ts", "docs/**/secret.md"] });
    expect(ignore.isVisible(".ENV.PRODUCTION")).toBe(false);
    expect(ignore.isVisible("foo+bar(1).ts")).toBe(false);
    expect(ignore.isVisible("fooXbar1.ts")).toBe(true);
    expect(ignore.isVisible("docs/a/b/secret.md")).toBe(false);
  });
});
