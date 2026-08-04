# ITEM-10 HITL 与 Effect Behavior

## 1. Canonical state machine

```text
prepared
  ├ hard/policy deny → denied
  ├ policy ask → awaiting-approval
  ├ policy allow → authorized
  └ operation cancel → cancelled
awaiting-approval
  ├ allow → authorized
  ├ adjust → prepared(new revision)
  ├ deny/expiry → denied
  ├ later → awaiting-approval(new revision)
  └ operation cancel → cancelled
authorized → dispatching | cancelled(before fence)
dispatching → succeeded | failed | reconciliation-required
reconciliation-required → succeeded | failed | reconciliation-required
```

## 2. Behavior matrix

| Behavior ID | 场景 | Oracle |
|---|---|---|
| BEH-ITEM-10-001 | ask Effect确认且executor返回durable receipt | grant nonce消费、fence先commit、executor=1、Effect succeeded；确认前executor=0 |
| BEH-ITEM-10-002 | invalid option/kind/revision或hard deny | state不变或denied；hard deny不创建PendingInput；executor=0；stable error/audit |
| BEH-ITEM-10-003 | Operation cancel、approval expiry、executor timeout | open request→cancelled/expired；expiry Effect确定denied；timeout only known-no-effect→failed，否则reconcile |
| BEH-ITEM-10-004 | repeated response/prepare/terminal replay | 同key同input原receipt；异input conflict；terminal executor count不增加 |
| BEH-ITEM-10-005 | crash at prepared/awaiting/authorized/dispatching/terminal | 前两恢复原等待/终态；authorized grant失效；dispatching无receipt→reconcile；terminal local replay |
| BEH-ITEM-10-006 | two responders、cancel-vs-allow、receipt-vs-recovery race | journal/CAS唯一winner；最多一个grant/fence/terminal receipt |
| BEH-ITEM-10-007 | input含secret/path/long body | public event/error/audit只type/ref/hash/size/reason；正文只在授权resource |
| BEH-ITEM-10-008 | Hook/Gate adjust已批准Effect input | 新Effect revision/hash，旧grant/fence不匹配；重新policy/approval；executor旧调用=0 |
| BEH-ITEM-10-009 | reconcile提供valid/invalid/unknown proof | valid durable receipt→known terminal；invalid error且保持reconcile；unknown保持reconcile；auto replay=0 |

## 3. PendingInput and DecisionGate details

- text最大bytes、single-choice option set、confirmation boolean由创建snapshot冻结；response不可改变request schema。
- `later`只产生新open Gate revision并保留原Effect；不生成Grant、不执行、不自动延长expiry。
- Session/Operation cancel与response CAS竞态：先commit者决定；cancel先则response=`HITL_CANCELLED`，allow先且fence未创建仍可cancel并失效grant，fence后只能按effect outcome处理。
- Expiry由注入Clock触发并原子写request/gate terminal、Effect denied和outbox；重启扫描补做未投影的确定expiry，不重新prepare。

## 4. Crash/partial/rollback rules

- `prepare` journal partial不可见；committed Effect可重放snapshot。
- grant是可撤销authorization fact，不代表execute；fence是不可忽略dispatch fact。fence后业务side effect不由数据库rollback。
- receipt已存在/event未发只补ITEM-04 outbox；executor调用数0。
- reconciliation proof必须绑定原Effect identity、executor、idempotency与dispatch fence；不能用新attempt receipt关闭旧Effect。
- 任何实现把unknown标failed并retry、让approval覆盖hard deny、复活grant、把expiry变成自动reprepare、或使用domain-specific Effect class alias，必须停止并进入`contract_review`。
