import {
  agentBudgetViolatedLimit,
  type AgentBudget,
} from "./budget.js";
import {
  freezeDeep,
  isDomainId,
  readClosedDataObject,
  snapshotHas,
  snapshotValue,
} from "./run.js";

export type AgentBudgetAccountingV1 = "settled" | "estimated" | "uncertain";
export type AgentBudgetErrorCodeV1 = "BUDGET_INVALID" | "BUDGET_EXHAUSTED";
export type AgentBudgetSliceKindV1 = "model-turn" | "tool-call";
export type AgentBudgetUsageStatusV1 = "known" | "estimated" | "unknown";

export type AgentBudgetSliceV1 = Readonly<{
  readonly iterations: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly wallTimeMs: number;
  readonly costMicrounits?: number;
}>;

export type AgentBudgetReservationV1 = Readonly<{
  readonly id: string;
  readonly kind: AgentBudgetSliceKindV1;
  readonly slice: AgentBudgetSliceV1;
}>;

export type AgentBudgetLedgerV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ceiling: AgentBudget;
  readonly remaining: AgentBudgetSliceV1;
  readonly openReservations: readonly AgentBudgetReservationV1[];
}>;

export type AgentBudgetValueV1 = Readonly<{
  readonly ledger: AgentBudgetLedgerV1;
  readonly accounting: AgentBudgetAccountingV1;
}>;

export type AgentBudgetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AgentBudgetValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: AgentBudgetErrorCodeV1 }>;

const SLICE_REQUIRED = Object.freeze(["iterations", "inputTokens", "outputTokens", "wallTimeMs"] as const);
const SLICE_OPTIONAL = Object.freeze(["costMicrounits"] as const);
const SLICE_DIMS = Object.freeze([...SLICE_REQUIRED, "costMicrounits"] as const);
const CEILING_REQUIRED = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "wallTimeMs",
] as const);
const CEILING_OPTIONAL = Object.freeze(["maxCostMicrounits"] as const);
const LEDGER_REQUIRED = Object.freeze(["schemaVersion", "ceiling", "remaining", "openReservations"] as const);
const RESERVATION_REQUIRED = Object.freeze(["id", "kind", "slice"] as const);
const ROOT_REQUIRED = Object.freeze(["ledger", "command", "facts"] as const);
const RESERVE_REQUIRED = Object.freeze(["kind", "reservationId", "sliceKind", "slice"] as const);
const ID_COMMAND_REQUIRED = Object.freeze(["kind", "reservationId"] as const);
const USAGE_REQUIRED = Object.freeze(["status"] as const);

type SliceDim = (typeof SLICE_DIMS)[number];

function invalid(): AgentBudgetResultV1 {
  return Object.freeze({ status: "error" as const, code: "BUDGET_INVALID" as const });
}

function exhausted(): AgentBudgetResultV1 {
  return Object.freeze({ status: "error" as const, code: "BUDGET_EXHAUSTED" as const });
}

function ok(ledger: AgentBudgetLedgerV1, accounting: AgentBudgetAccountingV1): AgentBudgetResultV1 {
  return freezeDeep({
    status: "ok" as const,
    value: { ledger, accounting },
  });
}

function isNonNegInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0
  );
}

function isSliceKind(value: unknown): value is AgentBudgetSliceKindV1 {
  return value === "model-turn" || value === "tool-call";
}

function isUsageStatus(value: unknown): value is AgentBudgetUsageStatusV1 {
  return value === "known" || value === "estimated" || value === "unknown";
}

function decodeSlice(input: unknown, hasCost: boolean): AgentBudgetSliceV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    SLICE_REQUIRED,
    hasCost ? SLICE_OPTIONAL : [],
  );
  if (!snapshot) return undefined;
  if (hasCost !== snapshotHas(snapshot, "costMicrounits")) return undefined;
  const slice: {
    iterations: number;
    inputTokens: number;
    outputTokens: number;
    wallTimeMs: number;
    costMicrounits?: number;
  } = {
    iterations: 0,
    inputTokens: 0,
    outputTokens: 0,
    wallTimeMs: 0,
  };
  for (const key of SLICE_REQUIRED) {
    const value = snapshotValue(snapshot, key);
    if (!isNonNegInt(value)) return undefined;
    slice[key] = value;
  }
  if (hasCost) {
    const cost = snapshotValue(snapshot, "costMicrounits");
    if (!isNonNegInt(cost)) return undefined;
    slice.costMicrounits = cost;
  }
  return Object.freeze(slice);
}

function decodeCeiling(input: unknown): AgentBudget | undefined {
  const snapshot = readClosedDataObject(input, CEILING_REQUIRED, CEILING_OPTIONAL);
  if (!snapshot) return undefined;
  const decoded: {
    maxIterations: number;
    maxInputTokens: number;
    maxOutputTokens: number;
    wallTimeMs: number;
    maxCostMicrounits?: number;
  } = {
    maxIterations: 0,
    maxInputTokens: 0,
    maxOutputTokens: 0,
    wallTimeMs: 0,
  };
  for (const key of CEILING_REQUIRED) {
    const value = snapshotValue(snapshot, key);
    if (agentBudgetViolatedLimit(key, value) !== undefined) return undefined;
    decoded[key] = value as number;
  }
  if (snapshotHas(snapshot, "maxCostMicrounits")) {
    const cost = snapshotValue(snapshot, "maxCostMicrounits");
    if (agentBudgetViolatedLimit("maxCostMicrounits", cost) !== undefined) return undefined;
    decoded.maxCostMicrounits = cost as number;
  }
  return Object.freeze(decoded);
}

function ceilingCap(ceiling: AgentBudget, dim: SliceDim): number {
  if (dim === "iterations") return ceiling.maxIterations;
  if (dim === "inputTokens") return ceiling.maxInputTokens;
  if (dim === "outputTokens") return ceiling.maxOutputTokens;
  if (dim === "wallTimeMs") return ceiling.wallTimeMs;
  return ceiling.maxCostMicrounits ?? 0;
}

function sliceValue(slice: AgentBudgetSliceV1, dim: SliceDim): number {
  if (dim === "costMicrounits") return slice.costMicrounits ?? 0;
  return slice[dim];
}

function dimsOf(hasCost: boolean): readonly SliceDim[] {
  return hasCost ? SLICE_DIMS : SLICE_REQUIRED;
}

function sliceLte(left: AgentBudgetSliceV1, right: AgentBudgetSliceV1, hasCost: boolean): boolean {
  for (const dim of dimsOf(hasCost)) {
    if (sliceValue(left, dim) > sliceValue(right, dim)) return false;
  }
  return true;
}

function sliceAdd(left: AgentBudgetSliceV1, right: AgentBudgetSliceV1, hasCost: boolean): AgentBudgetSliceV1 | undefined {
  const next: {
    iterations: number;
    inputTokens: number;
    outputTokens: number;
    wallTimeMs: number;
    costMicrounits?: number;
  } = {
    iterations: left.iterations + right.iterations,
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    wallTimeMs: left.wallTimeMs + right.wallTimeMs,
  };
  if (hasCost) {
    next.costMicrounits = (left.costMicrounits ?? 0) + (right.costMicrounits ?? 0);
  }
  if (
    !Number.isSafeInteger(next.iterations) ||
    !Number.isSafeInteger(next.inputTokens) ||
    !Number.isSafeInteger(next.outputTokens) ||
    !Number.isSafeInteger(next.wallTimeMs) ||
    (hasCost && !Number.isSafeInteger(next.costMicrounits ?? 0))
  ) {
    return undefined;
  }
  return Object.freeze(next);
}

function sliceSub(left: AgentBudgetSliceV1, right: AgentBudgetSliceV1, hasCost: boolean): AgentBudgetSliceV1 | undefined {
  if (!sliceLte(right, left, hasCost)) return undefined;
  const next: {
    iterations: number;
    inputTokens: number;
    outputTokens: number;
    wallTimeMs: number;
    costMicrounits?: number;
  } = {
    iterations: left.iterations - right.iterations,
    inputTokens: left.inputTokens - right.inputTokens,
    outputTokens: left.outputTokens - right.outputTokens,
    wallTimeMs: left.wallTimeMs - right.wallTimeMs,
  };
  if (hasCost) {
    next.costMicrounits = (left.costMicrounits ?? 0) - (right.costMicrounits ?? 0);
  }
  return Object.freeze(next);
}

function remainingWithinCeiling(remaining: AgentBudgetSliceV1, ceiling: AgentBudget, hasCost: boolean): boolean {
  for (const dim of dimsOf(hasCost)) {
    if (sliceValue(remaining, dim) > ceilingCap(ceiling, dim)) return false;
  }
  return true;
}

function iterationsMatchKind(kind: AgentBudgetSliceKindV1, iterations: number): boolean {
  return kind === "model-turn" ? iterations === 1 : iterations === 0;
}

function decodeReservation(input: unknown, hasCost: boolean): AgentBudgetReservationV1 | undefined {
  const snapshot = readClosedDataObject(input, RESERVATION_REQUIRED);
  if (!snapshot) return undefined;
  const id = snapshotValue(snapshot, "id");
  const kind = snapshotValue(snapshot, "kind");
  const slice = decodeSlice(snapshotValue(snapshot, "slice"), hasCost);
  if (!isDomainId(id) || !isSliceKind(kind) || !slice || !iterationsMatchKind(kind, slice.iterations)) {
    return undefined;
  }
  return Object.freeze({ id, kind, slice });
}

function decodeReservations(
  input: unknown,
  hasCost: boolean,
): readonly AgentBudgetReservationV1[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  const items: AgentBudgetReservationV1[] = [];
  const seen = new Set<string>();
  for (const entry of input) {
    const reservation = decodeReservation(entry, hasCost);
    if (!reservation || seen.has(reservation.id)) return undefined;
    seen.add(reservation.id);
    items.push(reservation);
  }
  return Object.freeze(items);
}

function sumOpen(
  remaining: AgentBudgetSliceV1,
  open: readonly AgentBudgetReservationV1[],
  hasCost: boolean,
): AgentBudgetSliceV1 | undefined {
  let total: AgentBudgetSliceV1 = remaining;
  for (const reservation of open) {
    const next = sliceAdd(total, reservation.slice, hasCost);
    if (!next) return undefined;
    total = next;
  }
  return total;
}

function decodeLedger(input: unknown): AgentBudgetLedgerV1 | undefined {
  const snapshot = readClosedDataObject(input, LEDGER_REQUIRED);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  const ceiling = decodeCeiling(snapshotValue(snapshot, "ceiling"));
  if (!ceiling) return undefined;
  const hasCost = ceiling.maxCostMicrounits !== undefined;
  const remaining = decodeSlice(snapshotValue(snapshot, "remaining"), hasCost);
  const openReservations = decodeReservations(snapshotValue(snapshot, "openReservations"), hasCost);
  if (!remaining || !openReservations || !remainingWithinCeiling(remaining, ceiling, hasCost)) {
    return undefined;
  }
  const allocated = sumOpen(remaining, openReservations, hasCost);
  if (!allocated || !remainingWithinCeiling(allocated, ceiling, hasCost)) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    ceiling,
    remaining,
    openReservations,
  });
}

function decodeUsage(
  input: unknown,
  hasCost: boolean,
): Readonly<{ status: "known" | "estimated"; slice: AgentBudgetSliceV1 }> | Readonly<{ status: "unknown" }> | undefined {
  const unknownOnly = readClosedDataObject(input, ["status"]);
  if (unknownOnly) {
    return snapshotValue(unknownOnly, "status") === "unknown"
      ? Object.freeze({ status: "unknown" as const })
      : undefined;
  }
  const snapshot = readClosedDataObject(
    input,
    ["status", ...SLICE_REQUIRED],
    hasCost ? SLICE_OPTIONAL : [],
  );
  if (!snapshot) return undefined;
  const status = snapshotValue(snapshot, "status");
  if (status !== "known" && status !== "estimated") return undefined;
  if (hasCost !== snapshotHas(snapshot, "costMicrounits")) return undefined;
  const slice: {
    iterations: number;
    inputTokens: number;
    outputTokens: number;
    wallTimeMs: number;
    costMicrounits?: number;
  } = {
    iterations: 0,
    inputTokens: 0,
    outputTokens: 0,
    wallTimeMs: 0,
  };
  for (const key of SLICE_REQUIRED) {
    const value = snapshotValue(snapshot, key);
    if (!isNonNegInt(value)) return undefined;
    slice[key] = value;
  }
  if (hasCost) {
    const cost = snapshotValue(snapshot, "costMicrounits");
    if (!isNonNegInt(cost)) return undefined;
    slice.costMicrounits = cost;
  }
  return Object.freeze({ status, slice: Object.freeze(slice) });
}

type DecodedReserve = Readonly<{
  kind: "reserve";
  reservationId: string;
  sliceKind: AgentBudgetSliceKindV1;
  slice: AgentBudgetSliceV1;
}>;

type DecodedIdCommand = Readonly<{
  kind: "commit" | "release";
  reservationId: string;
}>;

function decodeCommand(
  input: unknown,
  hasCost: boolean,
): DecodedReserve | DecodedIdCommand | undefined {
  const kindSnapshot = readClosedDataObject(
    input,
    ["kind"],
    ["reservationId", "sliceKind", "slice"],
  );
  const kind = kindSnapshot ? snapshotValue(kindSnapshot, "kind") : undefined;
  if (kind === "reserve") {
    const snapshot = readClosedDataObject(input, RESERVE_REQUIRED);
    if (!snapshot) return undefined;
    const reservationId = snapshotValue(snapshot, "reservationId");
    const sliceKind = snapshotValue(snapshot, "sliceKind");
    const slice = decodeSlice(snapshotValue(snapshot, "slice"), hasCost);
    if (!isDomainId(reservationId) || !isSliceKind(sliceKind) || !slice) return undefined;
    if (!iterationsMatchKind(sliceKind, slice.iterations)) return undefined;
    return Object.freeze({ kind: "reserve" as const, reservationId, sliceKind, slice });
  }
  if (kind === "commit" || kind === "release") {
    const snapshot = readClosedDataObject(input, ID_COMMAND_REQUIRED);
    if (!snapshot) return undefined;
    const reservationId = snapshotValue(snapshot, "reservationId");
    if (!isDomainId(reservationId)) return undefined;
    return Object.freeze({ kind, reservationId });
  }
  return undefined;
}

function nextLedger(
  ledger: AgentBudgetLedgerV1,
  remaining: AgentBudgetSliceV1,
  openReservations: readonly AgentBudgetReservationV1[],
): AgentBudgetLedgerV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ceiling: ledger.ceiling,
    remaining,
    openReservations,
  });
}

function findOpen(
  ledger: AgentBudgetLedgerV1,
  id: string,
): AgentBudgetReservationV1 | undefined {
  return ledger.openReservations.find((item) => item.id === id);
}

function withoutOpen(
  ledger: AgentBudgetLedgerV1,
  id: string,
): readonly AgentBudgetReservationV1[] {
  return Object.freeze(ledger.openReservations.filter((item) => item.id !== id));
}

function applyReserve(ledger: AgentBudgetLedgerV1, command: DecodedReserve): AgentBudgetResultV1 {
  if (findOpen(ledger, command.reservationId)) return invalid();
  const hasCost = ledger.ceiling.maxCostMicrounits !== undefined;
  if (!sliceLte(command.slice, ledger.remaining, hasCost)) return exhausted();
  const remaining = sliceSub(ledger.remaining, command.slice, hasCost);
  if (!remaining) return invalid();
  const open = Object.freeze([
    ...ledger.openReservations,
    Object.freeze({
      id: command.reservationId,
      kind: command.sliceKind,
      slice: command.slice,
    }),
  ]);
  return ok(nextLedger(ledger, remaining, open), "settled");
}

function applyCommit(
  ledger: AgentBudgetLedgerV1,
  command: DecodedIdCommand,
  usage: Readonly<{ status: "known" | "estimated"; slice: AgentBudgetSliceV1 }> | Readonly<{ status: "unknown" }>,
): AgentBudgetResultV1 {
  const open = findOpen(ledger, command.reservationId);
  if (!open) return invalid();
  const hasCost = ledger.ceiling.maxCostMicrounits !== undefined;
  if (usage.status === "unknown") {
    return ok(nextLedger(ledger, ledger.remaining, withoutOpen(ledger, command.reservationId)), "uncertain");
  }
  if (!sliceLte(usage.slice, open.slice, hasCost)) return invalid();
  const refund = sliceSub(open.slice, usage.slice, hasCost);
  if (!refund) return invalid();
  const remaining = sliceAdd(ledger.remaining, refund, hasCost);
  if (!remaining || !remainingWithinCeiling(remaining, ledger.ceiling, hasCost)) return invalid();
  return ok(
    nextLedger(ledger, remaining, withoutOpen(ledger, command.reservationId)),
    usage.status === "estimated" ? "estimated" : "settled",
  );
}

function applyRelease(ledger: AgentBudgetLedgerV1, command: DecodedIdCommand): AgentBudgetResultV1 {
  const open = findOpen(ledger, command.reservationId);
  if (!open) return invalid();
  const hasCost = ledger.ceiling.maxCostMicrounits !== undefined;
  const remaining = sliceAdd(ledger.remaining, open.slice, hasCost);
  if (!remaining || !remainingWithinCeiling(remaining, ledger.ceiling, hasCost)) return invalid();
  return ok(nextLedger(ledger, remaining, withoutOpen(ledger, command.reservationId)), "settled");
}

export function transitionAgentBudgetV1(input: unknown): AgentBudgetResultV1 {
  try {
    const root = readClosedDataObject(input, ROOT_REQUIRED);
    if (!root) return invalid();
    const ledger = decodeLedger(snapshotValue(root, "ledger"));
    if (!ledger) return invalid();
    const hasCost = ledger.ceiling.maxCostMicrounits !== undefined;
    const command = decodeCommand(snapshotValue(root, "command"), hasCost);
    if (!command) return invalid();
    if (command.kind === "reserve") {
      const facts = readClosedDataObject(snapshotValue(root, "facts"), []);
      if (!facts) return invalid();
      return applyReserve(ledger, command);
    }
    if (command.kind === "release") {
      const facts = readClosedDataObject(snapshotValue(root, "facts"), []);
      if (!facts) return invalid();
      return applyRelease(ledger, command);
    }
    const facts = readClosedDataObject(snapshotValue(root, "facts"), ["usage"]);
    if (!facts) return invalid();
    const usage = decodeUsage(snapshotValue(facts, "usage"), hasCost);
    if (!usage) return invalid();
    return applyCommit(ledger, command, usage);
  } catch {
    return invalid();
  }
}
