import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { describeSandboxGrants, type SandboxGrants } from "../../host/core/index.js";
import { hitsHardSensitive } from "../../context/core/index.js";
import type { Posture } from "./posture.js";
import { DEFAULT_APPROVAL, type ApprovalStance } from "./approval-policy.js";
import { basename, globMatches, isDestructiveCommand, pathSegments as normalizePathSegments } from "./match-helpers.js";
import { normalizeRuleScope, standingCoversUpload, surfaceRememberMatch } from "./surface-scope.js";
import { candidateRule, type PermissionAnswer } from "./permission-port.js";

/**
 * 规则来源分层。**地板只能加严**：组织和项目下发的拒绝，
 * 用户规则加不回来。
 */
export type RuleSource = "org" | "project" | "user" | "runtime";

/** 越靠前的地板越硬。用户规则可以**增**硬拒绝，不可以**减**地板。 */
const FLOOR_ORDER: readonly RuleSource[] = ["org", "project"];

/**
 * 规则说什么。只有三种：拒、问、放。
 *
 * 两样旧档位换成了规则上的标记，不再是第四、第五种结论：
 *
 * - `floor: true`：**地板**。拒绝时谁也盖不过（人批过的也不行）；询问时人记住的批准免不掉它。
 *   组织和项目来源的规则天生就是地板。
 * - `standing: true`（只对 `allow`）：**人批过、要求以后别再问的那一条**。它排在所有「再问一次」
 *   前面（地板询问除外），但仍盖不过任何一档拒绝——人能免掉的只是被问，不是被拦。
 */
export type RuleEffect = "deny" | "allow" | "ask";

/**
 * 一笔动作要归的类。和 Molis Work 的 `EffectClass` 同一套五档。
 *
 * - `read`：只读。同一作用域里默认放行。
 * - `local_write`：改这台机器上授权根里的东西。默认放行（`ask-all` 档才问）。
 * - `exec`：跑命令。跟审批档走。
 * - `external_send`：往外送、改外部的世界。默认问。
 * - `destructive`：删外部数据、强推这一类收不回的。默认问。
 *
 * **归不了类的按 `external_send` 算**（见 `effectKindOf`）：不能当只读放行。
 */
export type EffectKind = "read" | "local_write" | "exec" | "external_send" | "destructive";

export const EFFECT_KINDS: readonly EffectKind[] = Object.freeze(["read", "local_write", "exec", "external_send", "destructive"]);

/**
 * 读回来的种类：五档原样，认不得的一律按往外送算——归不了类的不能当只读放行。
 *
 * 这是安全默认，不是兼容：0.1.0-rc 之前的旧名字（`safe-read` 等）不再映射，同样按往外送算。
 */
export function effectKindOf(raw: unknown): EffectKind {
  return (EFFECT_KINDS as readonly unknown[]).includes(raw) ? (raw as EffectKind) : "external_send";
}

/**
 * 一条规则进求值器前的样子：认不得的结论按最严的拒绝读（一条坏规则不能变成放行），`kinds` 按 `effectKindOf` 读。
 * 0.1.0-rc 之前的 `hard-deny` / `approved` 不再映射，同样按拒绝读。
 */
export function normalizeRule(rule: PolicyRule): PolicyRule {
  const effect = rule.effect as string;
  const kinds = rule.kinds?.map(effectKindOf);
  const mapped: PolicyRule = effect === "deny" || effect === "allow" || effect === "ask" ? rule : { ...rule, effect: "deny" };
  const match = mapped.match;
  if (match?.what === "after-write-check") {
    if (!Array.isArray(match.argv) || match.rootRef?.kind !== "authorized-root") {
      throw createPrologueError("POLICY_RULE_INVALID", "A write check names an authorized root and the complete argument list.");
    }
    return Object.freeze({ ...mapped, ...(kinds && { kinds: Object.freeze(kinds) }),
      match: Object.freeze({ ...match, rootRef: Object.freeze({ ...match.rootRef }), argv: Object.freeze([...match.argv]) }) });
  }
  return kinds === undefined ? mapped : { ...mapped, kinds: Object.freeze(kinds) };
}

/**
 * 这一笔动的是什么。**有类型**，不是一个字符串。
 *
 * 字符串前缀匹配在这里是有洞的：`path:src` 会顺带匹配上 `src-secrets/`，
 * `network:https://example.com` 会匹配上 `https://example.com.evil.com`，
 * `command:rm -rf /` 拦不住多打一个空格或写成 `/bin/rm`。
 * 每一类各按自己的语义比，那几个洞才关得上。
 */
/**
 * 一台能被观察和操作的界面是哪一种。
 *
 * **定义在这一册，因为它是策略词汇的一部分。** `ui-control` 从这里
 * 引过去再对外露出同一个名字——两边各写一份的话，加第三种界面的人
 * 只会记得改一处，而漏掉的那处决定规则认不认得它。
 */
export type SurfaceKind = "browser" | "desktop";

/** Direct commands, run-bound background work, detached work and interactive sessions have distinct approvals. */
export type CommandExecutionMode = "foreground" | "background" | "outliving" | "interactive";

/** Derived only from a successful write and a foreground command in the same workspace and Run. */
export interface WriteCheckScope {
  readonly rootRef: ExactRef<"authorized-root">;
  readonly path: string;
  readonly cwd: string;
  readonly timeoutMs: number;
}

export type PolicySubject =
  /** 路径**按段**存。段是唯一能挡住 `src` / `src-secrets` 混淆的粒度。 */
  | Readonly<{ what: "path"; segments: readonly string[] }>
  /** 命令**可执行文件与 argv 分开**存。不留「同一条命令行有几种写法」的缝。 */
  | Readonly<{ what: "command"; executable: string; argv: readonly string[]; executionMode?: CommandExecutionMode; afterWrite?: WriteCheckScope }>
  /** 出网只认 origin（scheme + host + port），不是一截 URL 前缀。 */
  | Readonly<{ what: "network"; origin: string }>
  /** 工具调用：名字加这次的输入。输入用来做 `Tool(内容模式)` 的匹配。 */
  | Readonly<{ what: "tool"; name: string; input: string }>
  /**
   * 界面动作：**对哪一台、对谁、做什么**。
   *
   * `scope` 是这一类存在的理由。少了它，规则只写得出「允许点桌面」，
   * 写不出「可以点浏览器，但别碰网银」——而后者才是人真正想说的那句。
   *
   * 三项都**完全相等**才算，不做前缀：`scope` 在浏览器上是 origin，
   * 按前缀比会把 `https://bank.example.evil.com` 放进
   * `https://bank.example` 的规则里，和 `network` 那一类踩的是同一个洞。
   */
  | Readonly<{ what: "surface"; surface: SurfaceKind; scope: string; action: string }>
  /** 归不进上面几类的。**归不了类就不该被当成安全的**。 */
  | Readonly<{ what: "other"; label: string }>;

/**
 * 规则怎么挑目标。省略 `match` 表示所有目标。
 *
 * 匹配器的类别和目标的类别**必须对上**——一条挑路径的规则不会因为
 * 命令行里出现了同样的字而匹配上一条命令。
 */
export type RuleMatcher =
  /**
   * `under` 要是目标路径的**逐段前缀**。`["src"]` 挡不到 `src-secrets`。
   *
   * `anySegment` 是另一种问法：**这一段在路径里出现过**。硬拒绝表里
   * 的 `.ssh` 要的正是这个——`~/.ssh`、`/home/a/.ssh`、`/Users/b/.ssh`
   * 是同一份密钥，用前缀写就得把所有 home 的形状枚举一遍。
   */
  | Readonly<{ what: "path"; under?: readonly string[]; anySegment?: string }>
  /**
   * `executable` 按**基名**比，所以 `rm` 也认得 `/bin/rm`、`/usr/bin/rm`。
   * `argvPrefix` 给了就逐个比 argv 的前几位。
   */
  | Readonly<{ what: "command"; executable?: string; argvPrefix?: readonly string[]; executionMode?: CommandExecutionMode }>
  /** Only this exact check. Unaware evaluators cannot mistake it for a command prefix. */
  | Readonly<WriteCheckScope & { what: "after-write-check"; executable: string; argv: readonly string[] }>
  /** origin **完全相等**才算。前缀比会把 `example.com.evil.com` 放进来。 */
  | Readonly<{ what: "network"; origin?: string }>
  /**
   * 工具调用。几项同时给就是同时成立，缺的那项不约束。
   *
   * - `name`：规范名**完全相等**。
   * - `namePrefix`：规范名的**非空字面前缀**，不是 glob / 正则 / 路径。
   *   `mcp:` 能挑到 `mcp:server/tool`，挑不到 `invoke-skill` 或 `mcpfoo`。
   * - `inputGlob`：给了就拿这次的输入去套。
   */
  | Readonly<{ what: "tool"; name?: string; namePrefix?: string; inputGlob?: string }>
  /**
   * 界面动作。三项**都完全相等**才算，缺的那项不约束。
   *
   * 所以一条规则可以只写 `{ what: "surface", scope: "https://bank.example" }`
   * ——那一家的任何界面动作全拦；也可以只写 `{ action: "upload" }`
   * ——哪儿都不许往外传文件。
   *
   * **一律精确比，没有前缀那一档。** 这一类的 `scope` 是 origin 和
   * 应用身份，前缀比在这两种值上都是有洞的。
   */
  | Readonly<{ what: "surface"; surface?: SurfaceKind; scope?: string; action?: string }>
  | Readonly<{ what: "other"; labelPrefix: string }>;

export interface PolicyRule {
  readonly source: RuleSource;
  readonly effect: RuleEffect;
  /** 匹配哪一类动作。省略表示所有类。 */
  readonly kinds?: readonly EffectKind[];
  /** 挑哪些目标。省略表示所有目标。 */
  readonly match?: RuleMatcher;
  readonly why?: string;
  /** 地板：拒绝谁也盖不过，询问人记住的批准免不掉。组织和项目来源的规则天生是地板。 */
  readonly floor?: true;
  /** 只对 `allow`：人批过、以后别再问的那一条。 */
  readonly standing?: true;
  /**
   * 只对人批过的允许有意义：这条批准是对**逃出沙箱**的那一笔做的。
   *
   * 沙箱外跑和沙箱里跑是两种能力。没带这一项的批准只免掉沙箱里那一问，
   * 逃出沙箱的照样再问；带了的也盖得住档位外的点名（出沙箱比点名更宽）。
   */
  readonly escalation?: boolean;
  /**
   * 只对人批过的允许有意义：这条批准当时一并批了哪些沙箱内点名（路径、出网）。
   *
   * 之后点名多要的那一笔，只有档位外的那部分**全在这里面**（同一路径或其下、
   * 读被读或写盖住、出网被出网盖住）才免问；否则照样再问。
   */
  readonly grants?: SandboxGrants;
}

export interface PolicyTarget {
  readonly kind: EffectKind;
  readonly subject: PolicySubject;
  /**
   * 这一笔要**逃出沙箱**：在沙箱里被拒过，或者明确要升到无沙箱跑。
   *
   * 再问一次，除非有一条**对逃出沙箱批过**的同一主体批准（人批过的允许且带
   * `escalation`）。沙箱里批过的不算——那是另一种能力。
   */
  readonly escalation?: boolean;
  /**
   * 这一笔在沙箱**之内**点名再要的路径或网络。和 `escalation` 是两件事：
   * 一个是「多给我这几样」，一个是「别管我了」。
   *
   * 点名要的**不在冻住档位里**、又没有盖得住这些点名的同一主体批准时再问一次。已经在
   * 档位里的（全开档下的路径、已开网时的网络）不算多要，照原路走。
   */
  readonly grants?: SandboxGrants;
}

export type PolicyOutcome = "allow" | "ask" | "deny";

/** 处置的严厉程度。合并只能往严的方向走。 */
export const OUTCOME_SEVERITY: Readonly<Record<PolicyOutcome, number>> = {
  allow: 0,
  ask: 1,
  deny: 2,
};

/**
 * 这一笔为什么放行。和权限口（`PermissionPort`）里的 `via` 同一套名字。
 *
 * - `scope_default`：同一作用域里读和本机写默认放行。
 * - `tier_default`：审批档定的（`ask-all` 问本机写，`auto` 放命令）。
 * - `persistent_grant`：人批过、记住了的。
 * - `action_as_grant`：App 说人的自然动作本身就是授权（选目录、装插件……）。
 */
export type DecisionVia = "action_as_grant" | "persistent_grant" | "scope_default" | "tier_default";

export interface PolicyDecision {
  readonly outcome: PolicyOutcome;
  /** 哪一档定的。 */
  readonly reason:
    | "hard-deny"
    | "floor-deny"
    | "rule-deny"
    | "rule-ask"
    | "rule-allow"
    /** 人批过这一条，并要求以后不再问。 */
    | "standing-approval"
    /** 这一笔要逃出沙箱，所以重新问一次。 */
    | "sandbox-escalation"
    /** 这一笔在沙箱内点名多要了档位里没有的东西，所以重新问一次。 */
    | "sandbox-grant"
    /** 钩子在策略地板之上加严。**只会是加严**，见 `EffectChain.prepare`。 */
    | "hook-restricted"
    /** 没有规则提到它：同一作用域里读和本机写默认放行。 */
    | "scope-default"
    /** 没有规则提到它：审批档定问不问。 */
    | "tier-default"
    /** 没有规则提到它：往外送和破坏默认问一声。 */
    | "external-default";
  /** 放行（或按档询问）走的是哪条路。只有默认那几档和人批过的才有。 */
  readonly via?: DecisionVia | undefined;
  /** 问人之前给人看的安全说明。不含密钥和不必需正文。 */
  readonly why?: string | undefined;
  /**
   * 是**谁的**规则定的。
   *
   * 「公司不让」和「你自己设过」对人来说是两件完全不同的事：一个该去
   * 找管理员，一个自己就能改。只报 `reason` 说不出这个差别。
   * 硬编码的分类表和默认那几档不属于任何来源，是 `undefined`。
   */
  readonly source?: RuleSource | undefined;
  /** 放行用的是 App 的哪一条授权（权限口交回的候选里盖得住的那一条）。 */
  readonly grantId?: string | undefined;
  /** App 拒绝时带的不透明载荷，原样带回。不落盘。 */
  readonly detail?: unknown;
}

const DECISION_REASONS: ReadonlySet<string> = new Set<PolicyDecision["reason"]>([
  "hard-deny", "floor-deny", "rule-deny", "rule-ask", "rule-allow", "standing-approval",
  "sandbox-escalation", "sandbox-grant", "hook-restricted", "scope-default", "tier-default", "external-default",
]);
/** 读回来的结论理由：现在的原样，认不得的是 `undefined`（由调用方当损坏处理）。 */
export function decisionReasonOf(raw: unknown): PolicyDecision["reason"] | undefined {
  return typeof raw === "string" && DECISION_REASONS.has(raw) ? (raw as PolicyDecision["reason"]) : undefined;
}

/** 认不得的 `via` 不算损坏：它只是一句说明，丢掉照样读得回这笔结论。 */
export function decisionViaOf(raw: unknown): DecisionVia | undefined {
  return raw === "scope_default" || raw === "tier_default" || raw === "persistent_grant" || raw === "action_as_grant" ? raw : undefined;
}

/**
 * 在所有姿态下都拒的**分类表**。危险档也关不掉，也减不掉。
 *
 * 按类分开写，因为「什么算这一笔」各类语义不同：命令看基名，路径看
 * 段。写成一串字符串前缀的话，`/bin/rm` 和 `rm  -rf  /` 就绕过去了。
 */
/**
 * 破坏性数据库改写的标签前缀。
 *
 * **导出的**，因为 `data-source` 那一侧要贴同一个前缀——两边各写一份
 * 字符串的话，改名字的人只会记得改一处，而漏掉的那处是地板。
 */
export const DESTRUCTIVE_DATA_SOURCE_LABEL = "data-source:destructive:";

const ALWAYS_DENIED: readonly RuleMatcher[] = Object.freeze([
  // 整盘删。`rm` 本身不禁——禁的是打向根的那一发。
  { what: "command", executable: "rm", argvPrefix: ["-rf", "/"] },
  { what: "command", executable: "rm", argvPrefix: ["-fr", "/"] },
  { what: "command", executable: "mkfs" },
  { what: "command", executable: "shutdown" },
  { what: "path", under: ["etc", "shadow"] },
  { what: "path", anySegment: ".ssh" },
  { what: "path", anySegment: ".git" },
  /*
   * 破坏性 SQL。**危险全开也拒。**
   *
   * `drop table` 在任何姿态下都不该只是「问一声」——按下允许的人和
   * 那张表的其他使用者不是同一批人，而这一下没有回退。
   *
   * 认领这个标签的是 `data-source/core/mutate.ts`：它按领头动词分档，
   * 分不出来的一律走 `unknown`（第四条会强制问或拒）。**分档靠的是
   * 文本，所以它不是沙箱**——真正的边界是那套驱动登记时有没有拿到
   * 写能力。
   */
  { what: "other", labelPrefix: DESTRUCTIVE_DATA_SOURCE_LABEL },
]);

/**
 * 这一笔是不是撞在**任何姿态都拒**的那张表上。
 *
 * 导出它的理由和 `DESTRUCTIVE_DATA_SOURCE_LABEL` 一样：**地板只能有
 * 一份**。界面动作里的「上传本机某个文件」要在准备阶段就照这张表核
 * 一遍——一次往外传 `~/.ssh/id_rsa` 的上传，它的策略主体是那一家
 * 网站，而那张表管的是路径，两者对不上，于是那条 `.ssh` 地板根本不
 * 会被问到。各写一份的话，改地板的人只会记得改这一处。
 */
export function alwaysDenies(subject: PolicySubject): boolean {
  if (subject.what === "command" && isDestructiveCommand(subject)) return true;
  if (subject.what === "path" && hitsHardSensitive(subject.segments.join("/"))) return true;
  return ALWAYS_DENIED.some((matcher) => subjectMatches(matcher, subject));
}

/**
 * 点名要的路径里有没有真凭据那一类（`.env`、私钥、`.ssh`、`.aws`……）。
 *
 * 和工作区藏起来的是**同一份**判据（`context` 的硬敏感名单）：一条批过的 `/`
 * 点名盖不住 `~/.ssh`，点名本身就拒。
 */
function grantsTouchHardSensitive(grants: SandboxGrants | undefined): boolean {
  return (grants?.paths ?? []).some((one) => hitsHardSensitive(normalizePathSegments(one.path).join("/")));
}

export function pathSegments(path: string): readonly string[] {
  return normalizePathSegments(path);
}

/**
 * `namePrefix` 必须是非空字面量。空串对任何名字都是前缀，会变成
 * 一条匹配全部工具的规则；非字符串（`null`、数字）同样不能靠隐式
 * 转成字符串去比。求值和冻结都要当场拒掉，不能当 match-all。
 */
function assertValidToolNamePrefix(prefix: unknown): void {
  if (typeof prefix !== "string" || prefix.length === 0) {
    throw createPrologueError(
      "POLICY_RULE_INVALID",
      "A tool namePrefix must be a nonempty literal prefix of the canonical tool name; an empty prefix cannot match every tool.",
    );
  }
}

export function assertValidToolNamePrefixes(rules: readonly PolicyRule[]): void {
  for (const rule of rules) {
    const match = rule.match;
    if (match?.what === "tool" && match.namePrefix !== undefined) {
      assertValidToolNamePrefix(match.namePrefix);
    }
  }
}

/**
 * 一个匹配器认不认这个目标。**类别对不上就是不认**——挑路径的规则
 * 不会因为命令行里出现同样的字而匹配上一条命令。
 */
export function subjectMatches(matcher: RuleMatcher, subject: PolicySubject): boolean {
  // 每一支都同时核 matcher 和 subject 的类别：**对不上就落到最后的
  // `false`**，一条挑路径的规则不会因为命令行里有同样的字而匹配上。
  if (matcher.what === "path" && subject.what === "path") {
    const under = matcher.under;
    // 逐段前缀。段比字符串前缀严一档，正是这一档挡住了 `src-secrets`。
    if (under !== undefined && !under.every((segment, index) => segment === subject.segments[index])) {
      return false;
    }
    return matcher.anySegment === undefined || subject.segments.includes(matcher.anySegment);
  }
  if (matcher.what === "after-write-check" && subject.what === "command") {
    const scope = subject.afterWrite;
    return scope !== undefined && subject.executionMode === "foreground" &&
      matcher.rootRef?.kind === "authorized-root" && matcher.rootRef.id === scope.rootRef.id &&
      matcher.rootRef.revision === scope.rootRef.revision && matcher.path === scope.path &&
      matcher.cwd === scope.cwd && matcher.timeoutMs === scope.timeoutMs && matcher.executable === subject.executable &&
      Array.isArray(matcher.argv) && matcher.argv.length === subject.argv.length &&
      subject.argv.every((arg, index) => arg === matcher.argv[index]);
  }
  if (matcher.what === "command" && subject.what === "command") {
    if (
      matcher.executable !== undefined &&
      basename(matcher.executable) !== basename(subject.executable)
    ) {
      return false;
    }
    if (matcher.executionMode !== undefined && matcher.executionMode !== subject.executionMode) return false;
    const prefix = matcher.argvPrefix;
    return (
      prefix === undefined ||
      (prefix.length <= subject.argv.length &&
        prefix.every((argument, index) => argument === subject.argv[index]))
    );
  }
  if (matcher.what === "network" && subject.what === "network") {
    // **完全相等。** 前缀比会把 `example.com.evil.com` 放进来。
    return matcher.origin === undefined || matcher.origin === subject.origin;
  }
  if (matcher.what === "tool" && subject.what === "tool") {
    if (matcher.name !== undefined && matcher.name !== subject.name) {
      return false;
    }
    if (matcher.namePrefix !== undefined && !subject.name.startsWith(matcher.namePrefix)) {
      return false;
    }
    return matcher.inputGlob === undefined || globMatches(matcher.inputGlob, subject.input);
  }
  if (matcher.what === "surface" && subject.what === "surface") {
    /*
     * **三项各自完全相等**，缺的那项不约束。
     *
     * 没有前缀那一档是刻意的：`scope` 在浏览器上是 origin，
     * `https://bank.example` 按前缀会吃进 `https://bank.example.evil.com`；
     * 在桌面上是应用身份，`com.acme.Notes` 会吃进 `com.acme.NotesEvil`。
     * 两种值都经不起前缀比。
     */
    if (matcher.surface !== undefined && matcher.surface !== subject.surface) {
      return false;
    }
    if (matcher.scope !== undefined && matcher.scope !== subject.scope) {
      return false;
    }
    return matcher.action === undefined || matcher.action === subject.action;
  }
  if (matcher.what === "other" && subject.what === "other") {
    return subject.label.startsWith(matcher.labelPrefix);
  }
  return false;
}

function isFloor(rule: PolicyRule): boolean {
  return rule.floor === true || FLOOR_ORDER.includes(rule.source);
}

function matches(rule: PolicyRule, target: PolicyTarget): boolean {
  if (rule.kinds !== undefined && !rule.kinds.includes(target.kind)) {
    return false;
  }
  return rule.match === undefined || subjectMatches(rule.match, target.subject);
}

/**
 * 点名要的里面，冻住档位**没有**的那部分；全在档位里就是 `undefined`。
 *
 * 路径：只有全开档才没有路径边界；网络：档位已开网就不算多要。
 */
function grantsBeyondPosture(grants: SandboxGrants | undefined, posture: Posture): SandboxGrants | undefined {
  if (grants === undefined) {
    return undefined;
  }
  const beyond: SandboxGrants = {
    ...(grants.paths !== undefined && grants.paths.length > 0 && posture.sandbox !== "danger-full-access"
      ? { paths: grants.paths }
      : {}),
    ...(grants.network === true && !posture.network ? { network: true } : {}),
  };
  return describeSandboxGrants(beyond) === "" ? undefined : beyond;
}

/** `held` 是否把 `wanted` 全部盖住：同一路径或其下、写盖读、出网盖出网。 */
function grantsCover(held: SandboxGrants | undefined, wanted: SandboxGrants): boolean {
  if (wanted.network === true && held?.network !== true) {
    return false;
  }
  return (wanted.paths ?? []).every((one) => {
    const segments = normalizePathSegments(one.path);
    return (held?.paths ?? []).some((have) => {
      const root = normalizePathSegments(have.path);
      return (
        (have.access === "write" || one.access === "read") &&
        root.length <= segments.length &&
        root.every((segment, index) => segment === segments[index])
      );
    });
  });
}

/**
 * 这条批准盖不盖得住这一笔要的**沙箱能力**。
 *
 * 沙箱里批过的不等于沙箱外批过：逃出沙箱只认带 `escalation` 的批准；档位外的
 * 点名只认带 `escalation`（更宽）或点名全被盖住的批准。什么都没多要的一笔，
 * 任何匹配上的批准都算。
 */
function approvalCovers(rule: PolicyRule, target: PolicyTarget, extra: SandboxGrants | undefined): boolean {
  if (!standingCoversUpload(rule, target.subject)) return false;
  if (target.escalation === true) {
    return rule.escalation === true;
  }
  return extra === undefined || rule.escalation === true || grantsCover(rule.grants, extra);
}

/**
 * 求值顺序写死（Molis Work 总规范 §2.4 `check()` 的同一顺序）：
 *
 * 1. **安全地板**：硬拒绝分类表、带地板标记的拒绝、组织和项目的拒绝。
 * 2. **显式拒绝**：其余拒绝（含 App 拒绝名单与人手撤下的）。
 * 3. **已有授权**：人批过、记住了的（地板要问的除外，且只盖它批过的那种沙箱能力）。
 * 4. 逃出沙箱 / 沙箱内点名多要（档位里没有的）→ 再问一次。
 * 5. 显式询问 → 显式允许（含 App 允许名单与通配允许）。
 * 6. **没人提到**：同一作用域里读和本机写默认放行（`via: "scope_default"`）；跑命令跟审批档
 *    （`via: "tier_default"`）；往外送和破坏默认问。
 *
 * `neverPrompt` 把任何一句「问」变成拒绝——它关不掉拒绝，也变不出允许。
 *
 * `app` 是 App 权限口对这一笔的回答（过了第一档才问一次）。它在各自那一档生效：`deny` 在第二档，`candidates`
 * 在第三档（逐条当人批过的判，盖不住就往下落），`ask` / `allow` 在第五档；第一档谁也盖不过。App 的直接 `allow`
 * 盖不住逃出沙箱、档位外的点名和上传（`surface` 的 `upload`）——那几样只认盖得住的候选。回 `undefined` 就是没意见。
 *
 * 这个顺序本身是硬边界。任何来源的 `allow` 都盖不过硬拒绝——包括
 * 钩子（钩子返回允许只是一个 `runtime` 来源的 allow，落在允许那一档）。
 */
export function evaluate(
  rules: readonly PolicyRule[],
  target: PolicyTarget,
  posture: Posture,
  approval: ApprovalStance = DEFAULT_APPROVAL,
  app?: () => PermissionAnswer | undefined,
): PolicyDecision {
  assertValidToolNamePrefixes(rules);
  const asked = (decision: PolicyDecision): PolicyDecision =>
    decision.outcome === "ask" && approval.neverPrompt
      ? { ...decision, outcome: "deny", why: decision.why ?? "This runtime never prompts, so a question becomes a refusal." }
      : decision;

  // 一、安全地板。危险全开也盖不过。
  if (alwaysDenies(target.subject) || grantsTouchHardSensitive(target.grants)) {
    return { outcome: "deny", reason: "hard-deny", why: "This action is denied in every posture." };
  }
  const hard = rules.find((rule) => rule.effect === "deny" && rule.floor === true && matches(rule, target));
  if (hard !== undefined) {
    return { outcome: "deny", reason: "hard-deny", why: hard.why, source: hard.source };
  }
  const floor = rules.find((rule) => rule.effect === "deny" && isFloor(rule) && matches(rule, target));
  if (floor !== undefined) {
    return { outcome: "deny", reason: "floor-deny", why: floor.why, source: floor.source };
  }

  // 二、其余拒绝。
  const deny = rules.find((rule) => rule.effect === "deny" && matches(rule, target));
  if (deny !== undefined) {
    return { outcome: "deny", reason: "rule-deny", why: deny.why, source: deny.source };
  }
  const said = app?.();
  if (said?.outcome === "deny") {
    return { outcome: "deny", reason: "rule-deny", why: said.why, ...(said.detail === undefined ? {} : { detail: said.detail }) };
  }

  /*
   * 三、人批过的（已有授权）。
   *
   * 排在**每一种再问前面**——逃出沙箱、沙箱内点名多要、询问规则、按档询问。
   * 人说过「以后别再问我这个」，任何一档询问压过它，「记住允许」就永远命中不了。
   * 排在所有拒绝后面，因为人能免掉的只是被问，**不是被拦**。
   *
   * 但它只免掉**它批过的那种能力**：沙箱里批过的 `git commit` 不等于批过
   * 在沙箱外跑、或外加几条路径 / 出网（见 `approvalCovers`）。
   * **地板只能加严**：组织或项目要问的，人自己记过的批准免不掉——那一问不是他设的。
   */
  const extra = grantsBeyondPosture(target.grants, posture);
  const floorAsks = rules.some((rule) => rule.effect === "ask" && isFloor(rule) && matches(rule, target));
  const standing = floorAsks
    ? undefined
    : rules.find((rule) => rule.effect === "allow" && rule.standing === true && matches(rule, target) && approvalCovers(rule, target, extra));
  if (standing !== undefined) {
    return { outcome: "allow", reason: "standing-approval", via: "persistent_grant", why: standing.why, source: standing.source };
  }
  // App 交回的候选：逐条当人批过的判，同一道 `approvalCovers`；第一条盖得住的放行。
  const granted = floorAsks || said?.outcome !== "candidates"
    ? undefined
    : said.candidates.find((one) => {
      const rule = candidateRule(one);
      return matches(rule, target) && approvalCovers(rule, target, extra);
    });
  if (granted !== undefined) {
    return { outcome: "allow", reason: "standing-approval", via: granted.via, grantId: granted.grantId };
  }

  /*
   * 四、逃出沙箱的，没有盖得住的批准就再问。
   *
   * 排在普通允许**前面**：一条按命令写的允许、或沙箱里批过的批准，说的都是
   * 「在沙箱里跑这个」；要在沙箱外跑，得是人对逃出沙箱的那一笔批过或这一次点头。
   */
  if (target.escalation === true) {
    return asked({
      outcome: "ask",
      reason: "sandbox-escalation",
      why: "This command asks to run outside the sandbox, so it needs a fresh answer.",
    });
  }
  // 沙箱内点名多要的也一样，只问档位里没有的那部分。
  if (extra !== undefined) {
    return asked({
      outcome: "ask",
      reason: "sandbox-grant",
      why: `This command asks for more inside the sandbox (${describeSandboxGrants(extra)}), so it needs a fresh answer.`,
    });
  }

  // 五、显式询问，再显式允许（含 App 注册的通配允许）。
  const ask = rules.find((rule) => rule.effect === "ask" && matches(rule, target));
  if (ask !== undefined) {
    return asked({ outcome: "ask", reason: "rule-ask", why: ask.why, source: ask.source });
  }
  if (said?.outcome === "ask") {
    return asked({ outcome: "ask", reason: "rule-ask", why: said.why });
  }
  // 人批过的那几条只在第三档作数：盖不住这一笔（上传、逃出沙箱……）的批准不能在这里当成普通允许混过去。
  const allow = rules.find((rule) => rule.effect === "allow" && rule.standing !== true && matches(rule, target));
  if (allow !== undefined) {
    return { outcome: "allow", reason: "rule-allow", why: allow.why, source: allow.source };
  }
  // App 的直接允许盖不住上传：把本机文件送出去只认点名了上传的那条批准，落到默认档去问。
  const upload = target.subject.what === "surface" && target.subject.action === "upload";
  if (said?.outcome === "allow" && !upload) {
    return { outcome: "allow", reason: "rule-allow", via: said.via };
  }

  // 六、没有任何规则提到它。
  return asked(byDefault(target.kind, approval));
}

/** 没人提到时的那一档。归不了类的按往外送算（`effectKindOf`）。 */
function byDefault(kind: EffectKind, approval: ApprovalStance): PolicyDecision {
  switch (effectKindOf(kind)) {
    case "read":
      return { outcome: "allow", reason: "scope-default", via: "scope_default" };
    case "local_write":
      return approval.tier === "ask-all"
        ? { outcome: "ask", reason: "tier-default", via: "tier_default", why: "This runtime asks before every local change." }
        : { outcome: "allow", reason: "scope-default", via: "scope_default" };
    case "exec":
      return approval.tier === "auto"
        ? { outcome: "allow", reason: "tier-default", via: "tier_default" }
        : { outcome: "ask", reason: "tier-default", via: "tier_default", why: "Running a command needs an answer at this approval tier." };
    default:
      return { outcome: "ask", reason: "external-default", why: "This action reaches outside this machine or cannot be undone." };
  }
}

const DEFAULT_REASONS: ReadonlySet<PolicyDecision["reason"]> = new Set([
  "rule-allow",
  "standing-approval",
  "scope-default",
  "tier-default",
  "external-default",
]);

/**
 * 这条结论**是不是一句「收紧」**。`undefined` = 没意见。
 *
 * 一次动作过两层时，外面那层问的是：**你那套规则想不想把它收得更紧**。
 * 放行和默认那几档都不算收紧——外层的「按档该问」递进来的话，里层人记住的批准
 * 就永远命中不了；里层自己会按同一档再判一次。
 */
export function tightening(decision: PolicyDecision): PolicyOutcome | undefined {
  return DEFAULT_REASONS.has(decision.reason) ? undefined : decision.outcome;
}

/**
 * 两句收紧取更严的那句。**合并只往严的方向走。**
 *
 * 钩子和外层规则可能各说一句。取更松的那句等于让一层把另一层的收紧
 * 抹掉，而两层都只有加严的权力。
 */
export function stricter(one: PolicyOutcome, other: PolicyOutcome | undefined): PolicyOutcome;
export function stricter(one: PolicyOutcome | undefined, other: PolicyOutcome | undefined): PolicyOutcome | undefined;
export function stricter(one: PolicyOutcome | undefined, other: PolicyOutcome | undefined): PolicyOutcome | undefined {
  if (one === undefined) {
    return other;
  }
  if (other === undefined) {
    return one;
  }
  return OUTCOME_SEVERITY[one] >= OUTCOME_SEVERITY[other] ? one : other;
}

/**
 * 预演：跑同一套求值，**不执行、无副作用**。
 * 预演不是批准——它只回答「如果真做会怎样」。
 */
export function dryRun(
  rules: readonly PolicyRule[],
  target: PolicyTarget,
  posture: Posture,
  approval: ApprovalStance = DEFAULT_APPROVAL,
): PolicyDecision {
  return evaluate(rules, target, posture, approval);
}

/**
 * 一次执行冻住当时生效的权限来源。已冻住的 Run 不换新规则集——
 * 中途改规则不影响正在跑的那一次。
 *
 * 旧词汇按 `normalizeRule` 读成现在的样子。不挑目标的通配 `allow` 照收；它仍然排在
 * 硬拒绝表、地板拒绝和任何显式拒绝之后，盖不过它们；出了这台 Runtime 的路径、网络和
 * 凭据边界由 Host 最终强制。
 */
export function freezeRules(rules: readonly PolicyRule[]): readonly PolicyRule[] {
  assertValidToolNamePrefixes(rules);
  return Object.freeze(rules.map((rule) => normalizeRuleScope(normalizeRule(rule))));
}

/** 批准写回能写到哪几层。**越往后活得越久**。 */
export type RuleScope = "session" | "user" | "project";

/**
 * 从这一笔的目标推一条记住用的规则。
 *
 * 工具按**名字**记，不锁这次的完整 JSON 参数：多传一个可选参数不该让同一句
 * 「以后别再问」失效。命令按**整条 argv 作前缀**记：命令行里一个开关就能把
 * 「试跑」变成「真删」（`git clean -n` / `-fdx`、`git reset --soft` / `--hard`），
 * 只有末尾多加的参数照样认得上；要放宽得人自己给 `match`。仍不替人放宽到别的
 * 主体：批了 `a.ts` 不等于批了 `b.ts`。类别由写回那一侧带上（见
 * `RememberedRules.applyRemember`）。
 */
export function narrowestMatch(subject: PolicySubject, kind?: EffectKind): RuleMatcher {
  if (subject.what === "path") {
    return { what: "path", under: subject.segments };
  }
  if (subject.what === "command") {
    if (subject.afterWrite) return { what: "after-write-check", ...subject.afterWrite, executable: subject.executable, argv: subject.argv };
    return { what: "command", executable: subject.executable, argvPrefix: subject.argv,
      ...(subject.executionMode && { executionMode: subject.executionMode }) };
  }
  if (subject.what === "network") {
    return { what: "network", origin: subject.origin };
  }
  if (subject.what === "tool") {
    return { what: "tool", name: subject.name };
  }
  if (subject.what === "surface") {
    // 记这一家还是只记这一个动作，见 `surfaceRememberMatch`。类别由写回那一侧带上。
    return surfaceRememberMatch(subject, kind);
  }
  return { what: "other", labelPrefix: subject.label };
}
