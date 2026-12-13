import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import type { ObservationKind, UiAction, UiSurface } from "../../../packages/sdk/src/index.js";

/**
 * **一台真的浏览器。**
 *
 * 这一份住在 test 里，不在 `src/` ——SDK 不带任何驱动，这条没变。它
 * 存在是因为另一条规矩：**mock 能测状态机，不能当完成证据**。一份只
 * 被假驱动实现过的合同看起来总是对的，因为假驱动是照着合同写的。
 *
 * 只用 CDP，不装任何自动化库：净室笔记里「不学 Playwright 品牌绑死」
 * 说的就是这件事，而验证它的办法就是**不用任何一家**也接得上。
 */

// 必须显式选择测试引擎，绝不隐式使用日常浏览器或既有资料。
const CHROME = process.env.PROLOGUE_TEST_CHROME ?? process.env.MOLIS_WORK_TEST_CHROME ?? "";

export const chromeAvailable = (): boolean =>
  CHROME.startsWith("/") && existsSync(CHROME) && !realpathSync(CHROME).includes("/Google Chrome.app/");

interface Cdp {
  send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  close(): void;
}

async function connect(url: string): Promise<Cdp> {
  const socket = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => {
      resolve();
    });
    socket.addEventListener("error", () => {
      reject(new Error("could not open the devtools socket"));
    });
  });
  let nextId = 0;
  const waiting = new Map<number, { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }>();
  socket.addEventListener("message", (event: MessageEvent) => {
    const frame = JSON.parse(String(event.data)) as {
      id?: number;
      result?: Record<string, unknown>;
      error?: { message?: string };
    };
    if (frame.id === undefined) {
      // 事件帧。这一份驱动不订阅事件，丢掉就行。
      return;
    }
    const held = waiting.get(frame.id);
    waiting.delete(frame.id);
    if (frame.error !== undefined) {
      held?.reject(new Error(frame.error.message ?? "devtools said no"));
      return;
    }
    held?.resolve(frame.result ?? {});
  });
  return {
    async send(method, params = {}) {
      nextId += 1;
      const id = nextId;
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
        setTimeout(() => {
          if (waiting.delete(id)) {
            reject(new Error(`${method} did not answer`));
          }
        }, 10_000).unref?.();
      });
    },
    close() {
      socket.close();
    },
  };
}

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms).unref?.();
  });

/** 起两台只回一页的服务器，**为的是有两个真的 origin**。 */
export async function servePages(
  pages: Readonly<Record<string, string>>,
): Promise<{ readonly origin: string; readonly close: () => Promise<void>; readonly server: Server }> {
  const server = createServer((request, response) => {
    const path = (request.url ?? "/").split("?")[0] ?? "/";
    const body = pages[path];
    if (body === undefined) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("no such page");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(body);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    server,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        // The fixture owns every connection; speculative browser sockets must
        // not keep teardown waiting after all assertions are done.
        server.closeAllConnections();
      }),
  };
}

export interface ChromeSurface extends UiSurface {
  /** 这一份驱动真的被叫了几次 `perform`。 */
  readonly acts: () => number;
  /** 直接读一眼页面上的文字，**绕开这条链**——用来核「那一下真的发生了」。 */
  readonly textOnPage: () => Promise<string>;
  readonly stop: () => Promise<void>;
}

export async function launchChromeSurface(startAt: string): Promise<ChromeSurface> {
  if (!chromeAvailable()) throw new Error("Set PROLOGUE_TEST_CHROME to a dedicated test browser.");
  const profile = mkdtempSync(join(tmpdir(), "prologue-cdp-"));
  const chrome: ChildProcess = spawn(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let launchError: Error | undefined;
  chrome.once("error", error => { launchError = error; });
  let closeCdp: (() => void) | undefined;
  const stop = async (): Promise<void> => {
    closeCdp?.();
    if (chrome.pid !== undefined && chrome.exitCode === null && chrome.signalCode === null) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const exited = new Promise<void>((resolve) => chrome.once("exit", () => resolve()));
      chrome.kill();
      await Promise.race([exited, new Promise<void>((resolve) => { timer = setTimeout(resolve, 2000); })]);
      if (timer !== undefined) clearTimeout(timer);
      if (chrome.exitCode === null && chrome.signalCode === null) { chrome.kill("SIGKILL"); await exited; }
    }
    rmSync(profile, { recursive: true, force: true });
  };
  try {
  // 端口是 0，真实端口写在 profile 里的这个文件的第一行。
  const portFile = join(profile, "DevToolsActivePort");
  let port = "";
  for (let tries = 0; tries < 120 && port === ""; tries += 1) {
    await wait(100);
    if (launchError) throw launchError;
    if (chrome.exitCode !== null || chrome.signalCode !== null) throw new Error("test browser exited before startup");
    if (existsSync(portFile)) {
      const first = readFileSync(portFile, "utf8").split("\n")[0] ?? "";
      if (first.trim().length > 0) {
        port = first.trim();
      }
    }
  }
  if (port === "") {
    throw new Error("chrome never reported a devtools port");
  }

  // 专用 target 由夹具创建，不把启动时尚未导航的 about:blank 当作目标文档。
  const targetResponse = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" });
  if (!targetResponse.ok) throw new Error("chrome could not create a dedicated page target");
  const target = await targetResponse.json() as { webSocketDebuggerUrl: string };
  const socketUrl = target.webSocketDebuggerUrl;

  const cdp = await connect(socketUrl);
  closeCdp = () => cdp.close();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  const navigation = await cdp.send("Page.navigate", { url: new URL(startAt).href });
  if (typeof navigation.errorText === "string") throw new Error(`chrome navigation failed: ${navigation.errorText}`);

  const evaluate = async (expression: string): Promise<string> => {
    const result = (await cdp.send("Runtime.evaluate", { expression, returnByValue: true })).result as {
      value?: unknown;
    };
    return String(result.value ?? "");
  };

  // A DevTools target exists before its requested document has loaded.
  // Readiness must refer to that document, not the initial about:blank page.
  const readyExpression = `location.href === ${JSON.stringify(new URL(startAt).href)} && document.readyState === "complete"`;
  const deadline = Date.now() + 10_000;
  let loaded = false;
  while (Date.now() < deadline) {
    if (await evaluate(readyExpression) === "true") { loaded = true; break; }
    await wait(25);
  }
  if (!loaded) {
    const state = await evaluate("JSON.stringify({url:location.href,ready:document.readyState,title:document.title,text:document.body?.innerText?.slice(0,200)})");
    throw new Error(`chrome target did not load its requested document: ${state}`);
  }

  let acts = 0;
  let open = true;

  return {
    kind: "browser",
    /*
     * **完整 URL。** 这正是分册里说的那个「浏览器里就是完整 URL，
     * `?token=` 常待在那儿」——所以它只留在这一册内部。
     */
    identity: () => evaluate("location.href"),
    /*
     * **只到 origin。** 真实驱动这一侧要自己截，因为只有它知道这台
     * 界面的「属于谁」长什么样。
     */
    scope: () => evaluate("location.origin"),
    async observe(kind: ObservationKind): Promise<Uint8Array> {
      if (!open) {
        throw new Error("this browser is closed");
      }
      if (kind === "screenshot") {
        const shot = (await cdp.send("Page.captureScreenshot", { format: "png" })) as { data?: string };
        return Uint8Array.from(Buffer.from(String(shot.data ?? ""), "base64"));
      }
      if (kind === "accessibility-tree") {
        await cdp.send("Accessibility.enable");
        const tree = await cdp.send("Accessibility.getFullAXTree");
        return new TextEncoder().encode(JSON.stringify(tree));
      }
      if (kind === "window-metadata") {
        return new TextEncoder().encode(await evaluate("JSON.stringify({title:document.title})"));
      }
      return new TextEncoder().encode(await evaluate("document.documentElement.outerHTML"));
    },
    async perform(action: UiAction): Promise<void> {
      if (!open) {
        throw new Error("this browser is closed");
      }
      acts += 1;
      switch (action.what) {
        case "pointer": {
          const shared = { x: action.x, y: action.y, button: action.button, clickCount: action.clicks };
          await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...shared });
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...shared });
          return;
        }
        case "key": {
          for (const key of action.keys) {
            await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, text: key.length === 1 ? key : undefined });
            await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key });
          }
          return;
        }
        case "text": {
          /*
           * **要打的字在资源引用里。** 真实驱动拿到的是引用，不是正文
           * ——这一份测试驱动解不开资源库，所以它打的是引用的 id。
           * 这本身就是一条证据：**动作里确实没有那一整段字**。
           */
          await cdp.send("Input.insertText", { text: action.body.id });
          return;
        }
        case "navigate": {
          await cdp.send("Page.navigate", { url: action.url });
          await wait(300);
          return;
        }
        case "wait": {
          await wait(action.ms);
          return;
        }
        case "upload": {
          /*
           * **真的把一个本机文件交给这一页。**
           *
           * 这是这套动作里最危险的一样——它是把字节送出这台机器那条
           * 路。所以它要有真驱动证据：`DOM.setFileInputFiles` 之后，
           * 页面那侧读得到文件名和正文，才算真的送到了。
           */
          const doc = (await cdp.send("DOM.getDocument")) as { root?: { nodeId?: number } };
          const found = (await cdp.send("DOM.querySelector", {
            nodeId: doc.root?.nodeId ?? 0,
            selector: "input[type=file]",
          })) as { nodeId?: number };
          if ((found.nodeId ?? 0) === 0) {
            throw new Error("this page has no file input");
          }
          await cdp.send("DOM.setFileInputFiles", {
            nodeId: found.nodeId,
            files: [`/${action.from.join("/")}`],
          });
          await wait(200);
          return;
        }
        case "download": {
          /*
           * 让这一页把东西落到本机的哪儿。**目录先说定，再点。**
           */
          await cdp.send("Browser.setDownloadBehavior", {
            behavior: "allow",
            downloadPath: `/${action.to.slice(0, -1).join("/")}`,
          });
          await evaluate("document.getElementById('grab')?.click()");
          await wait(600);
          return;
        }
      }
    },
    async close(): Promise<void> {
      open = false;
      cdp.close();
    },
    acts: () => acts,
    textOnPage: () => evaluate("document.body.innerText"),
    async stop(): Promise<void> { open = false; await stop(); },
  };
  } catch (error) {
    await stop();
    throw error;
  }
}
