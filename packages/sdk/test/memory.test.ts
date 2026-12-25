import { describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "./support/owners.js";
import {
  compileMemoryPolicy, DEFAULT_MEMORY_POLICY_CONFIG, resolveMemoryPolicyConfig, type MemoryPolicyAssembly,
  type MemoryPolicyConfig, type MemoryPolicyContext, type MemoryPolicyRow, type MemoryPreset,
  type MemoryTaxonomy,
} from "../src/memory/core/policy.js";
import {  createRuntime, isTerminalEventType, type ModelEvent } from "../src/index.js";
import { createMemoryAccess, memoryAccessTarget } from "../src/memory/core/access.js";
import { createMemoryStoreOwner } from "../src/memory/core/memory.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { MemoryPurgePreview } from "../src/memory/core/purge-preview.js";
import {
  decodeMemoryRow, restoreMemoryRecord, type MemoryRowStore, type MemoryScope, type MemoryStoredRow,
} from "../src/memory/core/memory-record.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

describe("memory-policy", () => {
  const taxonomy = (): MemoryTaxonomy => ({
    scenes: { values: [{ id: "build", label: "Build" }, { id: "desk", label: "Desk" }, { id: "shared", label: "Shared" }] },
    kinds: { values: [{ id: "fact", label: "Fact" }, { id: "preference", label: "Preference" }, { id: "retired", label: "Retired", enabled: false }] },
    lifecycles: { values: [
      { id: "turn", label: "Session", retention: "session" },
      { id: "temporary", label: "Temporary", retention: "expiry" },
      { id: "durable", label: "Durable", retention: "persistent" },
    ] },
    extra: [
      { id: "channels", label: "Channels", cardinality: "many", values: [{ id: "mail", label: "Mail" }, { id: "chat", label: "Chat" }] },
      { id: "region", label: "Region", cardinality: "one", values: [{ id: "east", label: "East" }, { id: "west", label: "West" }] },
    ],
  });
  const config = (changes: Partial<MemoryPolicyConfig> = {}): MemoryPolicyConfig => ({ taxonomy: taxonomy(), matrix: { default: {} }, ...changes });
  // Complete capabilities exercise policy algebra; they do not claim a Runtime has those executors.
  const capabilities: MemoryPolicyAssembly = { appId: "test.app", recallAlgorithms: ["keyword", "lexical", "semantic"] };
  const currentReader: MemoryPolicyAssembly = { appId: "test.app", recallAlgorithms: ["keyword"] };
  const context = (changes: Partial<MemoryPolicyContext> = {}): MemoryPolicyContext => ({
    consumer: "editor", currentScene: "build", kind: "fact", classification: { scenes: ["build"], lifecycle: "durable" }, ...changes,
  });
  const compile = (input = config()) => compileMemoryPolicy(input, capabilities);
  const expectInvalid = (run: () => unknown, message?: RegExp) => {
    expect(run).toThrowError(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
    if (message !== undefined) expect(run).toThrow(message);
  };

  describe("memory classification is App-defined data", () => {
    it("reads a missing classification under the same explicit/task modes without inventing classification or retention", () => {
      const request = { consumer: "editor", currentScene: "build", kind: "fact" };
      const policy = compile(config({ matrix: { default: { read: { modes: ["task", "explicit"], visible: { scenes: ["desk"] } } } } }));
      expect(policy.resolveUnclassifiedRead(request)).toMatchObject({ read: { modes: ["task", "explicit"] } });
      expect(policy.resolveUnclassifiedRead(request)).not.toHaveProperty("retention");
      expect(policy.resolveUnclassifiedRead(request)).not.toHaveProperty("classification");
      expect(policy.resolve(context()).read.modes).toEqual([]);
      expect(compile().resolveUnclassifiedRead(request)).toMatchObject({ read: { modes: ["explicit"] } });
      expect(policy.resolveUnclassifiedRead({ ...request, kind: "retired" })).toBeUndefined();
      expect(policy.resolveUnclassifiedRead({ ...request, kind: "missing" })).toBeUndefined();
    });

    it("does not ignore unknown lifecycle or extra constraints for unclassified reads", () => {
      const grant = { read: { modes: ["explicit"] as const } };
      for (const selector of [{ lifecycles: ["temporary"] }, { extra: { region: ["west"] } }]) {
        const policy = compile(config({ matrix: { default: grant, rows: [{ id: "constrained", selector, deniedActions: ["read"] }] } }));
        expect(policy.resolveUnclassifiedRead({ consumer: "editor", currentScene: "build", kind: "fact" })).toBeUndefined();
      }
      for (const visible of [{ lifecycles: ["durable"] }, { extra: { region: ["east"] } }]) {
        const policy = compile(config({ matrix: { default: { read: { ...grant.read, visible } } } }));
        expect(policy.resolveUnclassifiedRead({ consumer: "editor", currentScene: "build", kind: "fact" })).toBeUndefined();
      }
    });

    it("plans explicit unclassified reads independently but never bypasses a classification query filter", () => {
      const policy = compile(config({ taxonomy: { ...taxonomy(), lifecycles: { values: [{ id: "old", label: "Old", enabled: false, retention: "persistent" }] } },
        matrix: { default: { read: { modes: ["explicit"] }, budgets: { maxScanned: 7 } } } }));
      const query = { consumer: "editor", currentScene: "build", mode: "explicit" as const };
      expect(policy.readPlan({ ...query, filter: {} })).toMatchObject({ available: true, budgets: { maxScanned: 7 } });
      expect(policy.readPlan({ ...query, filter: { scenes: ["build"] } }).available).toBe(false);
      expect(policy.readPlan({ ...query, mode: "resident", filter: {} }).available).toBe(false);
    });

    it("keeps unclassified reads closed under off, explicit deny, and unknown retention requirements", () => {
      const grant = { read: { modes: ["explicit"] as const } };
      const request = { consumer: "editor", currentScene: "build", kind: "fact" };
      expect(compile(config({ preset: "off", matrix: { default: grant } })).resolveUnclassifiedRead(request)).toBeUndefined();
      expect(compile(config({ matrix: { default: grant, rows: [{ id: "deny", selector: { kinds: ["fact"] }, deniedActions: ["read"] }] } })).resolveUnclassifiedRead(request)).toBeUndefined();
      const definitions = { ...taxonomy(), lifecycles: { values: [{ id: "temporary", label: "Temporary", retention: "expiry" as const }] } };
      for (const retention of [{ mode: "expiry" as const }, { maxTtlMs: 1000 }]) {
        expect(compile(config({ taxonomy: definitions, matrix: { default: { ...grant, retention } } })).resolveUnclassifiedRead(request)).toBeUndefined();
      }
    });

    it("plans work before I/O without unrelated scalar categories lowering the ceiling", () => {
      const policy = compile(config({ matrix: { default: { budgets: { maxScanned: 0 } }, rows: [
        { id: "facts", selector: { kinds: ["fact"] }, budgets: { maxScanned: 9 } },
        { id: "other-consumer", selector: { consumers: ["elsewhere"] }, budgets: { maxScanned: 0 } },
        { id: "other-kind", selector: { kinds: ["preference"] }, budgets: { maxScanned: 1 } },
      ] } }));
      const request = { consumer: "editor", currentScene: "build", mode: "explicit" as const };
      expect(policy.readPlan({ ...request, filter: { kinds: ["fact"] } })).toMatchObject({ available: true, budgets: { maxScanned: 9 } });
      // An uncovered default region remains possible in the broader request.
      expect(policy.readPlan({ ...request, filter: {} }).budgets.maxScanned).toBe(0);
    });

    it("retains conservative many-value overlaps but excludes disjoint single-value rows", () => {
      const policy = compile(config({ matrix: { default: {}, rows: [
        { id: "west", selector: { extra: { region: ["west"] } }, budgets: { maxScanned: 0 } },
        { id: "mail", selector: { extra: { channels: ["mail"] } }, budgets: { maxScanned: 3 } },
      ] } }));
      expect(policy.readPlan({ consumer: "editor", currentScene: "build", mode: "explicit", filter: { extra: { region: ["east"], channels: ["chat"] } } }))
        .toMatchObject({ available: true, budgets: { maxScanned: 3 } });
    });

    it("closes unmatched or disabled plans and always plans with finite default work budgets", () => {
      const request = { consumer: "editor", currentScene: "build", mode: "explicit" as const, filter: {} };
      expect(compile(config({ matrix: {} })).readPlan(request).available).toBe(false);
      expect(compile().readPlan({ ...request, filter: { kinds: ["retired"] } }).available).toBe(false);
      expect(compileMemoryPolicy(config(), currentReader).readPlan(request)).toMatchObject({ available: true, budgets: { maxScanned: DEFAULT_MEMORY_POLICY_CONFIG.budgets.maxScanned } });
    });

    it("plans resident reads only when that mode is explicitly allowed", () => {
      const request = { consumer: "editor", currentScene: "build", mode: "resident" as const, filter: {} };
      expect(compile().readPlan(request).available).toBe(false);
      const resident = compile(config({ matrix: { default: { read: { modes: ["resident"] }, budgets: { maxScanned: 3 } } } }));
      expect(resident.readPlan(request)).toMatchObject({ available: true, budgets: { maxScanned: 3 } });
      expect(resident.readPlan({ ...request, mode: "task" }).available).toBe(false);
    });

    it("requires declared business domains and intersects explicit write modes", () => {
      expectInvalid(() => compile(config({ matrix: { default: { write: { keyDomains: ["undeclared"] } } } })));
      expect(compile().resolve(context()).write).toMatchObject({ keyDomains: [], modes: ["append"] });
      const keyed = compile(config({ keyDomains: ["toolchain"], matrix: { default: { write: { keyDomains: ["toolchain"], modes: ["reject", "replace"] } } } }));
      expect(keyed.resolve(context(), [{ write: { modes: ["reject"] } }]).write).toMatchObject({ keyDomains: ["toolchain"], modes: ["reject"] });
    });
    it("keeps one kind, accepts multiple scenes and bounded declared dimensions", () => {
      const policy = compile();
      const value = { kind: "fact", classification: { scenes: ["build", "desk"], lifecycle: "durable", extra: { channels: ["mail", "chat"], region: "east" } } };
      expect(policy.validateClassification(value)).toEqual(value);
      expect(policy.taxonomy.scenes.values.map(v => v.id)).toContain("build");
      expect(() => policy.validateClassification({ kind: "fact", classification: { ...value.classification, extra: { channels: "mail" } } })).toThrowError(expect.objectContaining({ code: "MEMORY_META_INVALID" }));
      expect(() => policy.validateClassification({ kind: "fact", classification: { ...value.classification, extra: { region: ["east", "west"] } } })).toThrow(/cardinality/);
      expect(() => policy.validateClassification({ kind: "fact", classification: { ...value.classification, extra: { undeclared: "mail" } } })).toThrow(/extra/);
      expect(() => policy.validateClassification({ kind: "missing", classification: value.classification })).toThrow(/unknown/);
      expect(() => policy.validateClassification({ kind: "fact", classification: { scenes: ["build", "build"], lifecycle: "durable" } })).toThrow(/scenes/);
      expect(() => compile(config({ limits: { maxValuesPerMemory: 4 } })).validateClassification(value)).toThrow(/limit/);
    });

    it("rejects undeclared/duplicate definitions, invalid defaults, reserved kind aliases and overflow", () => {
      expectInvalid(() => compile(config({ taxonomy: { ...taxonomy(), kinds: { values: [{ id: "fact", label: "a" }, { id: "fact", label: "b" }] } } })), /duplicate/);
      expectInvalid(() => compile(config({ taxonomy: { ...taxonomy(), kinds: { ...taxonomy().kinds, default: "retired" } } })), /disabled/);
      expectInvalid(() => compile(config({ taxonomy: { ...taxonomy(), extra: [{ id: "type", label: "Shadow type", cardinality: "one", values: [{ id: "fact", label: "Fact" }] }] } })), /reserved/);
      expectInvalid(() => compile(config({ limits: { maxExtraDimensions: 0 } })), /extra/);
      expectInvalid(() => compile(config({ limits: { maxValuesPerDimension: 1 } })), /values/);
      expectInvalid(() => compile(config({ matrix: { rows: [{ id: "one", selector: { kinds: ["undeclared"] } }] } })), /kinds/);
      expectInvalid(() => compile(config({ taxonomy: { ...taxonomy(), version: 0 } as MemoryTaxonomy })), /taxonomy/);
    });

    it("uses declared defaults only on new writes; disabled and unclassified legacy data remain manageable", () => {
      const defs = taxonomy();
      const policy = compile(config({ taxonomy: {
        ...defs, scenes: { ...defs.scenes, default: ["build"] }, kinds: { ...defs.kinds, default: "fact" },
        lifecycles: { ...defs.lifecycles, default: "durable" },
        extra: [{ ...defs.extra![0]!, default: ["mail"] }],
      } }));
      expect(policy.validateClassification({})).toEqual({ kind: "fact", classification: { scenes: ["build"], lifecycle: "durable", extra: { channels: ["mail"] } } });
      expect(() => policy.validateClassification({}, "existing")).toThrow(/missing/);
      expect(() => policy.validateClassification({ kind: "retired", classification: context().classification })).toThrow(/disabled/);
      expect(policy.validateClassification({ kind: "retired", classification: context().classification }, "existing").kind).toBe("retired");
      // Management can always read; deletion is never a matrix action (the App authority decides it).
      expect(policy.managementActions({ consumer: "manager", currentScene: "coding" })).toEqual(["read"]);
      expect(policy.managementActions({ consumer: "manager", currentScene: "coding" }, [{ deniedActions: ["read"] }])).toEqual([]);
      expect(policy.managementActions({ consumer: "manager", currentScene: "coding" }, [{ actions: [] }])).toEqual([]);
    });

    it("freezes App identity, dictionaries, matrices and returned values without a global registry", () => {
      const original = config();
      const app = { ...capabilities };
      const policy = compileMemoryPolicy(original, app);
      app.appId = "other.app";
      (original.taxonomy.scenes.values[0] as { id: string }).id = "changed";
      (original.matrix as { default: { actions: [] } }).default = { actions: [] };
      expect(policy.resolve(context()).appId).toBe("test.app");
      expect(policy.resolve(context()).actions).toContain("write");
      expect(Object.isFrozen(policy.taxonomy.scenes.values[0])).toBe(true);
      expect(Object.isFrozen(policy.resolve(context()).read.modes)).toBe(true);
      const second = compileMemoryPolicy(config({ taxonomy: { ...taxonomy(), kinds: { values: [{ id: "fact", label: "An unrelated App meaning" }] } } }), { appId: "other.app" });
      expect(second.taxonomy.kinds.values[0]?.label).toBe("An unrelated App meaning");
      expect(policy.taxonomy.kinds.values[0]?.label).toBe("Fact");
    });

    it("uses own values for valid dimension IDs that coincide with Object properties", () => {
      const definitions: MemoryTaxonomy = { ...taxonomy(), extra: [
        { id: "constructor", label: "Custom dimension", cardinality: "one", default: "declared", values: [{ id: "declared", label: "Declared" }] },
        { id: "toString", label: "Another dimension", cardinality: "many", values: [{ id: "value", label: "Value" }] },
      ] };
      const policy = compile(config({ taxonomy: definitions, matrix: { rows: [
        { id: "dimension", selector: { extra: { constructor: ["declared"] } }, read: { visible: { extra: { toString: ["value"] } } } },
        { id: "all", selector: {} },
      ] } }));
      const normalized = policy.validateClassification({ kind: "fact", classification: { scenes: ["build"], lifecycle: "durable", extra: { toString: ["value"] } } });
      expect(normalized.classification.extra).toEqual({ constructor: "declared", toString: ["value"] });
      expect(policy.resolve({ ...context(), ...normalized }).matchedRows).toEqual(["all", "dimension"]);
      expect(policy.resolve({ ...context(), ...normalized }, [{ read: { visible: { extra: { constructor: ["declared"] } } } }]).read.modes).toEqual(["explicit"]);
      expect(policy.resolve(context()).matchedRows).toEqual(["all"]);
      // An invisible class closes task read modes; "read" still covers management reads.
      expect(policy.resolve({ ...context(), classification: { scenes: ["build"], lifecycle: "durable", extra: { constructor: "declared" } } }).read.modes).toEqual([]);
    });

    it("stops task use and formation for disabled classifications/current scenes while retaining management", () => {
      const blocked = (definitions: MemoryTaxonomy, value: MemoryPolicyContext) => {
        const policy = compile(config({ preset: "assisted", taxonomy: definitions }));
        expect(policy.resolve(value).actions).toEqual(["read"]);
        expect(policy.resolve(value).formation).toEqual([]);
        expect(policy.resolve(value).read.modes).toEqual([]);
        expect(policy.managementActions({ consumer: "manager", currentScene: "coding" })).toEqual(["read"]);
      };
      blocked(taxonomy(), context({ kind: "retired" }));
      blocked({ ...taxonomy(), scenes: { values: taxonomy().scenes.values.map((value) => ({ ...value, enabled: value.id !== "build" })) } }, context());
      blocked({ ...taxonomy(), lifecycles: { values: taxonomy().lifecycles.values.map((value) => ({ ...value, enabled: value.id !== "durable" })) } }, context());
      blocked({ ...taxonomy(), extra: [{ ...taxonomy().extra![0]!, values: [{ id: "mail", label: "Mail", enabled: false }, { id: "chat", label: "Chat" }] }] },
        context({ classification: { scenes: ["build"], lifecycle: "durable", extra: { channels: ["mail", "chat"] } } }));
      // Relabeling a disabled entry to an enabled category is a separate explicit write, not an implicit mapping.
      expect(compile().validateClassification({ kind: "fact", classification: context().classification }).kind).toBe("fact");
    });
  });

  describe("presets are independent action recipes", () => {
    it.each([
      ["off", ["read"], []],
      ["manual", ["read", "write", "approve"], ["explicit"]],
      ["reviewed", ["read", "write", "approve"], ["explicit", "task"]],
      ["assisted", ["read", "write", "approve"], ["explicit", "task"]],
    ] as const)("%s has its declared actions and no implicit resident set", (preset, actions, modes) => {
      const result = compile(config({ preset })).resolve(context());
      expect(result.actions).toEqual(actions);
      expect(result.read.modes).toEqual(modes);
      expect(result.formation.length > 0).toBe(preset === "reviewed" || preset === "assisted");
    });

    it("defaults to manual only after matrix authorization; absent/default and empty sets are distinct", () => {
      expect(DEFAULT_MEMORY_POLICY_CONFIG.preset).toBe("manual");
      expect(compile().resolve(context()).actions).toContain("approve");
      expect(compile().resolve(context()).formation).toEqual([]);
      const closed = compile(config({ matrix: { rows: [{ id: "desk-only", selector: { scenes: ["desk"] } }] } })).resolve(context());
      expect(closed.actions).toEqual(["read"]);
      expect(closed.usedDefault).toBe(false);
      expect(closed.matchedRows).toEqual([]);
      expect(compile(config({ matrix: { default: { actions: [] } } })).resolve(context()).actions).toEqual([]);
      const zero = resolveMemoryPolicyConfig(config({ budgets: { budgetTokens: 0, maxItems: 0 } }));
      expect(zero.budgets).toMatchObject({ budgetTokens: 0, maxItems: 0, maxCandidates: DEFAULT_MEMORY_POLICY_CONFIG.budgets.maxCandidates });
    });

    it("treats an omitted JS field as inheritance without dropping the finite budget", () => {
      // JavaScript consumers can supply undefined even though the exact TS API asks them to omit it.
      const input = config({ matrix: { default: { budgets: { budgetTokens: 75 } }, rows: [
        { id: "editor", selector: { consumers: ["editor"] }, budgets: { budgetTokens: undefined }, read: { modes: undefined } },
      ] } } as unknown as Partial<MemoryPolicyConfig>);
      const result = compile(input).resolve(context());
      expect(result.budgets.budgetTokens).toBe(75);
      expect(result.read.modes).toEqual(["explicit"]);
      expect(Object.values(result.budgets).every(Number.isFinite)).toBe(true);
    });

    it("optional extractor and promotion executors are never required at assembly; they are unavailable only when called", () => {
      expect(compileMemoryPolicy(config({ preset: "reviewed" }), { appId: "test.app" }).resolve(context()).formation).toEqual(["explicit", "run-end"]);
      expect(compileMemoryPolicy(config({ preset: "assisted" }), { appId: "test.app" }).resolve(context()).write.approval).toBe("person-or-policy");
      const readOnly = compileMemoryPolicy(config({ preset: "reviewed", matrix: { default: { formation: [] } } }), { appId: "test.app" });
      expect(readOnly.resolve(context()).read.modes).toEqual(["explicit", "task"]);
      const personOnly = compileMemoryPolicy(config({ preset: "assisted", matrix: { default: { formation: [], write: { approval: "person" } } } }), { appId: "test.app" });
      // A person-only approval still lists "approve"; a policy promotion is refused at the request.
      expect(personOnly.resolve(context()).write.approval).toBe("person");
      const off = compile(config({ preset: "off", matrix: { default: { actions: ["write", "approve", "read"], formation: ["run-end"] } } }));
      expect(off.resolve(context()).actions).toEqual(["read"]);
    });

    it("can independently allow explicit writes and no reads, or task reads and no formation", () => {
      const writer = compile(config({ matrix: { default: { read: { modes: [] } } } })).resolve(context());
      expect(writer.actions).toContain("write");
      expect(writer.read.modes).toEqual([]);
      const reader = compile(config({ preset: "reviewed", matrix: { default: { formation: [], actions: ["read"], read: { modes: ["task"] } } } })).resolve(context());
      expect(reader.actions).toEqual(["read"]);
      expect(reader.formation).toEqual([]);
    });
  });

  describe("only wired policy capabilities are accepted", () => {
    it("fills every budget default and preserves explicit zero; a configured budget never crashes assembly", () => {
      const policy = compileMemoryPolicy(config(), currentReader);
      expect(policy.resolve(context()).budgets).toEqual(DEFAULT_MEMORY_POLICY_CONFIG.budgets);
      expect(resolveMemoryPolicyConfig(config()).budgets).toEqual(DEFAULT_MEMORY_POLICY_CONFIG.budgets);
      const normalized = resolveMemoryPolicyConfig(config({ budgets: { maxChars: 0, budgetTokens: 64 } }));
      expect(normalized.budgets).toEqual({ ...DEFAULT_MEMORY_POLICY_CONFIG.budgets, maxChars: 0, budgetTokens: 64 });
      expect(compileMemoryPolicy(normalized, currentReader).resolve(context()).budgets).toEqual(normalized.budgets);
    });

    it("supports manual and explicitly formation-disabled reviewed without pretending an extractor is installed", () => {
      expect(compileMemoryPolicy(config(), currentReader).resolve(context()).actions).toContain("write");
      const policy = compileMemoryPolicy(config({ preset: "reviewed", matrix: { default: { formation: [] } } }), currentReader);
      expect(policy.resolve(context())).toMatchObject({ formation: [], read: { modes: ["explicit", "task"] } });
      expect(policy.resolve(context()).actions).toEqual(["read", "write", "approve"]);
    });

    it.each(["budgetTokens", "maxCandidates", "maxScanned", "timeoutMs"] as const)("accepts %s at every declaration boundary, including explicit zero", key => {
      for (const value of [0, 10]) {
        const budgets = { [key]: value };
        for (const input of [config({ budgets }), config({ matrix: { default: { budgets } } }),
          config({ matrix: { rows: [{ id: "row", selector: {}, budgets }] } })]) {
          expect(compileMemoryPolicy(input, currentReader).resolve(context()).budgets[key]).toBe(value);
        }
        expect(compileMemoryPolicy(config(), currentReader).resolve(context(), [{ budgets }]).budgets[key]).toBe(value);
      }
    });

    it("rejects uninstalled algorithms and explicit disabled-path requests instead of silently swallowing configuration", () => {
      const keyword = compileMemoryPolicy(config({ matrix: { default: { read: { algorithm: "keyword" } } } }), currentReader);
      expect(keyword.resolve(context()).read.algorithm).toBe("keyword");
      for (const algorithm of ["vector", "custom"]) {
        expectInvalid(() => compileMemoryPolicy(config({ matrix: { default: { read: { algorithm } } } }), currentReader), /algorithm.*unavailable/);
        expectInvalid(() => keyword.resolve(context(), [{ read: { algorithm } }]), /algorithm.*unavailable/);
      }
    });

    it("freezes capability declarations and rejects malformed or unknown enforcement claims", () => {
      const algorithms = ["keyword"];
      const policy = compileMemoryPolicy(config(), { appId: "test.app", recallAlgorithms: algorithms });
      algorithms.push("custom");
      expectInvalid(() => policy.resolve(context(), [{ read: { algorithm: "custom" } }]), /algorithm.*unavailable/);
      expect(policy.resolve(context(), [{ budgets: { maxItems: 0 } }]).budgets.maxItems).toBe(0);
      expectInvalid(() => compileMemoryPolicy(config(), { appId: "test.app", recallAlgorithms: ["keyword", "keyword"] }), /recallAlgorithms/);
    });
  });

  describe("matrix resolution and conflict detection", () => {
    it("lets exact rows replace unlocked defaults, then intersects exact matches and upper restrictions", () => {
      const rows: MemoryPolicyRow[] = [
        { id: "consumer", selector: { consumers: ["editor"] }, budgets: { budgetTokens: 900 }, read: { visible: { scenes: ["build", "shared"] } } },
        { id: "kind", selector: { kinds: ["fact"] }, budgets: { budgetTokens: 600 }, read: { visible: { scenes: ["shared"] } }, deniedActions: ["write"], write: { approval: "person" } },
      ];
      const matrix = { default: { budgets: { budgetTokens: 100 }, read: { visible: { scenes: ["desk"] } } }, rows };
      const input = context({ classification: { scenes: ["shared"], lifecycle: "durable" } });
      const first = compile(config({ preset: "assisted", matrix })).resolve(input);
      expect(first.budgets.budgetTokens).toBe(600);
      expect(first.read.visible.scenes).toEqual(["shared"]);
      expect(first.actions).toContain("read");
      expect(first.actions).not.toContain("save");
      expect(first.actions).not.toContain("promote");
      expect(first.matchedRows).toEqual(["consumer", "kind"]);
      expect(compile(config({ preset: "assisted", matrix: { ...matrix, rows: [...rows].reverse() } })).resolve(input)).toEqual(first);
      const upper = compile(config({ preset: "assisted", matrix })).resolve(input, [{ deniedActions: ["read"], budgets: { budgetTokens: 0 }, formation: [] }]);
      expect(upper.actions).not.toContain("read");
      expect(upper.budgets.budgetTokens).toBe(0);
      expect(upper.formation).toEqual([]);
    });

    it("matches only currentScene, requires all write scenes, and shares named classes only by explicit grant", () => {
      const policy = compile(config({ matrix: { rows: [
        { id: "build", selector: { scenes: ["build"] }, budgets: { budgetTokens: 100 } },
        { id: "desk", selector: { scenes: ["desk"] }, actions: [], budgets: { budgetTokens: 0 } },
      ] } }));
      const multi = context({ classification: { scenes: ["build", "desk"], lifecycle: "durable" } });
      const result = policy.resolve(multi);
      expect(result.matchedRows).toEqual(["build"]);
      expect(result.actions).toContain("read");
      expect(result.actions).not.toContain("write");
      expect(result.actions).not.toContain("approve");
      expect(result.budgets.budgetTokens).toBe(100);
      const shared = context({ classification: { scenes: ["shared"], lifecycle: "durable" } });
      expect(policy.resolve(shared).read.modes).toEqual([]);
      const granted = compile(config({ matrix: { rows: [{ id: "share", selector: { consumers: ["editor"], scenes: ["build"] }, read: { visible: { scenes: ["shared"] } }, write: { classes: { scenes: ["build", "desk"] } } }] } }));
      expect(granted.resolve(shared).actions).toContain("read");
      expect(granted.resolve(multi).actions).toContain("write");
      expect(granted.resolve({ ...shared, consumer: "external" }).read.modes).toEqual([]);
    });

    it("detects overlap through multi-valued dimensions even when selector sets are disjoint", () => {
      const rows: MemoryPolicyRow[] = [
        { id: "mail", selector: { extra: { channels: ["mail"] } }, read: { algorithm: "lexical" } },
        { id: "chat", selector: { extra: { channels: ["chat"] } }, read: { algorithm: "semantic" } },
      ];
      for (const order of [rows, [...rows].reverse()]) expectInvalid(() => compile(config({ matrix: { rows: order } })), /mail.*chat|chat.*mail/);
      const sameAlgorithm = rows.map((row, i) => ({ ...row, read: { algorithm: "lexical" }, budgets: { budgetTokens: i === 0 ? 500 : 80 } }));
      const result = compile(config({ matrix: { rows: sameAlgorithm } })).resolve(context({ classification: { scenes: ["build"], lifecycle: "durable", extra: { channels: ["mail", "chat"] } } }));
      expect(result.matchedRows).toEqual(["chat", "mail"]);
      expect(result.budgets.budgetTokens).toBe(80);
      const disjointSingle = rows.map((row, i) => ({ ...row, selector: { extra: { region: [i === 0 ? "east" : "west"] } } }));
      expect(() => compile(config({ matrix: { rows: disjointSingle } }))).not.toThrow();
    });

    it("does not infer algorithm safety from disjoint visible sets on a multi-scene memory", () => {
      const rows: MemoryPolicyRow[] = [
        { id: "a", selector: { scenes: ["build"] }, read: { algorithm: "lexical", visible: { scenes: ["build"] } } },
        { id: "b", selector: { scenes: ["build"] }, read: { algorithm: "semantic", visible: { scenes: ["desk"] } } },
      ];
      expectInvalid(() => compile(config({ matrix: { rows } })), /rows a and b/);
      expect(() => compile(config({ matrix: { rows: [rows[0]!, { ...rows[1]!, selector: { scenes: ["desk"] } }] } }))).not.toThrow();
    });

    it("intersects source/key allowlists and every allowed write value without granting source authenticity", () => {
      const policy = compile(config({ keyDomains: ["a", "b"], matrix: { default: { write: { sources: ["user", "document"], keyDomains: ["a", "b"], classes: { extra: { channels: ["mail"] } } } } } }));
      const value = context({ classification: { scenes: ["build"], lifecycle: "durable", extra: { channels: ["mail", "chat"] } } });
      const result = policy.resolve(value, [{ write: { sources: ["user"], keyDomains: [] } }]);
      expect(result.write.sources).toEqual(["user"]);
      expect(result.write.keyDomains).toEqual([]);
      expect(result.actions).not.toContain("save");
      expect(result.actions).toContain("read");
    });

    it("takes shorter expiry caps; incompatible retention fails at assembly without extending time on reads", () => {
      const rows: MemoryPolicyRow[] = [
        { id: "time", selector: { lifecycles: ["temporary"] }, retention: { mode: "expiry", maxTtlMs: 1000 } },
        { id: "editor-time", selector: { consumers: ["editor"], lifecycles: ["temporary"] }, retention: { mode: "expiry", maxTtlMs: 500 } },
      ];
      const value = context({ classification: { scenes: ["build"], lifecycle: "temporary" } });
      const policy = compile(config({ matrix: { rows } }));
      expect(policy.resolve(value).retention).toEqual({ mode: "expiry", maxTtlMs: 500 });
      expect(policy.resolve(value, [{ retention: { maxTtlMs: 0 } }]).retention).toEqual({ mode: "expiry", maxTtlMs: 0 });
      expect(policy.resolve(value).retention.maxTtlMs).toBe(500);
      expectInvalid(() => compile(config({ matrix: { rows: [rows[0]!, { ...rows[1]!, retention: { mode: "session" } }] } })), /rows/);
      expectInvalid(() => compile(config({ matrix: { rows: [{ id: "wrong", selector: { lifecycles: ["durable"] }, retention: { mode: "expiry" } }] } })), /lifecycle/);
      expectInvalid(() => compile(config({ matrix: { default: { retention: { maxTtlMs: 100 } } } })), /persistent/);
    });

    it("rejects malformed budgets, duplicates, unknown consumers/scenes-as-data and oversized matrices", () => {
      expectInvalid(() => compile(config({ budgets: { budgetTokens: -1 } })), /budget/);
      expectInvalid(() => compile(config({ budgets: { timeoutMs: Number.POSITIVE_INFINITY } })), /budget/);
      expectInvalid(() => compile(config({ matrix: { rows: [{ id: "same", selector: {} }, { id: "same", selector: {} }] } })), /duplicate/);
      expectInvalid(() => compile(config({ limits: { maxRows: 1 }, matrix: { rows: [{ id: "a", selector: {} }, { id: "b", selector: {} }] } })), /rows/);
      expectInvalid(() => compile().resolve(context({ currentScene: "not-declared" })), /currentScene/);
      expectInvalid(() => compile().resolve(context({ consumer: "model\nclaims-admin" })), /consumer/);
      expectInvalid(() => compile(config({ preset: "unknown" as MemoryPreset })), /preset/);
    });
  });

  describe("explicit keyword fallback is a narrowing recipe", () => {
    const fallback = { algorithm: "keyword" as const, on: ["unavailable", "failed"] as const };
    const recipe = { read: { algorithm: "lexical", fallback } };
    it("inherits defaults, intersects reasons, and lets false veto classified and unclassified reads", () => {
      const rows: MemoryPolicyRow[] = [
        { id: "one", selector: { consumers: ["editor"] }, read: { fallback: { algorithm: "keyword", on: ["failed"] } } },
        { id: "two", selector: { kinds: ["fact"] } },
      ];
      const p = compile(config({ matrix: { default: recipe, rows } }));
      expect(p.resolve(context()).read.fallback).toEqual({ algorithm: "keyword", on: ["failed"] });
      expect(p.resolveUnclassifiedRead({ consumer: "editor", currentScene: "build", kind: "fact" })?.read.fallback).toEqual({ algorithm: "keyword", on: ["failed"] });
      expect(p.resolve(context(), [{ read: { fallback: false } }]).read.fallback).toBe(false);
      const veto = compile(config({ matrix: { default: recipe, rows: [...rows, { id: "veto", selector: {}, read: { fallback: false } }] } }));
      expect(veto.resolve(context()).read.fallback).toBe(false);
      expect(veto.resolveUnclassifiedRead({ consumer: "editor", currentScene: "build", kind: "fact" })?.read.fallback).toBe(false);
      expect(compile(config({ matrix: { default: recipe, rows: [rows[0]!, { id: "other", selector: {}, read: { fallback: { algorithm: "keyword", on: ["unavailable"] } } }] } })).resolve(context()).read.fallback).toBe(false);
      expect(compile(config({ matrix: { default: { read: { algorithm: "lexical" } } } })).resolve(context(), [{ read: { fallback } }]).read.fallback).toBe(false);
    });
    it("freezes trigger arrays and preserves an omitted restriction", () => {
      const reasons: ("unavailable" | "failed")[] = ["failed"];
      const p = compile(config({ matrix: { default: { read: { algorithm: "lexical", fallback: { algorithm: "keyword", on: reasons } } } } }));
      reasons.splice(0, 1, "unavailable");
      expect(p.resolve(context(), [{ budgets: { maxItems: 1 } }]).read.fallback).toEqual({ algorithm: "keyword", on: ["failed"] });
    });
    it("strictly validates shape and requires a distinct explicit main algorithm", () => {
      for (const bad of [true, null, {}, { algorithm: "keyword" }, { algorithm: "vector", on: ["failed"] },
        { algorithm: "keyword", on: [] }, { algorithm: "keyword", on: ["failed", "failed"] },
        { algorithm: "keyword", on: ["timeout"] }, { ...fallback, extra: true }]) {
        expectInvalid(() => compile(config({ matrix: { default: { read: { algorithm: "lexical", fallback: bad as never } } } })));
      }
      for (const algorithm of [undefined, "keyword"]) expectInvalid(() => compile(config({ matrix: { default: { read: { ...(algorithm === undefined ? {} : { algorithm }), fallback } } } })));
    });
    it("only admits the known missing vector with unavailable permission after effective row intersections", () => {
      const native = (fallbackValue: typeof fallback | false) => config({ matrix: { default: { read: { algorithm: "vector", fallback: fallbackValue } } } });
      expect(compileMemoryPolicy(native(fallback), capabilities).resolve(context()).read.algorithm).toBe("vector");
      expectInvalid(() => compileMemoryPolicy(native(false), capabilities));
      expectInvalid(() => compileMemoryPolicy(config({ matrix: { default: { read: { algorithm: "vector", fallback: { algorithm: "keyword", on: ["failed"] } } } } }), capabilities));
      expectInvalid(() => compileMemoryPolicy(config({ matrix: { default: { read: { algorithm: "missing", fallback } } } }), capabilities));
      expectInvalid(() => compileMemoryPolicy(config({ matrix: { default: { read: { algorithm: "vector", fallback } }, rows: [
        { id: "veto", selector: {}, read: { fallback: false } },
      ] } }), capabilities));
      expectInvalid(() => compile(config({ matrix: { default: recipe, rows: [{ id: "conflict", selector: {}, read: { algorithm: "semantic" } }, { id: "same", selector: {}, read: { algorithm: "lexical" } }] } })));
    });
  });
});

describe("memory-final-authority", () => {
  const OWNER = { scope: "user" as const, owner: "alice" }, APP = "memory.no-store-current";
  const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };

  describe("Memory owners consume the final fence without a persistent store", () => {
    it("preserves a candidate when deletion is revoked while the access Port returns its prepared fence", async () => {
      const fixture = memoryFixture(APP, [OWNER], ["write", "read"]);
      const revocation = new AbortController();
      let holdDeletion = false;
      const entered = deferred(), release = deferred();
      const policy = compileMemoryPolicy(fixture.binding.policy, { appId: APP });
      const access = createMemoryAccess({ ...fixture.binding, policy, now: async () => 1000, authority: { ...fixture.memoryAuthority,
        authorize: async request => ({ ...await fixture.memoryAuthority.authorize(request), revoked: revocation.signal }) } });
      // Same owner Port and real decision; only its asynchronous delivery is paused.
      const delayed = { ...access, async checkCurrent(...args: Parameters<typeof access.checkCurrent>) {
        const current = await access.checkCurrent(...args);
        if (holdDeletion && args[0].some(request => request.action === "delete")) { entered.resolve(); await release.promise; }
        return current;
      } };
      const owner = createMemoryStoreOwner({ appId: APP, newId: () => "formal" });
      const candidates = owner.bindCandidates(delayed);
      const candidate = await candidates.propose({ ...OWNER, text: "retain me", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
      holdDeletion = true;
      const purging = owner.bind(delayed).purge(candidate.ref, { operationId: "delete", expectedVersion: candidate.version })
        .then(value => ({ value }), error => ({ error }));
      await entered.promise; revocation.abort(); release.resolve();
      expect(await purging).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
      const current = owner.bindCandidates(createMemoryAccess({ ...fixture.binding, policy, now: async () => 1000 }));
      expect(await current.get(candidate.ref)).toEqual(candidate);
    });

    it("refuses the physical deletion of a formal tombstone without removing its in-memory record", async () => {
      const fixture = memoryFixture(APP, [OWNER], ["write", "read"]);
      let physicalDelete = false, deletes = 0;
      const access = createMemoryAccess({ ...fixture.binding, policy: compileMemoryPolicy(fixture.binding.policy, { appId: APP }),
        now: async () => 1000, authority: { ...fixture.memoryAuthority, authorize: async request => {
          // The tombstone step asks first; the physical deletion asks again.
          if (request.operation === "delete" && ++deletes === 2 && !physicalDelete) return { allowed: false };
          return fixture.memoryAuthority.authorize(request);
        } } });
      const memory = createMemoryStoreOwner({ newId: () => "formal" }).bind(access);
      const entry = await memory.write({ ...OWNER, text: "forget me", origin: "person" });
      const operation = { operationId: "purge", expectedVersion: entry.version };
      await expect(memory.purge(entry.ref, operation)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      physicalDelete = true;
      await expect(memory.purge(entry.ref, operation)).resolves.toBeUndefined();
      expect(await memory.get(entry.ref)).toBeUndefined();
    });

    it("retains a formal tombstone when cancellation arrives during final deletion authorization", async () => {
      const fixture = memoryFixture(APP, [OWNER], ["write", "read"]);
      const entered = deferred(), release = deferred(), controller = new AbortController();
      let deletes = 0;
      const memory = createMemoryStore({ newId: () => "cancel-formal", now: async () => 1000,
        binding: { ...fixture.binding, authority: { ...fixture.memoryAuthority, async authorize(request) {
          const decision = await fixture.memoryAuthority.authorize(request);
          if (request.operation === "delete" && ++deletes === 2) { entered.resolve(); await release.promise; }
          return decision;
        } } } });
      const entry = await memory.write({ ...OWNER, text: "cancel physical deletion", origin: "person" });
      const operation = { operationId: "cancel-purge", expectedVersion: entry.version };
      const purging = memory.purge(entry.ref, { ...operation, signal: controller.signal })
        .then(value => ({ value }), error => ({ error }));
      await entered.promise; controller.abort(); release.resolve();
      expect(await purging).toMatchObject({ error: { code: "CANCELLED" } });
      // A retained version-two tombstone conflicts with another version-one
      // operation; an incorrectly removed row would silently return success.
      await expect(memory.purge(entry.ref, { ...operation, operationId: "different-purge" }))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await memory.purge(entry.ref, operation);
      await expect(memory.purge(entry.ref, { ...operation, operationId: "now-absent" })).resolves.toBeUndefined();
    });
  });

  describe("the one App decision keeps floor #5 and scope isolation", () => {
    const OTHER = { scope: "user" as const, owner: "bob" };
    const allowAll = () => {
      const asked: string[] = [];
      return { asked, authority: { authorize: async (request: { readonly operation: string; readonly origin: string }) => {
        asked.push(`${request.origin}:${request.operation}`); return { allowed: true };
      } } };
    };
    const target = (owner: typeof OWNER) => ({ ref: { kind: "memory" as const, id: `entry-${owner.owner}`, revision: 1 as const }, version: 1, status: "active" as const,
      scope: owner.scope, owner: owner.owner, kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" },
      createdAtMs: 1, identityKnown: true });

    it("refuses a model-originated approval before the App is asked, even when the App allows everything", async () => {
      const fixture = memoryFixture(APP, [OWNER], ["write", "approve", "read"]), { asked, authority } = allowAll();
      const access = createMemoryAccess({ appId: APP, policy: compileMemoryPolicy(fixture.binding.policy, { appId: APP }), now: async () => 1, authority,
        context: { consumer: "test-agent", currentScene: "coding", purpose: "task" } });
      for (const operation of ["accept", "promote"] as const) {
        await expect(access.authorize({ operation, scopes: [OWNER], refs: [target(OWNER).ref] })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
        await expect(access.check({ action: operation, target: { ...target(OWNER), approvedBy: { by: "person" } } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      }
      expect(asked).toEqual([]);
      await access.authorize({ operation: "read", scopes: [OWNER] });
      expect(asked).toEqual(["model:read"]);
    });

    it("refuses a model-originated formal write or delete before the App is asked", async () => {
      const fixture = memoryFixture(APP, [OWNER], ["write", "approve", "read"]), { asked, authority } = allowAll();
      const policy = compileMemoryPolicy(fixture.binding.policy, { appId: APP });
      const access = createMemoryAccess({ appId: APP, policy, now: async () => 1, authority,
        context: { consumer: "test-agent", currentScene: "coding", purpose: "task" } });
      for (const operation of ["save", "delete", "manage-read"] as const) {
        await expect(access.authorize({ operation, scopes: [OWNER] })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      }
      const owner = createMemoryStoreOwner({ newId: () => "formal" });
      await expect(owner.bind(access).write({ ...OWNER, text: "model write", origin: "model" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const manager = createMemoryAccess({ appId: APP, policy, now: async () => 1, authority: fixture.memoryAuthority,
        context: { consumer: "test-person", currentScene: "coding", purpose: "management" } });
      const entry = await owner.bind(manager).write({ ...OWNER, text: "person write", origin: "person" });
      await expect(owner.bind(access).remove(entry.ref, { expectedVersion: 1, operationId: "model-remove" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(asked).toEqual([]);
    });

    it("a decision for one scope never covers an entry of another scope", async () => {
      const fixture = memoryFixture(APP, [OWNER, OTHER], ["write", "read"]), { asked, authority } = allowAll();
      const access = createMemoryAccess({ appId: APP, policy: compileMemoryPolicy(fixture.binding.policy, { appId: APP }), now: async () => 1, authority,
        context: { consumer: "test-person", currentScene: "coding", purpose: "management" } });
      const grant = await access.authorize({ operation: "manage-read", scopes: [OWNER] });
      await access.check({ action: "manage-read", target: target(OWNER) }, grant);
      await expect(access.check({ action: "manage-read", target: target(OTHER) }, grant)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      // Nor does a read decision cover a write, or a decision naming one ref cover another.
      await expect(access.check({ action: "save", target: target(OWNER) }, grant)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const named = await access.authorize({ operation: "manage-read", scopes: [OWNER], refs: [{ kind: "memory", id: "another", revision: 1 }] });
      await expect(access.check({ action: "manage-read", target: target(OWNER) }, named)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(asked).toEqual(["app:manage-read", "app:manage-read"]);
    });
  });

  describe("one record table: restore, recall budget and scope removal", () => {
    const owned = (purpose: "management" | "task") => {
      const fixture = memoryFixture(APP, [OWNER], ["write", "approve", "read"]);
      const policy = compileMemoryPolicy(fixture.binding.policy, { appId: APP, recallAlgorithms: ["keyword"] });
      return createMemoryAccess({ appId: APP, policy, now: async () => 1000, authority: { authorize: async () => ({ allowed: true }) },
        context: { consumer: purpose === "management" ? "test-person" : "test-agent", currentScene: "coding", purpose } });
    };
    const meta = { kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" } };

    it("an approved record never restores the unapproved candidate text it came from", async () => {
      let next = 0; const owner = createMemoryStoreOwner({ appId: APP, newId: () => `id-${++next}` });
      const manage = owned("management"), memory = owner.bind(manage), candidates = owner.bindCandidates(manage);
      const candidate = await candidates.propose({ ...OWNER, text: "unreviewed draft", origin: "model", meta }, { expectedVersion: 0, operationId: "propose" });
      const accepted = await candidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" }, { text: "Reviewed text" });
      expect(accepted).toMatchObject({ status: "active", version: 2, text: "Reviewed text" });
      await expect(memory.restore(accepted.ref, { version: 1, expectedVersion: 2, operationId: "restore-draft" }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(await memory.get(accepted.ref)).toMatchObject({ version: 2, text: "Reviewed text", meta: { approvedBy: { by: "person" } } });
    });

    it("pending candidates are not charged to a bounded recall's scan budget", async () => {
      let next = 0; const owner = createMemoryStoreOwner({ appId: APP, newId: () => `id-${++next}`, monotonicNow: async () => 0 });
      const manage = owned("management"), candidates = owner.bindCandidates(manage);
      for (let at = 0; at < 5; at++) await candidates.propose({ ...OWNER, text: `pending ${at}`, origin: "model", meta }, { expectedVersion: 0, operationId: `propose-${at}` });
      const active = await owner.bind(manage).write({ ...OWNER, text: "Use pnpm", origin: "person", meta });
      const result = await owner.bind(owned("task")).recall({ receiptId: "budget", scopes: [OWNER], text: "pnpm", limits: { maxScanned: 2 } });
      expect(result.outcome, JSON.stringify(result)).toBe("ready");
      expect(result.hits.map((hit) => hit.entry.ref)).toEqual([active.ref]);
    });

    it("clearing a scope removes its pending candidates too", async () => {
      let next = 0; const owner = createMemoryStoreOwner({ appId: APP, newId: () => `id-${++next}` });
      const manage = owned("management"), memory = owner.bind(manage), candidates = owner.bindCandidates(manage);
      const candidate = await candidates.propose({ ...OWNER, text: "pending", origin: "model", meta }, { expectedVersion: 0, operationId: "propose" });
      const active = await memory.write({ ...OWNER, text: "kept until cleared", origin: "person", meta });
      const preview = await memory.previewScope(OWNER);
      expect(preview.entries.map((one) => one.ref.id).sort()).toEqual([active.ref.id, candidate.ref.id].sort());
      const removed = await memory.removeScope({ ...OWNER, fingerprint: preview.fingerprint, operationId: "clear" });
      expect(removed.map((ref) => ref.id).sort()).toEqual([active.ref.id, candidate.ref.id].sort());
      expect(await candidates.list(OWNER)).toEqual([]);
      expect(await memory.list(OWNER)).toEqual([]);
    });
  });
});

describe("memory-purge-preview", () => {
  const owner = { scope: "user" as const, owner: "person" };
  const fixture = memoryFixture("preview-internal", [owner], ["write", "read"]);
  const cost = { directoryEntries: 1, directoryEnumerations: 1, directoryTraversal: "bounded" as const, metadataReads: 1, bodyReads: 0 };
  const decodeRow = (row: MemoryStoredRow, scope: { scope: MemoryScope; owner: string }) => {
    const value = decodeMemoryRow(row, scope);
    return { value, target: memoryAccessTarget(restoreMemoryRecord(value), value.deletedIdentity) };
  };
  // Faulty/incomplete Port assemblies are intentionally isolated from the real Node consumer tests.
  const preview = (scanValidated?: MemoryRowStore["scanValidated"]) => new MemoryPurgePreview(scanValidated === undefined ? undefined : { scanValidated, get: async () => undefined },
    createMemoryAccess({ appId: fixture.binding.appId, context: fixture.binding.context, authority: fixture.memoryAuthority, now: async () => 1 }), decodeRow);

  describe("purge preview bounded Port failures", () => {
    it("does not replace a missing persistent scanner with an empty complete result", async () => {
      await expect(preview().run({ ...owner }, work => work())).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    });
    it("does not treat an older ordinary scanner as validated coverage", async () => {
      let calls = 0;
      const store = { get: async () => undefined, scan: async () => { calls++; return { rows: [], scanned: 0, exhausted: true, cost }; } };
      const scanner = new MemoryPurgePreview(store,
        createMemoryAccess({ appId: fixture.binding.appId, context: fixture.binding.context, authority: fixture.memoryAuthority, now: async () => 1 }), decodeRow);
      await expect(scanner.run({ ...owner }, work => work())).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
      expect(calls).toBe(0);
    });
    it("returns an empty non-exhausted page, then rejects a nonadvancing continuation", async () => {
      const scanner = preview(async () => ({ rows: [], scanned: 1, exhausted: false, cursor: "same", cost }));
      const first = await scanner.run({ ...owner, limit: 1 }, work => work());
      expect(first).toMatchObject({ outcome: "completed", items: [], exhausted: false }); expect(first.cursor).toBeDefined();
      await expect(scanner.run({ ...owner, limit: 1, cursor: first.cursor! }, work => work()))
        .rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    });
    it("rejects a scanner that exceeds the existing per-page limit", async () => {
      await expect(preview(async () => ({ rows: [], scanned: 2, exhausted: true, cost }))
        .run({ ...owner, limit: 1 }, work => work())).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    });
  });
});

describe("memory-session-lineage", () => {
  const APP = "memory.session-lineage", OWNER = { scope: "session" as const, owner: "parent" };
  const parent = mintRef("session", "parent"), child = mintRef("session", "child"), stranger = mintRef("session", "stranger");

  /** XC-P21: a same-lineage subagent reads its parent Session's memory; it never writes it and other Sessions stay closed. */
  describe("Session memory across one subagent lineage", () => {
    const fixture = memoryFixture(APP, [OWNER], ["write", "read"]);
    const policy = compileMemoryPolicy(fixture.binding.policy, { appId: APP });
    const owner = createMemoryStoreOwner({ newId: () => "remembered", now: async () => 1000 });
    const access = (sessionRef: typeof parent, purpose: "management" | "task", sessionLineage?: readonly string[]) => createMemoryAccess({
      appId: APP, policy, now: async () => 1000, sessionState: async () => "active",
      authority: { async authorize(request) {
        return { allowed: request.appId === APP && (request.action === "read" || request.context.purpose === "management") };
      } },
      context: { consumer: purpose === "task" ? "test-agent" : "test-person", currentScene: "coding", purpose, sessionRef },
      ...(sessionLineage === undefined ? {} : { sessionLineage }),
    });

    it("reads the parent Session entry only through the Runtime-bound lineage", async () => {
      const entry = await owner.bind(access(parent, "management")).write({ ...OWNER, text: "parent fact", origin: "person", meta: { sessionRef: parent } });
      expect(await owner.bind(access(child, "task", [parent.id])).get(entry.ref, { readMode: "explicit" })).toMatchObject({ text: "parent fact" });
      await expect(owner.bind(access(child, "task")).get(entry.ref, { readMode: "explicit" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(owner.bind(access(stranger, "task", [child.id])).get(entry.ref, { readMode: "explicit" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });

    it("never lets the child write into its parent Session", async () => {
      await expect(owner.bind(access(child, "management", [parent.id])).write({ ...OWNER, text: "child claim", origin: "person", meta: { sessionRef: parent } }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });
  });
});

describe("memory-extract", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const says = (text: string) => ({
    frames: [
      `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
      "data: [DONE]\n",
    ],
  });
  const READS = {
    frames: [
      'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
      "data: [DONE]\n",
    ],
  };

  describe("Agent 完成不自动提炼记忆", () => {
    it.each([
      { name: "默认配置", turns: [says("她用 pnpm，不用 npm。")] },
      { name: "工具往返后完成", turns: [READS, says("看完了，她用 pnpm。")] },
    ])("$name：正常完成，但最终回复不形成候选或记忆", async ({ turns }) => {
      const scopes: { scope: MemoryScope; owner: string }[] = [{ scope: "app", owner: APP.appId }];
      const fixture = memoryFixture(APP.appId, scopes, ["read"]);
      const probe: MemoryHostPrepareProbe = {};
      const host = createMemoryHost({ script: { turns }, files: { "a.ts": "一\n" } }, probe);
      const commit = vi.spyOn(host.storage, "commit");
      const commitBatch = vi.spyOn(host.storage, "commitBatch");
      const runtime = await createRuntime({
        app: APP, host, preset: "local-agent", network: { model: true },
        posture: { sandbox: "workspace-write" },
        memoryAuthority: fixture.memoryAuthority,
        config: { memory: fixture.config.memory },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      });
      try {
        const grant = await runtime.workspace.authorize({ path: "/project" });
        const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
        const session = await runtime.sessions.create();
        scopes.push({ scope: "session", owner: session.ref.id });
        const { run } = await runtime.startAgentRun({
          session, rootRef: grant.ref,
          start: {
            protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
            model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "请检查项目，并记一下我用 pnpm。" }],
          },
          agent: { idempotencyKey: "no-auto-extraction", mode: "build" },
        });
        const end = await new Promise<ModelEvent>((resolve) => {
          run.subscribe((event) => { if (isTerminalEventType(event.type)) resolve(event); });
        });
        expect(end.type).toBe("completed");
        expect(probe.prepareCount).toBe(turns.length);
        expect(runtime).not.toHaveProperty("memoryInbox");
        for (const scope of scopes) {
          expect(await runtime.memory.list(scope)).toEqual([]);
          expect(await runtime.memoryCandidates.list(scope)).toEqual([]);
        }
        expect(fixture.authorizations.filter((request) => request.action !== "read")).toEqual([]);
        expect(commit.mock.calls.filter(([input]) => input.kind === `${APP.appId}~memories`)).toEqual([]);
        expect(commitBatch.mock.calls.flatMap(([inputs]) => inputs).filter((input) => input.kind === `${APP.appId}~memories`)).toEqual([]);
        expect(runtime.ledgerFailures).toEqual([]);
      } finally {
        await runtime.shutdown();
      }
    }, 40_000);
  });
});
