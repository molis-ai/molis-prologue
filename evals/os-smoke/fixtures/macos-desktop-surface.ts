import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { platform, tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSurfaceRefusal,
  DESKTOP_NO_APP_SCOPE,
  type ExactRef,
  type ObservationKind,
  type SurfaceRefusalReason,
  type UiAction,
  type UiAssessment,
  type UiReadiness,
  type UiSurface,
} from "../../../packages/sdk/src/index.js";

/**
 * **一台真的 macOS 桌面驱动。**
 *
 * 和 `chrome-surface.ts` 同一个理由住在 test 里：SDK 不带任何驱动，这条没变；而 mock 能测
 * 状态机，不能当完成证据——一份只被假驱动实现过的合同看起来总是对的，因为假驱动是照着合同
 * 写的。
 *
 * **不装任何自动化库。** 只用系统自带的 `osascript -l JavaScript`（JXA：System Events 读窗口
 * 和菜单、按键；ObjC 桥上的 CoreGraphics 读会话状态、窗口表、发鼠标事件）和 `screencapture`。
 * 脚本是一份固定的文件，参数只经 argv 传 JSON——**不往代码里拼字符串**。
 *
 * **它跑在人的真电脑上，所以比合同还要保守：**
 *
 * - 只肯切到 `allowApps` 里的应用（默认只有 TextEdit），别的一律拒——测试写错了也碰不到别人。
 * - 每个注入的事件之前都核一遍：没锁屏、人不在用（最近 `quietMs` 内没有不是它自己发的输入）、
 *   前台正是目标应用、落点最上面那个窗口正是目标应用的。任何一样不对就拒，不注入。
 * - 不存盘、不关别人的窗口；自己开的文档不存就关，自己启动的应用自己退出。
 */

const DRIVER_JS = String.raw`
ObjC.import('CoreGraphics');
ObjC.import('Foundation');
ObjC.import('ApplicationServices');

function sessionState() {
  const raw = $.CGSessionCopyCurrentDictionary();
  const d = raw ? (ObjC.deepUnwrap(ObjC.castRefToObject(raw)) || {}) : {};
  const se = Application('System Events');
  let saver = false;
  try { saver = se.processes.whose({ name: 'ScreenSaverEngine' }).length > 0; } catch (e) { saver = false; }
  let trusted = false;
  try { trusted = se.uiElementsEnabled(); } catch (e) { trusted = false; }
  return {
    locked: d.CGSSessionScreenIsLocked === true,
    onConsole: d.kCGSSessionOnConsoleKey !== false,
    saver: saver,
    idleMs: Math.round($.CGEventSourceSecondsSinceLastEventType(1, 0xFFFFFFFF) * 1000),
    trusted: trusted,
  };
}

function windows() {
  const raw = $.CGWindowListCopyWindowInfo(1 | 16, 0);
  return raw ? (ObjC.deepUnwrap(ObjC.castRefToObject(raw)) || []) : [];
}

function processOf(bundle) {
  const found = Application('System Events').processes.whose({ bundleIdentifier: bundle });
  return found.length > 0 ? found[0] : null;
}

function pidOf(bundle) {
  const p = processOf(bundle);
  return p === null ? null : p.unixId();
}

function frontmost() {
  const found = Application('System Events').processes.whose({ frontmost: true });
  return found.length > 0 ? found[0].bundleIdentifier() : null;
}

/** A9：用系统命中测试判断实际落点；Dock 的透明全屏窗口矩形不代表它接收点击。 */
function ownerAt(x, y) {
  const element = Ref();
  const result = $.AXUIElementCopyElementAtPosition($.AXUIElementCreateSystemWide(), x, y, element);
  if (result !== 0) return null;
  const pid = Ref();
  return $.AXUIElementGetPid(element[0], pid) === 0 ? pid[0] : null;
}

function frontWindowOf(pid) {
  for (const w of windows()) {
    if (w.kCGWindowOwnerPID === pid && w.kCGWindowLayer === 0) return w;
  }
  return null;
}

const MOUSE = {
  left: { down: 1, up: 2, drag: 6, button: 0 },
  right: { down: 3, up: 4, drag: 7, button: 1 },
  middle: { down: 25, up: 26, drag: 27, button: 2 },
};

function postMouse(type, x, y, button, clicks) {
  const e = $.CGEventCreateMouseEvent(null, type, { x: x, y: y }, button);
  if (clicks) $.CGEventSetIntegerValueField(e, 1, clicks);
  $.CGEventPost(0, e);
}

const KEY_CODES = {
  return: 36, enter: 76, tab: 48, space: 49, delete: 51, backspace: 51, escape: 53, esc: 53,
  left: 123, right: 124, down: 125, up: 126, home: 115, end: 119, pageup: 116, pagedown: 121,
};
const MODIFIERS = {
  cmd: 'command down', command: 'command down', meta: 'command down',
  shift: 'shift down', alt: 'option down', option: 'option down',
  ctrl: 'control down', control: 'control down',
};

function run(argv) {
  const req = JSON.parse(argv[0]);
  const se = Application('System Events');
  let posted = 0;
  let lastPost = req.lastPostMs;
  const refuse = (reason) => JSON.stringify({ refused: reason, partial: posted > 0, lastPostMs: lastPost });

  /** 每个注入的事件之前都核一遍。不对就回一个拒绝，**不注入**。 */
  const gate = (points) => {
    const s = sessionState();
    if (!s.trusted) return 'driver-unavailable';
    if (s.locked || s.saver || !s.onConsole) return 'screen-locked';
    const sinceOurs = lastPost === null || lastPost === undefined ? Infinity : Date.now() - lastPost;
    // 最近一次输入比它自己最后发的那一下还新：那是人。
    if (s.idleMs < req.quietMs && s.idleMs + 150 < sinceOurs) return 'person-present';
    if (frontmost() !== req.target) return 'outside-target';
    const pid = pidOf(req.target);
    for (const p of points || []) {
      if (ownerAt(p[0], p[1]) !== pid) return 'outside-target';
    }
    return null;
  };
  const posted1 = () => { posted += 1; lastPost = Date.now(); };
  const delay = (s) => { $.NSThread.sleepForTimeInterval(s); };

  switch (req.op) {
    case 'state':
      return JSON.stringify(Object.assign(sessionState(), {
        frontmost: frontmost(),
        targetRunning: req.target ? processOf(req.target) !== null : null,
      }));
    case 'resolve': {
      // **不启动它**：只问 LaunchServices 这个身份对应的应用自己报的身份是什么。
      try { return JSON.stringify({ id: Application(req.app).id() }); }
      catch (e) { return JSON.stringify({ id: null }); }
    }
    case 'identity': {
      const pid = pidOf(req.target);
      // 目标没在跑也是一个说得出口的「这一窗是谁」：没有窗。执行前那一问会拿它比对。
      if (pid === null) return JSON.stringify({ identity: req.target + '#not-running' });
      const w = frontWindowOf(pid);
      return JSON.stringify({ identity: req.target + '#' + pid + '#' + (w ? w.kCGWindowNumber : 'none') });
    }
    case 'metadata': {
      const p = processOf(req.target);
      if (p === null) return JSON.stringify({ app: req.target, running: false, windows: [] });
      const out = [];
      for (const w of p.windows()) {
        let pos = null, size = null, name = null;
        try { pos = w.position(); size = w.size(); name = w.name(); } catch (e) {}
        out.push({ name: name, x: pos && pos[0], y: pos && pos[1], width: size && size[0], height: size && size[1] });
      }
      return JSON.stringify({ app: req.target, running: true, frontmost: frontmost() === req.target, windows: out });
    }
    case 'tree': {
      const p = processOf(req.target);
      if (p === null) return JSON.stringify({ app: req.target, running: false });
      let budget = 300;
      const walk = (el, depth) => {
        if (budget <= 0) return null;
        budget -= 1;
        const node = {};
        try { node.role = el.role(); } catch (e) {}
        try { const t = el.title(); if (t) node.title = String(t).slice(0, 200); } catch (e) {}
        try { const id = el.attributes.byName('AXIdentifier').value(); if (id) node.id = String(id).slice(0, 200); } catch (e) {}
        try { const d = el.description(); if (d) node.description = String(d).slice(0, 200); } catch (e) {}
        try { const v = el.value(); if (v !== null && v !== undefined && typeof v !== 'object') node.value = String(v).slice(0, 2000); } catch (e) {}
        try { const pos = el.position(); const size = el.size(); node.x = pos[0]; node.y = pos[1]; node.width = size[0]; node.height = size[1]; } catch (e) {}
        if (depth < 5) {
          let kids = [];
          try { kids = el.uiElements(); } catch (e) {}
          const children = [];
          for (const k of kids) { const c = walk(k, depth + 1); if (c) children.push(c); }
          if (children.length) node.children = children;
        }
        return node;
      };
      const ws = p.windows();
      return JSON.stringify({ app: req.target, window: ws.length ? walk(ws[0], 0) : null });
    }
    case 'frontWindow': {
      const pid = pidOf(req.target);
      const w = pid === null ? null : frontWindowOf(pid);
      return JSON.stringify({ number: w ? w.kCGWindowNumber : null });
    }
    case 'activate': {
      const s = sessionState();
      if (!s.trusted) return refuse('driver-unavailable');
      if (s.locked || s.saver || !s.onConsole) return refuse('screen-locked');
      const sinceOurs = lastPost === null || lastPost === undefined ? Infinity : Date.now() - lastPost;
      if (s.idleMs < req.quietMs && s.idleMs + 150 < sinceOurs) return refuse('person-present');
      const app = Application(req.app);
      const wasRunning = app.running();
      // launch 不发「打开」事件——TextEdit 不会因此弹出打开面板，也不会自己新开一份文档。
      if (!wasRunning) { app.launch(); posted1(); }
      // A9: launch/activate can return while a cold app is still starting; activate may leave Finder in front.
      // Wait for the actual process, then ask System Events to foreground that exact process once.
      for (let i = 0; i < 40 && processOf(req.app) === null; i += 1) delay(0.1);
      const launched = processOf(req.app);
      if (launched === null) return JSON.stringify({ error: 'the application process did not start' });
      const ready = sessionState();
      if (!ready.trusted) return refuse('driver-unavailable');
      if (ready.locked || ready.saver || !ready.onConsole) return refuse('screen-locked');
      if (ready.idleMs < req.quietMs && ready.idleMs + 150 < Date.now() - lastPost) return refuse('person-present');
      app.activate();
      launched.frontmost = true;
      posted1();
      for (let i = 0; i < 40 && frontmost() !== req.app; i += 1) delay(0.1);
      if (frontmost() !== req.app) {
        // 没到前台：多半是人在这几秒里点了别的应用。那就是人在用，**说清可能已经切了一半**。
        const after = sessionState();
        if (after.idleMs < req.quietMs) return refuse('person-present');
      }
      const foreground = frontmost();
      const process = processOf(req.app);
      return JSON.stringify({ ok: foreground === req.app, launched: !wasRunning, lastPostMs: lastPost,
        ...(foreground === req.app ? {} : { error: 'activation did not reach foreground: ' + JSON.stringify({
          target: req.app, foreground, running: app.running(), pid: process === null ? null : process.unixId(),
          windows: process === null ? 0 : process.windows.length,
        }) }),
      });
    }
    case 'pointer': {
      const m = MOUSE[req.button];
      const why = gate([[req.x, req.y]]);
      if (why) return refuse(why);
      for (let n = 1; n <= req.clicks; n += 1) {
        if (n > 1) { const again = gate([[req.x, req.y]]); if (again) return refuse(again); }
        postMouse(m.down, req.x, req.y, m.button, n); posted1();
        postMouse(m.up, req.x, req.y, m.button, n); posted1();
      }
      return JSON.stringify({ ok: true, lastPostMs: lastPost });
    }
    case 'hover': {
      const why = gate([[req.x, req.y]]);
      if (why) return refuse(why);
      postMouse(5, req.x, req.y, 0, 0); posted1();
      return JSON.stringify({ ok: true, lastPostMs: lastPost });
    }
    case 'drag': {
      const why = gate([[req.x, req.y], [req.toX, req.toY]]);
      if (why) return refuse(why);
      postMouse(1, req.x, req.y, 0, 1); posted1();
      const steps = 8;
      for (let i = 1; i <= steps; i += 1) {
        const again = gate([[req.x, req.y], [req.toX, req.toY]]);
        if (again) { postMouse(2, req.x, req.y, 0, 1); return refuse(again); }
        postMouse(6, req.x + (req.toX - req.x) * i / steps, req.y + (req.toY - req.y) * i / steps, 0, 0); posted1();
        delay(0.02);
      }
      postMouse(2, req.toX, req.toY, 0, 1); posted1();
      return JSON.stringify({ ok: true, lastPostMs: lastPost });
    }
    case 'scroll': {
      const why = gate([[req.x, req.y]]);
      if (why) return refuse(why);
      postMouse(5, req.x, req.y, 0, 0); posted1();
      // 像素单位；正的 dy 是「往下看更多」，滚轮值取反。
      const e = $.CGEventCreateScrollWheelEvent2(null, 0, 2, -Math.round(req.dy), -Math.round(req.dx), 0);
      $.CGEventPost(0, e); posted1();
      return JSON.stringify({ ok: true, lastPostMs: lastPost });
    }
    case 'keys': {
      const why = gate([]);
      if (why) return refuse(why);
      const mods = [];
      let main = null;
      for (const k of req.keys) {
        const lower = String(k).toLowerCase();
        if (MODIFIERS[lower]) mods.push(MODIFIERS[lower]); else main = lower;
      }
      if (main === null) return JSON.stringify({ error: 'a key combination needs one non-modifier key' });
      if (KEY_CODES[main] !== undefined) se.keyCode(KEY_CODES[main], { using: mods });
      else if (main.length === 1) se.keystroke(main, { using: mods });
      else return JSON.stringify({ error: 'this test driver does not know that key' });
      posted1();
      return JSON.stringify({ ok: true, lastPostMs: lastPost });
    }
    case 'type': {
      // 一小段一小段打，**每段之前都核一遍**——人中途接手就停，说清可能已经打了一部分。
      for (let i = 0; i < req.text.length; i += 6) {
        const why = gate([]);
        if (why) return refuse(why);
        se.keystroke(req.text.slice(i, i + 6)); posted1();
      }
      return JSON.stringify({ ok: true, lastPostMs: lastPost });
    }
    case 'menu': {
      const why = gate([]);
      if (why) return refuse(why);
      const p = processOf(req.target);
      let item = p.menuBars[0].menuBarItems.byName(req.path[0]);
      try { item.name(); } catch (e) { return JSON.stringify({ error: 'the target application has no such menu' }); }
      for (let i = 1; i < req.path.length; i += 1) {
        item = item.menus[0].menuItems.byName(req.path[i]);
        try { item.name(); } catch (e) { return JSON.stringify({ error: 'the target application has no such menu item' }); }
      }
      item.click(); posted1();
      return JSON.stringify({ ok: true, lastPostMs: lastPost });
    }
    case 'newDocument': {
      const te = Application(req.app);
      const wasRunning = te.running();
      if (!wasRunning) te.launch();
      const before = te.documents().map((d) => d.name());
      const doc = te.Document().make();
      return JSON.stringify({ name: doc.name(), launched: !wasRunning, before: before });
    }
    case 'documents': {
      const te = Application(req.app);
      if (!te.running()) return JSON.stringify({ running: false, names: [] });
      return JSON.stringify({ running: true, names: te.documents().map((d) => d.name()) });
    }
    case 'readDocument': {
      const te = Application(req.app);
      return JSON.stringify({ text: te.documents.byName(req.name).text() });
    }
    case 'closeDocument': {
      const te = Application(req.app);
      try { te.documents.byName(req.name).close({ saving: 'no' }); } catch (e) {}
      return JSON.stringify({ ok: true });
    }
    case 'quitIfEmpty': {
      const te = Application(req.app);
      if (!te.running()) return JSON.stringify({ quit: false, running: false });
      if (te.documents().length > 0) return JSON.stringify({ quit: false, running: true });
      te.quit({ saving: 'no' });
      return JSON.stringify({ quit: true });
    }
    case 'running':
      return JSON.stringify({ running: Application(req.app).running() });
    case 'quit': {
      const app = Application(req.app);
      if (app.running()) app.quit();
      return JSON.stringify({ ok: true });
    }
    case 'calculatorDisplay': {
      // 计算器显示区：AXScrollArea（StandardInputView）里那一段 AXStaticText 的值。
      const p = processOf('com.apple.calculator');
      if (p === null) return JSON.stringify({ display: null });
      const find = (el, depth) => {
        let id = null;
        try { id = el.attributes.byName('AXIdentifier').value(); } catch (e) {}
        if (id === 'StandardInputView') {
          for (const k of el.uiElements()) { try { if (k.role() === 'AXStaticText') return String(k.value()); } catch (e) {} }
        }
        if (depth > 6) return null;
        let kids = [];
        try { kids = el.uiElements(); } catch (e) {}
        for (const k of kids) { const hit = find(k, depth + 1); if (hit !== null) return hit; }
        return null;
      };
      const ws = p.windows();
      return JSON.stringify({ display: ws.length ? find(ws[0], 0) : null });
    }
  }
  return JSON.stringify({ error: 'unknown op' });
}
`;

const TEXTEDIT = "com.apple.TextEdit";

/** 这台机器上跑得了吗：macOS、有 osascript、这个进程被允许用辅助功能。**跑不了就照实跳过。** */
export function macDesktopAvailable(): { readonly ok: boolean; readonly why: string } {
  if (platform() !== "darwin") return { ok: false, why: "not macOS" };
  if (!existsSync("/usr/bin/osascript") || !existsSync("/usr/sbin/screencapture")) return { ok: false, why: "osascript or screencapture missing" };
  let why = "";
  // System Events 闲着会自己退出，第一次问要等它起来——给两次机会。
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const out = execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", 'Application("System Events").uiElementsEnabled()'], {
        encoding: "utf8",
        timeout: 30_000,
      }).trim();
      return out === "true" ? { ok: true, why: "" } : { ok: false, why: "accessibility is not granted to this process" };
    } catch (error) {
      why = `System Events could not be asked (${String((error as { message?: string }).message ?? "").split("\n")[0]?.slice(0, 120) ?? ""})`;
    }
  }
  return { ok: false, why };
}

/**
 * 问 LaunchServices：这个身份对应的应用**自己报的身份**是什么（不启动它）。没有这个应用就是
 * `null`。用来去系统那一侧核「scope 就是 bundle id」，不经这条链。
 */
export async function resolveApplication(app: string): Promise<string | null> {
  const d = driver();
  try {
    return (await d.call<{ id: string | null }>("resolve", { app })).id;
  } finally {
    rmSync(d.dir, { recursive: true, force: true });
  }
}

export interface MacDesktopSurface extends UiSurface {
  /** 真的叫去注入过几次（被它自己拒掉的不算）。 */
  readonly acts: () => number;
  /** 真的去拿过几次字节（截图、窗口、可访问性树）。 */
  readonly captures: () => number;
  /** 现在的会话状态，**绕开这条链**直接读。 */
  readonly state: () => Promise<{
    readonly locked: boolean;
    readonly onConsole: boolean;
    readonly saver: boolean;
    readonly idleMs: number;
    readonly trusted: boolean;
    readonly frontmost: string | null;
  }>;
}

export interface MacDesktopOptions {
  /** 一开始就以哪个应用为目标（它得已经在跑）。不给就是没有目标。 */
  readonly initialApp?: string;
  /** 只肯切到这几个应用。默认只有 TextEdit。 */
  readonly allowApps?: readonly string[];
  /** 最近这么久内有不是它自己发的输入，就算人在用。默认 3 秒。 */
  readonly quietMs?: number;
  /** 把要打的字从资源引用里取出来。不给就打引用的 id（和 Chrome 那台一样）。 */
  readonly resolveText?: (ref: ExactRef<"resource">) => Promise<string>;
}

interface Driver {
  call<T>(op: string, args?: Record<string, unknown>): Promise<T>;
  readonly dir: string;
}

function driver(): Driver {
  const dir = mkdtempSync(join(tmpdir(), "prologue-desktop-"));
  const script = join(dir, "driver.js");
  writeFileSync(script, DRIVER_JS, "utf8");
  return {
    dir,
    call<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
      return new Promise((resolve, reject) => {
        execFile(
          "/usr/bin/osascript",
          ["-l", "JavaScript", script, JSON.stringify({ op, ...args })],
          { timeout: 30_000, encoding: "utf8", cwd: dir },
          (error, stdout, stderr) => {
            if (error !== null) {
              reject(new Error(`the desktop driver failed during ${op}: ${stderr.trim() || error.message.split("\n")[0] || "unknown failure"}`));
              return;
            }
            try {
              resolve(JSON.parse(stdout.trim()) as T);
            } catch {
              reject(new Error("the desktop driver answered something unreadable"));
            }
          },
        );
      });
    },
  };
}

/**
 * 一台驱动外面的帮手：问计算器在不在跑、显示的是什么，**去应用那一侧核**，不经这条链。
 * 测试一开始记下它在不在跑；收尾时**只退出这一组测试自己启动的那一个**。
 */
export interface AppProbe {
  readonly running: () => Promise<boolean>;
  /** 计算器显示区的字（去掉方向控制符）。 */
  readonly calculatorDisplay: () => Promise<string | null>;
  readonly cleanUp: () => Promise<void>;
}

export async function appProbe(app: string): Promise<AppProbe> {
  const d = driver();
  const runningAtStart = (await d.call<{ running: boolean }>("running", { app })).running;
  return {
    running: async () => (await d.call<{ running: boolean }>("running", { app })).running,
    calculatorDisplay: async () => {
      const shown = (await d.call<{ display: string | null }>("calculatorDisplay", {})).display;
      return shown === null ? null : shown.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "").trim();
    },
    async cleanUp() {
      if (!runningAtStart) await d.call("quit", { app }).catch(() => undefined);
      rmSync(d.dir, { recursive: true, force: true });
    },
  };
}

/** 一台驱动外面的帮手：开 / 读 / 关 TextEdit 的文档，用来**去应用那一侧核**，不经这条链。 */
export interface TextEditProbe {
  readonly running: () => Promise<boolean>;
  readonly documents: () => Promise<readonly string[]>;
  readonly newDocument: () => Promise<{ readonly name: string; readonly launched: boolean; readonly before: readonly string[] }>;
  readonly read: (name: string) => Promise<string>;
  /** 自己开的那几份不存就关；自己启动的、里面已经没有文档了才退出。 */
  readonly cleanUp: () => Promise<void>;
  readonly frontWindowNumber: () => Promise<number | null>;
}

export function textEditProbe(): TextEditProbe {
  const d = driver();
  const opened: string[] = [];
  let launched = false;
  return {
    running: async () => (await d.call<{ running: boolean }>("running", { app: TEXTEDIT })).running,
    documents: async () => (await d.call<{ names: string[] }>("documents", { app: TEXTEDIT })).names,
    async newDocument() {
      const made = await d.call<{ name: string; launched: boolean; before: string[] }>("newDocument", { app: TEXTEDIT });
      opened.push(made.name);
      launched ||= made.launched;
      return made;
    },
    read: async (name) => (await d.call<{ text: string }>("readDocument", { app: TEXTEDIT, name })).text,
    frontWindowNumber: async () => (await d.call<{ number: number | null }>("frontWindow", { target: TEXTEDIT })).number,
    async cleanUp() {
      for (const name of opened.splice(0)) {
        await d.call("closeDocument", { app: TEXTEDIT, name }).catch(() => undefined);
      }
      if (launched) {
        await d.call("quitIfEmpty", { app: TEXTEDIT }).catch(() => undefined);
      }
      rmSync(d.dir, { recursive: true, force: true });
    },
  };
}

type Answer = { readonly ok?: boolean; readonly refused?: SurfaceRefusalReason; readonly partial?: boolean; readonly error?: string; readonly lastPostMs?: number };

export function createMacDesktopSurface(options: MacDesktopOptions = {}): MacDesktopSurface & { readonly stop: () => Promise<void> } {
  const d = driver();
  const allow = options.allowApps ?? [TEXTEDIT];
  const quietMs = options.quietMs ?? 3000;
  let target: string | undefined = options.initialApp;
  let lastPostMs: number | null = null;
  let acts = 0;
  let captures = 0;
  let open = true;

  const settle = (answer: Answer): void => {
    if (answer.lastPostMs !== undefined && answer.lastPostMs !== null) lastPostMs = answer.lastPostMs;
    if (answer.refused !== undefined) throw createSurfaceRefusal(answer.refused, { partial: answer.partial === true });
    if (answer.error !== undefined) throw new Error(answer.error);
  };

  const inject = async (op: string, args: Record<string, unknown>): Promise<void> => {
    if (target === undefined) throw createSurfaceRefusal("outside-target");
    const answer = await d.call<Answer>(op, { ...args, target, quietMs, lastPostMs });
    settle(answer);
    acts += 1;
  };

  const surface: MacDesktopSurface & { readonly stop: () => Promise<void> } = {
    kind: "desktop",
    async identity(): Promise<string> {
      if (target === undefined) return "no-app";
      const answer = await d.call<{ identity?: string; error?: string }>("identity", { target });
      if (answer.identity === undefined) throw new Error(answer.error ?? "no identity");
      return answer.identity;
    },
    async scope(): Promise<string> {
      return target ?? DESKTOP_NO_APP_SCOPE;
    },
    async readiness(): Promise<UiReadiness> {
      let s: { locked: boolean; onConsole: boolean; saver: boolean; idleMs: number; trusted: boolean; targetRunning: boolean | null };
      try {
        s = await d.call("state", { target: target ?? null });
      } catch {
        return "driver-unavailable";
      }
      if (!s.trusted) return "driver-unavailable";
      if (s.locked || s.saver || !s.onConsole) return "screen-locked";
      const sinceOurs = lastPostMs === null ? Number.POSITIVE_INFINITY : Date.now() - lastPostMs;
      if (s.idleMs < quietMs && s.idleMs + 150 < sinceOurs) return "person-present";
      if (target !== undefined && s.targetRunning === false) return "outside-target";
      return "ready";
    },
    async assess(action: UiAction): Promise<UiAssessment> {
      // 这台测试驱动只认两样：cmd+return（多数应用里是「发送」）和标题像「发送 / 删除」的菜单项。
      if (action.what === "key" && action.keys.map((k) => k.toLowerCase()).sort().join("+") === "cmd+return") {
        return { irreversible: true, why: "cmd+return usually sends" };
      }
      if (action.what === "menu" && /发送|send|删除|delete|付款|pay|提交|submit/iu.test(action.path.at(-1) ?? "")) {
        return { irreversible: true, why: `menu item ${action.path.at(-1) ?? ""}` };
      }
      return { irreversible: false };
    },
    async observe(kind: ObservationKind): Promise<Uint8Array> {
      if (!open) throw new Error("this desktop surface is closed");
      if (kind === "dom") throw new Error("a desktop window has no DOM");
      if (target === undefined) {
        // 没有目标应用：能说的只有「没有目标」。截图里什么都不该有，所以不拍。
        if (kind === "screenshot") throw createSurfaceRefusal("outside-target");
        captures += 1;
        return new TextEncoder().encode(JSON.stringify({ app: null, windows: [] }));
      }
      captures += 1;
      if (kind === "window-metadata") {
        return new TextEncoder().encode(JSON.stringify(await d.call("metadata", { target })));
      }
      if (kind === "accessibility-tree") {
        return new TextEncoder().encode(JSON.stringify(await d.call("tree", { target })));
      }
      // 截图：**只拍目标应用最前面那个窗口**，不拍整个屏幕。
      const front = await d.call<{ number: number | null }>("frontWindow", { target });
      if (front.number === null) throw createSurfaceRefusal("outside-target");
      const file = join(d.dir, `shot-${String(Date.now())}.png`);
      await new Promise<void>((resolve, reject) => {
        execFile("/usr/sbin/screencapture", ["-x", "-o", "-t", "png", `-l${String(front.number)}`, file], { timeout: 30_000 }, (error) => {
          if (error !== null) reject(createSurfaceRefusal("driver-unavailable"));
          else resolve();
        });
      });
      if (!existsSync(file)) throw createSurfaceRefusal("driver-unavailable");
      const bytes = new Uint8Array(readFileSync(file));
      rmSync(file, { force: true });
      return bytes;
    },
    async perform(action: UiAction): Promise<void> {
      if (!open) throw new Error("this desktop surface is closed");
      switch (action.what) {
        case "app": {
          if (!allow.includes(action.app)) {
            throw new Error("this test driver only ever drives the applications it was told it may drive");
          }
          // **身份正好相等才切。** 大小写、别名对不上就拒，不替它猜。
          const resolved = await d.call<{ id: string | null }>("resolve", { app: action.app });
          if (resolved.id !== action.app) throw new Error("no application has exactly that identity");
          const answer = await d.call<Answer & { launched?: boolean }>("activate", { app: action.app, quietMs, lastPostMs });
          settle(answer);
          if (answer.ok !== true) throw new Error("the application did not come to the front");
          target = action.app;
          acts += 1;
          return;
        }
        case "pointer":
          return inject("pointer", { x: action.x, y: action.y, button: action.button, clicks: action.clicks });
        case "hover":
          return inject("hover", { x: action.x, y: action.y });
        case "drag":
          return inject("drag", { x: action.x, y: action.y, toX: action.toX, toY: action.toY });
        case "scroll":
          return inject("scroll", { x: action.x, y: action.y, dx: action.dx, dy: action.dy });
        case "key":
          return inject("keys", { keys: action.keys });
        case "text": {
          const body = options.resolveText === undefined ? action.body.id : await options.resolveText(action.body);
          return inject("type", { text: body });
        }
        case "menu":
          return inject("menu", { path: action.path });
        case "wait":
          await new Promise((resolve) => setTimeout(resolve, Math.min(action.ms, 10_000)));
          acts += 1;
          return;
        case "navigate":
          throw new Error("a desktop surface does not navigate");
        case "upload":
        case "download":
          throw new Error("this test driver does not transfer files");
      }
    },
    async close(): Promise<void> {
      open = false;
    },
    acts: () => acts,
    captures: () => captures,
    state: () => d.call("state", { target: target ?? null }),
    async stop(): Promise<void> {
      open = false;
      rmSync(d.dir, { recursive: true, force: true });
    },
  };
  return surface;
}
