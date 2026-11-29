import { createPrologueError } from "../../kernel/core/index.js";
import { describeSandboxGrants, type SandboxGrants } from "../../host/core/index.js";
import { hitsHardSensitive } from "../../context/core/index.js";
import type { Posture } from "./posture.js";
import { basename, globMatches, isDestructiveCommand, pathSegments as normalizePathSegments } from "./match-helpers.js";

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
 * 它排在所有「再问一次」**前面**（未知种类、逃出沙箱、沙箱内点名多要、
 * `ask`）：人说过「以后别再问我这个」，任何一档询问压过它的话，「下次
 * 不再问」根本不成立。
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
/**
 * 一台能被观察和操作的界面是哪一种。
 *
 * **定义在这一册，因为它是策略词汇的一部分。** `ui-control` 从这里
 * 引过去再对外露出同一个名字——两边各写一份的话，加第三种界面的人
 * 只会记得改一处，而漏掉的那处决定规则认不认得它。
 */
export type SurfaceKind = "browser" | "desktop";

export type PolicySubject =
  /** 路径**按段**存。段是唯一能挡住 `src` / `src-secrets` 混淆的粒度。 */
  | Readonly<{ what: "path"; segments: readonly string[] }>
  /** 命令**可执行文件与 argv 分开**存。不留「同一条命令行有几种写法」的缝。 */
  | Readonly<{ what: "command"; executable: string; argv: readonly string[] }>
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
  | Readonly<{ what: "command"; executable?: string; argvPrefix?: readonly string[] }>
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
  /**
   * 只对 `approved` 有意义：这条批准是对**逃出沙箱**的那一笔做的。
   *
   * 沙箱外跑和沙箱里跑是两种能力。没带这一项的批准只免掉沙箱里那一问，
   * 逃出沙箱的照样再问；带了的也盖得住档位外的点名（出沙箱比点名更宽）。
   */
  readonly escalation?: boolean;
  /**
   * 只对 `approved` 有意义：这条批准当时一并批了哪些沙箱内点名（路径、出网）。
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
   * 再问一次，除非有一条**对逃出沙箱批过**的同一主体批准（`approved` 且带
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
    /** 这一笔在沙箱内点名多要了档位里没有的东西，所以重新问一次。 */
    | "sandbox-grant"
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

/** 还没打开任何网站的浏览器页面报的 scope。 */
const BLANK_BROWSER_SCOPE = "about:blank";

/**
 * 还没有目标应用的桌面界面报的 scope。
 *
 * 桌面界面**一次只对一个应用**——scope 就是那个应用的身份。目标还没选
 * 的时候它得报点什么，才看得了「现在没有目标」、再从这里切进某个应用。
 *
 * **不借浏览器的 `about:blank`**：那是一个 URL，摆在「在这台桌面上……」
 * 的回执里让人读不懂；而且一条只写了 `scope: "about:blank"` 的规则会同时
 * 认下两种界面，写规则的人未必是这个意思。带冒号是刻意的：bundle id 只
 * 有字母、数字、连字符和点，AUMID 总带 `!`，撞不上它。没有哪条按应用写
 * 的规则会匹配它，所以从这里出发的每一步照常过门——而「切进某个应用」
 * 那一步本来就按要切过去的那个应用判，不按它判。
 */
export const DESKTOP_NO_APP_SCOPE = "desktop:no-app";

/** scope 最多这么长。进回执和规则的东西不该是一整页。 */
const MAX_SCOPE_CHARS = 200;

/**
 * 核一遍 scope**确实是粗粒度的那一个**。
 *
 * **住在策略这一册**，因为它校的是 `{ what: "surface", scope }` 那一项
 * 的形状——而校同一个形状的地方不止一处：界面驱动报上来时要校，插件
 * 清单声明「会碰哪几台界面」时也要校。各写一份的话两处迟早分岔，而分
 * 岔的那一刻是「声明过的界面永远匹配不上真正的规则」。
 *
 * 这不能只写在注释里：一条完整 URL 塞进来，规则会变成一次性的
 * （`?page=2` 就不匹配了），而那截查询串会跟着策略主体进副作用账和
 * 安装摘要——那两处正是令牌最不该出现的地方。
 */
export function assertScope(kind: SurfaceKind, raw: string): string {
  if (raw.length === 0 || raw.length > MAX_SCOPE_CHARS) {
    throw createPrologueError(
      "UI_SCOPE_INVALID",
      `This surface reported a scope of ${String(raw.length)} characters; it must be between 1 and ${String(MAX_SCOPE_CHARS)}.`,
    );
  }
  if (kind === "browser") {
    /*
     * 首尾空白不算这一项的内容，先去掉再比——驱动多报一个空格不该让观察失败。
     */
    const trimmed = raw.trim();
    /*
     * 空白页没有 origin（`new URL("about:blank").origin` 是 `"null"`），
     * 可浏览器刚开出来就是它。给它一个固定的 scope，才看得了这一页、
     * 再从这里打开网址；没有哪条按网站写的规则会匹配它，所以从空白页
     * 出发的每一步照常要问。
     */
    if (trimmed === BLANK_BROWSER_SCOPE) return trimmed;
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw createPrologueError("UI_SCOPE_INVALID", "This browser surface reported a scope that is not a URL.");
    }
    // 一个 `@` 就是带了凭据那一段，哪怕是空的（`https://:@a.com`）——URL 解析后看不出来，按原文认。
    const authority = trimmed.replace(/^[^:/?#]+:\/\//, "").split(/[/?#]/)[0] ?? "";
    /*
     * **归一化成 origin**：大小写、默认端口、末尾那一个 `/` 都只是同一个
     * origin 的不同写法，收下并返回规范形（`HTTPS://Example.com:443/` →
     * `https://example.com`），规则才按同一个值比得上。
     *
     * 真带了凭据、路径、查询串或片段的仍然拒：`https://bank.example/pay?token=…`
     * 那截查询串会跟着声明进安装摘要，而插件清单那一侧不取这里的返回值。
     */
    if (
      authority.includes("@") ||
      url.username !== "" ||
      url.password !== "" ||
      (url.pathname !== "/" && url.pathname !== "") ||
      url.search !== "" ||
      url.hash !== ""
    ) {
      throw createPrologueError(
        "UI_SCOPE_INVALID",
        "A browser scope must be an origin — scheme, host and port, with no credentials, path, query or fragment.",
      );
    }
    if (url.origin === "null") {
      throw createPrologueError("UI_SCOPE_INVALID", "This browser surface reported a URL that has no origin.");
    }
    // 末尾那一个点（`example.com.`）是同一台主机的绝对写法，去掉才和规则比得上。
    return url.hostname.endsWith(".")
      ? `${url.protocol}//${url.hostname.slice(0, -1)}${url.port === "" ? "" : `:${url.port}`}`
      : url.origin;
  }
  /*
   * 桌面：**不收路径形状**。
   *
   * 按二进制文件在哪儿认应用是可伪造的——把一份可执行文件放到那个
   * 位置上，规则就认了它。要的是 bundle id / AUMID / 签名主体。
   */
  if (raw === DESKTOP_NO_APP_SCOPE) return raw;
  if (raw.startsWith("/") || raw.startsWith("~") || raw.includes("\\") || /^[A-Za-z]:/.test(raw)) {
    throw createPrologueError(
      "UI_SCOPE_INVALID",
      "A desktop scope must be a stable application identity (bundle id, AUMID, or signed publisher and product), not a filesystem path.",
    );
  }
  /*
   * **比「不是路径」再严一档，但不收成一条白名单正则。**
   *
   * 白名单收得住 bundle id（字母、数字、连字符、点），可签名主体加产品
   * 名里有空格、逗号、等号——Codex 的 Windows 一支正是按它认应用的，一
   * 条只认 bundle id 的正则会把那一整类驱动关在门外。所以只挡三样真的
   * 会出事的：
   *
   * - **首尾空白、控制字符。** 规则按精确值比：驱动报一个
   *   `com.apple.keychainaccess `，写给 `com.apple.keychainaccess` 的
   *   拒绝就悄悄认不上了。控制字符还会跟着 scope 进摘要和回执，把一行拆
   *   成两行。
   * - **URL。** 一个带 `://` 的「应用身份」多半是驱动把某个网址报了上来
   *   ——查询串里的令牌会跟着策略主体进副作用账。
   */
  if (raw.trim() !== raw || /\p{Cc}/u.test(raw)) {
    throw createPrologueError(
      "UI_SCOPE_INVALID",
      "A desktop scope must not carry leading or trailing whitespace or control characters; rules match it exactly.",
    );
  }
  if (raw.includes("://")) {
    throw createPrologueError(
      "UI_SCOPE_INVALID",
      "A desktop scope must be an application identity, not a URL.",
    );
  }
  return raw;
}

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

function assertValidToolNamePrefixes(rules: readonly PolicyRule[]): void {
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
  if (target.escalation === true) {
    return rule.escalation === true;
  }
  return extra === undefined || rule.escalation === true || grantsCover(rule.grants, extra);
}

/**
 * 求值顺序写死：**硬拒绝 → 地板拒绝 → 拒绝 → 人批过的（地板要问的除外，
 * 且只盖它批过的沙箱能力）→ 未知种类 → 逃出沙箱 → 沙箱内点名多要 → 询问
 * → 允许（含 App 注册的通配允许）→ 没人提到**。
 *
 * 前三档是地板与显式拒绝，「人批过的」是已有授权。App 注册的允许（包括
 * 不挑目标的通配允许）排在**询问之后**：任何一条询问规则都压得住它。总规范
 * 里「同域默认放行」那一档（`via: "scope_default"`）和去掉 `default-deny` 留给
 * 之后的种类收口切片。
 *
 * 这个顺序本身是硬边界。任何来源的 `allow` 都盖不过硬拒绝——包括
 * 钩子（钩子返回允许只是一个 `runtime` 来源的 allow，落在允许那一档）。
 */
export function evaluate(
  rules: readonly PolicyRule[],
  target: PolicyTarget,
  posture: Posture,
): PolicyDecision {
  assertValidToolNamePrefixes(rules);

  // 一、硬拒绝。危险全开也盖不过。
  if (alwaysDenies(target.subject) || grantsTouchHardSensitive(target.grants)) {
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

  /*
   * 四、人批过的（已有授权）。
   *
   * 排在**每一种再问前面**——未知种类、逃出沙箱、沙箱内点名多要、询问
   * 规则。人说过「以后别再问我这个」，任何一档询问压过它，「记住允许」
   * 就永远命中不了。排在所有拒绝后面，因为人能免掉的只是被问，**不是
   * 被拦**——公司不让的，人自己点一百次也还是不让。
   *
   * 但它只免掉**它批过的那种能力**：沙箱里批过的 `git commit` 不等于批过
   * 在沙箱外跑、或外加几条路径 / 出网——那几笔要盖得住的批准（见
   * `approvalCovers`），否则落到下面那几问。
   */
  const extra = grantsBeyondPosture(target.grants, posture);
  /*
   * **地板只能加严**：组织或项目要问的，人自己记过的批准免不掉——那一问不是他设的。
   */
  const floorAsks = rules.some(
    (rule) => rule.effect === "ask" && FLOOR_ORDER.includes(rule.source) && matches(rule, target),
  );
  const approved = floorAsks
    ? undefined
    : rules.find((rule) => rule.effect === "approved" && matches(rule, target) && approvalCovers(rule, target, extra));
  if (approved !== undefined) {
    return {
      outcome: "allow",
      reason: "standing-approval",
      why: approved.why,
      source: approved.source,
    };
  }

  // 五、未知种类：没人批过时必须问或拒，不能当只读放行。
  if (target.kind === "unknown") {
    return posture.approval === "never"
      ? { outcome: "deny", reason: "posture-never-denies" }
      : { outcome: "ask", reason: "unknown-kind", why: "This action's effect kind could not be classified." };
  }

  /*
   * 六、逃出沙箱的，没有盖得住的批准就再问。
   *
   * 排在普通允许**前面**：一条按命令写的允许、或沙箱里批过的批准，说的都是
   * 「在沙箱里跑这个」；要在沙箱外跑，得是人对逃出沙箱的那一笔批过（上一档）
   * 或这一次点头。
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
   * 六之二、沙箱内点名多要的，也一样：没有盖得住这些点名的批准就再问。
   *
   * 只问**档位里没有的**那部分——全开档下的路径、已开网时的网络本来
   * 就有，不算多要。
   */
  if (extra !== undefined) {
    return posture.approval === "never"
      ? { outcome: "deny", reason: "posture-never-denies" }
      : {
          outcome: "ask",
          reason: "sandbox-grant",
          why: `This command asks for more inside the sandbox (${describeSandboxGrants(extra)}), so it needs a fresh answer.`,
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

  // 八、允许（含 App 注册的通配允许）。
  const allow = rules.find((rule) => rule.effect === "allow" && matches(rule, target));
  if (allow !== undefined) {
    return { outcome: "allow", reason: "rule-allow", why: allow.why, source: allow.source };
  }

  // 九、没有任何规则提到它。
  return { outcome: "deny", reason: "default-deny" };
}

/**
 * 这条结论**是不是一句「收紧」**。`undefined` = 没意见。
 *
 * `evaluate` 答的是「这一笔准不准」，答不出来时默认拒绝。而一次动作
 * 过两层时，外面那层问的是另一句话：**你那套规则想不想把它收得更紧**。
 *
 * 拿前一句当后一句用的话，「没有哪条规则提到这个工具名」会被读成
 * 「这个工具名被禁了」——于是一套只按路径写的规则，会把每一次写都拒掉。
 *
 * 三种「放行」都不算收紧：**没人提到**、有条允许、人批过站着的。
 */
export function tightening(decision: PolicyDecision): PolicyOutcome | undefined {
  return decision.reason === "default-deny" ||
    decision.reason === "rule-allow" ||
    decision.reason === "standing-approval"
    ? undefined
    : decision.outcome;
}

/**
 * 两句收紧取更严的那句。**合并只往严的方向走。**
 *
 * 钩子和外层规则可能各说一句。取更松的那句等于让一层把另一层的收紧
 * 抹掉，而两层都只有加严的权力。
 */
export function stricter(
  one: PolicyOutcome | undefined,
  other: PolicyOutcome | undefined,
): PolicyOutcome | undefined {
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
): PolicyDecision {
  return evaluate(rules, target, posture);
}

/**
 * 一次执行冻住当时生效的权限来源。已冻住的 Run 不换新规则集——
 * 中途改规则不影响正在跑的那一次。
 *
 * 不挑目标、也不挑种类的通配 `allow` / `approved` 照收：那是 App 打开
 * 「同域默认放行」的写法。它仍然排在硬拒绝表、地板拒绝和任何显式拒绝
 * 之后，盖不过它们；出了这台 Runtime 的路径、网络和凭据边界由 Host 最终强制。
 */
export function freezeRules(rules: readonly PolicyRule[]): readonly PolicyRule[] {
  assertValidToolNamePrefixes(rules);
  return Object.freeze(rules.map(normalizeRuleScope));
}

/**
 * 规则那一侧的浏览器 scope 用**同一个**归一化：`https://Bank.example/` 写进规则，
 * 和驱动报上来的 `https://bank.example` 才比得上。只挑浏览器、或没说哪种界面却
 * 写了一个 URL 的那几条；桌面的应用身份原样留着。
 */
function normalizeRuleScope(rule: PolicyRule): PolicyRule {
  const match = rule.match;
  if (
    match?.what !== "surface" ||
    match.scope === undefined ||
    !(match.surface === "browser" || (match.surface === undefined && match.scope.includes("://")))
  ) {
    return rule;
  }
  const scope = assertScope("browser", match.scope);
  return scope === match.scope ? rule : { ...rule, match: { ...match, scope } };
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
 * 从这一笔的目标推一条记住用的规则。
 *
 * 工具按**名字**记，不锁这次的完整 JSON 参数：多传一个可选参数不该让同一句
 * 「以后别再问」失效。命令按**整条 argv 作前缀**记：命令行里一个开关就能把
 * 「试跑」变成「真删」（`git clean -n` / `-fdx`、`git reset --soft` / `--hard`），
 * 只有末尾多加的参数照样认得上；要放宽得人自己给 `match`。仍不替人放宽到别的
 * 主体：批了 `a.ts` 不等于批了 `b.ts`。类别由写回那一侧带上（见
 * `RememberedRules.applyRemember`）。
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
    return { what: "tool", name: subject.name };
  }
  if (subject.what === "surface") {
    /*
     * 三项全给。**「以后这一家都不用问我」不是这一步能推出来的**——
     * 人点头的是「在这一家上做这一件事」，把 `action` 省掉就等于顺手
     * 把上传也批了。要放宽得他自己再说一次。
     */
    return { what: "surface", surface: subject.surface, scope: subject.scope, action: subject.action };
  }
  return { what: "other", labelPrefix: subject.label };
}
