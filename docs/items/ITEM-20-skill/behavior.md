# ITEM-20 Skill 行为

## 状态约束

SkillIntent 状态为 prepared → accepted | expired | rejected；accepted 后绑定 exact Skill snapshot 与权限 hash。调用 Operation 复用公共状态机，FORK 额外绑定唯一 `childRef: ExactRef<"subagent-run">`。

### BEH-ITEM-20-001 — happy path

Given 一个通过 discovery 得到的有效 Skill manifest
When App 注册 exact version、prepare intent 并 accept
Then accept 复验 args/content/permission hash；INLINE 输出有界 ContextFragment，FORK 输出 child ref、摘要与结果 ref。

### BEH-ITEM-20-002 — validation / deny

Given manifest schema 非法、Skill 请求未允许 Tool、自动触发被关闭或源路径越 root
When register/discover/invoke
Then 分别返回稳定 validation/deny 错误，执行次数为零，deny 审计只包含 ref/hash。

### BEH-ITEM-20-003 — cancel / timeout

Given INLINE 内容加载或 FORK 子任务运行中
When deadline 到达或父调用取消
Then INLINE 停止组装且不提交 ContextPack；FORK 向 child 发取消并等待有界时间，超时后父 receipt 标注 child 状态未知而不重建 child。

### BEH-ITEM-20-004 — idempotency

Given 重复 register 或 accept 使用同一 idempotencyKey
When 输入指纹一致
Then 返回原 snapshot/Operation；指纹不一致返回 IDEMPOTENCY_CONFLICT。FORK 只能产生一个 `childRef`。

### BEH-ITEM-20-005 — crash / recovery

Given accept 已写 dispatched，但进程在 ContextPack commit 或 child receipt 前崩溃
When 重启恢复
Then 根据 journal 和 `childRef` 完成对账；不确定时进入 SKILL_RECONCILIATION_REQUIRED，不自动再次注入或再派生。

### BEH-ITEM-20-006 — concurrency

Given update/unregister 与 invoke 同时发生
When Run 已冻结 snapshot
Then Run 使用冻结内容或显式失败，绝不换到新 revision；registry 写通过 CAS 保证一个 winner。

### BEH-ITEM-20-007 — redaction

Given Skill 参数或正文含 secret、路径或私人内容
When 产生 trace、错误、Plugin 权限 diff 或父任务摘要
Then 仅保留 schema field 名、hash、大小、来源 kind 和 redaction marker；git credential 与 FORK 原始 transcript 永不进入事件。

### BEH-ITEM-20-008 — hash 漂移与权限收紧

Given prepare 后文件内容或上层权限发生变化
When acceptIntent
Then contentHash 或 effectivePermissionHash 不匹配会拒绝；若变化只进一步收紧权限，可要求重新 prepare，不能在旧 intent 上静默接受。

### BEH-ITEM-20-009 — finite recipe 正常与上限

Given Collision 类固定 Tool→Function→MCP recipe，When注册并调用，Then只按冻结 DAG 和 exact refs 运行，调用计数不超过 manifest limit，每步 receipt/typed binding 可查询；模型输出不能插入第四步或选择 catalog 外能力。

### BEH-ITEM-20-010 — finite crash / unknown / compensate

Given finite step 已 committed，When进程重启，Then从下一步恢复且不重放已提交调用。Given side-effect step dispatch 后 unknown，Then整个 Skill reconciliation_required，后续及 compensation 调用为零。Given已知失败且 policy=compensate，Then只运行 manifest 明列的 compensation step，并明示原外部副作用是否已撤销。

### BEH-ITEM-20-011 — arguments 与 semantic version

Given args 通过 schema 且内容含恰好一个完整 `$ARGUMENTS` token，When prepare/accept，Then以 JCS-v1 canonical JSON text 替换并冻结 hash；多个 token、非空 args 未使用或 schema invalid 分别稳定拒绝。Given同 semanticVersion 对应不同 contentHash，Then SKILL_SEMVER_CONFLICT 且 registry write=0；更新只能创建新 registry revision。

### BEH-ITEM-20-012 — finite 与 full package 不混淆

Given finite recipe，When模型/步骤尝试动态追加 DAG、discover Tool、spawn Subagent 或读取未声明 context，Then执行次数为零并稳定失败。Given INLINE/FORK full package，Then instruction content/provenance/permission island 按各自 Contract 运行，但不能转换成 finite snapshot、旁路 Agent/Effect 或把 raw child transcript回父；两类转换必须显式新 version。

### BEH-ITEM-20-013 — Runtime/Mock/consumer parity

Given 同一 manifest/source/args/permission/finite DAG/FORK crash fixture 进入 Runtime 与 Mock，When discover/register/prepare/accept/recover 执行，Then validator、hash、状态、稳定错误、step/child receipt 与 public projection 相同；Mock capability manifest 必须明确不证明 Host network、git credential、filesystem sandbox 或 child OS isolation。Given consumer 仅经 public facade，Then不得取得 source/runner/repository handle、执行 discovery candidate、deep import 或读取 child raw transcript。

### BEH-ITEM-20-014 — Run/Turn binding 与 retry/replay

Given SkillIntent 绑定 exact Run/Turn，When stop 后 retry、restore 或 branch replay 试图 accept 旧 intent，Then返回 stale/expired 且 invocation/step/child dispatch=0；新 Turn 必须重新 prepare 并冻结新 permission/content/args hashes。Given full package消费 partial/unavailable lane source，Then只以 canonical safe ref/receipt进入 Context，不补写 lane truth；finite/full runner 不拥有 Model Call/Iteration/Run 状态。
