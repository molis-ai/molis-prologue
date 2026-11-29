import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type PrologueError, type Runtime } from "../../packages/sdk/src/index.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryHost } from "../../packages/sdk/src/testing/api/index.js";
import { chromeAvailable, launchChromeSurface, servePages, type ChromeSurface } from "./fixtures/chrome-surface.js";
import { fixtureSurfaceTarget } from "../../packages/sdk/test/fixtures/surface-target.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const PAGE = (title: string, note: string) => `<!doctype html>
<html><head><title>${title}</title></head>
<body style="margin:0">
  <div id="note" style="position:absolute;left:0;top:0;width:400px;height:60px">${note}</div>
  <button id="go" style="position:absolute;left:20px;top:100px;width:160px;height:40px"
    onclick="document.getElementById('note').textContent='CLICKED'">press me</button>
  <input id="box" style="position:absolute;left:20px;top:200px;width:300px;height:30px" />
  <input type="file" id="pick" style="position:absolute;left:20px;top:250px" onchange="
    const f = this.files[0];
    const r = new FileReader();
    r.onload = () =&gt; { document.getElementById('note').textContent = 'GOT ' + f.name + ' :: ' + r.result; };
    r.readAsText(f);" />
  <a id="grab" href="/blob.txt" download="blob.txt" style="position:absolute;left:20px;top:300px">grab</a>
</body></html>`;

/**
 * **真的开一台浏览器，把整条链跑一遍。**
 *
 * 这一组不重复上面那几组测过的状态机。它回答的是另一个问题：**那份
 * 窄口在真东西上站得住吗？** 假驱动是照着合同写的，所以它永远同意
 * 合同；只有真浏览器能说出「`scope()` 这个口，驱动那侧到底答不答得
 * 上来」。
 *
 * 不装任何自动化库，只说 CDP——净室笔记里「不学 Playwright 品牌绑死」
 * 那一条，验证它的办法就是不用任何一家也接得上。
 */
describe.skipIf(!chromeAvailable())("真实浏览器上的 Computer Use", () => {
  const started: ChromeSurface[] = [];
  const stopping: (() => Promise<void>)[] = [];

  afterEach(async () => {
    await Promise.all(started.splice(0).map(one => one.stop()));
    await Promise.all(stopping.splice(0).map(close => close()));
  });

  async function bench(rules: readonly unknown[] = [{ source: "user", effect: "allow", match: { what: "surface" } }]) {
    const site = await servePages({ "/": PAGE("one", "BEFORE"), "/next": PAGE("two", "SECOND PAGE") });
    stopping.push(site.close);
    const runtime: Runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: rules as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
    });
    const chrome = await launchChromeSurface(`${site.origin}/`);
    started.push(chrome);
    const target = runtime.surfaces.attach(chrome);
    return { runtime, chrome, target, site, nowMs: (await runtime.readClock()).wallTimeMs };
  }

  it("**看一眼 → 点一下，页面真的变了**", async () => {
    const kit = await bench();
    expect(await kit.chrome.textOnPage()).toContain("BEFORE");

    const seen = await kit.runtime.surfaces.observe({
      targetRef: kit.target.ref,
      kind: "dom",
      nowMs: kit.nowMs,
    });
    const proposal = await kit.runtime.surfaces.prepare({
      observationRef: seen.ref,
      // 那个按钮画在 (20,100)-(180,140)，点中心。
      action: { what: "pointer", x: 100, y: 120, button: "left", clicks: 1 },
      now: await kit.runtime.readClock(),
      nowMs: kit.nowMs,
    });
    expect(proposal.decision.outcome).toBe("allow");
    const receipt = await kit.runtime.surfaces.perform({
      effectRef: proposal.effect.ref,
      nowMs: kit.nowMs,
    });
    expect(receipt.state).toBe("completed");
    expect(receipt.actions).toBe(1);
    // **去页面上核，不看回执。** 回执说「做了」，这一行说「真的变了」。
    expect(await kit.chrome.textOnPage()).toContain("CLICKED");
  }, 60_000);

  it("**真实驱动答得出 origin，而 `identity` 上真的带着查询串**", async () => {
    /*
     * 这一条是整组里最要紧的：`scope()` 和 `identity()` 分成两个口这件
     * 事，只有在真浏览器上才看得出来驱动那侧说不说得清。
     */
    const kit = await bench();
    const identity = await kit.chrome.identity();
    const scope = await kit.chrome.scope();
    expect(scope).toBe(kit.site.origin);
    expect(identity.startsWith(kit.site.origin)).toBe(true);
    // 真实身份带着路径；scope 没有。这就是两个口的差别落在真东西上。
    expect(identity.length).toBeGreaterThan(scope.length);
    // 而它确实是纯 origin——形状核那一关在真值上过得去。
    expect(new URL(scope).origin).toBe(scope);
  }, 60_000);

  it("**同一家里翻一页：scope 不变，那一笔不作数**", async () => {
    /*
     * 假驱动上这一条是靠 `goTo()` 摆出来的。真浏览器上它自己就会发生
     * ——而这正是身份必须和 scope 分开的理由：`/` 和 `/next` 是同一个
     * origin，规则那一核过得去，拦住它的只能是身份。
     */
    const kit = await bench();
    const seen = await kit.runtime.surfaces.observe({
      targetRef: kit.target.ref,
      kind: "dom",
      nowMs: kit.nowMs,
    });
    const proposal = await kit.runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 100, y: 120, button: "left", clicks: 1 },
      now: await kit.runtime.readClock(),
      nowMs: kit.nowMs,
    });

    // 真的跳一页（走驱动自己那条路，不经这条链）。
    await kit.chrome.perform({ what: "navigate", url: `${kit.site.origin}/next` }, await fixtureSurfaceTarget(kit.chrome));
    const actsBefore = kit.chrome.acts();
    expect(await kit.chrome.scope()).toBe(kit.site.origin);

    const receipt = await kit.runtime.surfaces.perform({
      effectRef: proposal.effect.ref,
      nowMs: kit.nowMs,
    });
    expect(receipt.state).not.toBe("completed");
    expect(receipt.actions).toBe(0);
    // 驱动那侧一次都没被叫到。
    expect(kit.chrome.acts()).toBe(actsBefore);
    expect(await kit.chrome.textOnPage()).toContain("SECOND PAGE");
  }, 60_000);

  it("**跳到另一家：scope 变了，那一笔也不作数**", async () => {
    const kit = await bench();
    const other = await servePages({ "/": PAGE("other", "ELSEWHERE") });
    stopping.push(other.close);
    const seen = await kit.runtime.surfaces.observe({
      targetRef: kit.target.ref,
      kind: "dom",
      nowMs: kit.nowMs,
    });
    const proposal = await kit.runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 100, y: 120, button: "left", clicks: 1 },
      now: await kit.runtime.readClock(),
      nowMs: kit.nowMs,
    });
    await kit.chrome.perform({ what: "navigate", url: `${other.origin}/` }, await fixtureSurfaceTarget(kit.chrome));
    expect(await kit.chrome.scope()).toBe(other.origin);
    const receipt = await kit.runtime.surfaces.perform({
      effectRef: proposal.effect.ref,
      nowMs: kit.nowMs,
    });
    expect(receipt.actions).toBe(0);
  }, 60_000);

  it("**真浏览器 + 一台懒驱动：身份对得上，仍然零动作**", async () => {
    /*
     * 上面那条（跳到另一家）**杀不掉「去掉 scope 那一核」这个变异**，
     * 而那不是测试写坏了：在一台诚实的驱动上，换一家的同时完整 URL
     * 也变了，所以身份那一核自己就拦住了。
     *
     * scope 那一核存在的理由是**另一种驱动**：身份是驱动自己定义的
     * 不透明串，一台拿标签页 id 当身份的驱动跳站之后照样对得上。这一
     * 条就把那台驱动摆在真浏览器上——页面是真的换了，身份是真的没变。
     */
    const kit = await bench();
    const other = await servePages({ "/": PAGE("other", "ELSEWHERE") });
    stopping.push(other.close);

    // 真浏览器，外面套一层「身份永远是这个标签页」。
    const lazy = { ...kit.chrome, identity: async (): Promise<string> => "stable-tab" };
    const lazyTarget = kit.runtime.surfaces.attach(lazy);
    const seen = await kit.runtime.surfaces.observe({
      targetRef: lazyTarget.ref,
      kind: "dom",
      nowMs: kit.nowMs,
    });
    const proposal = await kit.runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 100, y: 120, button: "left", clicks: 1 },
      now: await kit.runtime.readClock(),
      nowMs: kit.nowMs,
    });
    await kit.chrome.perform({ what: "navigate", url: `${other.origin}/` }, await fixtureSurfaceTarget(kit.chrome));
    const actsBefore = kit.chrome.acts();

    // 页面真的换了一家，**而身份一个字都没变**。
    expect(await kit.chrome.scope()).toBe(other.origin);
    expect(await lazy.identity()).toBe("stable-tab");

    const receipt = await kit.runtime.surfaces.perform({
      effectRef: proposal.effect.ref,
      nowMs: kit.nowMs,
    });
    expect(receipt.actions).toBe(0);
    expect(kit.chrome.acts()).toBe(actsBefore);
  }, 60_000);

  it("**上传真的把本机文件送进了那一页**——这是往外送字节那条路", async () => {
    /*
     * 这一样是整套动作里最危险的：它是**把仓库送出去**那条路。所以
     * 它最需要真驱动证据——假驱动只会记一笔「做了 upload」，证明不了
     * 字节真的到了对面。
     */
    const kit = await bench();
    const dir = mkdtempSync(join(tmpdir(), "prologue-upload-"));
    const file = join(dir, "secret-note.txt");
    writeFileSync(file, "THE-PAYLOAD");

    const seen = await kit.runtime.surfaces.observe({
      targetRef: kit.target.ref,
      kind: "dom",
      nowMs: kit.nowMs,
    });
    const proposal = await kit.runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "upload", from: file.split("/").filter((one) => one.length > 0) },
      now: await kit.runtime.readClock(),
      nowMs: kit.nowMs,
    });
    // **摘要里写着送的是哪一个文件。** 「上传一个文件」里没有人要判断的那件事。
    expect(proposal.effect.proposal.summary).toContain("secret-note.txt");
    // **归的是「改外部」那一档**，不是本机。
    expect(proposal.effect.proposal.kind).toBe("mutate-external");

    const receipt = await kit.runtime.surfaces.perform({
      effectRef: proposal.effect.ref,
      nowMs: kit.nowMs,
    });
    expect(receipt.state).toBe("completed");
    // **去页面上核**：字节真的到了对面。
    const onPage = await kit.chrome.textOnPage();
    expect(onPage).toContain("secret-note.txt");
    expect(onPage).toContain("THE-PAYLOAD");
    rmSync(dir, { recursive: true, force: true });
  }, 60_000);

  it("**一条「哪儿都不许往外传」的规则，在真浏览器上零传输**", async () => {
    const kit = await bench([
      { source: "user", effect: "allow", match: { what: "surface" } },
      { source: "user", effect: "deny", match: { what: "surface", action: "upload" } },
    ]);
    const dir = mkdtempSync(join(tmpdir(), "prologue-upload-"));
    const file = join(dir, "secret-note.txt");
    writeFileSync(file, "THE-PAYLOAD");
    const seen = await kit.runtime.surfaces.observe({
      targetRef: kit.target.ref,
      kind: "dom",
      nowMs: kit.nowMs,
    });
    const proposal = await kit.runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "upload", from: file.split("/").filter((one) => one.length > 0) },
      now: await kit.runtime.readClock(),
      nowMs: kit.nowMs,
    });
    expect(proposal.decision.outcome).toBe("deny");
    const actsBefore = kit.chrome.acts();
    const receipt = await kit.runtime.surfaces.perform({
      effectRef: proposal.effect.ref,
      nowMs: kit.nowMs,
    });
    expect(receipt.actions).toBe(0);
    expect(kit.chrome.acts()).toBe(actsBefore);
    // **页面上一个字节都没到。**
    expect(await kit.chrome.textOnPage()).not.toContain("THE-PAYLOAD");
    rmSync(dir, { recursive: true, force: true });
  }, 60_000);

  it("**撞在地板表上的路径：准备阶段就拒，真浏览器上零传输**", async () => {
    /*
     * 这一笔的策略主体是**那一家网站**，而地板表管的是**路径**。不在
     * 准备阶段照它核一遍的话，一次往外传 `~/.ssh/id_rsa` 的上传根本
     * 不会问到 `.ssh` 那条。
     */
    const kit = await bench();
    const seen = await kit.runtime.surfaces.observe({
      targetRef: kit.target.ref,
      kind: "dom",
      nowMs: kit.nowMs,
    });
    const actsBefore = kit.chrome.acts();
    const refused = await kit.runtime.surfaces
      .prepare({
        observationRef: seen.ref,
        action: { what: "upload", from: ["Users", "someone", ".ssh", "id_rsa"] },
        now: await kit.runtime.readClock(),
        nowMs: kit.nowMs,
      })
      .then(
        () => undefined,
        (error: unknown) => error as PrologueError,
      );
    expect(refused?.code).toBe("UI_ACTION_DENIED");
    expect(kit.chrome.acts()).toBe(actsBefore);
  }, 60_000);

  it("**按 origin 的拒绝在真浏览器上也是零动作**", async () => {
    const site = await servePages({ "/": PAGE("bank", "BEFORE") });
    stopping.push(site.close);
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: [
        { source: "user", effect: "allow", match: { what: "surface" } },
        // 这一家：连看都不许。
        { source: "user", effect: "deny", match: { what: "surface", scope: site.origin } },
      ] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
    });
    const chrome = await launchChromeSurface(`${site.origin}/`);
    started.push(chrome);
    const target = runtime.surfaces.attach(chrome);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const refused = await runtime.surfaces
      .observe({ targetRef: target.ref, kind: "dom", nowMs })
      .then(
        () => undefined,
        (error: unknown) => error as PrologueError,
      );
    expect(refused?.code).toBe("UI_OBSERVATION_DENIED");
    expect(await chrome.textOnPage()).toContain("BEFORE");
  }, 60_000);

  it("**截图真的是 PNG，而且脱敏器真的跑过**", async () => {
    const site = await servePages({ "/": PAGE("shot", "BEFORE") });
    stopping.push(site.close);
    let redacted = 0;
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "allow", match: { what: "surface" } }] as NonNullable<
        Parameters<typeof createRuntime>[0]["rules"]
      >,
      surfaces: {
        redactScreenshot: async (bytes) => {
          redacted += 1;
          // PNG 的魔数。**真的是一张图**，不是一句占位。
          expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
          return bytes;
        },
      },
    });
    const chrome = await launchChromeSurface(`${site.origin}/`);
    started.push(chrome);
    const target = runtime.surfaces.attach(chrome);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "screenshot", nowMs });
    expect(redacted).toBe(1);
    // **正文只给引用。** 那一张图不在这份记录上。
    expect(seen.body.kind).toBe("resource");
  }, 60_000);

  it("**没装脱敏器：真浏览器上也是一张都没拍**", async () => {
    const site = await servePages({ "/": PAGE("noshot", "BEFORE") });
    stopping.push(site.close);
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "allow", match: { what: "surface" } }] as NonNullable<
        Parameters<typeof createRuntime>[0]["rules"]
      >,
    });
    const chrome = await launchChromeSurface(`${site.origin}/`);
    started.push(chrome);
    const target = runtime.surfaces.attach(chrome);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const refused = await runtime.surfaces
      .observe({ targetRef: target.ref, kind: "screenshot", nowMs })
      .then(
        () => undefined,
        (error: unknown) => error as PrologueError,
      );
    expect(refused?.code).toBe("UI_OBSERVATION_DENIED");
    // DOM 还看得了——拦的是截图那一种，不是这台界面。
    await expect(
      runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs }),
    ).resolves.toBeDefined();
  }, 60_000);
});
