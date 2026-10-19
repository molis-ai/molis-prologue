import {
  createPrologueError,
  isPrologueError,
  validateExactRef,
  type ExactRef,
} from "../../kernel/core/index.js";
import {
  listAllOfKind,
  normalizeSandboxGrants,
  type HostStorage,
  type SandboxGrants,
  type StorageCommitInput,
  type StorageRecord,
} from "../../host/core/index.js";
import type {
  EffectKind,
  PolicyDecision,
  PolicyOutcome,
  PolicySubject,
  RuleSource,
} from "./rules.js";
import type { EffectOrigin } from "./pending-state.js";
import {
  freezeAbout,
  freezeOrigin,
  freezeQuestions,
  isPendingKind,
  isPendingState,
  type HeldPending,
  type PendingAbout,
  type PendingOption,
  type PendingQuestion,
  type QuestionnairePick,
} from "./pending-state.js";
import {
  assertQuestionsAreBounded,
  isPendingQuestionType,
  type PendingReference,
  type QuestionnaireValue,
} from "./questionnaire.js";

/**
 * 有界 Effect 快照。存储层只认这一份已经校验的形状，不接受任意对象。
 */
type StoredEffectState =
  | "prepared"
  | "awaiting-approval"
  | "authorized"
  | "dispatching"
  | "completed"
  | "denied"
  | "cancelled"
  | "failed"
  | "reconcile-required";

interface StoredEffectProposal {
  readonly kind: EffectKind;
  readonly subject: PolicySubject;
  readonly origin: EffectOrigin | undefined;
  readonly escalation: boolean | undefined;
  readonly grants: SandboxGrants | undefined;
  readonly summary: string;
  readonly inputFingerprint: string;
  readonly reviewRef: ExactRef<"resource"> | undefined;
  readonly approvalTtlMs: number | undefined;
}

export interface StoredEffectRecord {
  readonly id: string;
  readonly state: StoredEffectState;
  readonly proposal: StoredEffectProposal;
  readonly decision: PolicyDecision;
  readonly pendingId: string | undefined;
  readonly dispatches: number;
  readonly preparedAtMs: number;
}

interface StoredPendingRecord {
  readonly id: string;
  readonly held: HeldPending;
}

interface PolicyLoad {
  readonly effects: readonly StoredEffectRecord[];
  readonly pendings: readonly StoredPendingRecord[];
  readonly effectIssue: Error | undefined;
  readonly pendingIssue: Error | undefined;
}

export interface StoredPolicy {
  commit(input: {
    readonly effects?: readonly StoredEffectRecord[];
    readonly pendings?: readonly StoredPendingRecord[];
  }): Promise<void>;
  loadAll(): Promise<PolicyLoad>;
  /**
   * 按 id 读一笔 Pending。缺失或墓碑为 undefined。
   * 损坏报 STORAGE_RECONCILE_REQUIRED，源不可用报 STORAGE_UNAVAILABLE。
   */
  readPending(id: string): Promise<HeldPending | undefined>;
}

const EFFECT_KIND = "effects";
const PENDING_KIND = "pendings";
const FORMAT = 1;

const EFFECT_KINDS: readonly EffectKind[] = [
  "safe-read",
  "mutate-local",
  "mutate-external",
  "user-visible",
  "unknown",
];
const EFFECT_STATES: readonly StoredEffectState[] = [
  "prepared",
  "awaiting-approval",
  "authorized",
  "dispatching",
  "completed",
  "denied",
  "cancelled",
  "failed",
  "reconcile-required",
];
const OUTCOMES: readonly PolicyOutcome[] = ["allow", "ask", "deny"];
const DECISION_REASONS: readonly PolicyDecision["reason"][] = [
  "hard-deny",
  "floor-deny",
  "rule-deny",
  "rule-ask",
  "rule-allow",
  "posture-never-denies",
  "unknown-kind",
  "standing-approval",
  "sandbox-escalation",
  "sandbox-grant",
  "hook-restricted",
  "default-deny",
];
const RULE_SOURCES: readonly RuleSource[] = ["org", "project", "user", "runtime"];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asFinite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asNatural(value: unknown): number | undefined {
  const n = asFinite(value);
  return n !== undefined && Number.isInteger(n) && n >= 0 ? n : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function asStringArray(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value) || value.some((one) => typeof one !== "string")) {
    return undefined;
  }
  return Object.freeze([...value]);
}

function parseAbout(value: unknown): PendingAbout | undefined {
  try {
    return freezeAbout(value);
  } catch {
    // 读不成就是读不成：由调用方按损坏记录处理。
    return undefined;
  }
}

/** 引擎盖的编号（tool call / model call）：非空字符串。 */
function asStamp(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** `step` 的形状：板与节点是非空字符串，代次是正整数（任务图的代次从 1 起）。多余的键丢掉。 */
function parseStep(value: unknown): NonNullable<EffectOrigin["step"]> | undefined {
  const row = asRecord(value);
  const board = asStamp(row?.board);
  const node = asStamp(row?.node);
  const generation = asNatural(row?.generation);
  if (board === undefined || node === undefined || generation === undefined || generation < 1) {
    return undefined;
  }
  return { board, node, generation };
}

/**
 * 读回归属。**严格**：session / run / character / toolCall / modelCall / step 里只要有一栏在、却读不成，整个归属
 * 算读不成（调用方据此把这笔记录当损坏）；一栏都不在才是「没有归属」。后加的三栏不在 = 没有那条归属，不补、不猜。
 */
function parseOrigin(value: unknown): EffectOrigin | undefined {
  if (value === undefined) {
    return undefined;
  }
  const row = asRecord(value);
  if (row === undefined) {
    return undefined;
  }
  const session = asString(row.session);
  const run = asString(row.run);
  const character = asString(row.character);
  const toolCall = asStamp(row.toolCall);
  const modelCall = asStamp(row.modelCall);
  const step = row.step === undefined ? undefined : parseStep(row.step);
  if (
    (row.session !== undefined && session === undefined) ||
    (row.run !== undefined && run === undefined) ||
    (row.character !== undefined && character === undefined) ||
    (row.toolCall !== undefined && toolCall === undefined) ||
    (row.modelCall !== undefined && modelCall === undefined) ||
    (row.step !== undefined && step === undefined)
  ) {
    return undefined;
  }
  if (
    session === undefined &&
    run === undefined &&
    character === undefined &&
    toolCall === undefined &&
    modelCall === undefined &&
    step === undefined
  ) {
    return undefined;
  }
  return freezeOrigin({
    ...(session === undefined ? {} : { session }),
    ...(run === undefined ? {} : { run }),
    ...(character === undefined ? {} : { character }),
    ...(toolCall === undefined ? {} : { toolCall }),
    ...(modelCall === undefined ? {} : { modelCall }),
    ...(step === undefined ? {} : { step }),
  });
}

/** 元数据里的归属：平的标量列（元数据不放嵌套对象）。`step` 拆成三列。 */
function originMeta(origin: EffectOrigin | undefined): Record<string, unknown> {
  return {
    session: origin?.session,
    run: origin?.run,
    character: origin?.character,
    toolCall: origin?.toolCall,
    modelCall: origin?.modelCall,
    stepBoard: origin?.step?.board,
    stepNode: origin?.step?.node,
    stepGeneration: origin?.step?.generation,
  };
}

/** `originMeta` 的反向：拼回 `parseOrigin` 认的形状。三列里有任何一列在，就按 `step` 交给它严格地读。 */
function originFromMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const stepPresent =
    meta.stepBoard !== undefined || meta.stepNode !== undefined || meta.stepGeneration !== undefined;
  return {
    session: meta.session,
    run: meta.run,
    character: meta.character,
    toolCall: meta.toolCall,
    modelCall: meta.modelCall,
    ...(stepPresent ? { step: { board: meta.stepBoard, node: meta.stepNode, generation: meta.stepGeneration } } : {}),
  };
}

function parseSubject(value: unknown): PolicySubject | undefined {
  const row = asRecord(value);
  const what = asString(row?.what);
  if (row === undefined || what === undefined) {
    return undefined;
  }
  if (what === "path") {
    const segments = asStringArray(row.segments);
    return segments === undefined ? undefined : { what: "path", segments };
  }
  if (what === "command") {
    const executable = asString(row.executable);
    const argv = asStringArray(row.argv);
    return executable === undefined || argv === undefined
      ? undefined
      : { what: "command", executable, argv };
  }
  if (what === "network") {
    const origin = asString(row.origin);
    return origin === undefined ? undefined : { what: "network", origin };
  }
  if (what === "tool") {
    const name = asString(row.name);
    const input = asString(row.input);
    return name === undefined || input === undefined ? undefined : { what: "tool", name, input };
  }
  if (what === "surface") {
    /*
     * **界面动作也要能从盘上读回来。**
     *
     * 少了这一支，一笔落在「等你点」上的界面动作在重启之后会**整条
     * 消失**——写的时候原样落盘了，读的时候认不出来，于是那条待批被
     * 当成坏行丢掉。而这一册的完成门正是「重启之后『有一笔写在等你
     * 点』还在」。
     */
    const surface = asString(row.surface);
    const scope = asString(row.scope);
    const action = asString(row.action);
    if (surface === undefined || scope === undefined || action === undefined) {
      return undefined;
    }
    /*
     * 界面种类是闭集。盘上写着别的，那一行就是坏的——不挑一个替它。
     *
     * **这一句是类型收窄，不是一条有测试的行为断言。** 要它是因为
     * 另一条路会更坏：不收窄就得在这儿写一个 cast，而那等于让一个
     * 并不在闭集里的值冒充 `SurfaceKind` 进策略主体。够得着它的只有
     * 「盘上的字节被人动过」，而那条路在这套存储上没法从测试里稳定
     * 地走一遍——所以这里写明它是什么，而不是配一条其实没跑到它的
     * 用例。
     */
    if (surface !== "browser" && surface !== "desktop") {
      return undefined;
    }
    return { what: "surface", surface, scope, action };
  }
  if (what === "other") {
    const label = asString(row.label);
    return label === undefined ? undefined : { what: "other", label };
  }
  return undefined;
}

function parseExactRef<K extends string>(value: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(value, kind);
  } catch {
    return undefined;
  }
}

function parseExactId(value: unknown): string | undefined {
  const id = asString(value);
  if (id === undefined) {
    return undefined;
  }
  return parseExactRef({ kind: "pending", id, revision: 1 }, "pending")?.id;
}

function parseReviewRef(value: unknown): ExactRef<"resource"> | undefined {
  if (value === undefined) {
    return undefined;
  }
  return parseExactRef(value, "resource");
}

function parseEffectKind(value: unknown): EffectKind | undefined {
  return typeof value === "string" && (EFFECT_KINDS as readonly string[]).includes(value)
    ? (value as EffectKind)
    : undefined;
}

function parseEffectState(value: unknown): StoredEffectState | undefined {
  return typeof value === "string" && (EFFECT_STATES as readonly string[]).includes(value)
    ? (value as StoredEffectState)
    : undefined;
}

function parseDecision(value: unknown): PolicyDecision | undefined {
  const row = asRecord(value);
  const outcome = asString(row?.outcome);
  const reason = asString(row?.reason);
  if (
    row === undefined ||
    outcome === undefined ||
    reason === undefined ||
    !(OUTCOMES as readonly string[]).includes(outcome) ||
    !(DECISION_REASONS as readonly string[]).includes(reason)
  ) {
    return undefined;
  }
  const why = row.why === undefined ? undefined : asString(row.why);
  const source = row.source === undefined ? undefined : asString(row.source);
  if (row.why !== undefined && why === undefined) {
    return undefined;
  }
  if (source !== undefined && !(RULE_SOURCES as readonly string[]).includes(source)) {
    return undefined;
  }
  if (row.source !== undefined && source === undefined) {
    return undefined;
  }
  return {
    outcome: outcome as PolicyOutcome,
    reason: reason as PolicyDecision["reason"],
    ...(why === undefined ? {} : { why }),
    ...(source === undefined ? {} : { source: source as RuleSource }),
  };
}

function parseProposal(value: unknown): StoredEffectProposal | undefined {
  const row = asRecord(value);
  if (row === undefined) {
    return undefined;
  }
  const kind = parseEffectKind(row.kind);
  const subject = parseSubject(row.subject);
  const summary = asString(row.summary);
  const inputFingerprint = asString(row.inputFingerprint);
  if (kind === undefined || subject === undefined || summary === undefined || inputFingerprint === undefined) {
    return undefined;
  }
  const origin = parseOrigin(row.origin);
  if (row.origin !== undefined && origin === undefined) {
    return undefined;
  }
  const reviewRef = parseReviewRef(row.reviewRef);
  if (row.reviewRef !== undefined && reviewRef === undefined) {
    return undefined;
  }
  const escalation = row.escalation === undefined ? undefined : asBoolean(row.escalation);
  if (row.escalation !== undefined && escalation === undefined) {
    return undefined;
  }
  const grants = row.grants === undefined ? undefined : parseGrants(row.grants);
  if (row.grants !== undefined && grants === undefined) {
    return undefined;
  }
  const approvalTtlMs = row.approvalTtlMs === undefined ? undefined : asFinite(row.approvalTtlMs);
  if (row.approvalTtlMs !== undefined && approvalTtlMs === undefined) {
    return undefined;
  }
  return {
    kind,
    subject,
    origin,
    escalation,
    grants,
    summary,
    inputFingerprint,
    reviewRef,
    approvalTtlMs,
  };
}

/** 落盘的声明按同一份合同再核；核不过就是整条记录不可用，不静默丢字段。 */
function parseGrants(value: unknown): SandboxGrants | undefined {
  try {
    return normalizeSandboxGrants(value);
  } catch {
    return undefined;
  }
}

function parseOptions(value: unknown): readonly PendingOption[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const options: PendingOption[] = [];
  for (const one of value) {
    const row = asRecord(one);
    const index = asNatural(row?.index);
    const label = asString(row?.label);
    if (row === undefined || index === undefined || label === undefined) {
      return undefined;
    }
    const description = row.description === undefined ? undefined : asString(row.description);
    const recommended = row.recommended === undefined ? undefined : asBoolean(row.recommended);
    if ((row.description !== undefined && description === undefined) || (row.recommended !== undefined && recommended === undefined)) {
      return undefined;
    }
    options.push({
      index,
      label,
      ...(description === undefined ? {} : { description }),
      ...(recommended === undefined ? {} : { recommended }),
    });
  }
  return Object.freeze(options);
}

function parseQuestions(value: unknown): readonly PendingQuestion[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const questions: PendingQuestion[] = [];
  for (const one of value) {
    const row = asRecord(one);
    const index = asNatural(row?.index);
    const prompt = asString(row?.prompt);
    const options = parseOptions(row?.options);
    if (row === undefined || index === undefined || prompt === undefined || options === undefined) {
      return undefined;
    }
    const multiple = row.multiple === undefined ? undefined : asBoolean(row.multiple);
    const allowOther = row.allowOther === undefined ? undefined : asBoolean(row.allowOther);
    if (
      (row.multiple !== undefined && multiple === undefined) ||
      (row.allowOther !== undefined && allowOther === undefined)
    ) {
      return undefined;
    }
    const typed = parseQuestionFields(row);
    if (typed === undefined) {
      return undefined;
    }
    questions.push({
      index,
      prompt,
      options,
      ...(multiple === undefined ? {} : { multiple }),
      ...(allowOther === undefined ? {} : { allowOther }),
      ...typed,
    });
  }
  try {
    // 题目落盘前按同一份规则核过；读回来再核一次，核不过就是整条记录不可用。
    // 只有问卷带题，别的形态这里是空的。
    if (questions.length > 0) {
      assertQuestionsAreBounded(questions);
    }
  } catch {
    return undefined;
  }
  return freezeQuestions(questions);
}

/** 带类型的题多出来的那几项。每一项要么没有，要么形状对；不对就整条不可用。 */
function parseQuestionFields(row: Record<string, unknown>): Partial<PendingQuestion> | undefined {
  const fields: Record<string, unknown> = {};
  const checks: ReadonlyArray<readonly [string, (value: unknown) => unknown]> = [
    ["id", asString],
    ["type", (value) => (isPendingQuestionType(value) ? value : undefined)],
    ["required", asBoolean],
    ["help", asString],
    ["default", (value) => (typeof value === "string" || asFinite(value) !== undefined ? value : parseIndexes(value))],
    ["multiline", asBoolean],
    ["maxLength", asNatural],
    ["min", (value) => asFinite(value) ?? asString(value)],
    ["max", (value) => asFinite(value) ?? asString(value)],
    ["integer", asBoolean],
    ["unit", asString],
    ["refKinds", asStringArray],
    ["maxCount", asNatural],
  ];
  for (const [name, read] of checks) {
    if (row[name] === undefined) {
      continue;
    }
    const value = read(row[name]);
    if (value === undefined) {
      return undefined;
    }
    fields[name] = value;
  }
  return fields as Partial<PendingQuestion>;
}

function parseIndexes(value: unknown): readonly number[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const indexes = value.map(asNatural);
  return indexes.every((one): one is number => one !== undefined) ? Object.freeze(indexes) : undefined;
}

function parseAdjusted(value: unknown): Readonly<Record<string, unknown>> | undefined {
  const row = asRecord(value);
  return row === undefined ? undefined : Object.freeze({ ...row });
}

function parseEffectRef(value: unknown): ExactRef<"effect"> | undefined {
  if (value === undefined) {
    return undefined;
  }
  return parseExactRef(value, "effect");
}

function parseHeldPending(body: unknown, meta: Record<string, unknown>): HeldPending | undefined {
  const row = asRecord(body);
  if (row === undefined || meta.format !== FORMAT) {
    return undefined;
  }
  const kind = isPendingKind(row.kind) ? row.kind : undefined;
  const state = isPendingState(row.state) ? row.state : undefined;
  const why = asString(row.why);
  const options = parseOptions(row.options);
  const questions = parseQuestions(row.questions);
  const expiresAtMs = asFinite(row.expiresAtMs);
  const deadlineWallMs = asFinite(meta.deadlineWallMs ?? row.deadlineWallMs);
  const preparedAtMs = asFinite(meta.preparedAtMs ?? row.preparedAtMs);
  if (
    kind === undefined ||
    state === undefined ||
    why === undefined ||
    options === undefined ||
    questions === undefined ||
    expiresAtMs === undefined ||
    deadlineWallMs === undefined ||
    preparedAtMs === undefined
  ) {
    return undefined;
  }
  const effectRef = parseEffectRef(row.effectRef);
  if (row.effectRef !== undefined && effectRef === undefined) {
    return undefined;
  }
  const origin = parseOrigin(row.origin ?? originFromMeta(meta));
  if (row.origin !== undefined && origin === undefined) {
    return undefined;
  }
  // 有 about 却读不成：和 origin 坏了同一处理，整笔记录算损坏，不悄悄丢掉这一栏。
  const about = row.about === undefined ? undefined : parseAbout(row.about);
  if (row.about !== undefined && about === undefined) {
    return undefined;
  }
  const adjusted = row.adjusted === undefined ? undefined : parseAdjusted(row.adjusted);
  if (row.adjusted !== undefined && adjusted === undefined) {
    return undefined;
  }
  const value = parseAnswerValue(row.value);
  if (row.value !== undefined && value === undefined) {
    // 坏答案不当成整笔损坏：旧记录仍可读，只是没有可恢复的答案。
  }
  const picked = parsePicked(row.picked);
  return {
    kind,
    state,
    why,
    options,
    questions,
    effectRef,
    origin,
    ...(about === undefined ? {} : { about }),
    expiresAtMs,
    deadlineWallMs,
    preparedAtMs,
    adjusted,
    ...(value === undefined ? {} : { value }),
    ...(picked === undefined ? {} : { picked }),
  };
}

function parseAnswerValue(value: unknown): string | boolean | undefined {
  return typeof value === "string" || typeof value === "boolean" ? value : undefined;
}

/** 包一层，好把合法的 `null` 和「读不成」分开。 */
function parsePickedValue(value: unknown): { readonly value: QuestionnaireValue } | undefined {
  if (value === null || typeof value === "string" || asFinite(value) !== undefined) {
    return { value: value as string | number | null };
  }
  if (!Array.isArray(value)) {
    return undefined;
  }
  const references: PendingReference[] = [];
  for (const one of value) {
    const row = asRecord(one);
    const kind = asString(row?.kind);
    const id = asString(row?.id);
    const label = asString(row?.label);
    if (kind === undefined || id === undefined || label === undefined) {
      return undefined;
    }
    references.push(Object.freeze({ kind, id, label }));
  }
  return { value: Object.freeze(references) };
}

function parsePicked(value: unknown): readonly QuestionnairePick[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const picked: QuestionnairePick[] = [];
  for (const one of value) {
    const row = asRecord(one);
    const question = asNatural(row?.question);
    const labels = asStringArray(row?.labels);
    if (row === undefined || question === undefined || labels === undefined) {
      return undefined;
    }
    const other = asString(row.other);
    if (row.other !== undefined && other === undefined) {
      return undefined;
    }
    const id = row.id === undefined ? undefined : asString(row.id);
    const type = row.type === undefined ? undefined : isPendingQuestionType(row.type) ? row.type : undefined;
    const value = row.value === undefined ? undefined : parsePickedValue(row.value);
    if ((row.id !== undefined && id === undefined) || (row.type !== undefined && type === undefined)
      || (row.value !== undefined && value === undefined)) {
      return undefined;
    }
    picked.push(
      Object.freeze({
        question,
        labels,
        other,
        ...(id === undefined ? {} : { id }),
        ...(type === undefined ? {} : { type }),
        ...(value === undefined ? {} : { value: value.value }),
      }),
    );
  }
  return Object.freeze(picked);
}

function parseStoredEffect(body: unknown, meta: Record<string, unknown>, id: string): StoredEffectRecord | undefined {
  const row = asRecord(body);
  if (row === undefined || meta.format !== FORMAT) {
    return undefined;
  }
  const state = parseEffectState(meta.state ?? row.state);
  const proposal = parseProposal(row.proposal);
  const decision = parseDecision(row.decision);
  const dispatches = asNatural(meta.dispatches ?? row.dispatches);
  const preparedAtMs = asFinite(meta.preparedAtMs ?? row.preparedAtMs);
  const fingerprint = asString(meta.fingerprint);
  if (
    state === undefined ||
    proposal === undefined ||
    decision === undefined ||
    dispatches === undefined ||
    preparedAtMs === undefined ||
    fingerprint === undefined ||
    fingerprint !== proposal.inputFingerprint
  ) {
    return undefined;
  }
  const pendingId =
    meta.pendingId === undefined && row.pendingId === undefined
      ? undefined
      : parseExactId(meta.pendingId ?? row.pendingId);
  if ((meta.pendingId !== undefined || row.pendingId !== undefined) && pendingId === undefined) {
    return undefined;
  }
  return {
    id,
    state,
    proposal,
    decision,
    pendingId,
    dispatches,
    preparedAtMs,
  };
}

function encode(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
}

function decode(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    return undefined;
  }
}

function pendingMeta(_id: string, held: HeldPending): Record<string, unknown> {
  return {
    format: FORMAT,
    state: held.state,
    kind: held.kind,
    effectId: held.effectRef?.id,
    ...originMeta(held.origin),
    preparedAtMs: held.preparedAtMs,
    deadlineWallMs: held.deadlineWallMs,
  };
}

function pendingReadUnavailable(): Error {
  return createPrologueError("STORAGE_UNAVAILABLE", "That stored pending could not be read.");
}

function pendingReadDamaged(): Error {
  return createPrologueError(
    "STORAGE_RECONCILE_REQUIRED",
    "A stored pending record was unreadable and was not treated as missing.",
  );
}

function pendingFromRecord(body: unknown, meta: Record<string, unknown>, id: string): StoredPendingRecord | undefined {
  const held = parseHeldPending(body, meta);
  return held === undefined ? undefined : { id, held };
}

function pendingBody(held: HeldPending): unknown {
  return {
    kind: held.kind,
    state: held.state,
    why: held.why,
    options: held.options,
    questions: held.questions,
    effectRef: held.effectRef,
    origin: held.origin,
    ...(held.about === undefined ? {} : { about: held.about }),
    expiresAtMs: held.expiresAtMs,
    deadlineWallMs: held.deadlineWallMs,
    preparedAtMs: held.preparedAtMs,
    ...(held.adjusted === undefined ? {} : { adjusted: held.adjusted }),
    ...(held.value === undefined ? {} : { value: held.value }),
    ...(held.picked === undefined ? {} : { picked: held.picked }),
  };
}

function effectMeta(record: StoredEffectRecord): Record<string, unknown> {
  const review = record.proposal.reviewRef;
  return {
    format: FORMAT,
    state: record.state,
    kind: record.proposal.kind,
    fingerprint: record.proposal.inputFingerprint,
    pendingId: record.pendingId,
    ...originMeta(record.proposal.origin),
    preparedAtMs: record.preparedAtMs,
    dispatches: record.dispatches,
    ...(review === undefined ? {} : { reviewId: review.id, reviewRevision: review.revision }),
  };
}

function effectBody(record: StoredEffectRecord): unknown {
  return {
    state: record.state,
    proposal: {
      kind: record.proposal.kind,
      subject: record.proposal.subject,
      ...(record.proposal.origin === undefined ? {} : { origin: record.proposal.origin }),
      ...(record.proposal.escalation === undefined ? {} : { escalation: record.proposal.escalation }),
      ...(record.proposal.grants === undefined ? {} : { grants: record.proposal.grants }),
      summary: record.proposal.summary,
      inputFingerprint: record.proposal.inputFingerprint,
      ...(record.proposal.reviewRef === undefined ? {} : { reviewRef: record.proposal.reviewRef }),
      ...(record.proposal.approvalTtlMs === undefined ? {} : { approvalTtlMs: record.proposal.approvalTtlMs }),
    },
    decision: record.decision,
    pendingId: record.pendingId,
    dispatches: record.dispatches,
    preparedAtMs: record.preparedAtMs,
  };
}

/**
 * 用现役 ScopedStorage / Host 保存有界 Effect/Pending 快照。
 *
 * 完整提案和回答走 secureBody；元数据只留索引和安全身份/期限。
 * 联合变化走一次 commitBatch。恢复只在这一层解码校验。
 */
export function createStoredPolicy(
  storage: Pick<HostStorage, "get" | "list" | "commitBatch" | "readSecure">,
): StoredPolicy {
  const effectVersions = new Map<string, number>();
  const pendingVersions = new Map<string, number>();
  let writes = Promise.resolve();

  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const run = writes.then(work, work);
    writes = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  return {
    commit(input) {
      return queued(async () => {
        const records: StorageCommitInput[] = [];
        for (const one of input.pendings ?? []) {
          records.push({
            kind: PENDING_KIND,
            id: one.id,
            expectedVersion: pendingVersions.get(one.id) ?? 0,
            metadata: pendingMeta(one.id, one.held),
            secureBody: encode(pendingBody(one.held)),
          });
        }
        for (const one of input.effects ?? []) {
          records.push({
            kind: EFFECT_KIND,
            id: one.id,
            expectedVersion: effectVersions.get(one.id) ?? 0,
            metadata: effectMeta(one),
            secureBody: encode(effectBody(one)),
          });
        }
        if (records.length === 0) {
          return;
        }
        const committed = await storage.commitBatch(records);
        for (const one of committed) {
          if (one.kind === PENDING_KIND) {
            pendingVersions.set(one.id, one.version);
          } else if (one.kind === EFFECT_KIND) {
            effectVersions.set(one.id, one.version);
          }
        }
      });
    },

    async loadAll() {
      const load = async (
        kind: string,
        parse: (body: unknown, meta: Record<string, unknown>, id: string) => unknown,
        versions: Map<string, number>,
      ): Promise<{ records: unknown[]; issue: Error | undefined }> => {
        let listed: readonly StorageRecord[];
        try {
          listed = await listAllOfKind(storage, kind);
        } catch (error) {
          return {
            records: [],
            issue:
              error instanceof Error
                ? error
                : createPrologueError("STORAGE_UNAVAILABLE", "That stored policy source could not be read."),
          };
        }
        const records: unknown[] = [];
        let damaged = false;
        for (const one of listed) {
          if (one.tombstoned) {
            continue;
          }
          versions.set(one.id, one.version);
          let body: unknown;
          try {
            body = one.hasSecureBody ? decode(await storage.readSecure({ kind, id: one.id })) : undefined;
          } catch {
            damaged = true;
            continue;
          }
          let parsed: unknown;
          try {
            parsed = parse(body, one.metadata as Record<string, unknown>, one.id);
          } catch {
            damaged = true;
            continue;
          }
          if (parsed === undefined) {
            damaged = true;
            continue;
          }
          records.push(parsed);
        }
        return {
          records,
          issue: damaged
            ? createPrologueError(
                "STORAGE_RECONCILE_REQUIRED",
                "A stored policy record was unreadable and was not treated as an empty recovery.",
              )
            : undefined,
        };
      };

      const [effects, pendings] = await Promise.all([
        load(EFFECT_KIND, (body, meta, id) => parseStoredEffect(body, meta, id), effectVersions),
        load(PENDING_KIND, (body, meta, id) => pendingFromRecord(body, meta, id), pendingVersions),
      ]);
      return {
        effects: effects.records as StoredEffectRecord[],
        pendings: pendings.records as StoredPendingRecord[],
        effectIssue: effects.issue,
        pendingIssue: pendings.issue,
      };
    },

    readPending(id) {
      return queued(async () => {
        let record: StorageRecord | undefined;
        try {
          record = await storage.get({ kind: PENDING_KIND, id });
        } catch (error) {
          if (isPrologueError(error) && error.code === "STORAGE_RECONCILE_REQUIRED") {
            throw pendingReadDamaged();
          }
          throw pendingReadUnavailable();
        }
        if (record === undefined || record.tombstoned) {
          return undefined;
        }
        let body: unknown;
        try {
          body = record.hasSecureBody
            ? decode(await storage.readSecure({ kind: PENDING_KIND, id }))
            : undefined;
        } catch (error) {
          if (isPrologueError(error) && (error.code === "STORAGE_NOT_FOUND" || error.code === "STORAGE_RECONCILE_REQUIRED")) {
            throw pendingReadDamaged();
          }
          throw pendingReadUnavailable();
        }
        let parsed: StoredPendingRecord | undefined;
        try {
          parsed = pendingFromRecord(body, record.metadata as Record<string, unknown>, id);
        } catch {
          throw pendingReadDamaged();
        }
        if (parsed === undefined) {
          throw pendingReadDamaged();
        }
        return parsed.held;
      });
    },
  };
}
