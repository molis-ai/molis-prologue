export const WHO = {
  admin: "要给角色、技能、工具做增删改查时",
  agent: "要跑 Agent 循环、把一轮对话推下去时",
  "app-data": "App 要存自己的业务数据时",
  artifact: "要把工作产物登记起来时",
  character: "要定义或选用角色时",
  checkpoint: "改文件前要打检查点时",
  composition: "App 创建 Runtime、把该装的能力装齐时",
  "context-source": "要把本地文件或网页资料接进上下文时",
  "data-source": "要把数据库查询接到 SDK 时",
  delivery: "同一个 App 里两个会话要传话时",
  function: "要跑 Product Function、走产品函数这条路径时",
  headless: "没有窗口也要把 Runtime 跑在后台时",
  hooks: "要在固定时机插入自己的逻辑时",
  host: "SDK 要跟电脑上的 Host 说话时",
  kernel: "任何模块都要用身份、错误、时间或摘要时",
  mcp: "要接 MCP 服务器当工具时",
  memory: "要写入或召回长期记忆时",
  model: "要调模型或管凭证时",
  observability: "要记审计或对外报稳定错误时",
  plugin: "要安装或启用插件包时",
  policy: "要判断这次动作允不允许时",
  "scenario-pack": "要按场景一次装好默认组合时",
  session: "要开会话或存大结果时",
  skill: "要登记或调用 Skill、让技能能被选中时",
  storage: "JS 要按合同读写原子存储时",
  subagent: "主 Agent 要派权限更窄的子 Agent 时",
  taskboard: "要把任务拆成有依赖的看板时",
  testing: "写测试、需要假 Host 或假时钟时",
  tool: "要注册或执行工具时",
  "ui-control": "Agent 要操作浏览器或桌面时",
  "adeptify-compat": "把旧 Adeptify App 迁到现在这套合同时",
  "host-contract": "Host 和存储必须认同一份协议时",
  "host-tauri": "桌面 Host 真正碰操作系统时",
  "prologue-storage": "Host 要把数据安全写进本地库时",
};

export const PACKAGES = [
  ["packages/sdk", "App 要嵌入的那一份 TypeScript SDK。创建 Runtime、调模型、跑 Function、管会话和 App 自己的数据，都从这里进。它规定合同和状态机，但不自己保管密钥、不自己发 HTTP、不自己读写磁盘。"],
  ["packages/adeptify-compat", "给还在从 Adeptify 迁过来的人用的临时包。它数清旧公开符号、对到现在的合同。新产品不该依赖它，迁完要删。"],
  ["crates/prologue-host-contract", "Host 协议说明书。命令叫什么、握手长什么样，JS 和原生都认这一份。这里没有操作系统实现。"],
  ["crates/prologue-host-tauri", "真正跑在电脑上的 Host。握手、钥匙串、文件、命令、沙箱、模型网络，都在这里落地。JS 只能拿不透明引用和回执。"],
  ["crates/prologue-storage", "Host 背后的本地库。原子提交、加密正文、会话大结果都写在这里。App 看不到 SQL，也看不到文件路径。"],
];

export const LAYERS = ["Public facade", "Domain", "Application", "Port", "Adapter/Host", "composition", "testing"];

export const STEM_REQ = {
  dispatch_fence: ["A-12"],
  clock: ["R-02"],
  handshake: ["R-02"],
  file_write: ["H-03"],
  files: ["H-02"],
  sandbox: ["H-07", "P-02"],
  model_network: ["M-05", "H-08"],
  secure_content: ["R-04"],
  sqlite: ["R-03"],
  openai: ["M-01"],
  anthropic: ["M-01"],
  create_runtime: ["R-01", "R-06"],
};

export const HELPERS = new Set([
  "Object", "String", "Number", "Array", "Promise", "Error", "Readonly", "Partial", "Record",
  "Uint8Array", "TextEncoder", "TextDecoder", "Map", "Set", "WeakMap", "JSON", "Math", "Date",
  "sha256Digest", "createRuntimeHostError", "decodeExactRefV1", "validateAppIdentity",
  "ExactRef", "ROOT_KEYS", "FORBIDDEN", "FACTORY_KEYS", "OwnerScope", "INPUT_KEYS", "REF_KEYS",
  "Extract", "PropertyDescriptor", "Result", "RUNTIME_OPTIONS_INVALID", "TEXT_ENCODER",
  "TEXT_DECODER", "Reflect", "PartialEq", "Serialize", "Engine", "HashMap", "Process", "Private",
  "status", "code", "input", "value", "descriptor", "schemaVersion", "kind", "sha256", "ref",
  "_", "error", "retry", "recovery", "revision", "state", "id", "allow", "required",
  "idempotencyKey", "operationRef", "function", "undefined", "unknown", "string", "number",
  "boolean", "readonly", "export", "from", "return", "const", "type", "interface",
]);

export function moduleOf(rel) {
  if (rel.startsWith("packages/sdk/src/")) {
    const top = rel.slice("packages/sdk/src/".length).split("/")[0];
    return top.replace(/\.ts$/, "");
  }
  if (rel.includes("adeptify-compat")) return "adeptify-compat";
  if (rel.includes("prologue-host-contract")) return "host-contract";
  if (rel.includes("prologue-host-tauri")) return "host-tauri";
  if (rel.includes("prologue-storage")) return "prologue-storage";
  return "other";
}

export function classifyLayer(rel) {
  if (rel.includes("/testing/") || rel.startsWith("packages/sdk/src/testing/")) return "testing";
  if (rel.includes("/composition/")) return "composition";
  if (rel.endsWith("-p0.ts") || rel.includes("/public/")) return "Public facade";
  if (rel.includes("/adapters/") || rel.includes("/host/tauri/") || rel.endsWith("/host/tauri.ts")) return "Adapter/Host";
  if (rel.includes("prologue-host-tauri") || rel.includes("prologue-storage")) return "Adapter/Host";
  if (rel.includes("prologue-host-contract")) return "Port";
  if (rel.endsWith("/host/contract.ts") || rel.includes("/ports/") || rel.includes("/core/ports/")) return "Port";
  if (rel.includes("/core/domain/") || rel.includes("/domain/")) return "Domain";
  if (rel.includes("/core/application/")) return "Application";
  if (rel.includes("/extensions/")) return "Application";
  if (rel.includes("/src/kernel/")) {
    const name = rel.split("/").pop();
    if (name === "store.ts" || name === "clock.ts") return "Port";
    return "Domain";
  }
  if (rel.includes("/src/host/")) return "Adapter/Host";
  if (rel.includes("/src/storage/")) return "Adapter/Host";
  return "Application";
}

export function pickFactToken(ids = [], fields = [], reexport = "") {
  const ranked = ids.filter((id) => !HELPERS.has(id));
  const consts = ranked.filter((id) => /^[A-Z][A-Z0-9_]{3,}$/.test(id));
  if (consts[0]) return consts[0];
  const long = [...ranked].sort((a, b) => b.length - a.length);
  if (long[0]) return long[0];
  if (fields[0]) return fields[0];
  if (reexport) return reexport;
  if (ids[0]) return ids[0];
  return "";
}

export function reqsFor(rel) {
  const stem = rel.split("/").pop().replace(/\.(ts|rs)$/, "").replaceAll("-", "_");
  if (STEM_REQ[stem]) return STEM_REQ[stem];
  if (stem.startsWith("patch_")) return ["H-03"];
  return [];
}
