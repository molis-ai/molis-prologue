import { describe, expect, it } from "vitest";
import {
  compileMemoryPolicy,
  DEFAULT_MEMORY_POLICY_CONFIG,
  resolveMemoryPolicyConfig,
  type MemoryPolicyAssembly,
  type MemoryPolicyConfig,
  type MemoryPolicyContext,
  type MemoryPolicyRow,
  type MemoryPreset,
  type MemoryTaxonomy,
} from "../src/memory/core/policy.js";

const taxonomy = (): MemoryTaxonomy => ({
  version: 3,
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
const config = (changes: Partial<MemoryPolicyConfig> = {}): MemoryPolicyConfig => ({ version: 7, taxonomy: taxonomy(), matrix: { default: {} }, ...changes });
// Complete capabilities exercise policy algebra; they do not claim a Runtime has those executors.
const capabilities: MemoryPolicyAssembly = {
  appId: "test.app", extractorAvailable: true, promotionAvailable: true, undoAvailable: true,
  recallAlgorithms: ["keyword", "lexical", "semantic"],
  enforcedBudgets: ["maxCandidates", "maxScanned", "maxItems", "budgetTokens", "maxChars", "timeoutMs"],
};
const currentReader: MemoryPolicyAssembly = { appId: "test.app", recallAlgorithms: ["keyword"], enforcedBudgets: ["maxItems", "maxChars"] };
const context = (changes: Partial<MemoryPolicyContext> = {}): MemoryPolicyContext => ({
  consumer: "editor", currentScene: "build", kind: "fact", classification: { scenes: ["build"], lifecycle: "durable" }, ...changes,
});
const compile = (input = config()) => compileMemoryPolicy(input, capabilities);
const expectInvalid = (run: () => unknown, message?: RegExp) => {
  expect(run).toThrowError(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
  if (message !== undefined) expect(run).toThrow(message);
};

describe("memory classification is App-defined data", () => {
  it("requires an independent unclassified read grant without inventing classification or retention", () => {
    const request = { consumer: "editor", currentScene: "build", kind: "fact" };
    const policy = compile(config({ matrix: { default: { read: { modes: ["task", "explicit"], unclassifiedModes: ["task"], visible: { scenes: ["desk"] } } } } }));
    expect(policy.resolveUnclassifiedRead(request)).toMatchObject({ read: { modes: ["task"] } });
    expect(policy.resolveUnclassifiedRead(request)).not.toHaveProperty("retention");
    expect(policy.resolveUnclassifiedRead(request)).not.toHaveProperty("classification");
    expect(policy.resolve(context()).read.modes).toEqual([]);
    expect(compile().resolveUnclassifiedRead(request)).toBeUndefined();
    expect(policy.resolveUnclassifiedRead({ ...request, kind: "retired" })).toBeUndefined();
    expect(policy.resolveUnclassifiedRead({ ...request, kind: "missing" })).toBeUndefined();
    expectInvalid(() => compile(config({ matrix: { default: { read: { unclassifiedModes: ["resident"] as never } } } })));
  });

  it("does not ignore unknown lifecycle or extra constraints for unclassified reads", () => {
    const grant = { read: { modes: ["explicit"] as const, unclassifiedModes: ["explicit"] as const } };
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
      matrix: { default: { read: { modes: ["explicit"], unclassifiedModes: ["explicit"] }, budgets: { maxScanned: 7 } } } }));
    const query = { consumer: "editor", currentScene: "build", mode: "explicit" as const };
    expect(policy.readPlan({ ...query, filter: {} })).toMatchObject({ available: true, budgets: { maxScanned: 7 } });
    expect(policy.readPlan({ ...query, filter: { scenes: ["build"] } }).available).toBe(false);
    expect(policy.readPlan({ ...query, mode: "resident", filter: {} }).available).toBe(false);
  });

  it("keeps unclassified reads closed under off, explicit deny, and unknown retention requirements", () => {
    const grant = { read: { modes: ["explicit"] as const, unclassifiedModes: ["explicit"] as const } };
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

  it("closes unmatched or disabled plans and refuses to invent unenforced work budgets", () => {
    const request = { consumer: "editor", currentScene: "build", mode: "explicit" as const, filter: {} };
    expect(compile(config({ matrix: {} })).readPlan(request).available).toBe(false);
    expect(compile().readPlan({ ...request, filter: { kinds: ["retired"] } }).available).toBe(false);
    expect(() => compileMemoryPolicy(config(), currentReader).readPlan(request)).toThrowError(expect.objectContaining({ code: "RUNTIME_MODULE_UNAVAILABLE" }));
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
    expect(policy.taxonomy.version).toBe(3);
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
    expectInvalid(() => compile(config({ taxonomy: { ...taxonomy(), version: 0 } })), /version/);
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
    expect(policy.managementActions({ consumer: "manager", currentScene: "coding" })).toEqual(["manage-read", "delete"]);
    expect(policy.managementActions({ consumer: "manager", currentScene: "coding" }, [{ deniedActions: ["delete"] }])).toEqual(["manage-read"]);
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
    expect(policy.resolve(context()).actions).toContain("save");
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
    expect(policy.resolve({ ...context(), ...normalized }, [{ read: { visible: { extra: { constructor: ["declared"] } } } }]).actions).toContain("read");
    expect(policy.resolve(context()).matchedRows).toEqual(["all"]);
    expect(policy.resolve({ ...context(), classification: { scenes: ["build"], lifecycle: "durable", extra: { constructor: "declared" } } }).actions).not.toContain("read");
  });

  it("stops task use and formation for disabled classifications/current scenes while retaining management", () => {
    const blocked = (definitions: MemoryTaxonomy, value: MemoryPolicyContext) => {
      const policy = compile(config({ preset: "assisted", taxonomy: definitions }));
      expect(policy.resolve(value).actions).toEqual(["manage-read", "delete"]);
      expect(policy.resolve(value).formation).toEqual([]);
      expect(policy.resolve(value).read.modes).toEqual([]);
      expect(policy.managementActions({ consumer: "manager", currentScene: "coding" })).toEqual(["manage-read", "delete"]);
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
    ["off", ["manage-read", "delete"], []],
    ["manual", ["save", "accept", "read", "manage-read", "delete"], ["explicit"]],
    ["reviewed", ["save", "propose", "accept", "read", "manage-read", "delete"], ["explicit", "task"]],
    ["assisted", ["save", "propose", "accept", "promote", "read", "manage-read", "delete"], ["explicit", "task"]],
  ] as const)("%s has its declared actions and no implicit resident set", (preset, actions, modes) => {
    const result = compile(config({ preset })).resolve(context());
    expect(result.actions).toEqual(actions);
    expect(result.read.modes).toEqual(modes);
    expect(result.formation.length > 0).toBe(preset === "reviewed" || preset === "assisted");
  });

  it("defaults to manual only after matrix authorization; absent/default and empty sets are distinct", () => {
    expect(DEFAULT_MEMORY_POLICY_CONFIG.preset).toBe("manual");
    expect(compile().resolve(context()).actions).toContain("accept");
    expect(compile().resolve(context()).formation).toEqual([]);
    const closed = compile(config({ matrix: { rows: [{ id: "desk-only", selector: { scenes: ["desk"] } }] } })).resolve(context());
    expect(closed.actions).toEqual(["manage-read", "delete"]);
    expect(closed.usedDefault).toBe(false);
    expect(closed.matchedRows).toEqual([]);
    expect(compile(config({ matrix: { default: { actions: [] } } })).resolve(context()).actions).toEqual([]);
    const zero = resolveMemoryPolicyConfig(config({ budgets: { budgetTokens: 0, maxItems: 0 } }), capabilities);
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

  it("requires live extraction/promotion/undo capabilities only for enabled behavior", () => {
    expectInvalid(() => compileMemoryPolicy(config({ preset: "reviewed" }), { appId: "test.app" }), /extractor/);
    expectInvalid(() => compileMemoryPolicy(config({ preset: "assisted" }), { appId: "test.app", extractorAvailable: true }), /promotion/);
    expectInvalid(() => compileMemoryPolicy(config({ preset: "assisted" }), { appId: "test.app", extractorAvailable: true, promotionAvailable: true }), /undo/);
    const readOnly = compileMemoryPolicy(config({ preset: "reviewed", matrix: { default: { formation: [] } } }), { appId: "test.app" });
    expect(readOnly.resolve(context()).read.modes).toEqual(["explicit", "task"]);
    const personOnly = compileMemoryPolicy(config({ preset: "assisted", matrix: { default: { formation: [], write: { approval: "person" } } } }), { appId: "test.app" });
    expect(personOnly.resolve(context()).actions).not.toContain("promote");
    const off = compile(config({ preset: "off", matrix: { default: { actions: ["save", "promote", "manage-read", "delete"], formation: ["run-end"] } } }));
    expect(off.resolve(context()).actions).toEqual(["manage-read", "delete"]);
  });

  it("can independently allow explicit writes and no reads, or task reads and no formation", () => {
    const writer = compile(config({ matrix: { default: { read: { modes: [] } } } })).resolve(context());
    expect(writer.actions).toContain("save");
    expect(writer.actions).not.toContain("read");
    const reader = compile(config({ preset: "reviewed", matrix: { default: { formation: [], actions: ["read"], read: { modes: ["task"] } } } })).resolve(context());
    expect(reader.actions).toEqual(["read"]);
    expect(reader.formation).toEqual([]);
  });
});

describe("only wired policy capabilities are accepted", () => {
  it("materializes only enforced budgets and preserves explicit zero without inventing token or scan limits", () => {
    const policy = compileMemoryPolicy(config(), currentReader);
    expect(policy.resolve(context()).budgets).toEqual({ maxItems: 8, maxChars: 32768 });
    expect(compileMemoryPolicy(config(), { appId: "test.app" }).resolve(context()).budgets).toEqual({});
    expect(resolveMemoryPolicyConfig(config()).budgets).toEqual({});
    const normalized = resolveMemoryPolicyConfig(config({ budgets: { maxChars: 0 } }), currentReader);
    expect(normalized.budgets).toEqual({ maxItems: 8, maxChars: 0 });
    expect(compileMemoryPolicy(normalized, currentReader).resolve(context()).budgets).toEqual(normalized.budgets);
  });

  it("supports manual and explicitly formation-disabled reviewed without pretending an extractor is installed", () => {
    expect(compileMemoryPolicy(config(), currentReader).resolve(context()).actions).toContain("save");
    const policy = compileMemoryPolicy(config({ preset: "reviewed", matrix: { default: { formation: [] } } }), currentReader);
    expect(policy.resolve(context())).toMatchObject({ formation: [], read: { modes: ["explicit", "task"] } });
    expect(policy.resolve(context()).actions).toEqual(["save", "propose", "accept", "read", "manage-read", "delete"]);
    expectInvalid(() => compileMemoryPolicy(config({ preset: "reviewed" }), currentReader), /extractor unavailable/);
    expectInvalid(() => compileMemoryPolicy(config({ preset: "assisted", matrix: { default: { formation: [] } } }), currentReader), /promotion unavailable/);
  });

  it.each(["budgetTokens", "maxCandidates", "maxScanned", "timeoutMs"] as const)("rejects unsupported %s at every declaration boundary, including explicit zero", key => {
    for (const value of [0, 10]) {
      const budgets = { [key]: value };
      for (const input of [config({ budgets }), config({ matrix: { default: { budgets } } }),
        config({ matrix: { rows: [{ id: "row", selector: {}, budgets }] } })]) {
        expectInvalid(() => compileMemoryPolicy(input, currentReader), /unavailable/);
      }
      expectInvalid(() => compileMemoryPolicy(config(), currentReader).resolve(context(), [{ budgets }]), /unavailable/);
    }
  });

  it("rejects uninstalled algorithms and explicit disabled-path requests instead of silently swallowing configuration", () => {
    const keyword = compileMemoryPolicy(config({ matrix: { default: { read: { algorithm: "keyword" } } } }), currentReader);
    expect(keyword.resolve(context()).read.algorithm).toBe("keyword");
    for (const algorithm of ["vector", "custom"]) {
      expectInvalid(() => compileMemoryPolicy(config({ matrix: { default: { read: { algorithm } } } }), currentReader), /algorithm.*unavailable/);
      expectInvalid(() => keyword.resolve(context(), [{ read: { algorithm } }]), /algorithm.*unavailable/);
    }
    expectInvalid(() => compileMemoryPolicy(config({ preset: "off", matrix: { default: { formation: ["run-end"] } } }), currentReader), /extractor unavailable/);
    expectInvalid(() => compileMemoryPolicy(config({ preset: "off", matrix: { default: { actions: ["promote"] } } }), currentReader), /promotion unavailable/);
    expectInvalid(() => compileMemoryPolicy(config({ matrix: { default: { actions: ["promote"], write: { approval: "person-or-policy" } } } }),
      { ...currentReader, promotionAvailable: true }), /undo unavailable/);
  });

  it("freezes capability declarations and rejects malformed or unknown enforcement claims", () => {
    const algorithms = ["keyword"], budgets: ("maxItems" | "maxChars")[] = ["maxItems", "maxChars"];
    const policy = compileMemoryPolicy(config(), { appId: "test.app", recallAlgorithms: algorithms, enforcedBudgets: budgets });
    algorithms.push("custom"); budgets.length = 0;
    expectInvalid(() => policy.resolve(context(), [{ read: { algorithm: "custom" } }]), /algorithm.*unavailable/);
    expect(policy.resolve(context(), [{ budgets: { maxItems: 0 } }]).budgets.maxItems).toBe(0);
    expectInvalid(() => compileMemoryPolicy(config(), { appId: "test.app", recallAlgorithms: ["keyword", "keyword"] }), /recallAlgorithms/);
    expectInvalid(() => compileMemoryPolicy(config(), { appId: "test.app", enforcedBudgets: ["invented" as "maxItems"] }), /enforcedBudgets/);
  });
});

describe("matrix resolution and conflict detection", () => {
  it("lets exact rows replace unlocked defaults, then intersects exact matches and upper restrictions", () => {
    const rows: MemoryPolicyRow[] = [
      { id: "consumer", selector: { consumers: ["editor"] }, budgets: { budgetTokens: 900 }, read: { visible: { scenes: ["build", "shared"] } } },
      { id: "kind", selector: { kinds: ["fact"] }, budgets: { budgetTokens: 600 }, read: { visible: { scenes: ["shared"] } }, deniedActions: ["save"], write: { approval: "person" } },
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
    expect(result.actions).not.toContain("save");
    expect(result.actions).not.toContain("accept");
    expect(result.budgets.budgetTokens).toBe(100);
    const shared = context({ classification: { scenes: ["shared"], lifecycle: "durable" } });
    expect(policy.resolve(shared).actions).not.toContain("read");
    const granted = compile(config({ matrix: { rows: [{ id: "share", selector: { consumers: ["editor"], scenes: ["build"] }, read: { visible: { scenes: ["shared"] } }, write: { classes: { scenes: ["build", "desk"] } } }] } }));
    expect(granted.resolve(shared).actions).toContain("read");
    expect(granted.resolve(multi).actions).toContain("save");
    expect(granted.resolve({ ...shared, consumer: "external" }).actions).not.toContain("read");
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
  const recipe = { read: { algorithm: "lexical", fallback, unclassifiedModes: ["explicit"] as const } };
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
