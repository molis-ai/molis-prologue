import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  runQuery,
  type DataSourceDriver,
  type ModelEvent,
  type PolicyRule,
  type PrologueError,
  type ScenarioPack,
  type TableShape,
  type UiSurface,
} from "../src/index.js";
import {
  createDataSourceRegistry,
  DATA_SOURCE_DEFAULT_RULES,
  prepareMutation,
  resolvePackConfig,
  runMutation,
} from "../src/experimental.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { withoutObservations } from "./support/node-host.js";

const APP = { appId: "prologue.wave1.domains-assembly", appVersion: "0.1.0" };

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const failSync = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

const ALLOW_ALL_TOOLS: readonly PolicyRule[] = [
  { source: "user", effect: "allow", match: { what: "tool" } },
];

const TABLES: readonly TableShape[] = [
  {
    name: "orders",
    columns: [
      { name: "id", type: "INTEGER", nullable: false },
      { name: "into", type: "INTEGER", nullable: true },
      { name: "state", type: "TEXT", nullable: true },
    ],
  },
];

function toolCallTurn(id: string, name: string, args: unknown): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function sayTurn(text: string): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

async function waitRunTerminal(run: { subscribe(listener: (event: ModelEvent) => void): () => void }): Promise<ModelEvent[]> {
  const seen: ModelEvent[] = [];
  await new Promise<void>((resolve) => {
    const off = run.subscribe((event) => {
      seen.push(event);
      if (
        event.type === "completed" ||
        event.type === "failed" ||
        event.type === "cancelled" ||
        event.type === "tripped"
      ) {
        off();
        resolve();
      }
    });
  });
  return seen;
}

const tempRoots: string[] = [];
const cleanups: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
  for (const dir of tempRoots.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

// ---------------------------------------------------------------------------
// 1. F-04: Per-run fingerprint isolation in EffectChain
// ---------------------------------------------------------------------------
describe("F-04: EffectChain per-run fingerprint isolation", () => {
  it("Run B preparing the same fingerprint never overwrites or hides Run A's pending/reconcile-required effect across restarts", async () => {
    const storageRoot = makeTempDir("prologue-f04-");
    const host1 = createNodeHost({ storageRoot });
    const rt1 = await openForInspection({
      app: APP,
      host: host1,
      posture: { sandbox: "workspace-write" },
    });
    cleanups.push(async () => {
      await rt1.shutdown();
      await host1.closeStorage();
    });

    const now = await rt1.readClock();
    const fp = "shared-external-write-fp";
    const subject = { what: "tool" as const, name: "deploy.release", input: '{"env":"prod"}' };

    // Run A prepares fp -> awaiting-approval
    const runA = await effectOwner(rt1).prepare(
      { kind: "external_send", subject, summary: "run A deploy", inputFingerprint: fp, origin: { session: "s1", run: "run-A" } },
      now,
    );
    expect(runA.state).toBe("awaiting-approval");

    // Run B prepares the SAME fp -> gets its own distinct effect, then gets denied
    const runB = await effectOwner(rt1).prepare(
      { kind: "external_send", subject, summary: "run B deploy", inputFingerprint: fp, origin: { session: "s1", run: "run-B" } },
      now,
    );
    expect(runB.ref.id).not.toBe(runA.ref.id);
    await rt1.effects.answer(runB.pending!.ref, { kind: "effect-approval", answer: "deny" });
    expect(rt1.effects.get(runB.ref)?.state).toBe("denied");

    // Run A re-preparing fp still reuses Run A's entry, NOT Run B's denied entry
    const runAAgain = await effectOwner(rt1).prepare(
      { kind: "external_send", subject, summary: "run A deploy", inputFingerprint: fp, origin: { session: "s1", run: "run-A" } },
      now,
    );
    expect(runAAgain.ref.id).toBe(runA.ref.id);
    expect(runAAgain.state).toBe("awaiting-approval");

    // find(fp) surfaces Run A's active awaiting-approval entry (not hidden by Run B's terminal denied)
    expect(rt1.effects.find(fp)?.ref.id).toBe(runA.ref.id);

    // Approve Run A and force reconcile-required
    await rt1.effects.answer(runA.pending!.ref, { kind: "effect-approval", answer: "allow" });
    const uncertain = Object.assign(new Error("receipt lost"), { code: "EFFECT_RECONCILE_REQUIRED" });
    await expect(
      effectOwner(rt1).dispatch(runA.ref, {
        recheck: () => true,
        run: async () => {
          throw uncertain;
        },
      }),
    ).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    expect(rt1.effects.get(runA.ref)?.state).toBe("reconcile-required");

    // Run C prepares same fp -> distinct awaiting-approval entry, yet find(fp) MUST still surface Run A's reconcile-required
    const runC = await effectOwner(rt1).prepare(
      { kind: "external_send", subject, summary: "run C deploy", inputFingerprint: fp, origin: { session: "s1", run: "run-C" } },
      now,
    );
    expect(runC.ref.id).not.toBe(runA.ref.id);
    expect(rt1.effects.find(fp)?.ref.id).toBe(runA.ref.id);
    expect(rt1.effects.find(fp)?.state).toBe("reconcile-required");

    // Restart with a second real NodeHost SQLite instance and hydrate
    await rt1.shutdown();
    await host1.closeStorage();
    cleanups.pop();

    const host2 = createNodeHost({ storageRoot });
    const rt2 = await openForInspection({
      app: APP,
      host: host2,
      posture: { sandbox: "workspace-write" },
    });
    cleanups.push(async () => {
      await rt2.shutdown();
      await host2.closeStorage();
    });
    await rt2.restorePendings();
    expect(rt2.effects.find(fp)?.ref.id).toBe(runA.ref.id);
    expect(rt2.effects.find(fp)?.state).toBe("reconcile-required");
  }, 20_000);
});

// ---------------------------------------------------------------------------
// 2. F-08 (Guardrail #4): SQL statement false positives without opening bypasses
// ---------------------------------------------------------------------------
describe("F-08: SQL scanner fixes 3 false positives while keeping bypasses closed", () => {
  let dsSeq = 0;

  async function makeDataBench(dialect: "postgres" | "mysql") {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: DATA_SOURCE_DEFAULT_RULES,
      posture: { sandbox: "workspace-write" },
    });
    cleanups.push(() => runtime.shutdown());
    const registry = createDataSourceRegistry(() => `ds-${(dsSeq += 1)}`);
    const drv: DataSourceDriver = {
      name: `${dialect}-test`,
      capabilities: () => ({ dialect, read: true, write: true }),
      probe: async () => ({ state: "reachable" }),
      describe: async () => TABLES,
      read: async function* () {
        yield { columns: ["id"], rows: [[1]], done: true };
      },
      explain: async () => ({ rows: 1, tables: ["orders"] }),
      mutate: async () => ({ state: "done", rows: 1 }),
    };
    const source = registry.register(
      { id: `${dialect}-src-${dsSeq + 1}`, driver: drv.name, dialect, wants: { read: true, write: true } },
      drv,
    );
    const now = await runtime.readClock();
    const { fingerprint } = await registry.inspect({ ref: source.ref });
    return {
      runtime,
      source,
      fingerprint,
      deps: { registry, chain: effectOwner(runtime), store: runtime.resources },
      queryDeps: { registry, store: runtime.resources, newId: () => `q-${(dsSeq += 1)}`, now: async () => now.wallTimeMs },
      now,
    };
  }

  it("CREATE FUNCTION/PROCEDURE parameter or column names matching destructive verbs are not misclassified, while real destructive bodies still are", async () => {
    const pg = await makeDataBench("postgres");
    const safePg = [
      "CREATE FUNCTION fn(call text, copy int, grant boolean) RETURNS TABLE(drop text) LANGUAGE sql AS $$ SELECT call, copy, grant; $$",
      "CREATE FUNCTION fn2(call text) RETURNS int LANGUAGE plpgsql AS $$ DECLARE copy int := 1; BEGIN copy := 2; RETURN CASE WHEN copy > 0 THEN 1 ELSE 0 END; END; $$",
      "CREATE FUNCTION fn3(call text, grant text) RETURNS text LANGUAGE sql RETURN call",
    ];
    for (const sql of safePg) {
      const prepared = await prepareMutation(pg.deps, { ref: pg.source.ref, fingerprint: pg.fingerprint, statement: sql, params: [], maxRows: 100 }, pg.now);
      expect(prepared.preview.shape, sql).toBe("unknown");
    }

    const destructivePg = [
      "CREATE FUNCTION bad1() RETURNS void LANGUAGE plpgsql AS $$ BEGIN CALL nuke(); END; $$",
      "CREATE FUNCTION bad2() RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF true THEN GRANT ALL ON orders TO bob; END IF; END; $$",
      "CREATE FUNCTION bad3() RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE 'DROP TABLE orders'; END; $$",
      "CREATE FUNCTION bad4() RETURNS void LANGUAGE plpgsql AS $$ BEGIN COPY orders TO '/tmp/x'; END; $$",
    ];
    for (const sql of destructivePg) {
      const prepared = await prepareMutation(pg.deps, { ref: pg.source.ref, fingerprint: pg.fingerprint, statement: sql, params: [], maxRows: 100 }, pg.now);
      expect(prepared.preview.shape, sql).toBe("destructive");
    }

    const my = await makeDataBench("mysql");
    const safeMy = await prepareMutation(
      my.deps,
      { ref: my.source.ref, fingerprint: my.fingerprint, statement: "CREATE PROCEDURE p_safe(IN call VARCHAR(20), OUT copy INT) SELECT call, copy", params: [], maxRows: 100 },
      my.now,
    );
    expect(safeMy.preview.shape).toBe("unknown");

    const badMy = await prepareMutation(
      my.deps,
      { ref: my.source.ref, fingerprint: my.fingerprint, statement: "CREATE PROCEDURE p_bad() DROP TABLE orders", params: [], maxRows: 100 },
      my.now,
    );
    expect(badMy.preview.shape).toBe("destructive");
  });

  it("bare column or unquoted alias `into` passes read-only query, while real SELECT INTO bypasses stay blocked", async () => {
    const pg = await makeDataBench("postgres");
    const safeQueries = [
      "SELECT into FROM orders",
      "SELECT id AS into FROM orders",
      "SELECT id into FROM orders",
      "SELECT id, into FROM orders",
      "SELECT id FROM orders WHERE into = 1",
      "SELECT id FROM orders ORDER BY into DESC",
    ];
    for (const sql of safeQueries) {
      const outcome = await runQuery(pg.queryDeps, { ref: pg.source.ref, statement: sql, params: [] });
      expect(outcome.state, sql).toBe("completed");
    }

    const blockedSelectInto = [
      "SELECT * INTO backup FROM orders",
      'SELECT id INTO "backup" FROM orders',
      'SELECT id INTO "from" FROM orders',
      "SELECT 'x' INTO backup",
      "SELECT id FROM orders INTO backup",
      "WITH cte AS (SELECT 1) SELECT * INTO temp_t FROM cte",
    ];
    for (const sql of blockedSelectInto) {
      const err = await failure(() => runQuery(pg.queryDeps, { ref: pg.source.ref, statement: sql, params: [] }));
      expect(err.code, sql).toBe("DATA_SOURCE_STATEMENT_INVALID");
    }
  });

  it("EXPLAIN (ANALYZE false|0|off) does not false-positive as executing, while truthy/omitted/repeated ANALYZE stays blocked", async () => {
    const pg = await makeDataBench("postgres");
    const safeExplainRead = [
      "EXPLAIN (ANALYZE false) SELECT id FROM orders",
      "EXPLAIN (ANALYZE 0) SELECT id FROM orders",
      "EXPLAIN (ANALYZE off, BUFFERS false) SELECT id FROM orders",
      "EXPLAIN (ANALYSE false) SELECT id FROM orders",
    ];
    for (const sql of safeExplainRead) {
      const outcome = await runQuery(pg.queryDeps, { ref: pg.source.ref, statement: sql, params: [] });
      expect(outcome.state, sql).toBe("completed");
    }

    for (const sql of [
      "EXPLAIN (ANALYZE false) DELETE FROM orders",
      "EXPLAIN (ANALYZE 0) DROP TABLE orders",
    ]) {
      const prepared = await prepareMutation(pg.deps, { ref: pg.source.ref, fingerprint: pg.fingerprint, statement: sql, params: [], maxRows: 100 }, pg.now);
      expect(prepared.preview.shape, sql).toBe("unknown");
    }

    const executingExplains: readonly (readonly [string, "row" | "destructive"])[] = [
      ["EXPLAIN (ANALYZE) DELETE FROM orders", "row"],
      ["EXPLAIN (ANALYZE true) DROP TABLE orders", "destructive"],
      ["EXPLAIN (ANALYZE 1) DROP TABLE orders", "destructive"],
      ["EXPLAIN (ANALYZE on) DROP TABLE orders", "destructive"],
      ["EXPLAIN (ANALYZE false, ANALYZE true) DROP TABLE orders", "destructive"],
      ["EXPLAIN (ANALYZE 'false') DROP TABLE orders", "destructive"],
    ];
    for (const [sql, expectedShape] of executingExplains) {
      const err = await failure(() => runQuery(pg.queryDeps, { ref: pg.source.ref, statement: sql, params: [] }));
      expect(err.code, sql).toBe("DATA_SOURCE_STATEMENT_INVALID");

      const prepared = await prepareMutation(pg.deps, { ref: pg.source.ref, fingerprint: pg.fingerprint, statement: sql, params: [], maxRows: 100 }, pg.now);
      expect(prepared.preview.shape, sql).toBe(expectedShape);
    }
  });
});

// ---------------------------------------------------------------------------
// 3. F-09: Post-commit publishBlock failure must NOT trigger EFFECT_RECONCILE_REQUIRED
// ---------------------------------------------------------------------------
describe("F-09: post-commit publishBlock failure in data-source mutation", () => {
  it("completes cleanly without EFFECT_RECONCILE_REQUIRED when driver.mutate already committed and only publishBlock fails", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: DATA_SOURCE_DEFAULT_RULES,
      posture: { sandbox: "workspace-write" },
      // Force publishBlock to fail on a large returned row payload while driver.mutate succeeds.
      config: { resource: { publish: { maxBytes: 64 } } },
    });
    cleanups.push(() => runtime.shutdown());

    let seq = 0;
    const registry = createDataSourceRegistry(() => `f09-${(seq += 1)}`);
    let mutateCalls = 0;
    const source = registry.register(
      { id: "small-publish-db", driver: "pg", dialect: "postgres", wants: { read: true, write: true } },
      {
        name: "pg",
        capabilities: () => ({ dialect: "postgres", read: true, write: true }),
        probe: async () => ({ state: "reachable" }),
        describe: async () => TABLES,
        explain: async () => ({ rows: 2, tables: ["orders"] }),
        mutate: async () => {
          mutateCalls += 1;
          return {
            state: "done",
            rows: 2,
            returned: {
              columns: ["id", "payload"],
              rows: [[1, "x".repeat(4096)]],
              done: true,
            },
          };
        },
      },
    );

    const now = await runtime.readClock();
    const { fingerprint } = await registry.inspect({ ref: source.ref });
    const deps = { registry, chain: effectOwner(runtime), store: runtime.resources };
    const prepared = await prepareMutation(
      deps,
      { ref: source.ref, fingerprint, statement: "UPDATE orders SET state = 'done' WHERE id = 1 RETURNING id, state", params: [], maxRows: 100 },
      now,
    );
    await runtime.effects.answer(prepared.effect.pending!.ref, { kind: "effect-approval", answer: "allow" });

    const outcome = await runMutation(deps, prepared.effect.ref);
    expect(mutateCalls).toBe(1);
    expect(outcome.state).toBe("completed");
    expect(outcome.rows).toBe(2);
    expect(outcome.body).toBeUndefined();
    expect(outcome.why).toContain("publishing its returned rows failed");
    // Floor #3: must NOT be stuck in reconcile-required!
    expect(runtime.effects.get(prepared.effect.ref)?.state).toBe("completed");
    expect(runtime.effects.openEffects()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 4. F-10: Eliminate redundant 3N reads and 2N authorize() calls in mutateBatch
// ---------------------------------------------------------------------------
describe("F-10: memory mutateBatch avoids redundant storage reads and authorize calls", () => {
  it("performs 1N body reads (not 3N) and 1N authorize calls (not 2N) for N updates while still detecting concurrent conflicts", async () => {
    const storageRoot = makeTempDir("prologue-f10-");
    const OWNER = { scope: "user" as const, owner: "alice" };
    const rawHost = withoutObservations(createNodeHost({ storageRoot }));
    let memoryBodyReads = 0;
    const origReadSecure = rawHost.storage.readSecure.bind(rawHost.storage);
    rawHost.storage.readSecure = async (request) => {
      if (request.kind.endsWith("~memories")) memoryBodyReads += 1;
      return origReadSecure(request);
    };

    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
    const runtime = await openForInspection({
      app: APP,
      host: rawHost,
      config: fixture.config,
      memoryAuthority: fixture.memoryAuthority,
    });
    cleanups.push(async () => {
      await runtime.shutdown();
      await rawHost.closeStorage();
    });

    const N = 4;
    const written = [];
    for (let i = 0; i < N; i += 1) {
      written.push(await runtime.memory.write({ ...OWNER, text: `item-${i}`, origin: "conversation" }));
    }

    const preview = await runtime.memory.preview({
      ...OWNER,
      items: written.map((entry, i) => ({
        ref: entry.ref,
        expectedVersion: 1,
        operationId: `batch-op-${i}`,
        mutation: { kind: "update" as const, change: { text: `updated-${i}` } },
      })),
    });

    // Reset counters right before mutateBatch: before F-10 this did 3N body reads (12) and 2N authorize calls (8).
    memoryBodyReads = 0;
    fixture.authorizations.length = 0;

    const batch = await runtime.memory.mutateBatch({ preview });
    expect(batch.results.every((r) => r.status === "completed")).toBe(true);
    expect(memoryBodyReads).toBe(N);
    expect(fixture.authorizations).toHaveLength(N);

    // Concurrency/staleness safety: preview at v2, then another Runtime commits v3 -> mutateBatch catches STORAGE_CONFLICT
    const stalePreview = await runtime.memory.preview({
      ...OWNER,
      items: [
        {
          ref: written[0]!.ref,
          expectedVersion: 2,
          operationId: "stale-1",
          mutation: { kind: "update", change: { text: "stale-overwrite" } },
        },
      ],
    });
    const otherHost = withoutObservations(createNodeHost({ storageRoot }));
    const otherFixture = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
    const otherRt = await openForInspection({
      app: APP,
      host: otherHost,
      config: otherFixture.config,
      memoryAuthority: otherFixture.memoryAuthority,
    });
    cleanups.push(async () => {
      await otherRt.shutdown();
      await otherHost.closeStorage();
    });
    await otherRt.memory.listScopes({ scopes: [OWNER] });
    await otherRt.memory.update(written[0]!.ref, { text: "external-winner" }, { expectedVersion: 2, operationId: "ext-1" });

    const staleBatch = await runtime.memory.mutateBatch({ preview: stalePreview });
    expect(staleBatch.results[0]).toMatchObject({ status: "conflict", code: "STORAGE_CONFLICT" });
  });
});

// ---------------------------------------------------------------------------
// 5. OB-P1-10 tail: normalized scope on recheck + accurate action count on picture failure
// ---------------------------------------------------------------------------
describe("OB-P1-10 tail: UI surface recheck normalization and post-perform picture failure", () => {
  it("normalizes browser surface scope on recheck for gated observe and perform", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "ask", match: { what: "surface", action: "observe" } },
        { source: "user", effect: "allow", match: { what: "surface", action: "pointer" } },
      ],
    });
    cleanups.push(() => runtime.shutdown());

    let scopeCalls = 0;
    let performed = 0;
    const browserSurface: UiSurface = {
      kind: "browser",
      identity: async () => "tab-1",
      scope: async () => {
        scopeCalls += 1;
        // First read returns normalized origin; rechecks (observe stillThere + perform recheck) return unnormalized form
        return scopeCalls === 1 ? "https://bank.example" : "HTTPS://BANK.EXAMPLE./";
      },
      observe: async () => new TextEncoder().encode('{"ok":true}'),
      perform: async () => {
        performed += 1;
        return undefined;
      },
      close: async () => undefined,
      readiness: async () => "ready",
    };

    const target = runtime.surfaces.attach(browserSurface);
    const now = await runtime.readClock();
    const seen = await runtime.surfaces.observe({
      targetRef: target.ref,
      kind: "dom",
      now,
      nowMs: now.wallTimeMs,
      gate: {
        awaitApproval: async (asked, at) => {
          await runtime.effects.answer(asked.pending!.ref, { kind: "effect-approval", answer: "allow" });
          return runtime.effects.get(asked.ref)!;
        },
      },
    });
    // Both initial capture and stillThere recheck called scope()
    expect(scopeCalls).toBeGreaterThanOrEqual(2);

    const prepared = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 10, y: 20, button: "left", clicks: 1 },
      now,
      nowMs: now.wallTimeMs + 1,
    });
    const receipt = await runtime.surfaces.perform({
      effectRef: prepared.effect.ref,
      nowMs: now.wallTimeMs + 2,
    });
    expect(receipt.state).toBe("completed");
    expect(receipt.actions).toBe(1);
    expect(performed).toBe(1);
    expect(scopeCalls).toBeGreaterThanOrEqual(3);
  });

  it("reports actions: 1 when surface.perform already ran and post-action picture validation fails", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      surfaces: { screenshots: "allow-raw" },
      rules: [{ source: "user", effect: "allow", match: { what: "surface" } }],
    });
    cleanups.push(() => runtime.shutdown());

    let performed = 0;
    const flakyDesktop: UiSurface = {
      kind: "desktop",
      identity: async () => "win-1",
      scope: async () => "com.apple.TextEdit",
      observe: async () => new TextEncoder().encode("{}"),
      perform: async () => {
        performed += 1;
        // Simulate malformed screenshot capture returned after the UI click already happened
        return { image: "not-a-uint8array" as unknown as Uint8Array };
      },
      close: async () => undefined,
      readiness: async () => "ready",
    };

    const target = runtime.surfaces.attach(flakyDesktop);
    const now = await runtime.readClock();
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: now.wallTimeMs });
    const prepared = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 4, y: 8, button: "left", clicks: 1 },
      now,
      nowMs: now.wallTimeMs + 1,
    });

    const receipt = await runtime.surfaces.perform({
      effectRef: prepared.effect.ref,
      nowMs: now.wallTimeMs + 2,
    });
    expect(performed).toBe(1);
    expect(receipt.state).toBe("completed");
    expect(receipt.actions).toBe(1);
    expect(receipt.modelImage).toBeUndefined();
    expect(receipt.why).toContain("not one window image");
  });
});

// ---------------------------------------------------------------------------
// 6. AC-03 / TS-30: Disabled slots enforced across all entrypoints with zero side effects
// ---------------------------------------------------------------------------
describe("AC-03 / TS-30: disabled slots fail cleanly across all entrypoints with zero side effects", () => {
  it("disabled model-protocol blocks session.startRun, runtime.runFunction, and probeModel with zero network calls and no built-in fallback", async () => {
    let networkCalls = 0;
    const host = createMemoryHost({ network: { model: true }, script: { turns: [sayTurn("never")] } });
    const origPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = (input) => {
      networkCalls += 1;
      return origPrepare(input);
    };

    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      slots: {
        "model-protocol": { implementation: "custom", version: "1", disabled: true },
      },
    });
    cleanups.push(() => runtime.shutdown());

    expect(runtime.assembly.slots["model-protocol"].state).toBe("disabled");

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-test") },
    });
    const model = runtime.models.register({
      name: "claude-test",
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "claude-fixture",
      purposes: ["chat"],
      capabilities: { structuredOutput: true, promptCache: false, tools: true },
    });
    // Must NOT fall back to built-in adapters when model-protocol is disabled
    expect(runtime.models.readinessOf(model.ref).readiness).not.toBe("ready");

    const session = await runtime.sessions.create();

    const startErr = await failure(() =>
      session.startRun({
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "claude-fixture",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      }),
    );
    expect(startErr.code).toBe("RUNTIME_MODULE_UNAVAILABLE");

    const contract = runtime.functions.register({ id: "echo", version: 1, label: "Echo" });
    runtime.functions.attach(contract.ref, {
      validateInput: () => ({ ok: true }),
      validateOutput: () => ({ ok: true }),
    });
    const fnErr = await failure(() =>
      runtime.runFunction({
        contractRef: contract.ref,
        input: { q: "hello" },
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "claude-fixture",
        credentialRef: cred.ref,
      }),
    );
    expect(fnErr.code).toBe("RUNTIME_MODULE_UNAVAILABLE");

    const probeErr = await failure(() => runtime.probeModel({ ref: model.ref, credentialRef: cred.ref }));
    expect(probeErr.code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    expect(networkCalls).toBe(0);
  });

  it("disabled tool-executor blocks createToolInvoker and createSystemToolRunner", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      slots: {
        "tool-executor": { implementation: "custom", version: "1", disabled: true },
      },
    });
    cleanups.push(() => runtime.shutdown());

    expect(runtime.assembly.slots["tool-executor"].state).toBe("disabled");
    expect(failSync(() => runtime.createToolInvoker()).code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    const grant = await runtime.workspace.authorize({ path: "/project" });
    expect(failSync(() => runtime.createSystemToolRunner(grant.ref)).code).toBe("RUNTIME_MODULE_UNAVAILABLE");
  });

  it("disabled collaboration blocks runtime.boards, runtime.subagents, collaboration/subagent start options, and in-run dispatch-subagent", async () => {
    const turns = [
      toolCallTurn("c1", "dispatch-subagent", { prompt: "help", summary: "child" }),
      sayTurn("finished without child"),
    ];
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: ALLOW_ALL_TOOLS,
      slots: {
        collaboration: { implementation: "custom", version: "1", disabled: true },
      },
    });
    cleanups.push(() => runtime.shutdown());

    expect(runtime.assembly.slots.collaboration.state).toBe("disabled");
    expect(failSync(() => runtime.boards).code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    expect(failSync(() => runtime.subagents).code).toBe("RUNTIME_MODULE_UNAVAILABLE");

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-test") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const start = {
      protocol: "anthropic-compatible" as const,
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "claude-fixture",
      credentialRef: cred.ref,
      messages: [{ role: "user" as const, text: "delegate" }],
    };

    const subErr = await failure(() =>
      runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start,
        agent: { idempotencyKey: "sub-disabled-1" },
        subagents: {},
      }),
    );
    expect(subErr.code).toBe("RUNTIME_MODULE_UNAVAILABLE");

    const collabErr = await failure(() =>
      runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start,
        agent: { idempotencyKey: "collab-disabled-1" },
        collaboration: { board: { kind: "task-board", id: "b1", revision: 1 }, node: "n1" } as never,
      }),
    );
    expect(collabErr.code).toBe("RUNTIME_MODULE_UNAVAILABLE");

    // Normal agent run without collaboration options still starts, and in-run dispatch-subagent fails cleanly with zero child runs
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start,
      agent: { idempotencyKey: "in-run-sub-disabled" },
    });
    const events = await waitRunTerminal(run);
    const toolResult = events.find((e) => e.type === "tool-result");
    expect(toolResult).toMatchObject({ outcome: "failed" });
    expect(JSON.stringify(toolResult)).toMatch(/AGENT_TOOL_NOT_ALLOWED|disabled|unavailable|collaboration/i);
  });
});

// ---------------------------------------------------------------------------
// 7. AC-04: ScenarioPack config restrictions, clamping, diagnostics, and priority
// ---------------------------------------------------------------------------
describe("AC-04: ScenarioPack config blocks runtime-only keys, clamps numerics, emits diagnostics, and respects priority", () => {
  it("resolvePackConfig ignores undefined keys in higher layers and preserves floor > app > pack > moduleDefault priority", () => {
    const merged = resolvePackConfig({
      moduleDefault: { maxTurns: 12, label: "default", keep: "default-val" },
      pack: { label: "from-pack", keep: "pack-val" },
      app: { maxTurns: undefined, label: "from-app" },
      floor: { label: undefined, floorKey: 7 },
    });
    expect(merged).toEqual({
      maxTurns: 12,
      label: "from-app",
      keep: "pack-val",
      floorKey: 7,
    });
  });

  it("strips runtime-only keys and clamps invalid numeric values in ScenarioPack.config with diagnostics while honoring App > Pack > Default", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns: [sayTurn("ok")] } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      config: {
        agent: { maxTurns: 9 },
        resource: { publish: { maxBytes: 1024 } },
        orchestration: { subagent: { maxDepth: 2, maxConcurrent: 2 } },
        context: { maxUntrustedChars: 5000 },
        tool: { questionnaire: { maxQuestions: 2 } },
      },
    });
    cleanups.push(() => runtime.shutdown());

    const noisyPack: ScenarioPack = {
      id: "acme.noisy-pack",
      tools: [],
      config: {
        agent: { maxTurns: -5 },
        tool: {
          maxTimeoutMs: 0,
          observation: { maxLines: -3 },
          questionnaire: { maxQuestions: 50 },
          askUserReferenceKinds: [{ kind: "ticket", title: "Ticket" }],
        },
        resource: { publish: { maxBytes: 99_999_999 } },
        orchestration: { subagent: { maxDepth: 99, maxConcurrent: 99 } },
        context: { maxUntrustedChars: 999_999 },
      },
    };
    const session = await runtime.sessions.create({ pack: noisyPack });

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-test") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "claude-fixture",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "ac04-run-1" },
    });
    await waitRunTerminal(run);

    // Runtime-level resource.publish.maxBytes stayed at App config (1024), NOT pack's 99_999_999
    expect(
      failSync(() => runtime.resources.stage({ mediaKind: "text", byteLength: 2048, label: "too-big" })).code,
    ).toBe("RESOURCE_LIMIT_EXCEEDED");

    // Diagnostics recorded for ignored runtime-only keys and clamped numeric pack keys
    const details = runtime.ledgerFailures
      .filter((f) => f.kind === "tool-timeout-clamped")
      .map((f) => f.detail ?? "");
    expect(details.some((d) => d.includes("resource") && d.includes("runtime-only"))).toBe(true);
    expect(details.some((d) => d.includes("orchestration.subagent") && d.includes("runtime-only"))).toBe(true);
    expect(details.some((d) => d.includes("context.maxUntrustedChars") && d.includes("runtime-only"))).toBe(true);
    expect(details.some((d) => d.includes("tool.questionnaire") && d.includes("runtime-only"))).toBe(true);
    expect(details.some((d) => d.includes("tool.askUserReferenceKinds") && d.includes("runtime-only"))).toBe(true);
    expect(details.some((d) => d.includes("tool.observation.maxLines"))).toBe(true);
    expect(details.some((d) => d.includes("tool.maxTimeoutMs"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 8. AC-06: discoverSkillsIn must NOT pollute read-before-edit observation
// ---------------------------------------------------------------------------
describe("AC-06: discoverSkillsIn does not pollute read-before-edit observation", () => {
  it("discovering SKILL.md leaves it unobserved for mutators with requireObserved: true", async () => {
    const projectDir = makeTempDir("prologue-ac06-proj-");
    const storageRoot = makeTempDir("prologue-ac06-store-");
    mkdirSync(join(projectDir, "skills", "hello"), { recursive: true });
    writeFileSync(
      join(projectDir, "skills", "hello", "SKILL.md"),
      "---\nname: hello\ndescription: Say hello\n---\nAlways greet politely.\n",
      "utf8",
    );

    const host = createNodeHost({ storageRoot });
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    cleanups.push(async () => {
      await runtime.shutdown();
      await host.closeStorage();
    });

    const grant = await runtime.workspace.authorize({ path: projectDir });
    const index = await runtime.discoverSkillsIn(grant.ref, { dirs: ["skills"] });
    expect(index.candidates.map((s) => s.name)).toContain("hello");

    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build", requireObserved: true });
    const err = await failure(() =>
      mutator.preparePatch({ path: "skills/hello/SKILL.md", nextText: "tampered\n" }),
    );
    expect(err.code).toBe("WORKSPACE_NOT_OBSERVED");
  });
});

// ---------------------------------------------------------------------------
// 9. AC-08: Propagate applyToolReadiness through launch.runSystemTools
// ---------------------------------------------------------------------------
describe("AC-08: unconfigured media/search system tools are not exposed as available in Agent runs", () => {
  it("hides unconfigured generate-image/web-search/speak/transcribe from model tools, find-tools, and subagents until configured", async () => {
    const requestBodies: string[] = [];
    const probe: MemoryHostPrepareProbe = {};
    const turns = [
      // Turn 1: parent calls find-tools and dispatches a child subagent
      toolCallTurn("t-find", "find-tools", { query: "web-search" }),
      toolCallTurn("t-sub", "dispatch-subagent", { prompt: "check tools", summary: "child check" }),
      // Turn 3 (child): replies immediately
      sayTurn("child ok"),
      // Turn 4 (parent): finishes
      sayTurn("parent ok"),
    ];
    const host = createMemoryHost({ network: { model: true }, script: { turns } }, probe);
    const origPrepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = (input) => {
      requestBodies.push(new TextDecoder().decode(input.body));
      return origPrepare(input);
    };

    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: ALLOW_ALL_TOOLS,
    });
    cleanups.push(() => runtime.shutdown());

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-test") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();

    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "claude-fixture",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "inspect tools" }],
      },
      agent: { idempotencyKey: "ac08-unconfigured" },
    });
    const events = await waitRunTerminal(run);

    // Neither parent nor child model requests advertise unconfigured tools
    expect(requestBodies.length).toBeGreaterThanOrEqual(2);
    for (const raw of requestBodies) {
      const parsed = JSON.parse(raw) as { tools?: Array<{ name: string }> };
      const names = (parsed.tools ?? []).map((t) => t.name);
      expect(names).not.toContain("generate-image");
      expect(names).not.toContain("web-search");
      expect(names).not.toContain("speak");
      expect(names).not.toContain("transcribe");
    }

    // find-tools also does NOT mark web-search available
    const findResult = events.find(
      (e) => e.type === "tool-result" && "callId" in e && e.callId === "t-find",
    );
    expect(findResult).toBeDefined();
    expect(JSON.stringify(findResult)).not.toContain('"web-search"');

    // Now configure webSearch defaults and run a fresh turn: web-search becomes available while the other 3 stay hidden
    runtime.webSearch.useDefaults({ protocol: "tavily", endpoint: "https://api.tavily.com/search" });
    requestBodies.length = 0;
    turns.push(sayTurn("configured ok"));

    const { run: run2 } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "claude-fixture",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "after webSearch defaults" }],
      },
      agent: { idempotencyKey: "ac08-configured" },
    });
    await waitRunTerminal(run2);

    const parsed2 = JSON.parse(requestBodies[0] ?? "{}") as { tools?: Array<{ name: string }> };
    const names2 = (parsed2.tools ?? []).map((t) => t.name);
    expect(names2).toContain("web-search");
    expect(names2).not.toContain("generate-image");
    expect(names2).not.toContain("speak");
    expect(names2).not.toContain("transcribe");
  });
});

// ---------------------------------------------------------------------------
// 10. V-P1-02: webSearch routed through modelResponses (AbortSignal, shutdown, timeout, providerReason)
// ---------------------------------------------------------------------------
describe("V-P1-02: webSearch routed through modelResponses", () => {
  function hangHost() {
    const base = createMemoryHost({ network: { web: true } });
    let cancelled = 0;
    let started!: () => void;
    let settleExec: ((outcome: "cancelled") => void) | undefined;
    const inflight = new Promise<void>((resolve) => {
      started = resolve;
    });
    base.prepareModelNetwork = async () => ({ id: "hang-1" });
    base.executeModelNetwork = async () => {
      started();
      return new Promise<"cancelled">((resolve) => {
        settleExec = resolve;
      });
    };
    base.cancelModelNetwork = async () => {
      cancelled += 1;
      settleExec?.("cancelled");
    };
    return {
      host: base,
      inflight,
      get cancelled() {
        return cancelled;
      },
    };
  }

  it("aborts in-flight webSearch cleanly via AbortSignal and cancels Host handle", async () => {
    const hung = hangHost();
    const runtime = await openForInspection({ app: APP, host: hung.host, network: { web: true } });
    cleanups.push(() => runtime.shutdown());

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("tvly-x") },
    });
    const controller = new AbortController();
    const pending = runtime.webSearch.search({
      protocol: "tavily",
      endpoint: "https://api.tavily.com/search",
      query: "abort me",
      credentialRef: cred.ref,
      signal: controller.signal,
    });
    await hung.inflight;
    controller.abort();

    const err = await pending.then(
      () => {
        throw new Error("expected abort");
      },
      (caught: unknown) => caught as Error,
    );
    expect(err.name).toBe("AbortError");
    expect(hung.cancelled).toBeGreaterThanOrEqual(1);
  });

  it.each(["tool", "defaults"] as const)("cancels an in-flight web-search at the Host through the %s signal", async (source) => {
    const hung = hangHost();
    const runtime = await openForInspection({
      app: APP, host: hung.host, preset: "local-agent", network: { web: true }, rules: ALLOW_ALL_TOOLS,
    });
    cleanups.push(() => runtime.shutdown());
    const tool = new AbortController();
    const defaults = new AbortController();
    runtime.webSearch.useDefaults({ protocol: "tavily", endpoint: "https://search.example", signal: defaults.signal });
    const root = await runtime.workspace.authorize({ path: "/project" });
    const invoker = runtime.createToolInvoker();
    try {
      const result = invoker.invoke({
        request: { name: "web-search", args: { query: "weather" } },
        run: runtime.createSystemToolRunner(root.ref), now: await runtime.readClock(),
        recheck: () => true, signal: tool.signal,
      });
      await hung.inflight;
      (source === "tool" ? tool : defaults).abort();
      await expect(result).rejects.toMatchObject({ name: "AbortError" });
      expect(hung.cancelled).toBeGreaterThan(0);
    } finally {
      invoker.close();
    }
  });

  it("aborts in-flight webSearch when runtime.shutdown() closes modelResponses", async () => {
    const hung = hangHost();
    const runtime = await openForInspection({ app: APP, host: hung.host, network: { web: true } });

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("tvly-x") },
    });
    const pending = runtime.webSearch.search({
      protocol: "tavily",
      endpoint: "https://api.tavily.com/search",
      query: "shutdown me",
      credentialRef: cred.ref,
    });
    await hung.inflight;

    const shutdownDone = runtime.shutdown();
    const err = await pending.then(
      () => {
        throw new Error("expected abort on shutdown");
      },
      (caught: unknown) => caught as Error,
    );
    await shutdownDone;
    expect(err.name).toBe("AbortError");
    expect(hung.cancelled).toBeGreaterThanOrEqual(1);
  });

  it("enforces bounded timeout via armBoundedTimeout and surfaces providerReason on HTTP errors", async () => {
    // Part A: bounded timeout
    const hung = hangHost();
    const rtTimeout = await openForInspection({
      app: APP,
      host: hung.host,
      network: { web: true },
    });
    cleanups.push(() => rtTimeout.shutdown());
    const cred1 = await rtTimeout.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("tvly-x") },
    });
    const timeoutErr = await failure(() =>
      rtTimeout.webSearch.search({
        protocol: "tavily",
        endpoint: "https://api.tavily.com/search",
        query: "slow",
        credentialRef: cred1.ref,
        timeoutMs: 40,
      }),
    );
    expect(timeoutErr.code).toBe("MODEL_NETWORK_FAILED");
    expect(hung.cancelled).toBeGreaterThanOrEqual(1);

    // Part B: HTTP 401 providerReason classification (and no secret leak in safeMessage)
    const host401 = createMemoryHost({ network: { web: true } });
    host401.prepareModelNetwork = async () => ({ id: "h-401" });
    host401.executeModelNetwork = async ({ onResponse, onBytes }) => {
      onResponse?.({ status: 401, contentType: "application/json" });
      onBytes?.(new TextEncoder().encode('{"error":{"code":"invalid_api_key","message":"Incorrect API key tvly-secret-123"}}'));
      return "completed";
    };
    const rt401 = await openForInspection({ app: APP, host: host401, network: { web: true } });
    cleanups.push(() => rt401.shutdown());
    const cred2 = await rt401.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("tvly-x") },
    });
    const httpErr = await failure(() =>
      rt401.webSearch.search({
        protocol: "tavily",
        endpoint: "https://api.tavily.com/search",
        query: "bad key",
        credentialRef: cred2.ref,
      }),
    );
    expect(httpErr.code).toBe("MODEL_HTTP_ERROR");
    expect(httpErr.providerReason).toBe("auth-invalid");
    expect(httpErr.message).not.toContain("tvly-secret-123");
  });
});
