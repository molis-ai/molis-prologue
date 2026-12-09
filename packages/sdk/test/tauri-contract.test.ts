import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HOST_CAPABILITIES } from "../src/host/core/index.js";

/**
 * JS 侧和 Rust 侧的命令契约。
 *
 * 这条线**只在 webview 里才走得到**：JS `invoke` 一个名字、带一组键，
 * Tauri 把它路由到 Rust 那个函数。而这个仓库没有 webview——桌面证据是
 * 在 Rust 侧直接调命令层拿到的，那一侧根本不经过 JS 的这些名字和键。
 *
 * 所以「装到消费 App 里点一下才发现拼错了」是这里最可能的失败。改成
 * 机械对账：**把两边都解析出来，逐个比**。这不需要 webview，但它挡住的
 * 正是 webview 里那一类问题。
 */
const RUST = fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/lib.rs", import.meta.url));
const JS_FILES = [
  fileURLToPath(new URL("../src/host/plugin/tauri.ts", import.meta.url)),
  fileURLToPath(new URL("../src/host/plugin/tauri-storage.ts", import.meta.url)),
  fileURLToPath(new URL("../src/host/plugin/tauri-model-network.ts", import.meta.url)),
  fileURLToPath(new URL("../src/host/plugin/tauri-ipc.ts", import.meta.url)),
];

/** Tauri 把 JS 的 camelCase 键转成 Rust 的 snake_case 参数名。 */
function toSnake(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/** Rust 里 `#[tauri::command]` 的函数名和它收的参数名。 */
/**
 * 把**整行都是注释**的那几行剥掉。
 *
 * 只剥整行，不剥行尾：`"https://x"` 里那两个斜杠也是 `//`，按行尾剥会把
 * 同一行后面的键一起吃掉，而那是一次静默的漏检——这道门本来就是查漏的。
 *
 * 要剥是因为参数和调用上都只能写 `//`（Rust 不许在参数位写 `///`），
 * 不剥的话这道门实际上变成「谁也不许给参数写注释」。
 *
 * 代价是**行尾注释仍然会让这道门报红**（它会把同一行后面的键读没）。
 * 这个方向是选的：一道会多叫的门好过一道悄悄不再查的门，何况它报出来
 * 的就是那个读丢了的键名，照着把注释挪到上一行就好。
 */
function stripCommentLines(source: string): string {
  return source
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
}

function readRustCommands(): Map<string, Set<string>> {
  const source = readFileSync(RUST, "utf8");
  const commands = new Map<string, Set<string>>();
  const pattern =
    /#\[tauri::command\]\s*(?:#\[[\s\S]*?\]\s*)*(?:pub\s+)?(?:async\s+)?fn\s+([a-z_0-9]+)(?:<[^>]*>)?\s*\(([^)]*)\)/g;
  for (const match of source.matchAll(pattern)) {
    const name = match[1] as string;
    const params = new Set<string>();
    /*
     * **先把行注释剥掉。**
     *
     * 参数上只能写 `//`——Rust 不许在参数位置写 `///`。第一版没剥，于是
     * 一个带注释的参数被读成了 `// 注释\n    binary`，而那个名字当然对
     * 不上任何一个 JS 传的键：这道门于是变成「谁也不许给参数写注释」。
     */
    const list = stripCommentLines(match[2] as string);
    for (const raw of list.split(",")) {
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
      if (param.startsWith("_") || /^(?:State<|AppHandle|Window|Webview(?:Window)?<|tauri::)/.test(type)) {
        continue;
      }
      params.add(param);
    }
    commands.set(name, params);
  }
  return commands;
}

/**
 * 回应那一侧。
 *
 * 请求侧对上了，回应侧照样能在 webview 里炸：JS 的解码器**硬要**某个
 * 字段（缺了就 `HOST_RESPONSE_INVALID`），而 Rust 那个结构体没有它。
 * `cargo build` 和 `tsc` 都看不见这条缝——两边是分开编译的。
 *
 * 所以同样机械对账：把 Rust 结构体的字段解析出来，把 JS 解码器**硬要**
 * 的键解析出来，逐个比。
 */
const RUST_RESPONSE_FILES = [
  fileURLToPath(new URL("../../../crates/prologue-host-contract/src/lib.rs", import.meta.url)),
  fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/lib.rs", import.meta.url)),
  fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/workspace.rs", import.meta.url)),
  fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/mutation.rs", import.meta.url)),
  fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/processes.rs", import.meta.url)),
  fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/lease.rs", import.meta.url)),
  fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/dispatch.rs", import.meta.url)),
  fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/storage.rs", import.meta.url)),
];

/** 哪个解码器解哪个结构体。**加一个解码器就得在这里登记**。 */
const DECODER_STRUCTS: Readonly<Record<string, string | readonly string[]>> = {
  readHandshake: "HandshakeReceipt",
  readManifest: "HostCapabilityManifest",
  readCapabilityTable: "HostCapabilityTable",
  readEnterpriseNetwork: "EnterpriseNetworkDeclaration",
  readCredential: "CredentialSnapshot",
  readDestruction: "CredentialDestruction",
  readGrant: "WorkspaceGrant",
  readEntries: ["WorkspaceList", "WorkspaceEntry"],
  readMatches: ["WorkspaceSearch", "WorkspaceMatch"],
  readFileResult: "WorkspaceFile",
  readBytesResult: "WorkspaceBytesWire",
  readHandle: "ModelNetworkHandle",
  readPathChangeReceipt: "PathChangeReceipt",
  readPatchReceipt: "PatchReceipt",
  readCommandReceipt: "CommandReceipt",
  readBackgroundOutput: "BackgroundOutput",
  readCheckpointSummaries: "CheckpointSummary",
  readLease: "Lease",
  readLeaseRecords: "LeaseRecord",
  readDispatchReceipt: "DispatchReceipt",
  readRewindPreview: "RewindPreview",
  readRewindPreviewFile: "RewindFile",
  readRewindContentsSide: "RewindFileContents",
  readNetworkResponse: "ModelNetworkResponseInfo",
  record: "StorageRecord",
  listCost: "StorageListCost",
};

/** Rust 里 `(pub )?struct X { ... }` 的字段名（识别 `#[serde(rename = "...")]` 与 camelCase 转换）。 */
function readRustStructs(): Map<string, Set<string>> {
  const structs = new Map<string, Set<string>>();
  for (const file of RUST_RESPONSE_FILES) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/(?:pub(?:\([^)]*\))?\s+)?struct (\w+) \{([^}]*)\}/g)) {
      const fields = new Set<string>();
      const body = match[2] as string;
      let pendingRename: string | undefined;
      for (const line of body.split("\n")) {
        const trimmed = line.trim();
        if (trimmed.length === 0 || trimmed.startsWith("//")) continue;
        const renameHit = /#\[serde\([^)]*rename\s*=\s*"([^"]+)"/.exec(trimmed);
        if (renameHit !== null) {
          pendingRename = renameHit[1];
          continue;
        }
        if (trimmed.startsWith("#[")) continue;
        const fieldHit = /^(?:pub(?:\([^)]*\))?\s+)?(\w+)\s*:/.exec(trimmed);
        if (fieldHit !== null) {
          const wireName =
            pendingRename ??
            (fieldHit[1] as string).replace(/_([a-z])/g, (_all, letter) => letter.toUpperCase());
          fields.add(wireName);
          pendingRename = undefined;
        }
      }
      structs.set(match[1] as string, fields);
    }
  }
  return structs;
}

/**
 * JS 解码器**硬要**的键。
 *
 * 扫描 `tauri.ts`、`tauri-storage.ts` 与 `tauri-model-network.ts` 里登记的全部解码器：识别从
 * `raw`/`value`/`row`/`held` 上取出来并被 `typeof` / `!== true` / `validateExactRef` /
 * `Array.isArray` / `count("...")` / `HOST_CAPABILITIES` / 枚举判死的字段。可选字段不在其列——**漏一个必填的才是这条测试要挡的**。
 */
function readDecoderRequirements(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const sources = [JS_FILES[0] as string, JS_FILES[1] as string, JS_FILES[2] as string].map((file) => readFileSync(file, "utf8"));
  const ignored = new Set(["raw", "value", "row", "held", "item", "one", "protocol", "lease", "entry", "match", "n"]);
  for (const name of Object.keys(DECODER_STRUCTS)) {
    const headerPattern = new RegExp(`(?:^|\\n)(?:function ${name}\\(|\\s*private ${name}\\()`);
    let body: string | undefined;
    for (const source of sources) {
      const hit = headerPattern.exec(source);
      if (hit === null) continue;
      const at = hit.index;
      const tail = source.slice(at + hit[0].length);
      const nextFn = /\n(?:function |\s*(?:private |async )?[A-Za-z_][A-Za-z0-9_]*\([^)]*\)\s*(?::|\{))/.exec(tail);
      body = source.slice(at, nextFn === null ? undefined : at + hit[0].length + nextFn.index);
      break;
    }
    if (body === undefined) {
      continue;
    }
    const required = new Set<string>();
    if (/for\s*\(\s*const\s+\w+\s+of\s+HOST_CAPABILITIES\s*\)/.test(body)) {
      for (const capability of HOST_CAPABILITIES) {
        required.add(capability);
      }
    }
    for (const hit of body.matchAll(/typeof (?:(?:value|row|held)\.(\w+)|(\w+)) !== "/g)) {
      const key = hit[1] ?? hit[2];
      if (key !== undefined && !ignored.has(key)) {
        required.add(key);
      }
    }
    for (const hit of body.matchAll(/validateExactRef\(\s*(?:value|row|held)\.(\w+)/g)) {
      const key = hit[1];
      if (key !== undefined && !ignored.has(key)) required.add(key);
    }
    for (const hit of body.matchAll(/(?:value|row|held)\.(\w+)\s*!==\s*(?:true|1|"[a-z-]+")/g)) {
      const key = hit[1];
      if (key !== undefined && !ignored.has(key)) required.add(key);
    }
    for (const hit of body.matchAll(/\b(kind)\s*!==\s*"[a-z-]+"/g)) {
      const key = hit[1];
      if (key !== undefined && !ignored.has(key)) required.add(key);
    }
    for (const hit of body.matchAll(/Array\.isArray\(\s*(?:(?:value|row|held)\.)?(\w+)\s*\)/g)) {
      const key = hit[1];
      if (key !== undefined && !ignored.has(key)) required.add(key);
    }
    for (const hit of body.matchAll(/count\(\s*"(\w+)"\s*\)/g)) {
      const key = hit[1];
      if (key !== undefined && !ignored.has(key)) required.add(key);
    }
    for (const hit of body.matchAll(/const\s*\{\s*([^}]+)\s*\}\s*=\s*raw\b/g)) {
      for (const part of (hit[1] as string).split(",")) {
        const key = part.split(":")[0]?.trim();
        if (key !== undefined && key.length > 0 && !ignored.has(key)) required.add(key);
      }
    }
    out.set(name, required);
  }
  return out;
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
      const keys = stripCommentLines(match[3] as string)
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

  it("JS 解码器硬要的每一个字段，Rust 那个结构体真的有", () => {
    const structs = readRustStructs();
    const requirements = readDecoderRequirements();
    // 先证明这条测试真的解析到了东西——不然它等于什么也没测。
    expect(requirements.size).toBe(Object.keys(DECODER_STRUCTS).length);
    for (const [decoder, required] of requirements) {
      expect(required.size, `${decoder} 没解析出任何必填字段`).toBeGreaterThan(0);
    }

    const missing: string[] = [];
    for (const [decoder, required] of requirements) {
      const spec = DECODER_STRUCTS[decoder]!;
      const structNames = typeof spec === "string" ? [spec] : spec;
      const fields = new Set<string>();
      let allPresent = true;
      for (const structName of structNames) {
        const one = structs.get(structName);
        if (one === undefined) {
          missing.push(`${decoder}: Rust 里找不到 struct ${structName}`);
          allPresent = false;
          continue;
        }
        for (const field of one) fields.add(field);
      }
      if (!allPresent) continue;
      for (const key of required) {
        if (!fields.has(key)) {
          missing.push(`${decoder} 要 ${key}，但 ${structNames.join(" / ")} 没有这个字段`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  /*
   * 两边**共用的那条校验**，字符集必须一模一样。
   *
   * 这是第三次 JS↔Rust 分岔了：先是 12 条命令没在 `build.rs` 里登记（谁都
   * 授不了权），再是回应字段（解码器硬要而 Rust 没有），这一次是**寻址片段
   * 的字符集**——JS 收 `~`，Rust 不收。Runtime 的按身份隔离视图把
   * `<appId>~<kind>` 拼出来，于是桌面上**每一次存储调用都失败、Runtime 起
   * 不来**，而 `cargo build`、`tsc` 和 JS 的测试全都是绿的（JS 那侧跑 Node
   * Host）。
   *
   * 所以把两边的字符集解析出来直接比。
   */
  it("寻址片段的字符集，JS 和 Rust 一模一样", () => {
    const jsSource = readFileSync(
      fileURLToPath(new URL("../src/host/core/storage-contract.ts", import.meta.url)),
      "utf8",
    );
    const rustSource = readFileSync(
      fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/storage.rs", import.meta.url)),
      "utf8",
    );

    // JS：`SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/` 的第二个字符类。
    const jsClass = /SAFE_SEGMENT\s*=\s*\/\^\[[^\]]*\]\[([^\]]*)\]/.exec(jsSource);
    expect(jsClass, "JS 的 SAFE_SEGMENT 解析不出来").not.toBeNull();
    const jsPunct = new Set(
      (jsClass?.[1] as string).replace("A-Za-z0-9", "").split("").filter((one) => one.length > 0),
    );

    // Rust：`ch == '.' || ch == '_' || ...` 那一串。
    const rustPunct = new Set(
      [...rustSource.matchAll(/ch == '(.)'/g)].map((hit) => hit[1] as string),
    );
    expect(rustPunct.size, "Rust 的 safe_segment 解析不出来").toBeGreaterThan(0);

    expect([...rustPunct].sort()).toEqual([...jsPunct].sort());
  });

  it("进程输出窗口的缺省、夹紧范围与已结束命令的总量，JS 和 Rust 一模一样（`HP-27`）", async () => {
    const rustSource = readFileSync(
      fileURLToPath(new URL("../../../crates/prologue-host-contract/src/process_io.rs", import.meta.url)),
      "utf8",
    );
    const rust = (name: string): number => {
      const hit = new RegExp(`pub const ${name}: usize = ([0-9 *_]+);`).exec(rustSource);
      expect(hit, `Rust 的 ${name} 解析不出来`).not.toBeNull();
      return (hit?.[1] as string)
        .replace(/_/g, "")
        .split("*")
        .reduce((product, one) => product * Number(one.trim()), 1);
    };
    const js = await import("../src/host/core/process-io.js");
    expect(rust("DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES")).toBe(js.DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES);
    expect(rust("PROCESS_OUTPUT_WINDOW_MIN_BYTES")).toBe(js.PROCESS_OUTPUT_WINDOW_RANGE.min);
    expect(rust("PROCESS_OUTPUT_WINDOW_MAX_BYTES")).toBe(js.PROCESS_OUTPUT_WINDOW_RANGE.max);
    expect(rust("FINISHED_BACKGROUND_OUTPUT_WINDOWS")).toBe(js.FINISHED_BACKGROUND_OUTPUT_WINDOWS);
  });

  it("HARD_SENSITIVE 与 PROTECTED_SEGMENTS，JS 和 Rust 一模一样（C-03）", async () => {
    const rustWorkspace = readFileSync(
      fileURLToPath(new URL("../../../crates/prologue-host-tauri/src/workspace.rs", import.meta.url)),
      "utf8",
    );
    const parseRustStringArray = (constName: string): string[] => {
      const hit = new RegExp(`const ${constName}: \\[&str; \\d+\\] = \\[([\\s\\S]*?)\\];`).exec(rustWorkspace);
      expect(hit, `Rust 的 ${constName} 解析不出来`).not.toBeNull();
      return [...(hit?.[1] as string).matchAll(/"([^"]+)"/g)].map((m) => m[1] as string);
    };
    const { HARD_SENSITIVE } = await import("../src/kernel/core/hard-sensitive.js");
    const { PROTECTED_SEGMENTS } = await import("../src/host/core/workspace-path.js");
    expect(parseRustStringArray("HARD_SENSITIVE")).toEqual([...HARD_SENSITIVE]);
    expect(parseRustStringArray("PROTECTED_SEGMENTS")).toEqual([...PROTECTED_SEGMENTS]);
  });

  it("PROVIDER_REASON_PHRASES、REASON_READ_STATUSES 与响应头长度上限，JS 和 Rust 一模一样", async () => {
    const rustReason = readFileSync(
      fileURLToPath(new URL("../../../crates/prologue-host-contract/src/provider_reason.rs", import.meta.url)),
      "utf8",
    );
    const rustContract = readFileSync(
      fileURLToPath(new URL("../../../crates/prologue-host-contract/src/lib.rs", import.meta.url)),
      "utf8",
    );
    const jsGuard = readFileSync(
      fileURLToPath(new URL("../src/host/core/network-guard.ts", import.meta.url)),
      "utf8",
    );
    const jsResp = readFileSync(
      fileURLToPath(new URL("../src/host/plugin/node-network-response.ts", import.meta.url)),
      "utf8",
    );

    const rustReasonBlock = /const PHRASES:[\s\S]*?=\s*&\[([\s\S]*?)\];/.exec(rustReason)?.[1] ?? "";
    const toKebab = (variant: string): string =>
      variant.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
    const rustPhrases = [...rustReasonBlock.matchAll(/ProviderReason::(\w+),\s*&\[([\s\S]*?)\]/g)].map(
      (match) => [
        toKebab(match[1] as string),
        [...(match[2] as string).matchAll(/"([^"]+)"/g)].map((m) => m[1] as string),
      ],
    );
    const jsPhraseBlock = /const PROVIDER_REASON_PHRASES:[\s\S]*?=\s*\[([\s\S]*?)\n\];/.exec(jsGuard)?.[1] ?? "";
    const jsPhrases = [...jsPhraseBlock.matchAll(/\["([a-z-]+)",\s*\[([\s\S]*?)\]\]/g)].map((match) => [
      match[1] as string,
      [...(match[2] as string).matchAll(/"([^"]+)"/g)].map((m) => m[1] as string),
    ]);
    expect(rustPhrases.length).toBe(5);
    expect(rustPhrases).toEqual(jsPhrases);

    const rustStatuses = [
      ...((/pub const REASON_READ_STATUSES: \[u16; \d+\] = \[([^\]]+)\];/.exec(rustReason)?.[1] ?? "").matchAll(
        /\d+/g,
      )),
    ].map((m) => Number(m[0]));
    const jsStatuses = [
      ...((/const REASON_READ_STATUSES: ReadonlySet<number> = new Set\(\[([^\]]+)\]\);/.exec(jsResp)?.[1] ?? "").matchAll(
        /\d+/g,
      )),
    ].map((m) => Number(m[0]));
    expect(rustStatuses.length).toBeGreaterThan(3);
    expect(rustStatuses).toEqual(jsStatuses);

    const rustConst = (name: string): number => {
      const hit = new RegExp(`pub const ${name}: usize = (\\d+);`).exec(rustContract);
      expect(hit, `Rust 的 ${name} 解析不出来`).not.toBeNull();
      return Number(hit?.[1]);
    };
    const contract = await import("../src/host/core/contract.js");
    expect(rustConst("MAX_RESPONSE_CONTENT_TYPE_CHARS")).toBe(contract.MAX_RESPONSE_CONTENT_TYPE_CHARS);
    expect(rustConst("MAX_RESPONSE_SESSION_ID_CHARS")).toBe(contract.MAX_RESPONSE_SESSION_ID_CHARS);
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
      "allow-lease-acquire",
      "allow-lease-renew",
      "allow-lease-release",
      "allow-lease-list",
    ]) {
      expect(defaultBlock).not.toContain(dangerous);
    }
    // 但它们各自有一档，App 显式加得上。
    expect(source).toContain('identifier = "workspace-write"');
    expect(source).toContain('identifier = "workspace-command"');
    expect(source).toContain('identifier = "leases"');
  });
});
