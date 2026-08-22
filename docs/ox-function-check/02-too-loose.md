# 02 功能面"过宽"检查（约束缺失 / 校验过松 / 语义含糊）

> 本文档回答：哪里**该收紧而没收紧**——接受过多输入、信任了不该信任的东西、或语义宽到下游无法依赖。按严重度排序；证据格式 `文件:行`。分域完整背景见 [06-domain-appendix.md](./06-domain-appendix.md)。

## 高严重度

### L1. usage/cost 完全信任调用方自报值，预算账本可被灌水
- 证据：[usage.ts:326-341](../../packages/sdk/src/model/domain/usage.ts#L326-L341) —— `provenance:"reported"` 的 token 数只要落在 `0..MAX_SAFE_INTEGER` 即被接受；重算出的 `observationDigest` 只进入 `receiptDigest`，回传对象里的 `tokenUsage.observationDigest` 保留 caller 原值，两者不一致不报错。pricing 本身也完全由 caller 提供（[usage.ts:390-407](../../packages/sdk/src/model/domain/usage.ts#L390-L407)），无价格目录。
- 功能影响：ITEM-03 的 Budget/usage 账本（013/017 系列 WO 已验收）建立在"receipt 可信"之上；成本数字的可信度实际等于调用方自觉，预算控制可被系统性绕过。

### L2. HITL 审批无时钟级过期判定
- 证据：[pending.ts:1039-1054](../../packages/sdk/src/agent/domain/pending.ts#L1039-L1054) —— respond 分支只检查 state/revision/kind/response 合法性，从不对照 `expiresAt`（该字段仅做存储与 UTC 格式校验，见 :535-544）。过期只能靠外部显式下发 `expire` 命令。
- 功能影响：若无人触发 expire，一条陈旧的 effect_approval 可以在任意久之后被 allow 并换取 grantRef。对照组：Host 侧 policy receipt 有真实 TTL 强制（policy_receipt.rs:282 返回 `POLICY_RECEIPT_EXPIRED`）——同一安全语义在两层不一致。（注：domain reducer 无时钟是确定性设计使然，但 application 层 ClockPort 消费点缺失，等于没人执行。）

### L3. MCP process-local transport 挂接仅验 ref 形状
- 证据：[process-local-transport.ts:103-139](../../packages/sdk/src/mcp/domain/process-local-transport.ts#L103-L139) —— 只校验 `attachmentRef` 的 kind/id/revision 形状；`expectedFingerprint`、`argv`、`authRef` 全部在 forbidden 名单被拒收；域内无 owner 概念，不查 attachment 是否存在/enabled。
- 功能影响：D-13 的信任模型押注"ref 由 composition 签发"；一旦上层应用漏做复验，形状合法的伪造 ref 即可挂接任意本地进程 transport。信任链上没有第二个强制点。

### L4. delivery TTL/hop 是纸面语义
- 证据：[envelope-ttl.ts:138-139](../../packages/sdk/src/delivery/domain/envelope-ttl.ts#L138-L139) —— `expiresAt` 仅按 identity string（1..256 UTF-8）校验，contract 明文"不解 Date 先后比较"；hopCount 在所有 validator 中为 extra/forbidden，hop≤8 派生、环路检测及 `DELIVERY_HOP_LIMIT_EXCEEDED/LOOP_DETECTED/TTL_INVALID` 错误族零实现。
- 功能影响：过期信封与投递环路在任何一层都检测不到；S15（跨 Session 协作）场景的可靠性承诺当前无代码支撑。

### L5. Goal verification 是空壳语义
- 证据：GoalVerificationSpec 只有 `algorithm:"goal-v1"` 一个字面量（ITEM-09 contract.md:34-36；实现 [goal-closed-types.ts](../../packages/sdk/src/taskboard/domain/goal-closed-types.ts)）；真正验证语义在 WO-09-009（blocked）。
- 功能影响：`setGoal` 写入成功即持久化，上层容易误以为存在验收判定，outcome/constraints 内容完全不被检验。

## 中严重度

### L6. 进程规则按 basename 匹配
- 证据：[rule.ts:217-220](../../packages/sdk/src/policy/domain/rule.ts#L217-L220) —— `executableBasename` 精确串比对；规则 "exact ls" 会命中 PATH 上任何名为 `ls` 的二进制。argv 全序匹配收窄了面，但同名恶意程序带相同参数照样通过 allow 规则。
- 影响：命令白名单的防误标能力弱于表面承诺；macOS 上 `/usr/bin/ls` 与用户目录下的恶意 `ls` 无差别。

### L7. effect class 五值过粗
- 证据：[effect-class.ts:3-8](../../packages/sdk/src/policy/domain/effect-class.ts#L3-L8) —— `mutating_local` 不区分写文件 / 改 shell profile / 动注册表 / 环境变量。
- 影响：策略语言无法表达"允许写 src/、禁止碰 dotfiles"这类区分，只能靠 path target 规则逐条补齐，规则集会膨胀且易漏。

### L8. ui-control navigate url 无 scheme 解析
- 证据：[action-navigate.ts:62-69,112-113](../../packages/sdk/src/ui-control/domain/action-navigate.ts#L62-L69) —— url 仅 identity string 1..256，contract 自注"不发明 URL 解析器"。
- 影响：`javascript:` 等任意串可通过校验。当前无 adapter 执行故是潜伏风险，但该域接浏览器之日即成注入面——届时必须回改已 frozen 的 contract。

### L9. secret-scan 规则集极小且 redaction 整包拒绝
- 证据：[secret-scan.ts:52-63](../../packages/sdk/src/observability/domain/secret-scan.ts#L52-L63) —— 仅 3 个 PEM marker + AKIA/sk-/Bearer/Basic 四条正则；ghp_、Slack token、高熵串均漏。[redaction-service.ts:35-37,98-99](../../packages/sdk/src/observability/application/redaction-service.ts#L35-L99) 遇 canary 连 `/Users/` 路径出现都丢弃整事件而非掩码。
- 影响：观测管道既漏报（多数现代 token 格式不识别）又误杀（正常路径触发丢弃），audit 完整性目标两头落空。

### L10. Skill 资源声明面整体缺席
- 证据：manifest-body.ts:21-33 与 register-pack-blob.ts:30-43 用"按名拉黑"拒绝 `path/callback/execute/content` 等键，但契约中的 `SkillResourceDeclaration.relativePath/mediaType/maxBytes`（ITEM-20 contract.md:38-44）没有任何校验器实现——canonical-path/穿越检测无从谈起；各切片黑名单不一致（source-entry.ts:30 把 `modelVisible` 列非法，别处不查）。
- 影响："Skill body 永远 untrusted、资源不越 root"的 P0 安全清单（roadmap §6.3）在声明层就没有抓手。

### L11. Plugin requiredSecrets 无聚合冲突防护
- 证据：[secret-requirement.ts:166-202](../../packages/sdk/src/plugin/domain/secret-requirement.ts#L166-L202) 对 `injectionName/setupHintCode` 只做 ≤256B identity 校验，不查重、不限命名空间；contract 要求的"相同 injectionName 不同 kind/owner fail closed 聚合"只有设计没有代码。
- 影响：多个 plugin 声明同名注入名时，冲突推迟到未来 prepareInstall 才暴露，Host 注入面的歧义窗口被拉长。

### L12. Rust atomic commit 路径防线弱于 inspect 路径
- 证据：handle_atomic_commit 对 kind/id/codecId 只做非空+长度检查（lib.rs:1484-1494），inspect 路径却逐字段跑 grammar（lib.rs:1579-1621）；`codecVersion=0` 可经 wire 写入（lib.rs:1171-1176），随后 recovery inspection 判 `codec_version==0 → Corrupt`（atomic.rs:186-189）成永久不可读的"中毒行"。wire 层 value 上限 8 MiB 与契约 0..1MiB 不一致（contract.md:557 vs lib.rs:1491）；读路径不复核 valueDigest（lib.rs:1724-1735）。
- 影响：绕过 SDK 直连 IPC 的写入方可污染 ledger；Host 自身失去 defense-in-depth，完整性承诺完全依赖 JS kernel 兜底。

### L13. 错误折叠导致不可区分
- Continue 策略错误：[continue-agent.ts:1086-1090](../../packages/sdk/src/agent/application/continue-agent.ts#L1086-L1090) 把 `OVERRIDE_NOT_ALLOWED` 与 `MODE_TRANSITION_REQUIRED` 都映射为 `RESOLUTION_DENIED`——plan→build 缺 receipt 与越权 override 不可区分。
- 取消 vs 超时：start-agent.ts:524-526、continue-agent.ts:838-841 共用 `AGENT_START_TIMEOUT`/reason `cancelled`，观测面无法区分用户取消与真超时。
- Skill 信封：所有失败折叠为单一 `SKILL_INVALID_MANIFEST`（如 register-pack-blob.ts:50-52），字段级诊断为零。

## 低严重度

- **StartInput ref 只验 shape 不验存在性**（ITEM-07 contract.md:62-68 明文本层只验 shape；resolve-start-input.ts:465-471 canonicalize 后直接 merge）——stale ref 晚失败且归并为 `REF_STALE`。
- **Memory content 的 resource 分支不限 mediaType**（[content.ts:3-5](../../packages/sdk/src/memory/domain/content.ts#L3-L5)）——memory 注入面无法二次把关内容类型。
- **untrusted 标记是常量 true 但无消费点**（observation-receipt.ts:180,193）——无法伪造 false 是好事，但全仓库没有任何代码读取它做隔离决策，`redactionReceiptRef` 只验形状不验"确已 redact"，信任链暂无强制点。
- **wire `text()` 接受控制字符/NUL**（lib.rs:1161-1169），弱于 domain 层 safe-ASCII 规则，靠参数化 SQL 兜底。

## 正面确认（检查中验证过、确实严的部分）

为公平起见列出验证过确实收紧到位的面：路径段规范化拒 `.`,`..`,`\`,控制字符并强制 NFC（target.ts:133-141）；Rust root_guard no-follow + rename-swap TOCTOU 用例（root_guard.rs:509、tests/item_13_root_guard.rs:752）；通配符仅尾随 `rest`/单段 `one` 无中缀 glob；owner 跨域同形返回 NOT_FOUND 被 fixture 锁定；hook outcome 闭集不含 authority 字段且 broker prepare 显式拒 `hook` 键（tool-broker.ts:111-121）。
