# ITEM-12 Policy 与 Sandbox Behavior

| Behavior ID | 场景 | 验收测试 |
|---|---|---|
| BEH-ITEM-12-001 | Host支持workspace_write、root grant、matching allow、on_request | evaluator allow receipt；Host matching lease/fence assert后才执行；assert count=1+ per touch |
| BEH-ITEM-12-002 | noncanonical target、unknown capability、stale rule、outside-root或hard deny | fail closed；hard deny在all posture/approval/allow下不变；executor=0 |
| BEH-ITEM-12-003 | apply/assert timeout/cancel/revoke/expiry | 无可用receipt；后续executor=0；partial OS setup cleanup/revoke evidence存在 |
| BEH-ITEM-12-004 | 相同version/snapshots/target/profile重复求值 | decision/fingerprint/winner相同；rule更新只影响后续Effect，不改dispatching receipt |
| BEH-ITEM-12-005 | PolicyReceipt后、dispatch前crash/restart | old grant失效；sandbox lease不恢复；re-apply/re-evaluate/re-approval required |
| BEH-ITEM-12-006 | rules update与evaluate、两Runtime lease并发 | evaluator绑定一个完整snapshot；无半新半旧；Host不以last-write-wins扩权 |
| BEH-ITEM-12-007 | managed pattern/path/credential URL匹配 | explanation/error/audit仅rule ref/class/reason；raw pattern/path/query/header泄漏0 |
| BEH-ITEM-12-008 | final ask + never，或untrusted safe/unsafe Effect | never→deny非allow；untrusted safe_read可按显式rule allow，其余ask/deny按matrix |
| BEH-ITEM-12-009 | handshake后process/network/sandbox capability loss或target change | execution-time assert拒绝、lease失效；SDK不软fallback；executor=0 |
| BEH-ITEM-12-010 | parent read/write、child/Skill/Start only read | write deny；allowlist不恢复排除；receipt解释最窄ceiling |
| BEH-ITEM-12-011 | P0 Host 只证明 root/network/process/workspace 子集，或 P1 container/OS adapter 已装配 | capability truth 只列已证明边界；缺项使相应 operation unavailable/deny，不能升级为 full isolation；local/container/remote 每次副作用仍经过同一 Policy/Approval/Effect/Host assert，绕过计数为 0 |

## Determinism and tie behavior

Decision action先于source/specificity；因此任何deny永远胜ask/allow，任何ask胜allow。Source/specificity只确定audit winner，不制造例外。完全相同排序键但内容不同为invalid，禁止依赖storage iteration order。

## Lease and crash behavior

- Lease最多5分钟且绑定runtime instance；restart、capability digest变化或revocation epoch变化立即无效。
- 一个PolicyReceipt不可换target/Effect/fence重用；Host assert mismatch稳定拒绝。
- Apply失败若创建过OS resources，adapter必须清理；无法证明清理完成则Host capability标unavailable，不能返回部分lease。
- 已dispatch external effect不可由policy rollback；由ITEM-10 receipt/reconcile拥有。

任何实现让`never`自动allow、Dangerous关闭hard deny、source-specific allow覆盖deny、JS-only fallback声称sandbox、Effect class alias或公开owner override，必须停止并进入`contract_review`。
