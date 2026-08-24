# ox-function-check 当前处置表

复验日期：2026-08-24
复验基线：`5752949f3d8d68e9383712822439cb511d59e9b5`
处置完成 HEAD：`2a8d2bb3`

原报告基于更早的实现和流程状态。本表把每条判断重新归入：`待修复`、`合理但阻塞`、`建议/later`、`已修复/已失效`、`不成立`。产品范围与架构变化仍必须先回到对应 Item Contract/WO。

## 过宽 L1–L13

| ID | 当前裁定 | 当前事实与处置 |
|---|---|---|
| L1 | 已修复 | 原报告扩大表述仍不成立；真实缺陷已由 `WO-ITEM-03-013-I` 修复并 accepted：reported / estimated / unknown 的 `observationDigest` 必须匹配 canonical tag + 六个 FRAME，mismatch 在 cost/receipt/Store 前以 `MODEL_INPUT_INVALID` fail closed。focused 5 files / 70 tests、strict TypeScript、architecture 通过，fresh Sol review Blocker/P1=`0/0`；checkpoint `1927eafe`。 |
| L2 | 合理但需改 Contract | Domain 无 Clock 是确定性设计，当前 Contract 还明确“不引入 ms 时间语义”。若要自动拒绝过期审批，应在 application 层引入 ClockPort 并先修改 Contract；不能在 reducer 中偷读系统时间。 |
| L3 | 合理但阻塞 | process-local MCP 当前只有 ref shape 合同，真实 attachment owner/启用状态由未来 composition/transport owner 强制。接入 transport 前必须补第二强制点。 |
| L4 | 合理但阻塞 | delivery TTL/hop 的执行器仍未实现；报告正确描述了未完成能力，不是已验收切片 bug。 |
| L5 | 合理但阻塞 | Goal verification 仍只是 schema 占位，真实验证 WO 尚 blocked；必须保持能力声明为 unavailable。 |
| L6 | 建议/later | basename 匹配是规则语言能力有限，不等于当前命令绕过；可在后续增加 resolved executable identity，当前 no-shell/固定程序边界仍成立。 |
| L7 | 建议/later | effect class 粒度是策略表达能力建议，细粒度 target 规则仍能表达当前安全边界。 |
| L8 | 合理但阻塞 | navigate 尚无执行 adapter；接入浏览器前必须增加 scheme allowlist/URL canonicalization。 |
| L9 | 建议/later | secret detector 覆盖面和 whole-event drop 是可观测性 hardening；修改会改变安全策略，需 ITEM-24 Contract/fixture 先定。 |
| L10 | 合理但阻塞 | Skill resource declaration 尚未进入可执行切片；实现前必须闭合 relative path/media type/size。 |
| L11 | 合理但阻塞 | Plugin secret 聚合冲突属于未来 install/resolve owner，当前只有单 manifest 声明校验。 |
| L12 | 已修复 | `WO-ITEM-02-034`（原本地 `02-032`，merge 时为保留远端同号 Host topology WO而重编号）已在 Rust Host 与 SQLite mutation owner 两层统一 canonical grammar、1 MiB value、reserved-kind 与 fingerprint 防线，非法输入在 Clock/transaction 前零写拒绝，同时保留 revision、replay、CAS、lease 与 recovery Contract。focused 与相关 crate/plugin 回归通过，fresh review Blocker/P1=`0/0`；checkpoint `85e3fa95`。 |
| L13 | 建议/later | 对外错误折叠是稳定、安全的公共错误策略；内部缺少结构化诊断 ref 是可观测性改进，不应把敏感细节直接塞回 public message。 |

## 过严 S1–S10

| ID | 当前裁定 | 当前事实与处置 |
|---|---|---|
| S1 | 合理但阻塞 | tool-call preflight 当前确实关闭，但对应执行总装尚未完成；这是 staged capability gate，不是应该直接放宽的校验。总装、policy、receipt 闭合后再由 WO 解封。 |
| S2 | 建议/later | SSE parser 的前向兼容性风险成立；真实网络未接通前没有生产回归证据。接 live provider 时用录制帧补 unknown-field/heartbeat/terminal 行为。 |
| S3 | 建议/later | 32/64 是当前明确 Contract 的安全预算；是否参数化是产品取舍，不是实现 bug。 |
| S4 | 建议/later | Start、TaskBoard、override 的 mode 词表服务不同阶段，不要求天然同构；如真实流程需要 ask/debug profile，再改跨 Item Contract。 |
| S5 | 不成立 | no-shell 是明确安全决策 D-08；不能因为编码方便而加入通用 shell。受控解释器应作为独立能力设计。 |
| S6 | 不成立 | default-deny 与 deny-wins 是明确安全语义。文件系统大小写 canonicalization 可单独研究，但不能用“开箱体验”覆盖 policy winner。 |
| S7 | 建议/later | 分散上限影响扩展性，但多数是有意资源预算；统一 Host limits 需要逐项判断哪些允许调大。 |
| S8 | 建议/later | v1 协议/迁移/provider 闭集是阶段性兼容边界；新增版本走 additive registry/migration WO，不属于当前缺陷。 |
| S9 | 建议/later | public `message===code` 是安全设计；应增加受控内部 detail/causeRef 使用率，而不是放开 public cause。 |
| S10 | 建议/later | 汇总的是未来能力缺口与产品取舍，不能作为一个批量“放宽”补丁。 |

## 流程 P1–P5

| ID | 当前裁定 | 当前事实与处置 |
|---|---|---|
| P1 | 历史问题，规则已修 | 存量微 WO 的集成债仍在；当前 AGENTS 已规定新 WO 必须交付可观察行为、同一 Action 的函数留在同一 WO，不再继续按字段拆。历史文件不批量改写。 |
| P2 | 建议/later | roadmap 单元格仍难读。应在不创建第二事实源的前提下，把同一事实投影为短摘要；不在本次审计里重写整个 roadmap。 |
| P3 | 已修复 | `WO-ITEM-01-018` 已版本化升级 bootstrap anchor到v6，固定 current lock SHA与root/SDK importer语义，production verifier无签名/写入能力；mutation/window/deadline oracle恢复有效。focused 14/14、strict/checkJs、CLI text/JSON、docs、architecture与fresh review通过；checkpoint `6660a2d1`。 |
| P4 | 已失效 | 当前调度规则已改为按 WO 前置 DAG 与正交性推进，不再要求全仓串行逐份人工确认。`wyj-verify` 历史记录不能覆盖现行 AGENTS。 |
| P5 | 已修复 | `WO-ITEM-01-017` 已按 current JIT lifecycle 重建文档门：合法长后缀不误报，现代九章/Contract只约束 executable WO，所有 non-done WO仍进入 current link/retired-token scan，历史 done/audit 保留 history；checkpoint `180d1dd7`。 |

## 负面影响 N1–N9

| ID | 当前裁定 | 当前事实与处置 |
|---|---|---|
| N1 | 部分已失效，仍阻塞 | file write/program execute 已注册，model network 也不再 `SEND_CLOSED`；但当前网络发送仍是合成 dispatch，不是真实 HTTP/socket。旧“全部最后一厘米为零”不再准确，live model 纵切仍未完成。 |
| N2 | 合理但阻塞 | Agent loop 的总装仍缺失，是 roadmap 主链路缺口，不是局部函数 bug。 |
| N3 | 已失效 | public API 已不是“只有 2 常量、21 subpath 全 unavailable”：root 当前有 6 个成员，`/model`、`/function`、`/session` 已有 type surface。可调用 runtime facade 仍未完成，应描述为“类型面已出现、运行面不足”。 |
| N4 | 建议/later | opaque/canonical timestamp 是确定性取舍；需要比较的 use-case 应在 application 层定义明确编码和 ClockPort。 |
| N5 | 合理但阻塞 | 存量组装债仍在；未来拆分规则已修，剩余工作按主链路 assembler owner 推进。 |
| N6 | 合理但阻塞 | Mock 与真实 Host 能力差距存在，当前规则已禁止用 Mock 证明 Host 安全/恢复。 |
| N7 | 建议/later | public 零敏感诊断保持；补内部结构化诊断和 causeRef 消费。 |
| N8 | 建议/later | 手工 canonical JSON 有漂移风险，但需以具体不一致/fuzz 证据立项，不做全域序列化重写。 |
| N9 | 设计债/later | 文档/状态维护成本真实存在；当前 JIT WO 与“无第二 taskboard”规则已经收窄新增成本。 |

## 文档与跨域 D1–D6

| ID | 当前裁定 | 当前事实与处置 |
|---|---|---|
| D1 | 已修复 | 文档门的 813 条基线问题已按 current/history 语义归零；focused 5/5，最终全仓输出 `DOCS_VALID items=36 workOrders=1310 ready=987 incomplete=323`。checkpoint `180d1dd7`。 |
| D2 | 已修复 | ITEM-05 README 两个跨 Item 相对链接已改为从 Item 根正确解析，并由 live docs gate验证。checkpoint `180d1dd7`。 |
| D3 | 已修复 | ITEM-01 Contract/Behavior/README/roadmap 与 scanner 已统一 JIT lifecycle/current-doc 语义，live docs gate恢复为诚实绿色。checkpoint `180d1dd7`。 |
| D4 | 建议/later | `causeRef` 低使用率说明内部诊断尚未普及，不证明现有 error 创建点错误；按真实排障需求逐域补。 |
| D5 | 不成立 | `WO-ITEM-17-001-WAIT` 明确只冻结 `{targets}` 窄切片，`timeoutMs/afterCursors` 属父 Contract 后续行为；validator 禁止越过本切片输入并不与最终 behavior 冲突。 |
| D6 | 不处理用户本地文件 | 当前 `specs/` 文件未被 Git 跟踪，属于用户本地资料；本次不删除、不改写，也不把它们当仓库事实源。 |

## 未实现方案 C1–C4

| ID | 当前裁定 | 当前事实与处置 |
|---|---|---|
| C1 | 合理但阻塞 | ITEM-35 package ref 与 ITEM-20 blob seam 的归一化问题应在 ITEM-35 开工前做 Contract 对账。 |
| C2 | 不成立 | 与 D5 相同：窄 validator 不等于最终 wait contract，开工后由 assembler/application 组合 timeout/cursor。 |
| C3 | 建议/later | prompt-cache breakpoint hint 是成本控制扩展点，当前 ITEM-33 尚 blocked，不提前冻结 public knob。 |
| C4 | 不处理用户本地文件 | 与 D6 相同；未跟踪的本地 `specs/` 不进入仓库修复，也不会被清理。 |

## 从本轮审计进入修复队列的项

1. L12：已由 `WO-ITEM-02-034`（原本地 `02-032`）修复并 accepted，checkpoint `85e3fa95`。
2. L1：已由 `WO-ITEM-03-013-I` 修复并 accepted，checkpoint `1927eafe`。
3. P5 / D1–D3：已由 `WO-ITEM-01-017` 修复并 accepted，checkpoint `180d1dd7`；P3 已由 `WO-ITEM-01-018` 修复并 accepted，checkpoint `6660a2d1`。
4. 其他条目按 `合理但阻塞` 或 `建议/later` 回到 owner Item，不把设计建议冒充已发生的 bug。

## 最终复验

- `check-docs`、`check-architecture`、toolchain bootstrap 全部通过。
- 全量 Vitest：`902/902` files、`10565/10565` tests 通过，Type Errors 0。
- Rust workspace通过；现有 macOS Keychain环境测试保持既有ignore。
- 当前没有剩余 `待修复` 条目；阻塞项、later建议、不成立项和用户本地文件均按上表边界保留或排除。
