# 插件架构与当前集成度检查

日期：2026-08-23
HEAD：`9919fef4`

## 一句话结论

**插件方案是成立的，当前实现还不能称为插件系统。** 设计已经正确地把 Plugin 定位成“声明式安装包和能力组合”，而不是拿着 Host 权限自行执行的代码；但代码只有 6 个纯 Domain 校验器，没有 source/inspect/install/registry/lifecycle/composition/public facade，更没有一条 Plugin → 各域 owner → policy/effect → receipt 的真实调用链。

## 1. 方案是否符合插件化构想

符合，而且关键边界比常见“加载一段 JS 就算插件”更安全：

- Plugin 只是 Skills、MCP refs、Hooks、声明式 Tool 和默认权限的 recipe/material。
- inspect/prepare 阶段零代码执行、零 registry mutation、零 Host 副作用。
- 安装先持久化 `installed-disabled`，再逐域调用各自 application use-case，成功后 CAS 为 enabled；Plugin 不直接写 Skill/MCP/Hook/Tool repository。
- Dynamic Tool handler 由可信 App 通过 `ExtensionLoaderPort` 注入，manifest 不能携带 executable object。
- Plugin 不拥有 execute、storage、network、process、secret 或 Host handle；真正 invocation 仍走各域 policy/approval/receipt。
- Catalog 只生成 inert `PackageDraft`，不把 marketplace、账号、排名、发布能力塞进 SDK。

这些规则让插件化扩展的是“能力声明和组合”，不会制造第二套执行引擎、第二个 registry owner 或绕过 policy 的逃生通道。架构方向应保留。

## 2. 真实实现到了哪里

当前 `packages/sdk/src/plugin` 只有 6 个文件、754 行：

```text
plugin/domain/
├── secret-kind.ts
├── secret-setup-status.ts
├── lifecycle-state.ts
├── secret-requirement.ts
├── manifest-identity.ts
└── install-intent.ts
```

它们对应 6 个 focused test、60 个用例，局部实现清楚、fail-closed、无 I/O，类型和错误码也与各自微 WO 一致。但它们只验证：若给定一个对象，它是否具有指定闭集形状。它们不会读取插件、计算 permission diff、持久化状态、注册 attachment、启停能力或发出 receipt。

设计目标调用链：

```text
App adapter
→ runtime.plugins facade
→ Plugin application service
→ source/registry/loader narrow ports
→ Skill/MCP/Hook/Tool application owners
→ policy/approval/effect
→ Host/provider
→ attachment/lifecycle/effect receipt
```

当前真实调用链：

```text
focused test
→ 单个 plugin/domain validator
→ frozen value 或 PLUGIN_INVALID_MANIFEST
```

缺失项包括：

- `packages/sdk/src/public/plugin.ts`
- `packages/sdk/src/composition/plugin-module.ts`
- `packages/sdk/src/plugin/admin-registration.ts`
- Plugin source/Catalog/loader/registry ports 与 adapters
- inspect、permission/setup diff、prepare/accept install application service
- enable/disable/update/uninstall 状态机、attachment cleanup 与 reconciliation
- `runtime.plugins` facade、Mock parity、真实 consumer

`package.json` 已声明 `@prologue/sdk/plugin` 子路径，但 API report 中它仍 unavailable；`buildCurrentRegistry()` 也把包括 plugin 在内的所有 runtime module 写成 `ENTRYPOINT_SOURCE_UNAVAILABLE`。因此不能把现状描述成“插件能力部分可用”，只能描述成“6 个内部 Domain primitive 已完成”。

## 3. 三类扩展点不能混成一个概念

当前设计里至少有三种不同 seam：

| seam | 信任级别 | 应拿到什么 | 不应拿到什么 |
|---|---|---|---|
| `RuntimeAdapter` | SDK/App 内置且可信 | runtime identity、operation gate、当前实现中的 Host | 不应被第三方 package 直接构造或注册 |
| ITEM-22 Plugin | 不可信 manifest/package | inert source、permission diff、exact refs、lifecycle receipts | Host handle、任意 callback、直接 registry write、execute |
| strategy registry | 可信、封闭策略槽 | 指定策略接口 | 任意模块装载或 Plugin lifecycle 权限 |

`RuntimeAdapter.attach` 现在接收完整 `PrologueHost`。这对内置 adapter 是一个较宽但可解释的 composition seam；若为了尽快实现 Plugin 而复用它，就会直接破坏“Plugin 无 Host handle”的核心边界。建议在 Contract、命名或类型上明确 `RuntimeAdapter = internal trusted`，让 Plugin module 只依赖 Plugin-specific narrow ports。

## 4. 代码清晰度与边界判断

### 局部

6 个 Plugin validator 都是同步纯函数，输入闭集、输出 frozen、异常统一 fail-closed；单文件职责清楚。`secret-requirement` 会调用 `secret-kind`，这一条组合边也符合 owner 关系。

### 系统

系统级可读性不够。原因不是目录分层混乱，而是大量“半个信封”被拆成独立 public-looking function：阅读者能看懂每个函数，却看不到谁调用它、状态如何推进、错误如何返回用户。代码组织表达的是 WO 拆分顺序，而不是产品运行顺序。

这也是插件化的主要风险：将来集成者面对一批互不调用的 validator，很容易在 facade/application 层重复拼一套校验和错误映射，或为了接线直接跨到 Host/registry。

## 5. 冗余、多余与无谓实现

### 5.1 全仓重复基础校验器

在 `packages/sdk/src` 实测：

- 300 个文件定义 `function readClosedOwn(`；
- 681 个文件定义 `function isDataDescriptor(`；
- 110 个文件定义 `function hasUnpairedSurrogate(`；
- 181 个文件重复定义同类 `ID_PATTERN`。

Plugin 的 `secret-requirement.ts` 与 Skill 的同名文件再次各自复制 prototype/descriptor/surrogate/UTF-8/identity 校验。不同 domain 的错误码和 outer envelope 应保持独立，但这些低层 primitive 没有理由复制数百次。实际负面影响已经出现：每个文件变长、审查关注点被模板代码淹没、修复 Unicode/Proxy/descriptor 语义时需要跨数百 owner 同步。

建议只下沉真正稳定且不携带 domain policy 的 primitive，例如 `readClosedPlainDataObject`、UTF-8 identity predicate、ExactRef structural decoder；domain validator仍负责 allowlist、forbidden fields、错误码和语义组合。共享 helper 必须由行为测试约束，不能变成可配置到失去闭集语义的万能 schema engine。

### 5.2 无消费者实现继续增长

相对上一轮基线，新加的 62 个 TS 导出函数中 48 个没有 production source 消费者；16 个新增 Rust 模块全部不在 crate `lib.rs`。这种代码并非永久无用，但在集成发生前，它们都是库存而不是能力。

应停止继续用单字段 classifier、join/tie/envelope 微切片充当主链路进展；相邻纯函数应在一份能交付可观察行为的 WO 内实现和验收，符合仓库 AGENTS 已写明的“同一 Action 内函数不再拆微 WO”。

### 5.3 验证方案自身漂移

ITEM-22 Plan 的 `VAL-ITEM-22-001`～`004` 指向尚不存在的未来测试文件，这对 blocked 后继合理；但 `VAL-ITEM-22-005` 固定运行 `tsc -p packages/sdk/tsconfig.json`，该文件当前不存在，命令直接 TS5058。已完成微 WO 使用的是手写 allowlist tsc，所以当前证据不能替代 Item 级 public/port compile gate。

## 6. 建议的最小完整纵切

不要从 Catalog、dynamic Tool 或市场 adapter 开始。先交付一个本地、不可执行、安装后默认 disabled 的最小插件：

1. Host opaque local source → bounded manifest read。
2. 完整 manifest parse → exact Skill/MCP/Hook dependencies + requested permissions。
3. inspect/prepare：零执行，返回 dependency/permission/setup diff 与有期限 intent。
4. accept：复验所有 hash/revision，CAS 写入唯一 Plugin registry，状态固定 `installed-disabled`。
5. `runtime.plugins.get/list` 能通过 public facade 读取 snapshot/receipt。
6. disable/uninstall 对无 attachment 的插件可幂等工作，并有一次重启恢复测试。

这条纵切暂不启用 dynamic Tool、不需要 execute，也不触碰完整 Host handle，却能同时验证 source、application、port、registry、composition、public facade、CAS、receipt 和 recovery 的边界。它完成后，再接一个现有 Skill attachment，证明 Plugin 是委托 owner，而不是第二执行系统。

## 7. 验证证据

- ITEM-22 focused vitest：6 files / 60 tests 通过。
- ITEM-22 六文件 strict allowlist tsc：通过。
- Item 级计划命令 `tsc -p packages/sdk/tsconfig.json --noEmit`：失败，tsconfig 不存在。
- architecture checker：`ARCHITECTURE_VALID`；它只能说明当前 import 规则内无已知违规，不能证明 Plugin 调用链存在。
- 全量 vitest：834 files / 9,912 tests 通过，12 files / 36 tests 失败；主干仍不是绿门。

独立 Grok review 因账号周额度耗尽未能运行；本报告结论由主会话直接核对源码、Item Contract/Plan、API/package surface、引用图和测试得出。
