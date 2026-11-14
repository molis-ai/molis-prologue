import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = new URL("../../..", import.meta.url).pathname;
const SRC = new URL("../src", import.meta.url).pathname;
const TEST = new URL("../test", import.meta.url).pathname;
const LEDGER = join(REPO, "docs/product/requirements/programs/migration-ledger.md");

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
 * **迁移约束是一段程序，不是一种引擎能力。**
 *
 * 所以这一册没有 `core/`——它落成的是**几条机械守卫**加一张处置账。
 * 一句「迁完了」不可查；下面每一条都可查。
 */
describe("迁移约束", () => {
  const files = sources(SRC);

  it("**运行时不依赖 Adeptify 包或源码路径**", () => {
    /*
     * 「独立」那一条。作者授权过必要时把最小源码拷进来改造，但**拷进来
     * 的是我们的文件**——不是一条指回旧仓库的 import，也不是一个子模块。
     */
    const offenders = files.filter((at) => /adeptify/i.test(readFileSync(at, "utf8")));
    expect(offenders.map((at) => relative(SRC, at))).toEqual([]);
  });

  it("**`Archive/` 不进构建**", () => {
    /*
     * `Archive/` 是只读的行为参考。一条 import 指过去，它就成了生产
     * 依赖——而它是按旧假设写的。
     */
    const offenders = files.filter((at) => /from\s+["'][^"']*Archive\//.test(readFileSync(at, "utf8")));
    expect(offenders.map((at) => relative(SRC, at))).toEqual([]);
  });

  it("**装的是发布包，不是仓库旁路**", () => {
    /*
     * 「安装形态」那一条：`file:` / `link:` / `portal:` 这几种协议指的
     * 都是本机路径。它们在开发机上跑得通，在别人机器上装不出同一份。
     */
    const manifests = ["package.json", "packages/sdk/package.json"]
      .map((one) => join(REPO, one))
      .filter((one) => existsSync(one));
    expect(manifests.length).toBeGreaterThan(0);
    for (const at of manifests) {
      const text = readFileSync(at, "utf8");
      expect(/"(?:file|link|portal):/.test(text), relative(REPO, at)).toBe(false);
    }
  });

  it("**没有偷偷长出来的兼容层**", () => {
    /*
     * 「兼容层可删」那一条的前半段：现在**一个都还没有**。
     *
     * 有了之后这条测试会红——那正是它该做的：兼容层必须是一次明写的
     * 决定，附上它覆盖哪一族调用、谁还在用、什么时候删。新 API 不继承
     * 过宽的历史表面，靠的就是「加一个兼容层要先改一条测试」。
     */
    /*
     * 按**整段文件名**比，不按子串。
     *
     * 第一版写的是子串，于是 `anthropic-compatible.ts` 和
     * `openai-compatible.ts` 全被当成兼容层——那两个是协议适配器，
     * 是这套设计里正经的一层。
     */
    /*
     * 唯一允许的例外：MEM-40 的旧记忆采用是**产品能力**，不是无主兼容。
     * 旧 shape 只允许在 `legacy-memory.ts` 这一处解码，普通读仍按当前
     * shape；范围与退出条件见 `docs/product/requirements/modules/memory/write-recall.md`
     * 的「持久采用」。例外只减不增：再加一个兼容文件会让这条测试红。
     */
    const COMPAT_EXCEPTIONS = new Set(["memory/core/legacy-memory.ts"]);
    const named = files
      .filter((at) =>
        relative(SRC, at)
          .split("/")
          .some((part) => /^(?:compat|legacy|shim)(?:[-.]|$)/i.test(part)),
      )
      .map((at) => relative(SRC, at))
      .filter((one) => !COMPAT_EXCEPTIONS.has(one));
    expect(named).toEqual([]);
  });

  it("**派出去只有一条链**", () => {
    /*
     * 「单调用链」那一条落在代码上：**开派出许可只有一处**。
     *
     * 两处的话，同一个幂等键就能同时发给两个引擎——而栅栏是按指纹算
     * 的，两条链各算各的。
     */
    const openers = files.filter((at) => /\.openDispatch\(/.test(readFileSync(at, "utf8")));
    // Host 那几个插件**实现**它，不叫它——叫它的从头到尾只有链。
    expect(openers.map((at) => relative(SRC, at)).sort()).toEqual(["effect-policy/core/dispatch.ts"]);
  });

  it("**真实检查没跑就要标明，不能写成通过**", () => {
    /*
     * 「未跑的真实检查必须标明」那一条。
     *
     * 一条打真服务的用例在没有密钥时**跳过**，报告里看得出它没跑；
     * 悄悄绿掉的话，「四个消费者各自过关」就只是一句话。
     */
    const live = readdirSync(TEST).filter((one) => one.endsWith(".live.test.ts"));
    expect(live.length).toBeGreaterThan(0);
    const wrong = live.filter((one) => {
      const text = readFileSync(join(TEST, one), "utf8");
      /*
       * 判据是「它去读那把真钥匙了吗」，不是「它提到过 API_KEY 吗」。
       *
       * 第一版按后者判，于是 `skill-install.live.test.ts` 被误报了：
       * 它里面那个 `OPENAI_API_KEY` 是**夹具正文**——一份故意可疑的
       * 包，用来验扫描器拦不拦得住。它自己一把钥匙都不要。
       */
      return /\.env\.local/.test(text) && !/skipIf/.test(text);
    });
    expect(wrong).toEqual([]);
  });
});

/**
 * **Nexus 那些可跨 App 的机制，各自去了哪。**
 *
 * 「不能因为产品退役整包丢掉」要可查，所以有一张表；而一张没人核对的
 * 表会慢慢变成愿望清单，所以这几条逐行核它。
 */
describe("Nexus 处置账", () => {
  const ledger = readFileSync(LEDGER, "utf8");
  const rows = ledger
    .split("\n")
    .filter((line) => line.startsWith("| ") && !line.startsWith("| ---") && !line.startsWith("| 机制"))
    .map((line) => line.split("|").map((cell) => cell.trim()))
    .map((cells) => ({ what: cells[1] ?? "", decision: cells[2] ?? "", at: cells[3] ?? "", why: cells[4] ?? "" }));

  it("**解析得出东西来**——不然下面几条等于什么也没测", () => {
    expect(rows.length).toBeGreaterThan(10);
  });

  it("**`migration.md` 点名的每一样都在表上**", () => {
    /*
     * 名单抄自迁移约束那一句：「可跨 App 的会话、任务图、角色、计划、
     * 干预、上下文、结果、收获、等人、回调用、隐私、用量、工人等」。
     */
    const named = [
      "会话",
      "任务图",
      "角色",
      "计划",
      "干预",
      "上下文",
      "结果",
      "收获",
      "等人",
      "回调用",
      "隐私",
      "用量",
      "工人",
    ];
    const missing = named.filter((one) => !rows.some((row) => row.what === one));
    expect(missing, "这几样点过名但表上没有").toEqual([]);
  });

  it("**每一行都有一个决定**，而且是那四种里的", () => {
    const allowed = new Set(["留下", "重塑", "归 App", "删除"]);
    const wrong = rows.filter((one) => !allowed.has(one.decision)).map((one) => `${one.what}：${one.decision}`);
    expect(wrong).toEqual([]);
  });

  it("**说「留下 / 重塑」的，落点得真的打得开**", () => {
    /*
     * 一张没人核对的表会慢慢变成愿望清单。这一条让它变不成：写了一个
     * 不存在的文件，测试当场红。
     */
    const broken = rows
      .filter((one) => one.decision === "留下" || one.decision === "重塑")
      .map((one) => ({ what: one.what, at: one.at.replace(/`/g, "") }))
      .filter((one) => !existsSync(join(REPO, one.at)))
      .map((one) => `${one.what} → ${one.at}`);
    expect(broken, "这几行的落点不存在").toEqual([]);
  });

  it("**说「删除」的，必须写清是界面、是壳，还是已被替代**", () => {
    const unexplained = rows
      .filter((one) => one.decision === "删除")
      .filter((one) => !/界面|壳|替代/.test(one.why))
      .map((one) => one.what);
    expect(unexplained, "删掉了但没说为什么").toEqual([]);
  });

  it("**「重塑」得说清换了什么**", () => {
    // 只写「重塑」而不说换了什么，等于没有决定——下一个人还得再想一遍。
    const thin = rows.filter((one) => one.decision === "重塑" && one.why.length < 30).map((one) => one.what);
    expect(thin).toEqual([]);
  });
});
