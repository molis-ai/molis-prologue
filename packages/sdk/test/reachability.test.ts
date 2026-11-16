import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = new URL("../src", import.meta.url).pathname;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const at = join(dir, name);
    if (statSync(at).isDirectory()) {
      out.push(...sources(at));
    } else if (at.endsWith(".ts")) {
      out.push(at);
    }
  }
  return out;
}

/**
 * **一个模块做出来了，不等于装配好的 Runtime 够得着它。**
 *
 * 这一条守的是一类反复出现的技术债：分册写着「引擎发」「模型点名」
 * 「对方发起」，而代码里只有那个纯函数——没人叫它。模块在、引擎不
 * 叫，和没有是一回事，可队列上那一格已经打了勾。
 *
 * 已经这么漏过四回：提炼（循环不调）、完成通知（没人叫）、同 Run 接管
 * （没有工具）、MCP 征求与资料（收不到 / 够不着）。
 *
 * **它抓的是「这个名字在引擎里一次都没出现」**——也就是上面那四回
 * 的样子：模块写完了，装配层压根没 import 它。抓不了「import 了但
 * 那一句调用被改没了」：那种要靠各自那册的行为用例，而它们都有。
 * 拿一个故意没接的名字（`driveBoard`）试过：它确实红。
 */
describe("引擎该叫的东西，装配层真的叫得到", () => {
  /**
   * 这几样**分册明说是引擎干的**，所以装配层必须提到它们。
   *
   * 名单是白名单不是黑名单：往里加一条比记得回来查一遍容易。
   */
  const ENGINE_MUST_REACH: readonly { readonly name: string; readonly why: string }[] = [
    { name: "createNotifier", why: "完成通知：分册写「引擎发」" },
    { name: "prepareHandoff", why: "同 Run 接管：分册写「模型点名接管目标」" },
    { name: "readMcpResource", why: "MCP 资料：活会话留在 Runtime 里，App 够不着" },
    { name: "readMcpPrompt", why: "MCP 提示模板：同上" },
    { name: "runCodeScript", why: "Code mode：脚本每一步要走同一道门" },
    { name: "runRecipe", why: "有限配方：引擎强制，不是靠提示词" },
    { name: "withReminders", why: "确定性提醒：触发点在引擎里" },
    { name: "createRegistryStore", why: "各域登记表落盘" },
    {
      name: "createPackRegistry",
      /*
       * 从「故意够不着」挪上来的。原来的理由是「注入点归消费 App」，
       * 而那句在真实调用链上不成立：包要在**建 Session 那一刻**注入，
       * 可 `sessions.create` 收不下它——App 无从注入。
       *
       * 它必须由引擎叫，还因为三样东西只有引擎手上有：工具目录只有
       * 一本（包的 Contract 不许另开），Host 能力表在握手回执里，而
       * 「这一次 Run 看得见哪些名字」是开跑那一刻求交出来的。
       */
      why: "场景包在建 Session 时注入：目录只有一本、能力表在引擎手上",
    },
    {
      name: "createUiControlOwner",
      /*
       * 也是从「故意够不着」挪上来的。原来的理由是「归浏览器/桌面控制
       * 那个场景」，而那句站不住：**「对谁动手」归策略管**——一条
       * 「可以点浏览器，但别碰网银」的规则住在 Runtime 的规则表上，
       * 不在某个场景里。接线留给场景，等于每个场景各自接一条副作用
       * 链，而那正是这一册最不能有的东西。
       *
       * 驱动仍然由 App 或插件提供（`attach`）。挪上来的是**接线**，
       * 不是驱动——SDK 还是一台浏览器都不带。
       */
      why: "界面动作要按这一家/这个应用判，而规则表在 Runtime 上",
    },
  ];

  /**
   * 「引擎这一侧」是哪两处。
   *
   * 装配根负责接线，而**循环也是引擎**：确定性提醒、提炼、护栏这几
   * 样的触发点就在循环里，不在装配根。只看装配根的话，接在循环上的
   * 那几样会被误报成「没人叫」。
   */
  const engine = [
    ...sources(join(SRC, "composition")),
    // 循环按阶段分在几个并列文件里：骨架 `loop.ts`、`loop-*.ts`。
    ...sources(join(SRC, "agent/core")).filter((one) => /\/loop(-[a-z-]+)?\.ts$/.test(one)),
  ]
    .map((one) => readFileSync(one, "utf8"))
    .join("\n");

  it.each(ENGINE_MUST_REACH.map((one) => [one.name, one.why] as const))(
    "**装配层叫得到 %s** —— %s",
    (name) => {
      expect(
        new RegExp(`\\b${name}\\b`).test(engine),
        `${name} 在装配层里一次都没出现：模块在、引擎不叫，和没有是一回事`,
      ).toBe(true);
    },
  );

  /**
   * 反过来那一半：**这几册装配根故意够不着**。
   *
   * 上面那张白名单守的是「分册说引擎干的，引擎却没叫」。这一张守的是
   * 另一个方向：**「装配根没接」是一次决定，不是一次遗漏**——而这两件
   * 事在代码里长得一模一样。
   *
   * 写下来之后有两个好处：读的人不用重新推一遍「这是不是漏了」；而
   * 真有人把某一册接上去的时候，这条会红，逼他把那一行挪到上面那张
   * 名单里——也就是**重新做一次决定**，而不是顺手接上。
   */
  const ASSEMBLY_MUST_NOT_REACH: readonly { readonly module: string; readonly why: string }[] = [
    { module: "data-source", why: "分册写「被谁组合：数据工作台」——接线归那个场景" },
    { module: "plugin", why: "装不装、启不启用是 App 的决定，各域登记也由 App 接" },
  ];

  it.each(ASSEMBLY_MUST_NOT_REACH.map((one) => [one.module, one.why] as const))(
    "**装配层故意够不着 %s** —— %s",
    (module) => {
      const root = sources(join(SRC, "composition"))
        .map((one) => readFileSync(one, "utf8"))
        .join("\n");
      expect(
        new RegExp(`\\.\\./\\.\\./${module}/`).test(root),
        `装配根现在够得着 ${module} 了。这可能是对的——但那是一次决定：` +
          `把它从「故意够不着」挪到 ENGINE_MUST_REACH，并写清引擎为什么该叫它。`,
      ).toBe(false);
    },
  );

  it("**对方发起的那一笔有人接**", () => {
    /*
     * MCP 征求那一条踩过的坑：帧读取把所有服务端请求整个丢掉，于是
     * 状态机永远等不到一次真请求。这里钉住传输层认得出它。
     */
    const stdio = readFileSync(join(SRC, "mcp/plugin/stdio.ts"), "utf8");
    expect(stdio).toContain("readServerRequest");
    expect(stdio).toContain("isElicitRequest");
  });

  it("**每一槽装配层都真的读**", () => {
    /*
     * 一槽在名单上却没人读，等于「说好可以换，换了没用」——而回执
     * 上还写着 app-supplied。
     */
    const slots = readFileSync(join(SRC, "runtime/core/slots.ts"), "utf8");
    const names = [...slots.matchAll(/^\s+"([a-z-]+)",$/gm)].map((one) => one[1]);
    // `host` 是装配根自己填的那一槽，App 填不了（见 ASSEMBLED_ONLY_SLOTS）。
    const appSettable = names.filter((one) => one !== "host");
    expect(appSettable.length).toBeGreaterThan(5);
    for (const slot of appSettable) {
      expect(engine.includes(`"${slot}"`), `槽 ${slot} 装配层没读`).toBe(true);
    }
  });

  it("**每一槽都有一份「换掉真的生效」的证据**", () => {
    // 光读不够：读了但没接进去的话，换了照样没用。
    const tests = sources(new URL("../test", import.meta.url).pathname)
      .map((one) => readFileSync(one, "utf8"))
      .join("\n");
    const slots = readFileSync(join(SRC, "runtime/core/slots.ts"), "utf8");
    const names = [...slots.matchAll(/^\s+"([a-z-]+)",$/gm)]
      .map((one) => one[1] as string)
      .filter((one) => one !== "host");
    for (const slot of names) {
      const quoted = tests.includes(`"${slot}"`);
      // 对象键可以不带引号写。
      const bare = new RegExp(`\\b${slot.replace(/-/g, "\\-")}\\s*:\\s*\\{`).test(tests);
      expect(quoted || bare, `槽 ${slot} 没有任何一处换掉它的用例`).toBe(true);
    }
  });

  it("**同一个概念不该有两条路**", () => {
    /*
     * `mcp/core/invoke` 里曾经有一个产 `text` 形态等待的
     * `elicitationToPending`，和 `mcp/core/elicit` 的 `questionnaire`
     * 那条并存——两条路做同一件事而结果不一样，而分册要的是后者。
     *
     * 删掉的时候差点连它做的脱敏一起删掉，所以这一条既钉「只有一条
     * 路」，也钉「那条路脱敏」。
     */
    const invoke = readFileSync(join(SRC, "mcp/core/invoke.ts"), "utf8");
    expect(invoke).not.toContain("elicitationToPending");
    const elicit = readFileSync(join(SRC, "mcp/core/elicit.ts"), "utf8");
    expect(elicit).toContain("redactMcpError");
  });
});
