# ITEM-01 Repository Governance Behavior

Behavior version：`1.0.0-rc.1`。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-01-001 | Happy path | 从干净 revision 构建并 pack SDK | 相同 source/toolchain/lock/API 产生同一 tarball、API 与 manifest digest；两类 clean consumer 成功 |
| BEH-ITEM-01-002 | Validation / deny | 未声明 specifier、deep import 或不支持 environment | resolver 返回对应稳定 code；内部文件不成为隐式 API |
| BEH-ITEM-01-003 | Validation / deny | tarball 含 `@adeptify/*`、path/git dep、未登记 vendor、synthetic secret 或产品 UI | integrity fail-closed；finding 只有 rule/relative ref/digest |
| BEH-ITEM-01-004 | Cancel / timeout | audit、pack、consumer smoke 被取消或超时 | staging 标 `failed`；无 publish authorization/registry mutation；可按 build id 清理 |
| BEH-ITEM-01-005 | Idempotency | 同一 BuildInput 重复构建 | byte-identical tarball 与 manifest；时间、临时目录和并发顺序不污染 |
| BEH-ITEM-01-006 | Crash / recovery | 在 building/verified/publish_authorized 任一 fence 崩溃 | registry 无半版本；重启校验完整 receipt 后续跑，否则 quarantine 并重建 |
| BEH-ITEM-01-007 | Concurrency | 两个 job 构建/发布同 package version | 构建可并行但 digest 必须相同；publish lease 只允许一个，另一个 `RELEASE_VERSION_CONFLICT` |
| BEH-ITEM-01-008 | Versioning | additive、breaking-declared、breaking-undeclared | 分别为 `compatible`、`breaking`+major allowed、`BREAKING_CHANGE_UNDECLARED` |
| BEH-ITEM-01-009 | Mock parity | testing 与生产 report 对比 | 缺 method/error/state branch 即失败；额外 Host security claim 同样失败 |
| BEH-ITEM-01-010 | Redaction | scanner/build error 含本机路径或 fake secret | evidence 只含 workspace-relative ref、rule ID、digest/causeRef；原文不可检索 |
| BEH-ITEM-01-011 | Partial commit | generator 已写部分 staging entrypoints 后失败 | 整个 build id staging 被隔离；repo source 与上次 API baseline 不变 |
| BEH-ITEM-01-012 | Consumer boundary | ITEM-27/30 或四消费者需要产品-specific export | 请求被拒绝并进入领域/compat Contract review；产品实体不进入 SDK core |
| BEH-ITEM-01-013 | Preset truth | `model_only`、`finite_ai_workflow`、`local_agent` 分别在 complete/missing/disabled Host module matrix 解析 | requested/effective/unavailable 集合与 plan digest byte-stable；required 缺失时 Runtime ready=0；preset 不扩大 Policy/Host capability |
| BEH-ITEM-01-014 | Quick App / Host swap | clean consumer 只改 App-owned Contract/Function/Tool，先用 deterministic TestKit 再换 Tauri Host | model-only 与 finite-workflow 均完成同 typed result/state/error projection；App-owned file digests不变；只有 capability truth/security evidence按 Host变化；无 deep/path/Adeptify import |
| BEH-ITEM-01-015 | Five-domain E2E | one clean root 注册 Character，显式写/召回 Memory，执行 finite Skill/Tool/MCP，Harvest/confirm Artifact，随后 restart/reattach | exact refs贯穿；attachment 缺失显式 unavailable；Memory不静默写；Tool/MCP同 Effect owner；Artifact单写；root不取得任一 repository/handler；关闭 AC-5/AC-13 integration gap |
| BEH-ITEM-01-016 | Capability coverage / fail closed | M8 gate 读取 `requirements.md` §6.3/§6.5/§6.10 三份 exact section snapshot、reviewed coverage fixture、machine trace manifest 与 accepted evidence-set digest；并行/重复运行同一输入 | 完整 exact row/link/gate/evidence set 且所有 required evidence=`accepted` 时产生 byte-stable pass report；任一缺失、额外/重复 row、scope drift、trace/evidence-set digest mismatch 或 `submitted/superseded/rejected` evidence 都返回对应 stable code 并 fail，不能用 broad test/example 名称关闭；失败不改 requirements/trace/evidence/SSOT，不输出 evidence body、绝对路径或 secret，输入修复后以同一 canonical 规则重跑即可恢复 |

## 实现期失败语义

- 任一 Action 在 validation receipt 生成前都视为未完成；不允许以手工运行截图替代。
- 失败 Action 只能清理/回退自己的精确 owner 文件和 staging。若发现必须修改相邻 Item owner、共享真相源或 public contract，立即停止并提交 `contract-review.json`。
- crash 后从 durable build/staging receipt 判定，不依据目录存在性猜测成功。
- executor handoff 必须包含 action IDs、diff、fixture digests、validation receipts、生成物 manifests、已清理 staging 与空 unresolved 列表；reviewer 必须逐 CTR/BEH 签收。
