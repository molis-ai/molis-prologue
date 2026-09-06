import { createPrologueError } from "../../kernel/core/index.js";
import type { Posture } from "./posture.js";

/**
 * 规则来源分层。**地板只能加严**：组织和项目下发的拒绝，
 * 用户规则加不回来。
 */
export type RuleSource = "org" | "project" | "user" | "runtime";

/** 越靠前的地板越硬。用户规则可以**增**硬拒绝，不可以**减**地板。 */
const FLOOR_ORDER: readonly RuleSource[] = ["org", "project"];

/**
 * `approved` 是**人批过的那一条**，不是一条普通的允许。
 *
 * 它排在 `ask` **前面**：人说过「以后别再问我这个」，而一条普通的
 * `allow` 永远盖不过站着的 `ask`——那样「下次不再问」根本不成立。
 *
 * 它仍然盖不过任何一档拒绝。人能免掉的只是被问，不是被拦。
 */
export type RuleEffect = "hard-deny" | "deny" | "approved" | "ask" | "allow";

/** 一笔动作要归的类。**未知必须问或拒绝**，不能当只读放行。 */
export type EffectKind =
  | "safe-read"
  | "mutate-local"
  | "mutate-external"
  | "user-visible"
  | "unknown";

/**
 * 这一笔动的是什么。**有类型**，不是一个字符串。
 *
 * 字符串前缀匹配在这里是有洞的：`path:src` 会顺带匹配上 `src-secrets/`，
 * `network:https://example.com` 会匹配上 `https://example.com.evil.com`，
 * `command:rm -rf /` 拦不住多打一个空格或写成 `/bin/rm`。
 * 每一类各按自己的语义比，那几个洞才关得上。
 */
export type PolicySubject =
  /** 路径**按段**存。段是唯一能挡住 `src` / `src-secrets` 混淆的粒度。 */
  | Readonly<{ what: "path"; segments: readonly string[] }>
  /** 命令**可执行文件与 argv 分开**存。不留「同一条命令行有几种写法」的缝。 */
  | Readonly<{ what: "command"; executable: string; argv: readonly string[] }>
  /** 出网只认 origin（scheme + host + port），不是一截 URL 前缀。 */
  | Readonly<{ what: "network"; origin: string }>
  /** 工具调用：名字加这次的输入。输入用来做 `Tool(内容模式)` 的匹配。 */
  | Readonly<{ what: "tool"; name: string; input: string }>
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
  | Readonly<{ what: "command"; executable?: string; argvPrefix?: readonly string[] }>
  /** origin **完全相等**才算。前缀比会把 `example.com.evil.com` 放进来。 */
  | Readonly<{ what: "network"; origin?: string }>
  /** `Tool(内容模式)`：名字要相等，`inputGlob` 给了就拿这次的输入去套。 */
  | Readonly<{ what: "tool"; name?: string; inputGlob?: string }>
  | Readonly<{ what: "other"; labelPrefix: string }>;

export interface PolicyRule {
  readonly source: RuleSource;
  readonly effect: RuleEffect;
  /** 匹配哪一类动作。省略表示所有类。 */
  readonly kinds?: readonly EffectKind[];
  /** 挑哪些目标。省略表示所有目标。 */
  readonly match?: RuleMatcher;
  readonly why?: string;
}

export interface PolicyTarget {
  readonly kind: EffectKind;
  readonly subject: PolicySubject;
  /**
   * 这一笔要**逃出沙箱**：在沙箱里被拒过，或者明确要升到无沙箱跑。
   *
   * 这种一律再问。**上次批准过同类命令不算**——人当时批的是「在沙箱里
   * 跑这个」，不是「在沙箱外跑这个」，那是两件不同的事。
   */
  readonly escalation?: boolean;
}

export type PolicyOutcome = "allow" | "ask" | "deny";

/** 处置的严厉程度。合并只能往严的方向走。 */
export const OUTCOME_SEVERITY: Readonly<Record<PolicyOutcome, number>> = {
  allow: 0,
  ask: 1,
  deny: 2,
};

export interface PolicyDecision {
  readonly outcome: PolicyOutcome;
  /** 哪条规则定的。默认拒绝时是 `default-deny`。 */
  readonly reason:
    | "hard-deny"
    | "floor-deny"
    | "rule-deny"
    | "rule-ask"
    | "rule-allow"
    | "posture-never-denies"
    | "unknown-kind"
    /** 人批过这一条，并要求以后不再问。 */
    | "standing-approval"
    /** 这一笔要逃出沙箱，所以重新问一次。 */
    | "sandbox-escalation"
    /** 钩子在策略地板之上加严。**只会是加严**，见 `EffectChain.prepare`。 */
    | "hook-restricted"
    | "default-deny";
  /** 问人之前给人看的安全说明。不含密钥和不必需正文。 */
  readonly why?: string | undefined;
  /**
   * 是**谁的**规则定的。
   *
   * 「公司不让」和「你自己设过」对人来说是两件完全不同的事：一个该去
   * 找管理员，一个自己就能改。只报 `reason` 说不出这个差别。
   * 硬编码的分类表和默认拒绝不属于任何来源，是 `undefined`。
   */
  readonly source?: RuleSource | undefined;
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
  { what: "command", executable: "dd" },
  { what: "command", executable: "shutdown" },
  { what: "path", under: ["etc", "shadow"] },
  { what: "path", anySegment: ".ssh" },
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
 * 把一条路径切成段。**空段和 `.` 丢掉**——`src//a.ts` 和 `./src/a.ts`
 * 指的是同一处，切出不同的段就等于给规则留了两种写法的缝。
 */
export function pathSegments(path: string): readonly string[] {
  return path
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== ".");
}

/** 取基名：`/usr/bin/rm` 和 `rm` 是同一个可执行文件。 */
function basename(executable: string): string {
  const cut = executable.replace(/\\/g, "/").split("/");
  return cut[cut.length - 1] ?? executable;
}

/**
 * 极小的通配：`*` 配任意一段字符。**只支持 `*`**——正则会让一条规则
 * 变成一个能跑任意回溯的表达式，那不是写规则的人想承担的东西。
 */
function globMatches(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "s").test(value);
}

/**
 * 一个匹配器认不认这个目标。**类别对不上就是不认**——挑路径的规则
 * 不会因为命令行里出现同样的字而匹配上一条命令。
 */
function subjectMatches(matcher: RuleMatcher, subject: PolicySubject): boolean {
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
  if (matcher.what === "command" && subject.what === "command") {
    if (
      matcher.executable !== undefined &&
      basename(matcher.executable) !== basename(subject.executable)
    ) {
      return false;
    }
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
    return matcher.inputGlob === undefined || globMatches(matcher.inputGlob, subject.input);
  }
  if (matcher.what === "other" && subject.what === "other") {
    return subject.label.startsWith(matcher.labelPrefix);
  }
  return false;
}

function matches(rule: PolicyRule, target: PolicyTarget): boolean {
  if (rule.kinds !== undefined && !rule.kinds.includes(target.kind)) {
    return false;
  }
  return rule.match === undefined || subjectMatches(rule.match, target.subject);
}

/**
 * 求值顺序写死：**硬拒绝 → 地板拒绝 → 拒绝 → 未知种类 → 逃出沙箱
 * → 人批过的 → 询问 → 允许 → 仍默认拒绝**。
 *
 * 这个顺序本身是硬边界。任何来源的 `allow` 都盖不过硬拒绝——包括
 * 钩子（钩子返回允许只是一个 `runtime` 来源的 allow，落在最后一档）。
 */
export function evaluate(
  rules: readonly PolicyRule[],
  target: PolicyTarget,
  posture: Posture,
): PolicyDecision {
  // 一、硬拒绝。危险全开也盖不过。
  if (ALWAYS_DENIED.some((matcher) => subjectMatches(matcher, target.subject))) {
    return { outcome: "deny", reason: "hard-deny", why: "This action is denied in every posture." };
  }
  const hard = rules.find((rule) => rule.effect === "hard-deny" && matches(rule, target));
  if (hard !== undefined) {
    return { outcome: "deny", reason: "hard-deny", why: hard.why, source: hard.source };
  }

  // 二、地板拒绝。组织和项目的 deny，用户规则减不掉。
  const floor = rules.find(
    (rule) => rule.effect === "deny" && FLOOR_ORDER.includes(rule.source) && matches(rule, target),
  );
  if (floor !== undefined) {
    return { outcome: "deny", reason: "floor-deny", why: floor.why, source: floor.source };
  }

  // 三、其余拒绝。
  const deny = rules.find((rule) => rule.effect === "deny" && matches(rule, target));
  if (deny !== undefined) {
    return { outcome: "deny", reason: "rule-deny", why: deny.why, source: deny.source };
  }

  // 四、未知种类：必须问或拒，不能当只读放行。
  if (target.kind === "unknown") {
    return posture.approval === "never"
      ? { outcome: "deny", reason: "posture-never-denies" }
      : { outcome: "ask", reason: "unknown-kind", why: "This action's effect kind could not be classified." };
  }

  /*
   * 五、逃出沙箱的一律再问。
   *
   * 排在「人批过的」和允许**前面**：人上次批的是「在沙箱里跑这个」，
   * 不是「在沙箱外跑」。用那次批准放行这一次，等于替人做了他没做过
   * 的决定。排在所有拒绝后面——拒绝的照样拒。
   */
  if (target.escalation === true) {
    return posture.approval === "never"
      ? { outcome: "deny", reason: "posture-never-denies" }
      : {
          outcome: "ask",
          reason: "sandbox-escalation",
          why: "This command asks to run outside the sandbox, so it needs a fresh answer.",
        };
  }

  /*
   * 六、人批过的。
   *
   * 排在询问前面，因为「以后别再问我这个」就是这个意思。排在所有拒绝
   * 后面，因为人能免掉的只是被问，**不是被拦**——公司不让的，人自己
   * 点一百次也还是不让。
   */
  const approved = rules.find((rule) => rule.effect === "approved" && matches(rule, target));
  if (approved !== undefined) {
    return {
      outcome: "allow",
      reason: "standing-approval",
      why: approved.why,
      source: approved.source,
    };
  }

  // 七、询问。
  const ask = rules.find((rule) => rule.effect === "ask" && matches(rule, target));
  if (ask !== undefined) {
    // 「几乎不问」只把询问变成拒绝——它关不掉拒绝，也变不出允许。
    return posture.approval === "never"
      ? { outcome: "deny", reason: "posture-never-denies", why: ask.why, source: ask.source }
      : { outcome: "ask", reason: "rule-ask", why: ask.why, source: ask.source };
  }

  // 八、允许。
  const allow = rules.find((rule) => rule.effect === "allow" && matches(rule, target));
  if (allow !== undefined) {
    return { outcome: "allow", reason: "rule-allow", why: allow.why, source: allow.source };
  }

  // 九、仍默认拒绝。
  return { outcome: "deny", reason: "default-deny" };
}

/**
 * 预演：跑同一套求值，**不执行、无副作用**。
 * 预演不是批准——它只回答「如果真做会怎样」。
 */
export function dryRun(
  rules: readonly PolicyRule[],
  target: PolicyTarget,
  posture: Posture,
): PolicyDecision {
  return evaluate(rules, target, posture);
}

/**
 * 一次执行冻住当时生效的权限来源。已冻住的 Run 不换新规则集——
 * 中途改规则不影响正在跑的那一次。
 */
export function freezeRules(rules: readonly PolicyRule[]): readonly PolicyRule[] {
  for (const rule of rules) {
    if (
      rule.effect === "allow" &&
      FLOOR_ORDER.includes(rule.source) === false &&
      rule.match === undefined &&
      rule.kinds === undefined
    ) {
      /*
       * 一条既不挑目标、也不挑种类的 allow 等于把默认拒绝关掉。不许。
       *
       * 只挑了种类的（例如「本地改动不问」）是**收窄过的**，那是权限
       * 模式该有的形状；它仍然过硬拒绝、地板拒绝和 App 的拒绝。
       */
      throw createPrologueError(
        "POLICY_RULE_INVALID",
        "A rule may not allow every target; default-deny cannot be turned off by a wildcard allow.",
      );
    }
  }
  return Object.freeze([...rules]);
}

/**
 * 权限模式。**架在姿态之上**——姿态说的是「能不能逃出去」和「问不问
 * 人」，模式说的是「这一批不用再问」。
 *
 * - `ask-always`：默认都问。任何 allow 都盖不过它。
 * - `ask-on-escalation`：在授权根里读写不问，**越界才问**——跑命令、
 *   出网、归不了类的，一律问。
 * - `auto-allow`：**这一批**自动允许。名单是显式匹配器，不是「看起来
 *   安全就放」——后者等于让一个猜测替人做决定，而人根本不知道自己
 *   授权了什么。
 */
export type PermissionMode =
  | Readonly<{ mode: "ask-always" }>
  | Readonly<{ mode: "ask-on-escalation" }>
  | Readonly<{ mode: "auto-allow"; allow: readonly RuleMatcher[] }>;

/** 越界的那几类：出网、跑命令、对外投递，以及归不了类的。 */
const ESCALATING: readonly EffectKind[] = ["mutate-external", "user-visible", "unknown"];

/**
 * 把模式**展开成规则**，交给同一个求值器。
 *
 * 不在 `evaluate` 里给模式开一个分支：那会变成第二套优先级，而求值
 * 顺序是硬边界。展开成规则之后，组织和项目的地板照样盖得住模式——
 * 一个「这一批自动允许」压不过公司下发的拒绝。
 */
export function expandPermissionMode(mode: PermissionMode): readonly PolicyRule[] {
  if (mode.mode === "ask-always") {
    // 无差别的 ask。求值顺序里 ask 排在 allow 前面，所以它盖得住任何允许。
    return Object.freeze([
      { source: "runtime", effect: "ask", why: "This runtime asks before every effect." } as const,
    ]);
  }
  if (mode.mode === "ask-on-escalation") {
    return Object.freeze([
      {
        source: "runtime",
        effect: "ask",
        kinds: ESCALATING,
        why: "This action reaches outside the authorized root.",
      } as const,
      {
        source: "runtime",
        effect: "allow",
        kinds: ["mutate-local"],
        why: "Local edits inside the authorized root do not ask in this mode.",
      } as const,
    ]);
  }
  /*
   * 只展开名单本身。**没列进来的不由这个模式管**——它落到 App 自己的
   * 规则，再落到默认拒绝。给它补一条兜底的 ask 反而会盖掉名单：求值
   * 顺序里 ask 排在 allow 前面。
   */
  return Object.freeze(
    mode.allow.map(
      (match) =>
        ({
          source: "runtime",
          effect: "allow",
          match,
          why: "This target is on this runtime's auto-allow list.",
        }) as const,
    ),
  );
}


/** 批准写回能写到哪几层。**越往后活得越久**。 */
export type RuleScope = "session" | "user" | "project";

/**
 * 从这一笔的目标推一条**最窄**的规则。
 *
 * 最窄是刻意的：人点的是「这一次可以」，把它放宽成「这一类都可以」
 * 得是人自己再说一次。默认放宽等于替人授权了他没看过的东西。
 */
export function narrowestMatch(subject: PolicySubject): RuleMatcher {
  if (subject.what === "path") {
    return { what: "path", under: subject.segments };
  }
  if (subject.what === "command") {
    return { what: "command", executable: subject.executable, argvPrefix: subject.argv };
  }
  if (subject.what === "network") {
    return { what: "network", origin: subject.origin };
  }
  if (subject.what === "tool") {
    return { what: "tool", name: subject.name, inputGlob: subject.input };
  }
  return { what: "other", labelPrefix: subject.label };
}
