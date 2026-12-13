import {
  DESTRUCTIVE_DATA_SOURCE_LABEL,
  type Effect,
  type EffectChain,
  type EffectKind,
  type EffectState,
  type PolicyDecision,
  type PolicyRule,
} from "../../effect-policy/core/index.js";
import {
  createPrologueError,
  stableStringify,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";
import { publishBlock } from "./query.js";
import { isDefiniteStatementError, redactDriverError, type DataSourceRegistry, type QueryValue, type SqlDialect } from "./registry.js";
import {
  assertParameterised,
  explainParts,
  extractPostgresAsBodies,
  extractPostgresDynamicSqlBodies,
  leadingVerb,
  skeletonOf,
  withStatementWrites,
  WRITE_VERBS,
} from "./statement.js";

/**
 * 对外部库发出一条会改行的语句。
 *
 * 不拥有：只读查询、副作用链本身、面板上那颗按钮的文案。
 *
 * 这一册的立场是「**没有 SQL 后门**」：改写和写文件、跑命令走**同一条**
 * 副作用门——准备、预览、过门、Host 再检查、派出栅栏、最多一次、回执。
 * 净室笔记里「不学在 tool `execute` 回调里直接跑 SQL 当已经安全」说的
 * 就是它：那条路上没有栅栏，重试一次就是第二遍。
 */

/**
 * 这一句大概是哪一档。
 *
 * **按领头动词分，分不出来就是 `unknown`。** 只看语句级形状，不扫整句里的词：
 * `INSERT … ON CONFLICT DO UPDATE` 领头是 `insert`，就是改行，里面那个 `do` 不算数。
 * 分档是给门用的输入，不是沙箱——真正的边界是那套驱动登记时有没有拿到写能力。
 */
export type MutationShape = "row" | "destructive" | "unknown";

/** 改行那一档贴的标签前缀。破坏性那一档贴的是地板认得的那个。 */
export const ROW_DATA_SOURCE_LABEL = "data-source:mutate:";
/** 分不出档的那一档贴的标签前缀。 */
const UNCLASSIFIED_DATA_SOURCE_LABEL = "data-source:unclassified:";

/**
 * 这一册的默认规则：**改行的问一声**，而且是一条显式询问。
 *
 * 不装它，改行照样按往外送（`external_send`）默认问；装了之后它排在 App 的允许前面——一条通配允许
 * 不会顺手把改别人的数据库也放过去。破坏性那一档不在这儿：它在 `rules.ts` 的地板上，**装不装都拒**。
 */
export const DATA_SOURCE_DEFAULT_RULES: readonly PolicyRule[] = Object.freeze([
  Object.freeze({
    // 这一册自己带的，所以是 `runtime` 来源——不是组织或项目的地板。
    source: "runtime" as const,
    effect: "ask" as const,
    kinds: ["external_send"] as const,
    match: Object.freeze({ what: "other" as const, labelPrefix: ROW_DATA_SOURCE_LABEL }),
    why: "This changes rows in an external database.",
  }),
]);

/**
 * 动结构和权限的那几个。**危险全开也拒**——见 `rules.ts` 的地板。
 *
 * `create` 不在这儿：它不破坏什么。但它也不是改行，所以落到 `unknown`
 * 那一档，照样得问。
 */
const DESTRUCTIVE_VERBS: readonly string[] = [
  "drop", "truncate", "alter", "rename", "grant", "revoke",
  "copy", "do", "call", "pragma", "attach", "detach", "vacuum",
];

/** 带一段以后才执行的语句体的 `CREATE`：事件、规则、触发器、存储过程、函数。 */
const CREATE_WITH_BODY = new Set(["event", "rule", "trigger", "procedure", "function"]);

/** 嵌套 Postgres `AS` 函数体 / `EXECUTE` / `DO` 解析深度上界（超深 fail-closed 判 destructive）。 */
const MAX_POSTGRES_BODY_DEPTH = 8;

interface BodyToken {
  readonly text: string;
  readonly lower: string;
  readonly index: number;
  readonly isWord: boolean;
}

function tokenizeBody(skeleton: string): readonly BodyToken[] {
  const tokens: BodyToken[] = [];
  for (const hit of skeleton.matchAll(/[A-Za-z_][A-Za-z0-9_$]*|:=|<<|>>|""|''|\S/g)) {
    const text = hit[0];
    tokens.push({
      text,
      lower: text.toLowerCase(),
      index: hit.index ?? 0,
      isWord: /^[A-Za-z_]/.test(text),
    });
  }
  return tokens;
}

function skipBalancedGroup(tokens: readonly BodyToken[], openAt: number, open = "(", close = ")"): number {
  let depth = 0;
  for (let i = openAt; i < tokens.length; i += 1) {
    const text = tokens[i]!.text;
    if (text === open) depth += 1;
    else if (text === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const TYPE_MODIFIER_WORDS = new Set(["varying", "precision", "unsigned", "signed", "zerofill", "array"]);

/**
 * 跳过 `CREATE FUNCTION / PROCEDURE` 头部（函数名、参数声明 `(...)`、`RETURNS [TABLE (...)|SETOF|type]` 与函数属性），
 * 只把真正会执行的函数体交给语句扫描器，避免参数/返回列名（如 `call`、`copy`、`grant`）被误判为破坏性语句。
 */
function stripRoutineHeader(tail: string): string {
  const tokens = tokenizeBody(tail);
  let i = 0;
  // 函数/过程名（可能带 schema. 前缀或引号占位 ""），直到参数列表 `(`。
  while (i < tokens.length && tokens[i]!.text !== "(") i += 1;
  if (i >= tokens.length) return tail;
  const closeParams = skipBalancedGroup(tokens, i);
  if (closeParams < 0) return tail;
  i = closeParams + 1;

  while (i < tokens.length) {
    const word = tokens[i]!.lower;
    if (word === "returns") {
      if (
        tokens[i + 1]?.lower === "null" &&
        tokens[i + 2]?.lower === "on" &&
        tokens[i + 3]?.lower === "null" &&
        tokens[i + 4]?.lower === "input"
      ) {
        i += 5;
        continue;
      }
      i += 1;
      if (tokens[i]?.lower === "table" && tokens[i + 1]?.text === "(") {
        const closeTable = skipBalancedGroup(tokens, i + 1);
        if (closeTable < 0) return tail.slice(tokens[i]!.index);
        i = closeTable + 1;
        continue;
      }
      if (tokens[i]?.lower === "setof") i += 1;
      if (i < tokens.length) i += 1;
      while (tokens[i]?.text === "." && i + 1 < tokens.length) i += 2;
      if (tokens[i]?.text === "(") {
        const closeType = skipBalancedGroup(tokens, i);
        if (closeType < 0) return tail.slice(tokens[i]!.index);
        i = closeType + 1;
      }
      while (i < tokens.length) {
        const mod = tokens[i]!.lower;
        if (TYPE_MODIFIER_WORDS.has(mod)) {
          i += 1;
          if (tokens[i]?.text === "(") {
            const closeMod = skipBalancedGroup(tokens, i);
            if (closeMod < 0) break;
            i = closeMod + 1;
          }
          continue;
        }
        if (tokens[i]!.text === "[") {
          const closeBracket = skipBalancedGroup(tokens, i, "[", "]");
          if (closeBracket < 0) break;
          i = closeBracket + 1;
          continue;
        }
        if ((mod === "with" || mod === "without") && tokens[i + 1]?.lower === "time" && tokens[i + 2]?.lower === "zone") {
          i += 3;
          continue;
        }
        if (mod === "character" && tokens[i + 1]?.lower === "set" && i + 2 < tokens.length) {
          i += 3;
          continue;
        }
        if ((mod === "charset" || mod === "collate") && i + 1 < tokens.length) {
          i += 2;
          continue;
        }
        break;
      }
      continue;
    }
    if (word === "language" || word === "cost" || word === "rows" || word === "support") {
      i += Math.min(2, tokens.length - i);
      continue;
    }
    if (
      word === "deterministic" ||
      word === "immutable" ||
      word === "stable" ||
      word === "volatile" ||
      word === "strict" ||
      word === "leakproof" ||
      word === "window"
    ) {
      i += 1;
      continue;
    }
    if (word === "comment") {
      i += tokens[i + 1]?.text === "''" ? 2 : 1;
      continue;
    }
    if (word === "not" && (tokens[i + 1]?.lower === "deterministic" || tokens[i + 1]?.lower === "leakproof")) {
      i += 2;
      continue;
    }
    if (word === "called" && tokens[i + 1]?.lower === "on" && tokens[i + 2]?.lower === "null" && tokens[i + 3]?.lower === "input") {
      i += 4;
      continue;
    }
    if (word === "contains" && tokens[i + 1]?.lower === "sql") {
      i += 2;
      continue;
    }
    if (word === "no" && tokens[i + 1]?.lower === "sql") {
      i += 2;
      continue;
    }
    if ((word === "reads" || word === "modifies") && tokens[i + 1]?.lower === "sql" && tokens[i + 2]?.lower === "data") {
      i += 3;
      continue;
    }
    if (word === "sql" && tokens[i + 1]?.lower === "security" && i + 2 < tokens.length) {
      i += 3;
      continue;
    }
    if ((word === "security" || word === "parallel") && i + 1 < tokens.length) {
      i += 2;
      continue;
    }
    if (word === "as" && tokens[i + 1]?.text === "''") {
      i += 2;
      if (tokens[i]?.text === "," && tokens[i + 1]?.text === "''") i += 2;
      continue;
    }
    break;
  }
  return i >= tokens.length ? "" : tail.slice(tokens[i]!.index);
}

function statementSliceEnd(tokens: readonly BodyToken[], startIndex: number): number {
  let depth = 0;
  for (let j = startIndex; j < tokens.length; j += 1) {
    const text = tokens[j]!.text;
    if (text === "(") depth += 1;
    else if (text === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && text === ";") return tokens[j]!.index;
  }
  return -1;
}

function mergeShape(current: MutationShape, next: MutationShape): MutationShape {
  if (current === "destructive" || next === "destructive") return "destructive";
  if (current === "row" || next === "row") return "row";
  return "unknown";
}

/**
 * 扫描函数/过程体中的可执行语句领头动词：
 * - 只看语句起点（块首、`;`、`BEGIN [ATOMIC]`、控制流 `THEN`/`ELSE`/`LOOP`/`REPEAT`/条件后的 `DO`、`RETURN QUERY`），
 *   因此 `SELECT copy, call, grant`、PL/pgSQL `DECLARE copy INT;`、`copy := 1;`、`CASE WHEN copy THEN call END` 都不会误杀；
 * - 仍严拦可执行 `DROP`/`TRUNCATE`/`CALL`/`COPY`/`GRANT`/`DO` 等破坏性语句、`EXPLAIN ANALYZE`、`WITH` 写 CTE 及全部 DML 写语句。
 */
function scanExecutableBodyShape(bodySkeleton: string, dialect: SqlDialect): MutationShape {
  const tokens = tokenizeBody(bodySkeleton);
  let shape: MutationShape = "unknown";
  let atStatementStart = true;
  let parenDepth = 0;
  let inDeclare = false;
  const blockStack: ("case-expr" | "case-stmt" | "if" | "begin" | "loop" | "exception")[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    const prev = i > 0 ? tokens[i - 1] : undefined;
    const next = tokens[i + 1];

    if (inDeclare) {
      if (tok.text === "(") parenDepth += 1;
      else if (tok.text === ")") parenDepth = Math.max(0, parenDepth - 1);
      else if (parenDepth === 0 && tok.lower === "begin") {
        inDeclare = false;
        blockStack.push("begin");
        atStatementStart = true;
      }
      continue;
    }

    if (tok.text === "(") {
      parenDepth += 1;
      continue;
    }
    if (tok.text === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }
    if (tok.text === ";") {
      if (parenDepth === 0) atStatementStart = true;
      continue;
    }
    if (parenDepth > 0) continue;

    if (atStatementStart && tok.text === "<<") {
      while (i < tokens.length && tokens[i]!.text !== ">>") i += 1;
      continue;
    }
    if (atStatementStart && tok.isWord && next?.text === ":") {
      i += 1;
      continue;
    }

    if (tok.lower === "case" && prev?.lower !== "end") {
      blockStack.push(atStatementStart ? "case-stmt" : "case-expr");
      atStatementStart = false;
      continue;
    }
    if (tok.lower === "end") {
      const top = blockStack[blockStack.length - 1];
      if (top !== undefined) blockStack.pop();
      atStatementStart = false;
      continue;
    }
    if (atStatementStart && tok.lower === "begin") {
      blockStack.push("begin");
      if (next?.lower === "atomic") i += 1;
      atStatementStart = true;
      continue;
    }
    if (atStatementStart && tok.lower === "declare") {
      if (dialect === "postgres") {
        const afterName = tokens[i + 2]?.lower;
        const isCursor =
          afterName === "cursor" ||
          afterName === "binary" ||
          afterName === "insensitive" ||
          afterName === "scroll" ||
          afterName === "no";
        if (!isCursor) {
          inDeclare = true;
          atStatementStart = false;
          continue;
        }
      }
      atStatementStart = false;
      continue;
    }
    if (atStatementStart && tok.lower === "exception") {
      blockStack.push("exception");
      atStatementStart = false;
      continue;
    }
    if (atStatementStart && tok.lower === "if") {
      blockStack.push("if");
      atStatementStart = false;
      continue;
    }
    if (tok.lower === "then" || tok.lower === "else") {
      if (blockStack[blockStack.length - 1] !== "case-expr") {
        atStatementStart = true;
      }
      continue;
    }
    if ((tok.lower === "loop" || tok.lower === "repeat") && prev?.lower !== "end") {
      blockStack.push("loop");
      atStatementStart = true;
      continue;
    }
    if (!atStatementStart && tok.lower === "do") {
      // `WHILE cond DO stmt;` 或 `ON CONFLICT DO UPDATE / DO NOTHING`：后面的词是语句/动作起点，`DO` 本身不是匿名块。
      atStatementStart = true;
      continue;
    }
    if (atStatementStart && tok.lower === "return" && next?.lower === "query") {
      i += 1;
      atStatementStart = true;
      continue;
    }

    if (!atStatementStart || !tok.isWord) continue;

    // PL/pgSQL 变量赋值（如 `copy := 1;`、`call = 'ok';`）不是 SQL 命令动词。
    if (next?.text === ":=" || next?.text === "=") {
      atStatementStart = false;
      continue;
    }

    if (tok.lower === "explain") {
      const end = statementSliceEnd(tokens, i);
      const slice = end < 0 ? bodySkeleton.slice(tok.index) : bodySkeleton.slice(tok.index, end);
      const { executes, inner } = explainParts(slice);
      if (executes && inner !== "") {
        shape = mergeShape(shape, scanExecutableBodyShape(inner, dialect));
        if (shape === "destructive") return "destructive";
      }
      atStatementStart = false;
      continue;
    }

    if (tok.lower === "with") {
      const end = statementSliceEnd(tokens, i);
      const slice = end < 0 ? bodySkeleton.slice(tok.index) : bodySkeleton.slice(tok.index, end);
      if (withStatementWrites(slice)) {
        shape = mergeShape(shape, "row");
      }
      atStatementStart = false;
      continue;
    }

    if (DESTRUCTIVE_VERBS.includes(tok.lower)) {
      return "destructive";
    }
    if (WRITE_VERBS.includes(tok.lower)) {
      shape = mergeShape(shape, "row");
    }
    atStatementStart = false;
  }

  return shape;
}

/**
 * `CREATE [OR REPLACE] [TEMP|TEMPORARY|CONSTRAINT|DEFINER = ...] EVENT|RULE|TRIGGER|PROCEDURE|FUNCTION`
 * 按语句体里最危险的那个动词分：体里有 `DROP` 就是破坏性，有改行动词就是改行。
 * 只在 `CREATE` 紧跟合法修饰符后出现对象种类关键字时才触发——`CREATE TABLE audit (id INT, event TEXT, copy INT)`
 * 里的列名 `event` / `copy` 不会误判。`CREATE FUNCTION / PROCEDURE` 只扫描可执行语句体（跳过参数与返回声明，
 * 避免 `call`/`copy`/`grant` 参数或列名误杀），Postgres 的 `AS $$...$$` / `AS '...'` 函数体及其内部嵌套 `EXECUTE` / `DO`
 * 同样按可执行语句递归扫描。`DO` 在 `ON SCHEDULE … DO …` / `AS ON … DO INSTEAD …` / `ON CONFLICT DO …` 中为语法，不算动词。
 */
function createBodyShape(skeleton: string, statement: string, dialect: SqlDialect): MutationShape | undefined {
  const tokens: { readonly text: string; readonly lower: string; readonly index: number }[] = [];
  for (const hit of skeleton.matchAll(/[A-Za-z0-9_.$%-]+|[=@()]/g)) {
    const text = hit[0];
    tokens.push({ text, lower: text.toLowerCase(), index: hit.index ?? 0 });
  }
  if (tokens[0]?.lower !== "create") return undefined;
  let i = 1;
  while (i < tokens.length) {
    const word = tokens[i]!.lower;
    if (word === "or" && tokens[i + 1]?.lower === "replace") {
      i += 2;
      continue;
    }
    if (word === "temp" || word === "temporary" || word === "constraint") {
      i += 1;
      continue;
    }
    if (word === "definer") {
      i += 1;
      if (tokens[i]?.text === "=") i += 1;
      if (tokens[i]?.lower === "current_user") {
        i += 1;
        if (tokens[i]?.text === "(" && tokens[i + 1]?.text === ")") i += 2;
      } else {
        if (
          i < tokens.length &&
          tokens[i]!.text !== "@" &&
          (!CREATE_WITH_BODY.has(tokens[i]!.lower) || tokens[i + 1]?.text === "@")
        ) {
          i += 1;
        }
        if (tokens[i]?.text === "@") {
          i += 1;
          if (
            i < tokens.length &&
            (!CREATE_WITH_BODY.has(tokens[i]!.lower) || CREATE_WITH_BODY.has(tokens[i + 1]?.lower ?? ""))
          ) {
            i += 1;
          }
        }
      }
      continue;
    }
    break;
  }
  const kindToken = tokens[i];
  if (kindToken === undefined || !CREATE_WITH_BODY.has(kindToken.lower)) return undefined;
  const tail = skeleton.slice(kindToken.index + kindToken.text.length);

  if (kindToken.lower === "function" || kindToken.lower === "procedure") {
    let shape: MutationShape = "unknown";
    const asBodies = dialect === "postgres" ? extractPostgresAsBodies(statement) : [];
    if (asBodies.length === 0) {
      const stripped = stripRoutineHeader(tail);
      if (stripped.trim().length > 0) {
        shape = mergeShape(shape, scanExecutableBodyShape(stripped, dialect));
        if (shape === "destructive") return "destructive";
      }
    }
    if (dialect === "postgres") {
      const seedBodies = asBodies.length > 0 ? asBodies : extractPostgresDynamicSqlBodies(statement);
      const queue: { readonly body: string; readonly depth: number }[] = seedBodies.map((body) => ({ body, depth: 0 }));
      while (queue.length > 0) {
        const current = queue.shift()!;
        let bodySkeleton: string;
        try {
          bodySkeleton = skeletonOf(current.body, dialect);
        } catch {
          bodySkeleton = current.body;
        }
        shape = mergeShape(shape, scanExecutableBodyShape(bodySkeleton, dialect));
        if (shape === "destructive") return "destructive";
        const nested = extractPostgresDynamicSqlBodies(current.body);
        if (nested.length > 0) {
          if (current.depth >= MAX_POSTGRES_BODY_DEPTH) {
            return "destructive";
          }
          for (const inner of nested) {
            queue.push({ body: inner, depth: current.depth + 1 });
          }
        }
      }
    }
    return shape;
  }

  const bodyWords: string[] = (tail.match(/[A-Za-z_][A-Za-z0-9_$]*/g) ?? []).map((word) => word.toLowerCase());
  if (bodyWords.some((word) => word !== "do" && DESTRUCTIVE_VERBS.includes(word))) return "destructive";
  if (bodyWords.some((word) => WRITE_VERBS.includes(word))) return "row";
  return "unknown";
}

function shapeOf(skeleton: string, statement: string, dialect: SqlDialect): MutationShape {
  const first = leadingVerb(skeleton);
  if (DESTRUCTIVE_VERBS.includes(first)) {
    return "destructive";
  }
  if (first === "explain") {
    // `EXPLAIN ANALYZE DELETE …` 真的删：按内句分。不执行的 EXPLAIN 什么都不动。
    const { executes, inner } = explainParts(skeleton);
    return executes && inner !== "" ? shapeOf(inner, statement, dialect) : "unknown";
  }
  if (first === "create") {
    return createBodyShape(skeleton, statement, dialect) ?? "unknown";
  }
  if (WRITE_VERBS.includes(first)) {
    return "row";
  }
  if (first === "with" && withStatementWrites(skeleton)) {
    return "row";
  }
  return "unknown";
}

/**
 * 给人看的安全摘要。**预览不是批准。**
 *
 * 名字比同族那几个（`MutationRequest` / `MutationProposal` / …）长一截，
 * 因为**它撞了**：`artifact` 早就占了 `MutationPreview`，那边说的是
 * 「这份产物改完长什么样」。根出口是一张平表，撞了就得让一个改名——
 * 让的该是新来的这个，而且**里外一个名字**：起别名的话，同一个类型在
 * 模块里叫一个名、在出口叫另一个名，搜代码的人会以为是两样东西。
 */
export interface DataSourceMutationPreview {
  readonly shape: MutationShape;
  /** 大约几行。**驱动估不出来就是 `undefined`**——不编一个数。 */
  readonly estimatedRows: number | undefined;
  /** 动到哪几张表。驱动说的。 */
  readonly tables: readonly string[];
  /**
   * 这一句没有 `where`。
   *
   * **是提醒，不是拦。** 「改整张表」和「改一行」在语句上只差这一个
   * 词，而在人眼里差得远。
   */
  readonly touchesEveryRow: boolean;
  /** 一句话说清改哪、大概多少行、危不危险。**不含连接串，不含参数值。** */
  readonly summary: string;
}

export interface MutationRequest {
  readonly ref: ExactRef<"data-source">;
  readonly fingerprint: string;
  readonly statement: string;
  readonly params: readonly QueryValue[];
  /** 影响上限。**提案上写死**，批准的人看到的就是它。 */
  readonly maxRows: number;
  /** 这次批准活多久。过期的批准不能复活。 */
  readonly approvalTtlMs?: number;
}

export interface MutationProposal {
  /** 链上那一笔。是否允许、询问、拒绝都看它。 */
  readonly effect: Effect;
  readonly decision: PolicyDecision;
  readonly preview: DataSourceMutationPreview;
}

export interface MutationReceipt {
  readonly effectRef: ExactRef<"effect">;
  readonly state: EffectState;
  /** 真的改了几行。没做成或结果未知时是 `undefined`。 */
  readonly rows: number | undefined;
  /**
   * 改的比提案上写的还多。
   *
   * **这一笔已经做了**，不能靠把它标成失败来假装没做——说出来，让人
   * 去对账。
   */
  readonly overshot: boolean;
  /** 带回来的行（`RETURNING` 那一类）。**只给引用**，不给正文。 */
  readonly body: ExactRef<"resource"> | undefined;
  /** 为什么没成。**已脱敏**：不含连接串、账号、内部栈。 */
  readonly why: string | undefined;
}

export interface MutationDeps {
  readonly registry: DataSourceRegistry;
  readonly chain: EffectChain;
  readonly store: Pick<ResourceStore, "stage">;
}

/** 准备一笔改写要落下的东西。派出时要原样再用一遍。 */
interface Prepared {
  readonly effectRef: ExactRef<"effect">;
  readonly request: MutationRequest;
  readonly preview: DataSourceMutationPreview;
}

/** 同一条链上已终态改写记录的留存窗口，防止长会话无限攒内存，同时保留近期重放语义。 */
const MAX_RETAINED_MUTATIONS = 256;

const SETTLED_MUTATION_STATES: ReadonlySet<EffectState> = new Set([
  "completed",
  "failed",
  "denied",
  "cancelled",
]);

/**
 * 准备过的那几笔，按链分账。
 *
 * **落在链上而不是模块级的一张表**：两条链（两次 Run、两个 App）各有
 * 各的账，混在一起的话，A 那条链上的引用能在 B 那条链上派出去。
 */
const prepared = new WeakMap<EffectChain, Map<string, Prepared>>();

function bookOf(chain: EffectChain): Map<string, Prepared> {
  const found = prepared.get(chain);
  if (found !== undefined) {
    return found;
  }
  const fresh = new Map<string, Prepared>();
  prepared.set(chain, fresh);
  return fresh;
}

function pruneBook(book: Map<string, Prepared>, chain: EffectChain): void {
  if (book.size <= MAX_RETAINED_MUTATIONS) return;
  for (const [id, entry] of book) {
    if (book.size <= MAX_RETAINED_MUTATIONS) break;
    const state = chain.get(entry.effectRef)?.state;
    if (state === undefined || SETTLED_MUTATION_STATES.has(state)) {
      book.delete(id);
    }
  }
}

/**
 * 准备一笔改写。
 *
 * **这一步目标库执行次数为零。** 能力、语句形状、结构指纹三关都在
 * 这里过；`explain` 是唯一会碰到库的一下，而它的合同是一行都不许动。
 *
 * 出来的是一份提案加一份预览。**预览不是批准**——批准得等那条门上
 * 的人回答。
 */
export async function prepareMutation(
  deps: MutationDeps,
  request: MutationRequest,
  now: ClockReading,
): Promise<MutationProposal> {
  const source = deps.registry.get(request.ref);
  if (!source.truth.requested.write || !source.truth.effective.write) {
    throw createPrologueError(
      "DATA_SOURCE_CAPABILITY_MISSING",
      "That data source cannot write; nothing was prepared and nothing was sent.",
    );
  }
  const driver = deps.registry.driverFor(request.ref);
  if (typeof driver.mutate !== "function") {
    throw createPrologueError(
      "DATA_SOURCE_CAPABILITY_MISSING",
      "That driver does not implement mutate; nothing was prepared and no other driver was substituted.",
    );
  }
  const frozenRequest: MutationRequest = Object.freeze({
    ...request,
    params: Object.freeze([...request.params]),
  });
  const skeleton = assertParameterised({
    statement: frozenRequest.statement,
    params: frozenRequest.params,
    dialect: source.dialect,
  });
  deps.registry.assertFresh(frozenRequest.ref, frozenRequest.fingerprint);

  const shape = shapeOf(skeleton, frozenRequest.statement, source.dialect);
  const touchesEveryRow = shape === "row" && !/\bwhere\b/i.test(skeleton);
  let estimate: { readonly rows?: number; readonly tables?: readonly string[] } = {};
  if (typeof driver.explain === "function") {
    try {
      estimate = await driver.explain({
        statement: request.statement,
        params: Object.freeze([...request.params]),
        maxRows: request.maxRows,
      });
    } catch {
      /*
       * 估不出来**不挡准备**。
       *
       * 挡了的话，一套没实现 `EXPLAIN` 的驱动就永远改不了库；而预览
       * 上「未知」这三个字本来就是给人看的一条信息。
       */
      estimate = {};
    }
  }
  const rows = estimate.rows;
  const tables = Object.freeze([...(estimate.tables ?? [])]);
  const preview: DataSourceMutationPreview = {
    shape,
    estimatedRows: rows,
    tables,
    touchesEveryRow,
    summary: [
      `${shape === "destructive" ? "Destructive" : shape === "unknown" ? "Unclassified" : "Row"} change on "${source.id}"`,
      tables.length > 0 ? ` (${tables.join(", ")})` : "",
      `; about ${rows === undefined ? "an unknown number of" : String(rows)} row(s)`,
      `, at most ${String(request.maxRows)} allowed`,
      touchesEveryRow ? "; it has no WHERE clause and would touch every row" : "",
      ".",
    ].join(""),
  };

  /*
   * 归档。
   *
   * `destructive` 贴那个前缀，地板会拒；分不出档的按往外送算，默认问——**归不了类的不该被当成安全的**。
   */
  const kind: EffectKind = shape === "destructive" ? "destructive" : "external_send";
  /*
   * 分不出档的另贴一个标签：种类和改行同是往外送，一条只放行改行的规则（挑改行那个前缀）不会顺手
   * 把一句建索引、改表结构也放过去。
   */
  const label =
    shape === "destructive"
      ? `${DESTRUCTIVE_DATA_SOURCE_LABEL}${source.id}`
      : shape === "unknown"
        ? `${UNCLASSIFIED_DATA_SOURCE_LABEL}${source.id}`
        : `${ROW_DATA_SOURCE_LABEL}${source.id}`;
  /*
   * 内容键把**结构指纹**也算进去。
   *
   * 不算的话，一份在旧结构下批过的提案会在结构变了之后被当成同一笔
   * ——而那正是「过期批准不能复活」要挡的。
   */
  const inputFingerprint = `data-source:mutate:${stableStringify([
    source.id,
    frozenRequest.fingerprint,
    frozenRequest.maxRows,
    frozenRequest.statement,
    frozenRequest.params,
  ])}`;
  const effect = await deps.chain.prepare(
    {
      kind,
      subject: { what: "other", label },
      summary: preview.summary,
      inputFingerprint,
      ...(frozenRequest.approvalTtlMs === undefined ? {} : { approvalTtlMs: frozenRequest.approvalTtlMs }),
    },
    now,
  );
  const book = bookOf(deps.chain);
  if (!book.has(effect.ref.id)) {
    book.set(effect.ref.id, { effectRef: Object.freeze({ ...effect.ref }), request: frozenRequest, preview });
  }
  pruneBook(book, deps.chain);
  return { effect, decision: effect.decision, preview };
}

/**
 * 派出这一笔。
 *
 * 栅栏、授权、最多一次都由链管；这一侧只负责**执行前再核一遍库那边的
 * 事实**，以及把驱动的回值翻译成链认识的三种结局。
 *
 * **驱动抛出去默认进对账，不当失败**——只有改行那一档（`shape === "row"`）抛出
 * 库确知一行没动的错（`isDefiniteStatementError`，按方言）才算明确失败；分不出档的
 * （`EXECUTE` 这类）抛什么都是结果未知。`CALL` / `DO` 归破坏性那一档，地板拒，到不了驱动。把断线判成「没做成」的话，
 * 下一个人会重试，而那一次可能是第二遍。
 */
export async function runMutation(
  deps: MutationDeps,
  effectRef: ExactRef<"effect">,
): Promise<MutationReceipt> {
  const held = bookOf(deps.chain).get(effectRef.id);
  if (held === undefined) {
    throw createPrologueError(
      "DATA_SOURCE_NOT_FOUND",
      "That effect was not prepared as a data-source mutation by this chain.",
    );
  }
  const { request, preview } = held;
  let done: { readonly rows: number; readonly bodyRef: ExactRef<"resource"> | undefined; readonly publishWhy?: string } | undefined;
  let rejected: string | undefined;

  try {
    const receipt = await deps.chain.dispatch(effectRef, {
      recheck: (): boolean => {
        /*
         * **执行前再问一次库那边的事实。**
         *
         * 准备和批准之间人可能去改了表，驱动也可能被换掉。任何一样
         * 对不上就不执行——链会把它标成失败，执行次数为零。
         */
        try {
          const source = deps.registry.get(request.ref);
          if (!source.truth.requested.write || !source.truth.effective.write) {
            return false;
          }
          const driver = deps.registry.driverFor(request.ref);
          if (typeof driver.mutate !== "function") {
            return false;
          }
          deps.registry.assertFresh(request.ref, request.fingerprint);
        } catch {
          return false;
        }
        return true;
      },
      run: async (): Promise<void> => {
        const mutate = deps.registry.driverFor(request.ref).mutate;
        const dialect = deps.registry.get(request.ref).dialect;
        if (mutate === undefined) {
          throw createPrologueError(
            "DATA_SOURCE_CAPABILITY_MISSING",
            "That driver no longer implements mutate; nothing was executed.",
          );
        }
        let effect;
        try {
          effect = await mutate({
            statement: request.statement,
            params: Object.freeze([...request.params]),
            maxRows: request.maxRows,
          });
        } catch (error) {
          if (preview.shape === "row" && isDefiniteStatementError(error, dialect)) {
            // 改行那一档，库确知这一句一行没动（按方言认的 SQLSTATE）：明确失败，不进对账。
            // 分不出档的（`EXECUTE` 等）可能先提交了一半再报错，抛什么都是结果未知。
            rejected = redactDriverError(error);
            throw createPrologueError("DATA_SOURCE_MUTATE_FAILED", rejected);
          }
          // 断线、超时、认不出的错：**结果未知**，进对账，不自动重放。
          const safeDetail = redactDriverError(error);
          throw createPrologueError(
            "EFFECT_RECONCILE_REQUIRED",
            `That mutation's outcome is unknown: ${safeDetail}`,
          );
        }
        if (effect.state === "rejected") {
          rejected = redactDriverError(effect.why);
          throw createPrologueError("DATA_SOURCE_MUTATE_FAILED", rejected);
        }
        let body: ExactRef<"resource"> | undefined;
        let publishWhy: string | undefined;
        if (effect.returned !== undefined) {
          try {
            body = publishBlock(deps.store, `mutation ${effectRef.id} returned`, effect.returned).ref;
          } catch (error) {
            /*
             * 改写已经提交成功，不能因为结果块发布失败推进 `reconcile-required`（底线 #3：已知提交不是结果未知，
             * 不该锁住整棵会话树）。如实返回已提交行数，并把脱敏后的发布失败说明留在 `why` 里。
             */
            publishWhy = `The database mutation succeeded, but publishing its returned rows failed: ${redactDriverError(error)}`;
          }
        }
        done = { rows: effect.rows, bodyRef: body, ...(publishWhy === undefined ? {} : { publishWhy }) };
      },
    });
    pruneBook(bookOf(deps.chain), deps.chain);
    return {
      effectRef,
      state: receipt.state,
      rows: done?.rows,
      // 驱动改的比提案上写的还多。**已经做了**，只能说出来。
      overshot: done !== undefined && done.rows > request.maxRows,
      body: done?.bodyRef,
      why: done?.publishWhy,
    };
  } catch (error) {
    /*
     * 状态**从链上读**，不在这里推。
     *
     * 「结果未知」和「明确失败」的区别只有链知道（它看的是抛出来那个
     * 码），而这两者差的是「能不能再来一次」。
     */
    const after = deps.chain.get(effectRef);
    pruneBook(bookOf(deps.chain), deps.chain);
    return {
      effectRef,
      state: after?.state ?? "failed",
      rows: done?.rows,
      overshot: done !== undefined && done.rows > request.maxRows,
      body: done?.bodyRef,
      why: rejected ?? done?.publishWhy ?? redactDriverError(error),
    };
  }
}
