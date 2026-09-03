import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * JS 侧和 Rust 侧的命令契约。
 *
 * 这条线**只在 webview 里才走得到**：JS `invoke` 一个名字、带一组键，
 * Tauri 把它路由到 Rust 那个函数。而这个仓库没有 webview——桌面证据是
 * 在 Rust 侧直接调命令层拿到的，那一侧根本不经过 JS 的这些名字和键。
 *
 * 所以「装到 FlyLeaf 里点一下才发现拼错了」是这里最可能的失败。改成
 * 机械对账：**把两边都解析出来，逐个比**。这不需要 webview，但它挡住的
 * 正是 webview 里那一类问题。
 */
const RUST = fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/lib.rs", import.meta.url));
const JS_FILES = [
  fileURLToPath(new URL("../src/host/plugin/tauri.ts", import.meta.url)),
  fileURLToPath(new URL("../src/host/plugin/tauri-storage.ts", import.meta.url)),
];

/** Tauri 把 JS 的 camelCase 键转成 Rust 的 snake_case 参数名。 */
function toSnake(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/** Rust 里 `#[tauri::command]` 的函数名和它收的参数名。 */
function readRustCommands(): Map<string, Set<string>> {
  const source = readFileSync(RUST, "utf8");
  const commands = new Map<string, Set<string>>();
  const pattern = /#\[tauri::command\]\s*(?:pub\s+)?(?:async\s+)?fn\s+([a-z_0-9]+)\s*\(([^)]*)\)/g;
  for (const match of source.matchAll(pattern)) {
    const name = match[1] as string;
    const params = new Set<string>();
    for (const raw of (match[2] as string).split(",")) {
      const trimmed = raw.trim();
      if (trimmed.length === 0) {
        continue;
      }
      const at = trimmed.indexOf(":");
      if (at < 0) {
        continue;
      }
      const param = trimmed.slice(0, at).trim();
      const type = trimmed.slice(at + 1).trim();
      /*
       * 按**类型**分辨谁是 Tauri 注入的，不按名字。
       *
       * 第一版按名字排除了 `app`——结果把 `handshake(app: AppIdentity)`
       * 这个真参数当成了 Tauri 的 `AppHandle`。名字会撞，类型不会。
       */
      if (param.startsWith("_") || /^(?:State<|AppHandle|Window|WebviewWindow|tauri::)/.test(type)) {
        continue;
      }
      params.add(param);
    }
    commands.set(name, params);
  }
  return commands;
}

/** JS 里每一次 `call("name", { ... })` 用的名字和键。 */
function readJsCalls(): { name: string; keys: string[]; where: string }[] {
  const calls: { name: string; keys: string[]; where: string }[] = [];
  for (const file of JS_FILES) {
    const source = readFileSync(file, "utf8");
    // `call("x", { a, b: c })` 和 `api.invoke(\`${PLUGIN}|x\`, { ... })` 两种写法。
    const pattern = /(?:call\(\s*"([a-z_0-9]+)"|invoke\(\s*`\$\{PLUGIN\}\|([a-z_0-9]+)`)\s*,\s*\{([^}]*)\}/g;
    for (const match of source.matchAll(pattern)) {
      const name = (match[1] ?? match[2]) as string;
      const keys = (match[3] as string)
        .split(",")
        .map((entry) => entry.split(":")[0]?.trim() ?? "")
        .filter((key) => key.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key));
      calls.push({ name, keys, where: file.split("/").at(-1) as string });
    }
  }
  return calls;
}

describe("Tauri 命令契约：JS 叫的名字和键，Rust 那边真的收得到", () => {
  const rust = readRustCommands();
  const calls = readJsCalls();

  it("两边都解析出东西了——不然这条测试等于什么也没测", () => {
    expect(rust.size).toBeGreaterThan(10);
    expect(calls.length).toBeGreaterThan(10);
  });

  it("JS 叫的每一个命令名，Rust 那边都有", () => {
    const missing = calls
      .filter((call) => !rust.has(call.name))
      .map((call) => `${call.where} calls "${call.name}"`);
    expect(missing).toEqual([]);
  });

  it("JS 传的每一个键，Rust 那边都有对应参数", () => {
    const wrong: string[] = [];
    for (const call of calls) {
      const params = rust.get(call.name);
      if (params === undefined) {
        continue;
      }
      for (const key of call.keys) {
        if (!params.has(toSnake(key))) {
          wrong.push(`"${call.name}" got key "${key}" (${toSnake(key)}), which is not a parameter`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("Rust 那边要的每一个参数，JS 都传了", () => {
    const byName = new Map<string, Set<string>>();
    for (const call of calls) {
      const held = byName.get(call.name) ?? new Set<string>();
      for (const key of call.keys) {
        held.add(toSnake(key));
      }
      byName.set(call.name, held);
    }
    const missing: string[] = [];
    for (const [name, params] of byName) {
      for (const param of rust.get(name) ?? new Set()) {
        if (!params.has(param)) {
          // 少传一个参数在 webview 里是运行时反序列化失败——
          // **一个没人点过的按钮上才会发现。**
          missing.push(`"${name}" never receives "${param}"`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("Rust 注册的命令，JS 侧全都用得上——没有装了却调不到的", () => {
    const registered = readFileSync(RUST, "utf8");
    // `generate_handler!` 里列的那批。
    const block = /generate_handler!\s*\[([^\]]*)\]/.exec(registered)?.[1] ?? "";
    const handlers = block
      .split(",")
      .map((entry) => entry.trim().replace(/^.*::/, ""))
      .filter((entry) => /^[a-z_0-9]+$/.test(entry));
    expect(handlers.length).toBeGreaterThan(10);

    const called = new Set(calls.map((call) => call.name));
    const unreachable = handlers.filter((name) => !called.has(name));
    // 注册了但 JS 从来不叫，说明要么忘了接，要么白注册了一个命令面。
    expect(unreachable).toEqual([]);
  });
});

/**
 * 权限那一层。
 *
 * Tauri 的 ACL 是**按命令**放行的：`build.rs` 里没列的命令，
 * `permissions/autogenerated/` 里生成不出对应条目，于是消费 App 在
 * `capabilities/` 里**根本写不出一条能放行它的规则**。
 *
 * 这个坑的形状是：JS 叫得出名字，Rust 也注册了，两边名字还一致——
 * 但装到消费者项目里，第一次点到那条路就是「not allowed」。
 * 而且它只在 webview 里出现。
 */
describe("Tauri 权限契约：注册了的命令，App 授权得出来", () => {
  const PLUGIN_DIR = fileURLToPath(new URL("../../../crates/prologue-host-tauri", import.meta.url));

  function registeredCommands(): string[] {
    const source = readFileSync(RUST, "utf8");
    const block = /generate_handler!\s*\[([^\]]*)\]/.exec(source)?.[1] ?? "";
    return block
      .split(",")
      .map((entry) => entry.trim().replace(/^.*::/, ""))
      .filter((entry) => /^[a-z_0-9]+$/.test(entry));
  }

  function declaredInBuild(): string[] {
    const source = readFileSync(`${PLUGIN_DIR}/build.rs`, "utf8");
    return [...source.matchAll(/"([a-z_0-9]+)"/g)].map((match) => match[1] as string);
  }

  it("build.rs 声明的命令和 generate_handler! 注册的一字不差", () => {
    const registered = [...registeredCommands()].sort();
    const declared = [...declaredInBuild()].sort();
    // 少一个 → App 授权不出来；多一个 → 生成了一条没人能用的权限。
    expect(declared).toEqual(registered);
  });

  it("每一个注册的命令都有生成出来的权限文件", () => {
    const missing = registeredCommands().filter(
      (name) => !existsSync(`${PLUGIN_DIR}/permissions/autogenerated/commands/${name}.toml`),
    );
    expect(missing).toEqual([]);
  });

  it("JS 侧叫得到的每一个命令，至少有一档权限放得出来", () => {
    const sets = readFileSync(`${PLUGIN_DIR}/permissions/default.toml`, "utf8");
    const granted = new Set(
      [...sets.matchAll(/"allow-([a-z-]+)"/g)].map((match) => (match[1] as string).replace(/-/g, "_")),
    );
    const unreachable = [...new Set(readJsCalls().map((call) => call.name))].filter(
      (name) => !granted.has(name),
    );
    // 一个 JS 叫得出、但没有任何一档能放行的命令，在消费者项目里就是
    // 「not allowed」——而这里能提前看出来。
    expect(unreachable).toEqual([]);
  });

  it("默认那一档不含改文件和跑命令", () => {
    const source = readFileSync(`${PLUGIN_DIR}/permissions/default.toml`, "utf8");
    const defaultBlock = source.split("[[set]]")[0] as string;
    // **默认是最小的那一档。** 改文件和跑命令的后果不一样，
    // 不该跟着「装上这个插件」一起获得。
    for (const dangerous of [
      "allow-workspace-apply-patch",
      "allow-workspace-rewind",
      "allow-workspace-run-command",
    ]) {
      expect(defaultBlock).not.toContain(dangerous);
    }
    // 但它们各自有一档，App 显式加得上。
    expect(source).toContain('identifier = "workspace-write"');
    expect(source).toContain('identifier = "workspace-command"');
  });
});
