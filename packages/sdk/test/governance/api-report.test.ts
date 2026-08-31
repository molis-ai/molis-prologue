import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";
import { expect, test } from "vitest";

import * as api from "../../../../scripts/generate-api-report.mjs";
import * as compat from "../../../../scripts/check-api-compat.mjs";
import { createEntrypointPlan } from "../../../../scripts/generate-entrypoints.mjs";

type Digest = `sha256:${string}`;
type Json = null | boolean | string | number | Json[] | { [key: string]: Json };
type Report = Record<string, any>;
type Change = {
  code: "added" | "removed" | "changed" | "entrypoint_changed";
  compatibility: "additive" | "breaking";
  specifier: string;
  declarationPath: string;
  symbol?: string;
};
type FixtureCase = {
  caseId: string;
  releaseType: "patch" | "minor" | "major";
  operations: Array<Record<string, any>>;
  expected: { verdict?: "compatible" | "review_required" | "breaking"; errorCode?: string; changes: Change[] };
};
type Fixture = {
  schemaVersion: 2;
  fixtureKind: "api-compat-mutations";
  fixtureId: "FX-ITEM-01-003" | "FX-ITEM-01-004";
  baselineRef: "api-report/@prologue-sdk.api.md";
  cases: FixtureCase[];
  fixtureDigest: Digest;
};

const ROOT = resolve(process.cwd());
const BASELINE_PATH = `${ROOT}/api-report/@prologue-sdk.api.md`;
const GENERATOR_PATH = `${ROOT}/scripts/generate-api-report.mjs`;
const COMPAT_PATH = `${ROOT}/scripts/check-api-compat.mjs`;
const ADDITIVE_PATH = `${ROOT}/packages/sdk/test/fixtures/item-01/api-additive-v2.bundle.json`;
const BREAKING_PATH = `${ROOT}/packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json`;
const REPORT_DIGEST = "sha256:d26a0f8d37b973b1b02766a228b73f6bfb86b9d04efec74ef87e8c85374368f6" as const;
const COMPAT_DIGEST = "sha256:572c724c12aea30304ff7aed8c8e118e9c341f1763ce55a50c2a6dcbcb9c8674" as const;
const GRAPH_DIGEST = "sha256:87f6323dd2ce07dbc5ef988ec59cb59d892c04bc517cb762123aa5a2b86e8476" as const;
const PLAN_DIGEST = "sha256:21ac67f5f0b7b35354d78cb4ba6bbefc8e62a4d346afcfbc448433cd278f0f8d" as const;
const IDENTITY_DIGEST = "sha256:84ef707be52b1ea8fe34e0bce6a325f5b6130d73bcac5ba8cfca438e6984ef65" as const;
const SOURCE_BINDING_DIGEST = "sha256:d63f580fd3cec715abc526bb2313f49d0c5d713f0abc5bc7370dae690604dd45" as const;

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("non-canonical-number");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError("non-canonical-record");
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort(compareCodeUnits);
  if (Reflect.ownKeys(record).length !== keys.length) throw new TypeError("non-canonical-keys");
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

function taggedDigest(tag: string, value: unknown): Digest {
  return `sha256:${createHash("sha256").update(`${tag}\0${canonicalJson(value)}`).digest("hex")}`;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function errorCode(error: unknown): string {
  return error instanceof api.ApiReportError ? error.code : "UNEXPECTED";
}

async function baselineReport(): Promise<Report> {
  return api.parseApiBaselineMarkdown(new Uint8Array(await readFile(BASELINE_PATH))) as Report;
}

async function currentReport(): Promise<Report> {
  return await api.buildCurrentApiSurface({ repositoryRoot: ROOT }) as Report;
}

function rehashReport(report: Report): Report {
  report.declarations.sort((left: any, right: any) => compareCodeUnits(left.path, right.path));
  report.members.sort((left: any, right: any) => compareCodeUnits(
    `${left.specifier}\0${left.symbol}`,
    `${right.specifier}\0${right.symbol}`,
  ));
  report.declarationGraphDigest = taggedDigest("prologue-api-declaration-graph-v2", report.declarations);
  const withoutDigest = {
    schemaVersion: report.schemaVersion,
    packageName: report.packageName,
    packageVersion: report.packageVersion,
    typescriptVersion: report.typescriptVersion,
    entrypointPlanDigest: report.entrypointPlanDigest,
    declarationGraphDigest: report.declarationGraphDigest,
    declarations: report.declarations,
    entrypoints: report.entrypoints,
    members: report.members,
  };
  report.digest = taggedDigest("prologue-api-surface-report-v2", withoutDigest);
  return report;
}

function entrypoint(report: Report, specifier: string): any {
  const value = report.entrypoints.find((candidate: any) => candidate.specifier === specifier);
  if (value === undefined) throw new Error(`missing entrypoint ${specifier}`);
  return value;
}

function memberIndex(report: Report, specifier: string, symbol: string): number {
  return report.members.findIndex((candidate: any) => candidate.specifier === specifier && candidate.symbol === symbol);
}

function applyOperation(report: Report, operation: Record<string, any>): void {
  const keys = Object.keys(operation).sort(compareCodeUnits);
  const expectKeys = (expected: string[]) => expect(keys).toEqual([...expected].sort(compareCodeUnits));
  switch (operation.op) {
    case "activate-entrypoint": {
      expectKeys(["op", "specifier", "value"]);
      expect(operation.value).toBe("implemented");
      entrypoint(report, operation.specifier).state = "implemented";
      return;
    }
    case "deactivate-entrypoint": {
      expectKeys(["op", "specifier", "value"]);
      expect(operation.value).toBe("unavailable");
      const target = entrypoint(report, operation.specifier);
      target.state = "unavailable";
      target.memberCount = 0;
      report.members = report.members.filter((member: any) => member.specifier !== operation.specifier);
      return;
    }
    case "set-entrypoint-target": {
      expectKeys(["op", "specifier", "value"]);
      const target = entrypoint(report, operation.specifier);
      const value = operation.value;
      expect(Object.keys(value).sort(compareCodeUnits)).toEqual(["importPath", "typesPath"]);
      const oldPath = target.typesPath.slice(2);
      target.importPath = value.importPath;
      target.typesPath = value.typesPath;
      const newPath = value.typesPath.slice(2);
      const oldDeclaration = report.declarations.find((row: any) => row.path === oldPath);
      if (oldDeclaration === undefined) throw new Error("fixture missing source declaration");
      if (!report.declarations.some((row: any) => row.path === newPath)) {
        report.declarations.push({ ...oldDeclaration, path: newPath });
      }
      target.declarationDigest = report.declarations.find((row: any) => row.path === newPath).digest;
      return;
    }
    case "add-member": {
      expectKeys(["op", "specifier", "value"]);
      const value = clone(operation.value);
      expect(Object.keys(value).sort(compareCodeUnits)).toEqual([
        "declarationPath", "kind", "signature", "specifier", "symbol",
      ]);
      expect(value.specifier).toBe(operation.specifier);
      report.members.push(value);
      entrypoint(report, operation.specifier).memberCount += 1;
      return;
    }
    case "remove-member": {
      expectKeys(["op", "specifier", "symbol"]);
      const index = memberIndex(report, operation.specifier, operation.symbol);
      expect(index).toBeGreaterThanOrEqual(0);
      report.members.splice(index, 1);
      entrypoint(report, operation.specifier).memberCount -= 1;
      return;
    }
    case "replace-member": {
      expectKeys(["op", "specifier", "symbol", "value"]);
      const index = memberIndex(report, operation.specifier, operation.symbol);
      expect(index).toBeGreaterThanOrEqual(0);
      report.members[index] = clone(operation.value);
      return;
    }
    case "replace-plan-digest": {
      expectKeys(["op", "value"]);
      report.entrypointPlanDigest = operation.value;
      return;
    }
    case "replace-declaration-row": {
      expectKeys(["op", "value"]);
      const value = clone(operation.value);
      expect(Object.keys(value).sort(compareCodeUnits)).toEqual(["byteLength", "digest", "path"]);
      const index = report.declarations.findIndex((row: any) => row.path === value.path);
      expect(index).toBeGreaterThanOrEqual(0);
      report.declarations[index] = value;
      for (const target of report.entrypoints) {
        if (target.typesPath.slice(2) === value.path) target.declarationDigest = value.digest;
      }
      return;
    }
    case "reorder-entrypoints": {
      expectKeys(["op"]);
      [report.entrypoints[0], report.entrypoints[1]] = [report.entrypoints[1], report.entrypoints[0]];
      return;
    }
    case "tamper-report-digest": {
      expectKeys(["op"]);
      report.__tamperDigest = true;
      return;
    }
    default:
      throw new Error(`unknown fixture operation ${String(operation.op)}`);
  }
}

function mutateBaseline(baseline: Report, operations: Record<string, any>[]): Report {
  const candidate = clone(baseline);
  let tamper = false;
  for (const operation of operations) {
    applyOperation(candidate, operation);
    if (candidate.__tamperDigest === true) {
      delete candidate.__tamperDigest;
      tamper = true;
    }
  }
  if (!operations.some((operation) => operation.op === "reorder-entrypoints")) rehashReport(candidate);
  if (tamper) candidate.digest = `sha256:${"0".repeat(64)}`;
  return candidate;
}

function fixtureDigest(fixture: Omit<Fixture, "fixtureDigest">): Digest {
  return taggedDigest("prologue-api-compat-mutation-fixture-v2", fixture);
}

function parseFixture(text: string, expectedId: Fixture["fixtureId"], expectedCount: number): Fixture {
  const parsed = JSON.parse(text) as Fixture;
  expect(Buffer.from(text, "utf8").equals(Buffer.from(`${canonicalJson(parsed)}\n`, "utf8"))).toBe(true);
  expect(Object.keys(parsed).sort(compareCodeUnits)).toEqual([
    "baselineRef", "cases", "fixtureDigest", "fixtureId", "fixtureKind", "schemaVersion",
  ]);
  expect(parsed.schemaVersion).toBe(2);
  expect(parsed.fixtureKind).toBe("api-compat-mutations");
  expect(parsed.fixtureId).toBe(expectedId);
  expect(parsed.baselineRef).toBe("api-report/@prologue-sdk.api.md");
  expect(parsed.cases).toHaveLength(expectedCount);
  const copy = clone(parsed) as Fixture;
  delete (copy as Partial<Fixture>).fixtureDigest;
  expect(parsed.fixtureDigest).toBe(fixtureDigest(copy as Omit<Fixture, "fixtureDigest">));
  return parsed;
}

async function loadFixture(path: string, id: Fixture["fixtureId"], count: number): Promise<Fixture> {
  return parseFixture(await readFile(path, "utf8"), id, count);
}

function expectStableError(action: () => unknown, code: string): void {
  try {
    action();
    throw new Error("expected failure");
  } catch (error) {
    expect(errorCode(error)).toBe(code);
    if (error instanceof api.ApiReportError) {
      expect(error.name).toBe("ApiReportError");
      expect(error.message).toBe(code);
      expect(Object.keys(error).sort(compareCodeUnits)).toEqual(
        Object.prototype.hasOwnProperty.call(error, "causeRef") ? ["causeRef", "code", "retryable"] : ["code", "retryable"],
      );
      expect(error.retryable).toBe(false);
    }
  }
}

function runNode(args: string[]) {
  return spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
    timeout: 180_000,
  });
}

const FS_IMPORT = 'import * as fs from "node:fs/promises";';
const PROBE_FS_IMPORT = 'import * as fs from "./fs-probe.mjs";';

const PROBED_RUNNER_SOURCE = `
import assert from "node:assert/strict";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import * as probe from "./fs-probe.mjs";
import * as generator from "./generate-api-report.mjs";

const MAX_BYTES = 65536;
const NEWLINE = String.fromCharCode(10);
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const ABORT_STAGES = new Set([
  "pre-root",
  "between-roots",
  "pre-read",
  "pre-emitter",
  "mid-emission",
  "post-emit",
  "pre-phase-a",
  "phase-a-start",
  "phase-a-end",
  "phase-b",
  "pre-report",
]);
let descriptorTooLarge = false;

function compareCodeUnits(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) fail("NON_CANONICAL_NUMBER");
    return String(value);
  }
  if (Array.isArray(value)) return "[" + value.map((entry) => canonicalJson(entry)).join(",") + "]";
  if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) {
    fail("NON_CANONICAL_RECORD");
  }
  const keys = Object.keys(value).sort(compareCodeUnits);
  if (Reflect.ownKeys(value).length !== keys.length) fail("NON_CANONICAL_KEYS");
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
}

function fail(code) {
  assert.fail(code);
}

function plainRecord(value) {
  try {
    return typeof value === "object" && value !== null && !Array.isArray(value) &&
      Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function closedRecord(value, expectedKeys) {
  if (!plainRecord(value)) fail("PROBE_DESCRIPTOR_RECORD");
  let ownKeys;
  try {
    ownKeys = Reflect.ownKeys(value);
  } catch {
    fail("PROBE_DESCRIPTOR_KEYS");
  }
  if (
    ownKeys.length !== expectedKeys.length ||
    ownKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))
  ) fail("PROBE_DESCRIPTOR_KEYS");
  for (const key of expectedKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      fail("PROBE_DESCRIPTOR_ACCESSOR");
    }
  }
  return value;
}

function closedParameters(value, expectedKeys) {
  const record = closedRecord(value, expectedKeys);
  for (const key of expectedKeys) {
    const candidate = record[key];
    if (typeof candidate !== "string" && (!Number.isSafeInteger(candidate) || typeof candidate !== "number")) {
      fail("PROBE_DESCRIPTOR_VALUE");
    }
  }
  return record;
}

function validateDescriptor(value) {
  const descriptor = closedRecord(value, ["schemaVersion", "scenarioId", "parameters"]);
  if (descriptor.schemaVersion !== 2 || typeof descriptor.scenarioId !== "string") fail("PROBE_DESCRIPTOR_SCHEMA");
  let parameters;
  switch (descriptor.scenarioId) {
    case "module-import":
    case "current-root-pause":
    case "member-signature":
    case "bounds":
    case "concurrent-current":
    case "root-swap":
      parameters = closedParameters(descriptor.parameters, []);
      break;
    case "synthetic-declaration":
      parameters = closedParameters(descriptor.parameters, ["variant"]);
      if (!["original", "implementation-only", "ambient", "ambient-lib-ref", "ambient-path-ref"].includes(parameters.variant)) {
        fail("PROBE_DESCRIPTOR_ENUM");
      }
      break;
    case "transitive-signature":
      parameters = closedParameters(descriptor.parameters, ["variant"]);
      if (!["string", "number"].includes(parameters.variant)) fail("PROBE_DESCRIPTOR_ENUM");
      break;
    case "abort-stage":
      parameters = closedParameters(descriptor.parameters, ["stage", "code"]);
      if (!ABORT_STAGES.has(parameters.stage) || !["API_REPORT_CANCELLED", "API_REPORT_TIMEOUT"].includes(parameters.code)) {
        fail("PROBE_DESCRIPTOR_ENUM");
      }
      break;
    case "cleanup-failure":
      parameters = closedParameters(descriptor.parameters, ["prefix"]);
      if (!["prologue-api-", "prologue-entrypoints-"].includes(parameters.prefix)) fail("PROBE_DESCRIPTOR_ENUM");
      break;
    case "fs-failure":
      parameters = closedParameters(descriptor.parameters, ["operation", "prefix"]);
      if (!["mkdtemp", "lstat", "realpath"].includes(parameters.operation) ||
        !["prologue-api-", "prologue-entrypoints-"].includes(parameters.prefix)) fail("PROBE_DESCRIPTOR_ENUM");
      if (parameters.operation === "mkdtemp") {
        if (!["prologue-api-", "prologue-entrypoints-"].includes(parameters.prefix)) fail("PROBE_DESCRIPTOR_ENUM");
      } else if (!["prologue-api-", "prologue-entrypoints-"].includes(parameters.prefix)) {
        fail("PROBE_DESCRIPTOR_ENUM");
      }
      break;
    case "root-rejection":
      parameters = closedParameters(descriptor.parameters, ["variant"]);
      if (!["same", "same-identity", "nested", "wrong-prefix", "symlink", "special", "repo-local"].includes(parameters.variant)) {
        fail("PROBE_DESCRIPTOR_ENUM");
      }
      break;
    case "restart-after-crash":
      parameters = closedParameters(descriptor.parameters, ["crashAfter"]);
      if (![1, 2].includes(parameters.crashAfter)) fail("PROBE_DESCRIPTOR_ENUM");
      break;
    default:
      fail("PROBE_DESCRIPTOR_SCENARIO");
  }
  return { schemaVersion: 2, scenarioId: descriptor.scenarioId, parameters };
}

async function readDescriptor() {
  const chunks = [];
  let byteLength = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    byteLength += bytes.byteLength;
    if (byteLength > MAX_BYTES) {
      descriptorTooLarge = true;
      fail("PROBE_DESCRIPTOR_SIZE");
    }
    chunks.push(bytes);
  }
  let text;
  try {
    text = decoder.decode(Buffer.concat(chunks));
  } catch {
    fail("PROBE_DESCRIPTOR_UTF8");
  }
  if (Buffer.byteLength(text, "utf8") > MAX_BYTES) {
    descriptorTooLarge = true;
    fail("PROBE_DESCRIPTOR_SIZE");
  }
  if (!text.endsWith(NEWLINE)) fail("PROBE_DESCRIPTOR_FRAMING");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail("PROBE_DESCRIPTOR_JSON");
  }
  if (canonicalJson(parsed) + NEWLINE !== text) fail("PROBE_DESCRIPTOR_CANONICAL");
  return validateDescriptor(parsed);
}

function errorProjection(error) {
  try {
    const value = error;
    return {
      code: typeof value?.code === "string" ? value.code : "UNEXPECTED",
      causeRef: typeof value?.causeRef === "string" ? value.causeRef : null,
    };
  } catch {
    return { code: "UNEXPECTED", causeRef: null };
  }
}

function transcript() {
  const value = probe.snapshot();
  const eventPathClass = (path) => {
    if (value.actualRoots.includes(path)) return "root";
    if (value.actualRoots.some((root) => path.startsWith(root + "/"))) return "root-descendant";
    if (value.aliases.includes(path)) return "alias";
    return "other";
  };
  return {
    events: value.events.map((event) => ({ operation: event.operation, path: eventPathClass(event.path) })),
    actualRoots: value.actualRoots,
    aliases: value.aliases,
    faults: value.faults,
  };
}

function project(value) {
  return { ...value, transcript: transcript() };
}

async function isAbsent(path) {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    return error?.code === "ENOENT";
  }
}

async function paused() {
  let timer;
  try {
    await Promise.race([
      probe.waitForPause(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("probe pause timeout")), 15000); }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function complexSource(variant) {
  const source = [
    "interface Hidden {",
    "  tag: string;",
    "}",
    "export interface PublicBox<T extends Hidden = Hidden> {",
    "  readonly value?: T;",
    "}",
    "export function overloaded(value: string): PublicBox;",
    "export function overloaded(value: number): PublicBox;",
    "export function overloaded(value: string | number): PublicBox {",
    "  return {} as PublicBox;",
    "}",
    "export class VisibleClass {",
    "  readonly value: Hidden | undefined;",
    "  constructor(value?: Hidden) {",
    "    this.value = value;",
    "  }",
    "}",
    "export enum Mode { Alpha, Beta }",
    "export namespace Tools {",
    "  export type Alias = Hidden;",
    "}",
    "const defaultValue: PublicBox = {};",
    "export default defaultValue;",
    "export type { PublicBox as BoxAlias };",
    "",
  ].join(NEWLINE);
  if (variant === "implementation-only") return source.replace("  return {} as PublicBox;", '  throw new Error("runtime-only-change");');
  if (variant === "number") return source.replace("tag: string;", "tag: number;");
  if (variant === "ambient") return "export const ambient: Document = document;" + NEWLINE;
  if (variant === "ambient-lib-ref") return '/// <reference lib="dom" />' + NEWLINE + "export const ambient: Document = document;" + NEWLINE;
  if (variant === "ambient-path-ref") return '/// <reference path="./ambient.d.ts" />' + NEWLINE + "export const ambient: Document = document;" + NEWLINE;
  return source;
}

async function syntheticCandidate(source) {
  const surfaces = [
    ["@prologue/sdk", "index", "implemented"],
    ["@prologue/sdk/agent", "agent", "unavailable"],
    ["@prologue/sdk/app-data", "app-data", "unavailable"],
    ["@prologue/sdk/artifact", "artifact", "unavailable"],
    ["@prologue/sdk/character", "character", "unavailable"],
    ["@prologue/sdk/data-source", "data-source", "unavailable"],
    ["@prologue/sdk/delivery", "delivery", "unavailable"],
    ["@prologue/sdk/function", "function", "unavailable"],
    ["@prologue/sdk/hooks", "hooks", "unavailable"],
    ["@prologue/sdk/host/tauri", "host/tauri", "unavailable"],
    ["@prologue/sdk/mcp", "mcp", "unavailable"],
    ["@prologue/sdk/memory", "memory", "unavailable"],
    ["@prologue/sdk/model", "model", "unavailable"],
    ["@prologue/sdk/permissions", "permissions", "unavailable"],
    ["@prologue/sdk/plugin", "plugin", "unavailable"],
    ["@prologue/sdk/session", "session", "unavailable"],
    ["@prologue/sdk/skill", "skill", "unavailable"],
    ["@prologue/sdk/source", "source", "unavailable"],
    ["@prologue/sdk/testing", "testing", "unavailable"],
    ["@prologue/sdk/tool", "tool", "unavailable"],
    ["@prologue/sdk/ui-control", "ui-control", "unavailable"],
  ];
  const entries = surfaces.map(([specifier, path, state]) => ({
    specifier,
    state,
    importPath: "./dist/" + path + ".js",
    typesPath: "./dist/" + path + ".d.ts",
    generatedSourcePath: "packages/sdk/src/" + path + ".ts",
    sourceRefs: specifier === "@prologue/sdk" ? [{ path: "packages/sdk/src/package-info.ts" }] : [],
  }));
  const plan = {
    packageVersion: "1.0.0-rc.3",
    planDigest: "sha256:cd71ad5761ab937fc4be56c5765f5d9a999c3c470c95e116e3e8ef9d94458474",
    entries,
  };
  const generatedSources = new Map(entries.map((entry) => [
    entry.generatedSourcePath,
    encoder.encode(entry.specifier === "@prologue/sdk"
      ? 'export { default } from "./package-info.js";' + NEWLINE + 'export * from "./package-info.js";' + NEWLINE
      : "export {};" + NEWLINE),
  ]));
  const graph = generator.emitDeclarationGraph(
    plan,
    [{
      specifier: "@prologue/sdk",
      ownerItem: "ITEM-01",
      path: "packages/sdk/src/package-info.ts",
      sourceBytes: encoder.encode(source),
    }],
    generatedSources,
    new Uint8Array(await readFile("packages/sdk/package.json")),
    undefined,
  );
  return {
    graph,
    report: generator.buildReportFromDeclarationGraph(plan, graph, undefined),
  };
}
function reportProjection(report) {
  return JSON.parse(canonicalJson(report));
}

function complexMember(report, symbol) {
  const member = report.members.find((candidate) => candidate.specifier === "@prologue/sdk" && candidate.symbol === symbol);
  if (member === undefined) fail("PROBE_COMPLEX_MEMBER");
  return member;
}

function stagedAbortController(stage) {
  const controller = new AbortController();
  if (stage === "pre-root") {
    controller.abort();
    return controller;
  }
  let emitterChecks = 0;
  Object.defineProperty(controller.signal, "aborted", {
    configurable: true,
    enumerable: true,
    get() {
      const stack = new Error().stack || "";
      const phase = probe.phaseSnapshot();
      if (stage === "pre-read") return stack.includes("testAbortFencePreRead") && phase.rootCount === 2 && phase.inputReads === 0;
      if (stage === "post-emit") return stack.includes("testAbortFencePostEmit") && phase.emitted && phase.generatedReads === 0;
      if (stack.includes("testAbortFenceBetweenRoots")) return stage === "between-roots";
      if (stack.includes("testAbortFencePreEmitter")) return stage === "pre-emitter";
      if (stack.includes("testAbortFencePrePhaseA")) return stage === "pre-phase-a";
      if (stack.includes("generate-entrypoints.mjs")) {
        emitterChecks += 1;
        return stage === "mid-emission" && emitterChecks === 3;
      }
      if (stack.includes("testAbortFencePhaseAStart")) return stage === "phase-a-start";
      if (stack.includes("testAbortFencePhaseAEnd")) return stage === "phase-a-end";
      if (stack.includes("testAbortFencePhaseB")) return stage === "phase-b";
      if (stack.includes("testAbortFencePreReport")) return stage === "pre-report";
      return false;
    },
  });
  return controller;
}

function observed(action) {
  try {
    action();
    return "PASSED";
  } catch (error) {
    return errorProjection(error).code;
  }
}

async function execute(descriptor) {
  const parameters = descriptor.parameters;
  switch (descriptor.scenarioId) {
    case "module-import": {
      const exportKeys = Object.keys(generator).sort(compareCodeUnits);
      return project({
        exportKeys,
        descriptors: exportKeys.map((name) => {
          const descriptor = Object.getOwnPropertyDescriptor(generator, name);
          return {
            name,
            configurable: descriptor?.configurable === true,
            enumerable: descriptor?.enumerable === true,
          };
        }),
      });
    }
    case "current-root-pause": {
      probe.configure({ pause: { operation: "lstat", contains: "/entrypoints" } });
      const pending = generator.buildCurrentApiSurface({ repositoryRoot: process.cwd() });
      await paused();
      const before = transcript();
      if (before.actualRoots.length !== 2) fail("PROBE_PAUSE_ROOTS");
      const apiRoot = before.actualRoots[0];
      const entrypointRoot = before.actualRoots[1];
      const canonicalTmp = await realpath(tmpdir());
      const apiEntries = await readdir(apiRoot);
      const entrypointEntries = await readdir(join(entrypointRoot, "entrypoints"));
      await testTransportHook();
      probe.releasePause();
      const report = await pending;
      return project({
        digest: report.digest,
        canonicalTmp,
        roots: before.actualRoots,
        rootParents: before.actualRoots.map((path) => dirname(path)),
        rootBasenames: before.actualRoots.map((path) => basename(path)),
        apiEntries,
        entrypointEntries,
        distinctRoots: apiRoot !== entrypointRoot,
        absent: await Promise.all(before.actualRoots.map((path) => isAbsent(path))),
      });
    }
    case "synthetic-declaration": {
      try {
        const candidate = await syntheticCandidate(complexSource(parameters.variant));
        const declaration = candidate.graph.declarationsByPath.get("dist/package-info.d.ts");
        if (declaration === undefined) fail("PROBE_SYNTHETIC_DECLARATION");
        return project({
          outcome: "report",
          declaration: decoder.decode(declaration),
          report: reportProjection(candidate.report),
        });
      } catch (error) {
        return project({ outcome: "error", ...errorProjection(error) });
      }
    }
    case "member-signature": {
      const candidate = await syntheticCandidate(complexSource("original"));
      return project({ members: reportProjection(candidate.report).members });
    }
    case "transitive-signature": {
      const shape = await syntheticCandidate(complexSource(parameters.variant));
      return project({
        variant: parameters.variant,
        members: reportProjection(shape.report).members,
      });
    }
    case "bounds": {
      const oneMiB = 1048576;
      const invalidPackage = new Uint8Array([255]);
      const emit = (bindings) => generator.emitDeclarationGraph({ entries: [] }, bindings, new Map(), invalidPackage, undefined);
      const sourceBinding = (index, sourceBytes) => ({
        specifier: "@prologue/sdk",
        ownerItem: "ITEM-01",
        path: "packages/sdk/src/bound-" + String(index).padStart(5, "0") + ".ts",
        sourceBytes,
      });
      const exactFile = new Uint8Array(oneMiB).fill(32);
      const exactRows = Array.from({ length: 10000 }, (_, index) => sourceBinding(index, new Uint8Array()));
      const oneMiBSpaces = new Uint8Array(oneMiB).fill(32);
      const exactTotal = Array.from({ length: 64 }, (_, index) => sourceBinding(index, oneMiBSpaces));
      return project({
        exactFile: observed(() => emit([sourceBinding(0, exactFile)])),
        filePlusOne: observed(() => emit([sourceBinding(0, new Uint8Array(oneMiB + 1).fill(32))])),
        exactRows: observed(() => emit(exactRows)),
        rowsPlusOne: observed(() => emit([...exactRows, sourceBinding(10000, new Uint8Array())])),
        exactTotal: observed(() => emit(exactTotal)),
        totalPlusOne: observed(() => emit([...exactTotal, sourceBinding(64, new Uint8Array([32]))])),
      });
    }
    case "concurrent-current": {
      const [left, right] = await Promise.all([
        generator.buildCurrentApiSurface({ repositoryRoot: process.cwd() }),
        generator.buildCurrentApiSurface({ repositoryRoot: process.cwd() }),
      ]);
      const value = transcript();
      return project({
        leftDigest: left.digest,
        rightDigest: right.digest,
        sameCanonical: canonicalJson(left) === canonicalJson(right),
        distinctObjects: left !== right,
        frozen: [Object.isFrozen(left), Object.isFrozen(right)],
        roots: value.actualRoots,
        absent: await Promise.all(value.actualRoots.map((path) => isAbsent(path))),
      });
    }
    case "abort-stage": {
      const controller = stagedAbortController(parameters.stage);
      let failure;
      try {
        await generator.buildCurrentApiSurface({
          repositoryRoot: process.cwd(),
          abort: { signal: controller.signal, code: parameters.code },
        });
      } catch (error) {
        failure = error;
      }
      const value = transcript();
      return project({
        ...errorProjection(failure),
        roots: value.actualRoots,
        absent: await Promise.all(value.actualRoots.map((path) => isAbsent(path))),
      });
    }
    case "cleanup-failure": {
      probe.configure({ fail: { operation: "rm", contains: parameters.prefix } });
      let failure;
      try {
        await generator.buildCurrentApiSurface({ repositoryRoot: process.cwd() });
      } catch (error) {
        failure = error;
      }
      return project(errorProjection(failure));
    }
    case "fs-failure": {
      probe.configure({ fail: { operation: parameters.operation, contains: parameters.prefix } });
      let failure;
      try {
        await generator.buildCurrentApiSurface({ repositoryRoot: process.cwd() });
      } catch (error) {
        failure = error;
      }
      const value = transcript();
      return project({
        ...errorProjection(failure),
        roots: value.actualRoots,
        absent: await Promise.all(value.actualRoots.map((path) => isAbsent(path))),
      });
    }
    case "root-rejection": {
      probe.configure({ repositoryRoot: process.cwd(), scenario: parameters.variant });
      let failure;
      try {
        await generator.buildCurrentApiSurface({ repositoryRoot: process.cwd() });
      } catch (error) {
        failure = error;
      }
      const value = transcript();
      return project({
        ...errorProjection(failure),
        roots: value.actualRoots,
        aliases: value.aliases,
        distinctRoots: value.actualRoots.length === 2 && value.actualRoots[0] !== value.actualRoots[1],
        absent: await Promise.all([...value.actualRoots, ...value.aliases].map((path) => isAbsent(path))),
      });
    }
    case "root-swap": {
      probe.configure({ swap: { index: 0, after: 2 } });
      let failure;
      try {
        await generator.buildCurrentApiSurface({ repositoryRoot: process.cwd() });
      } catch (error) {
        failure = error;
      }
      const value = transcript();
      return project({
        ...errorProjection(failure),
        roots: value.actualRoots,
        absent: await Promise.all(value.actualRoots.map((path) => isAbsent(path))),
      });
    }
    case "restart-after-crash": {
      probe.configure({ crashAfter: 0 });
      const report = await generator.buildCurrentApiSurface({ repositoryRoot: process.cwd() });
      const value = transcript();
      return project({
        digest: report.digest,
        canonicalTmp: await realpath(tmpdir()),
        roots: value.actualRoots,
        absent: await Promise.all(value.actualRoots.map((path) => isAbsent(path))),
      });
    }
    default:
      fail("PROBE_SCENARIO_DISPATCH");
  }
}

async function testTransportHook() {
  await probe.transportHook("after-roots");
}

async function main() {
  let descriptorRead = false;
  try {
    const descriptor = await readDescriptor();
    descriptorRead = true;
    const projection = await execute(descriptor);
    const envelope = {
      schemaVersion: 2,
      scenarioId: descriptor.scenarioId,
      status: "passed",
      projection,
    };
    process.stdout.write(canonicalJson(envelope) + NEWLINE);
  } catch {
    const envelope = descriptorRead
      ? {
        schemaVersion: 2,
        status: "failed",
        code: "PROBE_SCENARIO_FAILED",
        causeRef: "scenario",
        retryable: false,
      }
      : {
        schemaVersion: 2,
        status: "failed",
        code: descriptorTooLarge ? "PROBE_DESCRIPTOR_TOO_LARGE" : "PROBE_DESCRIPTOR_INVALID",
        causeRef: "stdin",
        retryable: false,
      };
    process.stdout.write(canonicalJson(envelope) + NEWLINE);
    process.exitCode = descriptorRead ? 3 : 2;
  }
}

await main();
`;

type SourceReplacement = Readonly<{ needle: string; replacement: string }>;

function replaceUnique(source: string, mutation: SourceReplacement): string {
  expect(source.split(mutation.needle)).toHaveLength(2);
  return source.replace(mutation.needle, mutation.replacement);
}

function instrumentAbortFences(source: string): string {
  const replacements: SourceReplacement[] = [
    {
      needle: '    const repositoryChain = await captureDirectoryChain(cwdReal, "cwd");\n    checkAbort(abort);\n    const canonicalTmp = await fs.realpath(tmpdir());',
      replacement: '    const repositoryChain = await captureDirectoryChain(cwdReal, "cwd");\n    testAbortFencePreRoot(abort);\n    const canonicalTmp = await fs.realpath(tmpdir());',
    },
    {
      needle: '    await assertEmptyDirectory(apiRoot.path, "api-scratch");\n    await assertEmptyDirectory(entrypointRoot.path, "entrypoint-scratch");\n    checkAbort(abort);\n    const exportManifestBytes = await readRegularFile(',
      replacement: '    await assertEmptyDirectory(apiRoot.path, "api-scratch");\n    await assertEmptyDirectory(entrypointRoot.path, "entrypoint-scratch");\n    testAbortFencePreRead(abort);\n    const exportManifestBytes = await readRegularFile(',
    },
    {
      needle: '    if (containsPath(apiRoot.path, cwdReal) || containsPath(cwdReal, apiRoot.path)) {\n      fail("API_INPUT_INVALID", "api-scratch");\n    }\n    checkAbort(abort);\n    entrypointRoot = await allocateScratchRoot(',
      replacement: '    if (containsPath(apiRoot.path, cwdReal) || containsPath(cwdReal, apiRoot.path)) {\n      fail("API_INPUT_INVALID", "api-scratch");\n    }\n    testAbortFenceBetweenRoots(abort);\n    entrypointRoot = await allocateScratchRoot(',
    },
    {
      needle: '      fail("API_PLAN_INVALID", "entrypoint-plan");\n    }\n    checkAbort(abort);\n    /** @type {any} */\n    let receipt;',
      replacement: '      fail("API_PLAN_INVALID", "entrypoint-plan");\n    }\n    testAbortFencePreEmitter(abort);\n    /** @type {any} */\n    let receipt;',
    },
    {
      needle: '    if (!receipt || receipt.status !== "passed" || receipt.outcome !== "emitted") {\n      fail("API_PLAN_INVALID", "entrypoint-emission");\n    }\n    checkAbort(abort);\n    await verifyDirectoryChain(apiChain, "api-scratch");',
      replacement: '    if (!receipt || receipt.status !== "passed" || receipt.outcome !== "emitted") {\n      fail("API_PLAN_INVALID", "entrypoint-emission");\n    }\n    testAbortFencePostEmit(abort);\n    await verifyDirectoryChain(apiChain, "api-scratch");',
    },
    {
      needle: '    const generatedSources = await readGeneratedSources(entrypointRoot, receipt, plan);\n    checkAbort(abort);\n    result = generateApiSurfaceInternal({',
      replacement: '    const generatedSources = await readGeneratedSources(entrypointRoot, receipt, plan);\n    testAbortFencePrePhaseA(abort);\n    result = generateApiSurfaceInternal({',
    },
    {
      needle: '  if (fence !== undefined) fence();\n  const options = compilerOptions(virtualRoot, true);',
      replacement: '  if (fence !== undefined) testAbortFencePhaseAStart(fence);\n  const options = compilerOptions(virtualRoot, true);',
    },
    {
      needle: '  if (fence !== undefined) fence();\n  return { virtualRoot, declarationsByPath };',
      replacement: '  if (fence !== undefined) testAbortFencePhaseAEnd(fence);\n  return { virtualRoot, declarationsByPath };',
    },
    {
      needle: '  if (fence !== undefined) fence();\n  const checker = program.getTypeChecker();',
      replacement: '  if (fence !== undefined) testAbortFencePhaseB(fence);\n  const checker = program.getTypeChecker();',
    },
    {
      needle: '  if (fence !== undefined) fence();\n  return normalizeApiReport(report);',
      replacement: '  if (fence !== undefined) testAbortFencePreReport(fence);\n  return normalizeApiReport(report);',
    },
    {
      needle: '/**\n * Sign a fresh revision-3 dual scratch pair, delegate only the entrypoint root',
      replacement: `function testAbortFencePreRoot(abort) { checkAbort(abort); }
function testAbortFenceBetweenRoots(abort) { checkAbort(abort); }
function testAbortFencePreRead(abort) { checkAbort(abort); }
function testAbortFencePreEmitter(abort) { checkAbort(abort); }
function testAbortFencePostEmit(abort) { checkAbort(abort); }
function testAbortFencePrePhaseA(abort) { checkAbort(abort); }
function testAbortFencePhaseAStart(fence) { fence(); }
function testAbortFencePhaseAEnd(fence) { fence(); }
function testAbortFencePhaseB(fence) { fence(); }
function testAbortFencePreReport(fence) { fence(); }

/**
 * Sign a fresh revision-3 dual scratch pair, delegate only the entrypoint root`,
    },
  ];
  return replacements.reduce(replaceUnique, source);
}

function probeModuleSource(
  logPath: string,
  crashAfter: number,
  recoveryToken: string,
  journalPath: string,
): string {
  return `
import * as actual from "node:fs/promises";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";

const logPath = ${JSON.stringify(logPath)};
const recoveryToken = ${JSON.stringify(recoveryToken)};
const journalPath = ${JSON.stringify(journalPath)};
const events = [];
const actualRoots = [];
const aliases = [];
const faults = [];
const lstatCounts = new Map();
let recoverySequence = initialRecoverySequence();
const state = {
  crashAfter: ${crashAfter},
  fail: undefined,
  pause: undefined,
  pauseHit: false,
  repositoryRoot: "",
  scenario: "",
  swap: undefined,
  swapUsed: false,
};
let pauseStartedResolve;
let pauseStarted = new Promise((resolve) => { pauseStartedResolve = resolve; });
let pauseRelease;

function compareCodeUnits(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return "[" + value.map((entry) => canonicalJson(entry)).join(",") + "]";
  const keys = Object.keys(value).sort(compareCodeUnits);
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
}

function rootPrefix(prefix) {
  const name = basename(prefix);
  if (name !== "prologue-api-" && name !== "prologue-entrypoints-") return prefix;
  return join(dirname(prefix), name + recoveryToken + "-");
}

function initialRecoverySequence() {
  try {
    const text = readFileSync(journalPath, "utf8");
    if (text === "") return 0;
    const lines = text.endsWith("\\n") ? text.slice(0, -1).split("\\n") : [];
    const last = lines.at(-1);
    if (last === undefined) return 0;
    const row = JSON.parse(last);
    return Number.isSafeInteger(row.sequence) && row.sequence >= 0 ? row.sequence : 0;
  } catch {
    return 0;
  }
}

function recordRecovery(kind, path, pathClass) {
  const stat = lstatSync(path, { bigint: true });
  const record = {
    schemaVersion: 1,
    sequence: recoverySequence + 1,
    kind,
    path,
    pathClass,
    dev: stat.dev.toString(),
    ino: stat.ino.toString(),
  };
  const fd = openSync(journalPath, "a");
  try {
    writeSync(fd, canonicalJson(record) + "\\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  recoverySequence += 1;
}

function recordAlias(path, pathClass) {
  aliases.push(path);
  recordRecovery("alias", path, pathClass);
}

function resetPause() {
  pauseStarted = new Promise((resolve) => { pauseStartedResolve = resolve; });
  pauseRelease = undefined;
  state.pauseHit = false;
}

function matches(rule, op, path) {
  return rule !== undefined && rule.operation === op &&
    (rule.contains === undefined || path.includes(rule.contains));
}

function probeError() {
  const error = new Error("PROBE_FAILURE");
  error.code = "EACCES";
  return error;
}

export function configure(next = {}) {
  Object.assign(state, next);
  if (Object.prototype.hasOwnProperty.call(next, "pause")) resetPause();
}

export function snapshot() {
  return JSON.parse(JSON.stringify({ events, actualRoots, aliases, faults }));
}

export function phaseSnapshot() {
  const entrypointRoot = actualRoots[1];
  const inputReads = events.filter((event) => event.operation === "readFile" &&
    !event.path.startsWith(join(entrypointRoot || "", "entrypoints"))).length;
  const generatedReads = events.filter((event) => event.operation === "readFile" &&
    entrypointRoot !== undefined && event.path.startsWith(join(entrypointRoot, "entrypoints"))).length;
  return {
    rootCount: actualRoots.length,
    inputReads,
    generatedReads,
    emitted: entrypointRoot !== undefined && existsSync(join(entrypointRoot, "entrypoints")),
  };
}

export function waitForPause() {
  return pauseStarted;
}

export function releasePause() {
  if (pauseRelease !== undefined) pauseRelease();
}

export async function transportHook(name) {
  events.push({ operation: "transportHook", path: name, result: "" });
}

async function maybePause(op, path) {
  if (!matches(state.pause, op, path) || state.pauseHit) return;
  state.pauseHit = true;
  pauseStartedResolve();
  await new Promise((resolve) => { pauseRelease = resolve; });
}

async function scenarioPath(actualPath) {
  if (actualRoots.length !== 2) return actualPath;
  if (state.scenario === "same") {
    await actual.rm(actualPath, { force: true, recursive: true });
    return actualRoots[0];
  }
  if (state.scenario === "nested") {
    await actual.rm(actualPath, { force: true, recursive: true });
    const path = join(actualRoots[0], "prologue-entrypoints-" + recoveryToken + "-probe-nested");
    await actual.mkdir(path);
    recordAlias(path, "root-descendant");
    return path;
  }
  if (state.scenario === "wrong-prefix") {
    const path = join(dirname(actualPath), "prologue-probe-alias-" + recoveryToken + "-wrong-prefix");
    await actual.rename(actualPath, path);
    recordAlias(path, "tmp-direct");
    return path;
  }
  if (state.scenario === "symlink") {
    await actual.rm(actualPath, { force: true, recursive: true });
    await actual.symlink(actualRoots[0], actualPath, "dir");
    recordAlias(actualPath, "tmp-direct");
    return actualPath;
  }
  if (state.scenario === "special") {
    await actual.rm(actualPath, { force: true, recursive: true });
    await actual.writeFile(actualPath, "x");
    recordAlias(actualPath, "tmp-direct");
    return actualPath;
  }
  if (state.scenario === "repo-local") {
    await actual.rm(actualPath, { force: true, recursive: true });
    const path = join(state.repositoryRoot, "prologue-probe-alias-" + recoveryToken + "-local");
    await actual.mkdir(path);
    recordAlias(path, "sandbox-descendant");
    return path;
  }
  return actualPath;
}

async function invoke(operation, args) {
  const path = typeof args[0] === "string" ? args[0] : "";
  const event = { operation, path, result: "" };
  events.push(event);
  if (matches(state.fail, operation, path)) {
    state.fail = undefined;
    faults.push({ operation, path });
    throw probeError();
  }
  if (operation === "lstat" && state.scenario === "same-identity" && actualRoots.length === 2 && path === actualRoots[1]) {
    await actual.lstat(path);
    return actual.lstat(actualRoots[0], ...args.slice(1));
  }
  if (operation === "lstat" && state.swap !== undefined && !state.swapUsed) {
    const root = actualRoots[state.swap.index];
    const count = (lstatCounts.get(path) || 0) + 1;
    lstatCounts.set(path, count);
    if (root === path && count === state.swap.after) {
      state.swapUsed = true;
      await actual.rm(path, { force: true, recursive: true });
      await actual.mkdir(path);
    }
  }
  await maybePause(operation, path);
  const callArgs = operation === "mkdtemp" ? [rootPrefix(args[0]), ...args.slice(1)] : args;
  const value = await actual[operation](...callArgs);
  if (operation === "mkdtemp") {
    const actualPath = String(value);
    actualRoots.push(actualPath);
    recordRecovery("root", actualPath, "tmp-direct");
    event.result = actualPath;
    if (state.crashAfter > 0 && actualRoots.length === state.crashAfter) {
      process.kill(process.pid, "SIGKILL");
    }
    return scenarioPath(actualPath);
  }
  event.result = typeof value === "string" ? value : "";
  return value;
}

export const lstat = (...args) => invoke("lstat", args);
export const mkdtemp = (...args) => invoke("mkdtemp", args);
export const readFile = (...args) => invoke("readFile", args);
export const readdir = (...args) => invoke("readdir", args);
export const realpath = (...args) => invoke("realpath", args);
export const rm = (...args) => invoke("rm", args);

if (process.argv[1] !== undefined && (
  process.argv[1].endsWith("/scripts/generate-api-report.mjs") ||
  process.argv[1].endsWith("/scripts/check-api-compat.mjs")
)) {
  process.once("exit", () => {
    try { writeFileSync(logPath, JSON.stringify({ events, actualRoots, aliases, faults }) + "\\n"); } catch {}
  });
}
`;
}

const ABORT_FENCE_MUTANTS = [
  { variant: "abort-fence-pre-root", stage: "pre-root", needle: "    testAbortFencePreRoot(abort);", replacement: "    // mutant: deleted pre-root fence" },
  { variant: "abort-fence-between-roots", stage: "between-roots", needle: "    testAbortFenceBetweenRoots(abort);", replacement: "    // mutant: deleted between-roots fence" },
  { variant: "abort-fence-pre-read", stage: "pre-read", needle: "    testAbortFencePreRead(abort);", replacement: "    // mutant: deleted pre-read fence" },
  { variant: "abort-fence-pre-emitter", stage: "pre-emitter", needle: "    testAbortFencePreEmitter(abort);", replacement: "    // mutant: deleted pre-emitter fence" },
  { variant: "abort-fence-post-emit", stage: "post-emit", needle: "    testAbortFencePostEmit(abort);", replacement: "    // mutant: deleted post-emit fence" },
  { variant: "abort-fence-pre-phase-a", stage: "pre-phase-a", needle: "    testAbortFencePrePhaseA(abort);", replacement: "    // mutant: deleted pre-phase-a fence" },
  { variant: "abort-fence-phase-a-start", stage: "phase-a-start", needle: "  if (fence !== undefined) testAbortFencePhaseAStart(fence);", replacement: "  // mutant: deleted phase-a-start fence" },
  { variant: "abort-fence-phase-a-end", stage: "phase-a-end", needle: "  if (fence !== undefined) testAbortFencePhaseAEnd(fence);", replacement: "  // mutant: deleted phase-a-end fence" },
  { variant: "abort-fence-phase-b", stage: "phase-b", needle: "  if (fence !== undefined) testAbortFencePhaseB(fence);", replacement: "  // mutant: deleted phase-b fence" },
  { variant: "abort-fence-pre-report", stage: "pre-report", needle: "  if (fence !== undefined) testAbortFencePreReport(fence);", replacement: "  // mutant: deleted pre-report fence" },
] as const;

const TRANSITIVE_WALK_MUTATION: SourceReplacement = {
  needle: "      TS.forEachChild(node, visit);",
  replacement: "      TS.forEachChild(node, () => {});",
};

const COMPAT_READ_BEFORE_ARGV_MUTATION: SourceReplacement = {
  needle: "async function runCli() {\n  const options = parseCliArguments(process.argv.slice(2));\n  const baseline = await readFixedBaseline(REPOSITORY_ROOT);",
  replacement: "async function runCli() {\n  const baseline = await readFixedBaseline(REPOSITORY_ROOT);\n  const options = parseCliArguments(process.argv.slice(2));",
};

const TRANSPORT_HOOK_NEEDLE = '  await probe.transportHook("after-roots");';
const TRANSPORT_MUTANTS: readonly Readonly<{
  variant: Exclude<RunnerVariant, "base">;
  replacement: string;
}>[] = [
  { variant: "transport-timeout", replacement: "  await new Promise((resolve) => { setTimeout(resolve, 60_000); });" },
  { variant: "transport-signal", replacement: '  process.kill(process.pid, "SIGTERM");\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });' },
  {
    variant: "transport-nonzero",
    replacement: '  process.stdout.write("fixture-secret-must-not-leak:" + process.cwd() + "\\n", () => process.exit(7));\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });',
  },
  {
    variant: "transport-stderr",
    replacement: '  process.stderr.write("fixture-secret-must-not-leak:" + process.cwd() + "\\n", () => process.exit(0));\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });',
  },
  {
    variant: "transport-malformed",
    replacement: '  process.stdout.write("{", () => process.exit(0));\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });',
  },
  {
    variant: "transport-extra-lf",
    replacement: '  process.stdout.write("{}\\n\\n", () => process.exit(0));\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });',
  },
  {
    variant: "transport-wrong-schema",
    replacement: '  process.stdout.write("{\\"projection\\":{},\\"scenarioId\\":\\"current-root-pause\\",\\"schemaVersion\\":1,\\"status\\":\\"passed\\"}\\n", () => process.exit(0));\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });',
  },
  {
    variant: "transport-wrong-key",
    replacement: '  process.stdout.write("{\\"extra\\":true,\\"projection\\":{},\\"scenarioId\\":\\"current-root-pause\\",\\"schemaVersion\\":2,\\"status\\":\\"passed\\"}\\n", () => process.exit(0));\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });',
  },
  {
    variant: "transport-wrong-status",
    replacement: '  process.stdout.write("{\\"projection\\":{},\\"scenarioId\\":\\"current-root-pause\\",\\"schemaVersion\\":2,\\"status\\":\\"failed\\"}\\n", () => process.exit(0));\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });',
  },
  {
    variant: "transport-wrong-scenario",
    replacement: '  process.stdout.write("{\\"projection\\":{},\\"scenarioId\\":\\"module-import\\",\\"schemaVersion\\":2,\\"status\\":\\"passed\\"}\\n", () => process.exit(0));\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });',
  },
  {
    variant: "transport-oversized",
    replacement: '  process.stdout.write("x".repeat(65537), () => process.exit(0));\n  await new Promise((resolve) => { setTimeout(resolve, 60_000); });',
  },
];

type ProbedScenarioId =
  | "module-import"
  | "current-root-pause"
  | "synthetic-declaration"
  | "member-signature"
  | "transitive-signature"
  | "bounds"
  | "concurrent-current"
  | "abort-stage"
  | "cleanup-failure"
  | "fs-failure"
  | "root-rejection"
  | "root-swap"
  | "restart-after-crash";

type ProbedScenario = Readonly<{
  schemaVersion: 2;
  scenarioId: ProbedScenarioId;
  parameters: Readonly<Record<string, string | number>>;
}>;

type ProbedScenarioEnvelope = Readonly<{
  schemaVersion: 2;
  scenarioId: ProbedScenarioId;
  status: "passed";
  projection: Readonly<Record<string, unknown>>;
}>;

type FailedProbedScenarioEnvelope = Readonly<{
  schemaVersion: 2;
  status: "failed";
  code: "PROBE_DESCRIPTOR_INVALID" | "PROBE_DESCRIPTOR_TOO_LARGE" | "PROBE_SCENARIO_FAILED";
  causeRef: "stdin" | "scenario";
  retryable: false;
}>;

type ProbedHarnessErrorCode =
  | "PROBE_RUNNER_TIMEOUT"
  | "PROBE_RUNNER_SIGNAL"
  | "PROBE_RUNNER_EXIT"
  | "PROBE_RUNNER_STDERR"
  | "PROBE_ENVELOPE_TOO_LARGE"
  | "PROBE_ENVELOPE_INVALID"
  | "PROBE_RECOVERY_CLEANUP_FAILED";

type ProbedHarnessCauseRef = "process" | "stdout" | "stderr" | "envelope" | "cleanup";

class ProbedHarnessError extends Error {
  declare readonly code: ProbedHarnessErrorCode;
  declare readonly retryable: false;
  declare readonly causeRef: ProbedHarnessCauseRef;

  constructor(code: ProbedHarnessErrorCode, causeRef: ProbedHarnessCauseRef) {
    super(code);
    Object.defineProperties(this, {
      name: { configurable: true, enumerable: false, value: "ProbedHarnessError", writable: true },
      message: { configurable: true, enumerable: false, value: code, writable: true },
      stack: { configurable: true, enumerable: false, value: "ProbedHarnessError: " + code, writable: true },
      code: { configurable: false, enumerable: true, value: code, writable: false },
      retryable: { configurable: false, enumerable: true, value: false, writable: false },
      causeRef: { configurable: false, enumerable: true, value: causeRef, writable: false },
    });
  }
}

type GeneratorVariant =
  | "base"
  | "internal-surface"
  | "transitive-walk-mutant"
  | (typeof ABORT_FENCE_MUTANTS)[number]["variant"];

type CompatVariant = "base" | "read-before-argv";

type RunnerVariant =
  | "base"
  | "transport-timeout"
  | "transport-signal"
  | "transport-nonzero"
  | "transport-stderr"
  | "transport-malformed"
  | "transport-extra-lf"
  | "transport-wrong-schema"
  | "transport-wrong-key"
  | "transport-wrong-status"
  | "transport-wrong-scenario"
  | "transport-oversized";

type RecoveryRecord = Readonly<{
  schemaVersion: 1;
  sequence: number;
  kind: "root" | "alias";
  path: string;
  pathClass: "tmp-direct" | "root-descendant" | "sandbox-descendant";
  dev: string;
  ino: string;
}>;

type RecoveryReceipt = Readonly<{
  ownedPaths: readonly string[];
  cleanupKnown: boolean;
  journalKnown: boolean;
}>;

type RecoveryFault = "rm-reject" | "lstat-non-enoent" | undefined;

type ProbedSandbox = Readonly<{
  sandbox: string;
  canonicalSandbox: string;
  canonicalTmp: string;
  recoveryToken: string;
  journalPath: string;
  runnerPath: string;
  generatorPath: string;
  compatPath: string;
  logPath: string;
}>;

function literalModuleSpecifier(node: ts.Node): boolean {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

function assertLiteralDependencySource(path: string, source: string, runner = false): void {
  const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.ES2024, true, ts.ScriptKind.JS);
  expect((parsed as typeof parsed & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics).toEqual([]);
  let dynamicImports = 0;
  let requires = 0;
  const inspect = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && !literalModuleSpecifier(node.moduleSpecifier)) {
      throw new Error("NONLITERAL_STATIC:" + path);
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && !literalModuleSpecifier(node.moduleSpecifier)) {
      throw new Error("NONLITERAL_EXPORT:" + path);
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      if (node.moduleReference.expression === undefined || !literalModuleSpecifier(node.moduleReference.expression)) {
        throw new Error("NONLITERAL_IMPORT_EQUALS:" + path);
      }
    }
    if (ts.isImportTypeNode(node) && (!ts.isLiteralTypeNode(node.argument) || !literalModuleSpecifier(node.argument.literal))) {
      throw new Error("NONLITERAL_IMPORT_TYPE:" + path);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) dynamicImports += 1;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") requires += 1;
    ts.forEachChild(node, inspect);
  };
  inspect(parsed);
  expect(dynamicImports).toBe(0);
  expect(requires).toBe(0);
  if (runner) {
    const imports = parsed.statements
      .filter((statement): statement is ts.ImportDeclaration => ts.isImportDeclaration(statement))
      .map((statement) => {
        if (!literalModuleSpecifier(statement.moduleSpecifier)) throw new Error("NONLITERAL_STATIC:" + path);
        return (statement.moduleSpecifier as ts.StringLiteral | ts.NoSubstitutionTemplateLiteral).text;
      })
      .sort(compareCodeUnits);
    expect(imports).toEqual([
      "./fs-probe.mjs",
      "./generate-api-report.mjs",
      "node:assert/strict",
      "node:fs/promises",
      "node:os",
      "node:path",
    ]);
  }
}

function assertMaterializedSources(
  runnerSource: string,
  probeSource: string,
  generatorSource: string,
  compatSource: string,
): void {
  assertLiteralDependencySource("api-report-test-runner.mjs", runnerSource, true);
  assertLiteralDependencySource("fs-probe.mjs", probeSource);
  assertLiteralDependencySource("generate-api-report.mjs", generatorSource);
  assertLiteralDependencySource("check-api-compat.mjs", compatSource);
}

async function instrumentedGeneratorSource(variant: GeneratorVariant): Promise<string> {
  let source = instrumentAbortFences(await readFile(GENERATOR_PATH, "utf8"));
  expect(source.split(FS_IMPORT)).toHaveLength(2);
  if (variant === "internal-surface" || variant === "transitive-walk-mutant") {
    for (const mutation of INTERNAL_SURFACE_EXPORTS) source = replaceUnique(source, mutation);
  }
  if (variant === "transitive-walk-mutant") source = replaceUnique(source, TRANSITIVE_WALK_MUTATION);
  const abortMutant = ABORT_FENCE_MUTANTS.find((candidate) => candidate.variant === variant);
  if (abortMutant !== undefined) source = replaceUnique(source, abortMutant);
  return replaceUnique(source, { needle: FS_IMPORT, replacement: PROBE_FS_IMPORT });
}

async function instrumentedCompatSource(variant: CompatVariant): Promise<string> {
  let source = await readFile(COMPAT_PATH, "utf8");
  expect(source.split(FS_IMPORT)).toHaveLength(2);
  if (variant === "read-before-argv") source = replaceUnique(source, COMPAT_READ_BEFORE_ARGV_MUTATION);
  return replaceUnique(source, { needle: FS_IMPORT, replacement: PROBE_FS_IMPORT });
}

function instrumentedRunnerSource(variant: RunnerVariant): string {
  if (variant === "base") return PROBED_RUNNER_SOURCE;
  const mutant = TRANSPORT_MUTANTS.find((candidate) => candidate.variant === variant);
  if (mutant === undefined) throw new Error("INVALID_RUNNER_VARIANT");
  return replaceUnique(PROBED_RUNNER_SOURCE, {
    needle: TRANSPORT_HOOK_NEEDLE,
    replacement: mutant.replacement,
  });
}

async function materializeProbedSandbox(
  options: Readonly<{
    generatorVariant?: GeneratorVariant;
    compatVariant?: CompatVariant;
    runnerVariant?: RunnerVariant;
    crashAfter?: number;
  }> = {},
): Promise<ProbedSandbox> {
  const generatorVariant = options.generatorVariant ?? "base";
  const compatVariant = options.compatVariant ?? "base";
  const runnerVariant = options.runnerVariant ?? "base";
  const crashAfter = options.crashAfter ?? 0;
  if (![0, 1, 2].includes(crashAfter)) throw new Error("INVALID_PROBE_CRASH_AFTER");
  const recoveryToken = randomBytes(16).toString("hex");
  const canonicalTmp = await realpath(tmpdir());
  const sandbox = await mkdtemp(join(tmpdir(), "prologue-report-probe-"));
  const canonicalSandbox = await realpath(sandbox);
  const logPath = join(canonicalSandbox, "fs-events.json");
  const journalPath = join(canonicalSandbox, "recovery-journal.jsonl");
  const runnerPath = join(canonicalSandbox, "scripts", "api-report-test-runner.mjs");
  const generatorPath = join(canonicalSandbox, "scripts", "generate-api-report.mjs");
  const compatPath = join(canonicalSandbox, "scripts", "check-api-compat.mjs");
  try {
    await assertNoOwnedTokenPaths(canonicalTmp, recoveryToken);
    await writeFile(journalPath, "");
    const copied = [
      "scripts/generate-entrypoints.mjs",
      "packages/sdk/test/fixtures/item-01/export-manifest.v2.json",
      "packages/sdk/package.json",
      "packages/sdk/src/package-info.ts",
      "packages/sdk/src/function-p0.ts",
      "packages/sdk/src/model-p0.ts",
      "packages/sdk/src/session-p0.ts",
      "packages/sdk/src/app-data-p0.ts",
      "packages/sdk/src/agent-p0.ts",
      "packages/sdk/src/tool-p0.ts",
      "packages/sdk/src/permissions-p0.ts",
      "packages/sdk/src/testing-p0.ts",
      "packages/sdk/src/host-tauri-value.ts",
      "api-report/@prologue-sdk.api.md",
    ];
    for (const relativePath of copied) {
      const target = join(canonicalSandbox, relativePath);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await readFile(join(ROOT, relativePath)));
    }
    await symlink(join(ROOT, "node_modules"), join(canonicalSandbox, "node_modules"), "dir");
    const runnerSource = instrumentedRunnerSource(runnerVariant);
    const probeSource = probeModuleSource(logPath, crashAfter, recoveryToken, journalPath);
    const generatorSource = await instrumentedGeneratorSource(generatorVariant);
    const compatSource = await instrumentedCompatSource(compatVariant);
    assertMaterializedSources(runnerSource, probeSource, generatorSource, compatSource);
    await writeFile(join(canonicalSandbox, "scripts", "fs-probe.mjs"), probeSource);
    await writeFile(generatorPath, generatorSource);
    await writeFile(compatPath, compatSource);
    await writeFile(runnerPath, runnerSource);
    return {
      sandbox,
      canonicalSandbox,
      canonicalTmp,
      recoveryToken,
      journalPath,
      runnerPath,
      generatorPath,
      compatPath,
      logPath,
    };
  } catch (error) {
    await rm(sandbox, { force: true, recursive: true });
    throw error;
  }
}

function makeProbedScenario(
  scenarioId: ProbedScenarioId,
  parameters: Readonly<Record<string, string | number>>,
): ProbedScenario {
  return { schemaVersion: 2, scenarioId, parameters };
}

const PROBED_MAX_BYTES = 65_536;
const RECOVERY_JOURNAL_MAX_BYTES = 131_072;
const RECOVERY_JOURNAL_MAX_RECORDS = 128;

type OwnedRecoveryPath = Readonly<{
  kind: "root" | "alias";
  path: string;
  pathClass: "tmp-direct" | "root-descendant" | "sandbox-descendant";
  sequence: number;
}>;

function plainRecord(value: unknown): value is Record<string, unknown> {
  try {
    return typeof value === "object" && value !== null && !Array.isArray(value) &&
      Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function exactOwnKeys(value: unknown, expected: readonly string[]): value is Record<string, unknown> {
  if (!plainRecord(value)) return false;
  try {
    const keys = Object.keys(value).sort(compareCodeUnits);
    return Reflect.ownKeys(value).length === expected.length &&
      canonicalJson(keys) === canonicalJson([...expected].sort(compareCodeUnits)) &&
      expected.every((key) => Object.prototype.hasOwnProperty.call(value, key));
  } catch {
    return false;
  }
}

function canonicalJsonLine(value: unknown, line: string): boolean {
  try {
    return canonicalJson(value) + "\n" === line;
  } catch {
    return false;
  }
}

function expectedProjectionKeys(
  scenarioId: ProbedScenarioId,
  projection: Record<string, unknown>,
): readonly string[] | undefined {
  switch (scenarioId) {
    case "module-import":
      return ["descriptors", "exportKeys", "transcript"];
    case "current-root-pause":
      return ["absent", "apiEntries", "canonicalTmp", "digest", "distinctRoots", "entrypointEntries", "rootBasenames", "rootParents", "roots", "transcript"];
    case "synthetic-declaration":
      return projection.outcome === "report"
        ? ["declaration", "outcome", "report", "transcript"]
        : projection.outcome === "error"
          ? ["causeRef", "code", "outcome", "transcript"]
          : undefined;
    case "member-signature":
      return ["members", "transcript"];
    case "transitive-signature":
      return ["members", "transcript", "variant"];
    case "bounds":
      return ["exactFile", "exactRows", "exactTotal", "filePlusOne", "rowsPlusOne", "totalPlusOne", "transcript"];
    case "concurrent-current":
      return ["absent", "distinctObjects", "frozen", "leftDigest", "rightDigest", "roots", "sameCanonical", "transcript"];
    case "abort-stage":
      return ["absent", "causeRef", "code", "roots", "transcript"];
    case "cleanup-failure":
      return ["causeRef", "code", "transcript"];
    case "fs-failure":
      return ["absent", "causeRef", "code", "roots", "transcript"];
    case "root-rejection":
      return ["absent", "aliases", "causeRef", "code", "distinctRoots", "roots", "transcript"];
    case "root-swap":
      return ["absent", "causeRef", "code", "roots", "transcript"];
    case "restart-after-crash":
      return ["absent", "canonicalTmp", "digest", "roots", "transcript"];
  }
}

function parseProbedEnvelope(
  text: string,
  expectedScenario: ProbedScenarioId,
): ProbedScenarioEnvelope {
  if (Buffer.byteLength(text, "utf8") > PROBED_MAX_BYTES) {
    throw new ProbedHarnessError("PROBE_ENVELOPE_TOO_LARGE", "stdout");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ProbedHarnessError("PROBE_ENVELOPE_INVALID", "envelope");
  }
  if (!plainRecord(parsed) || !canonicalJsonLine(parsed, text) ||
    !exactOwnKeys(parsed, ["projection", "scenarioId", "schemaVersion", "status"]) ||
    parsed.schemaVersion !== 2 || parsed.scenarioId !== expectedScenario || parsed.status !== "passed" ||
    !plainRecord(parsed.projection)) {
    throw new ProbedHarnessError("PROBE_ENVELOPE_INVALID", "envelope");
  }
  const projection = parsed.projection;
  const keys = expectedProjectionKeys(expectedScenario, projection);
  if (keys === undefined || !exactOwnKeys(projection, keys)) {
    throw new ProbedHarnessError("PROBE_ENVELOPE_INVALID", "envelope");
  }
  return parsed as ProbedScenarioEnvelope;
}

function parseFailedProbedEnvelope(text: string): FailedProbedScenarioEnvelope {
  if (Buffer.byteLength(text, "utf8") > PROBED_MAX_BYTES) {
    throw new ProbedHarnessError("PROBE_ENVELOPE_TOO_LARGE", "stdout");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ProbedHarnessError("PROBE_ENVELOPE_INVALID", "envelope");
  }
  if (!plainRecord(parsed) || !canonicalJsonLine(parsed, text) ||
    !exactOwnKeys(parsed, ["causeRef", "code", "retryable", "schemaVersion", "status"]) ||
    parsed.schemaVersion !== 2 || parsed.status !== "failed" || parsed.retryable !== false ||
    (parsed.code !== "PROBE_DESCRIPTOR_INVALID" && parsed.code !== "PROBE_DESCRIPTOR_TOO_LARGE" &&
      parsed.code !== "PROBE_SCENARIO_FAILED") ||
    (parsed.causeRef !== "stdin" && parsed.causeRef !== "scenario")) {
    throw new ProbedHarnessError("PROBE_ENVELOPE_INVALID", "envelope");
  }
  return parsed as FailedProbedScenarioEnvelope;
}

function spawnProbedChild(
  sandbox: ProbedSandbox,
  args: readonly string[],
  options: Readonly<{ input?: string | Uint8Array; timeout?: number }> = {},
): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [...args], {
    cwd: sandbox.canonicalSandbox,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
    input: options.input,
    timeout: options.timeout ?? 180_000,
    maxBuffer: PROBED_MAX_BYTES,
    windowsHide: true,
  });
}

function childText(value: string | Buffer | null | undefined): string {
  return typeof value === "string" ? value : value === undefined || value === null ? "" : value.toString("utf8");
}

function processErrorCode(error: Error | undefined): string {
  return error !== undefined && typeof (error as NodeJS.ErrnoException).code === "string"
    ? (error as NodeJS.ErrnoException).code!
    : "";
}

function classifyProbedChild(result: SpawnSyncReturns<string>): ProbedHarnessError | undefined {
  const code = processErrorCode(result.error);
  const stdout = childText(result.stdout);
  const stderr = childText(result.stderr);
  if (code === "ETIMEDOUT") return new ProbedHarnessError("PROBE_RUNNER_TIMEOUT", "process");
  if (code === "ENOBUFS" || code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ||
    Buffer.byteLength(stdout, "utf8") > PROBED_MAX_BYTES) {
    return new ProbedHarnessError("PROBE_ENVELOPE_TOO_LARGE", "stdout");
  }
  if (result.signal !== null) return new ProbedHarnessError("PROBE_RUNNER_SIGNAL", "process");
  if (result.error !== undefined || result.status !== 0) return new ProbedHarnessError("PROBE_RUNNER_EXIT", "process");
  if (stderr !== "") return new ProbedHarnessError("PROBE_RUNNER_STDERR", "stderr");
  return undefined;
}

function spawnProbedScenario(
  sandbox: ProbedSandbox,
  descriptor: ProbedScenario,
  timeout = 180_000,
): ProbedScenarioEnvelope {
  const result = spawnProbedChild(sandbox, [sandbox.runnerPath], {
    input: canonicalJson(descriptor) + "\n",
    timeout,
  });
  const issue = classifyProbedChild(result);
  if (issue !== undefined) throw issue;
  return parseProbedEnvelope(childText(result.stdout), descriptor.scenarioId);
}

function projectionOf(envelope: ProbedScenarioEnvelope): Record<string, any> {
  return envelope.projection as Record<string, any>;
}

function transcriptOf(projection: Record<string, any>): {
  actualRoots: string[];
  aliases: string[];
  events: Array<{ operation: string; path: string }>;
  faults: Array<{ operation: string; path: string }>;
} {
  const transcript = projection.transcript;
  if (typeof transcript !== "object" || transcript === null || Array.isArray(transcript)) {
    throw new Error("PROBE_TRANSCRIPT_MISSING");
  }
  const actualRoots = (transcript as Record<string, unknown>).actualRoots;
  const aliases = (transcript as Record<string, unknown>).aliases;
  const events = (transcript as Record<string, unknown>).events;
  const faults = (transcript as Record<string, unknown>).faults;
  if (!Array.isArray(actualRoots) || !Array.isArray(aliases) || !Array.isArray(events) || !Array.isArray(faults) ||
    !actualRoots.every((path) => typeof path === "string") ||
    !aliases.every((path) => typeof path === "string") ||
    !faults.every((fault) => typeof fault === "object" && fault !== null &&
      typeof (fault as { operation?: unknown }).operation === "string" &&
      typeof (fault as { path?: unknown }).path === "string")) {
    throw new Error("PROBE_TRANSCRIPT_INVALID");
  }
  return {
    actualRoots: actualRoots as string[],
    aliases: aliases as string[],
    events: events as Array<{ operation: string; path: string }>,
    faults: faults as Array<{ operation: string; path: string }>,
  };
}

function rootPrefixMatches(name: string, token: string): boolean {
  return name.startsWith("prologue-api-" + token + "-") ||
    name.startsWith("prologue-entrypoints-" + token + "-");
}

function aliasPrefixMatches(name: string, token: string): boolean {
  return name.startsWith("prologue-probe-alias-" + token + "-");
}

function directTmpOwnedPath(sandbox: ProbedSandbox, path: string): boolean {
  return dirname(path) === sandbox.canonicalTmp &&
    (rootPrefixMatches(basename(path), sandbox.recoveryToken) || aliasPrefixMatches(basename(path), sandbox.recoveryToken));
}

function rootDescendantOwnedPath(sandbox: ProbedSandbox, path: string): boolean {
  if (!path.startsWith(sandbox.canonicalTmp + "/")) return false;
  const relative = path.slice(sandbox.canonicalTmp.length + 1);
  const separator = relative.indexOf("/");
  return separator > 0 && rootPrefixMatches(relative.slice(0, separator), sandbox.recoveryToken);
}

function sandboxAliasOwnedPath(sandbox: ProbedSandbox, path: string): boolean {
  return dirname(path) === sandbox.canonicalSandbox && aliasPrefixMatches(basename(path), sandbox.recoveryToken);
}

function validOwnedPath(
  sandbox: ProbedSandbox,
  path: string,
  pathClass: OwnedRecoveryPath["pathClass"],
): boolean {
  if (resolve(path) !== path) return false;
  if (pathClass === "tmp-direct") return directTmpOwnedPath(sandbox, path);
  if (pathClass === "root-descendant") return rootDescendantOwnedPath(sandbox, path);
  return sandboxAliasOwnedPath(sandbox, path);
}

function validRecoveryRecord(
  sandbox: ProbedSandbox,
  value: unknown,
  expectedSequence: number,
): value is RecoveryRecord {
  if (!exactOwnKeys(value, ["dev", "ino", "kind", "path", "pathClass", "schemaVersion", "sequence"]) ||
    value.schemaVersion !== 1 || value.sequence !== expectedSequence ||
    (value.kind !== "root" && value.kind !== "alias") ||
    (value.pathClass !== "tmp-direct" && value.pathClass !== "root-descendant" &&
      value.pathClass !== "sandbox-descendant") ||
    typeof value.path !== "string" || typeof value.dev !== "string" || typeof value.ino !== "string" ||
    !/^(0|[1-9]\d*)$/.test(value.dev) || !/^(0|[1-9]\d*)$/.test(value.ino) ||
    !validOwnedPath(sandbox, value.path, value.pathClass)) {
    return false;
  }
  return value.kind !== "root" || value.pathClass === "tmp-direct" &&
    rootPrefixMatches(basename(value.path), sandbox.recoveryToken);
}

async function readRecoveryJournal(
  sandbox: ProbedSandbox,
): Promise<Readonly<{ records: readonly OwnedRecoveryPath[]; known: boolean }>> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(sandbox.journalPath));
  } catch {
    return { records: [], known: false };
  }
  if (bytes.byteLength > RECOVERY_JOURNAL_MAX_BYTES) return { records: [], known: false };
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { records: [], known: false };
  }
  if (text === "") return { records: [], known: true };
  if (!text.endsWith("\n")) return { records: [], known: false };
  const lines = text.slice(0, -1).split("\n");
  if (lines.length > RECOVERY_JOURNAL_MAX_RECORDS) return { records: [], known: false };
  const records: OwnedRecoveryPath[] = [];
  for (const [index, line] of lines.entries()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return { records, known: false };
    }
    if (!canonicalJsonLine(parsed, line + "\n") || !validRecoveryRecord(sandbox, parsed, index + 1)) {
      return { records, known: false };
    }
    records.push({
      kind: parsed.kind,
      path: parsed.path,
      pathClass: parsed.pathClass,
      sequence: parsed.sequence,
    });
  }
  return { records, known: true };
}

async function discoverOwnedTokenPaths(
  sandbox: ProbedSandbox,
): Promise<Readonly<{ records: readonly OwnedRecoveryPath[]; known: boolean }>> {
  const records: OwnedRecoveryPath[] = [];
  let known = true;
  let sequence = 1_000_000;
  try {
    for (const name of await readdir(sandbox.canonicalTmp)) {
      if (!rootPrefixMatches(name, sandbox.recoveryToken) && !aliasPrefixMatches(name, sandbox.recoveryToken)) continue;
      records.push({
        kind: aliasPrefixMatches(name, sandbox.recoveryToken) ? "alias" : "root",
        path: join(sandbox.canonicalTmp, name),
        pathClass: "tmp-direct",
        sequence,
      });
      sequence += 1;
    }
  } catch {
    known = false;
  }
  try {
    for (const name of await readdir(sandbox.canonicalSandbox)) {
      if (!aliasPrefixMatches(name, sandbox.recoveryToken)) continue;
      records.push({
        kind: "alias",
        path: join(sandbox.canonicalSandbox, name),
        pathClass: "sandbox-descendant",
        sequence,
      });
      sequence += 1;
    }
  } catch {
    known = false;
  }
  if (records.length > RECOVERY_JOURNAL_MAX_RECORDS) known = false;
  return { records, known };
}

async function assertNoOwnedTokenPaths(canonicalTmp: string, token: string): Promise<void> {
  const names = await readdir(canonicalTmp);
  if (names.some((name) => rootPrefixMatches(name, token) || aliasPrefixMatches(name, token))) {
    throw new Error("PROBE_TOKEN_COLLISION");
  }
}

async function pathIsAbsent(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}

async function strictRemoveAndAssertAbsent(
  path: string,
  state: { fault: RecoveryFault; used: boolean },
): Promise<boolean> {
  let known = true;
  if (!state.used && state.fault === "rm-reject") {
    state.used = true;
    known = false;
  }
  try {
    await rm(path, { force: true, recursive: true });
  } catch {
    known = false;
  }
  if (!state.used && state.fault === "lstat-non-enoent") {
    state.used = true;
    known = false;
  }
  if (!await pathIsAbsent(path)) known = false;
  return known;
}

async function recoverProbedSandbox(
  sandbox: ProbedSandbox,
  fault: RecoveryFault = undefined,
): Promise<RecoveryReceipt> {
  const journal = await readRecoveryJournal(sandbox);
  const discovered = await discoverOwnedTokenPaths(sandbox);
  const merged = new Map<string, OwnedRecoveryPath>();
  for (const row of [...journal.records, ...discovered.records]) {
    const current = merged.get(row.path);
    if (current === undefined || row.kind === "alias" || row.sequence < current.sequence) merged.set(row.path, row);
  }
  const aliases = [...merged.values()]
    .filter((row) => row.kind === "alias")
    .sort((left, right) => right.sequence - left.sequence);
  const roots = [...merged.values()]
    .filter((row) => row.kind === "root")
    .sort((left, right) => right.sequence - left.sequence);
  const faultState = { fault, used: false };
  let cleanupKnown = journal.known && discovered.known;
  for (const row of [...aliases, ...roots]) {
    if (!await strictRemoveAndAssertAbsent(row.path, faultState)) cleanupKnown = false;
  }
  if (!await strictRemoveAndAssertAbsent(sandbox.sandbox, faultState)) cleanupKnown = false;
  return {
    ownedPaths: [...aliases, ...roots].map((row) => row.path),
    cleanupKnown,
    journalKnown: journal.known && discovered.known,
  };
}

async function settleProbedSandbox<T>(
  sandbox: ProbedSandbox,
  work: () => Promise<T> | T,
  options: Readonly<{
    recoveryFault?: RecoveryFault;
    beforeRecovery?: (sandbox: ProbedSandbox) => Promise<void>;
    onRecovery?: (receipt: RecoveryReceipt) => void;
  }> = {},
): Promise<T> {
  let value: T | undefined;
  let workError: unknown;
  try {
    value = await work();
  } catch (error) {
    workError = error;
  }
  if (options.beforeRecovery !== undefined) {
    try {
      await options.beforeRecovery(sandbox);
    } catch {
      workError = workError ?? new ProbedHarnessError("PROBE_RECOVERY_CLEANUP_FAILED", "cleanup");
    }
  }
  let receipt: RecoveryReceipt;
  try {
    receipt = await recoverProbedSandbox(sandbox, options.recoveryFault);
  } catch {
    receipt = { ownedPaths: [], cleanupKnown: false, journalKnown: false };
  }
  options.onRecovery?.(receipt);
  if (!receipt.cleanupKnown || !receipt.journalKnown) {
    throw new ProbedHarnessError("PROBE_RECOVERY_CLEANUP_FAILED", "cleanup");
  }
  if (workError !== undefined) throw workError;
  return value as T;
}

async function runProbedScenario(
  descriptor: ProbedScenario,
  options: Readonly<{
    generatorVariant?: GeneratorVariant;
    compatVariant?: CompatVariant;
    runnerVariant?: RunnerVariant;
    crashAfter?: number;
    timeout?: number;
    recoveryFault?: RecoveryFault;
    beforeRecovery?: (sandbox: ProbedSandbox) => Promise<void>;
    onSandbox?: (sandbox: ProbedSandbox) => void;
    onRecovery?: (receipt: RecoveryReceipt) => void;
  }> = {},
): Promise<ProbedScenarioEnvelope> {
  const sandbox = await materializeProbedSandbox(options);
  options.onSandbox?.(sandbox);
  return await settleProbedSandbox(
    sandbox,
    () => spawnProbedScenario(sandbox, descriptor, options.timeout ?? 180_000),
    options,
  );
}

async function runRawProbedDescriptor(
  input: string | Uint8Array,
  options: Readonly<{
    runnerVariant?: RunnerVariant;
    recoveryFault?: RecoveryFault;
    beforeRecovery?: (sandbox: ProbedSandbox) => Promise<void>;
    onRecovery?: (receipt: RecoveryReceipt) => void;
  }> = {},
): Promise<SpawnSyncReturns<string>> {
  const sandbox = await materializeProbedSandbox(options);
  return await settleProbedSandbox(
    sandbox,
    () => spawnProbedChild(sandbox, [sandbox.runnerPath], { input }),
    options,
  );
}

function expectClosedProbedHarnessError(
  error: unknown,
  code: ProbedHarnessErrorCode,
  causeRef: ProbedHarnessCauseRef,
  forbidden: readonly string[] = [],
): void {
  expect(error).toBeInstanceOf(ProbedHarnessError);
  const value = error as ProbedHarnessError;
  expect(value.code).toBe(code);
  expect(value.causeRef).toBe(causeRef);
  expect(value.retryable).toBe(false);
  expect(value.name).toBe("ProbedHarnessError");
  expect(value.message).toBe(code);
  expect(value.stack).toBe("ProbedHarnessError: " + code);
  expect(Object.keys(value).sort(compareCodeUnits)).toEqual(["causeRef", "code", "retryable"]);
  const visible = JSON.stringify(value) + "\n" + value.name + "\n" + value.message + "\n" + value.stack;
  for (const valueToReject of forbidden) expect(visible).not.toContain(valueToReject);
}

type CliTranscript = Readonly<{
  actualRoots: string[];
  aliases: string[];
  events: Array<{ operation: string; path: string }>;
  faults: Array<{ operation: string; path: string }>;
}>;

async function runProbedCli(
  script: "generator" | "compat",
  argv: readonly string[],
  options: Readonly<{
    generatorVariant?: GeneratorVariant;
    compatVariant?: CompatVariant;
    onRecovery?: (receipt: RecoveryReceipt) => void;
  }> = {},
): Promise<Readonly<{
  result: SpawnSyncReturns<string>;
  transcript: CliTranscript;
  sandboxPath: string;
}>> {
  const sandbox = await materializeProbedSandbox(options);
  const scriptPath = script === "generator" ? sandbox.generatorPath : sandbox.compatPath;
  return await settleProbedSandbox(sandbox, async () => {
    await rm(sandbox.logPath, { force: true });
    const result = spawnProbedChild(sandbox, [scriptPath, ...argv]);
    const transcript = JSON.parse(await readFile(sandbox.logPath, "utf8")) as CliTranscript;
    if (!Array.isArray(transcript.actualRoots) || !Array.isArray(transcript.aliases) ||
      !Array.isArray(transcript.events) || !Array.isArray(transcript.faults)) {
      throw new ProbedHarnessError("PROBE_ENVELOPE_INVALID", "envelope");
    }
    return { result, transcript, sandboxPath: sandbox.canonicalSandbox };
  }, options);
}

async function runCrashRestartScenario(
  crashAfter: 1 | 2,
  onRecovery?: (receipt: RecoveryReceipt) => void,
): Promise<Readonly<{
  child: SpawnSyncReturns<string>;
  stale: readonly string[];
  envelope: ProbedScenarioEnvelope;
}>> {
  const sandbox = await materializeProbedSandbox({ crashAfter });
  return await settleProbedSandbox(sandbox, async () => {
    const child = spawnProbedChild(sandbox, [sandbox.generatorPath, "--print-json"]);
    const journal = await readRecoveryJournal(sandbox);
    if (!journal.known) throw new ProbedHarnessError("PROBE_RECOVERY_CLEANUP_FAILED", "cleanup");
    const stale = journal.records.filter((record) => record.kind === "root").map((record) => record.path);
    const envelope = spawnProbedScenario(
      sandbox,
      makeProbedScenario("restart-after-crash", { crashAfter }),
    );
    return { child, stale, envelope };
  }, onRecovery === undefined ? {} : { onRecovery });
}

const INTERNAL_SURFACE_EXPORTS: readonly SourceReplacement[] = [
  {
    needle: "function emitDeclarationGraph(plan, sourceBindings, generatedSources, packageManifestBytes, fence) {",
    replacement: "export function emitDeclarationGraph(plan, sourceBindings, generatedSources, packageManifestBytes, fence) {",
  },
  {
    needle: "function buildReportFromDeclarationGraph(plan, graph, fence) {",
    replacement: "export function buildReportFromDeclarationGraph(plan, graph, fence) {",
  },
];

const COMPLEX_SOURCE = `interface Hidden {
  tag: string;
}
export interface PublicBox<T extends Hidden = Hidden> {
  readonly value?: T;
}
export function overloaded(value: string): PublicBox;
export function overloaded(value: number): PublicBox;
export function overloaded(value: string | number): PublicBox {
  return {} as PublicBox;
}
export class VisibleClass {
  readonly value: Hidden | undefined;
  constructor(value?: Hidden) {
    this.value = value;
  }
}
export enum Mode { Alpha, Beta }
export namespace Tools {
  export type Alias = Hidden;
}
const defaultValue: PublicBox = {};
export default defaultValue;
export type { PublicBox as BoxAlias };
`;

const EXPECTED_COMPLEX_DECLARATION = `interface Hidden {
    tag: string;
}
export interface PublicBox<T extends Hidden = Hidden> {
    readonly value?: T;
}
export declare function overloaded(value: string): PublicBox;
export declare function overloaded(value: number): PublicBox;
export declare class VisibleClass {
    readonly value: Hidden | undefined;
    constructor(value?: Hidden);
}
export declare enum Mode {
    Alpha = 0,
    Beta = 1
}
export declare namespace Tools {
    type Alias = Hidden;
}
declare const defaultValue: PublicBox;
export default defaultValue;
export type { PublicBox as BoxAlias };
`;

function hiddenNode(tagType: "string" | "number"): Record<string, Json> {
  return {
    declarationPath: "dist/package-info.d.ts",
    symbol: "Hidden",
    kind: "type",
    declarations: [`interface Hidden {\n    tag: ${tagType};\n}\n`],
  };
}

function publicBoxNode(includeAlias: boolean): Record<string, Json> {
  return {
    declarationPath: "dist/package-info.d.ts",
    symbol: "PublicBox",
    kind: "type",
    declarations: [
      "export interface PublicBox<T extends Hidden = Hidden> {\n    readonly value?: T;\n}\n",
      ...(includeAlias ? ["PublicBox as BoxAlias\n"] : []),
    ],
  };
}

const TYPE_PARAMETER_NODE = {
  declarationPath: "dist/package-info.d.ts",
  symbol: "T",
  kind: "type",
  declarations: ["T extends Hidden = Hidden\n"],
} as const;
const TAG_NODE = {
  declarationPath: "dist/package-info.d.ts",
  symbol: "tag",
  kind: "value",
  declarations: ["tag: string;\n"],
} as const;
const VALUE_NODE = {
  declarationPath: "dist/package-info.d.ts",
  symbol: "value",
  kind: "value",
  declarations: ["readonly value?: T;\n"],
} as const;

function expectedPublicBoxSignature(tagType: "string" | "number", exportedName = "PublicBox", alias = false): string {
  return canonicalJson({
    schemaVersion: 1,
    exportedName,
    kind: "type",
    nodes: [
      hiddenNode(tagType),
      publicBoxNode(alias),
      TYPE_PARAMETER_NODE,
      { ...TAG_NODE, declarations: [`tag: ${tagType};\n`] },
      VALUE_NODE,
    ],
  });
}

const EXPECTED_TOOLS_SIGNATURE = canonicalJson({
  schemaVersion: 1,
  exportedName: "Tools",
  kind: "namespace",
  nodes: [
    { declarationPath: "dist/package-info.d.ts", symbol: "Alias", kind: "type", declarations: ["type Alias = Hidden;\n"] },
    hiddenNode("string"),
    { declarationPath: "dist/package-info.d.ts", symbol: "Tools", kind: "namespace", declarations: ["export declare namespace Tools {\n    type Alias = Hidden;\n}\n"] },
    TAG_NODE,
  ],
});

const EXPECTED_DEFAULT_SIGNATURE = canonicalJson({
  schemaVersion: 1,
  exportedName: "default",
  kind: "value",
  nodes: [
    { declarationPath: "dist/index.d.ts", symbol: "defaultValue", kind: "value", declarations: ["default\n"] },
    hiddenNode("string"),
    publicBoxNode(false),
    TYPE_PARAMETER_NODE,
    { declarationPath: "dist/package-info.d.ts", symbol: "defaultValue", kind: "value", declarations: ["defaultValue: PublicBox\n"] },
    TAG_NODE,
    VALUE_NODE,
  ],
});

const EXPECTED_OVERLOAD_SIGNATURE = canonicalJson({
  schemaVersion: 1,
  exportedName: "overloaded",
  kind: "value",
  nodes: [
    hiddenNode("string"),
    publicBoxNode(false),
    TYPE_PARAMETER_NODE,
    {
      declarationPath: "dist/package-info.d.ts",
      symbol: "overloaded",
      kind: "value",
      declarations: [
        "export declare function overloaded(value: string): PublicBox;\n",
        "export declare function overloaded(value: number): PublicBox;\n",
      ],
    },
    TAG_NODE,
    {
      declarationPath: "dist/package-info.d.ts",
      symbol: "value",
      kind: "value",
      declarations: ["readonly value?: T;\n", "value: string\n", "value: number\n"],
    },
  ],
});

function assertComplexSignatureOracle(report: Report): void {
  expect(complexMember(report, "BoxAlias").signature).toBe(expectedPublicBoxSignature("string", "BoxAlias", true));
  expect(complexMember(report, "PublicBox").signature).toBe(expectedPublicBoxSignature("string"));
  expect(complexMember(report, "Tools").signature).toBe(EXPECTED_TOOLS_SIGNATURE);
  expect(complexMember(report, "default").signature).toBe(EXPECTED_DEFAULT_SIGNATURE);
  expect(complexMember(report, "overloaded").signature).toBe(EXPECTED_OVERLOAD_SIGNATURE);
}

function complexMember(report: Report, symbol: string): any {
  const member = report.members.find((candidate: any) => candidate.specifier === "@prologue/sdk" && candidate.symbol === symbol);
  if (member === undefined) throw new Error(`missing complex member ${symbol}`);
  return member;
}

function signatureMutation(report: Report, mutate: (signature: any) => void): Report {
  const candidate = clone(report);
  const signature = JSON.parse(candidate.members[0].signature);
  mutate(signature);
  candidate.members[0].signature = canonicalJson(signature);
  return rehashReport(candidate);
}

function declarationRows(report: Report, count: number, byteLength: number): Report {
  const candidate = clone(report);
  while (candidate.declarations.length < count) {
    const index = candidate.declarations.length;
    candidate.declarations.push({
      path: `dist/zz-bound-${String(index).padStart(5, "0")}.d.ts`,
      byteLength,
      digest: `sha256:${String(index % 10).repeat(64)}`,
    });
  }
  candidate.declarations = candidate.declarations.slice(0, count);
  for (const row of candidate.declarations) row.byteLength = byteLength;
  return rehashReport(candidate);
}

function boundedMember(index: number): any {
  const symbol = `M${String(index).padStart(5, "0")}`;
  return {
    specifier: "@prologue/sdk",
    declarationPath: "dist/index.d.ts",
    symbol,
    kind: "type",
    signature: canonicalJson({
      schemaVersion: 1,
      exportedName: symbol,
      kind: "type",
      nodes: [{
        declarationPath: "dist/index.d.ts",
        symbol: "x",
        kind: "type",
        declarations: ["x\n"],
      }],
    }),
  };
}

function extraImplementedMembers(report: Report): any[] {
  return report.members.filter((member: any) => member.specifier !== "@prologue/sdk");
}

function memberRows(report: Report, count: number, rehash = true): Report {
  const candidate = clone(report);
  const extraMembers = extraImplementedMembers(report);
  const rootCount = count - extraMembers.length;
  candidate.members = [
    ...Array.from({ length: rootCount }, (_, index) => boundedMember(index)),
    ...extraMembers,
  ];
  entrypoint(candidate, "@prologue/sdk").memberCount = rootCount;
  return rehash ? rehashReport(candidate) : candidate;
}

function paddedSignature(targetBytes: number): string {
  const make = (padding: number) => canonicalJson({
    schemaVersion: 1,
    exportedName: "Bound",
    kind: "type",
    nodes: [{
      declarationPath: "dist/index.d.ts",
      symbol: "Bound",
      kind: "type",
      declarations: [`${"x".repeat(padding)}\n`],
    }],
  });
  const emptyBytes = Buffer.byteLength(make(0));
  const value = make(targetBytes - emptyBytes);
  expect(Buffer.byteLength(value)).toBe(targetBytes);
  return value;
}

function signatureBoundReport(report: Report, targetBytes: number, rehash = true): Report {
  const candidate = clone(report);
  const extraMembers = extraImplementedMembers(report);
  candidate.members = [{
    specifier: "@prologue/sdk",
    declarationPath: "dist/index.d.ts",
    symbol: "Bound",
    kind: "type",
    signature: paddedSignature(targetBytes),
  }, ...extraMembers];
  entrypoint(candidate, "@prologue/sdk").memberCount = 1;
  return rehash ? rehashReport(candidate) : candidate;
}

function addedMembersReport(report: Report, count: number): Report {
  const candidate = clone(report);
  for (let index = 0; index < count; index += 1) {
    const member = boundedMember(index);
    member.symbol = `A${String(index).padStart(5, "0")}`;
    const signature = JSON.parse(member.signature);
    signature.exportedName = member.symbol;
    member.signature = canonicalJson(signature);
    candidate.members.push(member);
  }
  entrypoint(candidate, "@prologue/sdk").memberCount =
    candidate.members.filter((member: any) => member.specifier === "@prologue/sdk").length;
  return rehashReport(candidate);
}

async function isAbsent(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}

test("CASE-001 module export and import boundary", async () => {
  const expectedExports = [
    "ApiReportError",
    "buildCurrentApiSurface",
    "generateApiSurface",
    "parseApiBaselineMarkdown",
    "parseApiSurfaceReport",
    "renderApiSurfaceMarkdown",
  ];
  expect(Object.keys(api).sort(compareCodeUnits)).toEqual(expectedExports);
  expect(Object.keys(compat)).toEqual(["compareApi"]);
  expect(pathToFileURL(GENERATOR_PATH).href).toContain("generate-api-report.mjs");
  const projection = projectionOf(await runProbedScenario(makeProbedScenario("module-import", {})));
  expect(projection.exportKeys).toEqual(expectedExports);
  expect(projection.descriptors).toEqual(expectedExports.map((name) => ({
    name,
    configurable: false,
    enumerable: true,
  })));
  expect(transcriptOf(projection).events).toEqual([]);
  const report = await currentReport();
  expect(report.packageName).toBe("@prologue/sdk");
});

test("CASE-002 current planner to surface identity", async () => {
  const manifest = new Uint8Array(await readFile(ROOT + "/packages/sdk/test/fixtures/item-01/export-manifest.v2.json"));
  const packageManifest = new Uint8Array(await readFile(ROOT + "/packages/sdk/package.json"));
  const packageInfo = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/package-info.ts"));
  const functionP0 = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/function-p0.ts"));
  const modelP0 = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/model-p0.ts"));
  const sessionP0 = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/session-p0.ts"));
  const appDataP0 = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/app-data-p0.ts"));
  const agentP0 = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/agent-p0.ts"));
  const toolP0 = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/tool-p0.ts"));
  const permissionsP0 = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/permissions-p0.ts"));
  const testingP0 = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/testing-p0.ts"));
  const hostTauriValue = new Uint8Array(await readFile(ROOT + "/packages/sdk/src/host-tauri-value.ts"));
  const plan = createEntrypointPlan({
    exportManifestBytes: manifest,
    packageManifestBytes: packageManifest,
    sourceBindings: [
      { specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: packageInfo },
      { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: functionP0 },
      { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: modelP0 },
      { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: sessionP0 },
      { specifier: "@prologue/sdk/app-data", ownerItem: "ITEM-27", path: "packages/sdk/src/app-data-p0.ts", sourceBytes: appDataP0 },
      { specifier: "@prologue/sdk/agent", ownerItem: "ITEM-08", path: "packages/sdk/src/agent-p0.ts", sourceBytes: agentP0 },
      { specifier: "@prologue/sdk/tool", ownerItem: "ITEM-14", path: "packages/sdk/src/tool-p0.ts", sourceBytes: toolP0 },
      { specifier: "@prologue/sdk/permissions", ownerItem: "ITEM-12", path: "packages/sdk/src/permissions-p0.ts", sourceBytes: permissionsP0 },
      { specifier: "@prologue/sdk/testing", ownerItem: "ITEM-01", path: "packages/sdk/src/testing-p0.ts", sourceBytes: testingP0 },
      { specifier: "@prologue/sdk/host/tauri", ownerItem: "ITEM-01", path: "packages/sdk/src/host-tauri-value.ts", sourceBytes: hostTauriValue },
    ],
  });
  const report = await currentReport();
  expect(plan.entries).toHaveLength(21);
  expect(plan.planDigest).toBe(PLAN_DIGEST);
  expect(plan.generationIdentityDigest).toBe(IDENTITY_DIGEST);
  expect(plan.sourceBindingSetDigest).toBe(SOURCE_BINDING_DIGEST);
  expect(report.entrypoints).toHaveLength(21);
  expect(report.entrypoints.filter((entry: any) => entry.state === "implemented")).toHaveLength(10);
  expect(report.entrypoints.filter((entry: any) => entry.state === "unavailable")).toHaveLength(11);

  const acceptedEmitterBefore = createHash("sha256").update(await readFile(ROOT + "/scripts/generate-entrypoints.mjs")).digest("hex");
  const projection = projectionOf(await runProbedScenario(makeProbedScenario("current-root-pause", {})));
  expect(projection.roots).toHaveLength(2);
  expect(projection.rootParents).toEqual([projection.canonicalTmp, projection.canonicalTmp]);
  expect(projection.rootBasenames[0]).toMatch(/^prologue-api-.+/);
  expect(projection.rootBasenames[1]).toMatch(/^prologue-entrypoints-.+/);
  expect(projection.distinctRoots).toBe(true);
  expect(projection.apiEntries).toEqual([]);
  expect(projection.entrypointEntries).toEqual(["packages"]);
  expect(projection.digest).toBe(REPORT_DIGEST);
  expect(projection.absent).toEqual([true, true]);
  const acceptedEmitterAfter = createHash("sha256").update(await readFile(ROOT + "/scripts/generate-entrypoints.mjs")).digest("hex");
  expect(acceptedEmitterAfter).toBe(acceptedEmitterBefore);
}, 30_000);

test("CASE-003 two-phase TypeScript declaration graph", async () => {
  const report = await currentReport();
  expect(ts.version).toBe("5.9.3");
  expect(report.declarations).toHaveLength(31);
  expect(report.declarations.map((row: any) => row.path)).toContain("dist/package-info.d.ts");
  expect(report.declarations.map((row: any) => row.path)).toContain("dist/function-p0.d.ts");
  expect(report.declarations.map((row: any) => row.path)).toContain("dist/model-p0.d.ts");
  expect(report.declarations.map((row: any) => row.path)).toContain("dist/session-p0.d.ts");
  expect(report.declarationGraphDigest).toBe(GRAPH_DIGEST);
  expect(report.members.filter((member: any) => member.specifier === "@prologue/sdk")
    .every((member: any) => member.signature.includes("dist/package-info.d.ts"))).toBe(true);
  expect(report.members.filter((member: any) => member.specifier === "@prologue/sdk/function")
    .every((member: any) => member.signature.includes("dist/function-p0.d.ts"))).toBe(true);
  expect(report.members.filter((member: any) => member.specifier === "@prologue/sdk/model")
    .every((member: any) => member.signature.includes("dist/model-p0.d.ts"))).toBe(true);
  expect(report.members.filter((member: any) => member.specifier === "@prologue/sdk/session")
    .every((member: any) => member.signature.includes("dist/session-p0.d.ts"))).toBe(true);

  const original = projectionOf(await runProbedScenario(
    makeProbedScenario("synthetic-declaration", { variant: "original" }),
    { generatorVariant: "internal-surface" },
  ));
  expect(original.outcome).toBe("report");
  expect(Buffer.from(original.declaration)).toEqual(Buffer.from(EXPECTED_COMPLEX_DECLARATION));
  const implementationOnly = projectionOf(await runProbedScenario(
    makeProbedScenario("synthetic-declaration", { variant: "implementation-only" }),
    { generatorVariant: "internal-surface" },
  ));
  expect(implementationOnly.outcome).toBe("report");
  expect(implementationOnly.declaration).toBe(original.declaration);
  expect(canonicalJson(implementationOnly.report)).toBe(canonicalJson(original.report));

  const ambient = "export const ambient: Document = document;\n";
  const transpiled = (ts as any).transpileDeclaration(ambient, {
    compilerOptions: { declaration: true, target: ts.ScriptTarget.ES2024 },
    reportDiagnostics: true,
  });
  expect(transpiled.outputText).toBe("export declare const ambient: Document;\n");
  for (const variant of ["ambient", "ambient-lib-ref", "ambient-path-ref"] as const) {
    const rejected = projectionOf(await runProbedScenario(
      makeProbedScenario("synthetic-declaration", { variant }),
      { generatorVariant: "internal-surface" },
    ));
    expect(rejected).toMatchObject({
      outcome: "error",
      code: "API_DECLARATION_EMIT_FAILED",
      causeRef: "typescript-compiler",
    });
  }
});

test("CASE-004 member signature coverage", async () => {
  const projection = projectionOf(await runProbedScenario(
    makeProbedScenario("member-signature", {}),
    { generatorVariant: "internal-surface" },
  ));
  const report = { members: projection.members } as Report;
  expect(report.members.map((member: any) => [member.symbol, member.kind])).toEqual([
    ["BoxAlias", "type"],
    ["Mode", "value_type"],
    ["PublicBox", "type"],
    ["Tools", "namespace"],
    ["VisibleClass", "value_type"],
    ["default", "value"],
    ["overloaded", "value"],
  ]);
  assertComplexSignatureOracle(report);
});

test("CASE-005 transitive named declaration coverage", async () => {
  const freshChildren: Array<{ sandbox: string; token: string }> = [];
  const stringProjection = projectionOf(await runProbedScenario(
    makeProbedScenario("transitive-signature", { variant: "string" }),
    {
      generatorVariant: "internal-surface",
      onSandbox: (sandbox) => { freshChildren.push({ sandbox: sandbox.canonicalSandbox, token: sandbox.recoveryToken }); },
    },
  ));
  const numberProjection = projectionOf(await runProbedScenario(
    makeProbedScenario("transitive-signature", { variant: "number" }),
    {
      generatorVariant: "internal-surface",
      onSandbox: (sandbox) => { freshChildren.push({ sandbox: sandbox.canonicalSandbox, token: sandbox.recoveryToken }); },
    },
  ));
  expect(freshChildren).toHaveLength(2);
  expect(freshChildren[0]?.sandbox).not.toBe(freshChildren[1]?.sandbox);
  expect(freshChildren[0]?.token).not.toBe(freshChildren[1]?.token);
  expect(stringProjection.variant).toBe("string");
  expect(numberProjection.variant).toBe("number");
  const stringReport = { members: stringProjection.members } as Report;
  const numberReport = { members: numberProjection.members } as Report;
  const stringSignature = complexMember(stringReport, "PublicBox").signature as string;
  const numberSignature = complexMember(numberReport, "PublicBox").signature as string;
  expect(stringSignature).toBe(expectedPublicBoxSignature("string"));
  expect(numberSignature).toBe(expectedPublicBoxSignature("number"));
  expect(numberSignature).not.toBe(stringSignature);

  const mutantProjection = projectionOf(await runProbedScenario(
    makeProbedScenario("transitive-signature", { variant: "string" }),
    { generatorVariant: "transitive-walk-mutant" },
  ));
  expect(mutantProjection.variant).toBe("string");
  expect(() => assertComplexSignatureOracle({ members: mutantProjection.members } as Report)).toThrow();
});
test("CASE-006 declaration and report preimages", async () => {
  const report = await currentReport();
  const independent = rehashReport(clone(report));
  expect(independent.declarationGraphDigest).toBe(GRAPH_DIGEST);
  expect(independent.digest).toBe(REPORT_DIGEST);
  const insertion = clone(report);
  insertion.declarations.unshift({ path: "dist/a.d.ts", byteLength: 1, digest: `sha256:${"a".repeat(64)}` });
  rehashReport(insertion);
  expect(insertion.digest).not.toBe(REPORT_DIGEST);
});

test("CASE-007 implemented and unavailable invariants", async () => {
  const report = await baselineReport();
  const emptyImplemented = clone(report);
  entrypoint(emptyImplemented, "@prologue/sdk").memberCount = 0;
  rehashReport(emptyImplemented);
  expectStableError(() => api.renderApiSurfaceMarkdown(emptyImplemented), "API_REPORT_INVALID");
  const unavailableMember = clone(report);
  entrypoint(unavailableMember, "@prologue/sdk/artifact").memberCount = 1;
  unavailableMember.members.push({ ...report.members[0], specifier: "@prologue/sdk/artifact", symbol: "ArtifactLeak" });
  rehashReport(unavailableMember);
  expectStableError(() => api.renderApiSurfaceMarkdown(unavailableMember), "API_REPORT_INVALID");
});

test("CASE-008 report and Markdown parser round trip", async () => {
  const bytes = new Uint8Array(await readFile(BASELINE_PATH));
  const report = api.parseApiBaselineMarkdown(bytes) as Report;
  expect(Object.isFrozen(report)).toBe(true);
  expect(Object.isFrozen(report.entrypoints)).toBe(true);
  expect(Buffer.from(api.renderApiSurfaceMarkdown(report)).equals(Buffer.from(bytes))).toBe(true);
  const unknown = clone(report);
  unknown.extra = true;
  expectStableError(() => api.renderApiSurfaceMarkdown(unknown), "API_REPORT_INVALID");
  const crlf = new Uint8Array(Buffer.from(Buffer.from(bytes).toString("utf8").replace("\n", "\r\n"), "utf8"));
  expectStableError(() => api.parseApiBaselineMarkdown(crlf), "API_BASELINE_INVALID");
  expectStableError(() => api.parseApiBaselineMarkdown(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes])), "API_BASELINE_INVALID");
  const ghostPath = signatureMutation(report, (signature) => {
    signature.nodes[0].declarationPath = "dist/ghost.d.ts";
  });
  expectStableError(() => api.renderApiSurfaceMarkdown(ghostPath), "API_REPORT_INVALID");
  for (const nonCanonical of ["\r\n", " \n"]) {
    const declarationText = signatureMutation(report, (signature) => {
      signature.nodes[0].declarations[0] = signature.nodes[0].declarations[0].replace("\n", nonCanonical);
    });
    expectStableError(() => api.renderApiSurfaceMarkdown(declarationText), "API_REPORT_INVALID");
  }
});

test("CASE-009 additive mutation fixture", async () => {
  const fixture = await loadFixture(ADDITIVE_PATH, "FX-ITEM-01-003", 6);
  const baseline = await baselineReport();
  const consumed = new Set<string>();
  for (const item of fixture.cases) {
    expect(item.caseId).toMatch(/^ADD-0[1-6]$/);
    const candidate = mutateBaseline(baseline, item.operations);
    const report = compat.compareApi({ baseline, candidate, releaseType: item.releaseType }) as Report;
    expect(item.expected.errorCode).toBeUndefined();
    expect(report.verdict).toBe(item.expected.verdict);
    expect(report.changes).toEqual(item.expected.changes);
    consumed.add(item.caseId);
  }
  expect(consumed.size).toBe(6);
});

test("CASE-010 breaking mutation fixture", async () => {
  const fixture = await loadFixture(BREAKING_PATH, "FX-ITEM-01-004", 10);
  const baseline = await baselineReport();
  const consumed = new Set<string>();
  for (const item of fixture.cases) {
    expect(item.caseId).toMatch(/^BREAK-(0[1-9]|10)$/);
    const candidate = mutateBaseline(baseline, item.operations);
    if (item.expected.errorCode !== undefined) {
      expectStableError(() => compat.compareApi({ baseline, candidate, releaseType: item.releaseType }), item.expected.errorCode);
    } else {
      const report = compat.compareApi({ baseline, candidate, releaseType: item.releaseType }) as Report;
      expect(report.verdict).toBe(item.expected.verdict);
      expect(report.changes).toEqual(item.expected.changes);
    }
    consumed.add(item.caseId);
  }
  expect(consumed.size).toBe(10);
});

test("CASE-011 change sort and major classification", async () => {
  const baseline = await baselineReport();
  const candidate = clone(baseline);
  applyOperation(candidate, { op: "remove-member", specifier: "@prologue/sdk", symbol: "PACKAGE_NAME" });
  applyOperation(candidate, { op: "add-member", specifier: "@prologue/sdk", value: {
    specifier: "@prologue/sdk", declarationPath: "dist/index.d.ts", symbol: "MixedAdd", kind: "value",
    signature: "{\"exportedName\":\"MixedAdd\",\"kind\":\"value\",\"nodes\":[{\"declarationPath\":\"dist/index.d.ts\",\"declarations\":[\"export declare const MixedAdd: number;\\n\"],\"kind\":\"value\",\"symbol\":\"MixedAdd\"}],\"schemaVersion\":1}",
  } });
  const result = compat.compareApi({ baseline, candidate: rehashReport(candidate), releaseType: "major" }) as Report;
  expect(result.verdict).toBe("breaking");
  expect(result.changes).toEqual([
    { code: "added", compatibility: "additive", specifier: "@prologue/sdk", declarationPath: "dist/index.d.ts", symbol: "MixedAdd" },
    { code: "removed", compatibility: "breaking", specifier: "@prologue/sdk", declarationPath: "dist/index.d.ts", symbol: "PACKAGE_NAME" },
  ]);
});

test("CASE-012 closed descriptor and redaction boundary", async () => {
  const secret = "fixture-secret-must-not-leak";
  const proxy = new Proxy({}, { get() { throw new Error(secret); }, ownKeys() { throw new Error(secret); } });
  expectStableError(() => compat.compareApi(proxy as any), "API_COMPAT_INPUT_INVALID");
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  await expect(api.buildCurrentApiSurface(revoked.proxy as any)).rejects.toMatchObject({ code: "API_INPUT_INVALID" });
  try {
    compat.compareApi(proxy as any);
  } catch (error) {
    expect(JSON.stringify(error)).not.toContain(secret);
  }

  const validDescriptor = canonicalJson(makeProbedScenario("module-import", {})) + "\n";
  const rawInvalid: ReadonlyArray<Readonly<{
    input: string | Uint8Array;
    code: FailedProbedScenarioEnvelope["code"];
  }>> = [
    { input: "", code: "PROBE_DESCRIPTOR_INVALID" },
    { input: "{", code: "PROBE_DESCRIPTOR_INVALID" },
    { input: canonicalJson({ schemaVersion: 2, scenarioId: "module-import" }) + "\n", code: "PROBE_DESCRIPTOR_INVALID" },
    {
      input: canonicalJson({ schemaVersion: 2, scenarioId: "module-import", parameters: {}, extra: secret }) + "\n",
      code: "PROBE_DESCRIPTOR_INVALID",
    },
    {
      input: canonicalJson({ schemaVersion: "2", scenarioId: "module-import", parameters: {} }) + "\n",
      code: "PROBE_DESCRIPTOR_INVALID",
    },
    {
      input: canonicalJson({ schemaVersion: 2, scenarioId: "transitive-signature", parameters: { variant: secret } }) + "\n",
      code: "PROBE_DESCRIPTOR_INVALID",
    },
    {
      input: canonicalJson({ schemaVersion: 2, scenarioId: "module-import", parameters: { unexpected: secret } }) + "\n",
      code: "PROBE_DESCRIPTOR_INVALID",
    },
    {
      input: "{\"schemaVersion\":2,\"scenarioId\":\"module-import\",\"parameters\":{}}\n",
      code: "PROBE_DESCRIPTOR_INVALID",
    },
    { input: "\ufeff" + validDescriptor, code: "PROBE_DESCRIPTOR_INVALID" },
    { input: validDescriptor.replace("\n", "\r\n"), code: "PROBE_DESCRIPTOR_INVALID" },
    { input: validDescriptor + "\0", code: "PROBE_DESCRIPTOR_INVALID" },
    { input: new Uint8Array([0xff, 0x0a]), code: "PROBE_DESCRIPTOR_INVALID" },
    { input: new Uint8Array(PROBED_MAX_BYTES + 1).fill(0x61), code: "PROBE_DESCRIPTOR_TOO_LARGE" },
  ];
  for (const row of rawInvalid) {
    let receipt: RecoveryReceipt | undefined;
    const result = await runRawProbedDescriptor(row.input, {
      onRecovery: (value) => { receipt = value; },
    });
    expect(result.status).toBe(2);
    expect(childText(result.stderr)).toBe("");
    const envelope = parseFailedProbedEnvelope(childText(result.stdout));
    expect(envelope).toEqual({
      schemaVersion: 2,
      status: "failed",
      code: row.code,
      causeRef: "stdin",
      retryable: false,
    });
    const issue = classifyProbedChild(result);
    expect(issue).toBeDefined();
    expectClosedProbedHarnessError(issue, "PROBE_RUNNER_EXIT", "process", [secret, ROOT, tmpdir()]);
    expect(childText(result.stdout) + childText(result.stderr)).not.toContain(secret);
    expect(receipt).toEqual({ ownedPaths: [], cleanupKnown: true, journalKnown: true });
  }
  const rawValid = await runRawProbedDescriptor(validDescriptor);
  expect(rawValid.status).toBe(0);
  expect(childText(rawValid.stderr)).toBe("");
  const rawEnvelope = parseProbedEnvelope(childText(rawValid.stdout), "module-import");
  expect(transcriptOf(projectionOf(rawEnvelope)).events).toEqual([]);
});

test("CASE-013 bounds boundary", async () => {
  const baseline = await baselineReport();
  const oneMiB = 1_048_576;
  const sixtyFourMiB = 67_108_864;

  const fileExact = clone(baseline);
  fileExact.declarations[0].byteLength = oneMiB;
  expect(() => api.renderApiSurfaceMarkdown(rehashReport(fileExact))).not.toThrow();
  const filePlusOne = clone(baseline);
  filePlusOne.declarations[0].byteLength = oneMiB + 1;
  expectStableError(() => api.renderApiSurfaceMarkdown(filePlusOne), "API_REPORT_BOUNDS_EXCEEDED");
  const fileShape = clone(baseline);
  fileShape.declarations[0].byteLength = String(oneMiB + 1);
  expectStableError(() => api.renderApiSurfaceMarkdown(fileShape), "API_REPORT_INVALID");

  expect(() => api.renderApiSurfaceMarkdown(declarationRows(baseline, 10_000, 0))).not.toThrow();
  const declarationRowPlusOne = declarationRows(baseline, 10_000, 0);
  declarationRowPlusOne.declarations.push({
    path: "dist/zz-bound-plus-one.d.ts",
    byteLength: 0,
    digest: `sha256:${"f".repeat(64)}`,
  });
  expectStableError(() => api.renderApiSurfaceMarkdown(declarationRowPlusOne), "API_REPORT_BOUNDS_EXCEEDED");

  expect(() => api.renderApiSurfaceMarkdown(declarationRows(baseline, 64, oneMiB))).not.toThrow();
  const declarationTotalPlusOne = declarationRows(baseline, 65, oneMiB);
  declarationTotalPlusOne.declarations[64].byteLength = 1;
  expectStableError(() => api.renderApiSurfaceMarkdown(declarationTotalPlusOne), "API_REPORT_BOUNDS_EXCEEDED");
  expectStableError(
    () => api.renderApiSurfaceMarkdown(declarationRows(baseline, 66, oneMiB)),
    "API_REPORT_BOUNDS_EXCEEDED",
  );

  const signatureExact = signatureBoundReport(baseline, 262_144);
  expect(() => api.renderApiSurfaceMarkdown(signatureExact)).not.toThrow();
  expectStableError(
    () => api.renderApiSurfaceMarkdown(signatureBoundReport(baseline, 262_145, false)),
    "API_REPORT_BOUNDS_EXCEEDED",
  );
  const signatureShape = clone(baseline);
  signatureShape.members[0].signature = "not-json";
  expectStableError(() => api.renderApiSurfaceMarkdown(signatureShape), "API_REPORT_INVALID");

  const exactMembers = memberRows(baseline, 50_000);
  expect(() => api.renderApiSurfaceMarkdown(exactMembers)).not.toThrow();
  expectStableError(
    () => api.renderApiSurfaceMarkdown(memberRows(baseline, 50_001, false)),
    "API_REPORT_BOUNDS_EXCEEDED",
  );

  expectStableError(() => api.parseApiSurfaceReport(new Uint8Array(16_777_216)), "API_REPORT_INVALID");
  expectStableError(
    () => api.parseApiSurfaceReport(new Uint8Array(16_777_217)),
    "API_REPORT_BOUNDS_EXCEEDED",
  );

  const exactChanges = compat.compareApi({
    baseline,
    candidate: addedMembersReport(baseline, 10_000),
    releaseType: "minor",
  }) as Report;
  expect(exactChanges.changes).toHaveLength(10_000);
  expectStableError(() => compat.compareApi({
    baseline,
    candidate: addedMembersReport(baseline, 10_001),
    releaseType: "minor",
  }), "API_REPORT_BOUNDS_EXCEEDED");

  const projection = projectionOf(await runProbedScenario(
    makeProbedScenario("bounds", {}),
    { generatorVariant: "internal-surface" },
  ));
  expect(projection).toMatchObject({
    exactFile: "API_DECLARATION_EMIT_FAILED",
    filePlusOne: "API_REPORT_BOUNDS_EXCEEDED",
    exactRows: "API_DECLARATION_EMIT_FAILED",
    rowsPlusOne: "API_REPORT_BOUNDS_EXCEEDED",
    exactTotal: "API_DECLARATION_EMIT_FAILED",
    totalPlusOne: "API_REPORT_BOUNDS_EXCEEDED",
  });
  expect(sixtyFourMiB).toBe(64 * oneMiB);
}, 60_000);

test("CASE-014 concurrency and input permutation", async () => {
  const [first, second] = await Promise.all([currentReport(), currentReport()]);
  expect(first.digest).toBe(REPORT_DIGEST);
  expect(second.digest).toBe(REPORT_DIGEST);
  expect(canonicalJson(first)).toBe(canonicalJson(second));
  expect(Object.isFrozen(first)).toBe(true);
  const projection = projectionOf(await runProbedScenario(makeProbedScenario("concurrent-current", {})));
  expect(projection.leftDigest).toBe(REPORT_DIGEST);
  expect(projection.rightDigest).toBe(REPORT_DIGEST);
  expect(projection.sameCanonical).toBe(true);
  expect(projection.distinctObjects).toBe(true);
  expect(projection.frozen).toEqual([true, true]);
  const transcript = transcriptOf(projection);
  expect(transcript.actualRoots).toHaveLength(4);
  expect(new Set(transcript.actualRoots).size).toBe(4);
  expect(transcript.actualRoots.filter((path) => basename(path).startsWith("prologue-api-"))).toHaveLength(2);
  expect(transcript.actualRoots.filter((path) => basename(path).startsWith("prologue-entrypoints-"))).toHaveLength(2);
  expect(projection.absent).toEqual([true, true, true, true]);
});

test("CASE-015 fixed baseline no-write boundary", async () => {
  const before = new Uint8Array(await readFile(BASELINE_PATH));
  const verify = runNode([GENERATOR_PATH, "--verify-baseline"]);
  expect(verify.status).toBe(0);
  expect(verify.stdout).toBe(`{"baselineDigest":"${REPORT_DIGEST}","candidateDigest":"${REPORT_DIGEST}","schemaVersion":1,"status":"matched"}\n`);
  const after = new Uint8Array(await readFile(BASELINE_PATH));
  expect(Buffer.from(before).equals(Buffer.from(after))).toBe(true);
});

test("CASE-016 abort and cleanup precedence", async () => {
  const stages = [
    "pre-root",
    "between-roots",
    "pre-read",
    "pre-emitter",
    "mid-emission",
    "post-emit",
    "pre-phase-a",
    "phase-a-start",
    "phase-a-end",
    "phase-b",
    "pre-report",
  ] as const;
  const expectedRootCount = (stage: typeof stages[number]): number =>
    stage === "pre-root" ? 0 : stage === "between-roots" ? 1 : 2;
  for (const code of ["API_REPORT_CANCELLED", "API_REPORT_TIMEOUT"] as const) {
    for (const stage of stages) {
      const projection = projectionOf(await runProbedScenario(
        makeProbedScenario("abort-stage", { stage, code }),
      ));
      expect(projection.code).toBe(code);
      expect(transcriptOf(projection).actualRoots).toHaveLength(expectedRootCount(stage));
      expect(projection.absent).toEqual(Array.from({ length: expectedRootCount(stage) }, () => true));
    }
  }
  for (const mutant of ABORT_FENCE_MUTANTS) {
    const projection = projectionOf(await runProbedScenario(
      makeProbedScenario("abort-stage", { stage: mutant.stage, code: "API_REPORT_CANCELLED" }),
      { generatorVariant: mutant.variant },
    ));
    const preservesBaseOracle = projection.code === "API_REPORT_CANCELLED" &&
      transcriptOf(projection).actualRoots.length === expectedRootCount(mutant.stage) &&
      canonicalJson(projection.absent) === canonicalJson(Array.from({ length: expectedRootCount(mutant.stage) }, () => true));
    expect(preservesBaseOracle).toBe(false);
  }
  for (const prefix of ["prologue-entrypoints-", "prologue-api-"] as const) {
    const projection = projectionOf(await runProbedScenario(
      makeProbedScenario("cleanup-failure", { prefix }),
    ));
    expect(projection.code).toBe("API_REPORT_CLEANUP_FAILED");
    expect(transcriptOf(projection).actualRoots).toHaveLength(2);
  }
  for (const recoveryFault of ["rm-reject", "lstat-non-enoent"] as const) {
    let receipt: RecoveryReceipt | undefined;
    let failure: unknown;
    try {
      await runProbedScenario(makeProbedScenario("current-root-pause", {}), {
        recoveryFault,
        onRecovery: (value) => { receipt = value; },
      });
    } catch (error) {
      failure = error;
    }
    expectClosedProbedHarnessError(failure, "PROBE_RECOVERY_CLEANUP_FAILED", "cleanup");
    expect(receipt?.cleanupKnown).toBe(false);
    expect(receipt?.journalKnown).toBe(true);
    expect(receipt?.ownedPaths).toHaveLength(2);
    expect(await Promise.all((receipt?.ownedPaths ?? []).map((path) => isAbsent(path)))).toEqual([true, true]);
  }
}, 60_000);
test("CASE-017 filesystem and restart boundary", async () => {
  await expect(api.buildCurrentApiSurface({ repositoryRoot: ROOT, scratchRoot: "/tmp/nope" } as any)).rejects.toMatchObject({
    code: "API_INPUT_INVALID",
  });
  const acceptedEmitterBefore = createHash("sha256").update(await readFile(ROOT + "/scripts/generate-entrypoints.mjs")).digest("hex");
  for (const [prefix, causeRef, expectedRoots] of [
    ["prologue-api-", "api-scratch", 0],
    ["prologue-entrypoints-", "entrypoint-scratch", 1],
  ] as const) {
    const projection = projectionOf(await runProbedScenario(
      makeProbedScenario("fs-failure", { operation: "mkdtemp", prefix }),
    ));
    expect(projection).toMatchObject({ code: "API_INPUT_INVALID", causeRef });
    const transcript = transcriptOf(projection);
    expect(transcript.actualRoots).toHaveLength(expectedRoots);
    expect(projection.absent).toEqual(Array.from({ length: expectedRoots }, () => true));
    expect(transcript.faults.filter((fault) => fault.operation === "mkdtemp" && fault.path.includes(prefix))).toHaveLength(1);
  }
  for (const operation of ["lstat", "realpath"] as const) {
    for (const [prefix, causeRef, expectedRoots] of [
      ["prologue-api-", "api-scratch", 1],
      ["prologue-entrypoints-", "entrypoint-scratch", 2],
    ] as const) {
      const projection = projectionOf(await runProbedScenario(
        makeProbedScenario("fs-failure", { operation, prefix }),
      ));
      expect(projection).toMatchObject({ code: "API_INPUT_INVALID", causeRef });
      const transcript = transcriptOf(projection);
      expect(transcript.actualRoots).toHaveLength(expectedRoots);
      expect(projection.absent).toEqual(Array.from({ length: expectedRoots }, () => true));
      expect(transcript.faults.filter((fault) => fault.operation === operation && fault.path.includes(prefix))).toHaveLength(1);
    }
  }
  for (const variant of ["same", "same-identity", "nested", "wrong-prefix", "symlink", "special", "repo-local"] as const) {
    const projection = projectionOf(await runProbedScenario(
      makeProbedScenario("root-rejection", { variant }),
    ));
    expect(projection).toMatchObject({ code: "API_INPUT_INVALID", causeRef: "entrypoint-scratch" });
    const transcript = transcriptOf(projection);
    expect(transcript.actualRoots).toHaveLength(2);
    if (variant === "same-identity") expect(projection.distinctRoots).toBe(true);
    expect(projection.absent).toEqual(Array.from(
      { length: transcript.actualRoots.length + transcript.aliases.length },
      () => true,
    ));
  }
  const swap = projectionOf(await runProbedScenario(makeProbedScenario("root-swap", {})));
  expect(swap.code).toBe("API_REPORT_CLEANUP_FAILED");
  expect(transcriptOf(swap).actualRoots).toHaveLength(2);
  expect(swap.absent).toEqual([true, true]);

  const expectedTransport = (variant: Exclude<RunnerVariant, "base">): Readonly<{
    code: ProbedHarnessErrorCode;
    causeRef: ProbedHarnessCauseRef;
  }> => {
    if (variant === "transport-timeout") return { code: "PROBE_RUNNER_TIMEOUT", causeRef: "process" };
    if (variant === "transport-signal") return { code: "PROBE_RUNNER_SIGNAL", causeRef: "process" };
    if (variant === "transport-nonzero") return { code: "PROBE_RUNNER_EXIT", causeRef: "process" };
    if (variant === "transport-stderr") return { code: "PROBE_RUNNER_STDERR", causeRef: "stderr" };
    if (variant === "transport-oversized") return { code: "PROBE_ENVELOPE_TOO_LARGE", causeRef: "stdout" };
    return { code: "PROBE_ENVELOPE_INVALID", causeRef: "envelope" };
  };
  for (const mutant of TRANSPORT_MUTANTS) {
    assertLiteralDependencySource("api-report-test-runner.mjs", instrumentedRunnerSource(mutant.variant), true);
    let receipt: RecoveryReceipt | undefined;
    let failure: unknown;
    try {
      await runProbedScenario(makeProbedScenario("current-root-pause", {}), {
        runnerVariant: mutant.variant,
        timeout: mutant.variant === "transport-timeout" ? 5_000 : 180_000,
        onRecovery: (value) => { receipt = value; },
      });
    } catch (error) {
      failure = error;
    }
    const expected = expectedTransport(mutant.variant);
    expectClosedProbedHarnessError(failure, expected.code, expected.causeRef, [
      "fixture-secret-must-not-leak",
      ROOT,
      tmpdir(),
    ]);
    expect(receipt).toMatchObject({ cleanupKnown: true, journalKnown: true });
    expect(receipt?.ownedPaths).toHaveLength(2);
    expect(await Promise.all((receipt?.ownedPaths ?? []).map((path) => isAbsent(path)))).toEqual([true, true]);
  }
  for (const journalText of ["not-json\n", "x".repeat(RECOVERY_JOURNAL_MAX_BYTES + 1)]) {
    let receipt: RecoveryReceipt | undefined;
    let failure: unknown;
    try {
      await runProbedScenario(makeProbedScenario("current-root-pause", {}), {
        runnerVariant: "transport-malformed",
        beforeRecovery: async (sandbox) => { await writeFile(sandbox.journalPath, journalText); },
        onRecovery: (value) => { receipt = value; },
      });
    } catch (error) {
      failure = error;
    }
    expectClosedProbedHarnessError(failure, "PROBE_RECOVERY_CLEANUP_FAILED", "cleanup");
    expect(receipt?.cleanupKnown).toBe(false);
    expect(receipt?.journalKnown).toBe(false);
    expect(receipt?.ownedPaths).toHaveLength(2);
    expect(await Promise.all((receipt?.ownedPaths ?? []).map((path) => isAbsent(path)))).toEqual([true, true]);
  }

  for (const crashAfter of [1, 2] as const) {
    let recovery: RecoveryReceipt | undefined;
    const restart = await runCrashRestartScenario(crashAfter, (receipt) => { recovery = receipt; });
    expect(restart.child.signal).toBe("SIGKILL");
    expect(childText(restart.child.stdout)).toBe("");
    expect(restart.stale).toHaveLength(crashAfter);
    const projection = projectionOf(restart.envelope);
    expect(projection.digest).toBe(REPORT_DIGEST);
    const transcript = transcriptOf(projection);
    expect(transcript.actualRoots).toHaveLength(2);
    expect(transcript.actualRoots.every((path) => !restart.stale.includes(path))).toBe(true);
    expect(transcript.events.some((event) => restart.stale.includes(event.path))).toBe(false);
    expect(projection.absent).toEqual([true, true]);
    expect(recovery?.cleanupKnown).toBe(true);
    expect(await Promise.all((recovery?.ownedPaths ?? []).map((path) => isAbsent(path)))).toEqual(
      Array.from({ length: recovery?.ownedPaths.length ?? 0 }, () => true),
    );
  }
  const acceptedEmitterAfter = createHash("sha256").update(await readFile(ROOT + "/scripts/generate-entrypoints.mjs")).digest("hex");
  expect(acceptedEmitterAfter).toBe(acceptedEmitterBefore);
}, 60_000);

test("CASE-018 CLI byte and no-write boundary", async () => {
  const before = createHash("sha256").update(await readFile(BASELINE_PATH)).digest("hex");
  const baseline = await baselineReport();
  const argvError = "{\"causeRef\":\"argv\",\"code\":\"API_INPUT_INVALID\",\"retryable\":false,\"schemaVersion\":1}\n";
  const expectInvalidArgvNoFs = (
    result: SpawnSyncReturns<string>,
    transcript: CliTranscript,
  ): void => {
    expect(result.status).toBe(2);
    expect(childText(result.stdout)).toBe("");
    expect(childText(result.stderr)).toBe(argvError);
    expect(transcript.events).toEqual([]);
    expect(transcript.actualRoots).toEqual([]);
    expect(transcript.aliases).toEqual([]);
    expect(transcript.faults).toEqual([]);
  };
  const invalid = runNode([GENERATOR_PATH, "--help"]);
  expect(invalid.status).toBe(2);
  expect(invalid.stdout).toBe("");
  expect(invalid.stderr).toBe(argvError);
  const invalidCompat = runNode([COMPAT_PATH, "--help"]);
  expect(invalidCompat.status).toBe(2);
  expect(invalidCompat.stdout).toBe("");
  expect(invalidCompat.stderr).toBe(argvError);
  const print = runNode([GENERATOR_PATH, "--print-json"]);
  expect(print.status).toBe(0);
  expect(print.stdout).toBe(canonicalJson(baseline) + "\n");
  const check = runNode([COMPAT_PATH, "--release-type", "patch", "--format", "text"]);
  expect(check.status).toBe(0);
  expect(check.stdout).toBe(
    "verdict=compatible changes=0 baseline=" + REPORT_DIGEST + " candidate=" + REPORT_DIGEST + "\n",
  );

  const invalidGeneratorArgv = [
    [],
    ["--help"],
    ["--print-json", "--print-json"],
    ["--print-json", "--verify-baseline"],
    ["--verify-baseline", "--print-json"],
    ["--output", "x"],
    ["--path", "x"],
    ["--stdin"],
    ["--scratchRoot", "x"],
    ["--tmpdir", "x"],
    ["print-json"],
  ];
  const invalidCompatArgv = [
    [],
    ["--help"],
    ["--release-type"],
    ["--release-type", "patch", "--format"],
    ["--release-type", "patch", "--format", "json", "extra"],
    ["--format", "json", "--release-type", "patch"],
    ["--release-type", "patch", "--release-type", "minor"],
    ["--release-type", "beta", "--format", "json"],
    ["--release-type", "patch", "--format", "yaml"],
    ["--output", "x", "--format", "json"],
    ["--path", "x", "--format", "json"],
    ["--stdin", "x", "--format", "json"],
    ["--scratchRoot", "x", "--format", "json"],
    ["--tmpdir", "x", "--format", "json"],
  ];
  for (const [script, matrix] of [
    ["generator", invalidGeneratorArgv],
    ["compat", invalidCompatArgv],
  ] as const) {
    for (const argv of matrix) {
      const current = await runProbedCli(script, argv);
      expectInvalidArgvNoFs(current.result, current.transcript);
    }
  }
  // probed --print-json stdout is 113358 bytes; closed probe maxBuffer stays 65536.
  const current = await runProbedCli("generator", ["--verify-baseline"]);
  expect(current.result.status).toBe(0);
  expect(childText(current.result.stderr)).toBe("");
  const verifyJson = JSON.parse(childText(current.result.stdout));
  expect(verifyJson.candidateDigest).toBe(REPORT_DIGEST);
  expect(current.transcript.actualRoots).toHaveLength(2);
  const [apiRoot, entrypointRoot] = current.transcript.actualRoots;
  expect(basename(apiRoot!)).toMatch(/^prologue-api-.+/);
  expect(basename(entrypointRoot!)).toMatch(/^prologue-entrypoints-.+/);
  expect(current.transcript.events.filter((event) => event.operation === "rm").map((event) => event.path)).toEqual([
    entrypointRoot,
    apiRoot,
  ]);
  const json = await runProbedCli("compat", ["--release-type", "patch", "--format", "json"]);
  expect(json.result.status).toBe(0);
  expect(childText(json.result.stderr)).toBe("");
  expect(childText(json.result.stdout)).toBe(canonicalJson({
    schemaVersion: 2,
    releaseType: "patch",
    verdict: "compatible",
    baselineDigest: REPORT_DIGEST,
    candidateDigest: REPORT_DIGEST,
    changes: [],
    digest: COMPAT_DIGEST,
  }) + "\n");
  expect(json.transcript.actualRoots).toHaveLength(2);
  const text = await runProbedCli("compat", ["--release-type", "patch", "--format", "text"]);
  expect(text.result.status).toBe(0);
  expect(childText(text.result.stderr)).toBe("");
  expect(childText(text.result.stdout)).toBe(
    "verdict=compatible changes=0 baseline=" + REPORT_DIGEST + " candidate=" + REPORT_DIGEST + "\n",
  );
  expect(text.transcript.actualRoots).toHaveLength(2);
  for (const transcript of [json.transcript, text.transcript]) {
    const [apiRoot, entrypointRoot] = transcript.actualRoots;
    expect(transcript.events.filter((event) => event.operation === "rm").map((event) => event.path)).toEqual([
      entrypointRoot,
      apiRoot,
    ]);
    for (const path of transcript.actualRoots) expect(await isAbsent(path)).toBe(true);
  }

  const mutant = await runProbedCli("compat", ["--help"], { compatVariant: "read-before-argv" });
  expect(mutant.result.status).toBe(2);
  expect(childText(mutant.result.stdout)).toBe("");
  expect(childText(mutant.result.stderr)).toBe(argvError);
  expect(mutant.transcript.events.map((event) => event.operation)).toEqual(["lstat", "readFile", "lstat"]);
  expect(mutant.transcript.events.map((event) => event.path)).toEqual([
    join(mutant.sandboxPath, "api-report/@prologue-sdk.api.md"),
    join(mutant.sandboxPath, "api-report/@prologue-sdk.api.md"),
    join(mutant.sandboxPath, "api-report/@prologue-sdk.api.md"),
  ]);
  expect(mutant.transcript.actualRoots).toEqual([]);
  expect(() => expectInvalidArgvNoFs(mutant.result, mutant.transcript)).toThrow();
  const after = createHash("sha256").update(await readFile(BASELINE_PATH)).digest("hex");
  expect(after).toBe(before);
}, 60_000);
