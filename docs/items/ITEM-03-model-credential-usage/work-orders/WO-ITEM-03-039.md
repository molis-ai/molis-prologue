# WO-ITEM-03-039 Internal network-origin oracle correction

> Revision 5。修正 `WO-ITEM-03-012-X/Y` 遗留的全树 source oracle，使它服从后来已验收的 `CTR-ITEM-03-092/093`：public/profile input 仍不得携带 origin，但 Model source 可以把两条 P0 canonical origin 作为 trusted internal authority target。Revision 2 Contract fresh review=`ACCEPT 0/0/0`；revision 3把非语义的共享文件串行条件与checkpoint顺序写准；revision 4/5依次同步README/Contract与plan/behavior内03-037/038及其前置已经accepted的当前状态；fresh governance review=`ACCEPT 0/0/0`。实现fresh review=`ACCEPT 0/0/0`；只改 Contract 与测试，不改 production。

| 项目 | 值 |
|---|---|
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 实现复核 | fresh A级implementation review=`ACCEPT 0/0/0` |
| 风险等级 | `A`（Host/network authority 安全边界的 Contract/test correction） |
| 完成等级 | 内部完整：相关 Rust/TypeScript oracle 与当前 accepted production Contract 一致，full gate 不再误报 |
| migration 分类 | `全新实现`（test-only correction；不迁移或改写 production source） |
| semantic depends_on | `WO-ITEM-03-012-X/Y`、`WO-ITEM-03-029` revision 28、`WO-ITEM-03-037` revision 3 均 `done/accepted` |
| shared-file serialization | `WO-ITEM-02-044` 不是语义前置；其66/20机械diff已由checkpoint `02cef203`先行独立提交。039 checkpoint只包含stale oracle、正向production test与本WO状态/Contract同步 |

## 1. 功能与目标

`WO-ITEM-03-012-X/Y` 在 execute 尚未接通时，把“`packages/sdk/src/model/**` 不得出现 OpenAI/Anthropic origin literal”写进各自历史WO的行为/验收oracle，并由 `item_03_route_profile.rs` 与 `item_03_planted_resolver.rs` 递归扫描整个 Model source；canonical `CTR-ITEM-03-050/051` 本身只冻结Host-private profile/resolver的输入输出、错误与无DNS/send行为。后来 accepted `WO-ITEM-03-029` commit `8542429a` 交付 production M2 source，`CTR-ITEM-03-092` 明确要求 authority prepare 收到 `target:{kind:"network",origin:string}`；accepted `WO-ITEM-03-037` commit `8c8d02c4` 又在独立的 prepared/resume 路径复用同一行为。两条 P0 origin 因而合法进入 source-internal authority command，但两处历史跨树负向test oracle没有同步。

完成本WO后，仓库保留真正的安全边界并删除错误边界：外部/profile caller 不能提交 origin/path/url/authorization或任意自定义header，profile output不泄露origin/path/url/authorization但继续返回accepted固定content-type header与其他安全字段；Host-private route/resolver 仍不做 live DNS/send；trusted Model source 则必须向 authority 交 exact canonical origin。

## 2. 必要背景与系统边界

当前 `main` 可稳定复现两个 baseline failure；`WO-ITEM-02-044` 对这两份 test 只有 `65/19→66/20` 的机械更新，production `m2-model-call-source.ts` 相对其基线无 diff。

### 保留、替换、忽略

- **保留：** `lookup_route_profile` 两行 P0 表、`origin_host`、`PlantedResolver`、Public/Denied/mixed/clear 行为、无 `getaddrinfo`/`ToSocketAddrs`/connect/send/DNS；profile prepare继续输出accepted `method/authScheme/headerName/headerValue/profileRef`等安全字段，其中header固定为`content-type: application/json`，不输出origin/path/url/authorization；public/package/API/Host command/ACL/Store 全部不变。
- **替换：** 删除 Rust tests 对整个 `packages/sdk/src/model/**` 的 origin-literal absence 扫描；在 production M2 test 的 authority boundary 分别让legacy `start`与独立`prepare → resume`真实执行，两个路径都对OpenAI/Anthropic exact positive oracle，分别得到 `https://api.openai.com` / `https://api.anthropic.com`。
- **忽略：** 012-X/Y 当时的 `SEND_CLOSED`、42/13 拓扑和“后继 execute 未接线”只是历史切片事实，不再作为当前 source oracle；不回写历史验收结论，不用字符串拼接绕过测试。

## 3. 架构位置与调用链

```text
untrusted caller
→ route-profile prepare（仍只接accepted closed input；输出固定安全route/auth/header字段 + opaque profileRef，不输出origin/path/url/authorization）
→ M2 Model source 从 accepted provider routeKey 选择两条 canonical P0 origin
→ authority.prepare(target={kind:"network", origin})
→ ITEM-12 / Host authority 与后续 Host-private route/profile/resolver 继续执行安全检查
```

本切片属于 `testing + Contract correction`，不建立 core、Port、adapter、composition 或 public surface。`CTR-ITEM-03-050/051` 的 owner 和 Host-private行为不变；`CTR-ITEM-03-092/093` 是当前 internal authority target 的 owner。本WO只冻结 source 可见性关系：origin 不进入 public/profile input/output，但可进入 trusted internal authority command。

## 4. 技术逻辑

输入仍是既有 provider routeKey；内部结果 exact 为：

| routeKey family | authority target |
|---|---|
| `openai.chat-completions.v1` | `{kind:"network",origin:"https://api.openai.com"}` |
| `anthropic.messages.v1` | `{kind:"network",origin:"https://api.anthropic.com"}` |

实现只删除两个过时的whole-tree source scan，并在既有production harness内让legacy `start`与prepared `prepare → resume`分别真实到达同一个authority边界；不得修改production source、复用fixture expected自证或把prepared路径转回legacy `start`。

## 5. Contract

### CTR-ITEM-03-095

**Surface：** test-only Contract correction；production source、Port、public/package/API、Host command/ACL、Policy与persistence surface均不变。

**输入 / 输出：** 外部/profile输入输出继续服从既有closed DTO；测试只观察trusted internal authority command。`openai.chat-completions.v1` exact得到`{kind:"network",origin:"https://api.openai.com"}`，`anthropic.messages.v1` exact得到`{kind:"network",origin:"https://api.anthropic.com"}`。

**稳定错误：** 无新错误；既有public/profile invalid、Host-private route/resolver与Model reconciliation映射逐字不变。

**Mock / 消费方：** 直接消费者只有两份Rust Host-private fixture tests、既有production ModelCall harness与Cargo workspace gate。Mock只证明source control flow，不声称DNS/TLS/SSRF/Host enforcement。

**版本：** Contract version `1`，WO design revision `5`；无schema、wire、digest、state、recovery或compatibility升版。

## 6. 行为与边界

实现 diff 只允许：

```text
crates/prologue-host-tauri/tests/item_03_route_profile.rs
crates/prologue-host-tauri/tests/item_03_planted_resolver.rs
packages/sdk/test/item-03/model-call-production.test.ts
```

状态/Contract 同步只允许本WO、同 Item `README.md/plan.md/contract.md/behavior.md` 与 repository roadmap。禁止修改任何 production source、fixture、Rust Host implementation、command/capability/ACL、public/package/API Report、ITEM-12 Policy、01 composition 或 012/029/037 历史 WO 内容。

Rust 两测试必须一起移除 `Path` import、recursive TypeScript collector、`model_source_blob`、仅供该扫描使用的 origin constants 与两条 whole-tree negative assertions；保留 fixture root、Host source hard-deny 与行为 cases。测试名应改为只描述仍验证的 fixture/Host source 边界。

TypeScript 只在既有 production harness 的 `authority.prepare` 边界对 `input.target` 做 exact closed equality；既有legacy `start` 的 `it.each(["openai","anthropic"])` 与新增的prepared `prepare → resume` table都必须让两条provider branch真实通过同一 production source。prepared test必须取得真实opaque continuation、消费同一context/messages并走到authority；不得把`resume`转调legacy `start`，也不得以fixture expected、provider name之外的heuristic、substring或source scan自证。

## 7. 验收

必须覆盖：

1. 两份 Rust fixture shape、Host-private source hard-deny、profile lookup与resolver行为全部保持。
2. Rust tests 不再扫描 JS source，也不再声明“全 Model source 无 origin”。
3. production Model source 的legacy `start`与prepared `prepare → resume`两条独立路径都对 OpenAI/Anthropic authority target exact 正向验证；profile prepare caller 提交 origin/path/url/authorization 的既有 zero-compile invalid regression继续通过。
4. 相对 `WO-ITEM-02-044` accepted base，当前两份 Rust test 的 66/20 拓扑计数不回退。
5. production diff、public/API、Host topology、fixture和Runtime behavior均为0。

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_03_route_profile --test item_03_planted_resolver -- --test-threads=1
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/dispatch-route-profile-prepare.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- crates/prologue-host-tauri/tests/item_03_route_profile.rs crates/prologue-host-tauri/tests/item_03_planted_resolver.rs packages/sdk/test/item-03/model-call-production.test.ts docs/items/ITEM-03-model-credential-usage docs/items/ITEM-01-repository-governance/roadmap.md
```

DoD：上述门通过；fresh A级 Contract review 与 implementation review 的 Blocker/P1 均为0；diff严格落在allowlist；legacy与prepared两条当前accepted authority target路径都得到正向oracle，历史错误source oracle清零；不宣称真实DNS/TLS/SSRF或public Model已激活。

## 8. 失败与恢复

这是test-only correction，无runtime rollback或持久化恢复。若实现要求改变production source、origin选择、public/profile DTO、Host/Policy owner或新增error，立即停止并另做Contract设计。若删除source scan后没有exact internal authority target正向证明，不能验收。

## 9. 开工顺序

1. 确认 `WO-ITEM-02-044` 唯一writer已退出、两份共享Rust test只保留冻结的66/20机械diff；039随后串行修改，不再要求非语义的044 accepted来形成循环。
2. 同步删两处stale scan并加一处exact production authority oracle。
3. 跑 focused、strict与governance gates。
4. fresh A级implementation review清零Blocker/P1后同步状态；先精确创建044 checkpoint并复核剩余tree，再创建039独立checkpoint。
