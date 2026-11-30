import { createPrologueError } from "../../kernel/core/index.js";
import type { EffectKind, PolicyRule, PolicySubject, RuleMatcher, SurfaceKind } from "./rules.js";

/*
 * 界面 scope 的**形状核与归一化**。策略主体 `{ what: "surface", scope }` 那一项只有一个
 * 判据：驱动报上来时、插件清单声明时、规则冻结时都走这里，三处才比得上同一个值。
 */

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
 * 规则那一侧的浏览器 scope 用**同一个**归一化：`https://Bank.example/` 写进规则，
 * 和驱动报上来的 `https://bank.example` 才比得上。只挑浏览器、或没说哪种界面却
 * 写了一个 URL 的那几条；桌面的应用身份原样留着。
 */
export function normalizeRuleScope(rule: PolicyRule): PolicyRule {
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

type SurfaceSubject = Extract<PolicySubject, { what: "surface" }>;

/**
 * 从一次界面动作推出来的「以后别再问」记到多宽。
 *
 * 默认记**这一家**（哪一台、哪个 origin / 应用身份），不锁动作：人批的是「AI 可以在这一家上操作」，点过一次之后
 * 打字、跳页不该再问（和 Molis Work 的 `operate:surface` 同一个意思）。三种仍按动作记：
 *
 * - **上传**：它把本机的一个文件送出去，批过「在这一家操作」不等于批过这个；
 * - **收不回的那一下**（`destructive`）：批过一次「发送」不等于批过这一家所有收不回的动作；
 * - **占位 scope**（`about:blank`、`desktop:no-app`）：那不是哪一家，记成整家等于记成「到处都行」。
 *
 * 嵌在页面里的 iframe 算顶层那一家：scope 是驱动报的顶层 origin。
 */
export function surfaceRememberMatch(subject: SurfaceSubject, kind: EffectKind | undefined): RuleMatcher {
  const perAction = subject.action === "upload" || kind === "destructive" ||
    subject.scope === BLANK_BROWSER_SCOPE || subject.scope === DESKTOP_NO_APP_SCOPE;
  return perAction
    ? { what: "surface", surface: subject.surface, scope: subject.scope, action: subject.action }
    : { what: "surface", surface: subject.surface, scope: subject.scope };
}

/** 一条人批过的规则盖不盖得住这一笔：上传只认点名了上传的那一条——整家的批准不替人批「把本机文件传出去」。 */
export function standingCoversUpload(rule: PolicyRule, subject: PolicySubject): boolean {
  if (subject.what !== "surface" || subject.action !== "upload") return true;
  return rule.match?.what === "surface" && rule.match.action === "upload";
}
