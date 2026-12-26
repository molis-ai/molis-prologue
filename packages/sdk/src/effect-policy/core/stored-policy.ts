import {
  createPrologueError,
  isPrologueError,
  validateExactRef,
  type ExactRef,
} from "../../kernel/core/index.js";
import { fingerprintDigestOf, matchesStoredFingerprint } from "./stored-policy-metadata.js";
import {
  listAllOfKind,
  readCommittedRecord,
  normalizeSandboxGrants,
  type HostStorage,
  type SandboxGrants,
  type StorageCommitInput,
  type StorageRecord,
} from "../../host/core/index.js";
import {
  decisionReasonOf,
  decisionViaOf,
  effectKindOf,
  type EffectKind,
  type PolicyDecision,
  type PolicyOutcome,
  type PolicySubject,
  type RuleSource,
} from "./rules.js";
import type { EffectOrigin } from "./pending-state.js";
import type { EffectPermission } from "./permission-port.js";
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
  matchesFrozenQuestions,
  isPendingQuestionType,
  type PendingReference,
  type QuestionnaireValue,
} from "./questionnaire.js";

import type { StoredEffectState, StoredEffectProposal, StoredEffectRecord, StoredPendingRecord, StoredPolicy, UnreadablePolicyRow } from "./stored-policy-types.js";
export type { StoredEffectRecord, StoredPolicy, UnreadablePolicyRow } from "./stored-policy-types.js";

const EFFECT_KIND = "effects";
const PENDING_KIND = "pendings";
const PENDING_FORMAT = 1;
// Dispatch addresses are App-scoped. An older address cannot prove a write never happened.
const EFFECT_FORMAT = 2;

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

/**
 * 读回归属。**严格**，和收的时候是同一个判据（`freezeOrigin`）：有一栏在、却读不成，整个归属算读不成（调用方
 * 据此把这笔记录当损坏）；一栏都不在才是「没有归属」。后加的三栏不在 = 没有那条归属，不补、不猜。
 */
function parseOrigin(value: unknown): EffectOrigin | undefined {
  try {
    return freezeOrigin(value);
  } catch {
    // 读不成就是读不成：由调用方按损坏记录处理。
    return undefined;
  }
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
    const mode = row.executionMode;
    if (mode !== undefined && mode !== "foreground" && mode !== "background" && mode !== "outliving" && mode !== "interactive") return undefined;
    if (row.afterWrite !== undefined) {
      const check = asRecord(row.afterWrite);
      const rootRef = parseExactRef(check?.rootRef, "authorized-root");
      const path = asString(check?.path);
      const cwd = asString(check?.cwd);
      const timeoutMs = asFinite(check?.timeoutMs);
      if (mode !== "foreground" || !executable || !argv || !rootRef || !path || !cwd || !timeoutMs ||
          !Number.isInteger(timeoutMs) || timeoutMs < 1) return undefined;
      return { what: "command", executable, argv, executionMode: mode, afterWrite: { rootRef, path, cwd, timeoutMs } };
    }
    return executable === undefined || argv === undefined
      ? undefined
      : { what: "command", executable, argv, ...(mode && { executionMode: mode }) };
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
  return typeof value === "string" ? effectKindOf(value) : undefined;
}

function parseEffectState(value: unknown): StoredEffectState | undefined {
  return typeof value === "string" && (EFFECT_STATES as readonly string[]).includes(value)
    ? (value as StoredEffectState)
    : undefined;
}

function parseDecision(value: unknown): PolicyDecision | undefined {
  const row = asRecord(value);
  const outcome = asString(row?.outcome);
  const reason = decisionReasonOf(row?.reason);
  if (row === undefined || outcome === undefined || reason === undefined || !(OUTCOMES as readonly string[]).includes(outcome)) {
    return undefined;
  }
  const via = decisionViaOf(row.via);
  // App 的授权编号只是一句关联：读不成就丢掉，照样读得回这笔结论。
  const grantId = asString(row.grantId);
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
    reason,
    ...(via === undefined ? {} : { via }),
    ...(why === undefined ? {} : { why }),
    ...(source === undefined ? {} : { source: source as RuleSource }),
    ...(grantId === undefined ? {} : { grantId }),
  };
}

export function parseProposal(value: unknown): StoredEffectProposal | undefined {
  const row = asRecord(value);
  if (row === undefined) {
    return undefined;
  }
  const kind = parseEffectKind(row.kind);
  if (row.executor !== undefined && row.executor !== "app") return undefined;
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
  if (subject.what === "command" && subject.afterWrite &&
      (kind !== "exec" || row.executor === "app" || escalation !== undefined || grants !== undefined)) return undefined;
  const ttlRaw = row.approvalTtlMs === null ? undefined : row.approvalTtlMs; // 旧版把 Infinity 写成 null：读成没有期限
  const approvalTtlMs = ttlRaw === undefined ? undefined : asFinite(ttlRaw);
  if (ttlRaw !== undefined && approvalTtlMs === undefined) return undefined;
  const uiProposal = parseUiProposal(row.uiProposal);
  return {
    kind,
    subject,
    ...(row.executor === "app" && { executor: "app" as const }),
    origin,
    escalation,
    grants,
    summary,
    inputFingerprint,
    reviewRef,
    approvalTtlMs,
    ...(uiProposal === undefined ? {} : { uiProposal }),
  };
}

function parseUiProposal(value: unknown): import("./stored-policy-types.js").UiProposalSnapshot | undefined {
  const row = asRecord(value);
  if (row === undefined) return undefined;
  if (row.surface !== "browser" && row.surface !== "desktop") return undefined;
  const action = asRecord(row.action);
  if (action === undefined) return undefined;
  const irreversible = typeof row.irreversible === "string" ? row.irreversible : undefined;
  try {
    return Object.freeze({
      surface: row.surface,
      action: Object.freeze(structuredClone(action)),
      ...(irreversible === undefined ? {} : { irreversible }),
    });
  } catch {
    return undefined;
  }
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
    // 题目落盘前按当时生效的上界核过；读回来只再核形状，核不过就是整条记录不可用。数量与长度不再按现在的
    // 上界拒：App 之后调小了 `config.tool.questionnaire`，已经开着的那几问也得读得回来。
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
    ["maxOtherChars", asNatural],
    ["maxReferenceChars", asNatural],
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
  if (row === undefined || meta.format !== PENDING_FORMAT) {
    return undefined;
  }
  const kind = isPendingKind(row.kind) ? row.kind : undefined;
  const state = isPendingState(row.state) ? row.state : undefined;
  const why = asString(row.why);
  const options = parseOptions(row.options);
  const questions = parseQuestions(row.questions);
  const expiresRaw = row.expiresAtMs; // 期限两栏同在（有限 TTL）或同缺（永不过期）；在却读不成是坏记录
  const deadlineRaw = meta.deadlineWallMs ?? row.deadlineWallMs;
  const expiresAtMs = expiresRaw === undefined ? undefined : asFinite(expiresRaw);
  const deadlineWallMs = deadlineRaw === undefined ? undefined : asFinite(deadlineRaw);
  const preparedAtMs = asFinite(meta.preparedAtMs ?? row.preparedAtMs);
  if (
    kind === undefined ||
    state === undefined ||
    why === undefined ||
    options === undefined ||
    questions === undefined ||
    (expiresRaw !== undefined && expiresAtMs === undefined) || (deadlineRaw !== undefined && deadlineWallMs === undefined) ||
    (expiresAtMs === undefined) !== (deadlineWallMs === undefined) ||
    preparedAtMs === undefined
  ) {
    return undefined;
  }
  const effectRef = parseEffectRef(row.effectRef);
  if (row.effectRef !== undefined && effectRef === undefined) {
    return undefined;
  }
  const origin = parseOrigin(row.origin ?? { session: meta.session, run: meta.run, character: meta.character });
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
  // Preserve an ended question with a damaged answer, but never project it as a valid reply.
  const single = state === "settled" && row.picked === undefined;
  const value = single && (
    (kind === "text" && typeof row.value === "string") ||
    (kind === "confirmation" && typeof row.value === "boolean") ||
    (kind === "single-choice" && typeof row.value === "string" && options.some(one => one.label === row.value))
  ) ? row.value : undefined;
  const answers = state === "settled" && kind === "questionnaire" && row.value === undefined ? parsePicked(row.picked) : undefined;
  const picked = answers && matchesFrozenQuestions(questions, answers) ? answers : undefined;
  const information = row.purpose === "information" && (kind === "text" || kind === "questionnaire") && !effectRef;
  const parent = row.questionParent;
  let questionParent: HeldPending["questionParent"];
  if (information) {
    if (!parent || typeof parent !== "object" || !("session" in parent) || typeof parent.session !== "string" || !parent.session
      || !("generation" in parent) || typeof parent.generation !== "number" || !Number.isSafeInteger(parent.generation)) return undefined;
    questionParent = Object.freeze({ session: parent.session, generation: parent.generation });
  }
  const by = row.answeredBy;
  // Damaged provenance must never turn a peer's words into the person's input.
  let answeredBy: HeldPending["answeredBy"];
  if (by !== undefined) {
    if (!information || state !== "settled" || !by || typeof by !== "object"
      || !("kind" in by) || by.kind !== "parent" || !("session" in by) || typeof by.session !== "string" || by.session !== questionParent?.session
      || !("run" in by) || typeof by.run !== "string" || !by.run || !("basis" in by) || typeof by.basis !== "string" || !by.basis.trim()) return undefined;
    answeredBy = Object.freeze({ kind: "parent", session: by.session, run: by.run, basis: by.basis });
  }
  return {
    kind,
    state,
    ...(questionParent && { purpose: "information" as const, questionParent }),
    ...(answeredBy && { answeredBy }),
    why,
    options,
    questions,
    effectRef,
    origin,
    ...(about === undefined ? {} : { about }),
    ...(expiresAtMs === undefined || deadlineWallMs === undefined ? {} : { expiresAtMs, deadlineWallMs }),
    preparedAtMs,
    adjusted,
    ...(value === undefined ? {} : { value }),
    ...(picked === undefined ? {} : { picked }),
  };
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
    const indexes = row.indexes;
    if (indexes !== undefined && (!Array.isArray(indexes) || !indexes.every(index => asNatural(index) !== undefined))) return undefined;
    picked.push(
      Object.freeze({
        question,
        labels,
        other,
        ...(id === undefined ? {} : { id }),
        ...(indexes === undefined ? {} : { indexes: Object.freeze(indexes as number[]) }),
        ...(type === undefined ? {} : { type }),
        ...(value === undefined ? {} : { value: value.value }),
      }),
    );
  }
  return Object.freeze(picked);
}

function parseStoredEffect(body: unknown, meta: Record<string, unknown>, id: string): StoredEffectRecord | undefined {
  const row = asRecord(body);
  if (row === undefined || meta.format !== EFFECT_FORMAT) {
    return undefined;
  }
  const state = parseEffectState(meta.state ?? row.state);
  const proposal = parseProposal(row.proposal);
  const decision = parseDecision(row.decision);
  const dispatches = asNatural(meta.dispatches ?? row.dispatches);
  const preparedAtMs = asFinite(meta.preparedAtMs ?? row.preparedAtMs);
  // 元数据只留指纹摘要；旧记录可能还有明文 `fingerprint`，读时照收一次。
  const fingerprintMatches = matchesStoredFingerprint(meta, proposal?.inputFingerprint);
  if (
    state === undefined ||
    proposal === undefined ||
    decision === undefined ||
    dispatches === undefined ||
    preparedAtMs === undefined ||
    !fingerprintMatches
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
    // 身份与授权编号只是关联：读不成就当没有（「记住」退化为只批一次、问 App 按「问人」），照样读得回这一笔。
    permission: parsePermission(row.permission),
    grantId: asString(row.grantId),
    ...(parseConfirmation(row.confirmedBy) === undefined ? {} : { confirmedBy: parseConfirmation(row.confirmedBy) }),
    ...(row.deniedBy === "person" || row.deniedBy === "policy" ? { deniedBy: row.deniedBy } : {}),
  };
}

/** 读回「确认已经发生」的那一笔标记。认不出就当没有——这一笔的状态照样读得回。 */
function parseConfirmation(value: unknown): import("./chain.js").EffectConfirmation | undefined {
  const row = asRecord(value);
  if (row === undefined || (row.by !== "person" && row.by !== "app")) return undefined;
  const why = asString(row.why);
  return { by: row.by, ...(why === undefined ? {} : { why }) };
}

function parsePermission(value: unknown): EffectPermission | undefined {
  const row = asRecord(value);
  const identity = asRecord(row?.identity);
  const scope = asString(identity?.scope);
  const principal = asString(identity?.principal);
  if (scope === undefined || principal === undefined) return undefined;
  const rootId = asString(row?.rootId);
  return { identity: { scope, principal }, ...(rootId === undefined ? {} : { rootId }) };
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

function decodePolicyRow(record: StorageRecord, bytes: Uint8Array | undefined,
  parse: (body: unknown, meta: Record<string, unknown>, id: string) => unknown) {
  try { return parse(bytes && decode(bytes), record.metadata as Record<string, unknown>, record.id); }
  catch { return undefined; }
  finally { bytes?.fill(0); }
}

function pendingMeta(_id: string, held: HeldPending): Record<string, unknown> {
  return {
    format: PENDING_FORMAT,
    state: held.state,
    kind: held.kind,
    effectId: held.effectRef?.id,
    session: held.origin?.session,
    run: held.origin?.run,
    character: held.origin?.character,
    preparedAtMs: held.preparedAtMs,
    ...(held.deadlineWallMs === undefined ? {} : { deadlineWallMs: held.deadlineWallMs }),
  };
}

function pendingReadUnavailable(): Error {
  return createPrologueError("STORAGE_UNAVAILABLE", "That stored pending could not be read.");
}

export function pendingReadDamaged(): Error {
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
    ...(held.purpose && { purpose: held.purpose }),
    ...(held.questionParent && { questionParent: held.questionParent }),
    ...(held.answeredBy && { answeredBy: held.answeredBy }),
    effectRef: held.effectRef,
    origin: held.origin,
    ...(held.about === undefined ? {} : { about: held.about }),
    ...(held.expiresAtMs === undefined ? {} : { expiresAtMs: held.expiresAtMs }),
    ...(held.deadlineWallMs === undefined ? {} : { deadlineWallMs: held.deadlineWallMs }),
    preparedAtMs: held.preparedAtMs,
    ...(held.adjusted === undefined ? {} : { adjusted: held.adjusted }),
    ...(held.value === undefined ? {} : { value: held.value }),
    ...(held.picked === undefined ? {} : { picked: held.picked }),
  };
}

function effectMeta(record: StoredEffectRecord): Record<string, unknown> {
  const review = record.proposal.reviewRef;
  return {
    format: EFFECT_FORMAT,
    state: record.state,
    kind: record.proposal.kind,
    fingerprintDigest: fingerprintDigestOf(record.proposal.inputFingerprint),
    pendingId: record.pendingId,
    session: record.proposal.origin?.session,
    run: record.proposal.origin?.run,
    character: record.proposal.origin?.character,
    preparedAtMs: record.preparedAtMs,
    dispatches: record.dispatches,
    ...(review === undefined ? {} : { reviewId: review.id, reviewRevision: review.revision }),
  };
}

function effectBody(record: StoredEffectRecord): unknown {
  return {
    state: record.state,
    // The chain already selected the durable fields. JSON omits absent optionals.
    proposal: record.proposal,
    decision: record.decision,
    pendingId: record.pendingId,
    dispatches: record.dispatches,
    preparedAtMs: record.preparedAtMs,
    ...(record.permission === undefined ? {} : { permission: record.permission }),
    ...(record.grantId === undefined ? {} : { grantId: record.grantId }),
    ...(record.confirmedBy === undefined ? {} : { confirmedBy: record.confirmedBy }),
    ...(record.deniedBy === undefined ? {} : { deniedBy: record.deniedBy }),
  };
}

/** 一条坏行在元数据里还读得出的那几样（元数据本身不像样就只剩编号和版本）。 */
function unreadableRow(kind: "effect" | "pending", record: StorageRecord): UnreadablePolicyRow {
  const meta = asRecord(record.metadata);
  const text = (value: unknown): string | undefined => typeof value === "string" && value.length > 0 ? value : undefined;
  const session = text(meta?.session);
  const run = text(meta?.run);
  const state = text(meta?.state);
  const effectKind = kind === "effect" ? text(meta?.kind) : undefined;
  const dispatches = asNatural(meta?.dispatches);
  const fingerprintDigest = kind === "effect" ? text(meta?.fingerprintDigest) : undefined;
  return {
    kind,
    id: record.id,
    version: record.version,
    ...(session === undefined ? {} : { session }),
    ...(run === undefined ? {} : { run }),
    ...(state === undefined ? {} : { state }),
    ...(effectKind === undefined ? {} : { effectKind }),
    ...(dispatches === undefined ? {} : { dispatches }),
    ...(fingerprintDigest === undefined ? {} : { fingerprintDigest }),
  };
}

async function readStoredPending(storage: Pick<HostStorage, "get" | "readSecure">, id: string): Promise<HeldPending | undefined> {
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
}

/**
 * 用现役 ScopedStorage / Host 保存有界 Effect/Pending 快照。
 * 完整提案和回答走 secureBody；元数据只留索引和安全身份/期限。
 * 联合变化走一次 commitBatch。恢复只在这一层解码校验。
 */
export function createStoredPolicy(
  storage: Pick<HostStorage, "get" | "list" | "commitBatch" | "readSecure"> & Partial<Pick<HostStorage, "remove" | "purge">>,
  guarded?: NonNullable<HostStorage["commitGuarded"]>,
): StoredPolicy & {
  compareUnknown(effect: ExactRef<"effect">, run: string, fingerprint: string): Promise<StorageCommitInput>;
} {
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
    async compareUnknown(effect, run, fingerprint) {
      // Pin the version behind the live proposal. Never adopt another writer's revision or rewrite the effect.
      const id = effect.id;
      const expectedVersion = effectVersions.get(id);
      const row = await storage.get({ kind: EFFECT_KIND, id });
      if (!row || row.tombstoned || row.version !== expectedVersion ||
          row.metadata.state !== "reconcile-required" || row.metadata.dispatches !== 1 ||
          row.metadata.run !== run || !matchesStoredFingerprint(row.metadata, fingerprint)) {
        throw createPrologueError("SESSION_HANDOFF_BUSY", "The original write is no longer pending at the inspected revision.");
      }
      return { kind: EFFECT_KIND, id, expectedVersion, batchAction: "compare", metadata: {} };
    },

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
        const { beforeCommit } = input;
        let started = false;
        const before = () => { beforeCommit?.(); started = true; };
        let committed: readonly StorageRecord[];
        try {
          if (beforeCommit && guarded) committed = await guarded(records, before);
          else { before(); committed = await storage.commitBatch(records); }
        } catch (error) {
          // A lost receipt can strand a live waiter. Confirm only this exact batch, never reissue it.
          const answer = !input.effects?.length && input.pendings?.length === 1 && input.pendings[0]?.held;
          const settled = answer && answer.state === "settled" && (answer.kind === "text" || answer.kind === "questionnaire");
          const action = input.effects?.some(one => one.proposal.executor === "app" || one.proposal.reviewRef !== undefined);
          if (!started || !(settled || action) ||
            (isPrologueError(error) && error.code === "STORAGE_CONFLICT")) throw error;
          const verified: StorageRecord[] = [];
          for (const record of records) {
            const row = await readCommittedRecord(storage, record).catch(() => undefined);
            if (!row) throw error;
            verified.push(row);
          }
          committed = verified;
        }
        for (const one of committed) {
          if (one.kind === PENDING_KIND) {
            pendingVersions.set(one.id, one.version);
          } else if (one.kind === EFFECT_KIND) {
            effectVersions.set(one.id, one.version);
          }
        }
      });
    },

    refreshEffectVersion(id, dispatches) {
      return queued(async () => {
        const record = await storage.get({ kind: EFFECT_KIND, id });
        const meta = record?.metadata as Record<string, unknown> | undefined;
        if (record === undefined || record.tombstoned || meta?.state !== "dispatching" || meta.dispatches !== dispatches) {
          return false;
        }
        effectVersions.set(id, record.version);
        return true;
      });
    },

    loadAll(options) {
      return queued(async () => {
        const load = async (
          kind: string,
          parse: (body: unknown, meta: Record<string, unknown>, id: string) => unknown,
          versions: Map<string, number>,
        ): Promise<{ records: unknown[]; issue: Error | undefined; unreadable: UnreadablePolicyRow[] }> => {
          const rowKind = kind === EFFECT_KIND ? "effect" : "pending";
          const unreadable: UnreadablePolicyRow[] = [];
          let listed: readonly StorageRecord[];
          try {
            const ids = kind === EFFECT_KIND ? options?.select?.effects : options?.select?.pendings;
            const damaged = (id: string): void => { unreadable.push({ kind: rowKind, id }); };
            if (ids === undefined) {
              listed = await listAllOfKind(storage, kind, damaged);
            } else {
              const matches: StorageRecord[] = [];
              for (const id of ids) {
                try {
                  const row = await storage.get({ kind, id });
                  if (!row || row.tombstoned) damaged(id);
                  else matches.push(row);
                } catch (error) {
                  if (!isPrologueError(error) || error.code !== "STORAGE_RECONCILE_REQUIRED") throw error;
                  damaged(id);
                }
              }
              listed = matches;
            }
          } catch (error) {
            return {
              records: [],
              issue:
                error instanceof Error
                  ? error
                  : createPrologueError("STORAGE_UNAVAILABLE", "That stored policy source could not be read."),
              unreadable: [],
            };
          }
          const records: unknown[] = [];
          // 一条坏行单独跳过、记下它是哪一条（元数据里读得出的归属与状态一并带上），其余照常读回。
          const skip = (one: StorageRecord): void => {
            unreadable.push(unreadableRow(rowKind, one));
          };
          /*
           * 正文读不出分两种：这一条坏了（解不开、认证对不上），和这一处读不了（存储不可用、钥匙暂时拿不到）。后一种不是
           * 哪一条的事——把健康的记录标成坏行会让它整棵树停写，App 清掉时还会墓碑一条好记录——按整种读不出交回。钥匙解不开
           * 先在这一次里重读一遍。只有 Host 明确指出认证失败且同类有可读正文，才单独隔离。
           * 一条都没解开（包括只有这一条）就分不清，整本按读不出算，但这几条照样带编号列出来：App 清掉它们就是出口。
           */
          let opened = 0;
          let firstKeyError: unknown;
          const refused: StorageRecord[] = [];
          const readBody = async (one: StorageRecord): Promise<Uint8Array | "refused" | "damaged" | { readonly issue: unknown }> => {
            for (let attempt = 0; ; attempt += 1) {
              try {
                return await storage.readSecure({ kind, id: one.id });
              } catch (error) {
                if (isPrologueError(error) && error.code === "STORAGE_RECONCILE_REQUIRED") return "damaged";
                if (!isPrologueError(error) || error.code !== "STORAGE_ENCRYPTION_UNAVAILABLE") return { issue: error };
                firstKeyError ??= error;
                if (attempt >= 1) return error.bodyRejected ? "refused" : { issue: error };
              }
            }
          };
          for (const one of listed) {
            if (one.tombstoned) continue;
            let bytes: Uint8Array | undefined;
            if (one.hasSecureBody) {
              const read = await readBody(one);
              if (read === "damaged") {
                skip(one);
                continue;
              }
              if (read === "refused") {
                refused.push(one);
                continue;
              }
              if (!(read instanceof Uint8Array)) {
                return { records: [], issue: read.issue instanceof Error ? read.issue
                  : createPrologueError("STORAGE_UNAVAILABLE", "That stored policy source could not be read."), unreadable: [] };
              }
              opened += 1;
              bytes = read;
            }
            const parsed = decodePolicyRow(one, bytes, parse);
            if (parsed === undefined) {
              skip(one);
              continue;
            }
            records.push(parsed);
            if (!options?.observeOnly) versions.set(one.id, one.version);
          }
          if (refused.length > 0 && opened === 0) {
            return { records: [], issue: firstKeyError instanceof Error ? firstKeyError
              : createPrologueError("STORAGE_UNAVAILABLE", "That stored policy source could not be read."),
              unreadable: [...unreadable, ...refused.map((one) => ({ ...unreadableRow(rowKind, one), whole: true as const }))] };
          }
          for (const one of refused) skip(one);
          return { records, issue: undefined, unreadable };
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
          unreadable: [...effects.unreadable, ...pendings.unreadable],
        };
      });
    },

    clearUnreadable(row) {
      return queued(async () => {
        const kind = row.kind === "effect" ? EFFECT_KIND : PENDING_KIND;
        const versions = row.kind === "effect" ? effectVersions : pendingVersions;
        if (row.version === undefined) {
          // Only the transaction that removes the envelope may decide it is still damaged.
          if (!storage.purge) throw createPrologueError("STORAGE_UNAVAILABLE", "The Host cannot remove that unreadable record.");
          await storage.purge({ kind, id: row.id });
        } else {
          if (!storage.remove) throw createPrologueError("STORAGE_UNAVAILABLE", "The Host cannot remove that version.");
          const key = { kind, id: row.id };
          const current = await storage.get(key);
          if (current && !current.tombstoned) {
            if (current.version !== row.version) throw createPrologueError("STORAGE_CONFLICT", "The record changed before it could be cleared.");
            let bytes: Uint8Array | undefined;
            try {
              if (current.hasSecureBody) bytes = await storage.readSecure(key);
            } catch (error) {
              if (!isPrologueError(error) || !(error.code === "STORAGE_ENCRYPTION_UNAVAILABLE" && error.bodyRejected ||
                  error.code === "STORAGE_RECONCILE_REQUIRED" || error.code === "STORAGE_NOT_FOUND")) throw error;
            }
            const parse = row.kind === "effect" ? parseStoredEffect : pendingFromRecord;
            const readable = decodePolicyRow(current, bytes, parse);
            if (readable !== undefined) throw createPrologueError("STORAGE_CONFLICT", "The stored record is readable again. Reopen to recover it.");
          }
          try {
            await storage.remove({ kind, id: row.id, expectedVersion: row.version });
          } catch (error) {
            // 已经没了（别处清过）就算清掉；别的照实交回。
            if (!(isPrologueError(error) && error.code === "STORAGE_NOT_FOUND")) throw error;
          }
        }
        versions.delete(row.id);
      });
    },

    readPending: (id) => queued(() => readStoredPending(storage, id)),
  };
}
